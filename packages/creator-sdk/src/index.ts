export const platformOrigins = {
  development: 'http://127.0.0.1:8080',
  staging: 'https://hummingbird-creator-api-sg.onrender.com',
} as const;

export type PlatformTarget = keyof typeof platformOrigins;

export type PlatformSendOptions = {
  /**
   * The platform that receives the request. Unset, development and test (and an
   * unset NODE_ENV) mean the local platform. Production has no default: a
   * production caller must name its target, so a request cannot reach staging by
   * accident.
   */
  target?: PlatformTarget;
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
  path,
  body,
  headers,
  fetch: send = globalThis.fetch,
  signal,
}: PlatformSendOptions): Promise<Response> {
  const origin = platformOrigins[resolveTarget(target)];
  if (!path.startsWith('/'))
    throw new Error('creator-sdk: path must start with "/"');

  return send(`${origin}${path}`, {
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

/** The order, checkout key and expected amount carried in a Paddle webhook. */
export type PaddleWebhookOrder = {
  orderId: string;
  checkoutKey: string;
  amountMinor: number;
  currency: string;
};

/**
 * Reads the order id, checkout key, amount and currency Paddle carries in a
 * completed transaction. No signature is checked: the platform is the
 * authority that matches them to the order.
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
