import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAesGcmEncryption } from '@hummingbird/application/commerce';
import { PostgresConnectionStore } from './connections.js';
import { readOperationalCounts } from './metrics.js';
import { applyMigrations } from './migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const store = new PostgresConnectionStore(
  pool,
  createAesGcmEncryption('44'.repeat(32)),
);
let creatorId = '';
let projectId = '';
let sellableItemId = '';
let planVersionId = '';

async function insertOrder(
  paymentStatus: 'paid' | 'pending',
  fulfillmentStatus: 'pending_confirmation' | 'resolution_required',
): Promise<string> {
  const order = await pool.query<{ id: string }>(
    `INSERT INTO commerce_order
       (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
        payment_status, fulfillment_status)
     VALUES ($1, $2, $3, $4, '{}', $5, $6)
     RETURNING id`,
    [
      creatorId,
      projectId,
      sellableItemId,
      planVersionId,
      paymentStatus,
      fulfillmentStatus,
    ],
  );
  return order.rows[0]!.id;
}

async function insertClaim(
  orderId: string,
  redeemed: boolean,
  codeHash: string,
): Promise<void> {
  await pool.query(
    `INSERT INTO claim_code
       (creator_id, order_id, code_hash, code_ciphertext, created_at, redeemed_at)
     VALUES ($1, $2, $3, 'ciphertext', now(), $4)`,
    [creatorId, orderId, codeHash, redeemed ? new Date() : null],
  );
}

suite('operational counts', () => {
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
    const creatorConnectionId = await store.provisionCreator({
      creatorId,
      projectId,
      endpointUrl: 'https://creator.example/api',
      bearerToken: 'creator-secret-fixture',
      actorId: 'operator-test',
    });
    const providerConnectionId = await store.attachOwnedConnection({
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

  it('counts claims and orders that need attention', async () => {
    const pending = await insertOrder('paid', 'pending_confirmation');
    const resolution = await insertOrder('paid', 'resolution_required');
    await insertClaim(pending, false, 'a'.repeat(64));
    await insertClaim(resolution, true, 'b'.repeat(64));

    expect(await readOperationalCounts(pool)).toEqual({
      claimsIssued: 2,
      claimsRedeemed: 1,
      ordersPendingConfirmation: 1,
      ordersResolutionRequired: 1,
    });
  });

  it('returns zero counts for an empty platform', async () => {
    expect(await readOperationalCounts(pool)).toEqual({
      claimsIssued: 0,
      claimsRedeemed: 0,
      ordersPendingConfirmation: 0,
      ordersResolutionRequired: 0,
    });
  });
});
