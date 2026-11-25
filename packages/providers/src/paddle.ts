import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type {
  CreateCheckoutInput,
  PaddleConnectionCredentials,
  PaddleConnectionReader,
  PaymentProvider,
  ProviderCheckout,
  VerifiedPayment,
  VerifyPaymentInput,
} from './commerce.js';
import { PaymentProviderError } from './commerce.js';

export type PaddlePaymentProviderConfig = {
  connections: PaddleConnectionReader;
  /** Approved dashboard URL. Paddle appends ?_ptxn=<transaction id>. */
  successUrl: string;
  apiBase?: string;
  taxCategory?: string;
  checkoutExpiresInSeconds?: number;
  signatureToleranceSeconds?: number;
  now?: () => Date;
  fetch?: typeof globalThis.fetch;
};

type PaddleTransactionBody = {
  items: {
    quantity: number;
    price: {
      description: string;
      unit_price: { amount: string; currency_code: string };
      product: { name: string; tax_category: string };
    };
  }[];
  custom_data: { order_id: string };
  checkout: { url: string };
};

const SANDBOX_PADDLE_HOST = 'sandbox-api.paddle.com';
const LIVE_PADDLE_HOST = 'api.paddle.com';

/**
 * A Paddle key names its environment in its prefix, and Paddle accepts it on
 * that host only. A deployment that keeps PADDLE_API_KEY in its own
 * environment is checked at startup (apps/creator-api/src/env.ts). The key
 * used here belongs to a creator, so without this check nothing compares it to
 * the base at all, and a live key would be spent against the sandbox host or
 * the reverse.
 */
function assertKeyMatchesBase(apiKey: string, base: string): void {
  const sandboxKey = apiKey.startsWith('pdl_sdbx_');
  const liveKey = apiKey.startsWith('pdl_live_');
  if (!sandboxKey && !liveKey) return;
  let host: string;
  try {
    host = new URL(base).host;
  } catch {
    return;
  }
  if (sandboxKey && host === LIVE_PADDLE_HOST)
    throw new PaymentProviderError(
      'provider_not_configured',
      'the connection holds a Paddle sandbox key but PADDLE_API_BASE is the live API; set PADDLE_API_BASE to the sandbox API or provision a live key',
    );
  if (liveKey && host === SANDBOX_PADDLE_HOST)
    throw new PaymentProviderError(
      'provider_not_configured',
      'the connection holds a live Paddle key but PADDLE_API_BASE is the sandbox API; unset PADDLE_API_BASE or provision a sandbox key',
    );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(message: string): PaymentProviderError {
  return new PaymentProviderError('invalid_payload', message);
}

export function verifyPaddleSignature(input: {
  rawBody: Buffer;
  header: string;
  secret: string;
  now: Date;
  toleranceSeconds: number;
}): boolean {
  const values = new Map<string, string[]>();
  for (const part of input.header.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key || !value) continue;
    const list = values.get(key) ?? [];
    list.push(value);
    values.set(key, list);
  }
  const timestamp = Number(values.get('ts')?.[0]);
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) return false;
  const nowSeconds = Math.floor(input.now.getTime() / 1000);
  if (Math.abs(nowSeconds - timestamp) > input.toleranceSeconds) return false;
  const expected = createHmac('sha256', input.secret)
    .update(`${timestamp}:${input.rawBody.toString('utf8')}`)
    .digest();
  return (values.get('h1') ?? []).some((candidate) => {
    const received = Buffer.from(candidate, 'hex');
    return (
      received.length === expected.length && timingSafeEqual(received, expected)
    );
  });
}

export function createPaddlePaymentProvider(
  config: PaddlePaymentProviderConfig,
): PaymentProvider {
  const now = config.now ?? (() => new Date());
  const fetchImpl = config.fetch ?? globalThis.fetch;
  const apiBase = (config.apiBase ?? 'https://api.paddle.com').replace(
    /\/$/,
    '',
  );
  const taxCategory = config.taxCategory ?? 'standard';
  const checkoutExpiresInSeconds = config.checkoutExpiresInSeconds ?? 1800;
  const toleranceSeconds = config.signatureToleranceSeconds ?? 5;

  async function resolveConnection(
    connectionId: string,
  ): Promise<PaddleConnectionCredentials> {
    const connection =
      await config.connections.forPaddleConnection(connectionId);
    if (!connection)
      throw new PaymentProviderError(
        'connection_not_found',
        'Paddle connection not found',
      );
    return connection;
  }

  return {
    name: 'paddle',

    async createCheckout(
      input: CreateCheckoutInput & { connectionId: string },
    ): Promise<ProviderCheckout> {
      const connection = await resolveConnection(input.connectionId);
      assertKeyMatchesBase(connection.apiKey, apiBase);
      const description = `Order ${input.orderId}`;
      const body: PaddleTransactionBody = {
        items: [
          {
            quantity: 1,
            price: {
              description,
              unit_price: {
                amount: String(input.amountMinor),
                currency_code: input.currency.toUpperCase(),
              },
              product: { name: description, tax_category: taxCategory },
            },
          },
        ],
        custom_data: { order_id: input.orderId },
        checkout: { url: config.successUrl },
      };
      // Paddle Billing has no client-supplied idempotency key. A retry after a
      // lost response can create a second unpaid transaction, but only the
      // recorded checkout URL is shown to the buyer.
      const response = await fetchImpl(`${apiBase}/transactions`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${connection.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      if (!response.ok)
        throw new PaymentProviderError(
          'checkout_unavailable',
          'Paddle transaction creation failed',
        );
      const payload: unknown = await response.json().catch(() => null);
      if (!isRecord(payload) || !isRecord(payload.data))
        throw invalid('Paddle response is missing data');
      const transaction = payload.data;
      if (typeof transaction.id !== 'string' || !transaction.id)
        throw invalid('Paddle transaction id is missing');
      if (
        !isRecord(transaction.checkout) ||
        typeof transaction.checkout.url !== 'string'
      )
        throw new PaymentProviderError(
          'checkout_unavailable',
          'Paddle did not return a checkout URL',
        );
      return {
        sessionId: transaction.id,
        checkoutUrl: transaction.checkout.url,
        expiresAt: new Date(now().getTime() + checkoutExpiresInSeconds * 1000),
      };
    },

    async verifyPayment(
      input: VerifyPaymentInput,
    ): Promise<VerifiedPayment | null> {
      const connection = await resolveConnection(input.connectionId);
      const header = input.headers?.['paddle-signature'] ?? input.signature;
      if (
        !header ||
        !verifyPaddleSignature({
          rawBody: input.rawBody,
          header,
          secret: connection.webhookSecret,
          now: now(),
          toleranceSeconds,
        })
      )
        throw new PaymentProviderError(
          'invalid_signature',
          'Paddle webhook signature verification failed',
        );

      let event: unknown;
      try {
        event = JSON.parse(input.rawBody.toString('utf8'));
      } catch {
        throw invalid('Paddle webhook body is not JSON');
      }
      if (!isRecord(event)) throw invalid('Paddle webhook event is invalid');
      const eventId = event.event_id;
      if (typeof eventId !== 'string' || !eventId)
        throw invalid('Paddle event id is missing');
      if (event.event_type !== 'transaction.completed') return null;
      if (!isRecord(event.data))
        throw invalid('Paddle transaction data is missing');
      const data = event.data;
      if (typeof data.id !== 'string' || !data.id)
        throw invalid('Paddle transaction id is missing');
      // Paddle sets business_id only for a secondary business. The primary
      // business sends null, and demanding a string refused every completed
      // transaction from such an account. Those events stay bound to this
      // connection: the signature is checked with this connection's own
      // callback secret, and the order must name the same connection before
      // the payment is recorded.
      const seller = data.business_id;
      if (
        seller !== null &&
        seller !== undefined &&
        (typeof seller !== 'string' || seller !== connection.providerAccountId)
      )
        throw new PaymentProviderError(
          'account_mismatch',
          'Paddle transaction seller does not match the provisioned account',
        );
      if (
        !isRecord(data.custom_data) ||
        typeof data.custom_data.order_id !== 'string' ||
        !data.custom_data.order_id
      )
        throw invalid('Paddle custom_data.order_id is missing');
      if (
        !isRecord(data.details) ||
        !isRecord(data.details.totals) ||
        typeof data.details.totals.subtotal !== 'string'
      )
        throw invalid('Paddle transaction subtotal is missing');
      const amountMinor = Number(data.details.totals.subtotal);
      if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0)
        throw invalid('Paddle transaction subtotal is invalid');
      if (
        typeof data.currency_code !== 'string' ||
        !/^[A-Z]{3}$/.test(data.currency_code)
      )
        throw invalid('Paddle transaction currency is missing');

      return {
        provider: 'paddle',
        connectionId: input.connectionId,
        eventId,
        orderId: data.custom_data.order_id,
        providerSessionId: data.id,
        amountMinor,
        currency: data.currency_code,
        payloadHash: createHash('sha256').update(input.rawBody).digest('hex'),
        verified: true,
      };
    },
  };
}
