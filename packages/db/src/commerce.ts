import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type {
  CommerceAlert,
  CommerceAudit,
  CommerceStore,
  ClaimPreviewRecord,
  ClaimRedemptionResult,
  PublishedItem,
  PurchaseSnapshot,
  CheckoutRecord,
  ConfirmationWork,
  IntegrationLinkRecord,
  RecoveryChallengeResult,
  RecoveryOrder,
  RedemptionAudit,
  TicketItemRecord,
  TicketMintClaim,
  TicketRecord,
  TicketSpendResult,
} from '@hummingbird/application/commerce';
import { CommerceError } from '@hummingbird/domain/errors';
import { presentationView } from '@hummingbird/contracts';
import { offerWithinLiveServicesSql, planPaidSql } from './service-plan-sql.js';
import {
  claimClientAttemptLimit,
  claimCreatorAttemptLimit,
  claimFailedAttemptLimit,
  claimRateWindowMs,
  deriveOnSale,
  normalizeProjectConfig,
  recoveryCodeAttemptLimit,
  resolveServiceUrl,
  ticketExpired,
  type FulfillmentStatus,
  type PaymentStatus,
} from '@hummingbird/domain';

type SupportHandleOutcome =
  'ok' | 'not_found' | 'payment_not_confirmed' | 'claim_not_redeemable';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

async function transaction<T>(
  pool: Pool,
  run: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original transaction error.
    }
    throw error;
  } finally {
    client.release();
  }
}

async function appendAudit(
  client: PoolClient,
  creatorId: string,
  audit: CommerceAudit,
  entitlementId: string | null = null,
): Promise<void> {
  await client.query(
    `INSERT INTO audit_log
      (creator_id, project_id, entitlement_id, actor_type, actor_id,
       entity_type, entity_id, action, before_state, after_state, payload_hash,
       idempotency_key_hash, occurred_at, correlation_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      creatorId,
      audit.projectId ?? null,
      entitlementId,
      audit.actorType,
      audit.actorId,
      audit.entityType,
      audit.entityId,
      audit.action,
      audit.before,
      audit.after,
      audit.payloadHash,
      audit.idempotencyKeyHash,
      audit.occurredAt,
      audit.correlationId ?? null,
    ],
  );
}

async function recordClaimAttempt(
  client: PoolClient,
  creatorId: string | null,
  input: { codeHash: string; clientHash: string; now: Date },
  outcome: 'success' | 'invalid' | 'redeemed' | 'locked',
): Promise<void> {
  await client.query(
    `INSERT INTO claim_attempt
      (creator_id, code_hash, client_hash, outcome, attempted_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [creatorId, input.codeHash, input.clientHash, outcome, input.now],
  );
}

type OrderRow = {
  id: string;
  creator_id: string;
  sellable_item_id: string;
  plan_version_id: string;
  snapshot: PurchaseSnapshot;
  payment_status: PaymentStatus;
  fulfillment_status: FulfillmentStatus;
  reservation_id: string | null;
  reservation_expires_at: Date | null;
  checkout_session_id: string;
  payload_hash: string;
  purchase_handle_hash: string;
  purchase_handle_nonce_ciphertext: string;
  purchase_handle_key_version: string;
  provider_idempotency_key: string;
  reservation_attempt_key: string;
  provider_session_id: string | null;
  provider_checkout_url_ciphertext: string | null;
  provider_checkout_expires_at: Date | null;
  checkout_nonce_hash: string | null;
  checkout_nonce_ciphertext: string | null;
};

function checkoutRecord(row: OrderRow): CheckoutRecord {
  return {
    payloadHash: row.payload_hash,
    orderId: row.id,
    checkoutSessionId: row.checkout_session_id,
    snapshot: row.snapshot,
    purchaseHandleHash: row.purchase_handle_hash,
    purchaseHandleNonceCiphertext: row.purchase_handle_nonce_ciphertext,
    purchaseHandleKeyVersion: row.purchase_handle_key_version,
    providerIdempotencyKey: row.provider_idempotency_key,
    reservationAttemptKey: row.reservation_attempt_key,
    reservationId: row.reservation_id,
    reservationExpiresAt: row.reservation_expires_at,
    providerSessionId: row.provider_session_id,
    providerCheckoutUrlCiphertext: row.provider_checkout_url_ciphertext,
    providerCheckoutExpiresAt: row.provider_checkout_expires_at,
    checkoutNonceHash: row.checkout_nonce_hash,
    checkoutNonceCiphertext: row.checkout_nonce_ciphertext,
  };
}

type TicketRow = {
  id: string;
  creator_id: string;
  project_id: string;
  sellable_item_id: string;
  order_id: string;
  token_hash: string | null;
  token_nonce: string | null;
  state: TicketRecord['state'];
  spend_kind: TicketRecord['spendKind'];
  attestor_id: string;
  amount_minor: string;
  currency: string;
  payment_code: string | null;
  channel: string | null;
  reservation_id: string;
  reservation_expires_at: Date;
  created_at: Date;
  expires_at: Date;
  spent_at: Date | null;
  confirmation_key: string | null;
  creator_connection_id: string | null;
  product_ref: string;
  quota: string;
  quota_unit: string;
  validity_seconds: string;
  item_name: string | null;
  item_description: string | null;
  item_image_url: string | null;
  seller_name: string | null;
  mode: TicketRecord['mode'];
  handoff_params: Record<string, string> | null;
  service_url: string | null;
};

const ticketColumns = `ticket.id, ticket.creator_id, ticket.project_id,
  ticket.sellable_item_id, ticket.order_id, ticket.token_hash,
  ticket.token_nonce, ticket.state, ticket.spend_kind, ticket.attestor_id,
  ticket.amount_minor, ticket.currency, ticket.payment_code, ticket.channel,
  ticket.reservation_id,
  ticket.reservation_expires_at, ticket.created_at, ticket.expires_at,
  ticket.spent_at, order_row.confirmation_key, ticket.mode,
  order_row.snapshot->'handoffParams' AS handoff_params,
  order_row.snapshot->>'serviceUrl' AS service_url,
  order_row.snapshot->>'creatorConnectionId' AS creator_connection_id,
  order_row.snapshot->>'productRef' AS product_ref,
  (order_row.snapshot->>'quota')::bigint AS quota,
  order_row.snapshot->>'quotaUnit' AS quota_unit,
  (order_row.snapshot->>'validitySeconds')::bigint AS validity_seconds,
  order_row.snapshot->'metadata'->>'name' AS item_name,
  order_row.snapshot->'metadata'->>'description' AS item_description,
  order_row.snapshot->'metadata'->>'image_url' AS item_image_url,
  COALESCE(creator.display_name, project.name) AS seller_name`;

const ticketJoins = `JOIN commerce_order AS order_row
    ON order_row.creator_id = ticket.creator_id
   AND order_row.id = ticket.order_id
  JOIN creator ON creator.id = ticket.creator_id
  JOIN project
    ON project.creator_id = ticket.creator_id
   AND project.id = ticket.project_id`;

function ticketRecord(row: TicketRow): TicketRecord {
  return {
    id: row.id,
    creatorId: row.creator_id,
    projectId: row.project_id,
    sellableItemId: row.sellable_item_id,
    orderId: row.order_id,
    tokenHash: row.token_hash,
    tokenNonce: row.token_nonce,
    state: row.state,
    spendKind: row.spend_kind,
    attestorId: row.attestor_id,
    amountMinor: Number(row.amount_minor),
    currency: row.currency,
    paymentCode: row.payment_code,
    channel: row.channel,
    reservationId: row.reservation_id,
    reservationExpiresAt: row.reservation_expires_at,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    spentAt: row.spent_at,
    creatorConnectionId: row.creator_connection_id ?? '',
    productRef: row.product_ref,
    confirmationKey: row.confirmation_key,
    quota: Number(row.quota),
    quotaUnit: row.quota_unit,
    validitySeconds: Number(row.validity_seconds),
    itemName: row.item_name ?? '',
    itemDescription: row.item_description ?? '',
    itemImageUrl: row.item_image_url ?? '',
    sellerName: row.seller_name ?? '',
    mode: row.mode,
    params: row.handoff_params ?? {},
    serviceUrl: row.service_url,
  };
}

type TicketItemRow = {
  creator_id: string;
  project_id: string;
  project_stage: TicketItemRecord['projectStage'];
  project_mode: TicketItemRecord['projectMode'];
  project_config: unknown;
  plan_paid: boolean;
  plan_within_live_slots: boolean;
  offer_stage: TicketItemRecord['offerStage'];
  service_id: string | null;
  service_path: string | null;
  service_endpoint_url: string | null;
  id: string;
  slug: string;
  product_ref: string;
  plan_version_id: string;
  plan_current: boolean;
  provider: TicketItemRecord['provider'];
  creator_connection_id: string | null;
  endpoint_url: string;
  price_minor: string;
  currency: string;
  quota: string;
  quota_unit: string;
  validity_seconds: string;
  display_metadata: TicketItemRecord['displayMetadata'];
  published_at: Date | null;
};

const ticketItemSelect = `SELECT item.creator_id, item.project_id,
  project.stage AS project_stage, project.environment AS project_mode,
  project.config AS project_config,
  ${planPaidSql('service_plan')} AS plan_paid,
  ${offerWithinLiveServicesSql(
    'item.service_id',
    'item_service',
    'project',
    'service_plan',
  )} AS plan_within_live_slots,
  item.stage AS offer_stage,
  item.service_id,
  item_service.normalized_path AS service_path,
  endpoint.endpoint_url AS service_endpoint_url,
  item.id, item.slug, item.product_ref,
  item.plan_version_id,
  (pointer.plan_version_id IS NOT NULL) AS plan_current,
  item.provider, item.creator_connection_id,
  item.endpoint_url, plan.price_minor, plan.currency, plan.quota,
  plan.quota_unit, plan.validity_seconds, item.display_metadata,
  item.published_at
 FROM sellable_item AS item
 JOIN project
   ON project.creator_id = item.creator_id
  AND project.id = item.project_id
 JOIN plan_version AS plan
   ON plan.creator_id = item.creator_id
  AND plan.id = item.plan_version_id
 LEFT JOIN plan_current AS pointer
   ON pointer.creator_id = item.creator_id
  AND pointer.project_id = item.project_id
  AND pointer.name = plan.name
  AND pointer.plan_version_id = item.plan_version_id
 LEFT JOIN creator_service_plan AS service_plan
   ON service_plan.creator_id = item.creator_id
 LEFT JOIN project_service AS item_service
   ON item_service.creator_id = item.creator_id
  AND item_service.project_id = item.project_id
  AND item_service.id = item.service_id
 LEFT JOIN LATERAL (
   SELECT connection.endpoint_url
   FROM creator_connection AS connection
   WHERE connection.creator_id = item.creator_id
     AND connection.project_id = item.project_id
   ORDER BY connection.created_at DESC, connection.id DESC
   LIMIT 1
 ) AS endpoint ON true`;

function ticketItemRecord(row: TicketItemRow): TicketItemRecord {
  return {
    creatorId: row.creator_id,
    projectId: row.project_id,
    projectStage: row.project_stage,
    projectMode: row.project_mode,
    projectConfig: normalizeProjectConfig(row.project_config),
    plan: {
      paid: row.plan_paid,
      within_live_slots: row.plan_within_live_slots,
    },
    offerStage: row.offer_stage,
    offerServiceUrl: resolveServiceUrl(
      row.service_endpoint_url,
      row.service_path,
    ),
    sellableItemId: row.id,
    slug: row.slug,
    productRef: row.product_ref,
    planVersionId: row.plan_version_id,
    planCurrent: row.plan_current,
    provider: row.provider,
    creatorConnectionId: row.creator_connection_id,
    endpointUrl: row.endpoint_url,
    priceMinor: Number(row.price_minor),
    currency: row.currency,
    quota: Number(row.quota),
    quotaUnit: row.quota_unit,
    validitySeconds: Number(row.validity_seconds),
    displayMetadata: row.display_metadata,
    publishedAt: row.published_at,
  };
}

async function getTicketByMintKey(
  client: Pick<PoolClient, 'query'>,
  creatorId: string,
  keyHash: string,
): Promise<TicketRecord | null> {
  const result = await client.query<TicketRow>(
    `SELECT ${ticketColumns} FROM ticket ${ticketJoins}
     WHERE ticket.creator_id = $1 AND ticket.mint_idempotency_key_hash = $2`,
    [creatorId, keyHash],
  );
  const row = result.rows[0];
  return row ? ticketRecord(row) : null;
}

async function getTicketById(
  client: Pick<PoolClient, 'query'>,
  ticketId: string,
): Promise<TicketRecord> {
  const result = await client.query<TicketRow>(
    `SELECT ${ticketColumns} FROM ticket ${ticketJoins}
     WHERE ticket.id = $1`,
    [ticketId],
  );
  const row = result.rows[0];
  if (!row) throw new Error('ticket row was not created');
  return ticketRecord(row);
}

async function getCheckoutByKey(
  client: Pick<PoolClient, 'query'>,
  creatorId: string,
  sellableItemId: string,
  keyHash: string,
  lock = false,
): Promise<CheckoutRecord | null> {
  const result = await client.query<OrderRow>(
    `SELECT order_row.id, order_row.creator_id, order_row.sellable_item_id,
            order_row.plan_version_id, order_row.snapshot,
            order_row.payment_status, order_row.fulfillment_status,
            order_row.reservation_id, order_row.reservation_expires_at,
            session.id AS checkout_session_id, session.payload_hash,
            session.purchase_handle_hash, session.purchase_handle_nonce_ciphertext,
            session.purchase_handle_key_version, session.provider_idempotency_key,
            session.reservation_attempt_key,
            session.provider_session_id,
            session.provider_checkout_url_ciphertext,
            session.provider_checkout_expires_at,
            session.checkout_nonce_hash, session.checkout_nonce_ciphertext
     FROM checkout_session AS session
     JOIN commerce_order AS order_row
       ON order_row.creator_id = session.creator_id AND order_row.id = session.order_id
     WHERE session.creator_id = $1 AND session.sellable_item_id = $2
       AND session.idempotency_key_hash = $3${lock ? ' FOR UPDATE OF order_row, session' : ''}`,
    [creatorId, sellableItemId, keyHash],
  );
  const row = result.rows[0];
  return row ? checkoutRecord(row) : null;
}

type CouponRow = {
  id: string;
  code: string;
  discount_type: 'percent' | 'fixed';
  percent: number | null;
  amount_minor: string | null;
  currency: string | null;
  provider_discount_ref: string;
};

type CouponApplication = {
  couponId: string;
  code: string;
  discountMinor: number;
  finalPriceMinor: number;
  providerDiscountRef: string;
};

function couponDiscount(
  row: CouponRow,
  priceMinor: number,
  currency: string,
): { discountMinor: number; finalPriceMinor: number } | null {
  let discountMinor: number;
  if (row.discount_type === 'percent') {
    if (row.percent === null) return null;
    discountMinor = Math.floor((priceMinor * row.percent) / 100);
  } else {
    if (row.amount_minor === null || row.currency !== currency) return null;
    discountMinor = Number(row.amount_minor);
  }
  const finalPriceMinor = priceMinor - discountMinor;
  if (
    !Number.isSafeInteger(discountMinor) ||
    discountMinor < 0 ||
    finalPriceMinor < 1
  )
    return null;
  return { discountMinor, finalPriceMinor };
}

async function reserveCoupon(
  client: PoolClient,
  input: {
    creatorId: string;
    sellableItemId: string;
    code: string;
    priceMinor: number;
    currency: string;
    now: Date;
  },
): Promise<CouponApplication> {
  const normalized = input.code.trim().toUpperCase();
  const result = await client.query<CouponRow>(
    `UPDATE coupon SET reserved_count = reserved_count + 1, updated_at = $4
     WHERE creator_id = $1 AND sellable_item_id = $2 AND normalized_code = $3
       AND active
       AND (starts_at IS NULL OR starts_at <= $4)
       AND (ends_at IS NULL OR ends_at > $4)
       AND length(provider_discount_ref) > 0
       AND (max_redemptions IS NULL
            OR reserved_count + redeemed_count < max_redemptions)
     RETURNING id, code, discount_type, percent, amount_minor, currency,
       provider_discount_ref`,
    [input.creatorId, input.sellableItemId, normalized, input.now],
  );
  const row = result.rows[0];
  if (!row) throw new CommerceError('invalid_request', 'coupon is not valid');
  const discount = couponDiscount(row, input.priceMinor, input.currency);
  if (!discount)
    throw new CommerceError('invalid_request', 'coupon is not valid');
  return {
    couponId: row.id,
    code: row.code,
    discountMinor: discount.discountMinor,
    finalPriceMinor: discount.finalPriceMinor,
    providerDiscountRef: row.provider_discount_ref,
  };
}

async function commitCoupon(
  client: PoolClient,
  orderId: string,
  now: Date,
): Promise<void> {
  const selected = await client.query<{
    coupon_id: string;
    state: 'reserved' | 'committed' | 'released';
  }>(
    `SELECT coupon_id, state FROM coupon_redemption
     WHERE order_id = $1 FOR UPDATE`,
    [orderId],
  );
  const row = selected.rows[0];
  if (!row || row.state === 'committed') return;
  if (row.state === 'reserved') {
    await client.query(
      `UPDATE coupon SET reserved_count = reserved_count - 1,
         redeemed_count = redeemed_count + 1, updated_at = $2
       WHERE id = $1`,
      [row.coupon_id, now],
    );
  } else {
    await client.query(
      `UPDATE coupon SET redeemed_count = redeemed_count + 1, updated_at = $2
       WHERE id = $1`,
      [row.coupon_id, now],
    );
  }
  await client.query(
    `UPDATE coupon_redemption SET state = 'committed', committed_at = $2
     WHERE order_id = $1`,
    [orderId, now],
  );
}

type IntegrationLinkRow = {
  id: string;
  creator_id: string;
  project_id: string;
  sellable_item_id: string;
  created_at: Date;
  revoked_at: Date | null;
};

function integrationLinkRecord(row: IntegrationLinkRow): IntegrationLinkRecord {
  return {
    id: row.id,
    creatorId: row.creator_id,
    projectId: row.project_id,
    sellableItemId: row.sellable_item_id,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
  };
}

export class PostgresCommerceStore implements CommerceStore {
  constructor(private readonly pool: Pool) {}

  async findCheckout(input: {
    creatorId: string;
    sellableItemId: string;
    idempotencyKeyHash: string;
  }) {
    return getCheckoutByKey(
      this.pool,
      input.creatorId,
      input.sellableItemId,
      input.idempotencyKeyHash,
    );
  }

  async findPublishedItem(linkId: string): Promise<PublishedItem | null> {
    const result = await this.pool.query<{
      sellable_item_id: string;
      creator_id: string;
      project_id: string;
      slug: string;
      product_ref: string;
      plan_version_id: string;
      provider: PurchaseSnapshot['provider'];
      creator_connection_id: string;
      endpoint_url: string;
      price_minor: string;
      currency: string;
      quota: string;
      quota_unit: string;
      validity_seconds: string;
      display_metadata: object;
      presentation: unknown;
      cached_name: string | null;
      cached_description: string | null;
      cached_image_url: string | null;
      metadata_expires_at: Date | null;
      provider_price_id: string | null;
      seller_name: string | null;
      project_name: string;
      operations: Record<string, number>;
      project_stage: PublishedItem['projectStage'];
      project_mode: PublishedItem['projectMode'];
      project_config: unknown;
      plan_paid: boolean;
      plan_within_live_slots: boolean;
      offer_stage: PublishedItem['offerStage'];
      service_path: string | null;
      service_endpoint_url: string | null;
    }>(
      `SELECT item.id AS sellable_item_id, item.creator_id, item.project_id,
              item.slug,
              item.product_ref, item.plan_version_id, item.provider,
              item.creator_connection_id,
              connection.endpoint_url, item.display_metadata,
              item.presentation,
              cache.name AS cached_name,
              cache.description AS cached_description,
              cache.image_url AS cached_image_url,
              cache.expires_at AS metadata_expires_at,
              plan.price_minor, plan.currency, plan.quota,
              plan.quota_unit, plan.validity_seconds,
              plan.operation_costs AS operations,
              creator.display_name AS seller_name,
              project.name AS project_name,
              project.stage AS project_stage,
              project.environment AS project_mode,
              project.config AS project_config,
              ${planPaidSql('service_plan')} AS plan_paid,
              ${offerWithinLiveServicesSql(
                'item.service_id',
                'item_service',
                'project',
                'service_plan',
              )} AS plan_within_live_slots,
              item.stage AS offer_stage,
              item_service.normalized_path AS service_path,
              endpoint.endpoint_url AS service_endpoint_url,
              price_link.provider_price_id
       FROM sellable_item AS item
       JOIN project
         ON project.creator_id = item.creator_id
        AND project.id = item.project_id
       LEFT JOIN creator_service_plan AS service_plan
         ON service_plan.creator_id = item.creator_id
       LEFT JOIN project_service AS item_service
         ON item_service.creator_id = item.creator_id
        AND item_service.project_id = item.project_id
        AND item_service.id = item.service_id
       LEFT JOIN LATERAL (
         SELECT connection.endpoint_url
         FROM creator_connection AS connection
         WHERE connection.creator_id = item.creator_id
           AND connection.project_id = item.project_id
         ORDER BY connection.created_at DESC, connection.id DESC
         LIMIT 1
       ) AS endpoint ON true
       JOIN creator
         ON creator.id = item.creator_id
       JOIN plan_version AS plan
         ON plan.creator_id = item.creator_id AND plan.id = item.plan_version_id
       JOIN creator_connection AS connection
         ON connection.creator_id = item.creator_id AND connection.id = item.creator_connection_id
       LEFT JOIN provider_price_link AS price_link
         ON price_link.creator_id = item.creator_id
        AND price_link.sellable_item_id = item.id
        AND price_link.plan_version_id = item.plan_version_id
        AND price_link.provider = item.provider
       LEFT JOIN metadata_cache AS cache
         ON cache.creator_id = item.creator_id AND cache.sellable_item_id = item.id
       WHERE item.link_id = $1`,
      [linkId],
    );
    const row = result.rows[0];
    if (!row) return null;
    const metadata =
      row.cached_name === null
        ? (row.display_metadata as Record<string, unknown>)
        : {
            name: row.cached_name,
            description: row.cached_description,
            image_url: row.cached_image_url,
          };
    const projectConfig = normalizeProjectConfig(row.project_config);
    const active = projectConfig[row.project_mode];
    const published: PublishedItem = {
      snapshot: {
        sellableItemId: row.sellable_item_id,
        creatorId: row.creator_id,
        projectId: row.project_id,
        slug: row.slug,
        productRef: row.product_ref,
        planVersionId: row.plan_version_id,
        provider: row.provider,
        creatorConnectionId: row.creator_connection_id,
        endpointUrl: row.endpoint_url,
        priceMinor: Number(row.price_minor),
        currency: row.currency,
        quota: Number(row.quota),
        quotaUnit: row.quota_unit,
        validitySeconds: Number(row.validity_seconds),
        metadata,
        checkoutUrl: projectConfig.live.checkout_url,
        mode: row.project_mode,
        paymentPath: active.payment_path,
        handoffUrl: projectConfig.live.checkout_url,
        handoffParams: active.params,
        serviceUrl: active.service_url,
      },
      metadataExpiresAt: row.metadata_expires_at,
      sellerName: row.seller_name ?? row.project_name,
      operations: row.operations,
      presentation: presentationView(row.presentation),
      projectStage: row.project_stage,
      projectMode: row.project_mode,
      projectConfig,
      plan: {
        paid: row.plan_paid,
        within_live_slots: row.plan_within_live_slots,
      },
      offerStage: row.offer_stage,
      offerServiceUrl: resolveServiceUrl(
        row.service_endpoint_url,
        row.service_path,
      ),
    };
    published.providerPriceId = row.provider_price_id;
    return published;
  }

  async saveItemMetadata(input: {
    creatorId: string;
    sellableItemId: string;
    productRef: string;
    metadata: { name: string; description: string; image_url: string };
    now: Date;
    expiresAt: Date;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO metadata_cache
         (creator_id, sellable_item_id, product_ref, name, description,
          image_url, fetched_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (creator_id, sellable_item_id) DO UPDATE SET
         product_ref = EXCLUDED.product_ref, name = EXCLUDED.name,
         description = EXCLUDED.description, image_url = EXCLUDED.image_url,
         fetched_at = EXCLUDED.fetched_at, expires_at = EXCLUDED.expires_at`,
      [
        input.creatorId,
        input.sellableItemId,
        input.productRef,
        input.metadata.name,
        input.metadata.description,
        input.metadata.image_url,
        input.now,
        input.expiresAt,
      ],
    );
  }

  async beginCheckout(input: {
    snapshot: PurchaseSnapshot;
    idempotencyKeyHash: string;
    payloadHash: string;
    purchaseHandleHash: string;
    purchaseHandleNonceCiphertext: string;
    purchaseHandleKeyVersion: string;
    providerIdempotencyKey: string;
    reservationAttemptKey: string;
    recoveryEmail: { ciphertext: string; hash: string; deleteAt: Date } | null;
    couponCode?: string | null;
    checkoutNonceHash?: string;
    checkoutNonceCiphertext?: string;
    now: Date;
    audit: CommerceAudit;
  }): Promise<CheckoutRecord> {
    return transaction(this.pool, async (client) => {
      await client.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [
          `${input.snapshot.creatorId}:${input.snapshot.sellableItemId}:${input.idempotencyKeyHash}`,
        ],
      );
      const prior = await getCheckoutByKey(
        client,
        input.snapshot.creatorId,
        input.snapshot.sellableItemId,
        input.idempotencyKeyHash,
        true,
      );
      if (prior) return prior;

      // Share-lock the item so a provider change waits for this order insert.
      const item = await client.query<{
        provider: PurchaseSnapshot['provider'];
        plan_version_id: string;
      }>(
        `SELECT item.provider, item.plan_version_id
         FROM sellable_item AS item
         WHERE item.creator_id = $1 AND item.id = $2
         FOR SHARE OF item`,
        [input.snapshot.creatorId, input.snapshot.sellableItemId],
      );
      const current = item.rows[0];
      if (!current) throw new CommerceError('not_found', 'item not found');
      if (
        current.provider !== input.snapshot.provider ||
        current.plan_version_id !== input.snapshot.planVersionId
      )
        throw new CommerceError('conflict', 'item changed during checkout');
      const link = await client.query<{ provider_price_id: string }>(
        `SELECT provider_price_id FROM provider_price_link
         WHERE creator_id = $1 AND sellable_item_id = $2
           AND plan_version_id = $3 AND provider = $4`,
        [
          input.snapshot.creatorId,
          input.snapshot.sellableItemId,
          input.snapshot.planVersionId,
          input.snapshot.provider,
        ],
      );
      if (!link.rows[0]?.provider_price_id)
        throw new CommerceError(
          'invalid_request',
          'provider price link is missing',
        );

      const coupon = input.couponCode
        ? await reserveCoupon(client, {
            creatorId: input.snapshot.creatorId,
            sellableItemId: input.snapshot.sellableItemId,
            code: input.couponCode,
            priceMinor: input.snapshot.priceMinor,
            currency: input.snapshot.currency,
            now: input.now,
          })
        : null;
      const snapshot: PurchaseSnapshot = {
        ...input.snapshot,
        originalPriceMinor:
          input.snapshot.originalPriceMinor ?? input.snapshot.priceMinor,
        discountMinor: coupon?.discountMinor ?? 0,
        priceMinor: coupon?.finalPriceMinor ?? input.snapshot.priceMinor,
        providerDiscountRef: coupon?.providerDiscountRef ?? null,
        couponId: coupon?.couponId ?? null,
        couponCode: coupon?.code ?? null,
        ...(input.checkoutNonceHash
          ? { checkoutNonceHash: input.checkoutNonceHash }
          : {}),
      };

      const order = await client.query<{ id: string }>(
        `INSERT INTO commerce_order
          (creator_id, project_id, sellable_item_id, plan_version_id,
           creator_connection_id, snapshot, mode,
           payment_status, fulfillment_status,
           recovery_email_ciphertext, recovery_email_hash, recovery_email_delete_at,
           created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', 'awaiting_reservation',
           $8, $9, $10, $11, $11)
         RETURNING id`,
        [
          input.snapshot.creatorId,
          input.snapshot.projectId,
          input.snapshot.sellableItemId,
          input.snapshot.planVersionId,
          input.snapshot.creatorConnectionId,
          snapshot,
          input.snapshot.mode ?? 'live',
          input.recoveryEmail?.ciphertext ?? null,
          input.recoveryEmail?.hash ?? null,
          input.recoveryEmail?.deleteAt ?? null,
          input.now,
        ],
      );
      const orderId = order.rows[0]!.id;
      if (coupon) {
        await client.query(
          `INSERT INTO coupon_redemption
            (creator_id, coupon_id, order_id, state, discount_minor,
             final_price_minor, expires_at, created_at)
           VALUES ($1, $2, $3, 'reserved', $4, $5, $6, $7)`,
          [
            input.snapshot.creatorId,
            coupon.couponId,
            orderId,
            coupon.discountMinor,
            coupon.finalPriceMinor,
            new Date(input.now.getTime() + 30 * 60_000),
            input.now,
          ],
        );
      }
      const handle = await client.query<{ id: string }>(
        `INSERT INTO purchase_handle
          (creator_id, order_id, handle_hash, key_version, nonce_ciphertext, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [
          input.snapshot.creatorId,
          orderId,
          input.purchaseHandleHash,
          input.purchaseHandleKeyVersion,
          input.purchaseHandleNonceCiphertext,
          new Date(input.now.getTime() + 30 * 24 * 60 * 60_000),
        ],
      );
      await client.query(
        `INSERT INTO checkout_session
          (creator_id, sellable_item_id, order_id, idempotency_key_hash,
           payload_hash, purchase_handle_hash, purchase_handle_nonce_ciphertext,
           purchase_handle_key_version, provider_idempotency_key,
           reservation_attempt_key, checkout_nonce_hash,
           checkout_nonce_ciphertext, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id`,
        [
          input.snapshot.creatorId,
          input.snapshot.sellableItemId,
          orderId,
          input.idempotencyKeyHash,
          input.payloadHash,
          input.purchaseHandleHash,
          input.purchaseHandleNonceCiphertext,
          input.purchaseHandleKeyVersion,
          input.providerIdempotencyKey,
          input.reservationAttemptKey,
          input.checkoutNonceHash ?? null,
          input.checkoutNonceCiphertext ?? null,
          new Date(input.now.getTime() + 30 * 60_000),
        ],
      );
      const reservation = await client.query(
        `INSERT INTO reservation_attempt
          (creator_id, order_id, attempt_key, state)
         VALUES ($1, $2, $3, 'pending')`,
        [input.snapshot.creatorId, orderId, input.reservationAttemptKey],
      );
      if (!handle.rows[0] || reservation.rowCount !== 1)
        throw new Error('checkout records were not created');
      await appendAudit(client, input.snapshot.creatorId, {
        ...input.audit,
        entityId: orderId,
      });
      const created = await getCheckoutByKey(
        client,
        input.snapshot.creatorId,
        input.snapshot.sellableItemId,
        input.idempotencyKeyHash,
      );
      if (!created) throw new Error('checkout row was not created');
      return created;
    });
  }

  async saveReservation(input: {
    record: CheckoutRecord;
    result:
      | { status: 'reserved'; reservationId: string; expiresAt: Date }
      | { status: 'unavailable' };
    now: Date;
    audit: CommerceAudit;
  }): Promise<void> {
    return transaction(this.pool, async (client) => {
      const creatorId = input.record.snapshot.creatorId;
      const result = input.result;
      const current = await client.query<{
        state: 'pending' | 'reserved' | 'unavailable';
        reservation_id: string | null;
        expires_at: Date | null;
      }>(
        `SELECT state, reservation_id, expires_at FROM reservation_attempt
         WHERE creator_id = $1 AND order_id = $2 AND attempt_key = $3 FOR UPDATE`,
        [creatorId, input.record.orderId, input.record.reservationAttemptKey],
      );
      const attempt = current.rows[0];
      if (!attempt)
        throw new CommerceError('not_found', 'reservation attempt not found');
      if (attempt.state !== 'pending') {
        if (
          result.status === 'reserved' &&
          attempt.state === 'reserved' &&
          attempt.reservation_id === result.reservationId &&
          attempt.expires_at?.getTime() === result.expiresAt.getTime()
        )
          return;
        if (result.status === 'unavailable' && attempt.state === 'unavailable')
          return;
        throw new CommerceError('conflict', 'reservation result changed');
      }
      if (result.status === 'reserved') {
        await client.query(
          `UPDATE reservation_attempt SET state = 'reserved', reservation_id = $4,
             expires_at = $5, updated_at = $6
           WHERE creator_id = $1 AND order_id = $2 AND attempt_key = $3`,
          [
            creatorId,
            input.record.orderId,
            input.record.reservationAttemptKey,
            result.reservationId,
            result.expiresAt,
            input.now,
          ],
        );
        await client.query(
          `UPDATE commerce_order SET reservation_id = $3,
             reservation_expires_at = $4, fulfillment_status = 'awaiting_payment',
             updated_at = $5
           WHERE creator_id = $1 AND id = $2`,
          [
            creatorId,
            input.record.orderId,
            result.reservationId,
            result.expiresAt,
            input.now,
          ],
        );
      } else {
        await client.query(
          `UPDATE reservation_attempt SET state = 'unavailable', updated_at = $4
           WHERE creator_id = $1 AND order_id = $2 AND attempt_key = $3`,
          [
            creatorId,
            input.record.orderId,
            input.record.reservationAttemptKey,
            input.now,
          ],
        );
      }
      await appendAudit(client, creatorId, {
        ...input.audit,
        projectId: input.record.snapshot.projectId,
      });
    });
  }

  async saveProviderCheckout(input: {
    record: CheckoutRecord;
    providerSessionId: string;
    checkoutUrlCiphertext: string;
    handoffResult?: string | null;
    expiresAt: Date;
    now: Date;
    audit: CommerceAudit;
  }): Promise<void> {
    return transaction(this.pool, async (client) => {
      const creatorId = input.record.snapshot.creatorId;
      const existing = await client.query<{
        provider_session_id: string | null;
        provider_checkout_url_ciphertext: string | null;
      }>(
        `SELECT provider_session_id, provider_checkout_url_ciphertext
         FROM checkout_session WHERE creator_id = $1 AND id = $2 FOR UPDATE`,
        [creatorId, input.record.checkoutSessionId],
      );
      const saved = existing.rows[0];
      if (!saved)
        throw new CommerceError('not_found', 'checkout session not found');
      if (saved.provider_session_id) {
        if (saved.provider_session_id === input.providerSessionId) return;
        throw new CommerceError('conflict', 'provider checkout result changed');
      }
      await client.query(
        `UPDATE checkout_session SET provider_session_id = $3,
           provider_checkout_url_ciphertext = $4,
           provider_checkout_expires_at = $5, expires_at = $6
         WHERE creator_id = $1 AND id = $2`,
        [
          creatorId,
          input.record.checkoutSessionId,
          input.providerSessionId,
          input.checkoutUrlCiphertext,
          input.expiresAt,
          new Date(input.expiresAt.getTime() + 30 * 60_000),
        ],
      );
      if (input.handoffResult !== undefined)
        await client.query(
          `UPDATE commerce_order
           SET snapshot = jsonb_set(snapshot, '{handoffResult}', to_jsonb($3::text)),
               updated_at = $4
           WHERE creator_id = $1 AND id = $2`,
          [creatorId, input.record.orderId, input.handoffResult, input.now],
        );
      await appendAudit(client, creatorId, {
        ...input.audit,
        projectId: input.record.snapshot.projectId,
      });
    });
  }

  async getOrderForPayment(orderId: string) {
    const result = await this.pool.query<{
      creator_id: string;
      project_id: string;
      snapshot: PurchaseSnapshot;
      product_ref: string;
      payment_status: PaymentStatus;
      fulfillment_status: FulfillmentStatus;
      reservation_id: string | null;
      creator_connection_id: string;
      confirmation_key: string | null;
      provider_session_id: string | null;
      checkout_nonce_hash: string | null;
      created_at: Date;
      mode: NonNullable<ConfirmationWork['mode']>;
    }>(
      `SELECT order_row.creator_id, order_row.project_id, order_row.snapshot,
              order_row.mode,
              order_row.snapshot->>'productRef' AS product_ref,
              order_row.payment_status, order_row.fulfillment_status, order_row.reservation_id,
              order_row.creator_connection_id,
              order_row.confirmation_key, session.provider_session_id,
              session.checkout_nonce_hash, order_row.created_at
       FROM commerce_order AS order_row
       JOIN checkout_session AS session
         ON session.creator_id = order_row.creator_id AND session.order_id = order_row.id
       WHERE order_row.id = $1`,
      [orderId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      orderId,
      creatorId: row.creator_id,
      projectId: row.project_id,
      provider: row.snapshot.provider,
      paymentStatus: row.payment_status,
      fulfillmentStatus: row.fulfillment_status,
      amountMinor: row.snapshot.priceMinor,
      currency: row.snapshot.currency,
      reservationId: row.reservation_id,
      creatorConnectionId: row.creator_connection_id,
      confirmationKey: row.confirmation_key,
      providerSessionId: row.provider_session_id,
      productRef: row.product_ref,
      createdAt: row.created_at,
      checkoutNonceHash: row.checkout_nonce_hash,
      mode: row.mode,
    };
  }

  async recordPaidNotice(
    input: Parameters<NonNullable<CommerceStore['recordPaidNotice']>>[0],
  ) {
    const order = input.order;
    if (input.creatorId !== order.creatorId)
      return { outcome: 'refused' as const, reason: 'tenant' as const };
    if (input.now.getTime() - order.createdAt.getTime() > 7 * 24 * 60 * 60_000)
      return { outcome: 'refused' as const, reason: 'late' as const };
    if (order.paymentStatus === 'paid')
      return {
        outcome: 'duplicate' as const,
        confirmationKey: order.confirmationKey ?? `confirm:${order.orderId}`,
      };
    if (order.paymentStatus !== 'pending')
      return { outcome: 'refused' as const, reason: 'state' as const };
    // A service names the key it carried through the creator's checkout page.
    // The dashboard resend is already the authenticated seller, so the server
    // does not need the secret to repeat the notice it stores.
    if (
      input.source === 'service' &&
      (input.checkoutKey === undefined ||
        order.checkoutNonceHash === null ||
        order.checkoutNonceHash === undefined ||
        sha256(input.checkoutKey) !== order.checkoutNonceHash)
    )
      return { outcome: 'refused' as const, reason: 'key' as const };

    return transaction(this.pool, async (client) => {
      const inserted = await client.query(
        `INSERT INTO paid_notice
          (creator_id, order_id, actor_id, source, received_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (creator_id, order_id) DO NOTHING
         RETURNING id`,
        [
          order.creatorId,
          order.orderId,
          input.actorId,
          input.source,
          input.now,
        ],
      );
      if (!inserted.rowCount)
        return {
          outcome: 'duplicate' as const,
          confirmationKey: `confirm:${order.orderId}`,
        };
      const confirmationKey =
        order.confirmationKey ?? `confirm:${order.orderId}`;
      await client.query(
        `UPDATE commerce_order
         SET payment_status = 'paid',
             fulfillment_status = 'pending_confirmation',
             confirmation_key = $2,
             confirmation_started_at = $3,
             confirmation_next_attempt_at = $3,
             paid_notice_actor_id = $4,
             paid_notice_at = $3,
             paid_amount_minor = $6,
             paid_currency = $7,
             updated_at = $3
         WHERE creator_id = $1 AND id = $5 AND payment_status = 'pending'`,
        [
          order.creatorId,
          confirmationKey,
          input.now,
          input.actorId,
          order.orderId,
          input.amountMinor,
          input.currency,
        ],
      );
      await client.query(
        `INSERT INTO commerce_confirmation_audit
          (creator_id, order_id, action, occurred_at)
         VALUES ($1, $2, 'payment_recorded', $3)`,
        [order.creatorId, order.orderId, input.now],
      );
      await commitCoupon(client, order.orderId, input.now);
      await appendAudit(client, order.creatorId, {
        ...input.audit,
        projectId: order.projectId,
      });
      return { outcome: 'paid' as const, confirmationKey };
    });
  }

  async quoteCoupon(input: {
    creatorId: string;
    sellableItemId: string;
    planVersionId: string;
    currency: string;
    priceMinor: number;
    code: string;
    now: Date;
  }) {
    const result = await this.pool.query<CouponRow>(
      `SELECT id, code, discount_type, percent, amount_minor, currency
       FROM coupon
       WHERE creator_id = $1 AND sellable_item_id = $2 AND normalized_code = $3
         AND active
         AND (starts_at IS NULL OR starts_at <= $4)
         AND (ends_at IS NULL OR ends_at > $4)
         AND length(provider_discount_ref) > 0
         AND (max_redemptions IS NULL
              OR reserved_count + redeemed_count < max_redemptions)`,
      [
        input.creatorId,
        input.sellableItemId,
        input.code.trim().toUpperCase(),
        input.now,
      ],
    );
    const row = result.rows[0];
    return row ? couponDiscount(row, input.priceMinor, input.currency) : null;
  }

  async releaseExpiredCoupons(now: Date): Promise<number> {
    return transaction(this.pool, async (client) => {
      const released = await client.query<{ coupon_id: string }>(
        `WITH expired AS (
           UPDATE coupon_redemption SET state = 'released'
           WHERE state = 'reserved' AND expires_at <= $1
           RETURNING coupon_id
         ), counted AS (
           SELECT coupon_id, count(*)::integer AS uses
           FROM expired GROUP BY coupon_id
         )
         UPDATE coupon SET reserved_count = coupon.reserved_count - counted.uses,
           updated_at = $1
         FROM counted WHERE coupon.id = counted.coupon_id
         RETURNING coupon.id AS coupon_id`,
        [now],
      );
      return released.rows.length;
    });
  }
  async releaseCoupon(orderId: string, now: Date): Promise<void> {
    await transaction(this.pool, async (client) => {
      const selected = await client.query<{ coupon_id: string }>(
        `SELECT coupon_id FROM coupon_redemption
         WHERE order_id = $1 AND state = 'reserved' FOR UPDATE`,
        [orderId],
      );
      const couponId = selected.rows[0]?.coupon_id;
      if (!couponId) return;
      await client.query(
        `UPDATE coupon SET reserved_count = reserved_count - 1, updated_at = $2
         WHERE id = $1`,
        [couponId, now],
      );
      await client.query(
        `UPDATE coupon_redemption SET state = 'released'
         WHERE order_id = $1`,
        [orderId],
      );
    });
  }

  async startReplacementReservation(input: {
    creatorId: string;
    orderId: string;
    now: Date;
    attemptKey: string;
    confirmationKey: string;
    audit: CommerceAudit;
  }) {
    return transaction(this.pool, async (client) => {
      const order = await client.query<{ id: string; project_id: string }>(
        `SELECT id, project_id FROM commerce_order WHERE creator_id = $1 AND id = $2
           AND payment_status = 'paid' AND fulfillment_status = 'pending_confirmation'
         FOR UPDATE`,
        [input.creatorId, input.orderId],
      );
      if (!order.rowCount)
        throw new CommerceError(
          'conflict',
          'order is not pending confirmation',
        );
      const result = await client.query<{
        reservation_id: string | null;
        expires_at: Date | null;
        state: 'pending' | 'reserved' | 'unavailable';
        attempt_key: string;
        confirmation_key: string;
      }>(
        `SELECT attempt_key, state, reservation_id, expires_at, confirmation_key
         FROM reservation_attempt
         WHERE creator_id = $1 AND order_id = $2 AND kind = 'replacement'
         FOR UPDATE`,
        [input.creatorId, input.orderId],
      );
      const existing = result.rows[0];
      if (existing) {
        await client.query(
          `UPDATE commerce_order SET confirmation_next_attempt_at = $3,
             updated_at = $3 WHERE creator_id = $1 AND id = $2
               AND payment_status = 'paid' AND fulfillment_status = 'pending_confirmation'`,
          [input.creatorId, input.orderId, input.now],
        );
        return {
          attemptKey: existing.attempt_key,
          confirmationKey: existing.confirmation_key,
          state: existing.state,
          reservationId: existing.reservation_id,
          expiresAt: existing.expires_at,
        };
      }
      await client.query(
        `INSERT INTO reservation_attempt
          (creator_id, order_id, attempt_key, kind, state, confirmation_key, updated_at)
         VALUES ($1, $2, $3, 'replacement', 'pending', $4, $5)`,
        [
          input.creatorId,
          input.orderId,
          input.attemptKey,
          input.confirmationKey,
          input.now,
        ],
      );
      await client.query(
        `UPDATE commerce_order SET confirmation_next_attempt_at = $3,
           confirmation_last_error = NULL, updated_at = $3
         WHERE creator_id = $1 AND id = $2`,
        [input.creatorId, input.orderId, input.now],
      );
      await appendAudit(client, input.creatorId, {
        ...input.audit,
        projectId: order.rows[0]!.project_id,
      });
      return {
        attemptKey: input.attemptKey,
        confirmationKey: input.confirmationKey,
        state: 'pending' as const,
        reservationId: null,
        expiresAt: null,
      };
    });
  }

  async saveReplacementReservation(input: {
    creatorId: string;
    orderId: string;
    now: Date;
    attemptKey: string;
    confirmationKey: string;
    result: { status: 'reserved'; reservationId: string; expiresAt: Date };
    audit: CommerceAudit;
  }) {
    return transaction(this.pool, async (client) => {
      const order = await client.query<{ id: string; project_id: string }>(
        `SELECT id, project_id FROM commerce_order WHERE creator_id = $1 AND id = $2
           AND payment_status = 'paid' AND fulfillment_status = 'pending_confirmation'
         FOR UPDATE`,
        [input.creatorId, input.orderId],
      );
      if (!order.rowCount)
        throw new CommerceError(
          'conflict',
          'order is not pending confirmation',
        );
      const selected = await client.query<{
        state: 'pending' | 'reserved' | 'unavailable';
        reservation_id: string | null;
        expires_at: Date | null;
        confirmation_key: string;
      }>(
        `SELECT state, reservation_id, expires_at, confirmation_key
         FROM reservation_attempt
         WHERE creator_id = $1 AND order_id = $2 AND attempt_key = $3
           AND kind = 'replacement'
         FOR UPDATE`,
        [input.creatorId, input.orderId, input.attemptKey],
      );
      const attempt = selected.rows[0];
      if (!attempt || attempt.confirmation_key !== input.confirmationKey)
        throw new CommerceError('conflict', 'replacement attempt changed');
      if (attempt.state === 'reserved') {
        if (
          attempt.reservation_id === input.result.reservationId &&
          attempt.expires_at?.getTime() === input.result.expiresAt.getTime()
        )
          return {
            attemptKey: input.attemptKey,
            confirmationKey: attempt.confirmation_key,
            state: attempt.state,
            reservationId: attempt.reservation_id,
            expiresAt: attempt.expires_at,
          };
        throw new CommerceError('conflict', 'replacement result changed');
      }
      if (attempt.state !== 'pending')
        throw new CommerceError('conflict', 'replacement result changed');
      const reservationId = input.result.reservationId;
      const expiresAt = input.result.expiresAt;
      await client.query(
        `UPDATE reservation_attempt SET state = 'reserved', reservation_id = $4,
           expires_at = $5, updated_at = $6
         WHERE creator_id = $1 AND order_id = $2 AND attempt_key = $3`,
        [
          input.creatorId,
          input.orderId,
          input.attemptKey,
          reservationId,
          expiresAt,
          input.now,
        ],
      );
      const updated = await client.query(
        `UPDATE commerce_order SET reservation_id = $3, reservation_expires_at = $4,
           confirmation_key = $5, confirmation_next_attempt_at = $6,
           confirmation_last_error = NULL, updated_at = $6
         WHERE creator_id = $1 AND id = $2
           AND payment_status = 'paid' AND fulfillment_status = 'pending_confirmation'`,
        [
          input.creatorId,
          input.orderId,
          reservationId,
          expiresAt,
          input.confirmationKey,
          input.now,
        ],
      );
      if (updated.rowCount !== 1)
        throw new CommerceError(
          'conflict',
          'order is not pending confirmation',
        );
      await appendAudit(client, input.creatorId, {
        ...input.audit,
        projectId: order.rows[0]!.project_id,
      });
      return {
        attemptKey: input.attemptKey,
        confirmationKey: input.confirmationKey,
        state: input.result.status,
        reservationId,
        expiresAt,
      };
    });
  }

  async markReplacementUnavailable(input: {
    creatorId: string;
    orderId: string;
    now: Date;
    attemptKey: string;
    confirmationKey: string;
    audit: CommerceAudit;
  }): Promise<void> {
    return transaction(this.pool, async (client) => {
      const order = await client.query<{ id: string; project_id: string }>(
        `SELECT id, project_id FROM commerce_order WHERE creator_id = $1 AND id = $2
           AND payment_status = 'paid' AND fulfillment_status = 'pending_confirmation'
         FOR UPDATE`,
        [input.creatorId, input.orderId],
      );
      if (!order.rowCount)
        throw new CommerceError(
          'conflict',
          'order is not pending confirmation',
        );
      const attempt = await client.query(
        `UPDATE reservation_attempt SET state = 'unavailable', updated_at = $5
         WHERE creator_id = $1 AND order_id = $2 AND attempt_key = $3
           AND confirmation_key = $4 AND kind = 'replacement' AND state = 'pending'`,
        [
          input.creatorId,
          input.orderId,
          input.attemptKey,
          input.confirmationKey,
          input.now,
        ],
      );
      if (attempt.rowCount !== 1)
        throw new CommerceError(
          'conflict',
          'replacement attempt is not pending',
        );
      const changed = await client.query(
        `UPDATE commerce_order SET fulfillment_status = 'resolution_required',
           confirmation_next_attempt_at = NULL,
           confirmation_last_error = 'replacement reservation unavailable',
           updated_at = $3 WHERE creator_id = $1 AND id = $2`,
        [input.creatorId, input.orderId, input.now],
      );
      if (changed.rowCount !== 1)
        throw new CommerceError(
          'conflict',
          'order is not pending confirmation',
        );
      await client.query(
        `INSERT INTO commerce_confirmation_audit (creator_id, order_id, action, occurred_at)
         VALUES ($1, $2, 'resolution_required', $3)`,
        [input.creatorId, input.orderId, input.now],
      );
      await client.query(
        `INSERT INTO commerce_alert (creator_id, order_id, type, created_at, next_attempt_at)
         VALUES ($1, $2, 'replacement_unavailable', $3, $3)
         ON CONFLICT (creator_id, order_id, type) DO NOTHING`,
        [input.creatorId, input.orderId, input.now],
      );
      await appendAudit(client, input.creatorId, {
        ...input.audit,
        projectId: order.rows[0]!.project_id,
      });
    });
  }

  async setResolutionRequired(input: {
    creatorId: string;
    orderId: string;
    now: Date;
    reason: string;
    audit: CommerceAudit;
  }): Promise<void> {
    return transaction(this.pool, async (client) => {
      const changed = await client.query<{ project_id: string }>(
        `UPDATE commerce_order SET fulfillment_status = 'resolution_required',
           confirmation_next_attempt_at = NULL, confirmation_last_error = $3,
           updated_at = $4 WHERE creator_id = $1 AND id = $2
             AND payment_status = 'paid' AND fulfillment_status = 'pending_confirmation'
         RETURNING project_id`,
        [input.creatorId, input.orderId, input.reason.slice(0, 500), input.now],
      );
      if (!changed.rowCount) return;
      await client.query(
        `INSERT INTO commerce_confirmation_audit (creator_id, order_id, action, occurred_at)
         VALUES ($1, $2, 'resolution_required', $3)`,
        [input.creatorId, input.orderId, input.now],
      );
      await client.query(
        `INSERT INTO commerce_alert (creator_id, order_id, type, created_at, next_attempt_at)
         VALUES ($1, $2, 'resolution_required', $3, $3)
         ON CONFLICT (creator_id, order_id, type) DO NOTHING`,
        [input.creatorId, input.orderId, input.now],
      );
      await appendAudit(client, input.creatorId, {
        ...input.audit,
        projectId: changed.rows[0]!.project_id,
      });
    });
  }

  async claimDueConfirmations(
    now: Date,
    limit: number,
  ): Promise<ConfirmationWork[]> {
    return transaction(this.pool, async (client) => {
      const due = await client.query<{
        creator_id: string;
        id: string;
        creator_connection_id: string;
        product_ref: string;
        reservation_id: string | null;
        confirmation_key: string | null;
        replacement_attempt_key: string | null;
        replacement_confirmation_key: string | null;
        replacement_state: 'pending' | 'reserved' | 'unavailable' | null;
        replacement_reservation_id: string | null;
        replacement_expires_at: Date | null;
        run_id: string | null;
        mode: NonNullable<ConfirmationWork['mode']>;
        params: Record<string, string> | null;
        service_url: string | null;
      }>(
        `SELECT order_row.creator_id, order_row.id, order_row.creator_connection_id,
                order_row.snapshot->>'productRef' AS product_ref,
                order_row.mode,
                order_row.snapshot->'handoffParams' AS params,
                order_row.snapshot->>'serviceUrl' AS service_url,
                order_row.reservation_id, order_row.confirmation_key,
                attempt.attempt_key AS replacement_attempt_key,
                attempt.confirmation_key AS replacement_confirmation_key,
                attempt.state AS replacement_state,
                attempt.reservation_id AS replacement_reservation_id,
                attempt.expires_at AS replacement_expires_at,
                (SELECT log.correlation_id FROM audit_log AS log
                 WHERE log.entity_id = order_row.id::text
                   AND log.correlation_id IS NOT NULL
                 ORDER BY log.id LIMIT 1) AS run_id
         FROM commerce_order AS order_row
         LEFT JOIN reservation_attempt AS attempt ON attempt.creator_id = order_row.creator_id
           AND attempt.order_id = order_row.id AND attempt.kind = 'replacement'
         WHERE order_row.payment_status = 'paid' AND order_row.fulfillment_status = 'pending_confirmation'
           AND order_row.confirmation_next_attempt_at <= $1
         ORDER BY order_row.confirmation_next_attempt_at
         LIMIT $2 FOR UPDATE OF order_row SKIP LOCKED`,
        [now, limit],
      );
      const rows = due.rows;
      for (const row of rows) {
        await client.query(
          `UPDATE commerce_order SET confirmation_attempts = confirmation_attempts + 1,
             confirmation_next_attempt_at = $3::timestamptz + (LEAST(300000, 1000 * power(2, LEAST(confirmation_attempts, 8))) * interval '1 millisecond'),
             updated_at = $3
           WHERE creator_id = $1 AND id = $2`,
          [row.creator_id, row.id, now],
        );
      }
      return rows.map((row) => ({
        creatorId: row.creator_id,
        orderId: row.id,
        creatorConnectionId: row.creator_connection_id,
        productRef: row.product_ref,
        reservationId: row.reservation_id,
        confirmationKey: row.confirmation_key,
        replacement: row.replacement_attempt_key
          ? {
              attemptKey: row.replacement_attempt_key,
              confirmationKey: row.replacement_confirmation_key!,
              state: row.replacement_state!,
              reservationId: row.replacement_reservation_id,
              expiresAt: row.replacement_expires_at,
            }
          : null,
        runId: row.run_id,
        mode: row.mode,
        params: row.params ?? {},
        serviceUrl: row.service_url,
      }));
    });
  }

  async recordConfirmationFailure(input: {
    creatorId: string;
    orderId: string;
    now: Date;
    error: string;
  }): Promise<{ alert: boolean; creatorId: string }> {
    return transaction(this.pool, async (client) => {
      const result = await client.query<{
        confirmation_started_at: Date | null;
        confirmation_alerted_at: Date | null;
      }>(
        `SELECT confirmation_started_at, confirmation_alerted_at
         FROM commerce_order WHERE creator_id = $1 AND id = $2 FOR UPDATE`,
        [input.creatorId, input.orderId],
      );
      const order = result.rows[0];
      if (!order) throw new CommerceError('not_found', 'order not found');
      const alert =
        order.confirmation_started_at !== null &&
        order.confirmation_alerted_at === null &&
        input.now.getTime() - order.confirmation_started_at.getTime() >=
          15 * 60_000;
      await client.query(
        `UPDATE commerce_order SET confirmation_last_error = $3,
           confirmation_alerted_at = CASE WHEN $4 THEN $5 ELSE confirmation_alerted_at END,
           updated_at = $5 WHERE creator_id = $1 AND id = $2`,
        [
          input.creatorId,
          input.orderId,
          input.error.slice(0, 500),
          alert,
          input.now,
        ],
      );
      await client.query(
        `INSERT INTO commerce_confirmation_audit (creator_id, order_id, action, occurred_at)
         VALUES ($1, $2, 'confirmation_failed', $3)`,
        [input.creatorId, input.orderId, input.now],
      );
      if (alert)
        await client.query(
          `INSERT INTO commerce_alert (creator_id, order_id, type, created_at, next_attempt_at)
           VALUES ($1, $2, 'confirmation_pending', $3, $3)
           ON CONFLICT (creator_id, order_id, type) DO NOTHING`,
          [input.creatorId, input.orderId, input.now],
        );
      return { alert, creatorId: input.creatorId };
    });
  }

  async claimDueAlerts(now: Date, limit: number): Promise<CommerceAlert[]> {
    const result = await this.pool.query<{
      creator_id: string;
      order_id: string;
      type: CommerceAlert['type'];
    }>(
      `WITH due AS (
         SELECT creator_id, order_id, type FROM commerce_alert
         WHERE delivered_at IS NULL AND next_attempt_at <= $1
         ORDER BY next_attempt_at
         LIMIT $2
         FOR UPDATE SKIP LOCKED
       )
       UPDATE commerce_alert AS alert
       SET attempts = alert.attempts + 1,
           next_attempt_at = $1::timestamptz + (
             LEAST(300000, 1000 * power(2, LEAST(alert.attempts, 8)))
             * interval '1 millisecond')
       FROM due
       WHERE alert.creator_id = due.creator_id
         AND alert.order_id = due.order_id
         AND alert.type = due.type
       RETURNING alert.creator_id, alert.order_id, alert.type`,
      [now, limit],
    );
    return result.rows.map((row) => ({
      creatorId: row.creator_id,
      orderId: row.order_id,
      type: row.type,
    }));
  }

  async markAlertDelivered(
    alert: CommerceAlert & { now: Date },
  ): Promise<void> {
    await this.pool.query(
      `UPDATE commerce_alert SET delivered_at = $4
       WHERE creator_id = $1 AND order_id = $2 AND type = $3
         AND delivered_at IS NULL`,
      [alert.creatorId, alert.orderId, alert.type, alert.now],
    );
  }

  async recordAlertFailure(
    alert: CommerceAlert & { error: string },
  ): Promise<void> {
    await this.pool.query(
      `UPDATE commerce_alert SET last_error = $4
       WHERE creator_id = $1 AND order_id = $2 AND type = $3
         AND delivered_at IS NULL`,
      [alert.creatorId, alert.orderId, alert.type, alert.error.slice(0, 500)],
    );
  }

  async completeFulfillment(input: {
    creatorId: string;
    orderId: string;
    reservationId: string;
    confirmationKey: string;
    codeHash: string;
    codeCiphertext: string;
    now: Date;
    audit: CommerceAudit;
  }): Promise<{ claimId: string }> {
    return transaction(this.pool, async (client) => {
      const result = await client.query<{
        project_id: string;
        payment_status: PaymentStatus;
        fulfillment_status: FulfillmentStatus;
        reservation_id: string | null;
        confirmation_key: string | null;
        claim_id: string | null;
        mode: NonNullable<ConfirmationWork['mode']>;
      }>(
        `SELECT project_id, payment_status, fulfillment_status, reservation_id,
                confirmation_key, claim_id, mode
         FROM commerce_order WHERE creator_id = $1 AND id = $2 FOR UPDATE`,
        [input.creatorId, input.orderId],
      );
      const order = result.rows[0];
      if (!order) throw new CommerceError('not_found', 'order not found');
      if (
        order.payment_status !== 'paid' ||
        order.reservation_id !== input.reservationId ||
        order.confirmation_key !== input.confirmationKey
      )
        throw new CommerceError(
          'conflict',
          'payment and reservation are not confirmed',
        );
      if (order.fulfillment_status === 'resolution_required')
        throw new CommerceError(
          'conflict',
          'order requires creator resolution',
        );
      if (order.fulfillment_status !== 'fulfilled') {
        await client.query(
          `UPDATE commerce_order SET fulfillment_status = 'fulfilled',
             confirmation_next_attempt_at = NULL, updated_at = $3
           WHERE creator_id = $1 AND id = $2`,
          [input.creatorId, input.orderId, input.now],
        );
        await client.query(
          `INSERT INTO commerce_confirmation_audit
            (creator_id, order_id, action, occurred_at)
           VALUES ($1, $2, 'reservation_consumed', $3)`,
          [input.creatorId, input.orderId, input.now],
        );
        await appendAudit(client, input.creatorId, {
          ...input.audit,
          projectId: order.project_id,
        });
      }
      if (order.claim_id) return { claimId: order.claim_id };
      const claim = await client.query<{ id: string }>(
        `INSERT INTO claim_code
          (creator_id, order_id, code_hash, code_ciphertext, created_at, mode)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [
          input.creatorId,
          input.orderId,
          input.codeHash,
          input.codeCiphertext,
          input.now,
          order.mode,
        ],
      );
      const claimId = claim.rows[0]?.id;
      if (!claimId) throw new Error('claim was not created');
      await client.query(
        'UPDATE commerce_order SET claim_id = $3 WHERE creator_id = $1 AND id = $2',
        [input.creatorId, input.orderId, claimId],
      );
      await appendAudit(client, input.creatorId, {
        ...input.audit,
        entityType: 'claim',
        action: 'claim_issued',
        before: {},
        after: { state: 'claimable' },
      });
      return { claimId };
    });
  }

  async redeemClaim(input: {
    codeHash: string;
    clientHash: string;
    accessSecretHash: string;
    accessSecretCiphertext: string;
    now: Date;
    audit: RedemptionAudit;
  }): Promise<ClaimRedemptionResult> {
    return transaction(this.pool, async (client) => {
      const windowStart = new Date(input.now.getTime() - claimRateWindowMs);
      const clientAttempts = await client.query<{ attempts: number }>(
        `SELECT count(*)::int AS attempts FROM claim_attempt
         WHERE client_hash = $1 AND attempted_at > $2`,
        [input.clientHash, windowStart],
      );
      if ((clientAttempts.rows[0]?.attempts ?? 0) >= claimClientAttemptLimit)
        return { status: 'rate_limited' };

      const claim = await client.query<{
        id: string;
        creator_id: string;
        project_id: string;
        redeemed_at: Date | null;
        order_id: string;
        plan_version_id: string;
        quota: string;
        validity_seconds: string;
        service_url: string | null;
      }>(
        `SELECT claim.id, claim.creator_id, order_row.project_id, claim.redeemed_at,
                order_row.id AS order_id, order_row.plan_version_id,
                order_row.snapshot->>'quota' AS quota,
                order_row.snapshot->>'validitySeconds' AS validity_seconds,
                order_row.snapshot->>'offerServiceUrl' AS service_url
         FROM claim_code AS claim
         JOIN commerce_order AS order_row
           ON order_row.creator_id = claim.creator_id
          AND order_row.id = claim.order_id
         WHERE claim.code_hash = $1
         FOR UPDATE OF claim`,
        [input.codeHash],
      );
      const row = claim.rows[0];
      if (row) {
        const creatorAttempts = await client.query<{ attempts: number }>(
          `SELECT count(*)::int AS attempts FROM claim_attempt
           WHERE creator_id = $1 AND attempted_at > $2`,
          [row.creator_id, windowStart],
        );
        if (
          (creatorAttempts.rows[0]?.attempts ?? 0) >= claimCreatorAttemptLimit
        )
          return { status: 'rate_limited' };
        if (row.redeemed_at !== null) {
          await recordClaimAttempt(client, row.creator_id, input, 'redeemed');
          return { status: 'already_redeemed' };
        }
      }

      const failures = await client.query<{ attempts: number }>(
        `SELECT count(*)::int AS attempts FROM claim_attempt
         WHERE code_hash = $1 AND outcome = 'invalid'`,
        [input.codeHash],
      );
      if ((failures.rows[0]?.attempts ?? 0) >= claimFailedAttemptLimit) {
        await recordClaimAttempt(
          client,
          row?.creator_id ?? null,
          input,
          'locked',
        );
        return { status: 'locked' };
      }
      if (!row) {
        await recordClaimAttempt(client, null, input, 'invalid');
        return { status: 'not_found' };
      }

      const expiresAt = new Date(
        input.now.getTime() + Number(row.validity_seconds) * 1000,
      );
      await recordClaimAttempt(client, row.creator_id, input, 'success');
      await client.query(
        'UPDATE claim_code SET redeemed_at = $1 WHERE id = $2',
        [input.now, row.id],
      );
      const entitlement = await client.query<{ id: string }>(
        `INSERT INTO entitlement
          (creator_id, project_id, order_id, plan_version_id, quota, expires_at,
           access_secret_hash, access_secret_ciphertext, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [
          row.creator_id,
          row.project_id,
          row.order_id,
          row.plan_version_id,
          row.quota,
          expiresAt,
          input.accessSecretHash,
          input.accessSecretCiphertext,
          input.now,
        ],
      );
      const entitlementId = entitlement.rows[0]?.id;
      if (!entitlementId) throw new Error('entitlement was not created');
      await appendAudit(client, row.creator_id, {
        actorType: 'buyer',
        actorId: input.audit.actorId,
        entityType: 'claim',
        entityId: row.id,
        action: 'claim_redeemed',
        before: { redeemedAt: null },
        after: { redeemedAt: input.now },
        payloadHash: input.audit.payloadHash,
        idempotencyKeyHash: input.audit.idempotencyKeyHash,
        occurredAt: input.now,
        projectId: row.project_id,
        correlationId: input.audit.correlationId ?? null,
      });
      await appendAudit(
        client,
        row.creator_id,
        {
          actorType: 'buyer',
          actorId: input.audit.actorId,
          entityType: 'entitlement',
          entityId: entitlementId,
          action: 'entitlement_created',
          before: {},
          after: { state: 'active', expiresAt },
          payloadHash: input.audit.payloadHash,
          idempotencyKeyHash: input.audit.idempotencyKeyHash,
          occurredAt: input.now,
          projectId: row.project_id,
          correlationId: input.audit.correlationId ?? null,
        },
        entitlementId,
      );
      return {
        status: 'redeemed',
        claimId: row.id,
        orderId: row.order_id,
        entitlementId,
        expiresAt,
        serviceUrl: row.service_url,
      };
    });
  }

  async findClaimPreview(input: {
    codeHash: string;
  }): Promise<ClaimPreviewRecord | null> {
    const result = await this.pool.query<{
      snapshot: PurchaseSnapshot;
      created_at: Date;
      seller_name: string | null;
    }>(
      `SELECT order_row.snapshot, order_row.created_at,
              COALESCE(creator.display_name, project.name) AS seller_name
       FROM claim_code AS claim
       JOIN commerce_order AS order_row
         ON order_row.creator_id = claim.creator_id
        AND order_row.id = claim.order_id
       JOIN creator ON creator.id = claim.creator_id
       JOIN project
         ON project.creator_id = claim.creator_id
        AND project.id = order_row.project_id
       WHERE claim.code_hash = $1 AND claim.redeemed_at IS NULL`,
      [input.codeHash],
    );
    const row = result.rows[0];
    if (!row) return null;
    const metadata = row.snapshot.metadata as {
      name?: unknown;
      description?: unknown;
      image_url?: unknown;
    };
    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    return {
      itemName: text(metadata.name) || row.snapshot.slug,
      itemDescription: text(metadata.description),
      itemImageUrl: text(metadata.image_url),
      priceMinor: row.snapshot.priceMinor,
      currency: row.snapshot.currency,
      quota: row.snapshot.quota,
      quotaUnit: row.snapshot.quotaUnit,
      validitySeconds: row.snapshot.validitySeconds,
      sellerName: row.seller_name ?? '',
      endpointUrl: row.snapshot.endpointUrl,
      createdAt: row.created_at,
    };
  }

  async findTicketItem(input: {
    creatorId: string;
    projectId: string;
    sellableItemId: string;
  }): Promise<TicketItemRecord | null> {
    const result = await this.pool.query<TicketItemRow>(
      `${ticketItemSelect}
       WHERE item.creator_id = $1 AND item.project_id = $2 AND item.id = $3`,
      [input.creatorId, input.projectId, input.sellableItemId],
    );
    const row = result.rows[0];
    return row ? ticketItemRecord(row) : null;
  }

  async createTicket(
    input: Parameters<NonNullable<CommerceStore['createTicket']>>[0],
  ): Promise<TicketRecord> {
    return transaction(this.pool, async (client) => {
      // The mint holds a session advisory lock keyed by this same value before
      // it reserves, so a concurrent repeat never reaches this insert.
      const prior = await getTicketByMintKey(
        client,
        input.item.creatorId,
        input.idempotencyKeyHash,
      );
      if (prior) return prior;

      const current = await client.query<TicketItemRow>(
        `${ticketItemSelect}
         WHERE item.creator_id = $1 AND item.project_id = $2 AND item.id = $3
         FOR SHARE OF item, project`,
        [input.item.creatorId, input.item.projectId, input.item.sellableItemId],
      );
      const item = current.rows[0] ? ticketItemRecord(current.rows[0]) : null;
      if (!item) throw new CommerceError('not_found', 'item not found');
      const sale = deriveOnSale({
        project: {
          stage: item.projectStage,
          mode: item.projectMode,
          config: item.projectConfig,
        },
        plan: item.plan,
        offer: { stage: item.offerStage },
      });
      if (!sale.on_sale)
        throw new CommerceError(sale.reason_code, sale.reason, sale.fix_url);
      if (
        !item.planCurrent ||
        !item.publishedAt ||
        !item.displayMetadata ||
        !item.displayMetadata.name ||
        !item.displayMetadata.image_url ||
        !item.creatorConnectionId
      )
        throw new CommerceError(
          'invalid_request',
          'ticket item is not sellable',
        );
      const active = item.projectConfig[item.projectMode];
      const snapshot: PurchaseSnapshot = {
        sellableItemId: item.sellableItemId,
        creatorId: item.creatorId,
        projectId: item.projectId,
        slug: item.slug,
        productRef: item.productRef,
        planVersionId: item.planVersionId,
        provider: item.provider,
        creatorConnectionId: item.creatorConnectionId,
        endpointUrl: item.endpointUrl,
        priceMinor: input.amountMinor,
        currency: item.currency,
        quota: item.quota,
        quotaUnit: item.quotaUnit,
        validitySeconds: item.validitySeconds,
        metadata: item.displayMetadata,
        originalPriceMinor: item.priceMinor,
        discountMinor: 0,
        providerPriceId: null,
        checkoutUrl: null,
        couponId: null,
        couponCode: null,
        mode: item.projectMode,
        paymentPath: active.payment_path,
        handoffUrl: active.checkout_url,
        handoffParams: active.params,
        handoffResult: null,
        serviceUrl: active.service_url,
        offerServiceUrl: item.offerServiceUrl,
      };
      const order = await client.query<{ id: string }>(
        `INSERT INTO commerce_order
          (creator_id, project_id, sellable_item_id, plan_version_id,
           creator_connection_id, snapshot, mode,
           payment_status, fulfillment_status, reservation_id,
           reservation_expires_at, confirmation_key, source, attestor_id,
           attested_at, payment_code, channel, paid_amount_minor,
           paid_currency, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'paid', 'awaiting_reservation',
           $8, $9, $10, 'direct_sale', $11, $12, $13, $14, $15, $16, $12, $12)
         RETURNING id`,
        [
          item.creatorId,
          item.projectId,
          item.sellableItemId,
          item.planVersionId,
          item.creatorConnectionId,
          snapshot,
          item.projectMode,
          input.reservationId,
          input.reservationExpiresAt,
          input.confirmationKey,
          input.attestorId,
          input.now,
          input.paymentCode,
          input.channel,
          input.amountMinor,
          item.currency,
        ],
      );
      const orderId = order.rows[0]?.id;
      if (!orderId) throw new Error('ticket order was not created');
      const ticket = await client.query<{ id: string }>(
        `INSERT INTO ticket
          (creator_id, project_id, sellable_item_id, order_id, token_hash,
           token_nonce, mint_idempotency_key_hash, state, attestor_id,
           amount_minor, currency, payment_code, channel, reservation_id,
           reservation_expires_at, created_at, expires_at, mode)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9, $10, $11, $12,
           $13, $14, $15, $16, $17)
         RETURNING id`,
        [
          item.creatorId,
          item.projectId,
          item.sellableItemId,
          orderId,
          input.tokenHash,
          input.tokenNonce,
          input.idempotencyKeyHash,
          input.attestorId,
          input.amountMinor,
          item.currency,
          input.paymentCode,
          input.channel,
          input.reservationId,
          input.reservationExpiresAt,
          input.now,
          input.expiresAt,
          item.projectMode,
        ],
      );
      const ticketId = ticket.rows[0]?.id;
      if (!ticketId) throw new Error('ticket row was not created');

      await appendAudit(client, item.creatorId, {
        ...input.audit,
        entityType: 'order',
        entityId: orderId,
        action: 'order_attested_paid',
        projectId: item.projectId,
      });
      await appendAudit(client, item.creatorId, {
        ...input.audit,
        entityId: ticketId,
        projectId: item.projectId,
      });
      // The ticket now carries the idempotency result; the in-progress claim
      // goes with the transaction that created it.
      await client.query(
        `DELETE FROM ticket_mint
         WHERE creator_id = $1 AND idempotency_key_hash = $2`,
        [item.creatorId, input.idempotencyKeyHash],
      );
      return getTicketById(client, ticketId);
    });
  }

  async findTicketByTokenHash(tokenHash: string): Promise<TicketRecord | null> {
    const result = await this.pool.query<TicketRow>(
      `SELECT ${ticketColumns} FROM ticket ${ticketJoins}
       WHERE ticket.token_hash = $1`,
      [tokenHash],
    );
    const row = result.rows[0];
    return row ? ticketRecord(row) : null;
  }

  async expireTicket(input: {
    ticketId: string;
    creatorId: string;
    projectId: string;
    now: Date;
  }): Promise<void> {
    await transaction(this.pool, async (client) => {
      const expired = await client.query(
        `UPDATE ticket
         SET state = 'expired', token_hash = NULL, token_nonce = NULL
         WHERE id = $1 AND creator_id = $2 AND state = 'active'
         RETURNING id`,
        [input.ticketId, input.creatorId],
      );
      if (!expired.rowCount) return;
      await appendAudit(client, input.creatorId, {
        actorType: 'system',
        actorId: 'ticket-expiry',
        entityType: 'ticket',
        entityId: input.ticketId,
        action: 'ticket_expired',
        before: { state: 'active' },
        after: { state: 'expired' },
        payloadHash: sha256(input.ticketId),
        idempotencyKeyHash: sha256(`expired:${input.ticketId}`),
        occurredAt: input.now,
        projectId: input.projectId,
      });
    });
  }

  /** Expire due tickets in the commerce sweep, one audit row per ticket. */
  async expireTickets(input: { now: Date; limit: number }): Promise<number> {
    return transaction(this.pool, async (client) => {
      const due = await client.query<{
        id: string;
        creator_id: string;
        project_id: string;
      }>(
        `SELECT id, creator_id, project_id FROM ticket
         WHERE state = 'active' AND expires_at <= $1
         ORDER BY expires_at
         LIMIT $2
         FOR UPDATE SKIP LOCKED`,
        [input.now, input.limit],
      );
      for (const row of due.rows) {
        await client.query(
          `UPDATE ticket
           SET state = 'expired', token_hash = NULL, token_nonce = NULL
           WHERE id = $1`,
          [row.id],
        );
        await appendAudit(client, row.creator_id, {
          actorType: 'system',
          actorId: 'ticket-expiry',
          entityType: 'ticket',
          entityId: row.id,
          action: 'ticket_expired',
          before: { state: 'active' },
          after: { state: 'expired' },
          payloadHash: sha256(row.id),
          idempotencyKeyHash: sha256(`expired:${row.id}`),
          occurredAt: input.now,
          projectId: row.project_id,
        });
      }
      return due.rowCount ?? 0;
    });
  }

  async findTicketByMintKey(input: {
    creatorId: string;
    idempotencyKeyHash: string;
  }): Promise<TicketRecord | null> {
    return getTicketByMintKey(
      this.pool,
      input.creatorId,
      input.idempotencyKeyHash,
    );
  }

  /**
   * Claim a mint's idempotency key in one short transaction, so the mint can
   * release its connection before the creator call. A repeat sees `busy` and
   * waits for the ticket; a claim whose lease passed may be taken over.
   */
  async claimTicketMint(input: {
    creatorId: string;
    idempotencyKeyHash: string;
    now: Date;
    leaseUntil: Date;
  }): Promise<TicketMintClaim> {
    return transaction(this.pool, async (client) => {
      const prior = await getTicketByMintKey(
        client,
        input.creatorId,
        input.idempotencyKeyHash,
      );
      if (prior) return { status: 'prior', ticket: prior };
      const claimed = await client.query(
        `INSERT INTO ticket_mint (creator_id, idempotency_key_hash, expires_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (creator_id, idempotency_key_hash)
         DO UPDATE SET expires_at = EXCLUDED.expires_at
         WHERE ticket_mint.expires_at <= $4
         RETURNING creator_id`,
        [
          input.creatorId,
          input.idempotencyKeyHash,
          input.leaseUntil,
          input.now,
        ],
      );
      if (!claimed.rowCount) return { status: 'busy' };
      // The prior owner may have committed its ticket between the read above
      // and this insert; the ticket wins over the fresh claim.
      const raced = await getTicketByMintKey(
        client,
        input.creatorId,
        input.idempotencyKeyHash,
      );
      if (raced) {
        await client.query(
          `DELETE FROM ticket_mint
           WHERE creator_id = $1 AND idempotency_key_hash = $2`,
          [input.creatorId, input.idempotencyKeyHash],
        );
        return { status: 'prior', ticket: raced };
      }
      return { status: 'claimed' };
    });
  }

  async releaseTicketMint(input: {
    creatorId: string;
    idempotencyKeyHash: string;
    leaseUntil: Date;
  }): Promise<void> {
    await this.pool.query(
      `DELETE FROM ticket_mint
       WHERE creator_id = $1 AND idempotency_key_hash = $2
         AND expires_at = $3`,
      [input.creatorId, input.idempotencyKeyHash, input.leaseUntil],
    );
  }

  async spendTicket(
    input: Parameters<NonNullable<CommerceStore['spendTicket']>>[0],
  ): Promise<TicketSpendResult> {
    return transaction(this.pool, async (client) => {
      const selected = await client.query<{
        state: TicketRecord['state'];
        expires_at: Date;
        creator_id: string;
        project_id: string;
        order_id: string;
        plan_version_id: string;
        payment_status: PaymentStatus;
        source: 'platform_checkout' | 'direct_sale';
        quota: string;
        validity_seconds: string;
        mode: NonNullable<ConfirmationWork['mode']>;
      }>(
        `SELECT ticket.state, ticket.expires_at, ticket.creator_id,
                ticket.project_id, ticket.order_id, order_row.plan_version_id,
                order_row.payment_status, order_row.source, ticket.mode,
                (order_row.snapshot->>'quota')::bigint AS quota,
                (order_row.snapshot->>'validitySeconds')::bigint
                  AS validity_seconds
         FROM ticket
         JOIN commerce_order AS order_row
           ON order_row.creator_id = ticket.creator_id
          AND order_row.id = ticket.order_id
         WHERE ticket.id = $1
         FOR UPDATE OF ticket, order_row`,
        [input.ticketId],
      );
      const row = selected.rows[0];
      if (!row) return { status: 'spent_elsewhere' };
      if (row.state !== 'active')
        return {
          status: row.state === 'expired' ? 'expired' : 'spent_elsewhere',
        };
      if (ticketExpired(row.expires_at, input.now)) {
        await client.query(
          `UPDATE ticket
           SET state = 'expired', token_hash = NULL, token_nonce = NULL
           WHERE id = $1`,
          [input.ticketId],
        );
        await appendAudit(client, row.creator_id, {
          actorType: 'system',
          actorId: 'ticket-expiry',
          entityType: 'ticket',
          entityId: input.ticketId,
          action: 'ticket_expired',
          before: { state: 'active' },
          after: { state: 'expired' },
          payloadHash: sha256(input.ticketId),
          idempotencyKeyHash: sha256(`expired:${input.ticketId}`),
          occurredAt: input.now,
          projectId: row.project_id,
        });
        return { status: 'expired' };
      }
      if (row.payment_status !== 'paid' || row.source !== 'direct_sale')
        throw new CommerceError('conflict', 'ticket is not ready to be spent');

      await client.query(
        `UPDATE commerce_order
         SET reservation_id = $2, reservation_expires_at = $3,
             confirmation_key = $4, fulfillment_status = 'fulfilled',
             updated_at = $5
         WHERE creator_id = $1 AND id = $6`,
        [
          row.creator_id,
          input.reservationId,
          input.reservationExpiresAt,
          input.confirmationKey,
          input.now,
          row.order_id,
        ],
      );
      await client.query(
        `UPDATE ticket
         SET state = 'spent', spend_kind = $2, spent_at = $3,
             token_hash = NULL, token_nonce = NULL
         WHERE id = $1`,
        [input.ticketId, input.kind, input.now],
      );

      let entitlementId: string | undefined;
      let claimId: string | undefined;
      let expiresAt: Date | undefined;
      if (input.kind === 'redeem') {
        if (!input.accessSecretHash)
          throw new CommerceError(
            'invalid_request',
            'access secret is missing',
          );
        expiresAt = new Date(
          input.now.getTime() + Number(row.validity_seconds) * 1000,
        );
        const entitlement = await client.query<{ id: string }>(
          `INSERT INTO entitlement
            (creator_id, project_id, order_id, plan_version_id, quota,
             expires_at, access_secret_hash, access_secret_ciphertext, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id`,
          [
            row.creator_id,
            row.project_id,
            row.order_id,
            row.plan_version_id,
            row.quota,
            expiresAt,
            input.accessSecretHash,
            input.accessSecretCiphertext ?? null,
            input.now,
          ],
        );
        entitlementId = entitlement.rows[0]?.id;
        if (!entitlementId) throw new Error('entitlement was not created');
        await appendAudit(
          client,
          row.creator_id,
          {
            actorType: 'buyer',
            actorId: input.audit.actorId,
            entityType: 'entitlement',
            entityId: entitlementId,
            action: 'entitlement_created',
            before: {},
            after: { state: 'active', expiresAt, source: 'direct_sale' },
            payloadHash: input.audit.payloadHash,
            idempotencyKeyHash: input.audit.idempotencyKeyHash,
            occurredAt: input.now,
            projectId: row.project_id,
            correlationId: input.audit.correlationId ?? null,
          },
          entitlementId,
        );
      } else {
        if (!input.codeHash || !input.codeCiphertext)
          throw new CommerceError('invalid_request', 'claim code is missing');
        const claim = await client.query<{ id: string }>(
          `INSERT INTO claim_code
            (creator_id, order_id, code_hash, code_ciphertext, created_at, mode)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [
            row.creator_id,
            row.order_id,
            input.codeHash,
            input.codeCiphertext,
            input.now,
            row.mode,
          ],
        );
        claimId = claim.rows[0]?.id;
        if (!claimId) throw new Error('claim was not created');
        await client.query(
          'UPDATE commerce_order SET claim_id = $3 WHERE creator_id = $1 AND id = $2',
          [row.creator_id, row.order_id, claimId],
        );
        await appendAudit(client, row.creator_id, {
          actorType: 'buyer',
          actorId: input.audit.actorId,
          entityType: 'claim',
          entityId: claimId,
          action: 'claim_issued',
          before: {},
          after: { state: 'claimable', source: 'direct_sale' },
          payloadHash: input.audit.payloadHash,
          idempotencyKeyHash: input.audit.idempotencyKeyHash,
          occurredAt: input.now,
          projectId: row.project_id,
          correlationId: input.audit.correlationId ?? null,
        });
      }
      await appendAudit(client, row.creator_id, {
        ...input.audit,
        projectId: row.project_id,
      });
      return {
        status: 'spent' as const,
        ...(entitlementId ? { entitlementId } : {}),
        ...(claimId ? { claimId } : {}),
        ...(expiresAt ? { expiresAt } : {}),
      };
    });
  }

  async findClaimCodeByOrder(
    creatorId: string,
    orderId: string,
  ): Promise<{ id: string; ciphertext: string } | null> {
    const result = await this.pool.query<{
      id: string;
      code_ciphertext: string;
    }>(
      `SELECT id, code_ciphertext FROM claim_code
       WHERE creator_id = $1 AND order_id = $2`,
      [creatorId, orderId],
    );
    const row = result.rows[0];
    return row ? { id: row.id, ciphertext: row.code_ciphertext } : null;
  }

  async findRecoverableOrders(input: {
    emailHash: string;
    since: Date;
    now: Date;
  }): Promise<RecoveryOrder[]> {
    const result = await this.pool.query<{
      id: string;
      slug: string;
      created_at: Date;
    }>(
      `SELECT order_row.id, item.slug, order_row.created_at
       FROM commerce_order AS order_row
       JOIN sellable_item AS item
         ON item.creator_id = order_row.creator_id
        AND item.id = order_row.sellable_item_id
       LEFT JOIN claim_code AS claim
         ON claim.creator_id = order_row.creator_id
        AND claim.id = order_row.claim_id
       LEFT JOIN entitlement AS ent
         ON ent.creator_id = order_row.creator_id
        AND ent.order_id = order_row.id
       WHERE order_row.recovery_email_hash = $1
         AND order_row.payment_status = 'paid'
         AND order_row.created_at > $2
         AND order_row.recovery_email_delete_at > $3
         AND (
           claim.id IS NULL
           OR claim.redeemed_at IS NULL
           OR (ent.id IS NOT NULL AND ent.revoked_at IS NULL AND ent.expires_at > $3)
         )
       ORDER BY order_row.created_at`,
      [input.emailHash, input.since, input.now],
    );
    return result.rows.map((row) => ({
      orderId: row.id,
      itemSlug: row.slug,
      purchasedAt: row.created_at,
    }));
  }

  async countRecoveryAttempts(input: {
    clientHash: string;
    emailHash: string;
    kind: 'request' | 'verify';
    since: Date;
  }): Promise<{ byClient: number; byEmail: number }> {
    const result = await this.pool.query<{
      by_client: number;
      by_email: number;
    }>(
      `SELECT count(*) FILTER (WHERE client_hash = $1)::int AS by_client,
              count(*) FILTER (WHERE email_hash = $2)::int AS by_email
       FROM recovery_attempt
       WHERE kind = $3
         AND created_at > $4
         AND (client_hash = $1 OR email_hash = $2)`,
      [input.clientHash, input.emailHash, input.kind, input.since],
    );
    const row = result.rows[0];
    return { byClient: row?.by_client ?? 0, byEmail: row?.by_email ?? 0 };
  }

  async recordRecoveryAttempt(input: {
    clientHash: string;
    emailHash: string;
    kind: 'request' | 'verify';
    outcome: string;
    now: Date;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO recovery_attempt
        (client_hash, email_hash, kind, outcome, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [input.clientHash, input.emailHash, input.kind, input.outcome, input.now],
    );
  }

  async createRecoveryChallenge(input: {
    emailHash: string;
    codeHash: string;
    clientHash: string;
    expiresAt: Date;
    now: Date;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO recovery_challenge
        (email_hash, code_hash, client_hash, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        input.emailHash,
        input.codeHash,
        input.clientHash,
        input.expiresAt,
        input.now,
      ],
    );
  }

  async consumeRecoveryChallenge(input: {
    emailHash: string;
    codeHash: string;
    clientHash: string;
    now: Date;
    session: {
      tokenHash: string;
      orderIds: string[];
      expiresAt: Date;
    };
  }): Promise<RecoveryChallengeResult> {
    return transaction(this.pool, async (client) => {
      const result = await client.query<{
        id: string;
        code_hash: string;
        attempts: number;
        expires_at: Date;
        consumed_at: Date | null;
      }>(
        `SELECT id, code_hash, attempts, expires_at, consumed_at
         FROM recovery_challenge
         WHERE email_hash = $1
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [input.emailHash],
      );
      const row = result.rows[0];
      if (!row) return 'missing';
      if (row.consumed_at !== null) return 'invalid';
      if (row.expires_at.getTime() <= input.now.getTime()) return 'expired';
      if (row.attempts >= recoveryCodeAttemptLimit) return 'attempts_exceeded';
      if (row.code_hash !== input.codeHash) {
        await client.query(
          'UPDATE recovery_challenge SET attempts = attempts + 1 WHERE id = $1',
          [row.id],
        );
        return 'invalid';
      }
      await client.query(
        'UPDATE recovery_challenge SET consumed_at = $1 WHERE id = $2',
        [input.now, row.id],
      );
      await client.query(
        `INSERT INTO recovery_session
          (token_hash, email_hash, order_ids, expires_at, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          input.session.tokenHash,
          input.emailHash,
          input.session.orderIds,
          input.session.expiresAt,
          input.now,
        ],
      );
      return 'ok';
    });
  }

  async createRecoverySession(input: {
    tokenHash: string;
    emailHash: string;
    orderIds: string[];
    expiresAt: Date;
    now: Date;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO recovery_session
        (token_hash, email_hash, order_ids, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        input.tokenHash,
        input.emailHash,
        input.orderIds,
        input.expiresAt,
        input.now,
      ],
    );
  }

  async findRecoverySession(input: {
    tokenHash: string;
    now: Date;
  }): Promise<{ emailHash: string; orderIds: string[] } | null> {
    const result = await this.pool.query<{
      email_hash: string;
      order_ids: string[];
    }>(
      `SELECT email_hash, order_ids FROM recovery_session
       WHERE token_hash = $1 AND expires_at > $2`,
      [input.tokenHash, input.now],
    );
    const row = result.rows[0];
    return row ? { emailHash: row.email_hash, orderIds: row.order_ids } : null;
  }

  async getRecoveryOrders(input: {
    orderIds: string[];
    now: Date;
  }): Promise<RecoveryOrder[]> {
    const result = await this.pool.query<{
      id: string;
      slug: string;
      created_at: Date;
    }>(
      `SELECT order_row.id, item.slug, order_row.created_at
       FROM commerce_order AS order_row
       JOIN sellable_item AS item
         ON item.creator_id = order_row.creator_id
        AND item.id = order_row.sellable_item_id
       LEFT JOIN claim_code AS claim
         ON claim.creator_id = order_row.creator_id
        AND claim.id = order_row.claim_id
       LEFT JOIN entitlement AS ent
         ON ent.creator_id = order_row.creator_id
        AND ent.order_id = order_row.id
       WHERE order_row.id = ANY($1::uuid[])
         AND (
           claim.id IS NULL
           OR claim.redeemed_at IS NULL
           OR (ent.id IS NOT NULL AND ent.revoked_at IS NULL AND ent.expires_at > $2)
         )
       ORDER BY order_row.created_at`,
      [input.orderIds, input.now],
    );
    return result.rows.map((row) => ({
      orderId: row.id,
      itemSlug: row.slug,
      purchasedAt: row.created_at,
    }));
  }

  async issueReplacementHandle(input: {
    orderId: string;
    handleHash: string;
    nonceCiphertext: string;
    keyVersion: string;
    expiresAt: Date;
    now: Date;
    audit: CommerceAudit;
  }): Promise<'ok' | 'not_found' | 'claim_not_redeemable'> {
    return transaction<'ok' | 'not_found' | 'claim_not_redeemable'>(
      this.pool,
      async (client) => {
        const order = await client.query<{
          creator_id: string;
          project_id: string;
          claim_id: string | null;
        }>(
          `SELECT creator_id, project_id, claim_id
           FROM commerce_order
           WHERE id = $1
           FOR UPDATE`,
          [input.orderId],
        );
        const row = order.rows[0];
        if (!row) return 'not_found';
        if (row.claim_id) {
          const claim = await client.query<{ redeemed_at: Date | null }>(
            `SELECT redeemed_at FROM claim_code
             WHERE creator_id = $1 AND id = $2
             FOR UPDATE`,
            [row.creator_id, row.claim_id],
          );
          const claimRow = claim.rows[0];
          if (!claimRow) return 'claim_not_redeemable';
          if (claimRow.redeemed_at) {
            const active = await client.query<{ id: string }>(
              `SELECT id FROM entitlement
               WHERE creator_id = $1 AND order_id = $2
                 AND revoked_at IS NULL AND expires_at > $3
               LIMIT 1`,
              [row.creator_id, input.orderId, input.now],
            );
            if (!active.rows[0]) return 'claim_not_redeemable';
          }
        }
        const current = await client.query<{ handle_hash: string }>(
          `SELECT handle_hash FROM purchase_handle
           WHERE creator_id = $1 AND order_id = $2
           FOR UPDATE`,
          [row.creator_id, input.orderId],
        );
        if (!current.rows[0]) throw new Error('purchase handle not found');
        if (current.rows[0].handle_hash === input.handleHash) return 'ok';
        await client.query(
          `UPDATE purchase_handle
           SET handle_hash = $1, nonce_ciphertext = $2, key_version = $3,
               expires_at = $4
           WHERE creator_id = $5 AND order_id = $6`,
          [
            input.handleHash,
            input.nonceCiphertext,
            input.keyVersion,
            input.expiresAt,
            row.creator_id,
            input.orderId,
          ],
        );
        await appendAudit(client, row.creator_id, {
          ...input.audit,
          projectId: row.project_id,
        });
        return 'ok';
      },
    );
  }

  async ensurePurchaseHandle(input: {
    orderId: string;
    handleHash: string;
    nonceCiphertext: string;
    keyVersion: string;
    expiresAt: Date;
    now: Date;
  }): Promise<{
    handleHash: string;
    nonceCiphertext: string;
    keyVersion: string;
  } | null> {
    return transaction(this.pool, async (client) => {
      const order = await client.query<{ creator_id: string }>(
        `SELECT creator_id FROM commerce_order WHERE id = $1 FOR UPDATE`,
        [input.orderId],
      );
      const row = order.rows[0];
      if (!row) return null;
      const current = await client.query<{
        handle_hash: string;
        nonce_ciphertext: string;
        key_version: string;
        expires_at: Date;
      }>(
        `SELECT handle_hash, nonce_ciphertext, key_version, expires_at
         FROM purchase_handle
         WHERE creator_id = $1 AND order_id = $2
         FOR UPDATE`,
        [row.creator_id, input.orderId],
      );
      const existing = current.rows[0];
      if (existing && existing.expires_at > input.now) {
        if (existing.expires_at < input.expiresAt) {
          await client.query(
            `UPDATE purchase_handle SET expires_at = $1
             WHERE creator_id = $2 AND order_id = $3`,
            [input.expiresAt, row.creator_id, input.orderId],
          );
        }
        return {
          handleHash: existing.handle_hash,
          nonceCiphertext: existing.nonce_ciphertext,
          keyVersion: existing.key_version,
        };
      }
      if (existing) {
        await client.query(
          `UPDATE purchase_handle
           SET handle_hash = $1, nonce_ciphertext = $2, key_version = $3,
               expires_at = $4
           WHERE creator_id = $5 AND order_id = $6`,
          [
            input.handleHash,
            input.nonceCiphertext,
            input.keyVersion,
            input.expiresAt,
            row.creator_id,
            input.orderId,
          ],
        );
      } else {
        await client.query(
          `INSERT INTO purchase_handle
            (creator_id, order_id, handle_hash, nonce_ciphertext, key_version,
             expires_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            row.creator_id,
            input.orderId,
            input.handleHash,
            input.nonceCiphertext,
            input.keyVersion,
            input.expiresAt,
          ],
        );
      }
      return {
        handleHash: input.handleHash,
        nonceCiphertext: input.nonceCiphertext,
        keyVersion: input.keyVersion,
      };
    });
  }

  async issueSupportHandle(input: {
    orderId: string;
    actorId: string;
    reason: string;
    handleHash: string;
    nonceCiphertext: string;
    keyVersion: string;
    expiresAt: Date;
    now: Date;
  }): Promise<SupportHandleOutcome> {
    return transaction<SupportHandleOutcome>(this.pool, async (client) => {
      const order = await client.query<{
        creator_id: string;
        project_id: string;
        payment_status: string;
        claim_id: string | null;
      }>(
        `SELECT creator_id, project_id, payment_status, claim_id
         FROM commerce_order
         WHERE id = $1
         FOR UPDATE`,
        [input.orderId],
      );
      const row = order.rows[0];
      if (!row) return 'not_found';
      if (row.payment_status !== 'paid') return 'payment_not_confirmed';
      if (!row.claim_id) return 'claim_not_redeemable';
      const claim = await client.query<{ redeemed_at: Date | null }>(
        `SELECT redeemed_at FROM claim_code
         WHERE creator_id = $1 AND id = $2
         FOR UPDATE`,
        [row.creator_id, row.claim_id],
      );
      const claimRow = claim.rows[0];
      if (!claimRow || claimRow.redeemed_at) return 'claim_not_redeemable';
      const current = await client.query<{
        handle_hash: string;
        key_version: string;
        expires_at: Date;
      }>(
        `SELECT handle_hash, key_version, expires_at FROM purchase_handle
         WHERE creator_id = $1 AND order_id = $2
         FOR UPDATE`,
        [row.creator_id, input.orderId],
      );
      const currentRow = current.rows[0];
      if (!currentRow) throw new Error('purchase handle not found');
      if (currentRow.handle_hash === input.handleHash) return 'ok';
      await client.query(
        `UPDATE purchase_handle
         SET handle_hash = $1, nonce_ciphertext = $2, key_version = $3,
             expires_at = $4
         WHERE creator_id = $5 AND order_id = $6`,
        [
          input.handleHash,
          input.nonceCiphertext,
          input.keyVersion,
          input.expiresAt,
          row.creator_id,
          input.orderId,
        ],
      );
      const operationKey = createHash('sha256')
        .update(`support:${input.orderId}`)
        .digest('hex');
      await appendAudit(client, row.creator_id, {
        actorType: 'operator',
        actorId: input.actorId,
        entityType: 'order',
        entityId: input.orderId,
        projectId: row.project_id,
        action: 'purchase_handle_reissued',
        before: {
          keyVersion: currentRow.key_version,
          expiresAt: currentRow.expires_at.toISOString(),
        },
        after: {
          keyVersion: input.keyVersion,
          expiresAt: input.expiresAt.toISOString(),
          reason: input.reason,
        },
        payloadHash: operationKey,
        idempotencyKeyHash: operationKey,
        occurredAt: input.now,
      });
      return 'ok';
    });
  }

  async purgeRecoveryData(now: Date): Promise<void> {
    await transaction(this.pool, async (client) => {
      await client.query(
        'DELETE FROM recovery_challenge WHERE expires_at <= $1',
        [now],
      );
      await client.query(
        'DELETE FROM recovery_session WHERE expires_at <= $1',
        [now],
      );
      await client.query(
        `DELETE FROM recovery_attempt WHERE created_at <= $1::timestamptz - interval '30 days'`,
        [now],
      );
      await client.query(
        `UPDATE commerce_order
         SET recovery_email_ciphertext = NULL,
             recovery_email_hash = NULL,
             recovery_email_delete_at = NULL
         WHERE recovery_email_delete_at <= $1`,
        [now],
      );
    });
  }

  async getRecoveryEmail(
    creatorId: string,
    orderId: string,
  ): Promise<string | null> {
    const result = await this.pool.query<{
      recovery_email_ciphertext: string | null;
    }>(
      `SELECT recovery_email_ciphertext FROM commerce_order
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, orderId],
    );
    return result.rows[0]?.recovery_email_ciphertext ?? null;
  }

  async markClaimDelivered(
    creatorId: string,
    orderId: string,
    now: Date,
  ): Promise<void> {
    await this.pool.query(
      `UPDATE checkout_session
       SET claim_delivered_at = $1
       WHERE creator_id = $2 AND order_id = $3 AND claim_delivered_at IS NULL`,
      [now, creatorId, orderId],
    );
  }

  async getPurchaseStatus(handleHash: string, now: Date) {
    const result = await this.pool.query<{
      id: string;
      payment_status: PaymentStatus;
      fulfillment_status: FulfillmentStatus;
      code_ciphertext: string | null;
      snapshot: PurchaseSnapshot;
      created_at: Date;
      redeemed_at: Date | null;
      service_url: string | null;
      entitlement_expires_at: Date | null;
      entitlement_revoked_at: Date | null;
      access_secret_ciphertext: string | null;
    }>(
      `SELECT order_row.id, order_row.payment_status,
              order_row.fulfillment_status, order_row.snapshot,
              order_row.created_at, claim.code_ciphertext, claim.redeemed_at,
              order_row.snapshot->>'offerServiceUrl' AS service_url,
              ent.expires_at AS entitlement_expires_at,
              ent.revoked_at AS entitlement_revoked_at,
              ent.access_secret_ciphertext
       FROM purchase_handle AS handle
       JOIN commerce_order AS order_row
         ON order_row.creator_id = handle.creator_id AND order_row.id = handle.order_id
       LEFT JOIN claim_code AS claim
         ON claim.creator_id = order_row.creator_id
        AND claim.id = order_row.claim_id
       LEFT JOIN entitlement AS ent
         ON ent.creator_id = order_row.creator_id
        AND ent.order_id = order_row.id
       WHERE handle.handle_hash = $1 AND handle.expires_at > $2`,
      [handleHash, now],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      orderId: row.id,
      paymentStatus: row.payment_status,
      fulfillmentStatus: row.fulfillment_status,
      claimCodeCiphertext:
        row.redeemed_at === null ? row.code_ciphertext : null,
      snapshot: row.snapshot,
      createdAt: row.created_at,
      redeemedAt: row.redeemed_at,
      serviceUrl: row.service_url,
      entitlement:
        row.entitlement_expires_at === null
          ? null
          : {
              expiresAt: row.entitlement_expires_at,
              revokedAt: row.entitlement_revoked_at,
              accessSecretCiphertext: row.access_secret_ciphertext,
            },
    };
  }

  async createIntegrationLink(
    input: Parameters<NonNullable<CommerceStore['createIntegrationLink']>>[0],
  ): Promise<IntegrationLinkRecord> {
    return transaction(this.pool, async (client) => {
      const result = await client.query<IntegrationLinkRow>(
        `INSERT INTO item_integration_link
          (id, creator_id, project_id, sellable_item_id, token_hash, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, creator_id, project_id, sellable_item_id,
           created_at, revoked_at`,
        [
          input.id,
          input.creatorId,
          input.projectId,
          input.sellableItemId,
          input.tokenHash,
          input.now,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error('integration link was not created');
      await appendAudit(client, input.creatorId, {
        ...input.audit,
        entityId: row.id,
        projectId: input.projectId,
      });
      return integrationLinkRecord(row);
    });
  }

  async listIntegrationLinks(input: {
    creatorId: string;
    projectId: string;
    sellableItemId: string;
  }): Promise<IntegrationLinkRecord[]> {
    const result = await this.pool.query<IntegrationLinkRow>(
      `SELECT id, creator_id, project_id, sellable_item_id, created_at,
              revoked_at
       FROM item_integration_link
       WHERE creator_id = $1 AND project_id = $2 AND sellable_item_id = $3
       ORDER BY created_at DESC, id DESC`,
      [input.creatorId, input.projectId, input.sellableItemId],
    );
    return result.rows.map(integrationLinkRecord);
  }

  async revokeIntegrationLink(
    input: Parameters<NonNullable<CommerceStore['revokeIntegrationLink']>>[0],
  ): Promise<IntegrationLinkRecord | null> {
    return transaction(this.pool, async (client) => {
      const result = await client.query<IntegrationLinkRow>(
        `UPDATE item_integration_link
         SET revoked_at = $4
         WHERE id = $1 AND creator_id = $2 AND project_id = $3
           AND revoked_at IS NULL
         RETURNING id, creator_id, project_id, sellable_item_id,
           created_at, revoked_at`,
        [input.linkId, input.creatorId, input.projectId, input.now],
      );
      const row = result.rows[0];
      if (!row) return null;
      await appendAudit(client, input.creatorId, {
        ...input.audit,
        entityId: row.id,
        projectId: input.projectId,
      });
      return integrationLinkRecord(row);
    });
  }

  async findIntegrationLinkByTokenHash(
    tokenHash: string,
  ): Promise<IntegrationLinkRecord | null> {
    const result = await this.pool.query<IntegrationLinkRow>(
      `SELECT id, creator_id, project_id, sellable_item_id, created_at,
              revoked_at
       FROM item_integration_link
       WHERE token_hash = $1`,
      [tokenHash],
    );
    const row = result.rows[0];
    return row ? integrationLinkRecord(row) : null;
  }
}
