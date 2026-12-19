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
// Before a first run on a creator without live-service capacity, seed the
// creator's plan with scripts/stg-fixture-seed.mjs. Older fixture projects
// named stg-fixture-* can be removed from the capacity count with:
//
//   DATABASE_URL=<url> HUMMINGBIRD_SERVER_KEY=<key> BASE_URL=https://<tunnel> \
//   node scripts/stg-fixtures.mjs --reset
//
// --reset archives only projects of this creator whose name starts with
// stg-fixture-. It never touches Default, test or any other project.
//
// The supplied key is the only creator input the rehearsal needs. It is the
// creator's server key, created in the dashboard and never printed, and the
// run calls no /v1/operator route. It registers the endpoint through
// POST /v1/connections, the same route the dashboard uses for Add endpoint.
// The platform generates the endpoint secret itself and returns it once when
// it creates the connection; the run prints it so the fake's
// HUMMINGBIRD_ENDPOINT_SECRET can be set to it. Updating an existing
// connection keeps the stored secret, so a reuse run does not print it.
//
// Without HUMMINGBIRD_SERVER_KEY the run needs OPERATOR_TOKEN and
// HUMMINGBIRD_ENDPOINT_SECRET, the bearer the fake's creator face requires,
// and provisions or reuses a creator, issuing a fresh key. It attaches the
// endpoint through POST /v1/operator/creators/:id/endpoint with that endpoint
// secret as the bearer. It then prints a note that the fake's
// HUMMINGBIRD_SERVER_KEY must be set to the issued key or its outbound calls
// answer 401. The key is never printed.
//
// The project named stg-fixture is reused when it exists, so reruns update
// its configs, endpoint, service, plan and item in place instead of creating
// more projects. A missing project is created only on the first run. The
// project can be sandbox or live; the plan and item names stay stg-fixture.
// The order is project, configs, endpoint, service, plan version, item,
// provider price, item publish, then project Go live.
//
// The project saves the fake checkout page above in both its sandbox and live
// mode configs as Provider checkout, so every offer in the project uses it.
// Point the fake's env at the same creator so it can send the paid notice:
//
//   PADDLE_NOTIFICATION_SECRET=<the secret Paddle signs with>
//   HUMMINGBIRD_SERVER_KEY=<the creator's server key>
//   HUMMINGBIRD_ENDPOINT_SECRET=<the endpoint secret the platform generated>
//
// The fake names its platform with HUMMINGBIRD_PLATFORM (unset means
// development); staging's deploy sets it to production. The fake ignores
// platform_base_url. The platform never receives a Paddle event.
//
// Everything goes through the public HTTP routes; the script never runs SQL.
// DATABASE_URL is required so a run names the database it prepares, but the
// script never connects to it.
//
// --verify drives one buyer: it starts a checkout and clicks Pay on the fake
// creator's page. It waits for the order to become paid and fulfilled, redeems
// the claim and asserts the order produced one entitlement.
//
// It prints the creator id on the operator path, the project id, the
// connection id, the item slug and, under --verify, the order id, the claim id
// and the entitlement id. It never prints a creator key or a claim code. It
// prints a generated endpoint secret once, when the run creates the
// connection, because the platform never shows that secret again.
//
// Staging only. scripts/smoke-local.sh already covers the same path locally.

import { randomUUID } from 'node:crypto';

const fakeCheckoutUrl = process.env.FAKE_CHECKOUT_URL?.trim() || null;
// The creator's existing server key, created in the dashboard. When set, the
// key names the creator, so no creator id or operator token is needed.
const providedServerKey = process.env.HUMMINGBIRD_SERVER_KEY?.trim() || null;
// The bearer the fake's creator face requires. The operator path supplies it
// to the attach route; the supplied-key path gets a generated value instead.
const providedEndpointSecret =
  process.env.HUMMINGBIRD_ENDPOINT_SECRET?.trim() || null;
const baseUrl = (process.env.BASE_URL ?? 'http://127.0.0.1:3000').replace(
  /\/$/,
  '',
);
const operatorToken = process.env.OPERATOR_TOKEN;
const creatorEndpoint = process.env.CREATOR_ENDPOINT;
const productRef = process.env.PRODUCT_REF ?? 'stg-fixture';
const priceMinor = 500;
const currency = 'USD';
const quota = 100;
const operations = { answer: 1, maximum: quota, over_budget: quota + 1 };
const runId = Date.now().toString(36);
const fixtureName = 'stg-fixture';
const legacyFixturePrefix = 'stg-fixture-';
const fixturePath = '/use';
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const usage = `usage: node scripts/stg-fixtures.mjs [--verify] [--creator <id>]
       node scripts/stg-fixtures.mjs --reset

  --verify         drive one buyer through checkout and the paid notice
  --creator <id>   operator path only: reuse a creator instead of creating one
  --reset          archive this creator's stg-fixture-* projects and exit

Environment: DATABASE_URL, BASE_URL (default http://127.0.0.1:3000).
A normal run also needs CREATOR_ENDPOINT, FAKE_CHECKOUT_URL, PRODUCT_REF, and
either HUMMINGBIRD_SERVER_KEY (the creator's server key, created in the
dashboard; the only creator input the rehearsal needs; never printed) or
OPERATOR_TOKEN and HUMMINGBIRD_ENDPOINT_SECRET (the fake's endpoint secret,
sent to the operator attach route). After a supplied-key run creates the
connection it prints the generated endpoint secret once for the fake's env.
--reset needs DATABASE_URL and HUMMINGBIRD_SERVER_KEY.`;

let verify = false;
let reset = false;
let reuseCreator = null;
const args = process.argv.slice(2);
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--verify') {
    verify = true;
  } else if (arg === '--reset') {
    reset = true;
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

if (reset && verify) {
  console.error('stg-fixtures: --reset cannot be combined with --verify');
  process.exit(1);
}
if (reset && reuseCreator) {
  console.error(
    'stg-fixtures: --reset uses HUMMINGBIRD_SERVER_KEY, not --creator',
  );
  process.exit(1);
}

const required = reset
  ? ['DATABASE_URL', 'HUMMINGBIRD_SERVER_KEY']
  : [
      'DATABASE_URL',
      'CREATOR_ENDPOINT',
      'FAKE_CHECKOUT_URL',
      ...(providedServerKey
        ? []
        : ['OPERATOR_TOKEN', 'HUMMINGBIRD_ENDPOINT_SECRET']),
    ];
const missing = required.filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(`stg-fixtures: missing ${missing.join(', ')}`);
  process.exit(1);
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

function operationsMatch(left, right) {
  if (typeof left !== 'object' || left === null) return false;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key) => Object.hasOwn(right, key) && left[key] === right[key],
    )
  );
}

function planMatches(plan, desired) {
  return (
    plan.price_minor === desired.price_minor &&
    plan.currency === desired.currency &&
    plan.quota === desired.quota &&
    plan.quota_unit === desired.quota_unit &&
    plan.validity_seconds === desired.validity_seconds &&
    operationsMatch(plan.operations, desired.operations)
  );
}

function normalizedEndpoint(value) {
  try {
    const url = new URL(value);
    const path = url.pathname.endsWith('/')
      ? url.pathname.slice(0, -1)
      : url.pathname;
    return `${url.origin}${path}${url.search}${url.hash}`;
  } catch {
    return value;
  }
}

function assertLegacyFixtureProject(project) {
  if (
    typeof project?.name !== 'string' ||
    !project.name.startsWith(legacyFixturePrefix)
  )
    throw new Error(
      `refusing to archive project outside ${legacyFixturePrefix}*`,
    );
  if (typeof project.id !== 'string' || !uuidPattern.test(project.id))
    throw new Error('refusing to archive a project without a valid id');
}

let exitCode = 0;
try {
  if (reset) {
    const resetAuth = { authorization: `Bearer ${providedServerKey}` };
    const listed = await call('GET', '/v1/projects', undefined, resetAuth);
    if (!Array.isArray(listed.payload))
      throw new Error('the project list was not a list');
    let archivedCount = 0;
    for (const project of listed.payload) {
      if (
        typeof project?.name !== 'string' ||
        !project.name.startsWith(legacyFixturePrefix)
      )
        continue;
      assertLegacyFixtureProject(project);
      const archived = (
        await call(
          'POST',
          `/v1/projects/${project.id}/archive`,
          undefined,
          resetAuth,
        )
      ).payload;
      if (archived?.status !== 'archived')
        throw new Error(`archive did not archive project ${project.id}`);
      // Archived projects drop out of the live-service and sandbox capacity
      // counts, so archiving frees their services. Service removal after
      // archive is refused because an archived project is read-only.
      console.log(`archived   ${project.id} ${project.name}`);
      archivedCount += 1;
    }
    if (archivedCount === 0)
      console.log('reset      no stg-fixture-* projects');
  } else {
    const { creatorId, creatorKey, issued } = await creatorIdentity();
    const creatorAuth = { authorization: `Bearer ${creatorKey}` };

    const listedProjects = (
      await call('GET', '/v1/projects', undefined, creatorAuth)
    ).payload;
    if (!Array.isArray(listedProjects))
      throw new Error('the project list was not a list');
    const fixtureProjects = listedProjects.filter(
      (entry) => entry?.name === fixtureName,
    );
    let project =
      fixtureProjects.find((entry) => entry.status !== 'archived') ??
      fixtureProjects[0] ??
      null;
    if (!project) {
      project = (
        await call('POST', '/v1/projects', { name: fixtureName }, creatorAuth)
      ).payload;
    } else if (project.status === 'archived') {
      project = (
        await call(
          'POST',
          `/v1/projects/${project.id}/unarchive`,
          undefined,
          creatorAuth,
        )
      ).payload;
    }

    for (const mode of ['sandbox', 'live']) {
      await call(
        'PUT',
        `/v1/projects/${project.id}/config/${mode}`,
        {
          service_url: creatorEndpoint,
          payment_paths: ['provider_checkout'],
          checkout_url: fakeCheckoutUrl,
          params: {},
        },
        creatorAuth,
      );
    }

    const creatorEndpointBody = {
      project_id: project.id,
      endpoint_url: creatorEndpoint,
    };
    const operatorEndpointBody = {
      project_id: project.id,
      url: creatorEndpoint,
      bearer_token: providedEndpointSecret,
    };
    let creatorConnectionId;
    let createdEndpointSecret = null;
    let endpointReused = false;
    if (providedServerKey) {
      // The supplied key reaches the same save route the dashboard uses for
      // Add endpoint. Reuse the project's endpoint in place when one exists,
      // whether or not its URL moved; create it only when absent.
      const connectionList = (
        await call(
          'GET',
          `/v1/connections?project_id=${project.id}`,
          undefined,
          creatorAuth,
        )
      ).payload;
      const connections = connectionList?.creator_connections;
      if (!Array.isArray(connections))
        throw new Error('the connection list was not a list');
      const existing =
        connections.find(
          (entry) =>
            normalizedEndpoint(entry.endpoint_url) ===
            normalizedEndpoint(creatorEndpoint),
        ) ??
        connections[0] ??
        null;
      const saved = existing
        ? await call(
            'PUT',
            `/v1/connections/${existing.id}`,
            creatorEndpointBody,
            creatorAuth,
          )
        : await call(
            'POST',
            '/v1/connections',
            creatorEndpointBody,
            creatorAuth,
          );
      if (typeof saved.payload?.connection_id !== 'string')
        throw new Error('the creator endpoint route returned no connection id');
      creatorConnectionId = saved.payload.connection_id;
      endpointReused = existing !== null;
      if (!endpointReused) {
        // A new connection gets a platform-generated endpoint secret shown
        // once. The fake must be set to this value to answer the probe.
        if (
          typeof saved.payload?.endpoint_secret !== 'string' ||
          saved.payload.endpoint_secret.length === 0
        )
          throw new Error(
            'the creator endpoint route returned no endpoint secret',
          );
        createdEndpointSecret = saved.payload.endpoint_secret;
      }
    } else {
      // The operator path attaches with the endpoint secret the fake already
      // holds. A same-URL connection comes back as a 409 with its id, and no
      // request probes the endpoint with the key.
      const savedEndpoint = await send(
        'POST',
        `/v1/operator/creators/${creatorId}/endpoint`,
        { body: operatorEndpointBody, headers: operatorAuth },
      );
      if (savedEndpoint.status === 201) {
        creatorConnectionId = savedEndpoint.payload.connection_id;
      } else if (
        savedEndpoint.status === 409 &&
        typeof savedEndpoint.payload?.connection_id === 'string'
      ) {
        creatorConnectionId = savedEndpoint.payload.connection_id;
      } else {
        throw new Error(
          `the creator endpoint route returned ${savedEndpoint.status}: ${
            savedEndpoint.payload?.message ?? ''
          }`,
        );
      }
    }

    const services = (
      await call(
        'GET',
        `/v1/services?project_id=${project.id}`,
        undefined,
        creatorAuth,
      )
    ).payload;
    if (!Array.isArray(services))
      throw new Error('the service list was not a list');
    let service =
      services.find((entry) => entry.name === fixtureName) ??
      services.find(
        (entry) =>
          entry.normalized_path === fixturePath || entry.path === fixturePath,
      ) ??
      null;
    if (!service) {
      service = (
        await call(
          'POST',
          '/v1/services',
          { project_id: project.id, name: fixtureName, path: fixturePath },
          creatorAuth,
        )
      ).payload;
    } else if (service.name !== fixtureName || service.path !== fixturePath) {
      service = (
        await call(
          'PUT',
          `/v1/services/${service.id}`,
          { project_id: project.id, name: fixtureName, path: fixturePath },
          creatorAuth,
        )
      ).payload;
    }

    const desiredPlan = {
      price_minor: priceMinor,
      currency,
      quota,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations,
    };
    const plans = (
      await call(
        'GET',
        `/v1/plans?project_id=${project.id}`,
        undefined,
        creatorAuth,
      )
    ).payload;
    if (!Array.isArray(plans)) throw new Error('the plan list was not a list');
    const fixturePlans = plans.filter((entry) => entry.name === fixtureName);
    const currentPlan =
      fixturePlans.find((entry) => entry.current) ?? fixturePlans[0] ?? null;
    let version;
    if (!currentPlan) {
      version = (
        await call(
          'POST',
          '/v1/plans',
          { project_id: project.id, name: fixtureName, ...desiredPlan },
          creatorAuth,
        )
      ).payload;
    } else if (!planMatches(currentPlan, desiredPlan)) {
      version = (
        await call(
          'POST',
          `/v1/plans/${encodeURIComponent(fixtureName)}/versions`,
          { project_id: project.id, ...desiredPlan },
          creatorAuth,
        )
      ).payload;
    } else {
      version = currentPlan;
    }

    const displayMetadata = {
      name: 'Staging fixture item',
      description: 'Sold by the staging fixture run.',
      image_url: 'https://img.example/stg-fixture.png',
    };
    const items = (
      await call(
        'GET',
        `/v1/items?project_id=${project.id}`,
        undefined,
        creatorAuth,
      )
    ).payload;
    if (!Array.isArray(items)) throw new Error('the item list was not a list');
    let item = items.find((entry) => entry.slug === fixtureName) ?? null;
    const itemFields = {
      project_id: project.id,
      plan_version_id: version.id,
      provider: 'paddle',
      product_ref: productRef,
      endpoint_url: creatorEndpoint,
      service_id: service.id,
      creator_connection_id: creatorConnectionId,
      display_metadata: displayMetadata,
    };
    if (!item) {
      item = (
        await call(
          'POST',
          '/v1/items',
          { ...itemFields, slug: fixtureName },
          creatorAuth,
        )
      ).payload;
    } else {
      if (item.stage === 'archived') {
        item = (
          await call(
            'POST',
            `/v1/items/${item.id}/unarchive?project_id=${project.id}`,
            undefined,
            creatorAuth,
          )
        ).payload;
      }
      item = (
        await call('PATCH', `/v1/items/${item.id}`, itemFields, creatorAuth)
      ).payload;
    }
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
    const promoted = (
      await call(
        'POST',
        `/v1/projects/${project.id}/promote`,
        undefined,
        creatorAuth,
      )
    ).payload;
    if (promoted?.id !== project.id)
      throw new Error('promote returned a different project');

    console.log(`creator    ${creatorId ?? '(from the supplied server key)'}`);
    console.log(`project    ${project.id}`);
    console.log(`connection ${creatorConnectionId}`);
    console.log(`item       ${published.slug}`);
    console.log(`configs    sandbox, live -> ${fakeCheckoutUrl}`);
    console.log(
      'fake env   PADDLE_NOTIFICATION_SECRET, HUMMINGBIRD_SERVER_KEY, HUMMINGBIRD_ENDPOINT_SECRET',
    );
    if (createdEndpointSecret) {
      console.log(`endpoint   ${createdEndpointSecret}`);
      console.log(
        "note       set the fake's HUMMINGBIRD_ENDPOINT_SECRET to this generated secret;",
      );
      console.log(
        '           the platform shows it once, when it first creates the connection',
      );
    } else if (providedServerKey && endpointReused) {
      console.log(
        'note       the existing connection keeps its stored endpoint secret;',
      );
      console.log(
        "           the fake's HUMMINGBIRD_ENDPOINT_SECRET must be that stored secret",
      );
    }
    if (issued) {
      console.log(
        "note       set the fake's HUMMINGBIRD_SERVER_KEY to the key this run issued;",
      );
      console.log(
        '           its outbound paid notice and metering calls answer 401 without it (the key is not printed)',
      );
    }

    if (verify) {
      const driven = await driveBuyer({
        creatorAuth,
        linkId: published.link_id,
        projectId: project.id,
      });
      console.log(`order      ${driven.orderId}`);
      console.log(`claim      ${driven.claimId} redeemed`);
      console.log(
        `verified   payment paid, one entitlement ${driven.entitlementId}`,
      );
    }
  }
} catch (error) {
  console.error(
    `stg-fixtures: ${error instanceof Error ? error.message : error}`,
  );
  exitCode = 1;
}
process.exitCode = exitCode;
