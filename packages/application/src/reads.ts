import type {
  AlertView,
  AuditEntryView,
  ClaimState,
  ClaimView,
  ConnectionsView,
  EntitlementState,
  EntitlementView,
  OrderView,
  ProviderConnectionView,
  ProviderConnectionsView,
} from '@flea-market/contracts';
import type { CommerceEncryption } from './commerce.js';
import type { SessionStore } from './session.js';

export type OrderRecord = {
  id: string;
  projectId: string;
  sellableItemId: string;
  slug: string;
  planVersionId: string;
  provider: OrderView['provider'];
  paymentStatus: OrderView['payment_status'];
  fulfillmentStatus: OrderView['fulfillment_status'];
  priceMinor: number;
  currency: string;
  quota: number;
  quotaUnit: string;
  validitySeconds: number;
  productRef: string;
  displayMetadata: OrderView['display_metadata'];
  source: 'platform_checkout' | 'off_platform';
  channel: string | null;
  ticketState: 'active' | 'spent' | 'expired' | null;
  createdAt: Date;
};

export type EntitlementRecord = {
  id: string;
  projectId: string;
  orderId: string | null;
  planVersionId: string | null;
  quota: number;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date | null;
  slug: string | null;
  buyerHandleHash: string | null;
  used: number;
  held: number;
};

export type CreatorConnectionRecord = {
  id: string;
  projectId: string;
  endpointUrl: string;
  createdAt: Date;
  updatedAt: Date;
};

export type ProviderConnectionRecord = {
  id: string;
  provider: ProviderConnectionView['provider'];
  providerAccountId: string | null;
  checkoutUrl: string | null;
  verificationState: ProviderConnectionView['verification_state'];
  retiredAt: Date | null;
  createdAt: Date;
};

export type ConnectionsRecord = {
  displayName: string | null;
  creatorConnections: CreatorConnectionRecord[];
  providerConnections: ProviderConnectionRecord[];
};

export type AlertRecord = {
  type: AlertView['type'];
  orderId: string;
  createdAt: Date;
  attempts: number;
  deliveredAt: Date | null;
  lastError: string | null;
};

export type AuditEntryRecord = {
  id: string;
  projectId: string | null;
  actorType: string;
  actorId: string;
  entityType: string;
  entityId: string;
  action: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  occurredAt: Date;
};

export type ClaimRecord = {
  id: string;
  projectId: string;
  orderId: string;
  slug: string;
  issuedAt: Date;
  redeemedAt: Date | null;
  validUntil: Date | null;
  remaining: number | null;
  total: number | null;
  paymentStatus: OrderView['payment_status'];
  fulfillmentStatus: OrderView['fulfillment_status'];
  revokedAt: Date | null;
};

export type ClaimCodeRecord = {
  id: string;
  ciphertext: string;
};

export type CreatorReadStore = SessionStore & {
  findCreatorForSubject(
    issuer: string,
    subject: string,
  ): Promise<string | null>;
  listOrders(
    creatorId: string,
    projectId: string,
    limit: number,
  ): Promise<OrderRecord[]>;
  findOrder(
    creatorId: string,
    projectId: string,
    orderId: string,
  ): Promise<OrderRecord | null>;
  listEntitlements(
    creatorId: string,
    projectId: string,
    limit: number,
  ): Promise<EntitlementRecord[]>;
  listConnections(
    creatorId: string,
    projectId: string,
  ): Promise<ConnectionsRecord>;
  listProviderConnections(
    creatorId: string,
  ): Promise<ProviderConnectionRecord[]>;
  listAudit(
    creatorId: string,
    projectId: string,
    limit: number,
  ): Promise<AuditEntryRecord[]>;
  listAlerts(
    creatorId: string,
    projectId: string,
    limit: number,
  ): Promise<AlertRecord[]>;
  listClaims(
    creatorId: string,
    projectId: string,
    limit: number,
  ): Promise<ClaimRecord[]>;
  findClaimCode(
    creatorId: string,
    projectId: string,
    claimId: string,
  ): Promise<ClaimCodeRecord | null>;
  /** Append exactly one audit row for one reveal, never the code itself. */
  recordClaimReveal(
    creatorId: string,
    projectId: string,
    claimId: string,
    actorId: string,
    now: Date,
  ): Promise<void>;
};

function orderView(order: OrderRecord): OrderView {
  return {
    id: order.id,
    project_id: order.projectId,
    sellable_item_id: order.sellableItemId,
    slug: order.slug,
    plan_version_id: order.planVersionId,
    provider: order.provider,
    payment_status: order.paymentStatus,
    fulfillment_status: order.fulfillmentStatus,
    price_minor: order.priceMinor,
    currency: order.currency,
    quota: order.quota,
    quota_unit: order.quotaUnit,
    validity_seconds: order.validitySeconds,
    product_ref: order.productRef,
    display_metadata: order.displayMetadata,
    ...(order.source === 'off_platform'
      ? {
          source: 'off_platform' as const,
          channel: order.channel,
          ticket_state: order.ticketState,
        }
      : {}),
    created_at: order.createdAt.toISOString(),
  };
}

/**
 * The list never carries a buyer email. It prints a stable pseudonym derived
 * from the purchase-handle hash instead, masked to read as a reference and
 * never as an address. A handle hash is the only buyer identifier the order
 * keeps; the optional recovery email is encrypted and deleted within 30 days.
 */
function buyerReference(handleHash: string | null): string | null {
  return handleHash === null ? null : `buyer ••••${handleHash.slice(0, 8)}`;
}

function entitlementState(
  entitlement: EntitlementRecord,
  now: Date,
): EntitlementState {
  if (entitlement.revokedAt !== null) return 'revoked';
  if (entitlement.expiresAt.getTime() <= now.getTime()) return 'expired';
  if (entitlement.used === 0 && entitlement.held === 0) return 'issued';
  const remaining = Math.max(
    entitlement.quota - entitlement.used - entitlement.held,
    0,
  );
  if (remaining === 0) return 'spent';
  if (remaining <= entitlement.quota * 0.2) return 'nearly_spent';
  return 'active';
}

function entitlementView(
  entitlement: EntitlementRecord,
  now: Date,
): EntitlementView {
  return {
    id: entitlement.id,
    project_id: entitlement.projectId,
    order_id: entitlement.orderId,
    plan_version_id: entitlement.planVersionId,
    quota: entitlement.quota,
    expires_at: entitlement.expiresAt.toISOString(),
    revoked_at: entitlement.revokedAt?.toISOString() ?? null,
    created_at: entitlement.createdAt?.toISOString() ?? null,
    slug: entitlement.slug,
    buyer_ref: buyerReference(entitlement.buyerHandleHash),
    used: entitlement.used,
    held: entitlement.held,
    remaining: Math.max(
      entitlement.quota - entitlement.used - entitlement.held,
      0,
    ),
    state: entitlementState(entitlement, now),
  };
}

function providerConnectionView(
  connection: ProviderConnectionRecord,
): ProviderConnectionView {
  return {
    id: connection.id,
    provider: connection.provider,
    provider_account_id: connection.providerAccountId,
    checkout_url: connection.checkoutUrl,
    verification_state: connection.verificationState,
    retired_at: connection.retiredAt?.toISOString() ?? null,
    created_at: connection.createdAt.toISOString(),
  };
}

function connectionsView(connections: ConnectionsRecord): ConnectionsView {
  return {
    display_name: connections.displayName,
    creator_connections: connections.creatorConnections.map((connection) => ({
      id: connection.id,
      project_id: connection.projectId,
      endpoint_url: connection.endpointUrl,
      created_at: connection.createdAt.toISOString(),
      updated_at: connection.updatedAt.toISOString(),
    })),
    provider_connections: connections.providerConnections.map(
      providerConnectionView,
    ),
  };
}

function alertView(alert: AlertRecord): AlertView {
  return {
    type: alert.type,
    order_id: alert.orderId,
    created_at: alert.createdAt.toISOString(),
    attempts: alert.attempts,
    delivered_at: alert.deliveredAt?.toISOString() ?? null,
    last_error: alert.lastError,
  };
}

function auditView(entry: AuditEntryRecord): AuditEntryView {
  return {
    id: entry.id,
    project_id: entry.projectId,
    actor_type: entry.actorType,
    actor_id: entry.actorType === 'buyer' ? 'buyer' : entry.actorId,
    entity_type: entry.entityType,
    entity_id: entry.entityId,
    action: entry.action,
    before_state: entry.before,
    after_state: entry.after,
    occurred_at: entry.occurredAt.toISOString(),
  };
}

/**
 * The claim's current standing, from facts the platform already stores.
 *
 * `void` — the order never completed, so the code is not a promise.
 * `issued` — the code is out and no buyer has redeemed it.
 * `redeemed` — a buyer redeemed it and the access window is still open.
 * `expired` — the access window closed or was revoked. V1 does not expire a
 * code, so this never describes an unredeemed claim.
 */
function claimState(record: ClaimRecord, now: Date): ClaimState {
  if (
    record.paymentStatus !== 'paid' ||
    record.fulfillmentStatus !== 'fulfilled'
  )
    return 'void';
  if (record.redeemedAt === null) return 'issued';
  if (record.revokedAt !== null) return 'expired';
  if (
    record.validUntil !== null &&
    record.validUntil.getTime() <= now.getTime()
  )
    return 'expired';
  return 'redeemed';
}

function claimView(record: ClaimRecord, now: Date): ClaimView {
  return {
    id: record.id,
    project_id: record.projectId,
    order_id: record.orderId,
    slug: record.slug,
    issued_at: record.issuedAt.toISOString(),
    redeemed_at: record.redeemedAt?.toISOString() ?? null,
    // The window starts at redemption (§3 scope-plan), so its end is the
    // entitlement's expiry, computed from the order's plan-version validity.
    valid_until: record.validUntil?.toISOString() ?? null,
    remaining: record.remaining,
    total: record.total,
    state: claimState(record, now),
  };
}

export function createReadUseCases(
  store: CreatorReadStore,
  encryption: CommerceEncryption,
) {
  return {
    async listOrders(
      creatorId: string,
      projectId: string,
      limit: number,
    ): Promise<OrderView[]> {
      return (await store.listOrders(creatorId, projectId, limit)).map(
        orderView,
      );
    },

    async getOrder(
      creatorId: string,
      projectId: string,
      orderId: string,
    ): Promise<OrderView | null> {
      const order = await store.findOrder(creatorId, projectId, orderId);
      return order ? orderView(order) : null;
    },

    async listEntitlements(
      creatorId: string,
      projectId: string,
      limit: number,
    ): Promise<EntitlementView[]> {
      const now = new Date();
      return (await store.listEntitlements(creatorId, projectId, limit)).map(
        (entitlement) => entitlementView(entitlement, now),
      );
    },

    async listConnections(
      creatorId: string,
      projectId: string,
    ): Promise<ConnectionsView> {
      return connectionsView(await store.listConnections(creatorId, projectId));
    },

    /** Provider accounts are creator-wide, so no project scopes this read. */
    async listProviderConnections(
      creatorId: string,
    ): Promise<ProviderConnectionsView> {
      const connections = await store.listProviderConnections(creatorId);
      return {
        display_name: null,
        connections: connections
          .filter((connection) => connection.retiredAt === null)
          .map(providerConnectionView),
      };
    },

    async listAudit(
      creatorId: string,
      projectId: string,
      limit: number,
    ): Promise<AuditEntryView[]> {
      return (await store.listAudit(creatorId, projectId, limit)).map(
        auditView,
      );
    },

    async listAlerts(
      creatorId: string,
      projectId: string,
      limit: number,
    ): Promise<AlertView[]> {
      return (await store.listAlerts(creatorId, projectId, limit)).map(
        alertView,
      );
    },

    async listClaims(
      creatorId: string,
      projectId: string,
      limit: number,
    ): Promise<ClaimView[]> {
      const now = new Date();
      return (await store.listClaims(creatorId, projectId, limit)).map(
        (claim) => claimView(claim, now),
      );
    },

    /**
     * One claim, one decrypted code, one audit row. The audit row is written
     * only after decryption succeeds, so the log never claims a reveal that
     * did not happen, and it never contains the code.
     */
    async revealClaim(
      creatorId: string,
      projectId: string,
      claimId: string,
      actorId: string,
    ): Promise<{ id: string; claim_code: string } | null> {
      const record = await store.findClaimCode(creatorId, projectId, claimId);
      if (!record) return null;
      const claimCode = encryption.decrypt(record.ciphertext);
      await store.recordClaimReveal(
        creatorId,
        projectId,
        claimId,
        actorId,
        new Date(),
      );
      return { id: record.id, claim_code: claimCode };
    },
  };
}
