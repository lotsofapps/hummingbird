#!/usr/bin/env bun
// Loopback fake for local development and the integration suite. See
// server.ts for the faces. This entrypoint only reads the environment, starts
// one process and stops it on a signal.
//
//   bun apps/fake-creator/dist/index.js
//
// Environment: PORT (4100), HOST (127.0.0.1; set 0.0.0.0 in a container so a
// published port can reach it), HUMMINGBIRD_API_TOKEN (dev-api-token outside
// production) and HUMMINGBIRD_SERVICE_SECRET (dev-service-secret outside
// production). The API token is the bearer the fault face requires and the
// key the checkout and use faces present to the platform; the service secret
// is the bearer the creator face requires, the connection's generated secret.
// The two are separate values.
//
// Checkout face: set PADDLE_NOTIFICATION_SECRET and HUMMINGBIRD_API_TOKEN to
// serve /checkout. Unset, the routes answer 404. The fake verifies the provider
// notice with the notification secret and sends the paid notice with the
// API token. HUMMINGBIRD_PLATFORM names the platform whose checkout links the
// fake completes: development (the default), staging or production. Every Pay
// finishes at that platform unless the handoff names another origin that is on
// the allowlist, which is the platform's own origin plus any comma-separated
// origin in FAKE_ALLOWED_PLATFORM_ORIGINS.
//
// Use face: set USAGE_BASE_URL and HUMMINGBIRD_API_TOKEN to serve /use. Unset,
// the routes answer 404. The server reads the use link's `hb_use` query
// parameter on GET /use and checks it with the Usage API using the API token.
// FAKE_USAGE_OPERATION names the operation (default answer).

import type { PlatformTarget } from './platform.js';
import { createFakeCreator } from './server.js';
import type { FakeCheckoutOptions, FakeUsageOptions } from './server.js';

function integer(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value)) throw new Error(`${name} must be an integer`);
  return value;
}

function text(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  if (!raw) return undefined;
  return raw;
}

function list(name: string): string[] {
  return (process.env[name] ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function platformTarget(name: string | undefined): PlatformTarget {
  const value = name ?? 'development';
  if (value === 'development' || value === 'staging' || value === 'production')
    return value;
  throw new Error(
    'HUMMINGBIRD_PLATFORM must be development, staging or production',
  );
}

const port = integer('PORT', 4100);
if (port < 0 || port > 65535) throw new Error('PORT must be a port number');

// Loopback by default, as the dev scripts expect. A container sets 0.0.0.0 so
// the published port reaches the process instead of the container's loopback.
const host = process.env.HOST ?? '127.0.0.1';

// Read through a parameter so Bun's compiler cannot inline the build-time
// NODE_ENV into a compiled binary.
function nodeEnvValue(env: NodeJS.ProcessEnv): string | undefined {
  return env.NODE_ENV;
}

const production = nodeEnvValue(process.env) === 'production';

// One key for inbound and outbound: the bearer the fault face requires and
// the key the checkout and use faces present to the platform. Production has
// no fallback, so an unset key fails closed; local development keeps the old
// default.
const apiToken =
  text('HUMMINGBIRD_API_TOKEN') ?? (production ? undefined : 'dev-api-token');

// The service secret the connection stores. The platform sends it as the
// bearer on POST /v1/availability, so it is separate from the API token.
// Production has no fallback, so an unset secret answers 401; local
// development keeps a fixed default.
const serviceSecret =
  text('HUMMINGBIRD_SERVICE_SECRET') ??
  (production ? undefined : 'dev-service-secret');

const notificationSecret = text('PADDLE_NOTIFICATION_SECRET');
// The process names its platform. NODE_ENV used to pin staging here, which sent
// every deployed Pay to staging even when the sale was on production. Unset
// keeps the local default.
const platform = platformTarget(text('HUMMINGBIRD_PLATFORM'));
// Extra handoff origins this fake may post the API token to, beyond the chosen
// platform's own origin. A link from any other origin is ignored.
const allowedPlatformOrigins = list('FAKE_ALLOWED_PLATFORM_ORIGINS');
const checkout: FakeCheckoutOptions | undefined =
  notificationSecret && apiToken
    ? {
        notificationSecret,
        apiToken,
        platform,
        ...(allowedPlatformOrigins.length ? { allowedPlatformOrigins } : {}),
      }
    : undefined;
const usageBaseUrl = text('USAGE_BASE_URL');
const usageOperation = text('FAKE_USAGE_OPERATION') ?? 'answer';
const usage: FakeUsageOptions | undefined =
  usageBaseUrl && apiToken
    ? { baseUrl: usageBaseUrl, apiToken, operation: usageOperation }
    : undefined;

const fake = createFakeCreator({
  ...(apiToken ? { apiToken } : {}),
  ...(serviceSecret ? { serviceSecret } : {}),
  faults: true,
  ...(checkout ? { checkout } : {}),
  ...(usage ? { usage } : {}),
  log: (line) => process.stdout.write(`${JSON.stringify(line)}\n`),
});

try {
  const { url } = await fake.listen(port, host);
  const checkoutLine = !checkout
    ? 'checkout disabled, /checkout answers 404'
    : `checkout served at /checkout; Pay verifies the provider notice and posts to the ${platform} platform`;
  const usageLine = usage
    ? `use link served at /use using the ${usageOperation} operation`
    : 'use disabled, /use answers 404';
  process.stdout.write(
    `fake-creator listening on ${url} (creator face behind the service secret; faults served at /fake/* behind the API token; ${checkoutLine}; ${usageLine})\n`,
  );
} catch (error) {
  process.stderr.write(
    `fake-creator failed to start: ${
      error instanceof Error ? error.message : String(error)
    }\n`,
  );
  process.exitCode = 1;
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void fake.close().finally(() => process.exit(0));
  });
}
