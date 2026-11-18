/**
 * Startup refusal for a mixed environment.
 *
 * A promotion must be an environment-file swap: the same code, image,
 * Caddyfile and migrations run in staging and production, and only the values
 * differ. A value that belongs to the other environment can start cleanly and
 * fail at the first buyer, so each inconsistent pair refuses here with the
 * variable name and the reason.
 */

const LIVE_PADDLE_HOST = 'api.paddle.com';
const SANDBOX_PADDLE_HOST = 'sandbox-api.paddle.com';

const OIDC_CREDENTIALS = [
  'OIDC_ISSUER',
  'OIDC_CLIENT_ID',
  'OIDC_CLIENT_SECRET',
] as const;

const GITHUB_CREDENTIALS = [
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
] as const;

export type Environment = Readonly<Record<string, string | undefined>>;

function value(entry: string | undefined): string | undefined {
  const trimmed = entry?.trim();
  return trimmed ? trimmed : undefined;
}

function paddleHost(base: string | undefined): string | undefined {
  // The adapter defaults an unset base to the live API (packages/providers/
  // src/paddle.ts), so an unset base is the live API here too.
  try {
    return new URL(
      base ?? `https://${LIVE_PADDLE_HOST}`,
    ).hostname.toLowerCase();
  } catch {
    return undefined;
  }
}

function assertPaddleEnvironment(env: Environment): void {
  const apiKey = value(env.PADDLE_API_KEY);
  if (!apiKey) return;
  const base = value(env.PADDLE_API_BASE);
  const host = paddleHost(base);
  if (apiKey.startsWith('pdl_sdbx_') && host === LIVE_PADDLE_HOST)
    throw new Error(
      'PADDLE_API_KEY is a sandbox key (pdl_sdbx_) but PADDLE_API_BASE points at the live API (api.paddle.com); set PADDLE_API_BASE=https://sandbox-api.paddle.com or checkout will fail at the first buyer',
    );
  if (apiKey.startsWith('pdl_live_') && host === SANDBOX_PADDLE_HOST)
    throw new Error(
      'PADDLE_API_KEY is a live key (pdl_live_) but PADDLE_API_BASE points at the sandbox API (sandbox-api.paddle.com); unset PADDLE_API_BASE or set it to https://api.paddle.com',
    );
}

function assertNoProductionAllowlist(env: Environment): void {
  if (value(env.NODE_ENV) !== 'production') return;
  if (!value(env.CREATOR_ENDPOINT_ALLOWLIST)) return;
  throw new Error(
    'CREATOR_ENDPOINT_ALLOWLIST is set while NODE_ENV=production; the allowlist is development only because it permits plain HTTP and loopback or private creator endpoints',
  );
}

function assertCompleteOidc(env: Environment): void {
  const present = OIDC_CREDENTIALS.filter((name) => value(env[name]));
  if (present.length === 0 || present.length === OIDC_CREDENTIALS.length)
    return;
  const missing = OIDC_CREDENTIALS.filter((name) => !value(env[name]));
  throw new Error(
    `${present.join(', ')} ${present.length === 1 ? 'is' : 'are'} set but ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} unset; OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET must be all set or all unset`,
  );
}

function assertCompleteGithub(env: Environment): void {
  const present = GITHUB_CREDENTIALS.filter((name) => value(env[name]));
  if (present.length === 0 || present.length === GITHUB_CREDENTIALS.length)
    return;
  const missing = GITHUB_CREDENTIALS.filter((name) => !value(env[name]));
  throw new Error(
    `${present.join(', ')} ${present.length === 1 ? 'is' : 'are'} set but ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} unset; GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET must be both set or both unset`,
  );
}

/**
 * Refuse an environment whose values belong to two different deployments.
 * Call this before any adapter is built so the process never starts mixed.
 */
export function assertEnvironment(env: Environment): void {
  assertPaddleEnvironment(env);
  assertNoProductionAllowlist(env);
  assertCompleteOidc(env);
  assertCompleteGithub(env);
}
