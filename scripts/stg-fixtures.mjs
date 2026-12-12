#!/usr/bin/env node
// Money-path fixture for a running staging stack.
//
//   DATABASE_URL=<url> OPERATOR_TOKEN=<token> \
//   PADDLE_API_KEY=<sandbox key> PADDLE_WEBHOOK_SECRET=<notification secret> \
//   CREATOR_ENDPOINT=https://creator.example/api CREATOR_BEARER_TOKEN=<token> \
//   [BASE_URL=https://<tunnel>] [PADDLE_BUSINESS_ID=biz_...] [PRODUCT_REF=...] \
//   [FAKE_CHECKOUT_URL=https://<fake-creator>/checkout] \
//   node scripts/stg-fixtures.mjs [--verify] [--creator <creator-id>]
//
// Staging holds paddle provider_connection rows made out of band: their
// api_key_ciphertext and webhook_secret_ciphertext are NULL and the
// immutability trigger refuses to repair them, so every callback answers 400
// invalid_signature. The only legitimate route is a new connection with real
// credentials, which is what this script creates through the operator routes.
//
// FAKE_CHECKOUT_URL switches the connection to the fake creator: a
// seller-owned Paddle connection whose checkout page is the fake, with the
// notification secret PADDLE_WEBHOOK_SECRET. PADDLE_API_KEY is then not
// needed. Point the fake's env at the same secret:
//
//   PADDLE_WEBHOOK_SECRET=<the same secret>
//   PADDLE_BUSINESS_ID=<PADDLE_BUSINESS_ID, when the fake sets one>
//
// The fake picks the staging platform when it runs with NODE_ENV=production;
// only the connection id reaches it in the checkout link. The fake ignores
// platform_base_url.
//
// Everything goes through the public HTTP routes; the script never runs SQL.
// DATABASE_URL is required so a run names the database it prepares, but the
// script never connects to it.
//
// It provisions a creator (or reuses --creator), a project, a Paddle
// connection, a creator endpoint, a plan, a second plan version and a sellable
// item, acknowledges the provider price and publishes the item. A second run
// against the same creator is refused by the connection route, which names the
// connection that already exists.
//
// --verify drives one buyer: it starts a checkout, then either clicks Pay on
// the fake creator's page (FAKE_CHECKOUT_URL set) or posts one signed
// transaction.completed notification to the callback URL of the new
// connection. It waits for the order to become paid and fulfilled, redeems the
// claim and asserts the order produced one entitlement. The signed event is
// made the way Paddle makes one and carries the values the verifier compares:
// the transaction id, the connection's provider account id, the order id, the
// item amount and the currency.
//
// It prints the creator id, the project id, the connection id, the item slug,
// the callback URL and, under --verify, the order id, the claim id and the
// entitlement id. It never prints a secret, a creator key or a claim code.
//
// Staging only. scripts/smoke-local.sh already covers the same path locally.

import { createHmac, randomUUID } from 'node:crypto';

const fakeCheckoutUrl = process.env.FAKE_CHECKOUT_URL?.trim() || null;
const required = [
  'DATABASE_URL',
  'OPERATOR_TOKEN',
  'PADDLE_WEBHOOK_SECRET',
  'CREATOR_ENDPOINT',
  'CREATOR_BEARER_TOKEN',
];
const missing = required.filter((name) => !process.env[name]);
if (!fakeCheckoutUrl && !process.env.PADDLE_API_KEY)
  missing.push('PADDLE_API_KEY (or FAKE_CHECKOUT_URL)');
if (missing.length > 0) {
  console.error(`stg-fixtures: missing ${missing.join(', ')}`);
  process.exit(1);
}

const baseUrl = (process.env.BASE_URL ?? 'http://127.0.0.1:3000').replace(
  /\/$/,
  '',
);
const operatorToken = process.env.OPERATOR_TOKEN;
const paddleApiKey = process.env.PADDLE_API_KEY;
const paddleWebhookSecret = process.env.PADDLE_WEBHOOK_SECRET;
const creatorEndpoint = process.env.CREATOR_ENDPOINT;
const creatorBearerToken = process.env.CREATOR_BEARER_TOKEN;
// The verifier compares the event's business_id with the connection's provider
// account id. A real Paddle callback needs the real business id; the fixture
// can only learn it from the operator, so it defaults to the placeholder the
// earlier staging rows used.
const businessId = process.env.PADDLE_BUSINESS_ID ?? 'biz_stgplaceholder';
const productRef = process.env.PRODUCT_REF ?? 'stg-fixture';
const priceMinor = 500;
const currency = 'USD';
const quota = 100;
const operations = { answer: 1, maximum: quota, over_budget: quota + 1 };
const runId = Date.now().toString(36);
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const usage = `usage: node scripts/stg-fixtures.mjs [--verify] [--creator <id>]

  --verify         drive one buyer through checkout and a signed callback
  --creator <id>   reuse a creator; a key is issued through the operator route

Environment: DATABASE_URL, OPERATOR_TOKEN, PADDLE_WEBHOOK_SECRET,
CREATOR_ENDPOINT, CREATOR_BEARER_TOKEN, BASE_URL (default
http://127.0.0.1:3000), PADDLE_BUSINESS_ID, PRODUCT_REF, FAKE_CHECKOUT_URL.
PADDLE_API_KEY is required unless FAKE_CHECKOUT_URL names the fake creator.`;

let verify = false;
let reuseCreator = null;
const args = process.argv.slice(2);
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--verify') {
    verify = true;
  } else if (arg === '--creator') {
    reuseCreator = args[index + 1];
    index += 1;
    if (!reuseCreator || !uuidPattern.test(reuseCreator)) {
      console.error('stg-fixtures: --creator needs a creator id');
      process.exit(1);
    }
  } else {
    console.error(`stg-fixtures: unknown argument ${arg}`);
    console.error(usage);
    process.exit(1);
  }
}

const operatorAuth = { authorization: `Bearer ${operatorToken}` };

async function send(method, path, options = {}) {
  const { body, rawBody, headers = {} } = options;
  const text =
    rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(text === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: text,
    signal: AbortSignal.timeout(30_000),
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
  const response = await send(method, path, { body, headers });
  if (response.status >= 400) {
    const detail =
      typeof response.payload === 'object' && response.payload !== null
        ? (response.payload.message ?? response.payload.code ?? '')
        : String(response.payload ?? '').slice(0, 200);
    throw new Error(
      `${method} ${path} returned ${response.status}${
        detail ? `: ${detail}` : ''
      }`,
    );
  }
  return response;
}

async function waitFor(name, read, accept, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (accept(value)) return value;
    if (Date.now() > deadline)
      throw new Error(
        `${name} did not settle within ${timeoutMs} ms: ${JSON.stringify(
          value,
        ).slice(0, 200)}`,
      );
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

function purchaseHandleFrom(headers) {
  const cookie = headers.getSetCookie?.() ?? [headers.get('set-cookie') ?? ''];
  for (const entry of cookie) {
    const match = /(?:^|;\s*)fm_purchase=([^;]+)/.exec(entry);
    if (match) return match[1];
  }
  return null;
}

// The creator key is held in memory for the run and never printed.
async function creatorIdentity() {
  if (!reuseCreator) {
    const created = (
      await call(
        'POST',
        '/v1/operator/creators',
        {
          issuer: 'https://stg-fixtures.hummingbird',
          subject: `stg-fixture-${runId}`,
        },
        operatorAuth,
      )
    ).payload;
    return { creatorId: created.creator_id, creatorKey: created.api_key };
  }
  // A reused creator keeps no key from the earlier run, so the operator route
  // issues a fresh one. It is held in memory like the provisioned one.
  const issued = (
    await call(
      'POST',
      `/v1/operator/creators/${reuseCreator}/keys`,
      undefined,
      operatorAuth,
    )
  ).payload;
  return { creatorId: reuseCreator, creatorKey: issued.api_key };
}

function transactionIdFrom(checkoutUrl) {
  const url = new URL(checkoutUrl);
  const ptxn = url.searchParams.get('_ptxn');
  if (ptxn) return ptxn;
  const segment = url.pathname
    .split('/')
    .filter(Boolean)
    .find((part) => part.startsWith('txn_'));
  return segment ?? null;
}

// Paddle signs `<timestamp>:<raw body>` with HMAC-SHA256 and sends both parts
// in the paddle-signature header. The verifier allows five seconds of clock
// difference, so the timestamp is the current one.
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
      business_id: businessId,
      custom_data: { order_id: input.orderId },
      details: { totals: { subtotal: String(input.amountMinor) } },
      currency_code: input.currency,
    },
  });
}

// The fake creator's page is the seller's checkout. Posting its form is the
// same request the Pay button makes: the fake signs the notice and sends it to
// the callback route named by its own configuration.
async function payOnFake(checkoutUrl) {
  const handoff = new URL(checkoutUrl);
  const fields = new URLSearchParams({
    order_id: handoff.searchParams.get('order_id') ?? '',
    checkout_key: handoff.searchParams.get('checkout_key') ?? '',
    amount_minor: handoff.searchParams.get('amount_minor') ?? '',
    currency: handoff.searchParams.get('currency') ?? '',
  });
  if (!fields.get('order_id') || !fields.get('checkout_key'))
    throw new Error('the handoff URL is missing the order id or checkout key');
  fields.set(
    'provider_connection_id',
    handoff.searchParams.get('provider_connection_id') ?? '',
  );
  const response = await fetch(`${handoff.origin}/checkout/pay`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: fields.toString(),
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000),
  });
  await response.arrayBuffer();
  if (response.status !== 303)
    throw new Error(
      `the fake checkout returned ${response.status} instead of a redirect`,
    );
}

async function driveBuyer({ creatorAuth, connectionId, slug, projectId }) {
  const publicItem = (
    await call('GET', `/v1/public/items/${encodeURIComponent(slug)}`)
  ).payload;
  const checkoutResponse = await call('POST', '/v1/public/checkouts', {
    sellable_item_slug: publicItem.slug,
    idempotency_key: randomUUID(),
  });
  const checkout = checkoutResponse.payload;
  const purchaseHandle = purchaseHandleFrom(checkoutResponse.headers);
  if (!purchaseHandle) throw new Error('checkout returned no purchase handle');

  const transactionId = transactionIdFrom(checkout.checkout_url);
  if (fakeCheckoutUrl) {
    await payOnFake(checkout.checkout_url);
  } else {
    if (!transactionId)
      throw new Error(
        'could not read the Paddle transaction id from the checkout URL',
      );

    const event = completedEvent({
      eventId: `evt_${randomUUID()}`,
      transactionId,
      orderId: checkout.order_id,
      amountMinor: publicItem.price_minor,
      currency: publicItem.currency,
    });
    const callback = await send(
      'POST',
      `/v1/public/provider-callbacks/paddle/${connectionId}`,
      {
        rawBody: event,
        headers: { 'paddle-signature': paddleSignature(event) },
      },
    );
    if (callback.status !== 200)
      throw new Error(
        `the signed callback returned ${callback.status}: ${JSON.stringify(
          callback.payload,
        ).slice(0, 200)}`,
      );
    if (callback.payload?.duplicate !== false)
      throw new Error('the signed callback was treated as a duplicate');
  }

  const readPurchase = async () =>
    (
      await call('GET', '/v1/public/purchase', undefined, {
        authorization: `Bearer ${purchaseHandle}`,
      })
    ).payload;
  const paid = await waitFor(
    'the purchase',
    readPurchase,
    (status) =>
      status?.payment_status === 'paid' &&
      status?.fulfillment_status === 'fulfilled' &&
      Boolean(status?.claim_code),
  );

  const redemption = (
    await call('POST', '/v1/public/claims/redeem', {
      claim_code: paid.claim_code,
    })
  ).payload;
  if (!redemption.entitlement_id)
    throw new Error('the redemption returned no entitlement');

  const issued = (
    await call(
      'GET',
      `/v1/entitlements?project_id=${projectId}&limit=100`,
      undefined,
      creatorAuth,
    )
  ).payload.filter((entry) => entry.order_id === checkout.order_id);
  if (issued.length !== 1)
    throw new Error(
      `the order produced ${issued.length} entitlements instead of one`,
    );
  if (issued[0].id !== redemption.entitlement_id)
    throw new Error('the entitlement list does not show the redeemed claim');

  const claims = (
    await call(
      'GET',
      `/v1/claims?project_id=${projectId}&limit=100`,
      undefined,
      creatorAuth,
    )
  ).payload.filter((entry) => entry.order_id === checkout.order_id);
  if (claims.length !== 1)
    throw new Error(
      `the order produced ${claims.length} claims instead of one`,
    );
  if (!claims[0].redeemed_at)
    throw new Error('the claim list does not show the redemption');

  return {
    orderId: checkout.order_id,
    claimId: claims[0].id,
    entitlementId: issued[0].id,
  };
}

let exitCode = 0;
try {
  const { creatorId, creatorKey } = await creatorIdentity();
  const creatorAuth = { authorization: `Bearer ${creatorKey}` };

  const project = (
    await call(
      'POST',
      '/v1/projects',
      { name: `stg-fixture-${runId}` },
      creatorAuth,
    )
  ).payload;

  const connection = await send(
    'POST',
    `/v1/operator/creators/${creatorId}/connections`,
    {
      body: fakeCheckoutUrl
        ? {
            provider: 'paddle',
            provider_account_id: businessId,
            checkout_url: fakeCheckoutUrl,
            webhook_secret: paddleWebhookSecret,
          }
        : {
            provider: 'paddle',
            provider_account_id: businessId,
            api_key: paddleApiKey,
            webhook_secret: paddleWebhookSecret,
          },
      headers: operatorAuth,
    },
  );
  if (
    connection.status === 409 &&
    typeof connection.payload?.connection_id === 'string'
  )
    throw new Error(
      `creator ${creatorId} already has a paddle connection ${connection.payload.connection_id}; refusing to add a second one`,
    );
  if (connection.status >= 400)
    throw new Error(
      `the paddle connection route returned ${connection.status}: ${
        connection.payload?.message ?? ''
      }`,
    );
  const connectionId = connection.payload.connection_id;

  const creatorConnection = (
    await call(
      'POST',
      `/v1/operator/creators/${creatorId}/endpoint`,
      {
        project_id: project.id,
        url: creatorEndpoint,
        bearer_token: creatorBearerToken,
      },
      operatorAuth,
    )
  ).payload;

  const plan = (
    await call(
      'POST',
      '/v1/plans',
      {
        project_id: project.id,
        name: `stg-fixture-${runId}`,
        price_minor: priceMinor,
        currency,
        quota,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations,
      },
      creatorAuth,
    )
  ).payload;
  const version = (
    await call(
      'POST',
      `/v1/plans/${encodeURIComponent(plan.name)}/versions`,
      {
        project_id: project.id,
        price_minor: priceMinor,
        currency,
        quota,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations,
      },
      creatorAuth,
    )
  ).payload;

  const item = (
    await call(
      'POST',
      '/v1/items',
      {
        project_id: project.id,
        slug: `stg-fixture-${runId}`,
        plan_version_id: version.id,
        provider: 'paddle',
        product_ref: productRef,
        endpoint_url: creatorEndpoint,
        creator_connection_id: creatorConnection.connection_id,
        provider_connection_id: connectionId,
        display_metadata: {
          name: 'Staging fixture item',
          description: 'Replaced by the creator endpoint on publish.',
          image_url: 'https://img.example/stg-fixture.png',
        },
      },
      creatorAuth,
    )
  ).payload;
  // Checkout refuses an item with no provider price link.
  await call(
    'PUT',
    `/v1/items/${item.id}/provider-price`,
    { plan_version_id: version.id, provider_price_id: `pri_${productRef}` },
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

  const callbackUrl = `${baseUrl}/v1/public/provider-callbacks/paddle/${connectionId}`;
  console.log(`creator    ${creatorId}`);
  console.log(`project    ${project.id}`);
  console.log(`connection ${connectionId}`);
  console.log(`item       ${item.slug}`);
  console.log(`callback   ${callbackUrl}`);
  if (fakeCheckoutUrl) {
    console.log(`checkout   ${fakeCheckoutUrl}`);
    console.log('fake env   PADDLE_WEBHOOK_SECRET, PADDLE_BUSINESS_ID');
  }

  if (verify) {
    const driven = await driveBuyer({
      creatorAuth,
      connectionId,
      slug: item.slug,
      projectId: project.id,
    });
    console.log(`order      ${driven.orderId}`);
    console.log(`claim      ${driven.claimId} redeemed`);
    console.log(
      `verified   payment paid, one entitlement ${driven.entitlementId}`,
    );
  }
} catch (error) {
  console.error(
    `stg-fixtures: ${error instanceof Error ? error.message : error}`,
  );
  exitCode = 1;
}
process.exitCode = exitCode;
