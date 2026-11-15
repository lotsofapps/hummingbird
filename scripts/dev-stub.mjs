#!/usr/bin/env node
// Local development stub for the two outbound dependencies the buyer path calls.
//
//   POST /creator/v1/metadata              creator display metadata
//   POST /creator/v1/reservations          atomic, idempotent reservation
//   POST /creator/v1/reservations/confirm  reservation confirmation
//   POST /paddle/transactions              Paddle transaction creation
//   GET  /stub/report                      counters and the last transaction
//                                           for the smoke check
//
// The creator routes enforce the bearer token so a misconfigured connection
// fails the same way a real creator endpoint would. Reservations are granted
// from CAPACITY and expire after RESERVATION_TTL_SECONDS.
//
//   node scripts/dev-stub.mjs
//
// Environment: PORT (4100), CREATOR_TOKEN (dev-creator-token), CAPACITY (5),
// RESERVATION_TTL_SECONDS (3600, longer than the provider checkout lifetime),
// STUB_ITEM_NAME, STUB_ITEM_DESCRIPTION, STUB_ITEM_IMAGE_URL.

import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 4100);
const creatorToken = process.env.CREATOR_TOKEN ?? 'dev-creator-token';
const capacity = Number(process.env.CAPACITY ?? 5);
const reservationTtlSeconds = Number(
  process.env.RESERVATION_TTL_SECONDS ?? 3600,
);
const item = {
  name: process.env.STUB_ITEM_NAME ?? 'Local stub item',
  description:
    process.env.STUB_ITEM_DESCRIPTION ??
    'Served by scripts/dev-stub.mjs on the loopback interface.',
  image_url:
    process.env.STUB_ITEM_IMAGE_URL ?? 'https://img.example/dev-stub.png',
};
const maxBodyBytes = 64 * 1024;

if (!Number.isInteger(port) || port < 0 || port > 65535)
  throw new Error('PORT must be a port number');
if (!Number.isInteger(capacity) || capacity < 1)
  throw new Error('CAPACITY must be a positive integer');
if (!Number.isInteger(reservationTtlSeconds) || reservationTtlSeconds < 1)
  throw new Error('RESERVATION_TTL_SECONDS must be a positive integer');

const reservations = new Map();
const counters = {
  metadata_fetches: 0,
  reservation_requests: 0,
  confirmations: 0,
  transactions: 0,
};
let granted = 0;
let lastTransaction = null;

function send(response, status, body) {
  const text = body === undefined ? '' : JSON.stringify(body);
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(text);
}

async function readJson(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > maxBodyBytes) throw new Error('body too large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return null;
  return JSON.parse(text);
}

function unauthorized(request) {
  return (request.headers.authorization ?? '') !== `Bearer ${creatorToken}`;
}

function expiresIn() {
  return new Date(Date.now() + reservationTtlSeconds * 1000).toISOString();
}

function reserve(body) {
  const productRef = body?.product_ref;
  const attemptKey = body?.attempt_key;
  if (typeof productRef !== 'string' || !productRef)
    return { status: 400, body: { error: 'product_ref is required' } };
  if (typeof attemptKey !== 'string' || !attemptKey)
    return { status: 400, body: { error: 'attempt_key is required' } };
  const recorded = reservations.get(attemptKey);
  if (recorded)
    return {
      status: 200,
      body: {
        status: 'reserved',
        reservation_id: recorded.reservationId,
        expires_at: recorded.expiresAt,
      },
    };
  if (granted >= capacity)
    return { status: 200, body: { status: 'unavailable' } };
  granted += 1;
  const reservation = {
    reservationId: `reservation-${granted}`,
    expiresAt: expiresIn(),
    confirmed: false,
  };
  reservations.set(attemptKey, reservation);
  return {
    status: 200,
    body: {
      status: 'reserved',
      reservation_id: reservation.reservationId,
      expires_at: reservation.expiresAt,
    },
  };
}

function confirm(body) {
  const reservationId = body?.reservation_id;
  if (typeof reservationId !== 'string' || !reservationId)
    return { status: 400, body: { error: 'reservation_id is required' } };
  const reservation = [...reservations.values()].find(
    (candidate) => candidate.reservationId === reservationId,
  );
  if (!reservation) return { status: 200, body: { status: 'unknown' } };
  if (Date.parse(reservation.expiresAt) <= Date.now())
    return { status: 200, body: { status: 'expired' } };
  reservation.confirmed = true;
  return { status: 200, body: { status: 'consumed' } };
}

const routes = new Map([
  [
    'POST /creator/v1/metadata',
    async (request) => {
      counters.metadata_fetches += 1;
      if (unauthorized(request))
        return { status: 401, body: { error: 'unauthorized' } };
      const body = await readJson(request);
      const productRef = body?.product_ref;
      if (typeof productRef !== 'string' || !productRef)
        return { status: 400, body: { error: 'product_ref is required' } };
      return { status: 200, body: { product_ref: productRef, ...item } };
    },
  ],
  [
    'POST /creator/v1/reservations',
    async (request) => {
      counters.reservation_requests += 1;
      if (unauthorized(request))
        return { status: 401, body: { error: 'unauthorized' } };
      return reserve(await readJson(request));
    },
  ],
  [
    'POST /creator/v1/reservations/confirm',
    async (request) => {
      counters.confirmations += 1;
      if (unauthorized(request))
        return { status: 401, body: { error: 'unauthorized' } };
      return confirm(await readJson(request));
    },
  ],
  [
    'POST /paddle/transactions',
    async (request) => {
      const body = await readJson(request);
      counters.transactions += 1;
      const id = `txn_stub_${counters.transactions}`;
      lastTransaction = {
        id,
        custom_data: body?.custom_data ?? null,
        checkout_url: `https://sandbox-checkout.invalid/${id}`,
      };
      return {
        status: 200,
        body: {
          data: {
            id,
            checkout: { url: lastTransaction.checkout_url },
          },
        },
      };
    },
  ],
  [
    'GET /stub/report',
    async () => ({
      status: 200,
      body: {
        ...counters,
        granted,
        capacity,
        last_transaction: lastTransaction,
        open_reservations: [...reservations.values()].filter(
          (reservation) => !reservation.confirmed,
        ).length,
      },
    }),
  ],
]);

const server = createServer((request, response) => {
  const route = `${request.method} ${(request.url ?? '').split('?')[0]}`;
  const handler = routes.get(route);
  void (async () => {
    if (!handler) {
      response.writeHead(404).end();
      process.stderr.write(`[dev-stub] ${route} 404\n`);
      return;
    }
    const result = await handler(request);
    send(response, result.status, result.body);
    process.stderr.write(`[dev-stub] ${route} ${result.status}\n`);
  })().catch((error) => {
    if (!response.headersSent) send(response, 400, { error: error.message });
    process.stderr.write(`[dev-stub] ${route} failed: ${error.message}\n`);
  });
});

server.listen(port, '127.0.0.1', () => {
  const address = server.address();
  process.stdout.write(
    `dev-stub listening on http://127.0.0.1:${address.port}\n`,
  );
});
