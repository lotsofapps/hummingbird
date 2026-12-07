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
// Checkout face: set HUMMING_BIRD_BASE_URL, PADDLE_CONNECTION_ID and
// PADDLE_WEBHOOK_SECRET together to serve /checkout; optional
// PADDLE_BUSINESS_ID and CHECKOUT_RETURN_URL. Set none of the three and the
// routes answer 404. A partial set is a startup error that names the missing
// variables and never a value.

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

const hummingbirdBaseUrl = text('HUMMING_BIRD_BASE_URL');
const connectionId = text('PADDLE_CONNECTION_ID');
const webhookSecret = text('PADDLE_WEBHOOK_SECRET');
const configured = [hummingbirdBaseUrl, connectionId, webhookSecret].filter(
  Boolean,
).length;
if (configured > 0 && configured < 3) {
  const missing = [
    ...(hummingbirdBaseUrl ? [] : ['HUMMING_BIRD_BASE_URL']),
    ...(connectionId ? [] : ['PADDLE_CONNECTION_ID']),
    ...(webhookSecret ? [] : ['PADDLE_WEBHOOK_SECRET']),
  ];
  throw new Error(
    `checkout is partly configured; set ${missing.join(', ')} too`,
  );
}
const businessId = text('PADDLE_BUSINESS_ID');
const returnUrl = text('CHECKOUT_RETURN_URL');
const checkout: FakeCheckoutOptions | undefined =
  hummingbirdBaseUrl && connectionId && webhookSecret
    ? {
        hummingbirdBaseUrl,
        connectionId,
        webhookSecret,
        ...(businessId ? { sellerId: businessId } : {}),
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
  process.stdout.write(
    `fake-creator listening on ${url} (${
      faults
        ? 'faults enabled, /fake/* is served'
        : 'faults disabled, /fake/* answers 404; set FAKE_FAULTS=1 to serve it'
    }; ${
      checkout
        ? 'checkout served at /checkout'
        : 'checkout disabled, /checkout answers 404'
    })\n`,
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
