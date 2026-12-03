import { createHash } from 'node:crypto';
import type {
  CreateCheckoutInput,
  PaymentProvider,
  PaypalConnectionCredentials,
  PaypalConnectionReader,
  ProviderCheckout,
  VerifiedPayment,
  VerifyPaymentInput,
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

function headerValue(
  input: VerifyPaymentInput,
  name: string,
): string | undefined {
  const value = input.headers?.[name];
  return typeof value === 'string' && value ? value : undefined;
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

    async verifyPayment(
      input: VerifyPaymentInput,
    ): Promise<VerifiedPayment | null> {
      const connection = await resolveConnection(input.connectionId);
      const transmissionId = headerValue(input, 'paypal-transmission-id');
      const transmissionTime = headerValue(input, 'paypal-transmission-time');
      const transmissionSig = headerValue(input, 'paypal-transmission-sig');
      const certUrl = headerValue(input, 'paypal-cert-url');
      const authAlgo = headerValue(input, 'paypal-auth-algo');
      if (
        !transmissionId ||
        !transmissionTime ||
        !transmissionSig ||
        !certUrl ||
        !authAlgo
      )
        throw new PaymentProviderError(
          'invalid_signature',
          'PayPal webhook headers are missing',
        );

      const token = await accessToken(connection);
      // The webhook event must be sent back byte for byte, so embed the raw
      // body instead of re-serializing a parsed object.
      const verificationBody =
        `{"transmission_id":${JSON.stringify(transmissionId)},` +
        `"transmission_time":${JSON.stringify(transmissionTime)},` +
        `"cert_url":${JSON.stringify(certUrl)},` +
        `"auth_algo":${JSON.stringify(authAlgo)},` +
        `"transmission_sig":${JSON.stringify(transmissionSig)},` +
        `"webhook_id":${JSON.stringify(connection.webhookId)},` +
        `"webhook_event":${input.rawBody.toString('utf8')}}`;
      const response = await fetchImpl(
        `${apiBase}/v1/notifications/verify-webhook-signature`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
          },
          body: verificationBody,
        },
      );
      if (!response.ok)
        throw new PaymentProviderError(
          'checkout_unavailable',
          'PayPal webhook verification is unavailable',
        );
      const verification: unknown = await response.json().catch(() => null);
      if (
        !isRecord(verification) ||
        verification.verification_status !== 'SUCCESS'
      )
        throw new PaymentProviderError(
          'invalid_signature',
          'PayPal webhook signature verification failed',
        );

      let event: unknown;
      try {
        event = JSON.parse(input.rawBody.toString('utf8'));
      } catch {
        throw invalid('PayPal webhook body is not JSON');
      }
      if (!isRecord(event)) throw invalid('PayPal webhook event is invalid');
      const eventId = event.id;
      if (typeof eventId !== 'string' || !eventId)
        throw invalid('PayPal event id is missing');
      if (event.event_type === 'CHECKOUT.ORDER.APPROVED') {
        // The redirect checkout returns after approval; capture completes the
        // payment. The capture event then arrives as PAYMENT.CAPTURE.COMPLETED.
        const resource = event.resource;
        if (!isRecord(resource) || typeof resource.id !== 'string')
          throw invalid('PayPal approved order id is missing');
        const capture = await fetchImpl(
          `${apiBase}/v2/checkout/orders/${encodeURIComponent(resource.id)}/capture`,
          {
            method: 'POST',
            headers: {
              authorization: `Bearer ${token}`,
              'content-type': 'application/json',
              'paypal-request-id': `capture-${resource.id}`,
            },
            body: '{}',
          },
        );
        if (!capture.ok) {
          const failure: unknown = await capture.json().catch(() => null);
          const issue =
            isRecord(failure) &&
            Array.isArray(failure.details) &&
            isRecord(failure.details[0])
              ? failure.details[0].issue
              : undefined;
          if (issue === 'ORDER_ALREADY_CAPTURED') return null;
          throw new PaymentProviderError(
            'checkout_unavailable',
            'PayPal capture failed',
          );
        }
        return null;
      }
      if (event.event_type !== 'PAYMENT.CAPTURE.COMPLETED') return null;
      if (!isRecord(event.resource))
        throw invalid('PayPal capture resource is missing');
      const resource = event.resource;
      if (resource.status !== 'COMPLETED') return null;
      if (typeof resource.id !== 'string' || !resource.id)
        throw invalid('PayPal capture id is missing');
      if (typeof resource.custom_id !== 'string' || !resource.custom_id)
        throw invalid('PayPal custom_id is missing');
      if (!isRecord(resource.amount))
        throw invalid('PayPal capture amount is missing');
      const currency = resource.amount.currency_code;
      const value = resource.amount.value;
      if (
        typeof currency !== 'string' ||
        !/^[A-Z]{3}$/.test(currency) ||
        typeof value !== 'string'
      )
        throw invalid('PayPal capture amount is invalid');
      if (
        !isRecord(resource.payee) ||
        typeof resource.payee.merchant_id !== 'string'
      )
        throw new PaymentProviderError(
          'account_mismatch',
          'PayPal capture has no merchant to verify',
        );
      if (resource.payee.merchant_id !== connection.providerAccountId)
        throw new PaymentProviderError(
          'account_mismatch',
          'PayPal capture merchant does not match the provisioned account',
        );
      const related =
        isRecord(resource.supplementary_data) &&
        isRecord(resource.supplementary_data.related_ids)
          ? resource.supplementary_data.related_ids.order_id
          : undefined;

      const [orderId, checkoutNonce] = resource.custom_id.split('|', 2);
      return {
        provider: 'paypal',
        connectionId: input.connectionId,
        eventId,
        orderId: orderId!,
        providerSessionId:
          typeof related === 'string' && related ? related : resource.id,
        providerTransactionId: resource.id,
        amountMinor: decimalToMinor(value, currency),
        currency,
        payloadHash: createHash('sha256').update(input.rawBody).digest('hex'),
        ...(checkoutNonce ? { checkoutNonce } : {}),
        verified: true,
      };
    },
  };
}
