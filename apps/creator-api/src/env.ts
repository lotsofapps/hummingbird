/**
 * Startup refusal for a mixed environment.
 *
 * A promotion must be an environment-file swap: the same code, image,
 * Caddyfile and migrations run in staging and production, and only the values
 * differ. A value that belongs to the other environment can start cleanly and
 * fail at the first buyer, so each inconsistent pair refuses here with the
 * variable name and the reason.
 */

import { signInProviderDefinitions } from './sign-in.js';

const LIVE_PADDLE_HOST = 'api.paddle.com';
const SANDBOX_PADDLE_HOST = 'sandbox-api.paddle.com';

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

/**
 * Every provider in the sign-in registry states its credential group. A
 * partial group refuses startup; a fully absent group leaves that provider
 * out of the registry without a refusal.
 */
function assertCompleteSignInCredentials(env: Environment): void {
  for (const definition of signInProviderDefinitions) {
    const present = definition.credentials.filter((name) => value(env[name]));
    if (
      present.length === 0 ||
      present.length === definition.credentials.length
    )
      continue;
    const missing = definition.credentials.filter((name) => !value(env[name]));
    throw new Error(
      `${present.join(', ')} ${present.length === 1 ? 'is' : 'are'} set but ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} unset; ${definition.credentials.join(', ')} must be all set or all unset`,
    );
  }
}

/**
 * Refuse an environment whose values belong to two different deployments.
 * Call this before any adapter is built so the process never starts mixed.
 */
export function assertEnvironment(env: Environment): void {
  assertPaddleEnvironment(env);
  assertNoProductionAllowlist(env);
  assertCompleteSignInCredentials(env);
}
