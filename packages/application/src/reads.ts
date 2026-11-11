import type {
  AlertView,
  AuditEntryView,
  ConnectionsView,
  EntitlementView,
  OrderView,
  ProviderConnectionView,
} from '@flea-market/contracts';

export type OrderRecord = {
  id: string;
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
  createdAt: Date;
};

export type EntitlementRecord = {
  id: string;
  orderId: string | null;
  planVersionId: string | null;
  quota: number;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date | null;
};

export type CreatorConnectionRecord = {
  id: string;
  endpointUrl: string;
  createdAt: Date;
};

export type ProviderConnectionRecord = {
  id: string;
  provider: ProviderConnectionView['provider'];
  providerAccountId: string;
  createdAt: Date;
};

export type ConnectionsRecord = {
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
  actorType: string;
  actorId: string;
  entityType: string;
  entityId: string;
  action: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  occurredAt: Date;
};

export type CreatorReadStore = {
  findCreatorForSubject(
    issuer: string,
    subject: string,
  ): Promise<string | null>;
  listOrders(creatorId: string, limit: number): Promise<OrderRecord[]>;
  findOrder(creatorId: string, orderId: string): Promise<OrderRecord | null>;
  listEntitlements(
    creatorId: string,
    limit: number,
  ): Promise<EntitlementRecord[]>;
  listConnections(creatorId: string): Promise<ConnectionsRecord>;
  listAudit(creatorId: string, limit: number): Promise<AuditEntryRecord[]>;
  listAlerts(creatorId: string, limit: number): Promise<AlertRecord[]>;
};

function orderView(order: OrderRecord): OrderView {
  return {
    id: order.id,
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
    created_at: order.createdAt.toISOString(),
  };
}

function entitlementView(entitlement: EntitlementRecord): EntitlementView {
  return {
    id: entitlement.id,
    order_id: entitlement.orderId,
    plan_version_id: entitlement.planVersionId,
    quota: entitlement.quota,
    expires_at: entitlement.expiresAt.toISOString(),
    revoked_at: entitlement.revokedAt?.toISOString() ?? null,
    created_at: entitlement.createdAt?.toISOString() ?? null,
  };
}

function connectionsView(connections: ConnectionsRecord): ConnectionsView {
  return {
    creator_connections: connections.creatorConnections.map((connection) => ({
      id: connection.id,
      endpoint_url: connection.endpointUrl,
      created_at: connection.createdAt.toISOString(),
    })),
    provider_connections: connections.providerConnections.map((connection) => ({
      id: connection.id,
      provider: connection.provider,
      provider_account_id: connection.providerAccountId,
      created_at: connection.createdAt.toISOString(),
    })),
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

export function createReadUseCases(store: CreatorReadStore) {
  return {
    async listOrders(creatorId: string, limit: number): Promise<OrderView[]> {
      return (await store.listOrders(creatorId, limit)).map(orderView);
    },

    async getOrder(
      creatorId: string,
      orderId: string,
    ): Promise<OrderView | null> {
      const order = await store.findOrder(creatorId, orderId);
      return order ? orderView(order) : null;
    },

    async listEntitlements(
      creatorId: string,
      limit: number,
    ): Promise<EntitlementView[]> {
      return (await store.listEntitlements(creatorId, limit)).map(
        entitlementView,
      );
    },

    async listConnections(creatorId: string): Promise<ConnectionsView> {
      return connectionsView(await store.listConnections(creatorId));
    },

    async listAudit(
      creatorId: string,
      limit: number,
    ): Promise<AuditEntryView[]> {
      return (await store.listAudit(creatorId, limit)).map(auditView);
    },

    async listAlerts(creatorId: string, limit: number): Promise<AlertView[]> {
      return (await store.listAlerts(creatorId, limit)).map(alertView);
    },
  };
}
