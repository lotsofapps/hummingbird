import type { FastifyInstance } from 'fastify';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import type { Ledger } from '@flea-market/application';
import {
  createAesGcmEncryption,
  createPurchaseHandleSigner,
} from '@flea-market/application/commerce';
import type { CreatorReadStore } from '@flea-market/application/reads';
import type { CreateOfferView } from '@flea-market/contracts';
import {
  createPool,
  hashCreatorKey,
  PostgresCommerceStore,
  PostgresConnectionStore,
  PostgresOfferStore,
} from '@flea-market/db';
import { applyMigrations } from '@flea-market/db/migrate';
import {
  createCreatorService,
  createPaymentProviderReader,
} from '@flea-market/providers';
import { createServer } from './server.js';

// Drives the combined POST /v1/offers wizard over real HTTP against the real
// Creator API and the temp PostgreSQL database. This is the only place the
// route meets the store: the unit tests replace the store, and the store tests
// call it directly, so only this suite proves the one-step offer actually
// persists a plan and its item and returns the same rows.

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = createPool();
const rawKey = 'raw-creator-key';
const now = new Date('2026-02-01T00:00:00Z');
const endpointUrl = 'https://creator.example/api';

let offers: PostgresOfferStore;
let creatorId = '';
let projectId = '';
let creatorConnectionId = '';
let providerConnectionId = '';
let server: FastifyInstance | undefined;
let baseUrl = '';

function startOffer(slug = 'item-one', planName = 'starter') {
  return {
    project_id: projectId,
    plan: {
      name: planName,
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
    },
    item: {
      slug,
      provider: 'stripe',
      product_ref: 'product-1',
      endpoint_url: endpointUrl,
      creator_connection_id: creatorConnectionId,
      provider_connection_id: providerConnectionId,
      display_metadata: {
        name: 'Starter',
        description: 'A starter item',
        image_url: 'https://creator.example/image.png',
      },
    },
  };
}

async function request(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${rawKey}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

async function startHarness(): Promise<void> {
  await pool.query('TRUNCATE creator CASCADE');
  await pool.query('DELETE FROM platform_user');

  offers = new PostgresOfferStore(pool);
  const connections = new PostgresConnectionStore(
    pool,
    createAesGcmEncryption('11'.repeat(32)),
  );

  const provisioned = await offers.provisionCreator({
    issuer: 'https://issuer.example',
    subject: `offers-${Date.now()}`,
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
      audit: {
        actorType: 'creator_service',
        actorId: 'operator-test',
        entityType: 'project',
        entityId: creatorId,
        action: 'project_created',
        before: {},
        after: {},
        occurredAt: now,
      },
    })
  ).id;
  creatorConnectionId = await connections.provisionCreator({
    creatorId,
    projectId,
    endpointUrl,
    bearerToken: 'creator-secret-fixture',
    actorId: 'operator-test',
  });
  providerConnectionId = await connections.provisionStripe({
    creatorId,
    providerAccountId: 'acct_test',
    apiKey: 'sk_test_fixture',
    webhookSecret: 'whsec_fixture',
    actorId: 'operator-test',
  });

  server = createServer({
    store: new PostgresCommerceStore(pool),
    offers,
    reads: {} as CreatorReadStore,
    ledger: { balance: async () => null } as unknown as Ledger,
    fees: { listFeeModels: async () => [] },
    notifications: { set: async () => ({ email: null }) },
    creator: createCreatorService(connections, {}),
    connections,
    providers: createPaymentProviderReader([]),
    handles: createPurchaseHandleSigner('v1', '22'.repeat(32)),
    encryption: createAesGcmEncryption('11'.repeat(32)),
    hashKey: hashCreatorKey,
    logger: false,
  });
  await server.ready();
  baseUrl = await server.listen({ port: 0, host: '127.0.0.1' });
}

async function stopHarness(): Promise<void> {
  await server?.close();
  server = undefined;
}

suite('creator-api combined offer integration', () => {
  beforeAll(async () => {
    await applyMigrations(pool);
  });
  beforeEach(startHarness);
  afterEach(stopHarness);

  afterAll(async () => {
    await pool.end();
  });

  it('persists the plan and the item and returns those rows', async () => {
    const created = await request('POST', '/v1/offers', startOffer());

    expect(created.status).toBe(201);
    const offer = created.body as CreateOfferView;
    expect(offer.plan).toMatchObject({
      project_id: projectId,
      name: 'starter',
      version: 1,
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
      current: true,
    });
    expect(offer.item).toMatchObject({
      project_id: projectId,
      slug: 'item-one',
      plan_version_id: offer.plan.id,
      provider: 'stripe',
      product_ref: 'product-1',
      endpoint_url: endpointUrl,
      creator_connection_id: creatorConnectionId,
      provider_connection_id: providerConnectionId,
      display_metadata: {
        name: 'Starter',
        description: 'A starter item',
        image_url: 'https://creator.example/image.png',
      },
      published_at: null,
    });

    const plan = await pool.query<{
      creator_id: string;
      project_id: string;
      name: string;
      version: number;
      price_minor: number;
      currency: string;
      quota: number;
      quota_unit: string;
      validity_seconds: number;
      operation_costs: Record<string, number>;
    }>(
      `SELECT creator_id, project_id, name, version,
              price_minor::int AS price_minor, currency, quota::int AS quota,
              quota_unit, validity_seconds::int AS validity_seconds,
              operation_costs
         FROM plan_version WHERE id = $1`,
      [offer.plan.id],
    );
    expect(plan.rows).toEqual([
      {
        creator_id: creatorId,
        project_id: projectId,
        name: 'starter',
        version: 1,
        price_minor: 500,
        currency: 'USD',
        quota: 100,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operation_costs: { call: 3 },
      },
    ]);

    const pointer = await pool.query<{ plan_version_id: string }>(
      `SELECT plan_version_id FROM plan_current
        WHERE creator_id = $1 AND project_id = $2 AND name = $3`,
      [creatorId, projectId, 'starter'],
    );
    expect(pointer.rows).toEqual([{ plan_version_id: offer.plan.id }]);

    const item = await pool.query<{
      creator_id: string;
      project_id: string;
      slug: string;
      plan_version_id: string;
      provider: string;
      product_ref: string;
      endpoint_url: string;
      creator_connection_id: string;
      provider_connection_id: string;
      display_metadata: Record<string, string>;
      published_at: Date | null;
    }>(
      `SELECT creator_id, project_id, slug, plan_version_id, provider,
              product_ref, endpoint_url, creator_connection_id,
              provider_connection_id, display_metadata, published_at
         FROM sellable_item WHERE id = $1`,
      [offer.item.id],
    );
    expect(item.rows).toEqual([
      {
        creator_id: creatorId,
        project_id: projectId,
        slug: 'item-one',
        plan_version_id: offer.plan.id,
        provider: 'stripe',
        product_ref: 'product-1',
        endpoint_url: endpointUrl,
        creator_connection_id: creatorConnectionId,
        provider_connection_id: providerConnectionId,
        display_metadata: {
          name: 'Starter',
          description: 'A starter item',
          image_url: 'https://creator.example/image.png',
        },
        published_at: null,
      },
    ]);

    const audit = await pool.query<{
      action: string;
      entity_type: string;
      entity_id: string;
    }>(
      `SELECT action, entity_type, entity_id FROM audit_log
        WHERE creator_id = $1 AND project_id = $2
          AND action IN ('plan_created', 'item_created')
        ORDER BY id`,
      [creatorId, projectId],
    );
    expect(audit.rows).toEqual([
      {
        action: 'plan_created',
        entity_type: 'plan_version',
        entity_id: offer.plan.id,
      },
      {
        action: 'item_created',
        entity_type: 'sellable_item',
        entity_id: offer.item.id,
      },
    ]);

    // The same rows come back through the creator reads, so the offer is
    // readable after the request that made it.
    const plans = await request('GET', `/v1/plans?project_id=${projectId}`);
    expect(plans.status).toBe(200);
    expect(plans.body).toEqual([
      expect.objectContaining({
        id: offer.plan.id,
        name: 'starter',
        version: 1,
        current: true,
        items: 1,
      }),
    ]);

    const items = await request('GET', `/v1/items?project_id=${projectId}`);
    expect(items.status).toBe(200);
    expect(items.body).toEqual([
      expect.objectContaining({
        id: offer.item.id,
        slug: 'item-one',
        plan_version_id: offer.plan.id,
        provider: 'stripe',
      }),
    ]);
  });

  it('leaves no plan behind when the item cannot be persisted', async () => {
    const first = await request('POST', '/v1/offers', startOffer());
    expect(first.status).toBe(201);

    const refused = await request(
      'POST',
      '/v1/offers',
      startOffer('item-one', 'growth'),
    );
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'conflict' });

    const plans = await pool.query<{ name: string }>(
      `SELECT name FROM plan_version
        WHERE creator_id = $1 AND project_id = $2 ORDER BY name`,
      [creatorId, projectId],
    );
    expect(plans.rows.map((row) => row.name)).toEqual(['starter']);

    const pointer = await pool.query(
      `SELECT 1 FROM plan_current
        WHERE creator_id = $1 AND project_id = $2 AND name = 'growth'`,
      [creatorId, projectId],
    );
    expect(pointer.rowCount).toBe(0);

    const items = await pool.query(
      `SELECT 1 FROM sellable_item
        WHERE creator_id = $1 AND project_id = $2`,
      [creatorId, projectId],
    );
    expect(items.rowCount).toBe(1);

    const listed = await request('GET', `/v1/plans?project_id=${projectId}`);
    expect(listed.status).toBe(200);
    expect(listed.body).toHaveLength(1);
  });
});
