#!/usr/bin/env node
// Buyer and metering smoke check against a live Creator API, a live Usage API
// and the fake creator.
//
//   OPERATOR_TOKEN=<token> DATABASE_URL=<url> COMMERCE_ENCRYPTION_KEY=<hex> \
//   node scripts/buyer-smoke.mjs
//
// The script provisions a fresh creator and its creator connection, creates a
// project with both mode configs pointing at the fake creator's checkout page,
// creates a plan and publishes an item,
// reads it as a buyer, and drives checkout to the creator's page handoff. It then sends the paid notice the creator's service would send
// after verifying Paddle's webhook, and repeats it. It redeems the claim code
// for an entitlement, repeats the redemption to prove the refusal, and drives
// the Usage API through hold, settle and release. The Creator API must run
// with CREATOR_ENDPOINT_ALLOWLIST naming the fake origin; the Usage API must
// run against the same database. See docs/operations.md. scripts/smoke-local.sh
// brings both up in one command. Exits non-zero on any failure.
//
// Environment: BASE_URL (http://127.0.0.1:3000), USAGE_BASE_URL
// (http://127.0.0.1:3001), OPERATOR_TOKEN (required), FAKE_PORT (4100),
// DATABASE_URL and COMMERCE_ENCRYPTION_KEY (required by the provisioning CLI).

import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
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
// The server key guards the fault face and signs outbound platform calls.
const fakeToken = 'dev-server-key';
// The creator face requires the connection's endpoint secret, separate from
// the server key.
const fakeEndpointSecret = 'dev-endpoint-secret';
const fakeCheckoutUrl = `https://127.0.0.1:${fakePort}/checkout`;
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
const creatorEndpoint = fakeUrl;
const fakeServicePath = '/use?channel=smoke';
const fakeUseUrl = new URL(fakeServicePath, creatorEndpoint);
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
    headers: { authorization: `Bearer ${fakeToken}` },
    signal: AbortSignal.timeout(5_000),
  });
  if (response.status === 401)
    throw new Error(
      `fake creator report returned 401; a reused fake must run with HUMMINGBIRD_SERVER_KEY=${fakeToken}`,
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
        HUMMINGBIRD_SERVER_KEY: fakeToken,
        HUMMINGBIRD_ENDPOINT_SECRET: fakeEndpointSecret,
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
    ['--filter', '@hummingbird/creator-api', 'provision-connection', ...args],
    {
      cwd: repoRoot,
      env: { ...process.env, ...env },
      encoding: 'utf8',
      timeout: 60_000,
    },
  ).trim();
}

function purchaseHandleFrom(headers) {
  const cookie = headers.getSetCookie?.() ?? [headers.get('set-cookie') ?? ''];
  for (const entry of cookie) {
    const match = /(?:^|;\s*)hb_purchase=([^;]+)/.exec(entry);
    if (match) return handleFromCookieValue(match[1]);
  }
  return null;
}

function handleFromCookieValue(value) {
  const decoded = decodeURIComponent(value);
  try {
    const parsed = JSON.parse(decoded);
    if (Array.isArray(parsed))
      return typeof parsed[0] === 'string' ? parsed[0] : null;
  } catch {
    // A single handle is the pre-list cookie format.
  }
  return decoded || null;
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
  await call(
    'POST',
    `/v1/projects/${project.id}/promote`,
    undefined,
    creatorAuth,
  );
  // The local fake endpoint is plain HTTP and the mode config route accepts
  // only HTTPS service URLs, so the configs leave service_url unset; the
  // project service path resolves against the connection's HTTP origin.
  for (const mode of ['sandbox', 'live']) {
    await call(
      'PUT',
      `/v1/projects/${project.id}/config/${mode}`,
      {
        service_url: null,
        payment_paths: ['provider_checkout'],
        checkout_url: fakeCheckoutUrl,
        params: {},
      },
      creatorAuth,
    );
  }
  pass('project', project.id);

  const creatorConnectionId = provision(
    ['creator', creator.creator_id, 'smoke', project.id, creatorEndpoint],
    { CREATOR_BEARER_TOKEN: fakeEndpointSecret },
  );
  pass('creator connection', creatorConnectionId);

  const service = (
    await call(
      'POST',
      '/v1/services',
      {
        project_id: project.id,
        name: 'Use',
        path: fakeServicePath,
      },
      creatorAuth,
    )
  ).payload;
  pass('service', `${service.id} at ${service.service_url}`);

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
        service_id: service.id,
        creator_connection_id: creatorConnectionId,
        display_metadata: {
          name: 'Placeholder item',
          description: 'Sold by the buyer smoke run.',
          image_url: 'https://img.example/placeholder.png',
        },
      },
      creatorAuth,
    )
  ).payload;
  pass('item', item.slug);

  // Checkout refuses an item with no provider price link.
  await call(
    'PUT',
    `/v1/items/${item.id}/provider-price`,
    { plan_version_id: plan.id, provider_price_id: 'price-smoke' },
    creatorAuth,
  );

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

  const publicItem = (await call('GET', `/v1/public/items/${item.link_id}`))
    .payload;
  if (publicItem.name !== published.display_metadata.name)
    throw new Error('the public item does not show the published metadata');
  pass('public item', `${publicItem.name} at ${publicItem.price_minor} USD`);

  const before = await fakeReport();
  const checkoutResponse = await call('POST', '/v1/public/checkouts', {
    sellable_item_link_id: item.link_id,
    idempotency_key: randomUUID(),
  });
  const checkout = checkoutResponse.payload;
  const purchaseHandle = purchaseHandleFrom(checkoutResponse.headers);
  if (!purchaseHandle)
    throw new Error('checkout returned no hb_purchase handle');
  const checkoutUrl = new URL(checkout.checkout_url);
  if (checkoutUrl.protocol !== 'https:')
    throw new Error(`checkout URL is not HTTPS: ${checkout.checkout_url}`);
  pass('checkout', `order ${checkout.order_id} at ${checkout.checkout_url}`);

  // Counters accumulate across runs when the fake is reused, so compare with
  // the report taken before this checkout. Buying makes no creator call: the
  // public item read above asked availability once, and checkout is only the
  // creator checkout page handoff.
  const after = await fakeReport();
  const since = (route) =>
    (after.calls?.[route] ?? 0) - (before.calls?.[route] ?? 0);
  if (since('POST /v1/availability') !== 0)
    throw new Error(
      `checkout asked the fake creator for availability ${since('POST /v1/availability')} times`,
    );
  pass(
    'provider boundary',
    'availability at item read, no creator call at checkout',
  );

  // Phase: the creator's paid notice. The checkout URL carries the key the
  // creator page returns in its notice; in production the creator service
  // verifies Paddle's webhook, converts it, and sends this notice with its own
  // key.
  const checkoutKey = checkoutUrl.searchParams.get('checkout_key');
  if (typeof checkoutKey !== 'string' || !checkoutKey)
    throw new Error('the checkout URL carries no checkout key');
  if (checkoutUrl.searchParams.get('order_id') !== checkout.order_id)
    throw new Error('the checkout URL carries another order');
  const notice = {
    checkout_key: checkoutKey,
    amount_minor: publicItem.price_minor,
    currency: publicItem.currency,
  };
  const noticeResponse = await call(
    'POST',
    `/v1/orders/${checkout.order_id}/paid-notice`,
    notice,
    creatorAuth,
  );
  if (noticeResponse.payload?.outcome !== 'paid')
    throw new Error('the first paid notice was not accepted');
  pass('paid notice', `order ${checkout.order_id} marked paid`);

  const readPurchase = async () =>
    (
      await call('GET', '/v1/public/purchase', undefined, {
        authorization: `Bearer ${purchaseHandle}`,
      })
    ).payload;
  // The paid notice records payment and issues the claim in one transaction.
  const paid = await waitFor(
    'the purchase status',
    readPurchase,
    (status) => status?.payment_status === 'paid' && Boolean(status.claim_code),
    45_000,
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
    await call(
      'GET',
      `/v1/orders/${checkout.order_id}?project_id=${project.id}`,
      undefined,
      creatorAuth,
    )
  ).payload;
  if (orderView.payment_status !== 'paid')
    throw new Error('the creator order view does not show the payment');
  const entitlementsBefore = (
    await call(
      'GET',
      `/v1/entitlements?project_id=${project.id}&limit=100`,
      undefined,
      creatorAuth,
    )
  ).payload;
  if (entitlementsBefore.some((entry) => entry.order_id === checkout.order_id))
    throw new Error('an entitlement exists before the claim was redeemed');
  pass('fulfillment', 'no entitlement exists until the claim is redeemed');

  // Phase: the same paid notice again changes nothing.
  const beforeRepeat = await fakeReport();
  const repeat = await send(
    baseUrl,
    'POST',
    `/v1/orders/${checkout.order_id}/paid-notice`,
    { body: notice, headers: creatorAuth },
  );
  if (repeat.status !== 200)
    throw new Error(
      `the repeated paid notice returned ${repeat.status}: ${JSON.stringify(
        repeat.payload,
      ).slice(0, 200)}`,
    );
  if (repeat.payload?.outcome !== 'duplicate')
    throw new Error('the repeated paid notice was not reported as a duplicate');
  const repeated = await readPurchase();
  if (
    repeated.claim_code !== claimCode ||
    repeated.payment_status !== paid.payment_status ||
    repeated.fulfillment_status !== paid.fulfillment_status
  )
    throw new Error('the repeated paid notice changed the purchase status');
  const afterRepeat = await fakeReport();
  for (const route of ['POST /v1/availability']) {
    if (
      (afterRepeat.calls?.[route] ?? 0) !== (beforeRepeat.calls?.[route] ?? 0)
    )
      throw new Error(`the repeated paid notice sent another ${route}`);
  }
  pass('idempotent notice', 'same status, no second creator call');

  // Phase: claim redemption.
  const redemption = (
    await call('POST', '/v1/public/claims/redeem', { claim_code: claimCode })
  ).payload;
  if (!redemption.entitlement_id || !redemption.access_secret)
    throw new Error('the redemption returned no entitlement or access secret');
  if (Number.isNaN(Date.parse(redemption.expires_at)))
    throw new Error('the redemption returned no expiry');
  const expectedUseLink = `${fakeUseUrl.toString()}&hb_use=${redemption.access_secret}`;
  if (redemption.use_link !== expectedUseLink)
    throw new Error('the redemption use link is not the hb_use query link');
  const activePurchase = await readPurchase();
  if (activePurchase.use_link !== expectedUseLink)
    throw new Error(
      'the purchase status use link is not the hb_use query link',
    );
  pass('claim redeemed', `entitlement ${redemption.entitlement_id}`);
  pass('use link', 'hb_use query appended to the service URL');

  const entitlements = (
    await call(
      'GET',
      `/v1/entitlements?project_id=${project.id}&limit=100`,
      undefined,
      creatorAuth,
    )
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
    '/v1/usage/hold',
    {
      entitlement_id: entitlementId,
      access_secret: accessSecret,
      operation: 'over_budget',
      units: quota + 1,
      ttl_seconds: 300,
      idempotency_key: randomUUID(),
    },
    usageAuth,
  );
  if (denied.decision !== 'denied')
    throw new Error('an over-budget hold was not denied');
  if (denied.remaining !== quota)
    throw new Error(`a denied hold changed the budget to ${denied.remaining}`);
  pass('over budget', `denied, ${denied.remaining} units remain`);

  const maximum = await usage(
    'POST',
    '/v1/usage/hold',
    {
      entitlement_id: entitlementId,
      access_secret: accessSecret,
      operation: 'maximum',
      units: quota,
      ttl_seconds: 300,
      idempotency_key: randomUUID(),
    },
    usageAuth,
  );
  if (maximum.decision !== 'allowed')
    throw new Error('the maximum hold was not allowed');
  if (maximum.units_held !== quota || maximum.remaining !== 0)
    throw new Error(
      `the maximum hold held ${maximum.units_held} and left ${maximum.remaining}`,
    );
  const held = await balance();
  if (held.remaining !== 0 || held.held !== quota)
    throw new Error(
      `the balance shows ${held.remaining} remaining and ${held.held} held while the full budget is held`,
    );
  pass(
    'maximum hold',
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
    '/v1/usage/hold',
    {
      entitlement_id: entitlementId,
      access_secret: accessSecret,
      operation: 'answer',
      units: 1,
      ttl_seconds: 300,
      idempotency_key: randomUUID(),
    },
    usageAuth,
  );
  if (fresh.decision !== 'allowed' || fresh.units_held !== 1)
    throw new Error('the cheap hold was not allowed with one unit');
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
