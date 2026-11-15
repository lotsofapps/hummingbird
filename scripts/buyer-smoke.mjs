#!/usr/bin/env node
// Buyer-path smoke check against a live Creator API and a local stub.
//
//   OPERATOR_TOKEN=<token> DATABASE_URL=<url> COMMERCE_ENCRYPTION_KEY=<hex> \
//   node scripts/buyer-smoke.mjs
//
// The script provisions a fresh creator and its creator and Paddle connections,
// creates and publishes an item, reads it as a buyer, and drives checkout until
// the Paddle transaction is created. The Creator API must run with
// CREATOR_ENDPOINT_ALLOWLIST naming the stub origin and PADDLE_API_BASE pointing
// at the stub; see docs/operations.md. Exits non-zero on any failure.
//
// Environment: BASE_URL (http://127.0.0.1:3000), OPERATOR_TOKEN (required),
// STUB_PORT (4100), DATABASE_URL and COMMERCE_ENCRYPTION_KEY (required by the
// provisioning CLI).

import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const baseUrl = (process.env.BASE_URL ?? 'http://127.0.0.1:3000').replace(
  /\/$/,
  '',
);
const operatorToken = process.env.OPERATOR_TOKEN;
const stubPort = Number(process.env.STUB_PORT ?? 4100);
const stubToken = 'dev-creator-token';
const repoRoot = fileURLToPath(new URL('../', import.meta.url));

if (!operatorToken) throw new Error('OPERATOR_TOKEN is required');
if (!process.env.DATABASE_URL)
  throw new Error('DATABASE_URL is required by the provisioning CLI');
if (!process.env.COMMERCE_ENCRYPTION_KEY)
  throw new Error(
    'COMMERCE_ENCRYPTION_KEY is required by the provisioning CLI',
  );
if (!Number.isInteger(stubPort) || stubPort < 1 || stubPort > 65535)
  throw new Error('STUB_PORT must be a port number');

const stubUrl = `http://127.0.0.1:${stubPort}`;
const creatorEndpoint = `${stubUrl}/creator`;
const runId = Date.now().toString(36);
const failures = [];

function fail(name, detail) {
  failures.push(name);
  console.log(`FAIL ${name}: ${detail}`);
}

function pass(name, detail) {
  console.log(`PASS ${name}: ${detail}`);
}

async function call(method, path, body, headers = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }
  if (!response.ok)
    throw new Error(
      `${method} ${path} returned ${response.status}: ${text.slice(0, 200)}`,
    );
  return payload;
}

async function stubReport() {
  const response = await fetch(`${stubUrl}/stub/report`, {
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`stub report returned ${response.status}`);
  return response.json();
}

async function stubIsRunning() {
  try {
    const response = await fetch(`${stubUrl}/stub/report`, {
      signal: AbortSignal.timeout(1_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function startStub() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/dev-stub.mjs'], {
      cwd: repoRoot,
      env: {
        ...process.env,
        PORT: String(stubPort),
        CREATOR_TOKEN: stubToken,
        RESERVATION_TTL_SECONDS: '3600',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let started = false;
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('the stub did not start'));
    }, 10_000);
    child.once('exit', (code) => {
      if (started) return;
      clearTimeout(timer);
      reject(
        new Error(
          `the stub exited with ${code}; is port ${stubPort} already in use by something else?`,
        ),
      );
    });
    child.stdout.setEncoding('utf8');
    child.stdout.once('data', () => {
      started = true;
      clearTimeout(timer);
      resolve(child);
    });
  });
}

function provision(args, env) {
  return execFileSync(
    'pnpm',
    ['--filter', '@flea-market/creator-api', 'provision-connection', ...args],
    {
      cwd: repoRoot,
      env: { ...process.env, ...env },
      encoding: 'utf8',
      timeout: 60_000,
    },
  ).trim();
}

let stubChild = null;
try {
  if (await stubIsRunning()) {
    pass('stub', `reusing the stub at ${stubUrl}`);
  } else {
    stubChild = await startStub();
    pass('stub', `started the stub at ${stubUrl}`);
  }

  const creator = await call(
    'POST',
    '/v1/operator/creators',
    { issuer: 'https://local.smoke', subject: `smoke-${runId}` },
    { authorization: `Bearer ${operatorToken}` },
  );
  const creatorAuth = { authorization: `Bearer ${creator.api_key}` };
  pass('creator', creator.creator_id);

  const creatorConnectionId = provision(
    ['creator', creator.creator_id, 'smoke', creatorEndpoint],
    { CREATOR_BEARER_TOKEN: stubToken },
  );
  pass('creator connection', creatorConnectionId);

  const providerConnectionId = provision(
    ['paddle', creator.creator_id, 'smoke', 'seller_local_smoke'],
    {
      PADDLE_API_KEY: 'pdl_local_smoke',
      PADDLE_WEBHOOK_SECRET: 'pdl_ntfset_local_smoke',
    },
  );
  pass('paddle connection', providerConnectionId);

  const plan = await call(
    'POST',
    '/v1/plans',
    {
      name: `smoke plan ${runId}`,
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { answer: 1 },
    },
    creatorAuth,
  );
  pass('plan', `version ${plan.version} at ${plan.price_minor} USD`);

  const item = await call(
    'POST',
    '/v1/items',
    {
      slug: `smoke-${runId}`,
      plan_version_id: plan.id,
      provider: 'paddle',
      product_ref: 'product-1',
      endpoint_url: creatorEndpoint,
      creator_connection_id: creatorConnectionId,
      provider_connection_id: providerConnectionId,
      display_metadata: {
        name: 'Placeholder item',
        description: 'Replaced by the creator endpoint on publish.',
        image_url: 'https://img.example/placeholder.png',
      },
    },
    creatorAuth,
  );
  pass('item', item.slug);

  const published = await call(
    'POST',
    `/v1/items/${item.id}/publish`,
    undefined,
    creatorAuth,
  );
  if (!published.published_at)
    throw new Error('publish returned no published_at');
  pass('publish', published.display_metadata.name);

  const publicItem = await call('GET', `/v1/public/items/${item.slug}`);
  if (publicItem.name !== published.display_metadata.name)
    throw new Error('the public item does not show the published metadata');
  pass('public item', `${publicItem.name} at ${publicItem.price_minor} USD`);

  const before = await stubReport();
  const checkout = await call('POST', '/v1/public/checkouts', {
    sellable_item_slug: item.slug,
    idempotency_key: randomUUID(),
  });
  const checkoutUrl = new URL(checkout.checkout_url);
  if (checkoutUrl.protocol !== 'https:')
    throw new Error(`checkout URL is not HTTPS: ${checkout.checkout_url}`);
  pass('checkout', `order ${checkout.order_id} at ${checkout.checkout_url}`);

  // Counters accumulate across runs when the stub is reused, so compare with
  // the report taken before this checkout.
  const after = await stubReport();
  const since = (name) => after[name] - before[name];
  if (since('reservation_requests') !== 1)
    throw new Error(
      `the creator stub received ${since('reservation_requests')} reservation requests`,
    );
  if (since('granted') !== 1)
    throw new Error(
      `the creator stub granted ${since('granted')} reservations`,
    );
  if (since('transactions') !== 1)
    throw new Error(
      `the Paddle stub received ${since('transactions')} transactions`,
    );
  pass('provider boundary', 'one reservation, one Paddle transaction');
} catch (error) {
  fail('smoke', error.message);
} finally {
  if (stubChild) stubChild.kill();
}

if (failures.length > 0) {
  console.log(`buyer path failed at ${failures[0]}`);
  process.exitCode = 1;
} else {
  console.log('buyer path passed');
}
