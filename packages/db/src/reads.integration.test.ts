import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAesGcmEncryption } from '@flea-market/application/commerce';
import { PostgresConnectionStore } from './connections.js';
import { PostgresCreatorReadStore } from './reads.js';
import { applyMigrations } from './migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const store = new PostgresCreatorReadStore(pool);
let creatorId = '';
let planVersionId = '';
let itemId = '';
let orderId = '';
let entitlementId = '';
let creatorConnectionId = '';
let providerConnectionId = '';

function snapshot(slug: string) {
  return {
    sellableItemId: itemId,
    creatorId,
    slug,
    productRef: 'product-1',
    planVersionId,
    provider: 'stripe',
    creatorConnectionId: 'creator-connection-1',
    providerConnectionId: 'provider-connection-1',
    endpointUrl: 'https://creator.example/api',
    priceMinor: 500,
    currency: 'USD',
    quota: 100,
    quotaUnit: 'credits',
    validitySeconds: 86_400,
    metadata: {
      name: 'Starter',
      description: 'A starter item',
      image_url: 'https://creator.example/image.png',
    },
  };
}

suite('Postgres creator read store', () => {
  beforeAll(async () => {
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE creator CASCADE');
    await pool.query('DELETE FROM platform_user');
    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    creatorId = creator.rows[0]!.id;
    const connections = new PostgresConnectionStore(
      pool,
      createAesGcmEncryption('11'.repeat(32)),
    );
    creatorConnectionId = await connections.provisionCreator({
      creatorId,
      endpointUrl: 'https://creator.example/api',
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
    const plan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
        (creator_id, version, name, price_minor, currency, quota,
         quota_unit, validity_seconds, operation_costs)
       VALUES ($1, 1, 'starter', 500, 'USD', 100, 'credits', 86400, '{"call":3}')
       RETURNING id`,
      [creatorId],
    );
    planVersionId = plan.rows[0]!.id;
    const item = await pool.query<{ id: string }>(
      `INSERT INTO sellable_item
        (creator_id, slug, plan_version_id, provider, product_ref, endpoint_url,
         creator_connection_id, provider_connection_id, display_metadata, published_at)
       VALUES ($1, 'item-one', $2, 'stripe', 'product-1', 'https://creator.example/api',
         $3, $4, '{"name":"Starter"}', now()) RETURNING id`,
      [creatorId, planVersionId, creatorConnectionId, providerConnectionId],
    );
    itemId = item.rows[0]!.id;
    const order = await pool.query<{ id: string }>(
      `INSERT INTO commerce_order
        (creator_id, sellable_item_id, plan_version_id, snapshot,
         payment_status, fulfillment_status, created_at)
       VALUES ($1, $2, $3, $4::jsonb, 'paid', 'fulfilled',
         '2026-03-01T00:00:00Z') RETURNING id`,
      [creatorId, itemId, planVersionId, JSON.stringify(snapshot('item-one'))],
    );
    orderId = order.rows[0]!.id;
    const entitlement = await pool.query<{ id: string }>(
      `INSERT INTO entitlement
        (creator_id, quota, expires_at, order_id, plan_version_id, created_at)
       VALUES ($1, 100, '2026-04-01T00:00:00Z', $2, $3, '2026-03-01T00:00:00Z')
       RETURNING id`,
      [creatorId, orderId, planVersionId],
    );
    entitlementId = entitlement.rows[0]!.id;
  });

  afterAll(async () => {
    await pool.end();
  });

  it('lists orders newest first with the stored snapshot', async () => {
    const [order] = await store.listOrders(creatorId, 50);
    expect(order).toEqual({
      id: orderId,
      sellableItemId: itemId,
      slug: 'item-one',
      planVersionId,
      provider: 'stripe',
      paymentStatus: 'paid',
      fulfillmentStatus: 'fulfilled',
      priceMinor: 500,
      currency: 'USD',
      quota: 100,
      quotaUnit: 'credits',
      validitySeconds: 86_400,
      productRef: 'product-1',
      displayMetadata: {
        name: 'Starter',
        description: 'A starter item',
        image_url: 'https://creator.example/image.png',
      },
      createdAt: new Date('2026-03-01T00:00:00Z'),
    });

    await pool.query(
      `INSERT INTO commerce_order
        (creator_id, sellable_item_id, plan_version_id, snapshot,
         payment_status, fulfillment_status, created_at)
       VALUES ($1, $2, $3, $4::jsonb, 'pending', 'awaiting_reservation',
         '2026-03-02T00:00:00Z')`,
      [creatorId, itemId, planVersionId, JSON.stringify(snapshot('item-one'))],
    );
    const newest = await store.listOrders(creatorId, 1);
    expect(newest).toHaveLength(1);
    expect(newest[0]!.paymentStatus).toBe('pending');
    expect(newest[0]!.createdAt).toEqual(new Date('2026-03-02T00:00:00Z'));
  });

  it('finds one order only inside the tenant', async () => {
    const found = await store.findOrder(creatorId, orderId);
    expect(found?.id).toBe(orderId);
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    expect(await store.findOrder(other.rows[0]!.id, orderId)).toBeNull();
    expect(
      await store.findOrder(creatorId, '00000000-0000-0000-0000-000000000000'),
    ).toBeNull();
  });

  it('lists entitlements scoped to the creator', async () => {
    const entitlements = await store.listEntitlements(creatorId, 50);
    expect(entitlements).toEqual([
      {
        id: entitlementId,
        orderId,
        planVersionId,
        quota: 100,
        expiresAt: new Date('2026-04-01T00:00:00Z'),
        revokedAt: null,
        createdAt: new Date('2026-03-01T00:00:00Z'),
      },
    ]);
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    expect(await store.listEntitlements(other.rows[0]!.id, 50)).toEqual([]);
  });

  it('lists tenant connections without stored credentials', async () => {
    const connections = await store.listConnections(creatorId);
    expect(connections.creatorConnections).toEqual([
      {
        id: creatorConnectionId,
        endpointUrl: 'https://creator.example/api',
        createdAt: expect.any(Date),
      },
    ]);
    expect(connections.providerConnections).toEqual([
      {
        id: providerConnectionId,
        provider: 'stripe',
        providerAccountId: 'acct_test',
        createdAt: expect.any(Date),
      },
    ]);
    expect(JSON.stringify(connections)).not.toContain('sk_test_fixture');
    expect(JSON.stringify(connections)).not.toContain('whsec_fixture');
    expect(JSON.stringify(connections)).not.toContain('creator-secret-fixture');

    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    await pool.query(
      `INSERT INTO creator_connection
        (creator_id, endpoint_url, bearer_token_ciphertext)
       VALUES ($1, 'https://other.example/api', 'other-ciphertext')`,
      [other.rows[0]!.id],
    );
    const otherConnections = await store.listConnections(other.rows[0]!.id);
    expect(otherConnections.creatorConnections).toHaveLength(1);
    expect(otherConnections.creatorConnections[0]!.endpointUrl).toBe(
      'https://other.example/api',
    );
    expect(otherConnections.providerConnections).toEqual([]);
    expect(
      (await store.listConnections(creatorId)).creatorConnections,
    ).toHaveLength(1);
  });

  it('lists audit history newest appended first, scoped to the tenant', async () => {
    const insertAudit = (ownerId: string, action: string, occurredAt: string) =>
      pool.query(
        `INSERT INTO audit_log
          (creator_id, actor_type, actor_id, entity_type, entity_id, action,
           before_state, after_state, payload_hash, idempotency_key_hash, occurred_at)
         VALUES ($1, 'creator_service', 'creator-1', 'plan_version', 'plan-1',
           $2, '{}'::jsonb, '{"name":"starter"}'::jsonb, $3, $4, $5)`,
        [ownerId, action, 'a'.repeat(64), 'b'.repeat(64), occurredAt],
      );
    await insertAudit(creatorId, 'plan_created', '2026-03-01T00:00:00Z');
    await insertAudit(
      creatorId,
      'plan_version_created',
      '2026-03-02T00:00:00Z',
    );
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    await insertAudit(
      other.rows[0]!.id,
      'other_action',
      '2026-03-03T00:00:00Z',
    );

    const latest = await store.listAudit(creatorId, 1);
    expect(latest).toHaveLength(1);
    expect(latest[0]).toMatchObject({
      actorType: 'creator_service',
      actorId: 'creator-1',
      entityType: 'plan_version',
      entityId: 'plan-1',
      action: 'plan_version_created',
      before: {},
      after: { name: 'starter' },
      occurredAt: new Date('2026-03-02T00:00:00Z'),
    });
    expect(latest[0]!.id).toMatch(/^\d+$/);

    expect(await store.listAudit(creatorId, 50)).toHaveLength(2);
    expect(await store.listAudit(other.rows[0]!.id, 50)).toHaveLength(1);
  });

  it('resolves a creator from an issuer and subject', async () => {
    const user = await pool.query<{ id: string }>(
      `INSERT INTO platform_user (issuer, subject, created_at)
       VALUES ('https://issuer.example', 'subject-1', $1) RETURNING id`,
      [new Date('2026-03-01T00:00:00Z')],
    );
    await pool.query(
      `INSERT INTO creator_user (creator_id, user_id, created_at)
       VALUES ($1, $2, $3)`,
      [creatorId, user.rows[0]!.id, new Date('2026-03-01T00:00:00Z')],
    );
    expect(
      await store.findCreatorForSubject('https://issuer.example', 'subject-1'),
    ).toBe(creatorId);
    expect(
      await store.findCreatorForSubject('https://other.example', 'subject-1'),
    ).toBeNull();
    expect(
      await store.findCreatorForSubject('https://issuer.example', 'missing'),
    ).toBeNull();
  });
});
