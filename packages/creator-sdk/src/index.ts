import { createHmac, timingSafeEqual } from 'node:crypto';

export const platformOrigins = {
  development: 'http://buyer.localhost:8080',
  // The buyer host is the staging fleet's public buyer face: its server
  // proxies /v1/public/* and the paid notice to the Creator API, so buyers
  // return there and keep a first-party purchase cookie.
  staging: 'https://hummingbird-buyer-sg.onrender.com',
  production: 'https://hummingbird-buyer-sg.onrender.com',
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

/** Shared options for the Usage API calls. */
export type UsageApiOptions = {
  target?: PlatformTarget;
  /** An exact platform origin, for a caller that already checked it. */
  origin?: string;
  /** The creator server API key that proves the creator tenant. */
  apiKey: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
};

export type IssueClaimCodeOptions = {
  target?: PlatformTarget;
  /**
   * An exact platform origin, for a caller that already checked it against its
   * own allowlist. It takes the place of `target`.
   */
  origin?: string;
  /** The creator server API key that proves the creator tenant. */
  apiKey: string;
  /** The sellable item's id. */
  itemId: string;
  /** The project that owns the item. */
  projectId: string;
  /**
   * Caller-chosen retry key. Kept opaque: printable ASCII, 8 to 128 characters.
   * A repeat returns the same claim code without recording a second sale.
   */
  idempotencyKey: string;
  /**
   * Optional external payment reference, such as the other platform's
   * transaction or receipt number. Printable ASCII, 1 to 128 characters.
   */
  paymentCode?: string;
  /** Optional label for where the payment happened. */
  channel?: string;
  /** The amount paid in minor units. Defaults to the item's price. */
  amountMinor?: number;
  fetch?: typeof fetch;
  signal?: AbortSignal;
};

export type AuthorizeUsageOptions = UsageApiOptions & {
  /** Optional when the access secret alone identifies the entitlement. */
  entitlementId?: string;
  accessSecret: string;
  operation: string;
  idempotencyKey: string;
};

export type UsageAuthorization = {
  decision: 'allowed' | 'denied';
  hold_id: string | null;
  units_held: number;
  remaining: number;
  expires_at: string | null;
};

export type SettleUsageOptions = UsageApiOptions & {
  holdId: string;
  actualUnits: number;
  idempotencyKey: string;
};

export type UsageSettlement = {
  settled: number;
  units_returned: number;
  remaining: number;
};

export type ReleaseUsageOptions = UsageApiOptions & {
  holdId: string;
  idempotencyKey: string;
};

export type UsageRelease = {
  released: boolean;
  remaining: number;
};

export class UsageApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'UsageApiError';
  }
}

async function postUsage<T>(
  options: UsageApiOptions,
  path: string,
  body: Record<string, unknown>,
): Promise<T> {
  const response = await postToPlatform({
    ...(options.target ? { target: options.target } : {}),
    ...(options.origin ? { origin: options.origin } : {}),
    path,
    body: JSON.stringify(body),
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${options.apiKey}`,
    },
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const message = record(payload)?.message;
    throw new UsageApiError(
      response.status,
      `creator-sdk: usage API answered ${response.status}${
        typeof message === 'string' ? `: ${message}` : ''
      }`,
    );
  }
  return payload as T;
}

/**
 * Asks the Usage API to hold quota for one operation. The access secret alone
 * resolves the entitlement; pass `entitlementId` too when the creator already
 * knows it.
 */
export function authorizeUsage(
  options: AuthorizeUsageOptions,
): Promise<UsageAuthorization> {
  return postUsage(options, '/v1/usage/authorize', {
    ...(options.entitlementId ? { entitlement_id: options.entitlementId } : {}),
    access_secret: options.accessSecret,
    operation: options.operation,
    idempotency_key: options.idempotencyKey,
  });
}

/** Settles an open hold with the units the operation actually used. */
export function settleUsage(
  options: SettleUsageOptions,
): Promise<UsageSettlement> {
  return postUsage(options, '/v1/usage/settle', {
    hold_id: options.holdId,
    actual_units: options.actualUnits,
    idempotency_key: options.idempotencyKey,
  });
}

/** Releases an open hold and returns all its units. */
export function releaseUsage(
  options: ReleaseUsageOptions,
): Promise<UsageRelease> {
  return postUsage(options, '/v1/usage/release', {
    hold_id: options.holdId,
    idempotency_key: options.idempotencyKey,
  });
}

/**
 * Records an off-platform sale and returns the one claim code that carries it.
 * The platform asks the creator service to reserve one fulfillment unit first.
 */
export async function issueClaimCode({
  target,
  origin,
  apiKey,
  itemId,
  projectId,
  idempotencyKey,
  paymentCode,
  channel,
  amountMinor,
  fetch: send,
  signal,
}: IssueClaimCodeOptions): Promise<Response> {
  return postToPlatform({
    ...(target ? { target } : {}),
    ...(origin ? { origin } : {}),
    path: `/v1/items/${encodeURIComponent(itemId)}/claim-code`,
    body: JSON.stringify({
      project_id: projectId,
      idempotency_key: idempotencyKey,
      ...(paymentCode !== undefined ? { payment_code: paymentCode } : {}),
      ...(channel !== undefined ? { channel } : {}),
      ...(amountMinor !== undefined ? { amount_minor: amountMinor } : {}),
    }),
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    ...(send ? { fetch: send } : {}),
    ...(signal ? { signal } : {}),
  });
}
