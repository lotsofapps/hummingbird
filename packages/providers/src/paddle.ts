import { createHash } from 'node:crypto';
import type {
  CreateCheckoutInput,
  CreateDiscountInput,
  PaddleConnectionCredentials,
  PaddleConnectionReader,
  PaymentProvider,
  ProviderCheckout,
  ProviderDiscount,
} from './commerce.js';
import { PaymentProviderError } from './commerce.js';

export type PaddlePaymentProviderConfig = {
  connections: PaddleConnectionReader;
  /** Approved dashboard URL. Paddle appends ?_ptxn=<transaction id>. */
  successUrl: string;
  apiBase?: string;
  taxCategory?: string;
  checkoutExpiresInSeconds?: number;
  now?: () => Date;
  fetch?: typeof globalThis.fetch;
};

type PaddleTransactionBody = {
  items: {
    quantity: number;
    price: {
      id?: string;
      description: string;
      unit_price?: { amount: string; currency_code: string };
      product?: { name: string; tax_category: string };
    };
  }[];
  custom_data: {
    order_id: string;
    creator_id?: string;
    checkout_nonce?: string;
  };
  checkout: { url: string };
  discount_id?: string;
};

type PaddleDiscountBody = {
  description: string;
  type: 'percentage' | 'flat';
  amount: string;
  enabled_for_checkout: boolean;
  currency_code?: string;
  usage_limit?: number;
  expires_at?: string;
  custom_data?: { coupon_code: string };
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
      const description = input.itemDescription ?? `Order ${input.orderId}`;
      const name = input.itemName ?? description;
      if (connection.sellerOwned) {
        if (!connection.checkoutUrl || !input.providerPriceId)
          throw new PaymentProviderError(
            'checkout_unavailable',
            'the seller checkout page or price link is missing',
          );
        const handoff = new URL(connection.checkoutUrl);
        handoff.searchParams.set('price_id', input.providerPriceId);
        if (input.providerDiscountRef)
          handoff.searchParams.set('discount_id', input.providerDiscountRef);
        handoff.searchParams.set('custom_data[order_id]', input.orderId);
        if (input.creatorId)
          handoff.searchParams.set('custom_data[creator_id]', input.creatorId);
        if (input.checkoutNonce)
          handoff.searchParams.set(
            'custom_data[checkout_nonce]',
            input.checkoutNonce,
          );
        return {
          sessionId: `handoff:${createHash('sha256')
            .update(`${input.orderId}:${input.checkoutNonce ?? ''}`)
            .digest('hex')}`,
          checkoutUrl: handoff.toString(),
          expiresAt: new Date(
            now().getTime() + checkoutExpiresInSeconds * 1000,
          ),
        };
      }
      if (!connection.apiKey)
        throw new PaymentProviderError(
          'provider_not_configured',
          'Paddle connection has no write key',
        );
      assertKeyMatchesBase(connection.apiKey, apiBase);
      const body: PaddleTransactionBody = {
        items: [
          {
            quantity: 1,
            price: {
              ...(input.providerPriceId
                ? { id: input.providerPriceId }
                : {
                    unit_price: {
                      amount: String(input.amountMinor),
                      currency_code: input.currency.toUpperCase(),
                    },
                    product: { name, tax_category: taxCategory },
                  }),
              description,
            },
          },
        ],
        custom_data: {
          order_id: input.orderId,
          ...(input.creatorId ? { creator_id: input.creatorId } : {}),
          ...(input.checkoutNonce
            ? { checkout_nonce: input.checkoutNonce }
            : {}),
        },
        checkout: { url: config.successUrl },
        ...(input.providerDiscountRef
          ? { discount_id: input.providerDiscountRef }
          : {}),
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
    async createDiscount(
      input: CreateDiscountInput,
    ): Promise<ProviderDiscount> {
      const connection = await resolveConnection(input.connectionId);
      if (connection.sellerOwned)
        throw new PaymentProviderError(
          'provider_not_configured',
          'a seller-owned Paddle connection has no discount write key',
        );
      if (!connection.apiKey)
        throw new PaymentProviderError(
          'provider_not_configured',
          'Paddle connection has no write key',
        );
      assertKeyMatchesBase(connection.apiKey, apiBase);
      const body: PaddleDiscountBody = {
        description: `Coupon ${input.code}`.slice(0, 500),
        type: input.discountType === 'percent' ? 'percentage' : 'flat',
        amount:
          input.discountType === 'percent'
            ? String(input.percent)
            : String(input.amountMinor),
        enabled_for_checkout: true,
        ...(input.discountType === 'fixed'
          ? { currency_code: input.currency.toUpperCase() }
          : {}),
        ...(input.maxRedemptions ? { usage_limit: input.maxRedemptions } : {}),
        ...(input.endsAt ? { expires_at: input.endsAt.toISOString() } : {}),
        custom_data: { coupon_code: input.code },
      };
      const response = await fetchImpl(`${apiBase}/discounts`, {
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
          'Paddle discount creation failed',
        );
      const payload: unknown = await response.json().catch(() => null);
      if (!isRecord(payload) || !isRecord(payload.data))
        throw invalid('Paddle discount response is missing data');
      if (typeof payload.data.id !== 'string' || !payload.data.id)
        throw invalid('Paddle discount id is missing');
      return { id: payload.data.id };
    },
  };
}
