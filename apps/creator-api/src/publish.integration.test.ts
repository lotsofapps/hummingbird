import { randomUUID } from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Ledger } from '@hummingbird/application';
import {
  createAesGcmEncryption,
  createCommerceUseCases,
  createPurchaseHandleSigner,
} from '@hummingbird/application/commerce';
import type { OfferAudit } from '@hummingbird/application/offers';
import type { CreatorReadStore } from '@hummingbird/application/reads';
import type {
  CreatorEndpointAllowlist,
  CreatorService,
} from '@hummingbird/providers';
import {
  createCreatorService,
  parseCreatorEndpointAllowlist,
} from '@hummingbird/providers';
import {
  createPool,
  hashCreatorKey,
  PostgresCommerceStore,
  PostgresConnectionStore,
  PostgresOfferStore,
} from '@hummingbird/db';
import { applyMigrations } from '@hummingbird/db/migrate';
import { createRunLog } from '@hummingbird/observability';
import type { FakeCreatorServer } from '@hummingbird/fake-creator';
import { createFakeCreator } from '@hummingbird/fake-creator';
import { createServer } from './server.js';

// Drives the real creator client over loopback against apps/fake-creator and
// the real Creator API publish path, over the temp PostgreSQL database. This is
// the failure map the publish catch has to keep: a success, and one warn line
// per failure naming the connection and the underlying cause.

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = createPool();
const offers = new PostgresOfferStore(pool);
const encryption = createAesGcmEncryption('11'.repeat(32));
const now = new Date('2026-02-01T00:00:00Z');
const rawKey = 'raw-creator-key';

let creatorId = '';
let projectId = '';
let creatorConnectionId = '';
let itemId = '';
let linkId = '';
let allowlist: CreatorEndpointAllowlist;
let connections: PostgresConnectionStore;
let sweep: ReturnType<typeof createCommerceUseCases> | undefined;
let fake: FakeCreatorServer | undefined;
let fakeUrl = '';
let server: FastifyInstance | undefined;
let lines: string[] = [];

function audit(
  action: string,
  entityType: OfferAudit['entityType'],
  entityId: string,
): OfferAudit {
  return {
    actorType: 'creator_service',
    actorId: creatorId,
    entityType,
    entityId,
    action,
    before: {},
    after: {},
    occurredAt: now,
  };
}

async function armFault(mode: string, count = 1): Promise<void> {
  const response = await fetch(`${fakeUrl}/fake/fault`, {
    method: 'POST',
    headers: {
      authorization: 'Bearer fake-token',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ mode, count }),
  });
  expect(response.status).toBe(200);
}

function warnings(): Record<string, unknown>[] {
  return lines
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter(
      (entry) => entry.msg === 'creator metadata fetch failed during publish',
    );
}

function refreshWarnings(): Record<string, unknown>[] {
  return lines
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter(
      (entry) =>
        entry.msg ===
        'creator metadata refresh failed; serving cached metadata',
    );
}

function publish() {
  return server!.inject({
    method: 'POST',
    url: `/v1/items/${itemId}/publish?project_id=${projectId}`,
    headers: { authorization: `Bearer ${rawKey}` },
  });
}

function publicItem() {
  return server!.inject({ method: 'GET', url: `/v1/public/items/${linkId}` });
}

const lastGood = {
  name: 'Last good name',
  description: 'Cached before the creator went quiet.',
  image_url: 'https://img.example/last-good.png',
};

async function primeCacheWithLastGoodMetadata(): Promise<void> {
  const published = await publish();
  expect(published.statusCode).toBe(200);
  const primed = await publicItem();
  expect(primed.statusCode).toBe(200);
  await pool.query(
    `UPDATE metadata_cache
        SET name = $1, description = $2, image_url = $3,
            fetched_at = now() - interval '6 minutes',
            expires_at = now() - interval '1 minute'
      WHERE creator_id = $4 AND sellable_item_id = $5`,
    [
      lastGood.name,
      lastGood.description,
      lastGood.image_url,
      creatorId,
      itemId,
    ],
  );
  lines = [];
}

const moneyEvents = new Set([
  'checkout.started',
  'reservation.created',
  'checkout.handed_off',
  'claim.issued',
  'claim.redeemed',
  'entitlement.created',
  'usage.authorized',
  'usage.settled',
  'usage.released',
  'run.failed',
]);

function eventLines(runId: string): Record<string, unknown>[] {
  const parsed: Record<string, unknown>[] = [];
  for (const line of lines) {
    try {
      const entry = JSON.parse(line) as Record<string, unknown>;
      if (
        entry.run_id === runId &&
        typeof entry.event === 'string' &&
        moneyEvents.has(entry.event)
      )
        parsed.push(entry);
    } catch {
      // A non-JSON line is not a run event.
    }
  }
  return parsed;
}

type PaidPurchase = {
  orderId: string;
  purchaseHandle: string;
  claimCode: string;
  accessSecret: string;
  notice: {
    url: string;
    payload: { checkout_key: string; amount_minor: number; currency: string };
  };
};

async function completePurchase(
  runId: string,
  email?: string,
): Promise<PaidPurchase> {
  const published = await publish();
  expect(published.statusCode).toBe(200);

  const checkout = await server!.inject({
    method: 'POST',
    url: '/v1/public/checkouts',
    headers: { 'x-run-id': runId },
    payload: {
      sellable_item_link_id: linkId,
      idempotency_key: randomUUID(),
      ...(email ? { recovery_email: email } : {}),
    },
  });
  expect(checkout.statusCode).toBe(200);
  const orderId = checkout.json<{ order_id: string }>().order_id;
  const cookie = String(checkout.headers['set-cookie']);
  const purchaseCookieValue = /fm_purchase=([^;]+)/.exec(cookie)?.[1];
  const decodedPurchaseCookie = purchaseCookieValue
    ? decodeURIComponent(purchaseCookieValue)
    : '';
  let purchaseHandle: string | undefined;
  try {
    const parsed: unknown = JSON.parse(decodedPurchaseCookie);
    if (Array.isArray(parsed) && typeof parsed[0] === 'string')
      purchaseHandle = parsed[0];
  } catch {
    purchaseHandle = decodedPurchaseCookie || undefined;
  }
  if (!purchaseHandle)
    throw new Error('checkout did not set a purchase handle');

  const checkoutUrl = checkout.json<{ checkout_url: string }>().checkout_url;
  const checkoutNonce = new URL(checkoutUrl).searchParams.get('checkout_key');
  if (!checkoutNonce)
    throw new Error('creator checkout did not carry a checkout key');

  // The creator verified the provider webhook itself and now tells the
  // platform about the payment with its own credentials.
  const noticeUrl = `/v1/orders/${orderId}/paid-notice`;
  const noticePayload = {
    checkout_key: checkoutNonce,
    amount_minor: 500,
    currency: 'USD' as const,
  };
  const notice = await server!.inject({
    method: 'POST',
    url: noticeUrl,
    headers: { authorization: `Bearer ${rawKey}` },
    payload: noticePayload,
  });
  expect(notice.statusCode).toBe(200);
  expect(notice.json()).toEqual({ outcome: 'paid' });

  // Fulfilment is driven by the confirmation sweep, not by the notice.
  expect(await sweep!.retryConfirmations()).toBe(1);

  const status = await server!.inject({
    method: 'GET',
    url: '/v1/public/purchase',
    headers: { authorization: `Bearer ${purchaseHandle}` },
  });
  expect(status.statusCode).toBe(200);
  const claimCode = status.json<{ claim_code: string | null }>().claim_code;
  if (!claimCode) throw new Error('paid order has no claim code');

  const redeemed = await server!.inject({
    method: 'POST',
    url: '/v1/public/claims/redeem',
    headers: { 'x-run-id': runId },
    payload: { claim_code: claimCode },
  });
  expect(redeemed.statusCode).toBe(200);
  const accessSecret = redeemed.json<{ access_secret: string }>().access_secret;

  return {
    orderId,
    purchaseHandle,
    claimCode,
    accessSecret,
    notice: { url: noticeUrl, payload: noticePayload },
  };
}

async function startHarness(): Promise<void> {
  await pool.query('TRUNCATE creator CASCADE');
  await pool.query('DELETE FROM platform_user');

  fake = createFakeCreator({
    serverKey: 'fake-token',
    capacity: 10,
    faults: true,
  });
  const { url } = await fake.listen();
  fakeUrl = url;
  allowlist = parseCreatorEndpointAllowlist(url);
  connections = new PostgresConnectionStore(pool, encryption, allowlist);

  const provisioned = await offers.provisionCreator({
    issuer: 'https://issuer.example',
    subject: `publish-${Date.now()}`,
    keyHash: hashCreatorKey(rawKey),
    actorId: 'operator-test',
    now,
  });
  creatorId = provisioned.creatorId;
  projectId = (
    await offers.createProject({
      creatorId,
      name: 'Default',
      now,
      audit: audit('project_created', 'project', creatorId),
    })
  ).id;
  await pool.query(
    `UPDATE project SET environment = 'live', stage = 'published',
       made_live_at = $3
     WHERE creator_id = $1 AND id = $2`,
    [creatorId, projectId, now],
  );
  await pool.query(
    `UPDATE creator_service_plan
     SET status = 'active', tier = 'studio', studio_extra_blocks = 2
     WHERE creator_id = $1`,
    [creatorId],
  );
  creatorConnectionId = await connections.provisionCreator({
    creatorId,
    projectId,
    endpointUrl: url,
    bearerToken: 'fake-token',
    actorId: 'operator-test',
  });
  const service = await offers.createProjectService({
    creatorId,
    projectId,
    id: randomUUID(),
    name: 'Use',
    path: '/use',
    normalizedPath: '/use',
    now,
    audit: audit('project_service_created', 'project_service', projectId),
  });
  await offers.saveProjectConfig({
    creatorId,
    projectId,
    mode: 'live',
    config: {
      service_url: null,
      payment_path: 'provider_checkout',
      checkout_url: 'https://creator.example/checkout',
      params: {},
    },
    now,
    audit: audit('project_config_saved', 'project', projectId),
  });

  const plan = await offers.createPlan({
    creatorId,
    projectId,
    name: 'starter',
    plan: {
      priceMinor: 500,
      currency: 'USD',
      quota: 100,
      quotaUnit: 'credits',
      validitySeconds: 86_400,
      operations: { call: 3 },
    },
    now,
    audit: audit('plan_created', 'plan_version', 'starter'),
  });
  const item = await offers.createItem({
    creatorId,
    projectId,
    linkId: 'linkid123456',
    item: {
      project_id: projectId,
      slug: 'item-one',
      plan_version_id: plan.id,
      provider: 'paddle',
      product_ref: 'product-1',
      endpoint_url: url,
      service_id: service.id,
      creator_connection_id: creatorConnectionId,
      display_metadata: {
        name: 'Placeholder',
        description: 'Replaced on publish.',
        image_url: 'https://img.example/placeholder.png',
      },
    },
    now,
    audit: audit('item_created', 'sellable_item', 'item-one'),
  });
  itemId = item.id;
  linkId = item.linkId;

  await pool.query(
    `INSERT INTO provider_price_link
      (creator_id, sellable_item_id, plan_version_id, provider,
       provider_price_id, acknowledged_at, acknowledged_by)
     VALUES ($1, $2, $3, 'paddle', 'pri_publish', now(), 'creator-test')`,
    [creatorId, item.id, plan.id],
  );

  const creator = createCreatorService(connections, {
    allowlist,
    log: (line) => lines.push(JSON.stringify(line)),
  });
  lines = [];
  sweep = createCommerceUseCases({
    store: new PostgresCommerceStore(pool),
    creator,
    handles: createPurchaseHandleSigner('v1', '22'.repeat(32)),
    encryption,
    email: { send: async () => undefined },
    runFor: (runId) =>
      createRunLog({
        runId,
        service: 'creator-api',
        write: (line) => lines.push(JSON.stringify(line)),
      }),
  });
  server = createServer({
    store: new PostgresCommerceStore(pool),
    offers,
    reads: {} as CreatorReadStore,
    ledger: { balance: async () => null } as unknown as Ledger,
    fees: { listFeeModels: async () => [] },
    notifications: { set: async () => ({ email: null }) },
    creator,
    connections,
    handles: createPurchaseHandleSigner('v1', '22'.repeat(32)),
    encryption,
    hashKey: hashCreatorKey,
    creatorEndpoints: allowlist,
    logger: {
      level: 'info',
      stream: {
        write: (line: string) => {
          lines.push(line);
        },
      },
    },
  });
  await server.ready();
}

async function stopHarness(): Promise<void> {
  await server?.close();
  server = undefined;
  sweep = undefined;
  await fake?.close();
  fake = undefined;
}

function startSuite(): void {
  beforeAll(async () => {
    await applyMigrations(pool);
  });
  beforeEach(startHarness);
  afterEach(stopHarness);
}

suite('publish against the fake creator', () => {
  startSuite();

  it('publishes when the creator answers the metadata contract', async () => {
    const response = await publish();
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.published_at).not.toBeNull();
    expect(body.display_metadata).toEqual({
      name: 'Local fake item',
      description: 'Served by apps/fake-creator on the loopback interface.',
      image_url: 'https://img.example/fake-creator.png',
    });
    expect(fake!.report().calls['POST /v1/metadata']).toBe(1);
    expect(warnings()).toHaveLength(0);
  });

  it('fails 503 and warns once when metadata is invalid', async () => {
    await armFault('bad-metadata');
    const response = await publish();
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      code: 'unavailable',
      message:
        'Creator metadata response was invalid. Check that the creator service answers /v1/metadata in the expected format.',
    });
    const logged = warnings();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      creator_connection_id: creatorConnectionId,
      cause: 'invalid creator metadata response',
      failure_kind: 'invalid_response',
    });
  });

  it('fails 503 with a different cause when the creator returns 500', async () => {
    await armFault('500');
    const response = await publish();
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      code: 'unavailable',
      message:
        'Creator metadata endpoint returned 500. Check the creator service health and the creator connection in Setup.',
    });
    const logged = warnings();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      creator_connection_id: creatorConnectionId,
      cause: 'creator request failed with status 500',
      failure_kind: 'http_status',
      http_status: 500,
    });
  });

  it('fails 503 and the log names the timeout when the creator is slow', async () => {
    await armFault('slow');
    const response = await publish();
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      code: 'unavailable',
      message:
        'Creator metadata request timed out. Check that the creator service is running and reachable.',
    });
    const logged = warnings();
    expect(logged).toHaveLength(1);
    expect(logged[0]!.cause).toContain('timed out');
    expect(logged[0]).toMatchObject({
      creator_connection_id: creatorConnectionId,
      failure_kind: 'timeout',
    });
  });

  it('serves the last good metadata and warns once when a stale refresh gets a 500', async () => {
    await primeCacheWithLastGoodMetadata();
    await armFault('500');

    const response = await publicItem();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      slug: 'item-one',
      ...lastGood,
      presentation: {
        layout: 'classic',
        icon_url: null,
        hero_url: null,
        gallery_urls: [],
      },
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      provider: 'paddle',
      endpoint_url: fakeUrl,
      seller_name: 'Default',
      operations: { call: 3 },
      purchasable: true,
      on_sale: { on_sale: true },
    });
    const logged = refreshWarnings();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      slug: 'item-one',
      product_ref: 'product-1',
      cause: 'creator request failed with status 500',
    });
  });

  it('serves the last good metadata and warns once when a stale refresh times out', async () => {
    await primeCacheWithLastGoodMetadata();
    await armFault('slow');

    const response = await publicItem();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ slug: 'item-one', ...lastGood });
    const logged = refreshWarnings();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      slug: 'item-one',
      product_ref: 'product-1',
    });
    expect(logged[0]!.cause).toContain('timed out');
  });

  it('refuses when the creator never produced metadata', async () => {
    await pool.query(
      `UPDATE sellable_item
          SET published_at = now(), display_metadata = '{}'::jsonb
        WHERE id = $1`,
      [itemId],
    );
    await armFault('500');

    const response = await publicItem();

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      code: 'unavailable',
      message: 'item metadata unavailable',
    });
    expect(refreshWarnings()).toHaveLength(0);
    const cached = await pool.query(
      'SELECT 1 FROM metadata_cache WHERE sellable_item_id = $1',
      [itemId],
    );
    expect(cached.rowCount).toBe(0);
  });

  it('reserves idempotently and confirms against the fake', async () => {
    const client: CreatorService = createCreatorService(connections, {
      allowlist,
    });
    const first = await client.reserve({
      connectionId: creatorConnectionId,
      productRef: 'product-1',
      attemptKey: 'attempt-1',
    });
    expect(first.status).toBe('reserved');
    if (first.status !== 'reserved') throw new Error('unreachable');
    const repeat = await client.reserve({
      connectionId: creatorConnectionId,
      productRef: 'product-1',
      attemptKey: 'attempt-1',
    });
    expect(repeat).toEqual(first);
    expect(
      await client.confirm({
        connectionId: creatorConnectionId,
        reservationId: first.reservationId,
        confirmationKey: 'confirmation-1',
      }),
    ).toBe('consumed');
  });

  it('surfaces a 429 and a broken duplicate through the real client', async () => {
    const client: CreatorService = createCreatorService(connections, {
      allowlist,
    });
    await armFault('429');
    await expect(
      client.reserve({
        connectionId: creatorConnectionId,
        productRef: 'product-1',
        attemptKey: 'attempt-rate-limited',
      }),
    ).rejects.toThrow('creator request failed');

    await armFault('dup-reservation', 2);
    const first = await client.reserve({
      connectionId: creatorConnectionId,
      productRef: 'product-1',
      attemptKey: 'attempt-dup',
    });
    const second = await client.reserve({
      connectionId: creatorConnectionId,
      productRef: 'product-1',
      attemptKey: 'attempt-dup',
    });
    if (first.status !== 'reserved' || second.status !== 'reserved')
      throw new Error('expected two reservations');
    expect(second.reservationId).not.toBe(first.reservationId);
  });
});

suite('creator-api publish integration', () => {
  startSuite();

  it('joins the confirmation sweep to the buyer run', async () => {
    const runId = `run-${randomUUID()}`;
    const purchase = await completePurchase(runId);

    // The paid notice carries no run id, but fulfilment recovers the run that
    // opened the order, so the sweep's claim joins the buyer's story.
    expect(eventLines(runId).map((line) => line.event)).toEqual([
      'checkout.started',
      'reservation.created',
      'checkout.handed_off',
      'claim.issued',
      'claim.redeemed',
      'entitlement.created',
    ]);
    const issued = lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((entry) => entry.event === 'claim.issued');
    expect(issued).toHaveLength(1);
    expect(issued[0]).toMatchObject({ order_id: purchase.orderId });

    // A redelivery changes nothing: same answer, no second claim.
    const repeat = await server!.inject({
      method: 'POST',
      url: purchase.notice.url,
      headers: { authorization: `Bearer ${rawKey}` },
      payload: purchase.notice.payload,
    });
    expect(repeat.statusCode).toBe(200);
    expect(repeat.json()).toEqual({ outcome: 'duplicate' });
    expect(
      lines
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter((entry) => entry.event === 'claim.issued'),
    ).toHaveLength(1);
    expect(eventLines(runId).map((line) => line.event)).toEqual([
      'checkout.started',
      'reservation.created',
      'checkout.handed_off',
      'claim.issued',
      'claim.redeemed',
      'entitlement.created',
    ]);

    // Each buyer step's audit row carries the same run id, so the line and the
    // row can be joined.
    const audit = await pool.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE correlation_id = $1 ORDER BY id`,
      [runId],
    );
    expect(audit.rows.map((row) => row.action)).toEqual([
      'checkout_started',
      'reservation_created',
      'creator_checkout_handoff',
      'reservation_consumed',
      'claim_issued',
      'claim_redeemed',
      'entitlement_created',
    ]);
  });

  it('keeps secrets and buyer email out of the run log', async () => {
    const runId = `run-${randomUUID()}`;
    const email = 'buyer@example.com';
    const purchase = await completePurchase(runId, email);
    const secrets = [
      purchase.claimCode,
      purchase.accessSecret,
      purchase.purchaseHandle,
      rawKey,
      purchase.notice.payload.checkout_key,
      'fake-token',
      email,
    ];

    const logged = lines.join('\n');
    for (const secret of secrets) expect(logged).not.toContain(secret);

    const audit = await pool.query<{ row: string }>(
      `SELECT row_to_json(entry)::text AS row FROM audit_log AS entry
       WHERE correlation_id = $1`,
      [runId],
    );
    expect(audit.rowCount).toBeGreaterThan(0);
    for (const { row } of audit.rows)
      for (const secret of secrets) expect(row).not.toContain(secret);

    // The journal is still enough to tell the story: run id, ids, outcomes.
    const events = eventLines(runId);
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((line) => line.run_id === runId)).toBe(true);
    expect(events.map((line) => line.event)).toContain('entitlement.created');
  });
});

afterAll(async () => {
  await pool.end();
});
