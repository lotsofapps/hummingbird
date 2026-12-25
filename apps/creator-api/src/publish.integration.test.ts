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
  createPurchaseHandleSigner,
} from '@hummingbird/application/commerce';
import type { OfferAudit } from '@hummingbird/application/offers';
import type { CreatorReadStore } from '@hummingbird/application/reads';
import type { CreatorEndpointAllowlist } from '@hummingbird/providers';
import {
  createCreatorService,
  parseCreatorEndpointAllowlist,
} from '@hummingbird/providers';
import {
  createPool,
  hashApiToken,
  PostgresCommerceStore,
  PostgresConnectionStore,
  PostgresOfferStore,
} from '@hummingbird/db';
import { applyMigrations } from '@hummingbird/db/migrate';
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
const rawToken = 'raw-creator-token';

let creatorId = '';
let projectId = '';
let projectPublicId = '';
let creatorConnectionId = '';
let itemId = '';
let linkId = '';
let allowlist: CreatorEndpointAllowlist;
let connections: PostgresConnectionStore;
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

function availabilityWarnings(): Record<string, unknown>[] {
  return lines
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter(
      (entry) =>
        entry.msg ===
        'creator availability check failed; availability is unknown',
    );
}

function publish() {
  return server!.inject({
    method: 'POST',
    url: `/v1/items/${itemId}/publish?project_id=${projectId}`,
    headers: { authorization: `Bearer ${rawToken}` },
  });
}

function publicItem() {
  return server!.inject({ method: 'GET', url: `/v1/public/items/${linkId}` });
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
  const purchaseCookieValue = /hb_purchase=([^;]+)/.exec(cookie)?.[1];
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
    headers: { authorization: `Bearer ${rawToken}` },
    payload: noticePayload,
  });
  expect(notice.statusCode).toBe(200);
  expect(notice.json()).toEqual({ outcome: 'paid' });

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
    apiToken: 'fake-token',
    serviceSecret: 'fake-service-secret',
    faults: true,
  });
  const { url } = await fake.listen();
  fakeUrl = url;
  allowlist = parseCreatorEndpointAllowlist(url);
  connections = new PostgresConnectionStore(pool, encryption, allowlist);

  const provisioned = await offers.provisionCreator({
    issuer: 'https://issuer.example',
    subject: `publish-${Date.now()}`,
    tokenHash: hashApiToken(rawToken),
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
    `UPDATE project SET status = 'live',
       made_live_at = $3
     WHERE creator_id = $1 AND id = $2`,
    [creatorId, projectId, now],
  );
  projectPublicId = (
    await pool.query<{ public_id: string }>(
      'SELECT public_id FROM project WHERE id = $1',
      [projectId],
    )
  ).rows[0]!.public_id;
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
    bearerToken: 'fake-service-secret',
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
      payment_paths: ['provider_checkout'],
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
      product_ref: 'product-1',
      service_id: service.id,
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

  const creator = createCreatorService(connections, {
    allowlist,
    log: (line) => lines.push(JSON.stringify(line)),
  });
  lines = [];
  server = createServer({
    store: new PostgresCommerceStore(pool),
    offers,
    reads: {} as CreatorReadStore,
    ledger: { balance: async () => null } as unknown as Ledger,
    notifications: {
      get: async () => ({ email: null }),
      set: async () => ({ email: null }),
    },
    creator,
    connections,
    handles: createPurchaseHandleSigner('v1', '22'.repeat(32)),
    encryption,
    hashToken: hashApiToken,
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

  it('publishes stored display metadata without calling the creator', async () => {
    const response = await publish();
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.published_at).not.toBeNull();
    expect(body.display_metadata).toEqual({
      name: 'Placeholder',
      description: 'Replaced on publish.',
      image_url: 'https://img.example/placeholder.png',
    });
    expect(fake!.report().calls).toEqual({});
  });

  it('asks the creator for availability on each public page load', async () => {
    expect((await publish()).statusCode).toBe(200);

    const first = await publicItem();
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({
      slug: 'item-one',
      name: 'Placeholder',
      description: 'Replaced on publish.',
      image_url: 'https://img.example/placeholder.png',
      cover_url: null,
      video_url: null,
      gallery_urls: [],
      gallery_layout: null,
      offer_position: 1,
      offer_state: 'published',
      project: {
        public_id: projectPublicId,
        name: 'Default',
        status: 'live',
        theme: 'slip',
        accent: 'rust',
        list_layout: null,
        cover_style: null,
        mark_url: null,
        cover_url: null,
        intro_video_url: null,
      },
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      endpoint_url: fakeUrl,
      seller_name: 'Default',
      operations: { call: 3 },
      availability: 'available',
      available: true,
      unavailable_reason: null,
      purchasable: true,
      on_sale: { on_sale: true },
    });

    const second = await publicItem();
    expect(second.statusCode).toBe(200);
    expect(fake!.report().calls['POST /v1/availability']).toBe(2);
  });

  it('marks the offer unknown and warns once when availability returns 500', async () => {
    await armFault('500');
    const response = await publicItem();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      availability: 'unknown',
      available: false,
      unavailable_reason: null,
      purchasable: false,
    });
    const logged = availabilityWarnings();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      slug: 'item-one',
      product_ref: 'product-1',
      cause: 'creator request failed with status 500',
    });
  });

  it('marks the offer unknown and warns once when availability times out', async () => {
    await armFault('slow');
    const response = await publicItem();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      availability: 'unknown',
      available: false,
      unavailable_reason: null,
      purchasable: false,
    });
    const logged = availabilityWarnings();
    expect(logged).toHaveLength(1);
    expect(logged[0]!.cause).toContain('timed out');
  });

  it('checks availability through the real client', async () => {
    const client = createCreatorService(connections, { allowlist });
    expect(
      await client.checkAvailability({
        connectionId: creatorConnectionId,
        productRef: 'product-1',
      }),
    ).toEqual({ available: true });

    await armFault('500');
    await expect(
      client.checkAvailability({
        connectionId: creatorConnectionId,
        productRef: 'product-1',
      }),
    ).rejects.toThrow('creator request failed');
  });
});

suite('creator-api publish integration', () => {
  startSuite();

  it('issues the claim at once and joins the buyer run', async () => {
    const runId = `run-${randomUUID()}`;
    const purchase = await completePurchase(runId);

    const order = await pool.query<{
      payment_status: string;
      fulfillment_status: string;
      claim_id: string | null;
    }>(
      `SELECT payment_status, fulfillment_status, claim_id
         FROM commerce_order WHERE id = $1`,
      [purchase.orderId],
    );
    expect(order.rows[0]).toMatchObject({
      payment_status: 'paid',
      fulfillment_status: 'fulfilled',
    });
    expect(order.rows[0]?.claim_id).not.toBeNull();

    // The paid notice carries no run id, so the claim lands in the buyer's
    // story through the checkout and redemption requests that do.
    expect(eventLines(runId).map((line) => line.event)).toEqual([
      'checkout.started',
      'checkout.handed_off',
      'claim.redeemed',
      'entitlement.created',
    ]);

    // A redelivery changes nothing: same answer, no second claim.
    const repeat = await server!.inject({
      method: 'POST',
      url: purchase.notice.url,
      headers: { authorization: `Bearer ${rawToken}` },
      payload: purchase.notice.payload,
    });
    expect(repeat.statusCode).toBe(200);
    expect(repeat.json()).toEqual({ outcome: 'duplicate' });
    const claims = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM claim_code
        WHERE creator_id = $1 AND order_id = $2`,
      [creatorId, purchase.orderId],
    );
    expect(claims.rows[0]?.count).toBe(1);
    expect(eventLines(runId).map((line) => line.event)).toEqual([
      'checkout.started',
      'checkout.handed_off',
      'claim.redeemed',
      'entitlement.created',
    ]);

    // Each buyer step's audit row carries the same run id, so the line and the
    // row can be joined. No reservation is recorded.
    const audit = await pool.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE correlation_id = $1 ORDER BY id`,
      [runId],
    );
    expect(audit.rows.map((row) => row.action)).toEqual([
      'checkout_started',
      'creator_checkout_handoff',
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
      rawToken,
      purchase.notice.payload.checkout_key,
      'fake-token',
      'fake-service-secret',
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
