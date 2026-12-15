#!/usr/bin/env node
// Money-path fixture for a running staging stack.
//
// Rehearse with the creator's own server key. The key names the creator, so
// no creator id and no operator token are needed:
//
//   DATABASE_URL=<url> \
//   CREATOR_ENDPOINT=https://creator.example/api \
//   FAKE_CHECKOUT_URL=https://<fake-creator>/checkout \
//   HUMMINGBIRD_SERVER_KEY=<the creator's server key> \
//   [BASE_URL=https://<tunnel>] [PRODUCT_REF=...] \
//   node scripts/stg-fixtures.mjs [--verify]
//
// The supplied key is the only creator input the rehearsal needs. It is the
// connection bearer, created in the dashboard and never printed, and the run
// calls no /v1/operator route. It registers the endpoint through
// POST /v1/connections, the same route the dashboard uses for Add endpoint.
//
// Without HUMMINGBIRD_SERVER_KEY the run needs OPERATOR_TOKEN and provisions
// or reuses a creator, issuing a fresh key. It then prints a note that the
// fake's HUMMINGBIRD_SERVER_KEY must be set to that key or its endpoint check
// answers 401. The key is never printed.
//
// The connection is creator-owned: it stores the checkout page above and no
// provider credential. Point the fake's env at the same creator so it can
// send the paid notice:
//
//   PADDLE_NOTIFICATION_SECRET=<the secret Paddle signs with>
//   HUMMINGBIRD_SERVER_KEY=<the creator's server key>
//
// The fake picks the staging platform when it runs with NODE_ENV=production;
// only the connection id reaches it in the checkout link. The fake ignores
// platform_base_url. The platform never receives a Paddle event.
//
// Everything goes through the public HTTP routes; the script never runs SQL.
// DATABASE_URL is required so a run names the database it prepares, but the
// script never connects to it.
//
// With no supplied key it provisions a creator (or reuses --creator) and a
// fresh key. Either way it then provisions a project, a Paddle connection, a
// creator endpoint, a plan, a second plan version and a sellable item,
// acknowledges the provider price and publishes the item. A second run
// against the same creator reuses the existing Paddle connection and creator
// endpoint, and stops only when the stored checkout is set and differs from
// FAKE_CHECKOUT_URL.
//
// --verify drives one buyer: it starts a checkout and clicks Pay on the fake
// creator's page. It waits for the order to become paid and fulfilled, redeems
// the claim and asserts the order produced one entitlement.
//
// It prints the creator id on the operator path, the project id, the
// connection id, the item slug and, under --verify, the order id, the claim id
// and the entitlement id. It never prints a secret, a creator key or a claim
// code.
//
// Staging only. scripts/smoke-local.sh already covers the same path locally.

import { randomUUID } from 'node:crypto';

const fakeCheckoutUrl = process.env.FAKE_CHECKOUT_URL?.trim() || null;
// The creator's existing server key, created in the dashboard. When set, the
// key names the creator, so no creator id or operator token is needed.
const providedServerKey = process.env.HUMMINGBIRD_SERVER_KEY?.trim() || null;
const required = [
  'DATABASE_URL',
  'CREATOR_ENDPOINT',
  'FAKE_CHECKOUT_URL',
  ...(providedServerKey ? [] : ['OPERATOR_TOKEN']),
];
const missing = required.filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(`stg-fixtures: missing ${missing.join(', ')}`);
  process.exit(1);
}

const baseUrl = (process.env.BASE_URL ?? 'http://127.0.0.1:3000').replace(
  /\/$/,
  '',
);
const operatorToken = process.env.OPERATOR_TOKEN;
const creatorEndpoint = process.env.CREATOR_ENDPOINT;
// A real connection needs the real business id. The staging fixture names a
// placeholder, so the value is the same on every run and nothing has to be
// supplied.
const businessId = 'biz_stgplaceholder';
const productRef = process.env.PRODUCT_REF ?? 'stg-fixture';
const priceMinor = 500;
const currency = 'USD';
const quota = 100;
const operations = { answer: 1, maximum: quota, over_budget: quota + 1 };
const runId = Date.now().toString(36);
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const usage = `usage: node scripts/stg-fixtures.mjs [--verify] [--creator <id>]

  --verify         drive one buyer through checkout and the paid notice
  --creator <id>   operator path only: reuse a creator instead of creating one

Environment: DATABASE_URL, CREATOR_ENDPOINT, FAKE_CHECKOUT_URL, BASE_URL
(default http://127.0.0.1:3000), PRODUCT_REF, and either
HUMMINGBIRD_SERVER_KEY (the creator's server key, created in the dashboard;
the only creator input the rehearsal needs; never printed) or OPERATOR_TOKEN.`;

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
    signal: AbortSignal.timeout(60_000),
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

// The creator key is held in memory for the run and never printed. A supplied
// HUMMINGBIRD_SERVER_KEY is the creator's existing server key, so no key is
// issued and no operator route is called.
async function creatorIdentity() {
  if (providedServerKey) {
    return {
      creatorId: null,
      creatorKey: providedServerKey,
      issued: false,
    };
  }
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
    return {
      creatorId: created.creator_id,
      creatorKey: created.api_key,
      issued: true,
    };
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
  return {
    creatorId: reuseCreator,
    creatorKey: issued.api_key,
    issued: true,
  };
}

// The fake creator's page is the seller's checkout. Posting its form is the
// same request the Pay button makes: the fake verifies the provider notice and
// sends the paid notice to the platform with the creator key from its env.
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
    signal: AbortSignal.timeout(60_000),
  });
  await response.arrayBuffer();
  if (response.status !== 303)
    throw new Error(
      `the fake checkout returned ${response.status} instead of a redirect`,
    );
}

async function driveBuyer({ creatorAuth, linkId, projectId }) {
  await call('GET', `/v1/public/items/${encodeURIComponent(linkId)}`);
  const checkoutResponse = await call('POST', '/v1/public/checkouts', {
    sellable_item_link_id: linkId,
    idempotency_key: randomUUID(),
  });
  const checkout = checkoutResponse.payload;
  const purchaseHandle = purchaseHandleFrom(checkoutResponse.headers);
  if (!purchaseHandle) throw new Error('checkout returned no purchase handle');

  await payOnFake(checkout.checkout_url);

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
  const { creatorId, creatorKey, issued } = await creatorIdentity();
  const creatorAuth = { authorization: `Bearer ${creatorKey}` };

  const project = (
    await call(
      'POST',
      '/v1/projects',
      { name: `stg-fixture-${runId}` },
      creatorAuth,
    )
  ).payload;

  const connection = await send('POST', '/v1/provider-connections', {
    body: {
      provider: 'paddle',
      provider_account_id: businessId,
      checkout_url: fakeCheckoutUrl,
    },
    headers: creatorAuth,
  });
  let connectionId;
  if (connection.status === 201) {
    connectionId = connection.payload.connection_id;
  } else if (
    connection.status === 409 &&
    typeof connection.payload?.connection_id === 'string'
  ) {
    // A rerun reuses the creator's existing Paddle connection instead of
    // refusing. The fake is already that connection's checkout only when the
    // stored URL matches, so a mismatch stops the run by name.
    connectionId = connection.payload.connection_id;
    const existing = await call(
      'GET',
      '/v1/provider-connections',
      undefined,
      creatorAuth,
    );
    const found = existing.payload.connections.find(
      (entry) => entry.id === connectionId,
    );
    if (!found)
      throw new Error(
        `the platform named paddle connection ${connectionId} as existing but did not list it`,
      );
    // An unset checkout is normal on a connection made before the checkout
    // moved to the creator endpoint, so only a set, different URL stops it.
    const storedCheckout = found.checkout_url;
    if (storedCheckout && storedCheckout !== fakeCheckoutUrl)
      throw new Error(
        `the existing paddle connection ${connectionId} has checkout ${storedCheckout}, not FAKE_CHECKOUT_URL ${fakeCheckoutUrl}`,
      );
  } else {
    throw new Error(
      `the paddle connection route returned ${connection.status}: ${
        connection.payload?.message ?? ''
      }`,
    );
  }

  // A supplied key reaches the same save route the dashboard uses for Add
  // endpoint; the operator route is only for a run with no supplied key.
  const endpointPath = providedServerKey
    ? '/v1/connections'
    : `/v1/operator/creators/${creatorId}/endpoint`;
  const endpointHeaders = providedServerKey ? creatorAuth : operatorAuth;
  const endpointBody = {
    project_id: project.id,
    url: creatorEndpoint,
    bearer_token: creatorKey,
  };
  const savedEndpoint = await send('POST', endpointPath, {
    body: endpointBody,
    headers: endpointHeaders,
  });
  let creatorConnectionId;
  if (savedEndpoint.status === 201) {
    creatorConnectionId = savedEndpoint.payload.connection_id;
  } else if (
    savedEndpoint.status === 409 &&
    typeof savedEndpoint.payload?.connection_id === 'string'
  ) {
    // A rerun reuses the existing endpoint, updating it when its URL moved.
    creatorConnectionId = savedEndpoint.payload.connection_id;
    if (providedServerKey) {
      const listed = await call(
        'GET',
        `/v1/connections?project_id=${project.id}`,
        undefined,
        creatorAuth,
      );
      const found = listed.payload.creator_connections.find(
        (entry) => entry.id === creatorConnectionId,
      );
      if (!found)
        throw new Error(
          `the platform named creator endpoint ${creatorConnectionId} as existing but did not list it`,
        );
      if (found.endpoint_url !== creatorEndpoint) {
        const updated = await call(
          'PUT',
          `/v1/connections/${creatorConnectionId}`,
          endpointBody,
          creatorAuth,
        );
        creatorConnectionId = updated.payload.connection_id;
      }
    }
  } else {
    throw new Error(
      `the creator endpoint route returned ${savedEndpoint.status}: ${
        savedEndpoint.payload?.message ?? ''
      }`,
    );
  }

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
        service_url: new URL('/use', creatorEndpoint).toString(),
        creator_connection_id: creatorConnectionId,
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

  console.log(`creator    ${creatorId ?? '(from the supplied server key)'}`);
  console.log(`project    ${project.id}`);
  console.log(`connection ${connectionId}`);
  console.log(`item       ${item.slug}`);
  console.log(`checkout   ${fakeCheckoutUrl}`);
  console.log('fake env   PADDLE_NOTIFICATION_SECRET, HUMMINGBIRD_SERVER_KEY');
  if (issued) {
    console.log(
      "note       set the fake's HUMMINGBIRD_SERVER_KEY to the key this run issued;",
    );
    console.log(
      '           the endpoint check answers 401 without it (the key is not printed)',
    );
  }

  if (verify) {
    const driven = await driveBuyer({
      creatorAuth,
      linkId: item.link_id,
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
