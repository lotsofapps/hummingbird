import { createHmac, timingSafeEqual } from 'node:crypto';

export const platformOrigins = {
  development: 'http://127.0.0.1:8080',
  // The dashboard is the staging fleet's public face: it rewrites /v1/* and
  // /auth/* to the creator and usage APIs, so buyers return there.
  staging: 'https://flea-market-dashboard.onrender.com',
  production: 'https://flea-market-dashboard.onrender.com',
} as const;

export type PlatformTarget = keyof typeof platformOrigins;

export type PlatformSendOptions = {
  /**
   * The platform that receives the request. Unset, development and test (and an
   * unset NODE_ENV) mean the local platform. Production has no default: a
   * production caller must name its target, or pass an explicit origin, so a
   * request cannot reach staging by accident.
   */
  target?: PlatformTarget;
  /**
   * An exact platform origin, for a caller that already checked it against its
   * own allowlist. It takes the place of `target`; a production caller must
   * name one of the two.
   */
  origin?: string;
  /** The path on the platform, starting with `/`. */
  path: string;
  body: string;
  headers: Record<string, string>;
  fetch?: typeof fetch;
  signal?: AbortSignal;
};

function resolveTarget(target: PlatformTarget | undefined): PlatformTarget {
  if (target) return target;
  if (process.env.NODE_ENV === 'production')
    throw new Error(
      'creator-sdk: NODE_ENV=production needs an explicit platform target',
    );
  return 'development';
}

export async function postToPlatform({
  target,
  origin,
  path,
  body,
  headers,
  fetch: send = globalThis.fetch,
  signal,
}: PlatformSendOptions): Promise<Response> {
  const base =
    origin === undefined
      ? platformOrigins[resolveTarget(target)]
      : new URL(origin).origin;
  if (!path.startsWith('/'))
    throw new Error('creator-sdk: path must start with "/"');

  return send(`${base}${path}`, {
    method: 'POST',
    headers,
    body,
    ...(signal ? { signal } : {}),
  });
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * Checks the `Paddle-Signature` header the creator received with the webhook.
 * Paddle signs `<ts>:<raw body>` with HMAC-SHA256 and sends `ts=...;h1=...`.
 * The raw body bytes are required, so parse the body after this check, never
 * before. A stale timestamp is refused, so a captured call cannot be replayed.
 */
export function verifyPaddleWebhook({
  rawBody,
  signature,
  secret,
  now = new Date(),
  toleranceSeconds = 5,
}: {
  rawBody: string | Uint8Array;
  signature: string | undefined;
  secret: string;
  now?: Date;
  toleranceSeconds?: number;
}): boolean {
  if (!signature || !secret) return false;
  let timestamp: number | undefined;
  const digests: string[] = [];
  for (const part of signature.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name === 'ts') timestamp = Number(value);
    else if (name === 'h1') digests.push(value);
  }
  if (
    timestamp === undefined ||
    !Number.isFinite(timestamp) ||
    digests.length === 0
  )
    return false;
  if (Math.abs(now.getTime() / 1000 - timestamp) > toleranceSeconds)
    return false;
  const body = typeof rawBody === 'string' ? Buffer.from(rawBody) : rawBody;
  const expected = createHmac('sha256', secret)
    .update(`${timestamp}:`)
    .update(body)
    .digest();
  return digests.some((digest) => {
    const given = Buffer.from(digest, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** The order, checkout key and expected amount carried in a Paddle webhook. */
export type PaddleWebhookOrder = {
  orderId: string;
  checkoutKey: string;
  amountMinor: number;
  currency: string;
};

/**
 * Reads the order id, checkout key, amount and currency Paddle carries in a
 * completed transaction. The creator must verify the signature first with
 * `verifyPaddleWebhook`; the platform trusts this notice because the creator's
 * API key proves the tenant.
 */
export function convertPaddleWebhook(payload: unknown): PaddleWebhookOrder {
  const data = record(record(payload)?.data);
  const custom = record(data?.custom_data);
  const orderId = custom?.order_id;
  const checkoutKey = custom?.checkout_nonce;
  if (typeof orderId !== 'string' || orderId.length === 0)
    throw new Error('creator-sdk: Paddle custom_data.order_id is missing');
  if (typeof checkoutKey !== 'string' || checkoutKey.length === 0)
    throw new Error(
      'creator-sdk: Paddle custom_data.checkout_nonce is missing',
    );
  const subtotal = record(record(data?.details)?.totals)?.subtotal;
  if (typeof subtotal !== 'string')
    throw new Error('creator-sdk: Paddle transaction subtotal is invalid');
  const amountMinor = Number(subtotal);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0)
    throw new Error('creator-sdk: Paddle transaction subtotal is invalid');
  const currency = data?.currency_code;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency))
    throw new Error('creator-sdk: Paddle transaction currency is invalid');
  return { orderId, checkoutKey, amountMinor, currency };
}

export type PostPaidNoticeOptions = {
  target?: PlatformTarget;
  /**
   * An exact platform origin, for a caller that already checked it against its
   * own allowlist. It takes the place of `target`.
   */
  origin?: string;
  /** The creator server API key that proves the creator tenant. */
  apiKey: string;
  orderId: string;
  checkoutKey: string;
  amountMinor: number;
  currency: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
};

/**
 * Tells the platform that the creator's service saw the provider payment. The
 * platform still checks the key, amount, currency, tenant and order state.
 */
export async function postPaidNotice({
  target,
  origin,
  apiKey,
  orderId,
  checkoutKey,
  amountMinor,
  currency,
  fetch: send,
  signal,
}: PostPaidNoticeOptions): Promise<Response> {
  return postToPlatform({
    ...(target ? { target } : {}),
    ...(origin ? { origin } : {}),
    path: `/v1/orders/${encodeURIComponent(orderId)}/paid-notice`,
    body: JSON.stringify({
      checkout_key: checkoutKey,
      amount_minor: amountMinor,
      currency,
    }),
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    ...(send ? { fetch: send } : {}),
    ...(signal ? { signal } : {}),
  });
}
