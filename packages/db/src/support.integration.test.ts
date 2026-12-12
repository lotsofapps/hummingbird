import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAesGcmEncryption } from '@hummingbird/application/commerce';
import { PostgresCommerceStore } from './commerce.js';
import { PostgresConnectionStore } from './connections.js';
import { applyMigrations } from './migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const connections = new PostgresConnectionStore(
  pool,
  createAesGcmEncryption('55'.repeat(32)),
);
const store = new PostgresCommerceStore(pool);
let creatorId = '';
let projectId = '';
let sellableItemId = '';
let planVersionId = '';

type OrderOptions = {
  paid?: boolean;
  claim?: 'unredeemed' | 'redeemed' | 'missing';
};

async function createOrder({
  paid = true,
  claim = 'unredeemed',
}: OrderOptions = {}): Promise<string> {
  const order = await pool.query<{ id: string }>(
    `INSERT INTO commerce_order
       (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
        payment_status, fulfillment_status)
     VALUES ($1, $2, $3, $4, '{}', $5, 'fulfilled')
     RETURNING id`,
    [
      creatorId,
      projectId,
      sellableItemId,
      planVersionId,
      paid ? 'paid' : 'pending',
    ],
  );
  const orderId = order.rows[0]!.id;
  const orderHash = createHash('sha256').update(orderId).digest('hex');
  if (claim !== 'missing') {
    const created = await pool.query<{ id: string }>(
      `INSERT INTO claim_code
         (creator_id, order_id, code_hash, code_ciphertext, created_at,
          redeemed_at)
       VALUES ($1, $2, $3, 'ciphertext', now(), $4)
       RETURNING id`,
      [creatorId, orderId, orderHash, claim === 'redeemed' ? new Date() : null],
    );
    await pool.query('UPDATE commerce_order SET claim_id = $2 WHERE id = $1', [
      orderId,
      created.rows[0]!.id,
    ]);
  }
  await pool.query(
    `INSERT INTO purchase_handle
       (creator_id, order_id, handle_hash, key_version, nonce_ciphertext,
        expires_at)
     VALUES ($1, $2, $3, 'v1', 'original-nonce', now() + interval '30 days')`,
    [creatorId, orderId, orderHash],
  );
  return orderId;
}

const handleInput = (orderId: string) => ({
  orderId,
  actorId: 'support-1',
  reason: 'buyer lost the purchase link',
  handleHash: 'b'.repeat(64),
  nonceCiphertext: 'replacement-nonce',
  keyVersion: 'v2',
  expiresAt: new Date('2027-01-01T00:00:00Z'),
  now: new Date('2026-11-04T12:00:00Z'),
});

suite('support handle recovery', () => {
  beforeAll(async () => {
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE creator CASCADE');
    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    creatorId = creator.rows[0]!.id;
    const project = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name) VALUES ($1, 'Default')
       RETURNING id`,
      [creatorId],
    );
    projectId = project.rows[0]!.id;
    const creatorConnectionId = await connections.provisionCreator({
      creatorId,
      projectId,
      endpointUrl: 'https://creator.example/api',
      bearerToken: 'creator-secret-fixture',
      actorId: 'operator-test',
    });
    const providerConnectionId = await connections.attachOwnedConnection({
      creatorId,
      provider: 'paddle',
      providerAccountId: 'seller-1',
      checkoutUrl: 'https://creator.example/checkout',
      actorId: creatorId,
    });
    const plan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
         (creator_id, project_id, version, name, price_minor, currency, quota,
          quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400, '{}')
       RETURNING id`,
      [creatorId, projectId],
    );
    planVersionId = plan.rows[0]!.id;
    const item = await pool.query<{ id: string }>(
      `INSERT INTO sellable_item
         (creator_id, project_id, slug, plan_version_id, provider, product_ref,
          endpoint_url, creator_connection_id, provider_connection_id,
          display_metadata)
       VALUES ($1, $2, 'item', $3, 'paddle', 'product-1',
         'https://creator.example/api', $4, $5, '{"name":"Item"}')
       RETURNING id`,
      [
        creatorId,
        projectId,
        planVersionId,
        creatorConnectionId,
        providerConnectionId,
      ],
    );
    sellableItemId = item.rows[0]!.id;
  });

  afterAll(async () => {
    await pool.end();
  });

  it('replaces the handle and audits the operator', async () => {
    const orderId = await createOrder();
    await expect(store.issueSupportHandle(handleInput(orderId))).resolves.toBe(
      'ok',
    );

    const handle = await pool.query<{
      handle_hash: string;
      key_version: string;
      nonce_ciphertext: string;
      expires_at: Date;
    }>(
      `SELECT handle_hash, key_version, nonce_ciphertext, expires_at
       FROM purchase_handle WHERE order_id = $1`,
      [orderId],
    );
    expect(handle.rows[0]).toEqual({
      handle_hash: 'b'.repeat(64),
      key_version: 'v2',
      nonce_ciphertext: 'replacement-nonce',
      expires_at: new Date('2027-01-01T00:00:00Z'),
    });

    const audit = await pool.query<{
      actor_type: string;
      actor_id: string;
      entity_type: string;
      entity_id: string;
      action: string;
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
      occurred_at: Date;
    }>(
      `SELECT actor_type, actor_id, entity_type, entity_id, action,
              before_state, after_state, occurred_at
       FROM audit_log
       WHERE entity_id = $1 AND action = 'purchase_handle_reissued'`,
      [orderId],
    );
    expect(audit.rows).toEqual([
      {
        actor_type: 'operator',
        actor_id: 'support-1',
        entity_type: 'order',
        entity_id: orderId,
        action: 'purchase_handle_reissued',
        before_state: {
          keyVersion: 'v1',
          expiresAt: expect.any(String),
        },
        after_state: {
          keyVersion: 'v2',
          expiresAt: '2027-01-01T00:00:00.000Z',
          reason: 'buyer lost the purchase link',
        },
        occurred_at: new Date('2026-11-04T12:00:00Z'),
      },
    ]);
  });

  it('writes one audit row when the same handle is issued twice', async () => {
    const orderId = await createOrder();
    await expect(store.issueSupportHandle(handleInput(orderId))).resolves.toBe(
      'ok',
    );
    await expect(store.issueSupportHandle(handleInput(orderId))).resolves.toBe(
      'ok',
    );

    const audit = await pool.query<{ rows: number }>(
      `SELECT count(*)::int AS rows FROM audit_log
       WHERE entity_id = $1 AND action = 'purchase_handle_reissued'`,
      [orderId],
    );
    expect(audit.rows[0]?.rows).toBe(1);
  });

  it('refuses an unknown order', async () => {
    await expect(
      store.issueSupportHandle(
        handleInput('00000000-0000-4000-8000-000000000000'),
      ),
    ).resolves.toBe('not_found');
  });

  it('refuses an order whose payment is not confirmed', async () => {
    const orderId = await createOrder({ paid: false });
    await expect(store.issueSupportHandle(handleInput(orderId))).resolves.toBe(
      'payment_not_confirmed',
    );
  });

  it('refuses a redeemed claim and an order without a claim', async () => {
    const redeemed = await createOrder({ claim: 'redeemed' });
    await expect(store.issueSupportHandle(handleInput(redeemed))).resolves.toBe(
      'claim_not_redeemable',
    );

    const missing = await createOrder({ claim: 'missing' });
    await expect(store.issueSupportHandle(handleInput(missing))).resolves.toBe(
      'claim_not_redeemable',
    );
  });
});
