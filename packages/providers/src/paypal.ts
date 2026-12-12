import type {
  CreateCheckoutInput,
  PaymentProvider,
  PaypalConnectionCredentials,
  PaypalConnectionReader,
  ProviderCheckout,
} from './commerce.js';
import { PaymentProviderError } from './commerce.js';

export type PaypalPaymentProviderConfig = {
  connections: PaypalConnectionReader;
  successUrl: string;
  cancelUrl: string;
  apiBase?: string;
  checkoutExpiresInSeconds?: number;
  now?: () => Date;
  fetch?: typeof globalThis.fetch;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(message: string): PaymentProviderError {
  return new PaymentProviderError('invalid_payload', message);
}

function currencyDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    throw invalid(`Unsupported currency: ${currency}`);
  }
}

export function amountToDecimal(amountMinor: number, currency: string): string {
  const digits = currencyDigits(currency);
  if (digits === 0) return String(amountMinor);
  const base = 10 ** digits;
  const whole = Math.floor(amountMinor / base);
  const fraction = String(amountMinor % base).padStart(digits, '0');
  return `${whole}.${fraction}`;
}

export function decimalToMinor(value: string, currency: string): number {
  const digits = currencyDigits(currency);
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) throw invalid('PayPal amount value is invalid');
  const fraction = match[2] ?? '';
  if (fraction.length > digits)
    throw invalid('PayPal amount has too many decimal places');
  const minor =
    Number(match[1]) * 10 ** digits +
    Number(fraction.padEnd(digits, '0') || '0');
  if (!Number.isSafeInteger(minor) || minor <= 0)
    throw invalid('PayPal amount is invalid');
  return minor;
}

export function createPaypalPaymentProvider(
  config: PaypalPaymentProviderConfig,
): PaymentProvider {
  const now = config.now ?? (() => new Date());
  const fetchImpl = config.fetch ?? globalThis.fetch;
  const apiBase = (config.apiBase ?? 'https://api-m.paypal.com').replace(
    /\/$/,
    '',
  );
  const checkoutExpiresInSeconds = config.checkoutExpiresInSeconds ?? 10_800;
  let cachedToken: { key: string; token: string; expiresAt: number } | null =
    null;

  async function resolveConnection(
    connectionId: string,
  ): Promise<PaypalConnectionCredentials> {
    const connection =
      await config.connections.forPaypalConnection(connectionId);
    if (!connection)
      throw new PaymentProviderError(
        'connection_not_found',
        'PayPal connection not found',
      );
    return connection;
  }

  async function accessToken(
    connection: PaypalConnectionCredentials,
  ): Promise<string> {
    const key = `${apiBase}|${connection.clientId}`;
    if (
      cachedToken?.key === key &&
      cachedToken.expiresAt > now().getTime() + 60_000
    )
      return cachedToken.token;
    const basic = Buffer.from(
      `${connection.clientId}:${connection.clientSecret}`,
    ).toString('base64');
    const response = await fetchImpl(`${apiBase}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        authorization: `Basic ${basic}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    if (!response.ok)
      throw new PaymentProviderError(
        'checkout_unavailable',
        'PayPal authentication failed',
      );
    const payload: unknown = await response.json().catch(() => null);
    if (!isRecord(payload) || typeof payload.access_token !== 'string')
      throw new PaymentProviderError(
        'checkout_unavailable',
        'PayPal access token is missing',
      );
    const expiresIn =
      typeof payload.expires_in === 'number' && payload.expires_in > 0
        ? payload.expires_in
        : 300;
    cachedToken = {
      key,
      token: payload.access_token,
      expiresAt: now().getTime() + expiresIn * 1000,
    };
    return cachedToken.token;
  }

  return {
    name: 'paypal',

    async createCheckout(
      input: CreateCheckoutInput & { connectionId: string },
    ): Promise<ProviderCheckout> {
      const connection = await resolveConnection(input.connectionId);
      const token = await accessToken(connection);
      const currency = input.currency.toUpperCase();
      const customId = input.checkoutNonce
        ? `${input.orderId}|${input.checkoutNonce}`
        : input.orderId;
      const response = await fetchImpl(`${apiBase}/v2/checkout/orders`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'paypal-request-id': input.idempotencyKey,
        },
        body: JSON.stringify({
          intent: 'CAPTURE',
          purchase_units: [
            {
              custom_id: customId,
              invoice_id: input.orderId,
              amount: {
                currency_code: currency,
                value: amountToDecimal(input.amountMinor, currency),
              },
            },
          ],
          payment_source: {
            paypal: {
              experience_context: {
                user_action: 'PAY_NOW',
                return_url: config.successUrl,
                cancel_url: config.cancelUrl,
              },
            },
          },
        }),
      });
      if (!response.ok)
        throw new PaymentProviderError(
          'checkout_unavailable',
          'PayPal order creation failed',
        );
      const payload: unknown = await response.json().catch(() => null);
      if (!isRecord(payload)) throw invalid('PayPal order response is invalid');
      const orderId = payload.id;
      if (typeof orderId !== 'string' || !orderId)
        throw invalid('PayPal order id is missing');
      const links = Array.isArray(payload.links) ? payload.links : [];
      const approval = links.find(
        (link): link is { rel: string; href: string } =>
          isRecord(link) &&
          (link.rel === 'payer-action' || link.rel === 'approve') &&
          typeof link.href === 'string',
      );
      if (!approval)
        throw new PaymentProviderError(
          'checkout_unavailable',
          'PayPal did not return an approval link',
        );
      return {
        sessionId: orderId,
        checkoutUrl: approval.href,
        expiresAt: new Date(now().getTime() + checkoutExpiresInSeconds * 1000),
      };
    },
  };
}
