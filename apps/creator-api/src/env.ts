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

export type Environment = Readonly<Record<string, string | undefined>>;

function value(entry: string | undefined): string | undefined {
  const trimmed = entry?.trim();
  if (!trimmed) return undefined;
  return trimmed;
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
  log: (line: string) => void = (line) => {
    process.stdout.write(`${line}\n`);
  },
): void {
  assertStatedAllowlist(env);
  assertCompleteSignInCredentials(env);
  log(runtimeModeLine(env));
}
