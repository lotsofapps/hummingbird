#!/usr/bin/env node
// Loopback fake for local development and the integration suite. See
// server.ts for the faces. This entrypoint only reads the environment, starts
// one process and stops it on a signal.
//
//   node apps/fake-creator/dist/index.js
//
// Environment: PORT (4100), HOST (127.0.0.1; set 0.0.0.0 in a container so a
// published port can reach it), CREATOR_TOKEN (dev-creator-token), CAPACITY
// (5), RESERVATION_TTL_SECONDS (3600), FAKE_FAULTS (unset: /fake/* answers
// 404; 1: serve the fault and report face), FAKE_ITEM_NAME,
// FAKE_ITEM_DESCRIPTION, FAKE_ITEM_IMAGE_URL.
//
// Checkout face: set PADDLE_NOTIFICATION_SECRET and CREATOR_API_KEY to serve
// /checkout; optional CHECKOUT_RETURN_URL. Unset, the routes answer 404. The
// fake verifies the provider notice with the notification secret and sends the
// paid notice with the creator API key. The platform is chosen here:
// NODE_ENV=production pins staging, anything else posts to the local platform.

import type { PlatformTarget } from 'hummingbird-creator-sdk';
import { createFakeCreator } from './server.js';
import type { FakeCheckoutOptions } from './server.js';

function integer(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value)) throw new Error(`${name} must be an integer`);
  return value;
}

function text(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw ? raw : undefined;
}

const port = integer('PORT', 4100);
if (port < 0 || port > 65535) throw new Error('PORT must be a port number');

// Loopback by default, as the dev scripts expect. A container sets 0.0.0.0 so
// the published port reaches the process instead of the container's loopback.
const host = process.env.HOST ?? '127.0.0.1';

const faults = process.env.FAKE_FAULTS === '1';

const notificationSecret = text('PADDLE_NOTIFICATION_SECRET');
const creatorApiKey = text('CREATOR_API_KEY');
const returnUrl = text('CHECKOUT_RETURN_URL');
// The render blueprint runs this service as production, and that service
// serves staging, so production pins the staging platform. Every other run is
// a local one. The SDK has no production default on purpose.
const platform: PlatformTarget =
  process.env.NODE_ENV === 'production' ? 'staging' : 'development';
const checkout: FakeCheckoutOptions | undefined =
  notificationSecret && creatorApiKey
    ? {
        notificationSecret,
        creatorApiKey,
        platform,
        ...(returnUrl ? { returnUrl } : {}),
      }
    : undefined;

const fake = createFakeCreator({
  creatorToken: process.env.CREATOR_TOKEN ?? 'dev-creator-token',
  capacity: integer('CAPACITY', 5),
  reservationTtlSeconds: integer('RESERVATION_TTL_SECONDS', 3600),
  faults,
  ...(checkout ? { checkout } : {}),
  log: (line) => process.stdout.write(`${JSON.stringify(line)}\n`),
  item: {
    ...(process.env.FAKE_ITEM_NAME ? { name: process.env.FAKE_ITEM_NAME } : {}),
    ...(process.env.FAKE_ITEM_DESCRIPTION
      ? { description: process.env.FAKE_ITEM_DESCRIPTION }
      : {}),
    ...(process.env.FAKE_ITEM_IMAGE_URL
      ? { image_url: process.env.FAKE_ITEM_IMAGE_URL }
      : {}),
  },
});

try {
  const { url } = await fake.listen(port, host);
  const checkoutLine = !checkout
    ? 'checkout disabled, /checkout answers 404'
    : `checkout served at /checkout; Pay verifies the provider notice and posts to the ${platform} platform`;
  process.stdout.write(
    `fake-creator listening on ${url} (${
      faults
        ? 'faults enabled, /fake/* is served'
        : 'faults disabled, /fake/* answers 404; set FAKE_FAULTS=1 to serve it'
    }; ${checkoutLine})\n`,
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
