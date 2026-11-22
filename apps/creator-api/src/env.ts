/**
 * Startup refusal for a mixed environment.
 *
 * A promotion must be an environment-file swap: the same code, image,
 * Caddyfile and migrations run in staging and production, and only the values
 * differ. A value that belongs to the other environment can start cleanly and
 * fail at the first buyer, so each inconsistent pair refuses here with the
 * variable name and the reason.
 *
 * A relaxation is permitted only when the process states a development mode.
 * An unset or misspelled `NODE_ENV` is not permission to lower a guard, so the
 * default is the production rule.
 */

import { signInProviderDefinitions } from './sign-in.js';

const LIVE_PADDLE_HOST = 'api.paddle.com';
const SANDBOX_PADDLE_HOST = 'sandbox-api.paddle.com';

export type Environment = Readonly<Record<string, string | undefined>>;

function value(entry: string | undefined): string | undefined {
  const trimmed = entry?.trim();
  return trimmed ? trimmed : undefined;
}

/** The mode the process states, or undefined when it states none. */
function statedMode(env: Environment): string | undefined {
  return value(env.NODE_ENV);
}

/**
 * A relaxation is permitted only when the process states development or test
 * exactly. Every other value, including empty, keeps the production rule.
 */
function allowsRelaxations(env: Environment): boolean {
  const mode = statedMode(env);
  return mode === 'development' || mode === 'test';
}

/** Names the mode as the process stated it, for an operator reading the error. */
function statedModeLabel(env: Environment): string {
  return statedMode(env) ?? 'unset';
}

/** Names the mode as a guard clause, e.g. `NODE_ENV=production`. */
function statedModeClause(env: Environment): string {
  const mode = statedMode(env);
  return mode === undefined ? 'NODE_ENV is unset' : `NODE_ENV=${mode}`;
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

/** The Paddle host the configured key belongs to, or undefined without a key. */
function keyPaddleHost(env: Environment): string | undefined {
  const apiKey = value(env.PADDLE_API_KEY);
  if (apiKey?.startsWith('pdl_sdbx_')) return SANDBOX_PADDLE_HOST;
  if (apiKey?.startsWith('pdl_live_')) return LIVE_PADDLE_HOST;
  return undefined;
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

/**
 * A custom Paddle base redirects checkout to another host, so outside
 * development and test it must name a host Paddle publishes.
 *
 * When PADDLE_API_KEY is in this environment the base must also match the kind
 * of that key, because the two are stated together. When it is not - the
 * deployed shape: the key lives in the provisioned connection and the adapter
 * reads it from there, so no role is given it - there is no kind to compare
 * against, and the host check is the whole guard.
 */
function assertStatedPaddleBase(env: Environment): void {
  const base = value(env.PADDLE_API_BASE);
  if (!base || allowsRelaxations(env)) return;
  const host = paddleHost(base);
  const expected = keyPaddleHost(env);
  if (expected !== undefined) {
    if (host === expected) return;
    throw new Error(
      `PADDLE_API_BASE is set while ${statedModeClause(env)}; outside NODE_ENV=development and NODE_ENV=test it must name the host PADDLE_API_KEY belongs to (${LIVE_PADDLE_HOST} for a live key, ${SANDBOX_PADDLE_HOST} for a sandbox key) because it redirects checkout to another host; unset PADDLE_API_BASE to use the live API`,
    );
  }
  if (host === LIVE_PADDLE_HOST || host === SANDBOX_PADDLE_HOST) return;
  throw new Error(
    `PADDLE_API_BASE is set to ${host ?? base} while ${statedModeClause(env)}; it must name the live API (${LIVE_PADDLE_HOST}) or the sandbox API (${SANDBOX_PADDLE_HOST}) because it redirects checkout to another host`,
  );
}

/**
 * The allowlist lowers the HTTPS and unsafe-address guards, so it is a
 * development relaxation. Any stated mode other than development or test,
 * including none, refuses it.
 */
function assertStatedAllowlist(env: Environment): void {
  if (!value(env.CREATOR_ENDPOINT_ALLOWLIST)) return;
  if (allowsRelaxations(env)) return;
  throw new Error(
    `CREATOR_ENDPOINT_ALLOWLIST is set while ${statedModeClause(env)}; the allowlist is development and test only because it permits plain HTTP and loopback or private creator endpoints`,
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

/** The non-production relaxations this process will actually run with. */
export function activeRelaxations(env: Environment): string[] {
  const relaxations: string[] = [];
  if (value(env.CREATOR_ENDPOINT_ALLOWLIST) && allowsRelaxations(env))
    relaxations.push('allowlist');
  const base = value(env.PADDLE_API_BASE);
  if (base && paddleHost(base) !== LIVE_PADDLE_HOST)
    relaxations.push('paddle api base');
  return relaxations;
}

/** The one boot line an operator reads to see the stated mode and relaxations. */
export function runtimeModeLine(env: Environment): string {
  const relaxations = activeRelaxations(env);
  return `creator-api runtime mode ${statedModeLabel(env)}; relaxations: ${
    relaxations.length > 0 ? relaxations.join(', ') : 'none'
  }`;
}

/**
 * Refuse an environment whose values belong to two different deployments.
 * Call this before any adapter is built so the process never starts mixed.
 * The successful call writes the one boot line that names the mode.
 */
export function assertEnvironment(
  env: Environment,
  log: (line: string) => void = console.log,
): void {
  assertPaddleEnvironment(env);
  assertStatedPaddleBase(env);
  assertStatedAllowlist(env);
  assertCompleteSignInCredentials(env);
  log(runtimeModeLine(env));
}
