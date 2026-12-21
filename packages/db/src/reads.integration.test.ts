import { Pool } from 'pg';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAesGcmEncryption } from '@hummingbird/application/commerce';
import { PostgresConnectionStore } from './connections.js';
import { PostgresCreatorSettingsStore } from './notifications.js';
import { PostgresCreatorReadStore } from './reads.js';
import { applyMigrations } from './migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const store = new PostgresCreatorReadStore(pool);
let creatorId = '';
let projectId = '';
let planVersionId = '';
let itemId = '';
let orderId = '';
let entitlementId = '';
let creatorConnectionId = '';

function snapshot(slug: string) {
  return {
    sellableItemId: itemId,
    creatorId,
    projectId,
    slug,
    productRef: 'product-1',
    planVersionId,
    creatorConnectionId: 'creator-connection-1',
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

suite('Postgres reads integration', () => {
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
    const project = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name, status)
       VALUES ($1, 'Default', 'live')
       RETURNING id`,
      [creatorId],
    );
    projectId = project.rows[0]!.id;
    const connections = new PostgresConnectionStore(
      pool,
      createAesGcmEncryption('11'.repeat(32)),
    );
    creatorConnectionId = await connections.provisionCreator({
      creatorId,
      projectId,
      endpointUrl: 'https://creator.example/api',
      bearerToken: 'creator-secret-fixture',
      actorId: 'operator-test',
    });
    const plan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
        (creator_id, project_id, version, name, price_minor, currency, quota,
         quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400,
         '{"call":3}')
       RETURNING id`,
      [creatorId, projectId],
    );
    planVersionId = plan.rows[0]!.id;
    const item = await pool.query<{ id: string }>(
      `INSERT INTO sellable_item
        (creator_id, project_id, slug, plan_version_id, provider, product_ref,
         endpoint_url, creator_connection_id, display_metadata, published_at)
       VALUES ($1, $2, 'item-one', $3, 'stripe', 'product-1',
         'https://creator.example/api', $4, '{"name":"Starter"}', now())
       RETURNING id`,
      [creatorId, projectId, planVersionId, creatorConnectionId],
    );
    itemId = item.rows[0]!.id;
    const order = await pool.query<{ id: string }>(
      `INSERT INTO commerce_order
        (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
         payment_status, fulfillment_status, paid_amount_minor, paid_currency,
         created_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, 'paid', 'fulfilled', 500, 'USD',
         '2026-03-01T00:00:00Z') RETURNING id`,
      [
        creatorId,
        projectId,
        itemId,
        planVersionId,
        JSON.stringify(snapshot('item-one')),
      ],
    );
    orderId = order.rows[0]!.id;
    const entitlement = await pool.query<{ id: string }>(
      `INSERT INTO entitlement
        (creator_id, project_id, quota, expires_at, order_id, plan_version_id,
         created_at)
       VALUES ($1, $2, 100, '2026-04-01T00:00:00Z', $3, $4,
         '2026-03-01T00:00:00Z')
       RETURNING id`,
      [creatorId, projectId, orderId, planVersionId],
    );
    entitlementId = entitlement.rows[0]!.id;
  });

  afterAll(async () => {
    await pool.end();
  });

  it('lists orders newest first with the stored snapshot', async () => {
    const [order] = await store.listOrders(creatorId, projectId, 50);
    expect(order).toEqual({
      id: orderId,
      projectId,
      sellableItemId: itemId,
      slug: 'item-one',
      planVersionId,
      paymentStatus: 'paid',
      fulfillmentStatus: 'fulfilled',
      priceMinor: 500,
      currency: 'USD',
      paidAmountMinor: 500,
      paidCurrency: 'USD',
      quota: 100,
      quotaUnit: 'credits',
      validitySeconds: 86_400,
      productRef: 'product-1',
      displayMetadata: {
        name: 'Starter',
        description: 'A starter item',
        image_url: 'https://creator.example/image.png',
      },
      source: 'platform_checkout',
      mode: 'live',
      paymentCode: null,
      channel: null,
      ticketState: null,
      createdAt: new Date('2026-03-01T00:00:00Z'),
    });

    await pool.query(
      `INSERT INTO commerce_order
        (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
         payment_status, fulfillment_status, created_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, 'pending', 'awaiting_reservation',
         '2026-03-02T00:00:00Z')`,
      [
        creatorId,
        projectId,
        itemId,
        planVersionId,
        JSON.stringify(snapshot('item-one')),
      ],
    );
    const newest = await store.listOrders(creatorId, projectId, 1);
    expect(newest).toHaveLength(1);
    expect(newest[0]!.paymentStatus).toBe('pending');
    expect(newest[0]!.createdAt).toEqual(new Date('2026-03-02T00:00:00Z'));
  });

  it('finds one order only inside the tenant', async () => {
    const found = await store.findOrder(creatorId, projectId, orderId);
    expect(found?.id).toBe(orderId);
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    expect(
      await store.findOrder(other.rows[0]!.id, projectId, orderId),
    ).toBeNull();
    expect(
      await store.findOrder(
        creatorId,
        projectId,
        '00000000-0000-0000-0000-000000000000',
      ),
    ).toBeNull();
  });

  it('lists entitlements scoped to the creator', async () => {
    const entitlements = await store.listEntitlements(creatorId, projectId, 50);
    expect(entitlements).toEqual([
      {
        id: entitlementId,
        projectId,
        orderId,
        planVersionId,
        quota: 100,
        expiresAt: new Date('2026-04-01T00:00:00Z'),
        revokedAt: null,
        createdAt: new Date('2026-03-01T00:00:00Z'),
        slug: 'item-one',
        buyerHandleHash: null,
        used: 0,
        held: 0,
      },
    ]);
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    expect(
      await store.listEntitlements(other.rows[0]!.id, projectId, 50),
    ).toEqual([]);
  });

  it('lists entitlement budget, item and buyer reference in one read', async () => {
    const checkout = await pool.query(
      `INSERT INTO checkout_session
        (creator_id, sellable_item_id, order_id, idempotency_key_hash,
         payload_hash, purchase_handle_hash,
         purchase_handle_nonce_ciphertext, purchase_handle_key_version,
         provider_idempotency_key, reservation_attempt_key, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'cipher', 'v1', 'provider-key',
         'attempt-key', '2026-03-02T00:00:00Z')`,
      [
        creatorId,
        itemId,
        orderId,
        createHash('sha256').update('checkout-key').digest('hex'),
        createHash('sha256').update('payload').digest('hex'),
        createHash('sha256').update('handle').digest('hex'),
      ],
    );
    expect(checkout.rowCount).toBe(1);

    const settledHold = await pool.query<{ id: string }>(
      `INSERT INTO budget_hold
        (creator_id, entitlement_id, units, expires_at, state)
       VALUES ($1, $2, 40, '2026-03-01T00:01:00Z', 'settled') RETURNING id`,
      [creatorId, entitlementId],
    );
    await pool.query(
      `INSERT INTO ledger_entry
        (creator_id, entitlement_id, hold_id, kind, units)
       VALUES ($1, $2, $3, 'settle', 40)`,
      [creatorId, entitlementId, settledHold.rows[0]!.id],
    );
    await pool.query(
      `INSERT INTO budget_hold
        (creator_id, entitlement_id, units, expires_at, state)
       VALUES ($1, $2, 26, '2030-01-01T00:00:00Z', 'open'),
              ($1, $2, 9, '2021-01-01T00:00:00Z', 'released')`,
      [creatorId, entitlementId],
    );

    const [row] = await store.listEntitlements(creatorId, projectId, 50);
    expect(row).toMatchObject({
      id: entitlementId,
      slug: 'item-one',
      buyerHandleHash: createHash('sha256').update('handle').digest('hex'),
      quota: 100,
      used: 40,
      held: 26,
    });
    expect(JSON.stringify(row)).not.toContain('cipher');
  });

  it('lists tenant connections without stored credentials', async () => {
    const connections = await store.listConnections(creatorId, projectId);
    expect(connections.displayName).toBeNull();
    expect(connections.creatorConnections).toEqual([
      {
        id: creatorConnectionId,
        projectId,
        endpointUrl: 'https://creator.example/api',
        createdAt: expect.any(Date),
        updatedAt: expect.any(Date),
      },
    ]);
    expect(JSON.stringify(connections)).not.toContain('sk_test_fixture');
    expect(JSON.stringify(connections)).not.toContain('whsec_fixture');
    expect(JSON.stringify(connections)).not.toContain('creator-secret-fixture');

    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const otherProject = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name) VALUES ($1, 'Default')
       RETURNING id`,
      [other.rows[0]!.id],
    );
    const otherProjectId = otherProject.rows[0]!.id;
    await pool.query(
      `INSERT INTO creator_connection
        (creator_id, project_id, endpoint_url, bearer_token_ciphertext)
       VALUES ($1, $2, 'https://other.example/api', 'other-ciphertext')`,
      [other.rows[0]!.id, otherProjectId],
    );
    const otherConnections = await store.listConnections(
      other.rows[0]!.id,
      otherProjectId,
    );
    expect(otherConnections.creatorConnections).toHaveLength(1);
    expect(otherConnections.creatorConnections[0]!.endpointUrl).toBe(
      'https://other.example/api',
    );
    expect(
      (await store.listConnections(creatorId, projectId)).creatorConnections,
    ).toHaveLength(1);
  });

  it('lists audit history newest appended first, scoped to the tenant', async () => {
    const insertAudit = (
      ownerId: string,
      ownerProjectId: string,
      action: string,
      occurredAt: string,
    ) =>
      pool.query(
        `INSERT INTO audit_log
          (creator_id, project_id, actor_type, actor_id, entity_type, entity_id,
           action, before_state, after_state, payload_hash,
           idempotency_key_hash, occurred_at)
         VALUES ($1, $2, 'creator_service', 'creator-1', 'plan_version',
           'plan-1', $3, '{}'::jsonb, '{"name":"starter"}'::jsonb, $4, $5, $6)`,
        [
          ownerId,
          ownerProjectId,
          action,
          'a'.repeat(64),
          'b'.repeat(64),
          occurredAt,
        ],
      );
    await insertAudit(
      creatorId,
      projectId,
      'plan_created',
      '2026-03-01T00:00:00Z',
    );
    await insertAudit(
      creatorId,
      projectId,
      'plan_version_created',
      '2026-03-02T00:00:00Z',
    );
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const otherProject = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name) VALUES ($1, 'Default')
       RETURNING id`,
      [other.rows[0]!.id],
    );
    const otherProjectId = otherProject.rows[0]!.id;
    await insertAudit(
      other.rows[0]!.id,
      otherProjectId,
      'other_action',
      '2026-03-03T00:00:00Z',
    );

    const latest = await store.listAudit(creatorId, projectId, 1);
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

    expect(await store.listAudit(creatorId, projectId, 50)).toHaveLength(2);
    expect(
      await store.listAudit(other.rows[0]!.id, otherProjectId, 50),
    ).toHaveLength(1);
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

  it('keys a creator by its first verified email and links a second provider', async () => {
    const user = await pool.query<{ id: string }>(
      `INSERT INTO platform_user (issuer, subject, created_at)
       VALUES ('https://issuer.example', 'subject-1', now()) RETURNING id`,
    );
    await pool.query(
      `INSERT INTO creator_user (creator_id, user_id, created_at)
       VALUES ($1, $2, now())`,
      [creatorId, user.rows[0]!.id],
    );

    expect(
      await store.resolveCreatorForVerifiedIdentity({
        issuer: 'https://issuer.example',
        subject: 'subject-1',
        email: 'Owner@Example.com',
      }),
    ).toBe(creatorId);
    const creator = await pool.query<{
      email_key: string | null;
      email_verified_at: Date | null;
    }>('SELECT email_key, email_verified_at FROM creator WHERE id = $1', [
      creatorId,
    ]);
    expect(creator.rows[0]?.email_key).toBe('owner@example.com');
    expect(creator.rows[0]?.email_verified_at).not.toBeNull();

    expect(
      await store.resolveCreatorForVerifiedIdentity({
        issuer: 'https://github.com',
        subject: '1234567',
        email: 'owner@example.com',
      }),
    ).toBe(creatorId);
    const links = await pool.query(
      `SELECT pu.issuer, pu.subject, pu.email_key
       FROM platform_user AS pu
       JOIN creator_user AS mapping ON mapping.user_id = pu.id
       WHERE mapping.creator_id = $1
       ORDER BY pu.issuer`,
      [creatorId],
    );
    expect(links.rows).toEqual([
      {
        issuer: 'https://github.com',
        subject: '1234567',
        email_key: 'owner@example.com',
      },
      {
        issuer: 'https://issuer.example',
        subject: 'subject-1',
        email_key: 'owner@example.com',
      },
    ]);
  });

  it('refuses a verified email that matches no creator', async () => {
    expect(
      await store.resolveCreatorForVerifiedIdentity({
        issuer: 'https://github.com',
        subject: '1234567',
        email: 'other@example.com',
      }),
    ).toBeNull();
    const links = await pool.query(
      'SELECT creator_id FROM creator_user WHERE user_id IN (SELECT id FROM platform_user)',
    );
    expect(links.rows).toEqual([]);
  });

  it('refuses a related identity that presents a different verified email', async () => {
    const user = await pool.query<{ id: string }>(
      `INSERT INTO platform_user (issuer, subject, created_at)
       VALUES ('https://issuer.example', 'subject-1', now()) RETURNING id`,
    );
    await pool.query(
      `INSERT INTO creator_user (creator_id, user_id, created_at)
       VALUES ($1, $2, now())`,
      [creatorId, user.rows[0]!.id],
    );
    await store.resolveCreatorForVerifiedIdentity({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      email: 'owner@example.com',
    });
    expect(
      await store.resolveCreatorForVerifiedIdentity({
        issuer: 'https://issuer.example',
        subject: 'subject-1',
        email: 'changed@example.com',
      }),
    ).toBeNull();
    const creator = await pool.query<{ email_key: string | null }>(
      'SELECT email_key FROM creator WHERE id = $1',
      [creatorId],
    );
    expect(creator.rows[0]?.email_key).toBe('owner@example.com');
  });

  it('lists alerts newest first, scoped to the tenant, with delivery state', async () => {
    const insertAlert = (
      ownerId: string,
      order: string,
      type: string,
      createdAt: string,
    ) =>
      pool.query(
        `INSERT INTO commerce_alert
          (creator_id, order_id, type, created_at, next_attempt_at, attempts,
           last_error)
         VALUES ($1, $2, $3, $4, $4, 2, 'creator timed out')`,
        [ownerId, order, type, createdAt],
      );
    await insertAlert(
      creatorId,
      orderId,
      'confirmation_pending',
      '2026-03-01T00:00:00Z',
    );
    await insertAlert(
      creatorId,
      orderId,
      'resolution_required',
      '2026-03-02T00:00:00Z',
    );
    const otherCreator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const otherProject = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name) VALUES ($1, 'Default')
       RETURNING id`,
      [otherCreator.rows[0]!.id],
    );
    const otherProjectId = otherProject.rows[0]!.id;
    const otherPlan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
        (creator_id, project_id, version, name, price_minor, currency, quota,
         quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'other', 500, 'USD', 100, 'credits', 86400, '{}')
       RETURNING id`,
      [otherCreator.rows[0]!.id, otherProjectId],
    );
    const otherItem = await pool.query<{ id: string }>(
      `INSERT INTO sellable_item
        (creator_id, project_id, slug, plan_version_id, provider, product_ref,
         endpoint_url, display_metadata)
       VALUES ($1, $2, 'other-item', $3, 'stripe', 'other-product',
         'https://creator.example/api', '{"name":"Other"}') RETURNING id`,
      [otherCreator.rows[0]!.id, otherProjectId, otherPlan.rows[0]!.id],
    );
    const otherOrder = await pool.query<{ id: string }>(
      `INSERT INTO commerce_order
        (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
         payment_status, fulfillment_status)
       VALUES ($1, $2, $3, $4, '{}'::jsonb, 'paid', 'pending_confirmation')
       RETURNING id`,
      [
        otherCreator.rows[0]!.id,
        otherProjectId,
        otherItem.rows[0]!.id,
        otherPlan.rows[0]!.id,
      ],
    );
    await insertAlert(
      otherCreator.rows[0]!.id,
      otherOrder.rows[0]!.id,
      'confirmation_pending',
      '2026-03-03T00:00:00Z',
    );

    const alerts = await store.listAlerts(creatorId, projectId, 50);
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toMatchObject({
      type: 'resolution_required',
      orderId,
      attempts: 2,
      deliveredAt: null,
      lastError: 'creator timed out',
      createdAt: new Date('2026-03-02T00:00:00Z'),
    });
    expect(alerts[1]!.type).toBe('confirmation_pending');
    expect(await store.listAlerts(creatorId, projectId, 1)).toHaveLength(1);
  });

  it('lists claims with one state word and the ledger budget, never the code', async () => {
    const encryption = createAesGcmEncryption('11'.repeat(32));
    const code = 'HB-9F2C-4471';

    async function insertOrder(input: {
      createdAt: string;
      paymentStatus: 'paid' | 'failed';
      fulfillmentStatus: 'fulfilled' | 'awaiting_payment';
    }): Promise<string> {
      const inserted = await pool.query<{ id: string }>(
        `INSERT INTO commerce_order
          (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
           payment_status, fulfillment_status, created_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8) RETURNING id`,
        [
          creatorId,
          projectId,
          itemId,
          planVersionId,
          JSON.stringify(snapshot('item-one')),
          input.paymentStatus,
          input.fulfillmentStatus,
          input.createdAt,
        ],
      );
      return inserted.rows[0]!.id;
    }

    async function insertClaim(input: {
      orderId: string;
      code: string;
      createdAt: string;
      redeemedAt: string | null;
    }): Promise<string> {
      const inserted = await pool.query<{ id: string }>(
        `INSERT INTO claim_code
          (creator_id, order_id, code_hash, code_ciphertext, created_at,
           redeemed_at)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [
          creatorId,
          input.orderId,
          createHash('sha256').update(input.code).digest('hex'),
          encryption.encrypt(input.code),
          input.createdAt,
          input.redeemedAt,
        ],
      );
      return inserted.rows[0]!.id;
    }

    // Expired: redeemed, but the entitlement window (from the plan version)
    // closed in April.
    const expiredClaim = await insertClaim({
      orderId,
      code: 'HB-EXPIRED',
      createdAt: '2026-03-03T00:00:00Z',
      redeemedAt: '2026-03-03T00:00:00Z',
    });

    // Redeemed: an entitlement with 40 settled and 26 held leaves 34 of 100.
    const redeemedOrder = await insertOrder({
      createdAt: '2026-03-04T00:00:00Z',
      paymentStatus: 'paid',
      fulfillmentStatus: 'fulfilled',
    });
    const redeemedClaim = await insertClaim({
      orderId: redeemedOrder,
      code,
      createdAt: '2026-03-05T00:00:00Z',
      redeemedAt: '2026-03-05T00:00:00Z',
    });
    const redeemedEntitlement = await pool.query<{ id: string }>(
      `INSERT INTO entitlement
        (creator_id, project_id, quota, expires_at, order_id, plan_version_id,
         created_at)
       VALUES ($1, $2, 100, '2030-04-01T00:00:00Z', $3, $4,
         '2026-03-05T00:00:00Z') RETURNING id`,
      [creatorId, projectId, redeemedOrder, planVersionId],
    );
    const settledHold = await pool.query<{ id: string }>(
      `INSERT INTO budget_hold
        (creator_id, entitlement_id, units, expires_at, state)
       VALUES ($1, $2, 40, '2026-03-05T00:01:00Z', 'settled') RETURNING id`,
      [creatorId, redeemedEntitlement.rows[0]!.id],
    );
    await pool.query(
      `INSERT INTO ledger_entry
        (creator_id, entitlement_id, hold_id, kind, units)
       VALUES ($1, $2, $3, 'settle', 40)`,
      [creatorId, redeemedEntitlement.rows[0]!.id, settledHold.rows[0]!.id],
    );
    await pool.query(
      `INSERT INTO budget_hold
        (creator_id, entitlement_id, units, expires_at, state)
       VALUES ($1, $2, 26, '2030-01-01T00:00:00Z', 'open')`,
      [creatorId, redeemedEntitlement.rows[0]!.id],
    );

    // Issued: the code is out, nobody redeemed it, so there is no budget yet.
    const issuedOrder = await insertOrder({
      createdAt: '2026-03-06T00:00:00Z',
      paymentStatus: 'paid',
      fulfillmentStatus: 'fulfilled',
    });
    const issuedClaim = await insertClaim({
      orderId: issuedOrder,
      code: 'HB-ISSUED',
      createdAt: '2026-03-06T00:00:00Z',
      redeemedAt: null,
    });

    // Void: the order never completed.
    const voidOrder = await insertOrder({
      createdAt: '2026-03-07T00:00:00Z',
      paymentStatus: 'failed',
      fulfillmentStatus: 'awaiting_payment',
    });
    const voidClaim = await insertClaim({
      orderId: voidOrder,
      code: 'HB-VOID',
      createdAt: '2026-03-07T00:00:00Z',
      redeemedAt: null,
    });

    const claims = await store.listClaims(creatorId, projectId, 50);
    expect(claims.map((claim) => claim.id)).toEqual([
      voidClaim,
      issuedClaim,
      redeemedClaim,
      expiredClaim,
    ]);
    expect(JSON.stringify(claims)).not.toContain(code);
    expect(JSON.stringify(claims)).not.toContain('ciphertext');
    expect(claims[0]).toMatchObject({
      id: voidClaim,
      orderId: voidOrder,
      slug: 'item-one',
      redeemedAt: null,
      validUntil: null,
      remaining: null,
      total: null,
      paymentStatus: 'failed',
    });
    expect(claims[1]).toMatchObject({
      id: issuedClaim,
      remaining: null,
      total: null,
      paymentStatus: 'paid',
      fulfillmentStatus: 'fulfilled',
    });
    expect(claims[2]).toMatchObject({
      id: redeemedClaim,
      remaining: 34,
      total: 100,
      validUntil: new Date('2030-04-01T00:00:00Z'),
      revokedAt: null,
    });
    expect(claims[3]).toMatchObject({
      id: expiredClaim,
      remaining: 100,
      total: 100,
      validUntil: new Date('2026-04-01T00:00:00Z'),
    });

    // Another tenant sees neither the claim nor its ciphertext.
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const otherProject = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name) VALUES ($1, 'Default')
       RETURNING id`,
      [other.rows[0]!.id],
    );
    const otherProjectId = otherProject.rows[0]!.id;
    expect(
      await store.listClaims(other.rows[0]!.id, otherProjectId, 50),
    ).toEqual([]);
    expect(
      await store.findClaimCode(
        other.rows[0]!.id,
        otherProjectId,
        redeemedClaim,
      ),
    ).toBeNull();

    const found = await store.findClaimCode(
      creatorId,
      projectId,
      redeemedClaim,
    );
    expect(found?.id).toBe(redeemedClaim);
    expect(encryption.decrypt(found!.ciphertext)).toBe(code);

    // One reveal writes one audit row that names the claim and the consumer,
    // never the code.
    await store.recordClaimReveal(
      creatorId,
      projectId,
      redeemedClaim,
      creatorId,
      new Date('2026-03-08T00:00:00Z'),
    );
    const audited = await pool.query<{
      entity_type: string;
      entity_id: string;
      actor_id: string;
      action: string;
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
    }>(
      `SELECT entity_type, entity_id, actor_id, action, before_state,
              after_state
       FROM audit_log WHERE creator_id = $1 AND action = 'claim_code_revealed'`,
      [creatorId],
    );
    expect(audited.rows).toHaveLength(1);
    expect(audited.rows[0]).toMatchObject({
      entity_type: 'claim',
      entity_id: redeemedClaim,
      actor_id: creatorId,
    });
    expect(JSON.stringify(audited.rows[0])).not.toContain(code);
  });

  it('stores the notification email encrypted and clears it with an audit row', async () => {
    const settings = new PostgresCreatorSettingsStore(pool);
    const encryption = createAesGcmEncryption('11'.repeat(32));
    await settings.setNotificationEmail({
      creatorId,
      ciphertext: encryption.encrypt('owner@example.com'),
      now: new Date('2026-03-01T00:00:00Z'),
    });
    const stored = await pool.query<{
      notification_email_ciphertext: string | null;
    }>('SELECT notification_email_ciphertext FROM creator WHERE id = $1', [
      creatorId,
    ]);
    expect(stored.rows[0]!.notification_email_ciphertext).not.toBeNull();
    expect(stored.rows[0]!.notification_email_ciphertext).not.toContain(
      'owner@example.com',
    );
    expect(
      encryption.decrypt(stored.rows[0]!.notification_email_ciphertext!),
    ).toBe('owner@example.com');
    expect(await settings.getNotificationEmailCiphertext(creatorId)).toBe(
      stored.rows[0]!.notification_email_ciphertext,
    );

    const audited = await pool.query<{
      action: string;
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
    }>(
      `SELECT action, before_state, after_state FROM audit_log
       WHERE creator_id = $1 ORDER BY id DESC LIMIT 1`,
      [creatorId],
    );
    expect(audited.rows[0]).toEqual({
      action: 'notification_email_set',
      before_state: { configured: false },
      after_state: { configured: true },
    });

    await settings.setNotificationEmail({
      creatorId,
      ciphertext: null,
      now: new Date('2026-03-02T00:00:00Z'),
    });
    const afterClear = await pool.query<{
      notification_email_ciphertext: string | null;
    }>('SELECT notification_email_ciphertext FROM creator WHERE id = $1', [
      creatorId,
    ]);
    expect(afterClear.rows[0]!.notification_email_ciphertext).toBeNull();
    expect(await settings.getNotificationEmailCiphertext(creatorId)).toBeNull();
    const cleared = await pool.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE creator_id = $1
       ORDER BY id DESC LIMIT 1`,
      [creatorId],
    );
    expect(cleared.rows[0]!.action).toBe('notification_email_cleared');
  });

  it('filters the sales list by the project current mode', async () => {
    const liveClaim = await pool.query<{ id: string }>(
      `INSERT INTO claim_code
        (creator_id, order_id, code_hash, code_ciphertext, created_at)
       VALUES ($1, $2, $3, 'cipher', '2026-03-01T00:00:00Z') RETURNING id`,
      [
        creatorId,
        orderId,
        createHash('sha256').update('live-code').digest('hex'),
      ],
    );
    const sandboxOrder = await pool.query<{ id: string }>(
      `INSERT INTO commerce_order
        (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
         payment_status, fulfillment_status, source, mode, created_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, 'paid', 'fulfilled', 'direct_sale',
         'sandbox', '2026-03-01T01:00:00Z') RETURNING id`,
      [
        creatorId,
        projectId,
        itemId,
        planVersionId,
        JSON.stringify(snapshot('item-one')),
      ],
    );
    const sandboxClaim = await pool.query<{ id: string }>(
      `INSERT INTO claim_code
        (creator_id, order_id, code_hash, code_ciphertext, created_at, mode)
       VALUES ($1, $2, $3, 'cipher', '2026-03-01T01:00:00Z', 'sandbox')
       RETURNING id`,
      [
        creatorId,
        sandboxOrder.rows[0]!.id,
        createHash('sha256').update('sandbox-code').digest('hex'),
      ],
    );

    expect(
      (await store.listOrders(creatorId, projectId, 50)).map((row) => row.id),
    ).toEqual([orderId]);
    expect(
      (await store.listClaims(creatorId, projectId, 50)).map((row) => row.id),
    ).toEqual([liveClaim.rows[0]!.id]);
    expect(await store.findOrder(creatorId, projectId, orderId)).not.toBeNull();
    expect(
      await store.findOrder(creatorId, projectId, sandboxOrder.rows[0]!.id),
    ).toBeNull();

    await pool.query(`UPDATE project SET status = 'sandbox' WHERE id = $1`, [
      projectId,
    ]);
    expect(
      (await store.listOrders(creatorId, projectId, 50)).map((row) => row.id),
    ).toEqual([sandboxOrder.rows[0]!.id]);
    expect(
      (await store.listClaims(creatorId, projectId, 50)).map((row) => row.id),
    ).toEqual([sandboxClaim.rows[0]!.id]);
    expect(
      await store.findOrder(creatorId, projectId, sandboxOrder.rows[0]!.id),
    ).not.toBeNull();
    expect(await store.findOrder(creatorId, projectId, orderId)).toBeNull();
  });
});
