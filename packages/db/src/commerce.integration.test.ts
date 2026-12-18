import { createHash, randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  CommerceAudit,
  PaymentOrder,
  PurchaseSnapshot,
} from '@hummingbird/application/commerce';
import {
  createAesGcmEncryption,
  createCommerceUseCases,
  createPurchaseHandleSigner,
} from '@hummingbird/application/commerce';
import {
  claimClientAttemptLimit,
  recoveryCodeAttemptLimit,
} from '@hummingbird/domain';
import { PostgresCommerceStore } from './commerce.js';
import { PostgresConnectionStore } from './connections.js';
import { applyMigrations } from './migrate.js';
import { PostgresOfferStore } from './offers.js';
import { PostgresCreatorReadStore } from './reads.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const store = new PostgresCommerceStore(pool);
let creatorId = '';
let projectId = '';
let snapshot: PurchaseSnapshot;

const publishedContext = {
  projectStage: 'published' as const,
  projectMode: 'live' as const,
  projectConfig: {
    sandbox: {
      service_url: null,
      payment_path: null,
      checkout_url: null,
      params: {},
    },
    live: {
      service_url: null,
      payment_path: null,
      checkout_url: null,
      params: {},
    },
  },
  plan: { paid: true, within_live_slots: true },
  offerStage: 'published' as const,
  offerServiceUrl: null,
};

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function audit(
  action: string,
  entityType: CommerceAudit['entityType'],
  entityId: string,
  payload = action,
): CommerceAudit {
  return {
    actorType: 'system',
    actorId: 'commerce-test',
    entityType,
    entityId,
    action,
    before: {},
    after: {},
    payloadHash: hash(payload),
    idempotencyKeyHash: hash(`key:${payload}`),
    occurredAt: new Date(),
  };
}

async function createCheckoutRecord(
  key = 'checkout-key',
  recoveryEmail: {
    ciphertext: string;
    hash: string;
    deleteAt: Date;
  } | null = null,
  couponCode: string | null = null,
) {
  const nonce = randomBytes(32).toString('base64url');
  const idempotencyKeyHash = hash(key);
  const payloadHash = hash(
    key === 'checkout-key' ? 'checkout-payload' : `${key}:payload`,
  );
  return store.beginCheckout({
    snapshot,
    idempotencyKeyHash,
    payloadHash,
    purchaseHandleHash: hash(`handle:${nonce}`),
    purchaseHandleNonceCiphertext: `cipher:${nonce}`,
    purchaseHandleKeyVersion: 'v1',
    providerIdempotencyKey: 'provider-key-1',
    reservationAttemptKey: 'reservation-key-1',
    checkoutNonceHash: hash(key),
    checkoutNonceCiphertext: `cipher:${key}`,
    recoveryEmail,
    couponCode,
    now: new Date(),
    audit: audit('checkout_started', 'order', snapshot.sellableItemId),
  });
}

async function createPaidOrder(
  eventId: string,
  recoveryEmail: {
    ciphertext: string;
    hash: string;
    deleteAt: Date;
  } | null = null,
) {
  const order = await createCheckoutRecord(eventId, recoveryEmail);
  const now = new Date();
  const providerSessionId = `stripe-session-${eventId}`;
  await store.saveReservation({
    record: order,
    result: {
      status: 'reserved',
      reservationId: 'reservation-original',
      expiresAt: new Date(now.getTime() + 60_000),
    },
    now,
    audit: audit('reservation_created', 'reservation_attempt', order.orderId),
  });
  await store.saveProviderCheckout({
    record: order,
    providerSessionId,
    checkoutUrlCiphertext: 'ciphertext',
    expiresAt: new Date(now.getTime() + 30_000),
    now,
    audit: audit(
      'provider_checkout_created',
      'checkout_session',
      order.checkoutSessionId,
    ),
  });
  const paymentOrder = await store.getOrderForPayment(order.orderId);
  const payment = await paidNotice(
    {
      orderId: order.orderId,
      checkoutKey: eventId,
      now,
    },
    paymentOrder!,
  );
  if (payment.outcome === 'refused')
    throw new Error(`paid notice refused: ${payment.reason}`);
  return { order, now, payment };
}

/**
 * An order that started checkout with a checkout key, so a creator paid notice
 * can present the matching key. The reservation is stored but not consumed.
 */
async function createKeyedOrder(
  idempotencyKey: string,
  checkoutKey: string,
  at: Date = new Date(),
) {
  const nonce = randomBytes(32).toString('base64url');
  const order = await store.beginCheckout({
    snapshot,
    idempotencyKeyHash: hash(idempotencyKey),
    payloadHash: hash(`${idempotencyKey}:payload`),
    purchaseHandleHash: hash(`handle:${nonce}`),
    purchaseHandleNonceCiphertext: `cipher:${nonce}`,
    purchaseHandleKeyVersion: 'v1',
    providerIdempotencyKey: `provider-${idempotencyKey}`,
    reservationAttemptKey: `reservation-${idempotencyKey}`,
    checkoutNonceHash: hash(checkoutKey),
    checkoutNonceCiphertext: `cipher:${checkoutKey}`,
    recoveryEmail: null,
    couponCode: null,
    now: at,
    audit: audit('checkout_started', 'order', snapshot.sellableItemId),
  });
  await store.saveReservation({
    record: order,
    result: {
      status: 'reserved',
      reservationId: `reservation-${idempotencyKey}`,
      expiresAt: new Date(at.getTime() + 60_000),
    },
    now: at,
    audit: audit('reservation_created', 'reservation_attempt', order.orderId),
  });
  await store.saveProviderCheckout({
    record: order,
    providerSessionId: `stripe-session-${idempotencyKey}`,
    checkoutUrlCiphertext: 'ciphertext',
    expiresAt: new Date(at.getTime() + 30_000),
    now: at,
    audit: audit(
      'provider_checkout_created',
      'checkout_session',
      order.checkoutSessionId,
    ),
  });
  const paymentOrder = await store.getOrderForPayment(order.orderId);
  return {
    order,
    paymentOrder: paymentOrder!,
    reservationId: `reservation-${idempotencyKey}`,
  };
}

function paidNotice(
  input: {
    creatorId?: string;
    orderId: string;
    checkoutKey?: string;
    amountMinor?: number;
    currency?: string;
    now?: Date;
  },
  paymentOrder: PaymentOrder,
) {
  const at = input.now ?? new Date();
  return store.recordPaidNotice({
    creatorId: input.creatorId ?? creatorId,
    order: paymentOrder,
    actorId: input.creatorId ?? creatorId,
    source: 'service',
    checkoutKey: input.checkoutKey,
    amountMinor: input.amountMinor ?? 500,
    currency: input.currency ?? 'USD',
    now: at,
    audit: audit('paid_notice', 'order', input.orderId),
  });
}

async function createClaimedOrder(eventId: string, code: string) {
  const paid = await createPaidOrder(eventId);
  await store.completeFulfillment({
    creatorId,
    orderId: paid.order.orderId,
    reservationId: 'reservation-original',
    confirmationKey: paid.payment.confirmationKey,
    codeHash: hash(code),
    codeCiphertext: `encrypted:${code}`,
    now: paid.now,
    audit: audit('reservation_consumed', 'order', paid.order.orderId),
  });
  return paid;
}

function redemptionAudit(code: string, client: string) {
  return {
    actorId: hash(client),
    payloadHash: hash(code),
    idempotencyKeyHash: hash(code),
  };
}

suite('Postgres offer store', () => {
  // Its own pool: this suite runs before the commerce suite, whose afterAll
  // ends the shared pool, and the two must not tear each other down.
  const ownPool = new Pool({ connectionString: databaseUrl });
  const commerceStore = new PostgresCommerceStore(ownPool);
  const reads = new PostgresCreatorReadStore(ownPool);
  let offerCreatorId = '';
  let offerProjectId = '';
  let offerOrderId = '';

  beforeAll(async () => {
    await applyMigrations(ownPool);
  });

  beforeEach(async () => {
    await ownPool.query('TRUNCATE creator CASCADE');
    const creator = await ownPool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    offerCreatorId = creator.rows[0]!.id;
    await ownPool.query(
      `INSERT INTO creator_service_plan (creator_id, status, tier, studio_extra_blocks)
       VALUES ($1, 'active', 'studio', 0)`,
      [offerCreatorId],
    );
    const project = await ownPool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name, environment, stage, made_live_at)
       VALUES ($1, 'Default', 'live', 'published', now())
       RETURNING id`,
      [offerCreatorId],
    );
    offerProjectId = project.rows[0]!.id;
    const connection = await ownPool.query<{ id: string }>(
      `INSERT INTO creator_connection
         (creator_id, project_id, endpoint_url, bearer_token_ciphertext)
       VALUES ($1, $2, 'https://creator.example/api', 'ciphertext')
       RETURNING id`,
      [offerCreatorId, offerProjectId],
    );
    const version = await ownPool.query<{ id: string }>(
      `INSERT INTO plan_version
         (creator_id, project_id, version, name, price_minor, currency, quota,
          quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400,
         '{"call":3}')
       RETURNING id`,
      [offerCreatorId, offerProjectId],
    );
    const item = await ownPool.query<{ id: string }>(
      `INSERT INTO sellable_item
         (creator_id, project_id, slug, link_id, plan_version_id, provider,
          product_ref, endpoint_url, creator_connection_id, display_metadata,
          published_at, stage)
       VALUES ($1, $2, 'item-one', 'offerLink001', $3, 'stripe', 'product-1',
         'https://creator.example/api', $4, '{"name":"Starter"}', now(),
         'published')
       RETURNING id`,
      [
        offerCreatorId,
        offerProjectId,
        version.rows[0]!.id,
        connection.rows[0]!.id,
      ],
    );
    const snapshotJson = JSON.stringify({
      slug: 'item-one',
      productRef: 'product-1',
      provider: 'stripe',
      priceMinor: 500,
      currency: 'USD',
      quota: 100,
      quotaUnit: 'credits',
      validitySeconds: 86_400,
      metadata: { name: 'Starter', description: '', image_url: '' },
    });
    const order = await ownPool.query<{ id: string }>(
      `INSERT INTO commerce_order
         (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
          payment_status, fulfillment_status)
       VALUES ($1, $2, $3, $4, $5, 'paid', 'fulfilled')
       RETURNING id`,
      [
        offerCreatorId,
        offerProjectId,
        item.rows[0]!.id,
        version.rows[0]!.id,
        snapshotJson,
      ],
    );
    offerOrderId = order.rows[0]!.id;
    await ownPool.query(
      `INSERT INTO claim_code
         (creator_id, order_id, code_hash, code_ciphertext, created_at,
          redeemed_at)
       VALUES ($1, $2, $3, 'ciphertext', now(), now())`,
      [offerCreatorId, offerOrderId, 'a'.repeat(64)],
    );
    await ownPool.query(
      `INSERT INTO entitlement
         (creator_id, project_id, quota, expires_at, order_id, plan_version_id,
          access_secret_hash, created_at)
       VALUES ($1, $2, 100, now() + interval '30 days', $3, $4, $5, now())`,
      [
        offerCreatorId,
        offerProjectId,
        offerOrderId,
        version.rows[0]!.id,
        'b'.repeat(64),
      ],
    );
  });

  afterAll(async () => {
    await ownPool.end();
  });

  it("refuses checkout for an archived project's item and keeps its history readable", async () => {
    const at = new Date();
    const useCases = createCommerceUseCases({
      store: commerceStore,
      creator: {
        reserve: async () => ({ status: 'unavailable' }),
        confirm: async () => 'unknown',
        fetchMetadata: async () => ({
          product_ref: 'product-1',
          name: 'Starter',
          description: '',
          image_url: 'https://img.example/item.png',
        }),
        probeEndpoint: async () => {},
      },
      handles: createPurchaseHandleSigner('v1', '22'.repeat(32)),
      encryption: createAesGcmEncryption('11'.repeat(32)),
      email: { send: async () => undefined },
      now: () => at,
      random: () => randomBytes(32).toString('base64url'),
    });

    await ownPool.query(
      `UPDATE project SET stage = 'archived'
       WHERE creator_id = $1 AND id = $2`,
      [offerCreatorId, offerProjectId],
    );

    await expect(
      useCases.checkout({
        sellable_item_link_id: 'offerLink001',
        idempotency_key: 'archived-project-key',
      }),
    ).rejects.toMatchObject({ code: 'project_archived' });

    // The history the project already holds is still readable, scoped to it.
    const orders = await reads.listOrders(offerCreatorId, offerProjectId, 10);
    expect(orders.map((order) => order.id)).toEqual([offerOrderId]);
    const claims = await reads.listClaims(offerCreatorId, offerProjectId, 10);
    expect(claims.map((claim) => claim.orderId)).toEqual([offerOrderId]);
    const entitlements = await reads.listEntitlements(
      offerCreatorId,
      offerProjectId,
      10,
    );
    expect(entitlements.map((row) => row.orderId)).toEqual([offerOrderId]);

    // Archiving does not remove the endpoint row.
    const connections = await ownPool.query(
      `SELECT 1 FROM creator_connection
       WHERE creator_id = $1 AND project_id = $2`,
      [offerCreatorId, offerProjectId],
    );
    expect(connections.rowCount).toBe(1);
  });
});

suite('Postgres commerce store', () => {
  beforeAll(async () => {
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE creator CASCADE');
    await pool.query(
      'DELETE FROM recovery_challenge; DELETE FROM recovery_session; DELETE FROM recovery_attempt',
    );
    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    creatorId = creator.rows[0]!.id;
    await pool.query(
      `INSERT INTO creator_service_plan (creator_id, status, tier, studio_extra_blocks)
       VALUES ($1, 'active', 'studio', 0)`,
      [creatorId],
    );
    const project = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name, environment, stage, made_live_at)
       VALUES ($1, 'Default', 'live', 'published', now())
       RETURNING id`,
      [creatorId],
    );
    projectId = project.rows[0]!.id;
    const connections = new PostgresConnectionStore(
      pool,
      createAesGcmEncryption('11'.repeat(32)),
    );
    const creatorConnectionId = await connections.provisionCreator({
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
    const item = await pool.query<{ id: string }>(
      `INSERT INTO sellable_item
        (creator_id, project_id, slug, link_id, plan_version_id, provider,
         product_ref, endpoint_url, creator_connection_id,
         display_metadata, published_at, stage)
       VALUES ($1, $2, 'item-one', 'commerce0001', $3, 'stripe', 'product-1',
         'https://creator.example/api', $4, '{"name":"Starter"}', now(),
         'published')
       RETURNING id`,
      [creatorId, projectId, plan.rows[0]!.id, creatorConnectionId],
    );
    snapshot = {
      sellableItemId: item.rows[0]!.id,
      creatorId,
      projectId,
      slug: 'item-one',
      productRef: 'product-1',
      planVersionId: plan.rows[0]!.id,
      provider: 'stripe',
      creatorConnectionId,
      endpointUrl: 'https://creator.example/api',
      priceMinor: 500,
      currency: 'USD',
      quota: 100,
      quotaUnit: 'credits',
      validitySeconds: 86400,
      metadata: { name: 'Starter' },
      checkoutUrl: null,
      mode: 'live',
      paymentPath: null,
      handoffUrl: null,
      handoffParams: {},
      serviceUrl: null,
    };
    await pool.query(
      `INSERT INTO provider_price_link
        (creator_id, sellable_item_id, plan_version_id, provider,
         provider_price_id, acknowledged_at, acknowledged_by)
       VALUES ($1, $2, $3, 'stripe', 'price_test', now(), 'creator-test')`,
      [creatorId, snapshot.sellableItemId, snapshot.planVersionId],
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  it('finds only published items and snapshots the current plan and metadata', async () => {
    const item = await store.findPublishedItem('commerce0001');
    expect(item).toEqual({
      snapshot,
      metadataExpiresAt: null,
      providerPriceId: 'price_test',
      sellerName: 'Default',
      operations: { call: 3 },
      ...publishedContext,
      presentation: {
        layout: 'classic',
        icon_url: null,
        hero_url: null,
        gallery_urls: [],
      },
    });
    expect(await store.findPublishedItem('missing')).toBeNull();
  });

  it('resolves a public item by its link id', async () => {
    const byLink = await store.findPublishedItem('commerce0001');
    expect(byLink?.snapshot.slug).toBe('item-one');
  });

  it('never resolves a public item by its slug', async () => {
    expect(await store.findPublishedItem('item-one')).toBeNull();
  });

  it('uses the project checkout page for every offer and falls back to none', async () => {
    await pool.query(
      `UPDATE project
       SET config = jsonb_set(config, '{live,checkout_url}',
         to_jsonb($3::text))
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, projectId, 'https://project.example/pay'],
    );
    expect(await store.findPublishedItem('commerce0001')).toMatchObject({
      snapshot: {
        checkoutUrl: 'https://project.example/pay',
        handoffUrl: 'https://project.example/pay',
      },
    });

    const secondPlan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
        (creator_id, project_id, version, name, price_minor, currency, quota,
         quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 2, 'starter', 500, 'USD', 100, 'credits', 86400,
         '{"call":3}')
       RETURNING id`,
      [creatorId, projectId],
    );
    await pool.query(
      `UPDATE sellable_item SET plan_version_id = $3
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, snapshot.sellableItemId, secondPlan.rows[0]!.id],
    );
    expect(await store.findPublishedItem('commerce0001')).toMatchObject({
      snapshot: {
        checkoutUrl: 'https://project.example/pay',
        handoffUrl: 'https://project.example/pay',
      },
    });

    await pool.query(
      `UPDATE project
       SET config = jsonb_set(config, '{live,checkout_url}', 'null'::jsonb)
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, projectId],
    );
    expect(await store.findPublishedItem('commerce0001')).toMatchObject({
      snapshot: { checkoutUrl: null, handoffUrl: null },
    });
  });

  it('serves cached metadata for the five-minute window', async () => {
    const fetchedAt = new Date();
    await store.saveItemMetadata({
      creatorId,
      sellableItemId: snapshot.sellableItemId,
      productRef: 'product-1',
      metadata: {
        name: 'Fresh Starter',
        description: 'Fetched from the creator',
        image_url: 'https://img.example/fresh.png',
      },
      now: fetchedAt,
      expiresAt: new Date(fetchedAt.getTime() + 5 * 60_000),
    });

    const item = await store.findPublishedItem('commerce0001');
    expect(item).toEqual({
      snapshot: {
        ...snapshot,
        metadata: {
          name: 'Fresh Starter',
          description: 'Fetched from the creator',
          image_url: 'https://img.example/fresh.png',
        },
      },
      metadataExpiresAt: new Date(fetchedAt.getTime() + 5 * 60_000),
      providerPriceId: 'price_test',
      sellerName: 'Default',
      operations: { call: 3 },
      ...publishedContext,
      presentation: {
        layout: 'classic',
        icon_url: null,
        hero_url: null,
        gallery_urls: [],
      },
    });
  });

  it('keeps the cached columns readable after the cache expires', async () => {
    const fetchedAt = new Date('2026-10-29T11:54:00Z');
    await store.saveItemMetadata({
      creatorId,
      sellableItemId: snapshot.sellableItemId,
      productRef: 'product-1',
      metadata: {
        name: 'Stale Starter',
        description: 'Fetched before the creator went quiet',
        image_url: 'https://img.example/stale.png',
      },
      now: fetchedAt,
      expiresAt: new Date(fetchedAt.getTime() + 5 * 60_000),
    });

    const item = await store.findPublishedItem('commerce0001');
    expect(item).toEqual({
      snapshot: {
        ...snapshot,
        metadata: {
          name: 'Stale Starter',
          description: 'Fetched before the creator went quiet',
          image_url: 'https://img.example/stale.png',
        },
      },
      metadataExpiresAt: new Date(fetchedAt.getTime() + 5 * 60_000),
      providerPriceId: 'price_test',
      sellerName: 'Default',
      operations: { call: 3 },
      ...publishedContext,
      presentation: {
        layout: 'classic',
        icon_url: null,
        hero_url: null,
        gallery_urls: [],
      },
    });
  });

  it('keeps the order snapshot after the source plan and metadata change', async () => {
    const order = await createCheckoutRecord();
    const newPlan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
        (creator_id, project_id, version, name, price_minor, currency, quota,
         quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 2, 'starter', 900, 'USD', 25, 'credits', 86400,
         '{"call":5}')
       RETURNING id`,
      [creatorId, projectId],
    );
    await pool.query(
      `UPDATE sellable_item
       SET plan_version_id = $3, display_metadata = '{"name":"Changed"}'
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, snapshot.sellableItemId, newPlan.rows[0]!.id],
    );
    const saved = await pool.query<{ snapshot: PurchaseSnapshot }>(
      'SELECT snapshot FROM commerce_order WHERE id = $1',
      [order.orderId],
    );
    expect(saved.rows[0]?.snapshot).toEqual({
      ...snapshot,
      originalPriceMinor: snapshot.priceMinor,
      discountMinor: 0,
      priceMinor: snapshot.priceMinor,
      providerDiscountRef: null,
      couponId: null,
      couponCode: null,
      checkoutNonceHash: hash('checkout-key'),
    });
  });

  it('reads the purchased product reference after the item changes', async () => {
    const paid = await createPaidOrder('event-product-ref');
    await pool.query(
      `UPDATE sellable_item SET product_ref = 'product-2'
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, snapshot.sellableItemId],
    );
    const order = await store.getOrderForPayment(paid.order.orderId);
    expect(order?.productRef).toBe('product-1');

    const due = await store.claimDueConfirmations(
      new Date(paid.now.getTime() + 1_000),
      10,
    );
    expect(due).toEqual([
      {
        creatorId,
        orderId: paid.order.orderId,
        creatorConnectionId: snapshot.creatorConnectionId,
        productRef: 'product-1',
        reservationId: 'reservation-original',
        confirmationKey: paid.payment.confirmationKey,
        replacement: null,
        runId: null,
        mode: 'live',
        params: {},
        serviceUrl: null,
      },
    ]);
  });

  it('serializes duplicate checkout creation and returns the saved idempotent record', async () => {
    const nonce = randomBytes(32).toString('base64url');
    const input = {
      snapshot,
      idempotencyKeyHash: hash('parallel-key'),
      payloadHash: hash('parallel-payload'),
      purchaseHandleHash: hash(`parallel-handle:${nonce}`),
      purchaseHandleNonceCiphertext: `cipher:${nonce}`,
      purchaseHandleKeyVersion: 'v1',
      providerIdempotencyKey: 'parallel-provider-key',
      reservationAttemptKey: 'parallel-reservation-key',
      recoveryEmail: null,
      now: new Date(),
      audit: audit(
        'checkout_started',
        'order',
        snapshot.sellableItemId,
        'parallel',
      ),
    };
    const [first, second] = await Promise.all([
      store.beginCheckout(input),
      store.beginCheckout({
        ...input,
        purchaseHandleNonceCiphertext: 'ignored',
        purchaseHandleHash: hash('ignored'),
      }),
    ]);
    expect(second.orderId).toBe(first.orderId);
    const counts = await pool.query<{ orders: number; sessions: number }>(
      `SELECT (SELECT count(*)::int FROM commerce_order) AS orders,
              (SELECT count(*)::int FROM checkout_session) AS sessions`,
    );
    expect(counts.rows[0]).toEqual({ orders: 1, sessions: 1 });
  });

  it('waits for an item edit before creating the first order', async () => {
    const blocker = await pool.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query(
        `SELECT 1 FROM sellable_item
         WHERE creator_id = $1 AND id = $2 FOR UPDATE`,
        [creatorId, snapshot.sellableItemId],
      );
      const settled = createCheckoutRecord('freeze-race').then(
        (record) => record,
        (error: unknown) => error,
      );
      let waiting = false;
      for (let attempt = 0; attempt < 100 && !waiting; attempt += 1) {
        const locks = await pool.query<{ waiting: number }>(
          `SELECT count(*)::int AS waiting FROM pg_stat_activity
           WHERE wait_event_type = 'Lock' AND query LIKE '%FOR SHARE%'`,
        );
        waiting = (locks.rows[0]?.waiting ?? 0) > 0;
        if (!waiting)
          await new Promise((resolve) => {
            setTimeout(resolve, 20);
          });
      }
      expect(waiting).toBe(true);
      await blocker.query('COMMIT');
      expect(await settled).toMatchObject({ orderId: expect.any(String) });
    } finally {
      await blocker.query('ROLLBACK').catch(() => undefined);
      blocker.release();
    }
  });

  it('rejects cross-creator item references at the database boundary', async () => {
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    await expect(
      pool.query(
        `INSERT INTO commerce_order
          (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
           payment_status, fulfillment_status)
         VALUES ($1, $2, $3, $4, $5, 'pending', 'awaiting_reservation')`,
        [
          other.rows[0]!.id,
          projectId,
          snapshot.sellableItemId,
          snapshot.planVersionId,
          snapshot,
        ],
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it('stores only hashed purchase handles and encrypted provider URLs', async () => {
    const order = await createCheckoutRecord();
    await store.saveReservation({
      record: order,
      result: {
        status: 'reserved',
        reservationId: 'reservation-1',
        expiresAt: new Date(Date.now() + 60_000),
      },
      now: new Date(),
      audit: audit('reservation_created', 'reservation_attempt', order.orderId),
    });
    await store.saveProviderCheckout({
      record: order,
      providerSessionId: 'provider-session-1',
      checkoutUrlCiphertext: 'ciphertext',
      expiresAt: new Date(Date.now() + 30_000),
      now: new Date(),
      audit: audit(
        'provider_checkout_created',
        'checkout_session',
        order.checkoutSessionId,
      ),
    });
    const row = await pool.query<{
      handle_hash: string;
      nonce_ciphertext: string;
      checkout_ciphertext: string;
    }>(
      `SELECT handle.handle_hash, handle.nonce_ciphertext,
              session.provider_checkout_url_ciphertext AS checkout_ciphertext
       FROM purchase_handle AS handle
       JOIN checkout_session AS session ON session.order_id = handle.order_id
       WHERE handle.order_id = $1`,
      [order.orderId],
    );
    const secrets = await pool.query<{ creator_secret: string }>(
      `SELECT bearer_token_ciphertext AS creator_secret
       FROM creator_connection WHERE creator_id = $1`,
      [creatorId],
    );
    expect(JSON.stringify(secrets.rows[0])).not.toContain(
      'creator-secret-fixture',
    );
    expect(row.rows[0]?.handle_hash).toBe(order.purchaseHandleHash);
    expect(row.rows[0]?.nonce_ciphertext).toBe(
      order.purchaseHandleNonceCiphertext,
    );
    expect(row.rows[0]?.checkout_ciphertext).toBe('ciphertext');
  });

  it('rejects changed idempotency payloads and keeps provider checkout idempotent', async () => {
    const order = await createCheckoutRecord();
    const now = new Date();
    await store.saveProviderCheckout({
      record: order,
      providerSessionId: 'provider-session-stable',
      checkoutUrlCiphertext: 'ciphertext-stable',
      expiresAt: new Date(now.getTime() + 30_000),
      now,
      audit: audit(
        'provider_checkout_created',
        'checkout_session',
        order.checkoutSessionId,
      ),
    });
    await store.saveProviderCheckout({
      record: order,
      providerSessionId: 'provider-session-stable',
      checkoutUrlCiphertext: 'different-ciphertext',
      expiresAt: new Date(now.getTime() + 30_000),
      now,
      audit: audit(
        'provider_checkout_created',
        'checkout_session',
        order.checkoutSessionId,
      ),
    });
    const checkout = await store.findCheckout({
      creatorId,
      sellableItemId: snapshot.sellableItemId,
      idempotencyKeyHash: hash('checkout-key'),
    });
    expect(checkout?.providerCheckoutUrlCiphertext).toBe('ciphertext-stable');
    const unchanged = await store.beginCheckout({
      snapshot,
      idempotencyKeyHash: hash('checkout-key'),
      payloadHash: hash('different-payload'),
      purchaseHandleHash: hash('unused-handle'),
      purchaseHandleNonceCiphertext: 'unused',
      purchaseHandleKeyVersion: 'v1',
      providerIdempotencyKey: 'unused-provider-key',
      reservationAttemptKey: 'unused-reservation-key',
      recoveryEmail: null,
      now,
      audit: audit('checkout_started', 'order', snapshot.sellableItemId),
    });
    expect(unchanged.payloadHash).toBe(hash('checkout-payload'));
  });

  it('persists one replacement attempt and resolves explicit unavailability', async () => {
    const { order, now, payment } = await createPaidOrder('event-recovery');
    const createInput = {
      creatorId,
      orderId: order.orderId,
      now,
      attemptKey: 'replacement-attempt-key',
      confirmationKey: 'replacement-confirmation-key',
      audit: audit(
        'replacement_reservation_started',
        'reservation_attempt',
        order.orderId,
      ),
    };
    const [first, second] = await Promise.all([
      store.startReplacementReservation(createInput),
      store.startReplacementReservation({
        ...createInput,
        attemptKey: 'other-attempt-key',
        confirmationKey: 'other-confirmation-key',
      }),
    ]);
    expect(first.attemptKey).toBe(second.attemptKey);
    expect(first.confirmationKey).toBe(second.confirmationKey);
    expect(first).toMatchObject({ state: 'pending' });
    expect(second).toEqual(first);
    const { attemptKey, confirmationKey } = first;
    const persisted = await pool.query(
      `SELECT attempt_key, confirmation_key, state
       FROM reservation_attempt
       WHERE creator_id = $1 AND order_id = $2 AND kind = 'replacement'`,
      [creatorId, order.orderId],
    );
    expect(persisted.rows).toEqual([
      {
        attempt_key: attemptKey,
        confirmation_key: confirmationKey,
        state: 'pending',
      },
    ]);
    const due = await store.claimDueConfirmations(
      new Date(now.getTime() + 1),
      10,
    );
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({
      orderId: order.orderId,
      reservationId: 'reservation-original',
      replacement: {
        attemptKey,
        confirmationKey,
        state: 'pending',
      },
    });
    await store.markReplacementUnavailable({
      creatorId,
      orderId: order.orderId,
      now,
      attemptKey,
      confirmationKey,
      audit: audit(
        'replacement_reservation_unavailable',
        'reservation_attempt',
        order.orderId,
      ),
    });
    const alerts = await store.claimDueAlerts(new Date(now.getTime() + 1), 10);
    expect(alerts).toEqual([
      {
        creatorId,
        orderId: order.orderId,
        type: 'replacement_unavailable',
      },
    ]);
    const reservedOrder = await createPaidOrder('event-reserved-recovery');
    const reservedAttempt = await store.startReplacementReservation({
      creatorId,
      orderId: reservedOrder.order.orderId,
      now: reservedOrder.now,
      attemptKey: 'reserved-attempt-key',
      confirmationKey: 'reserved-confirmation-key',
      audit: audit(
        'replacement_reservation_started',
        'reservation_attempt',
        reservedOrder.order.orderId,
      ),
    });
    await store.saveReplacementReservation({
      creatorId,
      orderId: reservedOrder.order.orderId,
      now: reservedOrder.now,
      attemptKey: reservedAttempt.attemptKey,
      confirmationKey: reservedAttempt.confirmationKey,
      result: {
        status: 'reserved',
        reservationId: 'reservation-replacement',
        expiresAt: new Date(reservedOrder.now.getTime() + 120_000),
      },
      audit: audit(
        'replacement_reservation_created',
        'reservation_attempt',
        reservedOrder.order.orderId,
      ),
    });
    const reserved = await store.claimDueConfirmations(
      new Date(reservedOrder.now.getTime() + 10_000),
      10,
    );
    expect(reserved[0]).toMatchObject({
      orderId: reservedOrder.order.orderId,
      reservationId: 'reservation-replacement',
      confirmationKey: 'reserved-confirmation-key',
      replacement: {
        state: 'reserved',
        reservationId: 'reservation-replacement',
      },
    });
    const transition = await store.startReplacementReservation({
      creatorId,
      orderId: reservedOrder.order.orderId,
      now: reservedOrder.now,
      attemptKey: 'different-key',
      confirmationKey: 'different-confirm',
      audit: audit(
        'replacement_reservation_started',
        'reservation_attempt',
        reservedOrder.order.orderId,
      ),
    });
    expect(transition).toMatchObject({
      attemptKey: reservedAttempt.attemptKey,
      confirmationKey: reservedAttempt.confirmationKey,
      state: 'reserved',
    });
    const state = await pool.query<{
      fulfillment_status: string;
      next_attempt: Date | null;
      claim_count: number;
    }>(
      `SELECT fulfillment_status, confirmation_next_attempt_at AS next_attempt,
         (SELECT count(*)::int FROM claim_code WHERE order_id = commerce_order.id) AS claim_count
       FROM commerce_order WHERE id = $1`,
      [order.orderId],
    );
    expect(state.rows[0]).toEqual({
      fulfillment_status: 'resolution_required',
      next_attempt: null,
      claim_count: 0,
    });
    await expect(
      store.startReplacementReservation({
        ...createInput,
        attemptKey: 'third',
        confirmationKey: 'third-confirm',
      }),
    ).rejects.toThrow('order is not pending confirmation');
    await expect(
      store.startReplacementReservation({
        creatorId,
        orderId: reservedOrder.order.orderId,
        now: reservedOrder.now,
        attemptKey: 'third-reserved',
        confirmationKey: 'third-reserved-confirm',
        audit: audit(
          'replacement_reservation_started',
          'reservation_attempt',
          reservedOrder.order.orderId,
        ),
      }),
    ).resolves.toMatchObject({ state: 'reserved' });
    expect(payment.confirmationKey).toBe(`confirm:${order.orderId}`);
  });

  it('queues one confirmation alert and marks its delivery', async () => {
    const { order, now } = await createPaidOrder('event-alerts');
    const deadline = new Date(now.getTime() + 16 * 60_000);
    const failure = await store.recordConfirmationFailure({
      creatorId,
      orderId: order.orderId,
      now: deadline,
      error: 'creator timed out',
    });
    expect(failure.alert).toBe(true);
    const repeat = await store.recordConfirmationFailure({
      creatorId,
      orderId: order.orderId,
      now: new Date(now.getTime() + 17 * 60_000),
      error: 'creator timed out',
    });
    expect(repeat.alert).toBe(false);

    const due = await store.claimDueAlerts(deadline, 10);
    expect(due).toEqual([
      { creatorId, orderId: order.orderId, type: 'confirmation_pending' },
    ]);
    await store.markAlertDelivered({ ...due[0]!, now: deadline });
    expect(
      await store.claimDueAlerts(new Date(now.getTime() + 60 * 60_000), 10),
    ).toEqual([]);

    const counted = await pool.query<{ alerts: number }>(
      'SELECT count(*)::int AS alerts FROM commerce_alert WHERE order_id = $1',
      [order.orderId],
    );
    expect(counted.rows[0]?.alerts).toBe(1);
  });

  it('alerts once at fifteen minutes after payment and keeps retrying without a claim', async () => {
    const { order, now } = await createPaidOrder('event-alert-window');
    const minute = 60_000;
    const early = await store.recordConfirmationFailure({
      creatorId,
      orderId: order.orderId,
      now: new Date(now.getTime() + 15 * minute - 1),
      error: 'creator timed out',
    });
    expect(early.alert).toBe(false);

    const atWindow = new Date(now.getTime() + 15 * minute);
    const alerted = await store.recordConfirmationFailure({
      creatorId,
      orderId: order.orderId,
      now: atWindow,
      error: 'creator timed out',
    });
    expect(alerted.alert).toBe(true);

    const retry = await store.claimDueConfirmations(
      new Date(atWindow.getTime() + 60 * minute),
      10,
    );
    expect(retry).toEqual([
      expect.objectContaining({
        orderId: order.orderId,
        reservationId: 'reservation-original',
      }),
    ]);

    const state = await pool.query<{
      payment_status: string;
      fulfillment_status: string;
      alerts: number;
      claims: number;
    }>(
      `SELECT payment_status, fulfillment_status,
         (SELECT count(*)::int FROM commerce_alert WHERE order_id = $1) AS alerts,
         (SELECT count(*)::int FROM claim_code WHERE order_id = $1) AS claims
       FROM commerce_order WHERE id = $1`,
      [order.orderId],
    );
    expect(state.rows[0]).toMatchObject({
      payment_status: 'paid',
      fulfillment_status: 'pending_confirmation',
      alerts: 1,
      claims: 0,
    });
  });

  it('queues one alert when a confirmation requires resolution', async () => {
    const { order, now } = await createPaidOrder('event-resolution-alert');
    await store.setResolutionRequired({
      creatorId,
      orderId: order.orderId,
      now,
      reason: 'replacement confirmation rejected',
      audit: audit('resolution_required', 'order', order.orderId),
    });
    const due = await store.claimDueAlerts(now, 10);
    expect(due).toEqual([
      { creatorId, orderId: order.orderId, type: 'resolution_required' },
    ]);
  });

  it('records one paid notice, consumed fulfillment, and one claim atomically', async () => {
    const keyed = await createKeyedOrder('paid-concurrent', 'paid-key');
    const now = new Date();
    const notices = await Promise.all(
      Array.from({ length: 10 }, () =>
        paidNotice(
          { orderId: keyed.order.orderId, checkoutKey: 'paid-key', now },
          keyed.paymentOrder,
        ),
      ),
    );
    const first = notices.find((result) => result.outcome === 'paid');
    expect(first).toBeDefined();
    expect(first).toMatchObject({
      outcome: 'paid',
      confirmationKey: `confirm:${keyed.order.orderId}`,
    });
    expect(
      notices.filter((result) => result.outcome === 'duplicate'),
    ).toHaveLength(9);
    const wrongAmount = await paidNotice(
      {
        orderId: keyed.order.orderId,
        checkoutKey: 'paid-key',
        amountMinor: 501,
        now,
      },
      keyed.paymentOrder,
    );
    expect(wrongAmount).toMatchObject({ outcome: 'duplicate' });
    const wrongCurrency = await paidNotice(
      {
        orderId: keyed.order.orderId,
        checkoutKey: 'paid-key',
        currency: 'EUR',
        now,
      },
      keyed.paymentOrder,
    );
    expect(wrongCurrency).toMatchObject({ outcome: 'duplicate' });
    const stillPaid = await pool.query<{
      payment_status: string;
      paid_amount_minor: string;
      paid_currency: string;
    }>(
      `SELECT payment_status, paid_amount_minor, paid_currency
       FROM commerce_order WHERE id = $1`,
      [keyed.order.orderId],
    );
    expect(stillPaid.rows[0]).toEqual({
      payment_status: 'paid',
      paid_amount_minor: '500',
      paid_currency: 'USD',
    });
    const code = 'claim-code';
    const fulfillmentInput = {
      creatorId,
      orderId: keyed.order.orderId,
      reservationId: keyed.reservationId,
      confirmationKey: first!.confirmationKey,
      codeHash: hash(code),
      codeCiphertext: `encrypted:${code}`,
      now,
      audit: audit('reservation_consumed', 'order', keyed.order.orderId),
    };
    await store.completeFulfillment(fulfillmentInput);
    await store.completeFulfillment({
      ...fulfillmentInput,
      codeHash: hash('duplicate-code'),
    });
    const rows = await pool.query<{
      payment_status: string;
      fulfillment_status: string;
      claim_count: number;
    }>(
      `SELECT payment_status, fulfillment_status,
              (SELECT count(*)::int FROM claim_code WHERE order_id = commerce_order.id) AS claim_count
       FROM commerce_order WHERE id = $1`,
      [keyed.order.orderId],
    );
    expect(rows.rows).toEqual([
      {
        payment_status: 'paid',
        fulfillment_status: 'fulfilled',
        claim_count: 1,
      },
    ]);
  });

  it('issues one claim when the same paid notice arrives three times', async () => {
    const keyed = await createKeyedOrder('three-notices', 'three-key');
    const now = new Date();
    const deliveries: { outcome: string; confirmationKey?: string }[] = [];
    for (let delivery = 0; delivery < 3; delivery += 1)
      deliveries.push(
        await paidNotice(
          {
            orderId: keyed.order.orderId,
            checkoutKey: 'three-key',
            now,
          },
          keyed.paymentOrder,
        ),
      );
    expect(deliveries.map((result) => result.outcome)).toEqual([
      'paid',
      'duplicate',
      'duplicate',
    ]);
    await store.completeFulfillment({
      creatorId,
      orderId: keyed.order.orderId,
      reservationId: keyed.reservationId,
      confirmationKey: deliveries[0]!.confirmationKey!,
      codeHash: hash('claim-code-three'),
      codeCiphertext: 'encrypted:claim-code-three',
      now,
      audit: audit('reservation_consumed', 'order', keyed.order.orderId),
    });
    const rows = await pool.query<{
      orders: number;
      claim_codes: number;
      reservations: number;
      payment_status: string;
      fulfillment_status: string;
    }>(
      `SELECT (SELECT count(*)::int FROM commerce_order WHERE creator_id = $1) AS orders,
              (SELECT count(*)::int FROM claim_code WHERE order_id = $2) AS claim_codes,
              (SELECT count(*)::int FROM reservation_attempt
                 WHERE order_id = $2 AND reservation_id = $3) AS reservations,
              (SELECT payment_status FROM commerce_order WHERE id = $2) AS payment_status,
              (SELECT fulfillment_status FROM commerce_order WHERE id = $2) AS fulfillment_status`,
      [creatorId, keyed.order.orderId, keyed.reservationId],
    );
    expect(rows.rows).toEqual([
      {
        orders: 1,
        claim_codes: 1,
        reservations: 1,
        payment_status: 'paid',
        fulfillment_status: 'fulfilled',
      },
    ]);
  });

  it('refuses fulfillment after the order requires resolution', async () => {
    const { order, now, payment } = await createPaidOrder(
      'event-resolution-fulfillment',
    );
    await store.setResolutionRequired({
      creatorId,
      orderId: order.orderId,
      now,
      reason: 'replacement confirmation rejected',
      audit: audit('resolution_required', 'order', order.orderId),
    });

    await expect(
      store.completeFulfillment({
        creatorId,
        orderId: order.orderId,
        reservationId: 'reservation-original',
        confirmationKey: payment.confirmationKey,
        codeHash: hash('late-code'),
        codeCiphertext: 'encrypted:late-code',
        now,
        audit: audit('reservation_consumed', 'order', order.orderId),
      }),
    ).rejects.toThrow('order requires creator resolution');

    const rows = await pool.query<{ claim_count: number }>(
      `SELECT (SELECT count(*)::int FROM claim_code WHERE order_id = $1) AS claim_count`,
      [order.orderId],
    );
    expect(rows.rows[0]?.claim_count).toBe(0);
  });

  it('redeems a claim into one entitlement and hides the code afterwards', async () => {
    const { order } = await createClaimedOrder('event-redeem', 'claim-code');
    const now = new Date();
    expect(
      await store.getPurchaseStatus(order.purchaseHandleHash, now),
    ).toMatchObject({ claimCodeCiphertext: 'encrypted:claim-code' });

    const result = await store.redeemClaim({
      codeHash: hash('claim-code'),
      clientHash: hash('203.0.113.5'),
      accessSecretHash: hash('secret-1'),
      accessSecretCiphertext: 'cipher:secret-1',
      now,
      audit: redemptionAudit('claim-code', '203.0.113.5'),
    });
    expect(result).toEqual({
      status: 'redeemed',
      claimId: expect.any(String),
      orderId: order.orderId,
      entitlementId: expect.any(String),
      expiresAt: new Date(now.getTime() + 86_400_000),
      serviceUrl: null,
    });

    const entitlement = await pool.query(
      `SELECT creator_id, order_id, plan_version_id, quota, expires_at,
              access_secret_hash, access_secret_ciphertext, created_at
       FROM entitlement WHERE order_id = $1`,
      [order.orderId],
    );
    expect(entitlement.rows).toEqual([
      {
        creator_id: creatorId,
        order_id: order.orderId,
        plan_version_id: snapshot.planVersionId,
        quota: '100',
        expires_at: new Date(now.getTime() + 86_400_000),
        access_secret_hash: hash('secret-1'),
        access_secret_ciphertext: 'cipher:secret-1',
        created_at: now,
      },
    ]);
    expect(
      await store.getPurchaseStatus(order.purchaseHandleHash, now),
    ).toMatchObject({ claimCodeCiphertext: null });

    const attempts = await pool.query(
      'SELECT creator_id, outcome FROM claim_attempt',
    );
    expect(attempts.rows).toEqual([
      { creator_id: creatorId, outcome: 'success' },
    ]);
    const audits = await pool.query(
      `SELECT entity_type, action, actor_type, actor_id, before_state,
              after_state, occurred_at
       FROM audit_log WHERE action IN ($1, $2) ORDER BY id`,
      ['claim_redeemed', 'entitlement_created'],
    );
    expect(audits.rows).toMatchObject([
      {
        entity_type: 'claim',
        action: 'claim_redeemed',
        actor_type: 'buyer',
        actor_id: hash('203.0.113.5'),
        before_state: { redeemedAt: null },
        after_state: { redeemedAt: now.toISOString() },
        occurred_at: now,
      },
      {
        entity_type: 'entitlement',
        action: 'entitlement_created',
        actor_type: 'buyer',
        actor_id: hash('203.0.113.5'),
        before_state: {},
        after_state: { state: 'active' },
        occurred_at: now,
      },
    ]);
  });

  it('previews an unredeemed claim from its order snapshot and refuses after redemption', async () => {
    await createClaimedOrder('event-preview', 'preview-code');
    await pool.query(
      `UPDATE sellable_item SET published_at = NULL,
              display_metadata = '{"name":"Changed"}' WHERE id = $1`,
      [snapshot.sellableItemId],
    );
    await pool.query(`UPDATE project SET stage = 'archived' WHERE id = $1`, [
      projectId,
    ]);
    expect(
      await store.findClaimPreview({ codeHash: hash('preview-code') }),
    ).toEqual({
      itemName: 'Starter',
      itemDescription: '',
      itemImageUrl: '',
      priceMinor: 500,
      currency: 'USD',
      quota: 100,
      quotaUnit: 'credits',
      validitySeconds: 86400,
      sellerName: 'Default',
      endpointUrl: 'https://creator.example/api',
      createdAt: expect.any(Date),
    });
    expect(
      await store.findClaimPreview({ codeHash: hash('missing-code') }),
    ).toBeNull();

    const now = new Date();
    expect(
      (
        await store.redeemClaim({
          codeHash: hash('preview-code'),
          clientHash: hash('203.0.113.5'),
          accessSecretHash: hash('secret-1'),
          accessSecretCiphertext: 'cipher:secret-1',
          now,
          audit: redemptionAudit('preview-code', '203.0.113.5'),
        })
      ).status,
    ).toBe('redeemed');
    expect(
      await store.findClaimPreview({ codeHash: hash('preview-code') }),
    ).toBeNull();
  });

  it('refuses a second redemption and keeps one entitlement', async () => {
    const { order } = await createClaimedOrder('event-twice', 'claim-code');
    const now = new Date();
    const input = {
      codeHash: hash('claim-code'),
      clientHash: hash('203.0.113.5'),
      accessSecretHash: hash('secret-1'),
      accessSecretCiphertext: 'cipher:secret-1',
      now,
      audit: redemptionAudit('claim-code', '203.0.113.5'),
    };
    expect((await store.redeemClaim(input)).status).toBe('redeemed');
    expect(
      await store.redeemClaim({
        ...input,
        now: new Date(now.getTime() + 1_000),
      }),
    ).toEqual({ status: 'already_redeemed' });
    const entitlements = await pool.query(
      'SELECT count(*)::int AS count FROM entitlement WHERE order_id = $1',
      [order.orderId],
    );
    expect(entitlements.rows).toEqual([{ count: 1 }]);
  });

  it('creates exactly one entitlement under concurrent redemption', async () => {
    const { order } = await createClaimedOrder(
      'event-concurrent',
      'claim-code',
    );
    const now = new Date();
    const results = await Promise.all(
      Array.from({ length: 50 }, (_, index) =>
        store.redeemClaim({
          codeHash: hash('claim-code'),
          clientHash: hash(`client-${index}`),
          accessSecretHash: hash(`secret-${index}`),
          accessSecretCiphertext: 'cipher:secret-1',
          now,
          audit: redemptionAudit('claim-code', `client-${index}`),
        }),
      ),
    );
    expect(
      results.filter((result) => result.status === 'redeemed'),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === 'already_redeemed'),
    ).toHaveLength(49);
    const entitlements = await pool.query(
      'SELECT count(*)::int AS count FROM entitlement WHERE order_id = $1',
      [order.orderId],
    );
    expect(entitlements.rows).toEqual([{ count: 1 }]);
  });

  it('locks a claim code value after ten failed attempts', async () => {
    const now = new Date();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const result = await store.redeemClaim({
        codeHash: hash('wrong-code'),
        clientHash: hash(`client-${attempt}`),
        accessSecretHash: hash('secret-1'),
        accessSecretCiphertext: 'cipher:secret-1',
        now,
        audit: redemptionAudit('wrong-code', `client-${attempt}`),
      });
      expect(result).toEqual({ status: 'not_found' });
    }
    expect(
      await store.redeemClaim({
        codeHash: hash('wrong-code'),
        clientHash: hash('client-final'),
        accessSecretHash: hash('secret-1'),
        accessSecretCiphertext: 'cipher:secret-1',
        now,
        audit: redemptionAudit('wrong-code', 'client-final'),
      }),
    ).toEqual({ status: 'locked' });
  });

  it('rate-limits an address that keeps trying', async () => {
    const now = new Date();
    for (let attempt = 0; attempt < claimClientAttemptLimit; attempt += 1) {
      const result = await store.redeemClaim({
        codeHash: hash(`guess-${attempt}`),
        clientHash: hash('198.51.100.7'),
        accessSecretHash: hash('secret-1'),
        accessSecretCiphertext: 'cipher:secret-1',
        now,
        audit: redemptionAudit(`guess-${attempt}`, '198.51.100.7'),
      });
      expect(result).toEqual({ status: 'not_found' });
    }
    expect(
      await store.redeemClaim({
        codeHash: hash('guess-final'),
        clientHash: hash('198.51.100.7'),
        accessSecretHash: hash('secret-1'),
        accessSecretCiphertext: 'cipher:secret-1',
        now,
        audit: redemptionAudit('guess-final', '198.51.100.7'),
      }),
    ).toEqual({ status: 'rate_limited' });
  });

  it('stores the recovery email encrypted and finds unpaid-free orders by hash', async () => {
    const now = new Date();
    const emailHash = hash('buyer@example.com');
    const paid = await createPaidOrder('recovery-checkout', {
      ciphertext: 'cipher:buyer@example.com',
      hash: emailHash,
      deleteAt: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
    });
    const order = paid.order;
    await createCheckoutRecord('recovery-unpaid', {
      ciphertext: 'cipher:buyer@example.com',
      hash: emailHash,
      deleteAt: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
    });
    const stored = await pool.query(
      `SELECT recovery_email_ciphertext, recovery_email_hash,
              recovery_email_delete_at
       FROM commerce_order WHERE id = $1`,
      [order.orderId],
    );
    expect(stored.rows[0]).toMatchObject({
      recovery_email_ciphertext: 'cipher:buyer@example.com',
      recovery_email_hash: emailHash,
    });
    expect(
      await store.findRecoverableOrders({
        emailHash,
        since: new Date(now.getTime() - 30 * 24 * 60 * 60_000),
        now,
      }),
    ).toEqual([
      {
        orderId: order.orderId,
        itemSlug: 'item-one',
        purchasedAt: expect.any(Date),
      },
    ]);
    expect(
      await store.findRecoverableOrders({
        emailHash: hash('other@example.com'),
        since: new Date(now.getTime() - 30 * 24 * 60 * 60_000),
        now,
      }),
    ).toEqual([]);
    expect(await store.getRecoveryEmail(creatorId, order.orderId)).toBe(
      'cipher:buyer@example.com',
    );
    await store.markClaimDelivered(creatorId, order.orderId, now);
    const session = await pool.query<{ claim_delivered_at: Date | null }>(
      'SELECT claim_delivered_at FROM checkout_session WHERE order_id = $1',
      [order.orderId],
    );
    expect(session.rows[0]?.claim_delivered_at).toEqual(now);
  });

  it('consumes a recovery code once and limits wrong attempts', async () => {
    const now = new Date();
    const emailHash = hash('buyer@example.com');
    await store.createRecoveryChallenge({
      emailHash,
      codeHash: hash('123456'),
      clientHash: hash('203.0.113.5'),
      expiresAt: new Date(now.getTime() + 15 * 60_000),
      now,
    });
    const input = {
      emailHash,
      codeHash: hash('123456'),
      clientHash: hash('203.0.113.5'),
      now,
      session: {
        tokenHash: hash('session-token'),
        orderIds: ['00000000-0000-0000-0000-000000000001'],
        expiresAt: new Date(now.getTime() + 10 * 60_000),
      },
    };
    expect(await store.consumeRecoveryChallenge(input)).toBe('ok');
    expect(await store.consumeRecoveryChallenge(input)).toBe('invalid');
    expect(
      (
        await pool.query<{ sessions: number }>(
          'SELECT count(*)::int AS sessions FROM recovery_session',
        )
      ).rows[0]?.sessions,
    ).toBe(1);

    await store.createRecoveryChallenge({
      emailHash,
      codeHash: hash('654321'),
      clientHash: hash('203.0.113.5'),
      expiresAt: new Date(now.getTime() + 15 * 60_000),
      now: new Date(now.getTime() + 1_000),
    });
    const wrong = {
      emailHash,
      codeHash: hash('000000'),
      clientHash: hash('203.0.113.5'),
      now,
      session: input.session,
    };
    for (let attempt = 0; attempt < recoveryCodeAttemptLimit; attempt += 1)
      expect(await store.consumeRecoveryChallenge(wrong)).toBe('invalid');
    expect(
      await store.consumeRecoveryChallenge({
        ...wrong,
        codeHash: hash('654321'),
      }),
    ).toBe('attempts_exceeded');
    expect(
      await store.consumeRecoveryChallenge({
        ...wrong,
        emailHash: hash('nobody@example.com'),
      }),
    ).toBe('missing');
  });

  it('expires a recovery code after fifteen minutes', async () => {
    const now = new Date();
    const emailHash = hash('buyer@example.com');
    await store.createRecoveryChallenge({
      emailHash,
      codeHash: hash('123456'),
      clientHash: hash('203.0.113.5'),
      expiresAt: new Date(now.getTime() + 15 * 60_000),
      now,
    });
    expect(
      await store.consumeRecoveryChallenge({
        emailHash,
        codeHash: hash('123456'),
        clientHash: hash('203.0.113.5'),
        now: new Date(now.getTime() + 15 * 60_000),
        session: {
          tokenHash: hash('expired-session'),
          orderIds: ['00000000-0000-0000-0000-000000000001'],
          expiresAt: new Date(now.getTime() + 25 * 60_000),
        },
      }),
    ).toBe('expired');
    expect(
      (
        await pool.query<{ sessions: number }>(
          'SELECT count(*)::int AS sessions FROM recovery_session',
        )
      ).rows[0]?.sessions,
    ).toBe(0);
  });

  it('binds a recovery session to the captured orders and issues a fresh handle', async () => {
    const now = new Date();
    const order = await createCheckoutRecord('session-checkout', {
      ciphertext: 'cipher:buyer@example.com',
      hash: hash('buyer@example.com'),
      deleteAt: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
    });
    await store.createRecoverySession({
      tokenHash: hash('session-token'),
      emailHash: hash('buyer@example.com'),
      orderIds: [order.orderId],
      expiresAt: new Date(now.getTime() + 10 * 60_000),
      now,
    });
    expect(
      await store.findRecoverySession({
        tokenHash: hash('session-token'),
        now,
      }),
    ).toEqual({
      emailHash: hash('buyer@example.com'),
      orderIds: [order.orderId],
    });
    expect(
      await store.findRecoverySession({
        tokenHash: hash('session-token'),
        now: new Date(now.getTime() + 10 * 60_000),
      }),
    ).toBeNull();
    expect(
      await store.getRecoveryOrders({ orderIds: [order.orderId], now }),
    ).toEqual([
      {
        orderId: order.orderId,
        itemSlug: 'item-one',
        purchasedAt: expect.any(Date),
      },
    ]);

    await expect(
      store.issueReplacementHandle({
        orderId: order.orderId,
        handleHash: hash('replacement-handle'),
        nonceCiphertext: 'cipher:replacement-nonce',
        keyVersion: 'v1',
        expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
        now,
        audit: audit('purchase_handle_issued', 'order', order.orderId),
      }),
    ).resolves.toBe('ok');
    expect(
      await store.getPurchaseStatus(hash('replacement-handle'), now),
    ).toMatchObject({ paymentStatus: 'pending' });
    expect(
      await store.getPurchaseStatus(order.purchaseHandleHash, now),
    ).toBeNull();
    expect(
      await store.getRecoveryOrders({
        orderIds: [order.orderId],
        now,
      }),
    ).toHaveLength(1);
  });

  it('writes one audit row when the same replacement handle is issued twice', async () => {
    const { order, now } = await createPaidOrder('event-replace-audit');
    const input = {
      orderId: order.orderId,
      handleHash: hash('replacement-handle'),
      nonceCiphertext: 'cipher:replacement-nonce',
      keyVersion: 'v1',
      expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
      now,
      audit: audit('purchase_handle_issued', 'order', order.orderId),
    };
    expect(await store.issueReplacementHandle(input)).toBe('ok');
    expect(await store.issueReplacementHandle(input)).toBe('ok');
    const rows = await pool.query<{ rows: number }>(
      `SELECT count(*)::int AS rows FROM audit_log
       WHERE entity_id = $1 AND action = 'purchase_handle_issued'`,
      [order.orderId],
    );
    expect(rows.rows[0]?.rows).toBe(1);
  });

  it('returns the service URL and encrypted access secret with an active purchase', async () => {
    const { order, now } = await createClaimedOrder(
      'event-service-url',
      'claim-code',
    );
    await pool.query(
      `UPDATE commerce_order
       SET snapshot = jsonb_set(snapshot, '{offerServiceUrl}',
         to_jsonb($2::text))
       WHERE creator_id = $1 AND id = $3`,
      [creatorId, 'https://creator.example/use', order.orderId],
    );
    const redeemed = await store.redeemClaim({
      codeHash: hash('claim-code'),
      clientHash: hash('203.0.113.5'),
      accessSecretHash: hash('secret-1'),
      accessSecretCiphertext: 'cipher:secret-1',
      now,
      audit: redemptionAudit('claim-code', '203.0.113.5'),
    });
    expect(redeemed).toMatchObject({
      status: 'redeemed',
      serviceUrl: 'https://creator.example/use',
    });
    expect(
      await store.getPurchaseStatus(order.purchaseHandleHash, now),
    ).toMatchObject({
      serviceUrl: 'https://creator.example/use',
      entitlement: {
        expiresAt: new Date(now.getTime() + 86_400_000),
        revokedAt: null,
        accessSecretCiphertext: 'cipher:secret-1',
      },
    });
  });

  it('reissues a replacement handle while the redeemed entitlement is active', async () => {
    const { order, now } = await createClaimedOrder(
      'event-replace-redeemed',
      'claim-code',
    );
    expect(
      (
        await store.redeemClaim({
          codeHash: hash('claim-code'),
          clientHash: hash('203.0.113.5'),
          accessSecretHash: hash('secret-1'),
          accessSecretCiphertext: 'cipher:secret-1',
          now,
          audit: redemptionAudit('claim-code', '203.0.113.5'),
        })
      ).status,
    ).toBe('redeemed');

    await expect(
      store.issueReplacementHandle({
        orderId: order.orderId,
        handleHash: hash('replacement-handle'),
        nonceCiphertext: 'cipher:replacement-nonce',
        keyVersion: 'v1',
        expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
        now,
        audit: audit('purchase_handle_issued', 'order', order.orderId),
      }),
    ).resolves.toBe('ok');
    expect(
      await store.getPurchaseStatus(hash('replacement-handle'), now),
    ).toMatchObject({ claimCodeCiphertext: null, redeemedAt: now });
    expect(
      await store.getPurchaseStatus(order.purchaseHandleHash, now),
    ).toBeNull();
  });

  it('refuses a replacement handle after the entitlement is revoked or expired', async () => {
    const { order, now } = await createClaimedOrder(
      'event-replace-ended',
      'claim-code',
    );
    expect(
      (
        await store.redeemClaim({
          codeHash: hash('claim-code'),
          clientHash: hash('203.0.113.5'),
          accessSecretHash: hash('secret-1'),
          accessSecretCiphertext: 'cipher:secret-1',
          now,
          audit: redemptionAudit('claim-code', '203.0.113.5'),
        })
      ).status,
    ).toBe('redeemed');
    await pool.query(
      `UPDATE entitlement SET revoked_at = $2 WHERE order_id = $1`,
      [order.orderId, now],
    );
    await expect(
      store.issueReplacementHandle({
        orderId: order.orderId,
        handleHash: hash('replacement-handle'),
        nonceCiphertext: 'cipher:replacement-nonce',
        keyVersion: 'v1',
        expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
        now,
        audit: audit('purchase_handle_issued', 'order', order.orderId),
      }),
    ).resolves.toBe('claim_not_redeemable');
    await pool.query(
      `UPDATE entitlement SET revoked_at = NULL, expires_at = $2 WHERE order_id = $1`,
      [order.orderId, new Date(now.getTime() - 1_000)],
    );
    await expect(
      store.issueReplacementHandle({
        orderId: order.orderId,
        handleHash: hash('replacement-handle'),
        nonceCiphertext: 'cipher:replacement-nonce',
        keyVersion: 'v1',
        expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
        now,
        audit: audit('purchase_handle_issued', 'order', order.orderId),
      }),
    ).resolves.toBe('claim_not_redeemable');
  });

  it('purges recovery email and expired recovery state at the deadline', async () => {
    const now = new Date();
    const emailHash = hash('buyer@example.com');
    const order = await createCheckoutRecord('purge-checkout', {
      ciphertext: 'cipher:buyer@example.com',
      hash: emailHash,
      deleteAt: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
    });
    await store.createRecoveryChallenge({
      emailHash,
      codeHash: hash('123456'),
      clientHash: hash('203.0.113.5'),
      expiresAt: new Date(now.getTime() + 15 * 60_000),
      now,
    });
    await store.createRecoverySession({
      tokenHash: hash('session-token'),
      emailHash,
      orderIds: [order.orderId],
      expiresAt: new Date(now.getTime() + 10 * 60_000),
      now,
    });
    const afterDeadline = new Date(now.getTime() + 31 * 24 * 60 * 60_000);
    await store.purgeRecoveryData(afterDeadline);

    const stored = await pool.query(
      `SELECT recovery_email_ciphertext, recovery_email_hash,
              recovery_email_delete_at
       FROM commerce_order WHERE id = $1`,
      [order.orderId],
    );
    expect(stored.rows[0]).toEqual({
      recovery_email_ciphertext: null,
      recovery_email_hash: null,
      recovery_email_delete_at: null,
    });
    expect(
      await store.findRecoverableOrders({
        emailHash,
        since: new Date(afterDeadline.getTime() - 30 * 24 * 60 * 60_000),
        now: afterDeadline,
      }),
    ).toEqual([]);
    expect(
      await store.findRecoverySession({
        tokenHash: hash('session-token'),
        now: afterDeadline,
      }),
    ).toBeNull();
    expect(
      await store.consumeRecoveryChallenge({
        emailHash,
        codeHash: hash('123456'),
        clientHash: hash('203.0.113.5'),
        now: afterDeadline,
        session: {
          tokenHash: hash('purged-session'),
          orderIds: ['00000000-0000-0000-0000-000000000001'],
          expiresAt: new Date(afterDeadline.getTime() + 10 * 60_000),
        },
      }),
    ).toBe('missing');
  });

  it('applies an item coupon once and snapshots the discount', async () => {
    await pool.query(
      `INSERT INTO coupon
        (creator_id, sellable_item_id, code, normalized_code, discount_type,
         percent, provider_discount_ref)
       VALUES ($1, $2, 'SAVE20', 'SAVE20', 'percent', 20, 'provider-coupon-1')`,
      [creatorId, snapshot.sellableItemId],
    );

    const order = await createCheckoutRecord('coupon-key', null, 'save20');
    const saved = await pool.query<{ snapshot: PurchaseSnapshot }>(
      'SELECT snapshot FROM commerce_order WHERE id = $1',
      [order.orderId],
    );
    expect(saved.rows[0]?.snapshot).toMatchObject({
      originalPriceMinor: 500,
      discountMinor: 100,
      priceMinor: 400,
      providerDiscountRef: 'provider-coupon-1',
      couponCode: 'SAVE20',
    });
    const uses = await pool.query<{
      state: string;
      discount_minor: string;
      final_price_minor: string;
    }>(
      `SELECT state, discount_minor, final_price_minor
       FROM coupon_redemption WHERE order_id = $1`,
      [order.orderId],
    );
    expect(uses.rows).toEqual([
      {
        state: 'reserved',
        discount_minor: '100',
        final_price_minor: '400',
      },
    ]);
    const coupon = await pool.query<{
      reserved_count: number;
      redeemed_count: number;
    }>(
      'SELECT reserved_count, redeemed_count FROM coupon WHERE normalized_code = $1',
      ['SAVE20'],
    );
    expect(coupon.rows[0]).toEqual({ reserved_count: 1, redeemed_count: 0 });
  });

  it('lets exactly one of two concurrent checkouts take the last coupon use', async () => {
    await pool.query(
      `INSERT INTO coupon
        (creator_id, sellable_item_id, code, normalized_code, discount_type,
         percent, max_redemptions, provider_discount_ref)
       VALUES ($1, $2, 'LAST', 'LAST', 'percent', 10, 1, 'provider-coupon-last')`,
      [creatorId, snapshot.sellableItemId],
    );

    const results = await Promise.allSettled([
      createCheckoutRecord('coupon-race-a', null, 'LAST'),
      createCheckoutRecord('coupon-race-b', null, 'LAST'),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const refused = results.find((result) => result.status === 'rejected');
    expect(refused).toMatchObject({
      status: 'rejected',
      reason: { code: 'invalid_request', message: 'coupon is not valid' },
    });
    const orders = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM commerce_order
       WHERE creator_id = $1 AND sellable_item_id = $2`,
      [creatorId, snapshot.sellableItemId],
    );
    expect(orders.rows[0]?.count).toBe(1);
    const coupon = await pool.query<{ reserved_count: number }>(
      'SELECT reserved_count FROM coupon WHERE normalized_code = $1',
      ['LAST'],
    );
    expect(coupon.rows[0]?.reserved_count).toBe(1);
  });

  it('refuses an expired coupon before creating an order', async () => {
    await pool.query(
      `INSERT INTO coupon
        (creator_id, sellable_item_id, code, normalized_code, discount_type,
         percent, ends_at, provider_discount_ref)
       VALUES ($1, $2, 'OLD', 'OLD', 'percent', 10, now() - interval '1 hour',
         'provider-coupon-old')`,
      [creatorId, snapshot.sellableItemId],
    );

    await expect(
      createCheckoutRecord('coupon-expired', null, 'OLD'),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'coupon is not valid',
    });
    const orders = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM commerce_order
       WHERE creator_id = $1 AND sellable_item_id = $2`,
      [creatorId, snapshot.sellableItemId],
    );
    expect(orders.rows[0]?.count).toBe(0);
  });

  it('records a differing paid amount and currency and still issues one claim', async () => {
    const keyed = await createKeyedOrder('differing-amount', 'differing-key');
    const now = new Date();
    const result = await paidNotice(
      {
        orderId: keyed.order.orderId,
        checkoutKey: 'differing-key',
        amountMinor: 4500,
        currency: 'EUR',
        now,
      },
      keyed.paymentOrder,
    );
    expect(result.outcome).toBe('paid');
    const stored = await pool.query<{
      payment_status: string;
      fulfillment_status: string;
      paid_amount_minor: string;
      paid_currency: string;
      price_minor: string;
      currency: string;
    }>(
      `SELECT payment_status, fulfillment_status, paid_amount_minor,
              paid_currency, snapshot->>'priceMinor' AS price_minor,
              snapshot->>'currency' AS currency
       FROM commerce_order WHERE id = $1`,
      [keyed.order.orderId],
    );
    expect(stored.rows[0]).toEqual({
      payment_status: 'paid',
      fulfillment_status: 'pending_confirmation',
      paid_amount_minor: '4500',
      paid_currency: 'EUR',
      price_minor: '500',
      currency: 'USD',
    });
    await store.completeFulfillment({
      creatorId,
      orderId: keyed.order.orderId,
      reservationId: keyed.reservationId,
      confirmationKey: result.confirmationKey!,
      codeHash: hash('differing-code'),
      codeCiphertext: 'encrypted:differing-code',
      now: new Date(),
      audit: audit('reservation_consumed', 'order', keyed.order.orderId),
    });
    const claims = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM claim_code WHERE order_id = $1',
      [keyed.order.orderId],
    );
    expect(claims.rows[0]?.count).toBe(1);
  });

  it('does not rewrite an order when its coupon changes', async () => {
    await pool.query(
      `INSERT INTO coupon
        (creator_id, sellable_item_id, code, normalized_code, discount_type,
         percent, provider_discount_ref)
       VALUES ($1, $2, 'EDIT', 'EDIT', 'percent', 20, 'provider-coupon-edit')`,
      [creatorId, snapshot.sellableItemId],
    );
    const order = await createCheckoutRecord('coupon-edit', null, 'EDIT');
    await pool.query(
      `UPDATE coupon SET percent = 50, provider_discount_ref = 'provider-coupon-2'
       WHERE normalized_code = 'EDIT'`,
    );

    const saved = await pool.query<{ snapshot: PurchaseSnapshot }>(
      'SELECT snapshot FROM commerce_order WHERE id = $1',
      [order.orderId],
    );
    expect(saved.rows[0]?.snapshot).toMatchObject({
      discountMinor: 100,
      priceMinor: 400,
      providerDiscountRef: 'provider-coupon-edit',
      couponCode: 'EDIT',
    });
  });

  it('requires a price link for the item current plan version', async () => {
    await pool.query(
      `UPDATE sellable_item SET provider = 'paddle'
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, snapshot.sellableItemId],
    );
    snapshot.provider = 'paddle';

    await expect(createCheckoutRecord('seller-no-price')).rejects.toMatchObject(
      {
        code: 'invalid_request',
        message: 'provider price link is missing',
      },
    );

    await pool.query(
      `INSERT INTO provider_price_link
        (creator_id, sellable_item_id, plan_version_id, provider,
         provider_price_id, acknowledged_at, acknowledged_by)
       VALUES ($1, $2, $3, 'paddle', 'pri_123', now(), 'creator-test')`,
      [creatorId, snapshot.sellableItemId, snapshot.planVersionId],
    );
    await expect(
      createCheckoutRecord('seller-with-price'),
    ).resolves.toMatchObject({ orderId: expect.any(String) });

    const nextPlan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
        (creator_id, project_id, version, name, price_minor, currency, quota,
         quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 2, 'starter', 700, 'USD', 100, 'credits', 86400,
         '{"call":3}')
       RETURNING id`,
      [creatorId, projectId],
    );
    await pool.query(
      `UPDATE sellable_item SET plan_version_id = $3
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, snapshot.sellableItemId, nextPlan.rows[0]!.id],
    );
    snapshot.planVersionId = nextPlan.rows[0]!.id;
    snapshot.priceMinor = 700;

    await expect(
      createCheckoutRecord('seller-stale-price'),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'provider price link is missing',
    });
  });

  it('acknowledges a Stripe price and refuses a stale plan version', async () => {
    const offerStore = new PostgresOfferStore(pool);
    await pool.query(
      `DELETE FROM provider_price_link
       WHERE creator_id = $1 AND sellable_item_id = $2`,
      [creatorId, snapshot.sellableItemId],
    );

    expect(await store.findPublishedItem('commerce0001')).toMatchObject({
      providerPriceId: null,
    });
    await expect(createCheckoutRecord('stripe-no-price')).rejects.toMatchObject(
      {
        code: 'invalid_request',
        message: 'provider price link is missing',
      },
    );

    const acknowledged = await offerStore.acknowledgeProviderPrice({
      creatorId,
      itemId: snapshot.sellableItemId,
      planVersionId: snapshot.planVersionId,
      providerPriceId: 'price_stripe_1',
      actorId: 'creator-service',
      now: new Date(),
      audit: {
        actorType: 'creator_service',
        actorId: 'creator-service',
        entityType: 'provider_price_link',
        entityId: snapshot.sellableItemId,
        action: 'provider_price_acknowledged',
        before: {},
        after: {},
        occurredAt: new Date(),
      },
    });
    expect(acknowledged).toMatchObject({
      sellable_item_id: snapshot.sellableItemId,
      plan_version_id: snapshot.planVersionId,
      provider: 'stripe',
      provider_price_id: 'price_stripe_1',
    });
    expect(await store.findPublishedItem('commerce0001')).toMatchObject({
      providerPriceId: 'price_stripe_1',
    });
    await expect(
      createCheckoutRecord('stripe-with-price'),
    ).resolves.toMatchObject({ orderId: expect.any(String) });

    const nextPlan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
        (creator_id, project_id, version, name, price_minor, currency, quota,
         quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 2, 'starter', 700, 'USD', 100, 'credits', 86400,
         '{"call":3}')
       RETURNING id`,
      [creatorId, projectId],
    );
    await pool.query(
      `UPDATE sellable_item SET plan_version_id = $3
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, snapshot.sellableItemId, nextPlan.rows[0]!.id],
    );
    snapshot.planVersionId = nextPlan.rows[0]!.id;
    snapshot.priceMinor = 700;

    await expect(
      createCheckoutRecord('stripe-stale-price'),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'provider price link is missing',
    });

    await offerStore.acknowledgeProviderPrice({
      creatorId,
      itemId: snapshot.sellableItemId,
      planVersionId: snapshot.planVersionId,
      providerPriceId: 'price_stripe_2',
      actorId: 'creator-service',
      now: new Date(),
      audit: {
        actorType: 'creator_service',
        actorId: 'creator-service',
        entityType: 'provider_price_link',
        entityId: snapshot.sellableItemId,
        action: 'provider_price_acknowledged',
        before: {},
        after: {},
        occurredAt: new Date(),
      },
    });
    await expect(
      createCheckoutRecord('stripe-next-price'),
    ).resolves.toMatchObject({ orderId: expect.any(String) });
  });

  it('refuses a forged, other-tenant or expired paid notice and keeps one claim', async () => {
    const keyed = await createKeyedOrder('notice-refusals', 'notice-key');
    const otherOrder = await createKeyedOrder('notice-other', 'other-key');

    await expect(
      paidNotice(
        { orderId: keyed.order.orderId, checkoutKey: 'not-the-key' },
        keyed.paymentOrder,
      ),
    ).resolves.toMatchObject({ outcome: 'refused', reason: 'key' });
    await expect(
      paidNotice(
        { orderId: keyed.order.orderId, checkoutKey: 'other-key' },
        keyed.paymentOrder,
      ),
    ).resolves.toMatchObject({ outcome: 'refused', reason: 'key' });
    expect(otherOrder.order.orderId).not.toBe(keyed.order.orderId);
    await expect(
      paidNotice(
        {
          creatorId: '00000000-0000-4000-8000-000000000000',
          orderId: keyed.order.orderId,
          checkoutKey: 'notice-key',
        },
        keyed.paymentOrder,
      ),
    ).resolves.toMatchObject({ outcome: 'refused', reason: 'tenant' });

    const old = await createKeyedOrder(
      'notice-late',
      'late-key',
      new Date(Date.now() - 8 * 24 * 60 * 60_000),
    );
    await expect(
      paidNotice(
        {
          orderId: old.order.orderId,
          checkoutKey: 'late-key',
          now: new Date(),
        },
        old.paymentOrder,
      ),
    ).resolves.toMatchObject({ outcome: 'refused', reason: 'late' });

    const untouched = await pool.query<{ payment_status: string }>(
      'SELECT payment_status FROM commerce_order WHERE id = $1',
      [keyed.order.orderId],
    );
    expect(untouched.rows[0]?.payment_status).toBe('pending');
    const notices = await pool.query(
      'SELECT 1 FROM paid_notice WHERE order_id = $1',
      [keyed.order.orderId],
    );
    expect(notices.rowCount).toBe(0);

    const recorded = await paidNotice(
      { orderId: keyed.order.orderId, checkoutKey: 'notice-key' },
      keyed.paymentOrder,
    );
    expect(recorded.outcome).toBe('paid');
    await store.completeFulfillment({
      creatorId,
      orderId: keyed.order.orderId,
      reservationId: keyed.reservationId,
      confirmationKey: recorded.confirmationKey!,
      codeHash: hash('notice-code'),
      codeCiphertext: 'encrypted:notice-code',
      now: new Date(),
      audit: audit('reservation_consumed', 'order', keyed.order.orderId),
    });
    const claims = await pool.query(
      'SELECT 1 FROM claim_code WHERE creator_id = $1 AND order_id = $2',
      [creatorId, keyed.order.orderId],
    );
    expect(claims.rowCount).toBe(1);
  });

  it('snapshots mode and resolved handoff on the order and keeps it after config change', async () => {
    const at = new Date();
    await pool.query(
      `UPDATE project
       SET config = jsonb_set(
         jsonb_set(
           jsonb_set(
             jsonb_set(config, '{live,payment_path}', to_jsonb('provider_checkout'::text)),
             '{live,checkout_url}', to_jsonb('https://creator.example/old-checkout'::text)),
           '{live,service_url}', to_jsonb('https://creator.example/old-service'::text)),
         '{live,params}', '{"tier":"old"}'::jsonb)
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, projectId],
    );
    const published = await store.findPublishedItem('commerce0001');
    expect(published?.snapshot).toMatchObject({
      mode: 'live',
      paymentPath: 'provider_checkout',
      checkoutUrl: 'https://creator.example/old-checkout',
      handoffUrl: 'https://creator.example/old-checkout',
      handoffParams: { tier: 'old' },
      serviceUrl: 'https://creator.example/old-service',
    });
    const nonce = randomBytes(32).toString('base64url');
    const idempotencyKey = 'handoff-snapshot-key';
    const order = await store.beginCheckout({
      snapshot: published!.snapshot,
      idempotencyKeyHash: hash(idempotencyKey),
      payloadHash: hash('handoff-snapshot'),
      purchaseHandleHash: hash(`handle:${nonce}`),
      purchaseHandleNonceCiphertext: `cipher:${nonce}`,
      purchaseHandleKeyVersion: 'v1',
      providerIdempotencyKey: 'provider-handoff',
      reservationAttemptKey: 'reservation-handoff',
      checkoutNonceHash: hash(idempotencyKey),
      checkoutNonceCiphertext: 'cipher:handoff',
      recoveryEmail: null,
      couponCode: null,
      now: at,
      audit: audit('checkout_started', 'order', snapshot.sellableItemId),
    });
    const resolved = 'https://creator.example/old-checkout?order_id=resolved';
    await store.saveProviderCheckout({
      record: order,
      providerSessionId: 'handoff:resolved',
      checkoutUrlCiphertext: 'cipher:resolved',
      handoffResult: resolved,
      expiresAt: new Date(at.getTime() + 60_000),
      now: at,
      audit: audit(
        'creator_checkout_handoff',
        'checkout_session',
        order.checkoutSessionId,
      ),
    });
    await pool.query(
      `UPDATE project
       SET config = jsonb_set(
         jsonb_set(
           jsonb_set(
             jsonb_set(config, '{live,checkout_url}', to_jsonb('https://creator.example/new-checkout'::text)),
             '{live,service_url}', to_jsonb('https://creator.example/new-service'::text)),
           '{live,params}', '{"tier":"new"}'::jsonb),
         '{live,payment_path}', to_jsonb('provider_checkout'::text))
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, projectId],
    );
    const changed = await store.findPublishedItem('commerce0001');
    expect(changed?.snapshot).toMatchObject({
      handoffUrl: 'https://creator.example/new-checkout',
      handoffParams: { tier: 'new' },
      serviceUrl: 'https://creator.example/new-service',
    });
    const saved = await pool.query<{ snapshot: PurchaseSnapshot }>(
      'SELECT snapshot FROM commerce_order WHERE id = $1',
      [order.orderId],
    );
    expect(saved.rows[0]?.snapshot).toEqual(
      expect.objectContaining({
        mode: 'live',
        paymentPath: 'provider_checkout',
        checkoutUrl: 'https://creator.example/old-checkout',
        handoffUrl: 'https://creator.example/old-checkout',
        handoffParams: { tier: 'old' },
        handoffResult: resolved,
        serviceUrl: 'https://creator.example/old-service',
      }),
    );
  });

  it('stores mode on orders, claims and tickets at creation', async () => {
    const at = new Date();
    const nonce = randomBytes(32).toString('base64url');
    const key = 'sandbox-mode-key';
    const order = await store.beginCheckout({
      snapshot: { ...snapshot, mode: 'sandbox' },
      idempotencyKeyHash: hash(key),
      payloadHash: hash('sandbox-mode'),
      purchaseHandleHash: hash(`handle:${nonce}`),
      purchaseHandleNonceCiphertext: `cipher:${nonce}`,
      purchaseHandleKeyVersion: 'v1',
      providerIdempotencyKey: 'provider-sandbox-mode',
      reservationAttemptKey: 'reservation-sandbox-mode',
      checkoutNonceHash: hash(key),
      checkoutNonceCiphertext: 'cipher:sandbox-mode',
      recoveryEmail: null,
      couponCode: null,
      now: at,
      audit: audit('checkout_started', 'order', snapshot.sellableItemId),
    });
    await store.saveReservation({
      record: order,
      result: {
        status: 'reserved',
        reservationId: 'reservation-sandbox-mode',
        expiresAt: new Date(at.getTime() + 60_000),
      },
      now: at,
      audit: audit('reservation_created', 'reservation_attempt', order.orderId),
    });
    await store.saveProviderCheckout({
      record: order,
      providerSessionId: 'stripe-sandbox-mode',
      checkoutUrlCiphertext: 'ciphertext',
      expiresAt: new Date(at.getTime() + 30_000),
      now: at,
      audit: audit(
        'provider_checkout_created',
        'checkout_session',
        order.checkoutSessionId,
      ),
    });
    const paymentOrder = (await store.getOrderForPayment(order.orderId))!;
    const paid = await paidNotice(
      { orderId: order.orderId, checkoutKey: key, now: at },
      paymentOrder,
    );
    expect(paid.outcome).toBe('paid');
    await store.completeFulfillment({
      creatorId,
      orderId: order.orderId,
      reservationId: 'reservation-sandbox-mode',
      confirmationKey: paid.confirmationKey!,
      codeHash: hash('sandbox-claim'),
      codeCiphertext: 'cipher:sandbox-claim',
      now: at,
      audit: audit('reservation_consumed', 'order', order.orderId),
    });
    const rows = await pool.query<{ order_mode: string; claim_mode: string }>(
      `SELECT commerce_order.mode AS order_mode, claim_code.mode AS claim_mode
       FROM commerce_order JOIN claim_code ON claim_code.order_id = commerce_order.id
       WHERE commerce_order.id = $1`,
      [order.orderId],
    );
    expect(rows.rows[0]).toEqual({
      order_mode: 'sandbox',
      claim_mode: 'sandbox',
    });

    await pool.query(
      `UPDATE sellable_item
       SET display_metadata = '{"name":"Starter","image_url":"https://img.example/starter.png"}'
       WHERE id = $1`,
      [snapshot.sellableItemId],
    );
    await pool.query(
      `INSERT INTO plan_current (creator_id, project_id, name, plan_version_id)
       VALUES ($1, $2, 'starter', $3)`,
      [creatorId, projectId, snapshot.planVersionId],
    );
    await pool.query(
      `UPDATE project
       SET config = jsonb_set(config, '{live}', '{"service_url":null,"payment_path":"direct_sale","checkout_url":null,"params":{}}'::jsonb)
       WHERE id = $1`,
      [projectId],
    );
    const ticketItem = await store.findTicketItem?.({
      creatorId,
      projectId,
      sellableItemId: snapshot.sellableItemId,
    });
    expect(ticketItem).not.toBeNull();
    const ticket = await store.createTicket?.({
      item: ticketItem!,
      idempotencyKeyHash: hash('ticket-mode-key'),
      tokenHash: hash('ticket-mode-token'),
      tokenNonce: randomBytes(32).toString('base64url'),
      amountMinor: 500,
      paymentCode: 'WX-MODE-0001',
      channel: 'wechat',
      attestorId: 'creator-1',
      reservationId: 'reservation-ticket-mode',
      reservationExpiresAt: new Date(at.getTime() + 3 * 86_400_000),
      confirmationKey: 'confirm:ticket-mode',
      now: at,
      expiresAt: new Date(at.getTime() + 86_400_000),
      audit: audit('ticket_minted', 'ticket', 'ticket-mode'),
    });
    expect(ticket?.mode).toBe('live');
    const ticketRows = await pool.query<{
      order_mode: string;
      ticket_mode: string;
    }>(
      `SELECT commerce_order.mode AS order_mode, ticket.mode AS ticket_mode
       FROM ticket JOIN commerce_order ON commerce_order.id = ticket.order_id
       WHERE ticket.id = $1`,
      [ticket!.id],
    );
    expect(ticketRows.rows[0]).toEqual({
      order_mode: 'live',
      ticket_mode: 'live',
    });
  });

  it('returns the first claim for a duplicate paid notice', async () => {
    const keyed = await createKeyedOrder('notice-duplicate', 'dup-key');
    const first = await paidNotice(
      { orderId: keyed.order.orderId, checkoutKey: 'dup-key' },
      keyed.paymentOrder,
    );
    expect(first.outcome).toBe('paid');
    const second = await paidNotice(
      { orderId: keyed.order.orderId, checkoutKey: 'dup-key' },
      keyed.paymentOrder,
    );
    expect(second.outcome).toBe('duplicate');
    expect(second.confirmationKey).toBe(first.confirmationKey);

    await store.completeFulfillment({
      creatorId,
      orderId: keyed.order.orderId,
      reservationId: keyed.reservationId,
      confirmationKey: first.confirmationKey!,
      codeHash: hash('dup-code'),
      codeCiphertext: 'encrypted:dup-code',
      now: new Date(),
      audit: audit('reservation_consumed', 'order', keyed.order.orderId),
    });
    const claims = await pool.query(
      'SELECT 1 FROM claim_code WHERE creator_id = $1 AND order_id = $2',
      [creatorId, keyed.order.orderId],
    );
    expect(claims.rowCount).toBe(1);
    const notices = await pool.query(
      'SELECT 1 FROM paid_notice WHERE order_id = $1',
      [keyed.order.orderId],
    );
    expect(notices.rowCount).toBe(1);
  });
});
