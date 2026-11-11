import type { Pool } from 'pg';
import type {
  AlertRecord,
  AuditEntryRecord,
  ConnectionsRecord,
  CreatorReadStore,
  EntitlementRecord,
  OrderRecord,
  ProviderConnectionRecord,
} from '@flea-market/application/reads';
import type { OrderView } from '@flea-market/contracts';

type OrderRow = {
  id: string;
  sellable_item_id: string;
  slug: string;
  plan_version_id: string;
  provider: OrderView['provider'];
  payment_status: OrderView['payment_status'];
  fulfillment_status: OrderView['fulfillment_status'];
  price_minor: string;
  currency: string;
  quota: string;
  quota_unit: string;
  validity_seconds: string;
  product_ref: string;
  display_metadata: OrderView['display_metadata'];
  created_at: Date;
};

function orderRecord(row: OrderRow): OrderRecord {
  return {
    id: row.id,
    sellableItemId: row.sellable_item_id,
    slug: row.slug,
    planVersionId: row.plan_version_id,
    provider: row.provider,
    paymentStatus: row.payment_status,
    fulfillmentStatus: row.fulfillment_status,
    priceMinor: Number(row.price_minor),
    currency: row.currency,
    quota: Number(row.quota),
    quotaUnit: row.quota_unit,
    validitySeconds: Number(row.validity_seconds),
    productRef: row.product_ref,
    displayMetadata: row.display_metadata,
    createdAt: row.created_at,
  };
}

const orderColumns = `id, sellable_item_id, plan_version_id,
  snapshot->>'provider' AS provider, payment_status, fulfillment_status,
  snapshot->>'slug' AS slug,
  (snapshot->>'priceMinor')::bigint AS price_minor,
  snapshot->>'currency' AS currency,
  (snapshot->>'quota')::bigint AS quota,
  snapshot->>'quotaUnit' AS quota_unit,
  (snapshot->>'validitySeconds')::bigint AS validity_seconds,
  snapshot->>'productRef' AS product_ref,
  snapshot->'metadata' AS display_metadata, created_at`;

export class PostgresCreatorReadStore implements CreatorReadStore {
  constructor(private readonly pool: Pool) {}

  async findCreatorForSubject(
    issuer: string,
    subject: string,
  ): Promise<string | null> {
    const result = await this.pool.query<{ creator_id: string }>(
      `SELECT mapping.creator_id FROM platform_user AS pu
       JOIN creator_user AS mapping ON mapping.user_id = pu.id
       WHERE pu.issuer = $1 AND pu.subject = $2`,
      [issuer, subject],
    );
    return result.rows[0]?.creator_id ?? null;
  }

  async listOrders(creatorId: string, limit: number): Promise<OrderRecord[]> {
    const result = await this.pool.query<OrderRow>(
      `SELECT ${orderColumns} FROM commerce_order
       WHERE creator_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`,
      [creatorId, limit],
    );
    return result.rows.map(orderRecord);
  }

  async findOrder(
    creatorId: string,
    orderId: string,
  ): Promise<OrderRecord | null> {
    const result = await this.pool.query<OrderRow>(
      `SELECT ${orderColumns} FROM commerce_order
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, orderId],
    );
    const row = result.rows[0];
    return row ? orderRecord(row) : null;
  }

  async listEntitlements(
    creatorId: string,
    limit: number,
  ): Promise<EntitlementRecord[]> {
    const result = await this.pool.query<{
      id: string;
      order_id: string | null;
      plan_version_id: string | null;
      quota: string;
      expires_at: Date;
      revoked_at: Date | null;
      created_at: Date | null;
    }>(
      `SELECT id, order_id, plan_version_id, quota, expires_at,
              revoked_at, created_at
       FROM entitlement
       WHERE creator_id = $1
       ORDER BY created_at DESC NULLS LAST, id DESC LIMIT $2`,
      [creatorId, limit],
    );
    return result.rows.map((row) => ({
      id: row.id,
      orderId: row.order_id,
      planVersionId: row.plan_version_id,
      quota: Number(row.quota),
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
      createdAt: row.created_at,
    }));
  }

  async listConnections(creatorId: string): Promise<ConnectionsRecord> {
    const [creator, provider] = await Promise.all([
      this.pool.query<{
        id: string;
        endpoint_url: string;
        created_at: Date;
      }>(
        `SELECT id, endpoint_url, created_at FROM creator_connection
         WHERE creator_id = $1 ORDER BY created_at DESC, id DESC`,
        [creatorId],
      ),
      this.pool.query<{
        id: string;
        provider: ProviderConnectionRecord['provider'];
        provider_account_id: string;
        created_at: Date;
      }>(
        `SELECT id, provider, provider_account_id, created_at
         FROM provider_connection
         WHERE creator_id = $1 ORDER BY created_at DESC, id DESC`,
        [creatorId],
      ),
    ]);
    return {
      creatorConnections: creator.rows.map((row) => ({
        id: row.id,
        endpointUrl: row.endpoint_url,
        createdAt: row.created_at,
      })),
      providerConnections: provider.rows.map((row) => ({
        id: row.id,
        provider: row.provider,
        providerAccountId: row.provider_account_id,
        createdAt: row.created_at,
      })),
    };
  }

  async listAudit(
    creatorId: string,
    limit: number,
  ): Promise<AuditEntryRecord[]> {
    const result = await this.pool.query<{
      id: string;
      actor_type: string;
      actor_id: string;
      entity_type: string;
      entity_id: string;
      action: string;
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
      occurred_at: Date;
    }>(
      `SELECT id, actor_type, actor_id, entity_type, entity_id, action,
              before_state, after_state, occurred_at
       FROM audit_log
       WHERE creator_id = $1
       ORDER BY id DESC LIMIT $2`,
      [creatorId, limit],
    );
    return result.rows.map((row) => ({
      id: String(row.id),
      actorType: row.actor_type,
      actorId: row.actor_id,
      entityType: row.entity_type,
      entityId: row.entity_id,
      action: row.action,
      before: row.before_state,
      after: row.after_state,
      occurredAt: row.occurred_at,
    }));
  }

  async listAlerts(creatorId: string, limit: number): Promise<AlertRecord[]> {
    const result = await this.pool.query<{
      type: AlertRecord['type'];
      order_id: string;
      created_at: Date;
      attempts: number;
      delivered_at: Date | null;
      last_error: string | null;
    }>(
      `SELECT type, order_id, created_at, attempts, delivered_at, last_error
       FROM commerce_alert
       WHERE creator_id = $1
       ORDER BY created_at DESC, order_id DESC, type LIMIT $2`,
      [creatorId, limit],
    );
    return result.rows.map((row) => ({
      type: row.type,
      orderId: row.order_id,
      createdAt: row.created_at,
      attempts: row.attempts,
      deliveredAt: row.delivered_at,
      lastError: row.last_error,
    }));
  }
}
