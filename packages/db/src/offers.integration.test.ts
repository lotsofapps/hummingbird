import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAesGcmEncryption } from '@flea-market/application/commerce';
import type { OfferAudit } from '@flea-market/application/offers';
import { createOfferUseCases } from '@flea-market/application/offers';
import { PostgresCreatorKeyReader, hashCreatorKey } from './auth.js';
import { PostgresConnectionStore } from './connections.js';
import { PostgresOfferStore } from './offers.js';
import { applyMigrations } from './migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const store = new PostgresOfferStore(pool);
const keys = new PostgresCreatorKeyReader(pool);
let creatorId = '';
let creatorConnectionId = '';
let providerConnectionId = '';
const now = new Date('2026-02-01T00:00:00Z');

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

function plan() {
  return {
    priceMinor: 500,
    currency: 'USD',
    quota: 100,
    quotaUnit: 'credits',
    validitySeconds: 86_400,
    operations: { call: 3 },
  };
}

async function createPlan(name = 'starter') {
  return store.createPlan({
    creatorId,
    name,
    plan: plan(),
    now,
    audit: audit('plan_created', 'plan_version', name),
  });
}

function item(planVersionId: string, slug = 'item-one') {
  return {
    slug,
    plan_version_id: planVersionId,
    provider: 'stripe' as const,
    product_ref: 'product-1',
    endpoint_url: 'https://creator.example/api',
    creator_connection_id: creatorConnectionId,
    provider_connection_id: providerConnectionId,
    display_metadata: {
      name: 'Starter',
      description: 'A starter item',
      image_url: 'https://creator.example/image.png',
    },
  };
}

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
});

afterAll(async () => {
  await pool.end();
});

suite('Postgres offer store', () => {
  it('provisions a tenant, user mapping and key in one audited transaction', async () => {
    const provisioned = await store.provisionCreator({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      keyHash: hashCreatorKey('raw-key'),
      actorId: 'operator-1',
      now,
    });
    expect(provisioned.creatorId).not.toBe(creatorId);
    const user = await pool.query<{ issuer: string; subject: string }>(
      `SELECT pu.issuer, pu.subject FROM platform_user AS pu
       JOIN creator_user AS mapping ON mapping.user_id = pu.id
       WHERE mapping.creator_id = $1`,
      [provisioned.creatorId],
    );
    expect(user.rows[0]).toEqual({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
    });
    const provisioningAudit = await pool.query(
      `SELECT 1 FROM operator_provisioning_audit
       WHERE creator_id = $1 AND user_id = $2 AND actor_id = 'operator-1'`,
      [provisioned.creatorId, provisioned.userId],
    );
    expect(provisioningAudit.rowCount).toBe(1);
    expect(await keys.findActiveCreatorKey(hashCreatorKey('raw-key'))).toBe(
      provisioned.creatorId,
    );

    await expect(
      store.provisionCreator({
        issuer: 'https://issuer.example',
        subject: 'subject-1',
        keyHash: hashCreatorKey('another-key'),
        actorId: 'operator-1',
        now,
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('allows only one of two concurrent provisioning attempts', async () => {
    const attempt = (key: string) =>
      store.provisionCreator({
        issuer: 'https://issuer.example',
        subject: 'concurrent-subject',
        keyHash: hashCreatorKey(key),
        actorId: 'operator-1',
        now,
      });
    const results = await Promise.allSettled([
      attempt('concurrent-key-1'),
      attempt('concurrent-key-2'),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({ code: 'conflict' });
    const users = await pool.query(
      `SELECT 1 FROM platform_user
       WHERE issuer = 'https://issuer.example'
         AND subject = 'concurrent-subject'`,
    );
    expect(users.rowCount).toBe(1);
  });

  it('issues and revokes creator keys', async () => {
    const issued = await store.issueCreatorKey({
      creatorId,
      keyHash: hashCreatorKey('second-key'),
      now,
      audit: {
        ...audit('creator_key_issued', 'creator_key', creatorId),
        actorType: 'operator',
        actorId: 'operator-1',
      },
    });
    expect(await keys.findActiveCreatorKey(hashCreatorKey('second-key'))).toBe(
      creatorId,
    );
    await expect(
      store.issueCreatorKey({
        creatorId: '00000000-0000-0000-0000-000000000000',
        keyHash: hashCreatorKey('unknown-key'),
        now,
        audit: audit('creator_key_issued', 'creator_key', 'unknown'),
      }),
    ).rejects.toMatchObject({ code: 'not_found' });

    expect(
      await store.revokeCreatorKey({
        creatorId,
        keyId: issued.keyId,
        now,
        audit: {
          ...audit('creator_key_revoked', 'creator_key', issued.keyId),
          actorType: 'operator',
          actorId: 'operator-1',
        },
      }),
    ).toBe(true);
    expect(
      await keys.findActiveCreatorKey(hashCreatorKey('second-key')),
    ).toBeNull();
    expect(
      await store.revokeCreatorKey({
        creatorId,
        keyId: issued.keyId,
        now,
        audit: audit('creator_key_revoked', 'creator_key', issued.keyId),
      }),
    ).toBe(false);
  });

  it('creates an immutable plan and adds later versions', async () => {
    const first = await createPlan();
    expect(first).toMatchObject({
      name: 'starter',
      version: 1,
      priceMinor: 500,
      quota: 100,
      operations: { call: 3 },
    });
    await expect(createPlan()).rejects.toMatchObject({ code: 'conflict' });

    const second = await store.addPlanVersion({
      creatorId,
      name: 'starter',
      plan: { ...plan(), priceMinor: 900 },
      now,
      audit: audit('plan_version_created', 'plan_version', 'starter'),
    });
    expect(second.version).toBe(2);
    expect(second.priceMinor).toBe(900);
    expect(await store.listPlans(creatorId)).toHaveLength(2);
    await expect(
      store.addPlanVersion({
        creatorId,
        name: 'missing',
        plan: plan(),
        now,
        audit: audit('plan_version_created', 'plan_version', 'missing'),
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('creates, updates, publishes and lists tenant-scoped items', async () => {
    const planVersion = await createPlan();
    const created = await store.createItem({
      creatorId,
      item: item(planVersion.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });
    expect(created.publishedAt).toBeNull();

    await expect(
      store.createItem({
        creatorId,
        item: item(planVersion.id),
        now,
        audit: audit('item_created', 'sellable_item', 'item-one'),
      }),
    ).rejects.toMatchObject({ code: 'conflict' });

    const updated = await store.updateItem({
      creatorId,
      itemId: created.id,
      changes: { product_ref: 'product-2' },
      now,
      audit: audit('item_updated', 'sellable_item', created.id),
    });
    expect(updated.productRef).toBe('product-2');

    const published = await store.publishItem({
      creatorId,
      itemId: created.id,
      displayMetadata: {
        name: 'Fetched',
        description: 'Fetched description',
        image_url: 'https://creator.example/fetched.png',
      },
      now,
      audit: audit('item_published', 'sellable_item', created.id),
    });
    expect(published.publishedAt).toEqual(now);
    expect(published.displayMetadata.name).toBe('Fetched');

    expect(await store.listItems(creatorId)).toHaveLength(1);
    expect(
      await store.findItem('00000000-0000-0000-0000-000000000000', created.id),
    ).toBeNull();
    await expect(
      store.updateItem({
        creatorId,
        itemId: '00000000-0000-0000-0000-000000000000',
        changes: { product_ref: 'product-3' },
        now,
        audit: audit('item_updated', 'sellable_item', 'missing'),
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('requires the item endpoint to match its creator connection', async () => {
    const planVersion = await createPlan();
    await expect(
      store.createItem({
        creatorId,
        item: {
          ...item(planVersion.id),
          endpoint_url: 'https://other.example/api',
        },
        now,
        audit: audit('item_created', 'sellable_item', 'item-one'),
      }),
    ).rejects.toMatchObject({ code: 'invalid_request' });
    const created = await store.createItem({
      creatorId,
      item: item(planVersion.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });
    await expect(
      store.updateItem({
        creatorId,
        itemId: created.id,
        changes: { endpoint_url: 'https://other.example/api' },
        now,
        audit: audit('item_updated', 'sellable_item', created.id),
      }),
    ).rejects.toMatchObject({ code: 'invalid_request' });
    const unchanged = await store.updateItem({
      creatorId,
      itemId: created.id,
      changes: { endpoint_url: 'https://creator.example/api' },
      now,
      audit: audit('item_updated', 'sellable_item', created.id),
    });
    expect(unchanged.endpointUrl).toBe('https://creator.example/api');
  });

  it('freezes the provider after the first order', async () => {
    const planVersion = await createPlan();
    const created = await store.createItem({
      creatorId,
      item: item(planVersion.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });
    await pool.query(
      `INSERT INTO commerce_order
        (creator_id, sellable_item_id, plan_version_id, snapshot,
         payment_status, fulfillment_status)
       VALUES ($1, $2, $3, '{}', 'pending', 'awaiting_reservation')`,
      [creatorId, created.id, planVersion.id],
    );
    await expect(
      store.updateItem({
        creatorId,
        itemId: created.id,
        changes: { provider: 'paddle' },
        now,
        audit: audit('item_updated', 'sellable_item', created.id),
      }),
    ).rejects.toMatchObject({ code: 'conflict' });

    const renamed = await store.updateItem({
      creatorId,
      itemId: created.id,
      changes: { product_ref: 'product-2' },
      now,
      audit: audit('item_updated', 'sellable_item', created.id),
    });
    expect(renamed.productRef).toBe('product-2');
  });

  it('rejects a plan version owned by another creator', async () => {
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const foreignPlan = await store.createPlan({
      creatorId: other.rows[0]!.id,
      name: 'foreign',
      plan: plan(),
      now,
      audit: audit('plan_created', 'plan_version', 'foreign'),
    });
    await expect(
      store.createItem({
        creatorId,
        item: item(foreignPlan.id),
        now,
        audit: audit('item_created', 'sellable_item', 'item-one'),
      }),
    ).rejects.toMatchObject({ code: 'invalid_request' });
  });

  it('records the previous values of exactly the columns an item update changed', async () => {
    const first = await createPlan();
    const second = await store.addPlanVersion({
      creatorId,
      name: 'starter',
      plan: { ...plan(), priceMinor: 900, quota: 250 },
      now,
      audit: audit('plan_version_created', 'plan_version', 'starter'),
    });
    const created = await store.createItem({
      creatorId,
      item: item(first.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });

    const changes = {
      plan_version_id: second.id,
      product_ref: 'product-2',
      provider: 'stripe' as const,
    };
    await store.updateItem({
      creatorId,
      itemId: created.id,
      changes,
      now,
      audit: {
        ...audit('item_updated', 'sellable_item', created.id),
        after: changes,
      },
    });

    const rows = await pool.query<{
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
    }>(
      `SELECT before_state, after_state FROM audit_log
       WHERE creator_id = $1 AND action = 'item_updated' ORDER BY id`,
      [creatorId],
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]!.before_state).toEqual({
      plan_version_id: first.id,
      product_ref: 'product-1',
    });
    expect(rows.rows[0]!.after_state).toEqual({
      plan_version_id: second.id,
      product_ref: 'product-2',
      provider: 'stripe',
    });
  });

  it('repoints an item to another version of its plan and refuses a version outside it', async () => {
    const first = await createPlan();
    const second = await store.addPlanVersion({
      creatorId,
      name: 'starter',
      plan: { ...plan(), priceMinor: 900, quota: 250 },
      now,
      audit: audit('plan_version_created', 'plan_version', 'starter'),
    });
    const otherPlan = await createPlan('other');
    const created = await store.createItem({
      creatorId,
      item: item(first.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });

    const repointed = await store.updateItem({
      creatorId,
      itemId: created.id,
      changes: { plan_version_id: second.id },
      now,
      audit: audit('item_updated', 'sellable_item', created.id),
    });
    expect(repointed.planVersionId).toBe(second.id);

    const audits = await pool.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM audit_log
       WHERE creator_id = $1 AND action = 'item_updated'`,
      [creatorId],
    );
    expect(audits.rows[0]!.count).toBe('1');

    await expect(
      store.updateItem({
        creatorId,
        itemId: created.id,
        changes: { plan_version_id: otherPlan.id },
        now,
        audit: audit('item_updated', 'sellable_item', created.id),
      }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: "plan version is not the item's plan",
    });

    const otherCreator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const foreignPlan = await store.createPlan({
      creatorId: otherCreator.rows[0]!.id,
      name: 'foreign',
      plan: plan(),
      now,
      audit: audit('plan_created', 'plan_version', 'foreign'),
    });
    await expect(
      store.updateItem({
        creatorId,
        itemId: created.id,
        changes: { plan_version_id: foreignPlan.id },
        now,
        audit: audit('item_updated', 'sellable_item', created.id),
      }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: "plan version is not the creator's",
    });
  });

  it('appends audit rows for plan, item and key writes', async () => {
    const planVersion = await createPlan();
    const created = await store.createItem({
      creatorId,
      item: item(planVersion.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });
    await store.publishItem({
      creatorId,
      itemId: created.id,
      displayMetadata: item(planVersion.id).display_metadata,
      now,
      audit: audit('item_published', 'sellable_item', created.id),
    });
    const rows = await pool.query<{ entity_type: string; action: string }>(
      `SELECT entity_type, action FROM audit_log
       WHERE creator_id = $1 ORDER BY id`,
      [creatorId],
    );
    expect(rows.rows).toEqual([
      { entity_type: 'plan_version', action: 'plan_created' },
      { entity_type: 'sellable_item', action: 'item_created' },
      { entity_type: 'sellable_item', action: 'item_published' },
    ]);
  });
});

suite('db offers integration', () => {
  function offersUseCases() {
    return createOfferUseCases({
      store,
      creator: {
        reserve: async () => ({ status: 'unavailable' }),
        confirm: async () => 'unknown',
        fetchMetadata: async () => ({
          product_ref: 'product-1',
          name: 'Starter',
          description: 'A starter item',
          image_url: 'https://creator.example/image.png',
        }),
        probeEndpoint: async () => {},
      },
      hashKey: (raw: string) => `hashed:${raw}`,
      now: () => now,
    });
  }

  const planBody = {
    price_minor: 500,
    currency: 'USD',
    quota: 100,
    quota_unit: 'credits',
    validity_seconds: 86_400,
    operations: { call: 3 },
  };

  it('makes a new plan version current and supersedes exactly one', async () => {
    const useCases = offersUseCases();
    const first = await useCases.createPlan(creatorId, {
      name: 'starter',
      ...planBody,
    });
    const second = await useCases.addPlanVersion(creatorId, 'starter', {
      price_minor: 900,
      currency: 'USD',
      quota: 250,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
    });

    const versions = await store.listPlans(creatorId);
    expect(
      versions.map(({ version, current }) => ({ version, current })),
    ).toEqual([
      { version: 2, current: true },
      { version: 1, current: false },
    ]);
    expect(versions.filter((version) => version.current)).toHaveLength(1);

    // Every version keeps the numbers it was created with.
    const original = versions.find((version) => version.version === 1)!;
    expect(original.priceMinor).toBe(500);
    expect(original.quota).toBe(100);

    const pointer = await pool.query<{ plan_version_id: string }>(
      `SELECT plan_version_id FROM plan_current
       WHERE creator_id = $1 AND name = 'starter'`,
      [creatorId],
    );
    expect(pointer.rows).toEqual([{ plan_version_id: second.id }]);

    const audits = await pool.query<{
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
    }>(
      `SELECT before_state, after_state FROM audit_log
       WHERE creator_id = $1 AND action = 'plan_version_created'`,
      [creatorId],
    );
    expect(audits.rows).toHaveLength(1);
    expect(audits.rows[0]!.before_state).toEqual({
      version: 1,
      plan_version_id: first.id,
    });
    expect(audits.rows[0]!.after_state).toMatchObject({
      name: 'starter',
      version: 2,
      superseded_version: 1,
      superseded_plan_version_id: first.id,
    });
  });

  it('rolls a plan back to an older version without editing versions or items', async () => {
    const useCases = offersUseCases();
    await useCases.createPlan(creatorId, {
      name: 'starter',
      ...planBody,
    });
    const second = await useCases.addPlanVersion(creatorId, 'starter', {
      price_minor: 900,
      currency: 'USD',
      quota: 250,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
    });
    const created = await store.createItem({
      creatorId,
      item: item(second.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });
    const versionsBefore = await pool.query(
      `SELECT * FROM plan_version WHERE creator_id = $1 ORDER BY version`,
      [creatorId],
    );

    const rolled = await useCases.rollbackPlan(creatorId, 'starter', 1);
    expect(rolled).toMatchObject({ version: 1, current: true, items: 0 });

    const pointer = await pool.query<{ plan_version_id: string }>(
      `SELECT plan_version_id FROM plan_current
       WHERE creator_id = $1 AND name = 'starter'`,
      [creatorId],
    );
    expect(pointer.rows[0]!.plan_version_id).toBe(rolled.id);

    const versionsAfter = await pool.query(
      `SELECT * FROM plan_version WHERE creator_id = $1 ORDER BY version`,
      [creatorId],
    );
    expect(versionsAfter.rows).toEqual(versionsBefore.rows);

    const heldItem = await store.findItem(creatorId, created.id);
    expect(heldItem?.planVersionId).toBe(second.id);

    const audits = await pool.query<{
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
    }>(
      `SELECT before_state, after_state FROM audit_log
       WHERE creator_id = $1 AND action = 'plan_rolled_back'`,
      [creatorId],
    );
    expect(audits.rows).toHaveLength(1);
    expect(audits.rows[0]!.before_state).toEqual({
      version: 2,
      plan_version_id: second.id,
    });
    expect(audits.rows[0]!.after_state).toMatchObject({
      name: 'starter',
      version: 1,
      replaced_version: 2,
      replaced_plan_version_id: second.id,
    });
  });

  it("refuses a rollback to the current, an unknown or another creator's version", async () => {
    const useCases = offersUseCases();
    const first = await useCases.createPlan(creatorId, {
      name: 'starter',
      ...planBody,
    });
    const second = await useCases.addPlanVersion(creatorId, 'starter', {
      price_minor: 900,
      currency: 'USD',
      quota: 250,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
    });

    await expect(
      useCases.rollbackPlan(creatorId, 'starter', second.version),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'version is already current',
    });
    await expect(
      useCases.rollbackPlan(creatorId, 'starter', 99),
    ).rejects.toMatchObject({
      code: 'not_found',
      message: 'plan version not found',
    });

    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    await store.createPlan({
      creatorId: other.rows[0]!.id,
      name: 'starter',
      plan: plan(),
      now,
      audit: audit('plan_created', 'plan_version', 'starter'),
    });
    const foreignVersion = await store.addPlanVersion({
      creatorId: other.rows[0]!.id,
      name: 'starter',
      plan: { ...plan(), priceMinor: 1500 },
      now,
      audit: audit('plan_version_created', 'plan_version', 'starter'),
    });
    await store.addPlanVersion({
      creatorId: other.rows[0]!.id,
      name: 'starter',
      plan: { ...plan(), priceMinor: 2000 },
      now,
      audit: audit('plan_version_created', 'plan_version', 'starter'),
    });
    expect(foreignVersion.version).toBe(2);
    await expect(
      useCases.rollbackPlan(creatorId, 'starter', 3),
    ).rejects.toMatchObject({
      code: 'not_found',
      message: 'plan version not found',
    });

    const pointer = await pool.query<{ plan_version_id: string }>(
      `SELECT plan_version_id FROM plan_current
       WHERE creator_id = $1 AND name = 'starter'`,
      [creatorId],
    );
    expect(pointer.rows[0]!.plan_version_id).toBe(second.id);
    expect(pointer.rows[0]!.plan_version_id).not.toBe(first.id);
    const audits = await pool.query(
      `SELECT 1 FROM audit_log
       WHERE creator_id = $1 AND action = 'plan_rolled_back'`,
      [creatorId],
    );
    expect(audits.rowCount).toBe(0);
  });
});
