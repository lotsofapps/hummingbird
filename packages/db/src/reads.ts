import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type {
  AlertRecord,
  AuditEntryRecord,
  ClaimCodeRecord,
  ClaimRecord,
  ConnectionsRecord,
  CreatorReadStore,
  EntitlementRecord,
  OrderRecord,
  ProviderConnectionRecord,
} from '@flea-market/application/reads';
import type { OrderView } from '@flea-market/contracts';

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

type OrderRow = {
  id: string;
  project_id: string;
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
  source: 'platform_checkout' | 'off_platform';
  channel: string | null;
  ticket_state: 'active' | 'spent' | 'expired' | null;
  created_at: Date;
};

function orderRecord(row: OrderRow): OrderRecord {
  return {
    id: row.id,
    projectId: row.project_id,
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
    source: row.source,
    channel: row.channel,
    ticketState: row.ticket_state,
    createdAt: row.created_at,
  };
}

const orderColumns = `commerce_order.id, commerce_order.project_id,
  commerce_order.sellable_item_id, commerce_order.plan_version_id,
  commerce_order.snapshot->>'provider' AS provider,
  commerce_order.payment_status, commerce_order.fulfillment_status,
  commerce_order.snapshot->>'slug' AS slug,
  (commerce_order.snapshot->>'priceMinor')::bigint AS price_minor,
  commerce_order.snapshot->>'currency' AS currency,
  (commerce_order.snapshot->>'quota')::bigint AS quota,
  commerce_order.snapshot->>'quotaUnit' AS quota_unit,
  (commerce_order.snapshot->>'validitySeconds')::bigint AS validity_seconds,
  commerce_order.snapshot->>'productRef' AS product_ref,
  commerce_order.snapshot->'metadata' AS display_metadata,
  commerce_order.source, commerce_order.channel,
  ticket.state AS ticket_state, commerce_order.created_at`;

export class PostgresCreatorReadStore implements CreatorReadStore {
  constructor(private readonly pool: Pool) {}

  async resolveCreatorForVerifiedIdentity({
    issuer,
    subject,
    email,
  }: {
    issuer: string;
    subject: string;
    email: string;
  }): Promise<string | null> {
    const emailKey = email.trim().toLowerCase();
    try {
      return await transaction(this.pool, async (client) => {
        const existing = await client.query<{ id: string }>(
          `SELECT id FROM platform_user
           WHERE issuer = $1 AND subject = $2
           FOR UPDATE`,
          [issuer, subject],
        );
        let userId = existing.rows[0]?.id;
        if (userId) {
          const mapping = await client.query<{ creator_id: string }>(
            'SELECT creator_id FROM creator_user WHERE user_id = $1',
            [userId],
          );
          const linked = mapping.rows[0]?.creator_id;
          if (linked) {
            const creator = await client.query<{ email_key: string | null }>(
              'SELECT email_key FROM creator WHERE id = $1 FOR UPDATE',
              [linked],
            );
            if (!creator.rows[0]) return null;
            const current = creator.rows[0].email_key;
            if (current !== null && current !== emailKey) return null;
            if (current === null)
              await client.query(
                `UPDATE creator
                 SET email_key = $2, email_verified_at = now()
                 WHERE id = $1`,
                [linked, emailKey],
              );
            await client.query(
              `UPDATE platform_user
               SET email_key = $2, email_verified_at = now()
               WHERE id = $1`,
              [userId, emailKey],
            );
            return linked;
          }
        } else {
          // No identity is recorded yet. Only a creator already keyed by this
          // email can take one; otherwise sign-in stays unprovisioned and the
          // operator can still provision this (issuer, subject) pair.
          const matched = await client.query<{ id: string }>(
            'SELECT id FROM creator WHERE email_key = $1',
            [emailKey],
          );
          if (!matched.rows[0]) return null;
          const inserted = await client.query<{ id: string }>(
            `INSERT INTO platform_user
               (issuer, subject, email_key, email_verified_at, created_at)
             VALUES ($1, $2, $3, now(), now())
             ON CONFLICT (issuer, subject) DO NOTHING
             RETURNING id`,
            [issuer, subject, emailKey],
          );
          userId = inserted.rows[0]?.id;
          if (!userId) {
            // A concurrent sign-in won the insert; take its row.
            const raced = await client.query<{ id: string }>(
              `SELECT id FROM platform_user
               WHERE issuer = $1 AND subject = $2
               FOR UPDATE`,
              [issuer, subject],
            );
            userId = raced.rows[0]?.id;
            if (!userId) return null;
          }
        }

        await client.query(
          `UPDATE platform_user
           SET email_key = $2, email_verified_at = now()
           WHERE id = $1`,
          [userId, emailKey],
        );

        const matched = await client.query<{ id: string }>(
          'SELECT id FROM creator WHERE email_key = $1',
          [emailKey],
        );
        const creatorId = matched.rows[0]?.id;
        if (!creatorId) return null;
        const linked = await client.query<{ creator_id: string }>(
          `INSERT INTO creator_user (creator_id, user_id, created_at)
           VALUES ($1, $2, now())
           ON CONFLICT (user_id) DO NOTHING
           RETURNING creator_id`,
          [creatorId, userId],
        );
        if (linked.rows[0]?.creator_id) return creatorId;
        const current = await client.query<{ creator_id: string }>(
          'SELECT creator_id FROM creator_user WHERE user_id = $1',
          [userId],
        );
        return current.rows[0]?.creator_id === creatorId ? creatorId : null;
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') return null;
      throw error;
    }
  }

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

  async listOrders(
    creatorId: string,
    projectId: string,
    limit: number,
  ): Promise<OrderRecord[]> {
    const result = await this.pool.query<OrderRow>(
      `SELECT ${orderColumns} FROM commerce_order
       LEFT JOIN ticket
         ON ticket.creator_id = commerce_order.creator_id
        AND ticket.order_id = commerce_order.id
       WHERE commerce_order.creator_id = $1 AND commerce_order.project_id = $2
       ORDER BY commerce_order.created_at DESC, commerce_order.id DESC
       LIMIT $3`,
      [creatorId, projectId, limit],
    );
    return result.rows.map(orderRecord);
  }

  async findOrder(
    creatorId: string,
    projectId: string,
    orderId: string,
  ): Promise<OrderRecord | null> {
    const result = await this.pool.query<OrderRow>(
      `SELECT ${orderColumns} FROM commerce_order
       LEFT JOIN ticket
         ON ticket.creator_id = commerce_order.creator_id
        AND ticket.order_id = commerce_order.id
       WHERE commerce_order.creator_id = $1
         AND commerce_order.project_id = $2
         AND commerce_order.id = $3`,
      [creatorId, projectId, orderId],
    );
    const row = result.rows[0];
    return row ? orderRecord(row) : null;
  }

  /**
   * One row per entitlement with the facts the entitlements screen prints.
   * The budget is two aggregates in this one statement — settled units from
   * the ledger and open holds — so no row asks a second question. The buyer
   * reference is the checkout's handle hash; the raw handle and any email are
   * never selected.
   */
  async listEntitlements(
    creatorId: string,
    projectId: string,
    limit: number,
  ): Promise<EntitlementRecord[]> {
    const result = await this.pool.query<{
      id: string;
      project_id: string;
      order_id: string | null;
      plan_version_id: string | null;
      quota: string;
      expires_at: Date;
      revoked_at: Date | null;
      created_at: Date | null;
      slug: string | null;
      buyer_handle_hash: string | null;
      used: string;
      held: string;
    }>(
      `SELECT entitlement.id, entitlement.project_id, entitlement.order_id,
              entitlement.plan_version_id, entitlement.quota,
              entitlement.expires_at, entitlement.revoked_at,
              entitlement.created_at, item.slug,
              session.purchase_handle_hash AS buyer_handle_hash,
              COALESCE(settled.units, 0)::bigint AS used,
              COALESCE(held.units, 0)::bigint AS held
       FROM entitlement
       LEFT JOIN commerce_order AS order_row
         ON order_row.creator_id = entitlement.creator_id
        AND order_row.id = entitlement.order_id
       LEFT JOIN sellable_item AS item
         ON item.creator_id = order_row.creator_id
        AND item.id = order_row.sellable_item_id
       LEFT JOIN checkout_session AS session
         ON session.creator_id = entitlement.creator_id
        AND session.order_id = entitlement.order_id
       LEFT JOIN LATERAL (
         SELECT SUM(units) AS units FROM ledger_entry
         WHERE creator_id = entitlement.creator_id
           AND entitlement_id = entitlement.id
           AND kind = 'settle'
       ) AS settled ON true
       LEFT JOIN LATERAL (
         SELECT SUM(units) AS units FROM budget_hold
         WHERE creator_id = entitlement.creator_id
           AND entitlement_id = entitlement.id
           AND state = 'open'
       ) AS held ON true
       WHERE entitlement.creator_id = $1 AND entitlement.project_id = $2
       ORDER BY entitlement.created_at DESC NULLS LAST, entitlement.id DESC
       LIMIT $3`,
      [creatorId, projectId, limit],
    );
    return result.rows.map((row) => ({
      id: row.id,
      projectId: row.project_id,
      orderId: row.order_id,
      planVersionId: row.plan_version_id,
      quota: Number(row.quota),
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
      createdAt: row.created_at,
      slug: row.slug,
      buyerHandleHash: row.buyer_handle_hash,
      used: Number(row.used),
      held: Number(row.held),
    }));
  }

  async listConnections(
    creatorId: string,
    projectId: string,
  ): Promise<ConnectionsRecord> {
    const [tenant, creator, provider] = await Promise.all([
      this.pool.query<{ display_name: string | null }>(
        'SELECT display_name FROM creator WHERE id = $1',
        [creatorId],
      ),
      this.pool.query<{
        id: string;
        project_id: string;
        endpoint_url: string;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT id, project_id, endpoint_url, created_at, updated_at
         FROM creator_connection
         WHERE creator_id = $1 AND project_id = $2
         ORDER BY created_at DESC, id DESC`,
        [creatorId, projectId],
      ),
      this.pool.query<{
        id: string;
        provider: ProviderConnectionRecord['provider'];
        provider_account_id: string | null;
        checkout_url: string | null;
        verification_state: ProviderConnectionRecord['verificationState'];
        retired_at: Date | null;
        created_at: Date;
      }>(
        `SELECT id, provider, provider_account_id, checkout_url,
                verification_state, retired_at, created_at
         FROM provider_connection
         WHERE creator_id = $1 ORDER BY created_at DESC, id DESC`,
        [creatorId],
      ),
    ]);
    return {
      displayName: tenant.rows[0]?.display_name ?? null,
      creatorConnections: creator.rows.map((row) => ({
        id: row.id,
        projectId: row.project_id,
        endpointUrl: row.endpoint_url,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
      providerConnections: provider.rows.map((row) => ({
        id: row.id,
        provider: row.provider,
        providerAccountId: row.provider_account_id,
        checkoutUrl: row.checkout_url,
        verificationState: row.verification_state,
        retiredAt: row.retired_at,
        createdAt: row.created_at,
      })),
    };
  }

  async listProviderConnections(
    creatorId: string,
  ): Promise<ProviderConnectionRecord[]> {
    const provider = await this.pool.query<{
      id: string;
      provider: ProviderConnectionRecord['provider'];
      provider_account_id: string | null;
      checkout_url: string | null;
      verification_state: ProviderConnectionRecord['verificationState'];
      retired_at: Date | null;
      created_at: Date;
    }>(
      `SELECT id, provider, provider_account_id, checkout_url,
              verification_state, retired_at, created_at
       FROM provider_connection
       WHERE creator_id = $1 ORDER BY created_at DESC, id DESC`,
      [creatorId],
    );
    return provider.rows.map((row) => ({
      id: row.id,
      provider: row.provider,
      providerAccountId: row.provider_account_id,
      checkoutUrl: row.checkout_url,
      verificationState: row.verification_state,
      retiredAt: row.retired_at,
      createdAt: row.created_at,
    }));
  }

  async listAudit(
    creatorId: string,
    projectId: string,
    limit: number,
  ): Promise<AuditEntryRecord[]> {
    const result = await this.pool.query<{
      id: string;
      project_id: string | null;
      actor_type: string;
      actor_id: string;
      entity_type: string;
      entity_id: string;
      action: string;
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
      occurred_at: Date;
    }>(
      `SELECT id, project_id, actor_type, actor_id, entity_type, entity_id,
              action, before_state, after_state, occurred_at
       FROM audit_log
       WHERE creator_id = $1 AND project_id = $2
       ORDER BY id DESC LIMIT $3`,
      [creatorId, projectId, limit],
    );
    return result.rows.map((row) => ({
      id: String(row.id),
      projectId: row.project_id,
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

  async listAlerts(
    creatorId: string,
    projectId: string,
    limit: number,
  ): Promise<AlertRecord[]> {
    const result = await this.pool.query<{
      type: AlertRecord['type'];
      order_id: string;
      created_at: Date;
      attempts: number;
      delivered_at: Date | null;
      last_error: string | null;
    }>(
      `SELECT alert.type, alert.order_id, alert.created_at, alert.attempts,
              alert.delivered_at, alert.last_error
       FROM commerce_alert AS alert
       JOIN commerce_order AS order_row
         ON order_row.creator_id = alert.creator_id
        AND order_row.id = alert.order_id
       WHERE alert.creator_id = $1 AND order_row.project_id = $2
       ORDER BY alert.created_at DESC, alert.order_id DESC, alert.type
       LIMIT $3`,
      [creatorId, projectId, limit],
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

  /**
   * One row per claim code, newest first, scoped to the tenant. The code is
   * never selected: only facts a receipt can print. `remaining` mirrors the
   * ledger balance (settles and open holds) and is null until redemption has
   * created the entitlement.
   */
  async listClaims(
    creatorId: string,
    projectId: string,
    limit: number,
  ): Promise<ClaimRecord[]> {
    const result = await this.pool.query<{
      id: string;
      project_id: string;
      order_id: string;
      slug: string;
      issued_at: Date;
      redeemed_at: Date | null;
      valid_until: Date | null;
      remaining: string | null;
      total: string | null;
      revoked_at: Date | null;
      payment_status: ClaimRecord['paymentStatus'];
      fulfillment_status: ClaimRecord['fulfillmentStatus'];
    }>(
      `SELECT claim.id, order_row.project_id, claim.order_id, item.slug,
              claim.created_at AS issued_at,
              claim.redeemed_at, entitlement.expires_at AS valid_until,
              CASE WHEN entitlement.id IS NULL THEN NULL
                ELSE GREATEST(
                  entitlement.quota
                    - COALESCE(settled.units, 0)
                    - COALESCE(held.units, 0),
                  0
                )::bigint
              END AS remaining,
              entitlement.quota AS total,
              entitlement.revoked_at,
              order_row.payment_status, order_row.fulfillment_status
       FROM claim_code AS claim
       JOIN commerce_order AS order_row
         ON order_row.creator_id = claim.creator_id
        AND order_row.id = claim.order_id
       JOIN sellable_item AS item
         ON item.creator_id = order_row.creator_id
        AND item.id = order_row.sellable_item_id
       LEFT JOIN entitlement
         ON entitlement.creator_id = claim.creator_id
        AND entitlement.order_id = claim.order_id
       LEFT JOIN LATERAL (
         SELECT SUM(units) AS units FROM ledger_entry
         WHERE creator_id = claim.creator_id
           AND entitlement_id = entitlement.id
           AND kind = 'settle'
       ) AS settled ON true
       LEFT JOIN LATERAL (
         SELECT SUM(units) AS units FROM budget_hold
         WHERE creator_id = claim.creator_id
           AND entitlement_id = entitlement.id
           AND state = 'open'
       ) AS held ON true
       WHERE claim.creator_id = $1 AND order_row.project_id = $2
       ORDER BY claim.created_at DESC, claim.id DESC
       LIMIT $3`,
      [creatorId, projectId, limit],
    );
    return result.rows.map((row) => ({
      id: row.id,
      projectId: row.project_id,
      orderId: row.order_id,
      slug: row.slug,
      issuedAt: row.issued_at,
      redeemedAt: row.redeemed_at,
      validUntil: row.valid_until,
      remaining: row.remaining === null ? null : Number(row.remaining),
      total: row.total === null ? null : Number(row.total),
      paymentStatus: row.payment_status,
      fulfillmentStatus: row.fulfillment_status,
      revokedAt: row.revoked_at,
    }));
  }

  /**
   * The ciphertext for one claim, only inside the creator's tenant. Decryption
   * belongs to the application, which holds the commerce key.
   */
  async findClaimCode(
    creatorId: string,
    projectId: string,
    claimId: string,
  ): Promise<ClaimCodeRecord | null> {
    const result = await this.pool.query<{
      id: string;
      code_ciphertext: string;
    }>(
      `SELECT claim.id, claim.code_ciphertext FROM claim_code AS claim
       JOIN commerce_order AS order_row
         ON order_row.creator_id = claim.creator_id
        AND order_row.id = claim.order_id
       WHERE claim.creator_id = $1 AND order_row.project_id = $2
         AND claim.id = $3`,
      [creatorId, projectId, claimId],
    );
    const row = result.rows[0];
    return row ? { id: row.id, ciphertext: row.code_ciphertext } : null;
  }

  /**
   * A reveal is a state change, so it lands in the append-only audit log. The
   * row names the claim and the consumer; the code is not a value it may hold.
   */
  async recordClaimReveal(
    creatorId: string,
    projectId: string,
    claimId: string,
    actorId: string,
    now: Date,
  ): Promise<void> {
    const digest = createHash('sha256')
      .update(`claim-reveal:${creatorId}:${claimId}:${now.toISOString()}`)
      .digest('hex');
    await this.pool.query(
      `INSERT INTO audit_log
        (creator_id, project_id, entitlement_id, actor_type, actor_id,
         entity_type, entity_id, action, before_state, after_state, payload_hash,
         idempotency_key_hash, occurred_at)
       VALUES ($1, $2, NULL, 'creator_service', $3, 'claim', $4,
         'claim_code_revealed', '{}'::jsonb, '{"revealed":true}'::jsonb,
         $5, $5, $6)`,
      [creatorId, projectId, actorId, claimId, digest, now],
    );
  }
}
