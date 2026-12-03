#!/usr/bin/env node
// Buyer and metering smoke check against a live Creator API, a live Usage API
// and the fake creator.
//
//   OPERATOR_TOKEN=<token> DATABASE_URL=<url> COMMERCE_ENCRYPTION_KEY=<hex> \
//   node scripts/buyer-smoke.mjs
//
// The script provisions a fresh creator and its creator and Paddle connections,
// creates and publishes an item, reads it as a buyer, drives checkout until the
// Paddle transaction is created, then sends a signed Paddle
// transaction.completed callback and repeats it. It redeems the claim code for
// an entitlement, repeats the redemption to prove the refusal, and drives the
// Usage API through authorize, settle and release. The Creator API must run
// with CREATOR_ENDPOINT_ALLOWLIST naming the fake origin and PADDLE_API_BASE
// pointing at the fake; the Usage API must run against the same database. See
// docs/operations.md. scripts/smoke-local.sh brings both up in one command.
// Exits non-zero on any failure.
//
// Environment: BASE_URL (http://127.0.0.1:3000), USAGE_BASE_URL
// (http://127.0.0.1:3001), OPERATOR_TOKEN (required), FAKE_PORT (4100),
// PADDLE_WEBHOOK_SECRET (pdl_ntfset_local_smoke), DATABASE_URL and
// COMMERCE_ENCRYPTION_KEY (required by the provisioning CLI).

import { execFileSync, spawn } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const baseUrl = (process.env.BASE_URL ?? 'http://127.0.0.1:3000').replace(
  /\/$/,
  '',
);
const usageBaseUrl = (
  process.env.USAGE_BASE_URL ?? 'http://127.0.0.1:3001'
).replace(/\/$/, '');
const operatorToken = process.env.OPERATOR_TOKEN;
const fakePort = Number(process.env.FAKE_PORT ?? 4100);
const fakeToken = 'dev-creator-token';
const paddleAccountId = 'seller_local_smoke';
const paddleApiKey = 'pdl_local_smoke';
const paddleWebhookSecret =
  process.env.PADDLE_WEBHOOK_SECRET ?? 'pdl_ntfset_local_smoke';
const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const quota = 100;

if (!operatorToken) throw new Error('OPERATOR_TOKEN is required');
if (!process.env.DATABASE_URL)
  throw new Error('DATABASE_URL is required by the provisioning CLI');
if (!process.env.COMMERCE_ENCRYPTION_KEY)
  throw new Error(
    'COMMERCE_ENCRYPTION_KEY is required by the provisioning CLI',
  );
if (!Number.isInteger(fakePort) || fakePort < 1 || fakePort > 65535)
  throw new Error('FAKE_PORT must be a port number');

const fakeUrl = `http://127.0.0.1:${fakePort}`;
const creatorEndpoint = `${fakeUrl}/creator`;
const runId = Date.now().toString(36);
const failures = [];

function fail(name, detail) {
  failures.push(name);
  console.log(`FAIL ${name}: ${detail}`);
}

function pass(name, detail) {
  console.log(`PASS ${name}: ${detail}`);
}

async function send(base, method, path, options = {}) {
  const { body, rawBody, headers = {} } = options;
  const text =
    rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(text === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: text,
    signal: AbortSignal.timeout(10_000),
  });
  const responseText = await response.text();
  let payload = null;
  try {
    payload = responseText ? JSON.parse(responseText) : null;
  } catch {
    payload = responseText;
  }
  return { status: response.status, payload, headers: response.headers };
}

async function call(method, path, body, headers = {}) {
  const response = await send(baseUrl, method, path, { body, headers });
  if (response.status >= 400)
    throw new Error(
      `${method} ${path} returned ${response.status}: ${JSON.stringify(
        response.payload,
      ).slice(0, 200)}`,
    );
  return response;
}

async function usage(method, path, body, headers = {}) {
  const response = await send(usageBaseUrl, method, path, { body, headers });
  if (response.status >= 400)
    throw new Error(
      `usage ${method} ${path} returned ${response.status}: ${JSON.stringify(
        response.payload,
      ).slice(0, 200)}`,
    );
  return response.payload;
}

async function waitFor(name, read, accept, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (accept(value)) return value;
    if (Date.now() > deadline)
      throw new Error(
        `${name} did not settle within ${timeoutMs} ms: ${JSON.stringify(value)}`,
      );
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

async function fakeReport() {
  const response = await fetch(`${fakeUrl}/fake/report`, {
    signal: AbortSignal.timeout(5_000),
  });
  if (response.status === 404)
    throw new Error(
      'fake creator report returned 404; start the fake with FAKE_FAULTS=1',
    );
  if (!response.ok)
    throw new Error(`fake creator report returned ${response.status}`);
  return response.json();
}

async function fakeIsRunning() {
  try {
    const response = await fetch(`${fakeUrl}/health`, {
      signal: AbortSignal.timeout(1_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function startFake() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['apps/fake-creator/dist/index.js'], {
      cwd: repoRoot,
      env: {
        ...process.env,
        PORT: String(fakePort),
        CREATOR_TOKEN: fakeToken,
        RESERVATION_TTL_SECONDS: '3600',
        FAKE_FAULTS: '1',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let started = false;
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('the fake creator did not start'));
    }, 10_000);
    child.once('exit', (code) => {
      if (started) return;
      clearTimeout(timer);
      reject(
        new Error(
          `the fake creator exited with ${code}; is port ${fakePort} already in use by something else?`,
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

// Paddle signs `<timestamp>:<raw body>` with HMAC-SHA256 and sends both parts in
// the paddle-signature header. apps/creator-api/src/server.ts passes the raw
// body through untouched and packages/providers/src/paddle.ts verifies it with
// a five-second clock tolerance, so the timestamp must be the current one.
function paddleSignature(rawBody) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac('sha256', paddleWebhookSecret)
    .update(`${timestamp}:${rawBody}`)
    .digest('hex');
  return `ts=${timestamp};h1=${digest}`;
}

function completedEvent(input) {
  return JSON.stringify({
    event_id: input.eventId,
    event_type: 'transaction.completed',
    data: {
      id: input.transactionId,
      business_id: paddleAccountId,
      custom_data: { order_id: input.orderId },
      details: { totals: { subtotal: String(input.amountMinor) } },
      currency_code: input.currency,
    },
  });
}

async function sendCallback(connectionId, rawBody) {
  return send(
    baseUrl,
    'POST',
    `/v1/public/provider-callbacks/paddle/${connectionId}`,
    {
      rawBody,
      headers: { 'paddle-signature': paddleSignature(rawBody) },
    },
  );
}

function purchaseHandleFrom(headers) {
  const cookie = headers.getSetCookie?.() ?? [headers.get('set-cookie') ?? ''];
  for (const entry of cookie) {
    const match = /(?:^|;\s*)fm_purchase=([^;]+)/.exec(entry);
    if (match) return match[1];
  }
  return null;
}

let fakeChild = null;
try {
  if (await fakeIsRunning()) {
    pass('fake creator', `reusing the fake creator at ${fakeUrl}`);
  } else {
    fakeChild = await startFake();
    pass('fake creator', `started the fake creator at ${fakeUrl}`);
  }

  const creator = (
    await call(
      'POST',
      '/v1/operator/creators',
      { issuer: 'https://local.smoke', subject: `smoke-${runId}` },
      { authorization: `Bearer ${operatorToken}` },
    )
  ).payload;
  const creatorAuth = { authorization: `Bearer ${creator.api_key}` };
  pass('creator', creator.creator_id);

  const project = (
    await call('POST', '/v1/projects', { name: `smoke ${runId}` }, creatorAuth)
  ).payload;
  pass('project', project.id);

  const creatorConnectionId = provision(
    ['creator', creator.creator_id, 'smoke', project.id, creatorEndpoint],
    { CREATOR_BEARER_TOKEN: fakeToken },
  );
  pass('creator connection', creatorConnectionId);

  const providerConnectionId = provision(
    ['paddle', creator.creator_id, 'smoke', paddleAccountId],
    {
      PADDLE_API_KEY: paddleApiKey,
      PADDLE_WEBHOOK_SECRET: paddleWebhookSecret,
    },
  );
  pass('paddle connection', providerConnectionId);

  const plan = (
    await call(
      'POST',
      '/v1/plans',
      {
        project_id: project.id,
        name: `smoke plan ${runId}`,
        price_minor: 500,
        currency: 'USD',
        quota,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        // `maximum` holds the whole budget in one call, `over_budget` asks for
        // more than the entitlement can ever hold, and `answer` is the cheap
        // operation the settle and release phases use.
        operations: { answer: 1, maximum: quota, over_budget: quota + 1 },
      },
      creatorAuth,
    )
  ).payload;
  pass('plan', `version ${plan.version} at ${plan.price_minor} USD`);

  const item = (
    await call(
      'POST',
      '/v1/items',
      {
        project_id: project.id,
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
    )
  ).payload;
  pass('item', item.slug);

  const published = (
    await call(
      'POST',
      `/v1/items/${item.id}/publish?project_id=${project.id}`,
      undefined,
      creatorAuth,
    )
  ).payload;
  if (!published.published_at)
    throw new Error('publish returned no published_at');
  pass('publish', published.display_metadata.name);

  const publicItem = (await call('GET', `/v1/public/items/${item.slug}`))
    .payload;
  if (publicItem.name !== published.display_metadata.name)
    throw new Error('the public item does not show the published metadata');
  pass('public item', `${publicItem.name} at ${publicItem.price_minor} USD`);

  const before = await fakeReport();
  const checkoutResponse = await call('POST', '/v1/public/checkouts', {
    sellable_item_slug: item.slug,
    idempotency_key: randomUUID(),
  });
  const checkout = checkoutResponse.payload;
  const purchaseHandle = purchaseHandleFrom(checkoutResponse.headers);
  if (!purchaseHandle)
    throw new Error('checkout returned no fm_purchase handle');
  const checkoutUrl = new URL(checkout.checkout_url);
  if (checkoutUrl.protocol !== 'https:')
    throw new Error(`checkout URL is not HTTPS: ${checkout.checkout_url}`);
  pass('checkout', `order ${checkout.order_id} at ${checkout.checkout_url}`);

  // Counters accumulate across runs when the fake is reused, so compare with
  // the report taken before this checkout.
  const after = await fakeReport();
  const since = (route) =>
    (after.calls?.[route] ?? 0) - (before.calls?.[route] ?? 0);
  if (since('POST /creator/v1/reservations') !== 1)
    throw new Error(
      `the fake creator received ${since('POST /creator/v1/reservations')} reservation requests`,
    );
  const grantedSince =
    (after.reservations?.granted ?? 0) - (before.reservations?.granted ?? 0);
  if (grantedSince !== 1)
    throw new Error(`the fake creator granted ${grantedSince} reservations`);
  if (since('POST /paddle/transactions') !== 1)
    throw new Error(
      `the fake Paddle boundary received ${since('POST /paddle/transactions')} transactions`,
    );
  pass('provider boundary', 'one reservation, one Paddle transaction');

  // Phase: signed provider callback. The fake reports the transaction the way
  // a provider dashboard does, so the event names the same transaction the
  // buyer was sent to.
  const transaction = after.last_transaction;
  if (!transaction?.id)
    throw new Error('the fake reported no Paddle transaction');
  if (transaction.custom_data?.order_id !== checkout.order_id)
    throw new Error(
      'the Paddle transaction does not carry this order in custom_data',
    );
  const checkoutTransactionId = checkoutUrl.pathname.replace(/^\//, '');
  if (checkoutTransactionId !== transaction.id)
    throw new Error('the checkout URL does not name the Paddle transaction');

  const eventId = `evt_${randomUUID()}`;
  const event = completedEvent({
    eventId,
    transactionId: transaction.id,
    orderId: checkout.order_id,
    amountMinor: publicItem.price_minor,
    currency: publicItem.currency,
  });

  const callback = await sendCallback(providerConnectionId, event);
  if (callback.status !== 200)
    throw new Error(
      `the signed callback returned ${callback.status}: ${JSON.stringify(
        callback.payload,
      ).slice(0, 200)}`,
    );
  if (callback.payload?.duplicate !== false)
    throw new Error('the first callback was treated as a duplicate');
  pass('payment callback', `accepted the signed event ${eventId}`);

  const readPurchase = async () =>
    (
      await call('GET', '/v1/public/purchase', undefined, {
        authorization: `Bearer ${purchaseHandle}`,
      })
    ).payload;
  const paid = await waitFor(
    'the purchase status',
    readPurchase,
    (status) => status?.payment_status === 'paid' && Boolean(status.claim_code),
  );
  if (paid.fulfillment_status !== 'fulfilled')
    throw new Error(
      `a paid order was left in ${paid.fulfillment_status}; the reservation confirmation did not run`,
    );
  const claimCode = paid.claim_code;
  pass(
    'paid order',
    `payment ${paid.payment_status}, fulfillment ${paid.fulfillment_status}, one claim code`,
  );

  const orderView = (
    await call('GET', `/v1/orders/${checkout.order_id}`, undefined, creatorAuth)
  ).payload;
  if (orderView.payment_status !== 'paid')
    throw new Error('the creator order view does not show the payment');
  const entitlementsBefore = (
    await call('GET', '/v1/entitlements?limit=100', undefined, creatorAuth)
  ).payload;
  if (entitlementsBefore.some((entry) => entry.order_id === checkout.order_id))
    throw new Error('an entitlement exists before the claim was redeemed');
  pass('fulfillment', 'no entitlement exists until the claim is redeemed');

  // Phase: the same callback again changes nothing.
  const beforeRepeat = await fakeReport();
  const repeat = await sendCallback(providerConnectionId, event);
  if (repeat.status !== 200)
    throw new Error(
      `the repeated callback returned ${repeat.status}: ${JSON.stringify(
        repeat.payload,
      ).slice(0, 200)}`,
    );
  if (repeat.payload?.duplicate !== true)
    throw new Error('the repeated callback was not reported as a duplicate');
  const repeated = await readPurchase();
  if (
    repeated.claim_code !== claimCode ||
    repeated.payment_status !== paid.payment_status ||
    repeated.fulfillment_status !== paid.fulfillment_status
  )
    throw new Error('the repeated callback changed the purchase status');
  const afterRepeat = await fakeReport();
  for (const route of [
    'POST /creator/v1/reservations',
    'POST /creator/v1/reservations/confirm',
  ]) {
    if (
      (afterRepeat.calls?.[route] ?? 0) !== (beforeRepeat.calls?.[route] ?? 0)
    )
      throw new Error(`the repeated callback sent another ${route}`);
  }
  pass('idempotent callback', 'same status, no second confirmation');

  // Phase: claim redemption.
  const redemption = (
    await call('POST', '/v1/public/claims/redeem', { claim_code: claimCode })
  ).payload;
  if (!redemption.entitlement_id || !redemption.access_secret)
    throw new Error('the redemption returned no entitlement or access secret');
  if (Number.isNaN(Date.parse(redemption.expires_at)))
    throw new Error('the redemption returned no expiry');
  pass('claim redeemed', `entitlement ${redemption.entitlement_id}`);

  const entitlements = (
    await call('GET', '/v1/entitlements?limit=100', undefined, creatorAuth)
  ).payload;
  const issued = entitlements.filter(
    (entry) => entry.order_id === checkout.order_id,
  );
  if (issued.length !== 1)
    throw new Error(
      `the order produced ${issued.length} entitlements instead of one`,
    );
  if (issued[0].quota !== plan.quota)
    throw new Error(
      `the entitlement carries ${issued[0].quota} units instead of the plan budget ${plan.quota}`,
    );
  if (issued[0].revoked_at !== null)
    throw new Error('the new entitlement is revoked');
  pass(
    'entitlement',
    `${issued[0].id} with the plan budget ${issued[0].quota}`,
  );

  const usageAuth = { authorization: `Bearer ${creator.api_key}` };
  const entitlementId = redemption.entitlement_id;
  const accessSecret = redemption.access_secret;
  const balance = () =>
    usage(
      'GET',
      `/v1/entitlements/${entitlementId}/balance`,
      undefined,
      usageAuth,
    );
  const opening = await waitFor(
    'the entitlement balance',
    balance,
    (value) => value?.remaining === quota,
  );
  if (opening.held !== 0 || opening.state !== 'active')
    throw new Error(
      `the fresh entitlement is ${opening.state} with ${opening.held} held`,
    );
  pass('budget', `${opening.remaining} units, state ${opening.state}`);

  const secondRedemption = await send(
    baseUrl,
    'POST',
    '/v1/public/claims/redeem',
    { body: { claim_code: claimCode } },
  );
  if (secondRedemption.status !== 409)
    throw new Error(
      `a second redemption returned ${secondRedemption.status} instead of 409`,
    );
  if (secondRedemption.payload?.code !== 'conflict')
    throw new Error('a second redemption was not refused as a conflict');
  pass('second redemption', 'refused with 409 conflict');

  // Phase: metering. Over-budget is a decision, not a refusal: HTTP 200 with
  // `decision: "denied"` and the budget untouched.
  const denied = await usage(
    'POST',
    '/v1/usage/authorize',
    {
      entitlement_id: entitlementId,
      access_secret: accessSecret,
      operation: 'over_budget',
      idempotency_key: randomUUID(),
    },
    usageAuth,
  );
  if (denied.decision !== 'denied')
    throw new Error('an over-budget authorize was not denied');
  if (denied.remaining !== quota)
    throw new Error(
      `a denied authorize changed the budget to ${denied.remaining}`,
    );
  pass('over budget', `denied, ${denied.remaining} units remain`);

  const maximum = await usage(
    'POST',
    '/v1/usage/authorize',
    {
      entitlement_id: entitlementId,
      access_secret: accessSecret,
      operation: 'maximum',
      idempotency_key: randomUUID(),
    },
    usageAuth,
  );
  if (maximum.decision !== 'allowed')
    throw new Error('the maximum authorize was not allowed');
  if (maximum.units_held !== quota || maximum.remaining !== 0)
    throw new Error(
      `the maximum authorize held ${maximum.units_held} and left ${maximum.remaining}`,
    );
  const held = await balance();
  if (held.remaining !== 0 || held.held !== quota)
    throw new Error(
      `the balance shows ${held.remaining} remaining and ${held.held} held while the full budget is held`,
    );
  pass(
    'maximum authorize',
    `held ${maximum.units_held} of ${quota}, ${maximum.remaining} remain`,
  );

  const settleUnits = 60;
  const settled = await usage(
    'POST',
    '/v1/usage/settle',
    {
      hold_id: maximum.hold_id,
      actual_units: settleUnits,
      idempotency_key: randomUUID(),
    },
    usageAuth,
  );
  const expectedRemaining = quota - settleUnits;
  if (settled.settled !== settleUnits)
    throw new Error(`settle reported ${settled.settled} units`);
  if (settled.units_returned !== quota - settleUnits)
    throw new Error(
      `settle returned ${settled.units_returned} units instead of ${quota - settleUnits}`,
    );
  if (settled.remaining !== expectedRemaining)
    throw new Error(
      `settle left ${settled.remaining} units instead of ${expectedRemaining}`,
    );
  const afterSettle = await balance();
  if (afterSettle.remaining !== expectedRemaining || afterSettle.held !== 0)
    throw new Error(
      `the balance shows ${afterSettle.remaining} remaining and ${afterSettle.held} held after settle`,
    );
  pass(
    'settle',
    `held ${quota}, settled ${settleUnits}, ${settled.units_returned} returned, ${settled.remaining} remain`,
  );

  const fresh = await usage(
    'POST',
    '/v1/usage/authorize',
    {
      entitlement_id: entitlementId,
      access_secret: accessSecret,
      operation: 'answer',
      idempotency_key: randomUUID(),
    },
    usageAuth,
  );
  if (fresh.decision !== 'allowed' || fresh.units_held !== 1)
    throw new Error('the cheap authorize was not allowed with one unit');
  const released = await usage(
    'POST',
    '/v1/usage/release',
    {
      hold_id: fresh.hold_id,
      idempotency_key: randomUUID(),
    },
    usageAuth,
  );
  if (released.released !== true || released.remaining !== expectedRemaining)
    throw new Error(
      `release returned ${JSON.stringify(released)} instead of the full ${expectedRemaining}`,
    );
  const afterRelease = await balance();
  if (afterRelease.remaining !== expectedRemaining || afterRelease.held !== 0)
    throw new Error(
      `the balance shows ${afterRelease.remaining} remaining and ${afterRelease.held} held after release`,
    );
  pass(
    'release',
    `released the ${fresh.units_held} unit hold, ${released.remaining} remain`,
  );
} catch (error) {
  fail('smoke', error.message);
} finally {
  if (fakeChild) fakeChild.kill();
}

if (failures.length > 0) {
  console.log(`buyer path failed at ${failures[0]}`);
  process.exitCode = 1;
} else {
  console.log('buyer and metering path passed');
}
