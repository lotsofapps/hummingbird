#!/usr/bin/env node
// Creator endpoint contract check for the availability protocol.
//
//   CREATOR_ENDPOINT=https://creator.example/api \
//   HUMMINGBIRD_ENDPOINT_SECRET=<endpoint-secret> \
//   PRODUCT_REF=<product-ref> \
//   node scripts/creator-contract.mjs
//
// Run this against a test product before an item is published. The check asks
// the product's availability and the save-time probe. Exits non-zero when the
// endpoint breaks the contract.
//
// apps/fake-creator answers the same contract on the loopback interface:
//
//   PORT=4100 node apps/fake-creator/dist/index.js
//   CREATOR_ENDPOINT=http://127.0.0.1:4100 \
//   HUMMINGBIRD_ENDPOINT_SECRET=dev-endpoint-secret PRODUCT_REF=product-1 \
//   node scripts/creator-contract.mjs

const endpoint = (process.env.CREATOR_ENDPOINT ?? '').replace(/\/$/, '');
const token = process.env.HUMMINGBIRD_ENDPOINT_SECRET;
const productRef = process.env.PRODUCT_REF;

if (!endpoint) throw new Error('CREATOR_ENDPOINT is required');
if (!token) throw new Error('HUMMINGBIRD_ENDPOINT_SECRET is required');
if (!productRef) throw new Error('PRODUCT_REF is required');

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

function isAvailability(body) {
  if (typeof body !== 'object' || body === null) return false;
  if (typeof body.available !== 'boolean') return false;
  if (body.available) return true;
  return (
    body.reason === undefined ||
    (typeof body.reason === 'string' && body.reason.length <= 200)
  );
}

async function checkAvailability() {
  const name = 'availability';
  const body = await post('v1/availability', { product_ref: productRef });
  if (!isAvailability(body))
    return fail(name, 'response does not match the availability contract');
  pass(name);
}

async function checkProbe() {
  const name = 'probe';
  const body = await post('v1/availability', { product_ref: 'probe' });
  if (!isAvailability(body))
    return fail(name, 'probe does not match the availability contract');
  pass(name);
}

for (const check of [checkAvailability, checkProbe]) {
  try {
    await check();
  } catch (error) {
    fail('contract request', error.message);
  }
}

if (failures.length > 0) process.exitCode = 1;
else console.log('creator endpoint contract passed');
