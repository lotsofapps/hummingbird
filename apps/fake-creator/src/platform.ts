export const platformOrigins = {
  development: 'http://buyer.localhost:8080',
  // The buyer host is the staging fleet's public buyer face: its server
  // proxies /v1/public/* and the paid notice to the Creator API, so buyers
  // return there and keep a first-party purchase cookie. There is no
  // production domain yet, so the staging buyer host is the production origin
  // too.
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

// Read through a parameter so Bun's compiler cannot inline the build-time
// NODE_ENV into a compiled binary.
function nodeEnvValue(env: NodeJS.ProcessEnv): string | undefined {
  return env.NODE_ENV;
}

function resolveTarget(target: PlatformTarget | undefined): PlatformTarget {
  if (target) return target;
  if (nodeEnvValue(process.env) === 'production')
    throw new Error('NODE_ENV=production needs an explicit platform target');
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
  if (!path.startsWith('/')) throw new Error('path must start with "/"');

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

export type PostPaidNoticeOptions = {
  target?: PlatformTarget;
  /**
   * An exact platform origin, for a caller that already checked it against its
   * own allowlist. It takes the place of `target`.
   */
  origin?: string;
  /** The creator API token that proves the creator tenant. */
  apiToken: string;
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
  apiToken,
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
      authorization: `Bearer ${apiToken}`,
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
  /** The creator API token that proves the creator tenant. */
  apiToken: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
};

export type HoldUsageOptions = UsageApiOptions & {
  /** Optional when the access secret alone identifies the entitlement. */
  entitlementId?: string;
  accessSecret: string;
  operation: string;
  /** The block of units to hold. */
  units: number;
  /** How long the hold lives, in seconds. Defaults to 300. */
  ttlSeconds?: number;
  idempotencyKey: string;
};

export type UsageHold = {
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
      authorization: `Bearer ${options.apiToken}`,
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
      `usage API answered ${response.status}${
        typeof message === 'string' ? `: ${message}` : ''
      }`,
    );
  }
  return payload as T;
}

/**
 * Asks the Usage API to hold a block of units for one use session. The access
 * secret alone resolves the entitlement; pass `entitlementId` too when the
 * creator already knows it.
 */
export function holdUsage(options: HoldUsageOptions): Promise<UsageHold> {
  return postUsage(options, '/v1/usage/hold', {
    ...(options.entitlementId ? { entitlement_id: options.entitlementId } : {}),
    access_secret: options.accessSecret,
    operation: options.operation,
    units: options.units,
    ttl_seconds: options.ttlSeconds ?? 300,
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
