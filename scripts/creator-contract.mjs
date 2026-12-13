#!/usr/bin/env node
// Creator endpoint contract check for the reservation protocol.
//
//   CREATOR_ENDPOINT=https://creator.example/api \
//   HUMMINGBIRD_SERVER_KEY=<server-key> \
//   PRODUCT_REF=<product-ref> \
//   CAPACITY=<reservations available for the product> \
//   node scripts/creator-contract.mjs
//
// Run this against a test product before an item is published. The check
// reserves and consumes real capacity: use a product whose reservations
// expire, and use a CAPACITY that the product can afford during the run.
// Exits non-zero when the endpoint breaks the contract.
//
// apps/fake-creator answers the same contract on the loopback interface:
//
//   PORT=4100 node apps/fake-creator/dist/index.js
//   CREATOR_ENDPOINT=http://127.0.0.1:4100/creator \
//   HUMMINGBIRD_SERVER_KEY=dev-server-key PRODUCT_REF=product-1 CAPACITY=1000 \
//   node scripts/creator-contract.mjs

const endpoint = (process.env.CREATOR_ENDPOINT ?? '').replace(/\/$/, '');
const token = process.env.HUMMINGBIRD_SERVER_KEY;
const productRef = process.env.PRODUCT_REF;
const capacity = Number(process.env.CAPACITY);

if (!endpoint) throw new Error('CREATOR_ENDPOINT is required');
if (!token) throw new Error('HUMMINGBIRD_SERVER_KEY is required');
if (!productRef) throw new Error('PRODUCT_REF is required');
if (!Number.isInteger(capacity) || capacity < 1)
  throw new Error('CAPACITY must be a positive integer');

const failures = [];

function fail(name, detail) {
  failures.push(name);
  console.log(`FAIL ${name}: ${detail}`);
}

function pass(name) {
  console.log(`PASS ${name}`);
}

async function post(path, body) {
  const response = await fetch(`${endpoint}/${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
}

function isReservation(body) {
  if (body?.status === 'unavailable') return true;
  return (
    body?.status === 'reserved' &&
    typeof body.reservation_id === 'string' &&
    body.reservation_id.length > 0 &&
    !Number.isNaN(Date.parse(body.expires_at))
  );
}

const runId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const attemptKey = (suffix) => `${runId}-${suffix}`;

async function checkMetadata() {
  const name = 'metadata';
  const body = await post('v1/metadata', { product_ref: productRef });
  if (
    body?.product_ref !== productRef ||
    typeof body.name !== 'string' ||
    typeof body.description !== 'string' ||
    typeof body.image_url !== 'string'
  )
    return fail(name, 'response does not match the metadata contract');
  pass(name);
}

async function checkAtomicCapacity() {
  const name = 'atomic capacity';
  const attempts = Array.from({ length: capacity + 1 }, (_, index) =>
    attemptKey(index),
  );
  const results = await Promise.all(
    attempts.map((key) =>
      post('v1/reservations', {
        product_ref: productRef,
        attempt_key: key,
      }).then(
        (body) => ({ key, body }),
        (error) => ({ key, error }),
      ),
    ),
  );
  for (const result of results)
    if (result.error)
      return fail(name, `${result.key}: ${result.error.message}`);
  const bodies = results.map((result) => result.body);
  if (!bodies.every(isReservation))
    return fail(name, 'a response does not match the reservation contract');
  const reserved = results.filter(
    (result) => result.body.status === 'reserved',
  );
  const unavailable = bodies.filter((body) => body.status === 'unavailable');
  if (reserved.length > capacity)
    return fail(
      name,
      `${reserved.length} reservations granted for capacity ${capacity}`,
    );
  if (unavailable.length === 0)
    return fail(name, 'capacity was exceeded without an unavailable result');
  pass(name);
  return reserved[0];
}

async function checkReserveIdempotency(reserved) {
  const name = 'reserve idempotency';
  const repeat = await post('v1/reservations', {
    product_ref: productRef,
    attempt_key: reserved.key,
  });
  if (
    repeat.status !== 'reserved' ||
    repeat.reservation_id !== reserved.body.reservation_id ||
    repeat.expires_at !== reserved.body.expires_at
  )
    return fail(name, 'a repeated attempt key returned a different result');
  pass(name);
}

async function checkConfirmation(reserved) {
  const name = 'confirmation idempotency';
  const input = {
    reservation_id: reserved.body.reservation_id,
    confirmation_key: attemptKey('confirmation'),
  };
  const first = await post('v1/reservations/confirm', input);
  const second = await post('v1/reservations/confirm', input);
  if (first.status !== 'consumed' || second.status !== 'consumed')
    return fail(
      name,
      `confirmation returned ${first.status} then ${second.status}`,
    );
  pass(name);
}

async function checkUnknownConfirmation() {
  const name = 'unknown confirmation';
  const body = await post('v1/reservations/confirm', {
    reservation_id: attemptKey('missing'),
    confirmation_key: attemptKey('missing-confirmation'),
  });
  if (!['expired', 'unknown'].includes(body.status))
    return fail(name, `unknown reservation returned ${body.status}`);
  pass(name);
}

const reserved = await (async () => {
  try {
    await checkMetadata();
    return await checkAtomicCapacity();
  } catch (error) {
    fail('metadata and capacity', error.message);
    return null;
  }
})();

if (reserved) {
  for (const check of [
    () => checkReserveIdempotency(reserved),
    () => checkConfirmation(reserved),
    checkUnknownConfirmation,
  ]) {
    try {
      await check();
    } catch (error) {
      fail('contract request', error.message);
    }
  }
}

if (failures.length > 0) process.exitCode = 1;
else console.log('creator endpoint contract passed');
