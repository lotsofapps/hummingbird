import { describe, expect, it, vi } from 'vitest';
import type {
  AuditEntryRecord,
  ClaimRecord,
  CreatorReadStore,
  EntitlementRecord,
  OrderRecord,
} from './reads.js';
import { createReadUseCases } from './reads.js';
import { createAesGcmEncryption } from './commerce.js';

const order: OrderRecord = {
  id: 'order-1',
  projectId: 'project-1',
  sellableItemId: 'item-1',
  slug: 'item-one',
  planVersionId: 'plan-1',
  provider: 'stripe',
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
};

const entitlement: EntitlementRecord = {
  id: 'entitlement-1',
  projectId: 'project-1',
  orderId: 'order-1',
  planVersionId: 'plan-1',
  quota: 100,
  expiresAt: new Date('2030-04-01T00:00:00Z'),
  revokedAt: null,
  createdAt: new Date('2026-03-01T00:00:00Z'),
  slug: 'item-one',
  buyerHandleHash: '9f2c1a2b3c4d5e6f'.padEnd(64, '0'),
  used: 34,
  held: 6,
};

function fixture() {
  const audit: AuditEntryRecord = {
    id: '12',
    projectId: 'project-1',
    actorType: 'creator_service',
    actorId: 'creator-1',
    entityType: 'plan_version',
    entityId: 'plan-1',
    action: 'plan_created',
    before: {},
    after: { name: 'starter' },
    occurredAt: new Date('2026-03-01T00:00:00Z'),
  };
  const claim: ClaimRecord = {
    id: '66666666-6666-4666-8666-666666666666',
    projectId: 'project-1',
    orderId: order.id,
    slug: order.slug,
    issuedAt: new Date('2026-03-01T00:00:00Z'),
    redeemedAt: new Date('2026-03-02T00:00:00Z'),
    validUntil: new Date('2030-04-01T00:00:00Z'),
    remaining: 66,
    total: 100,
    paymentStatus: 'paid',
    fulfillmentStatus: 'fulfilled',
    revokedAt: null,
    source: 'platform_checkout',
    mode: 'live',
    paymentCode: null,
  };
  const encryption = createAesGcmEncryption('11'.repeat(32));
  const store: CreatorReadStore = {
    findCreatorForSubject: vi.fn<CreatorReadStore['findCreatorForSubject']>(
      async () => 'creator-1',
    ),
    resolveCreatorForVerifiedIdentity: vi.fn<
      CreatorReadStore['resolveCreatorForVerifiedIdentity']
    >(async () => 'creator-1'),
    listOrders: vi.fn<CreatorReadStore['listOrders']>(async () => [order]),
    findOrder: vi.fn<CreatorReadStore['findOrder']>(async () => order),
    listEntitlements: vi.fn<CreatorReadStore['listEntitlements']>(async () => [
      entitlement,
    ]),
    listConnections: vi.fn<CreatorReadStore['listConnections']>(async () => ({
      displayName: null,
      creatorConnections: [
        {
          id: 'creator-connection-1',
          projectId: 'project-1',
          endpointUrl: 'https://creator.example/api',
          createdAt: new Date('2026-02-01T00:00:00Z'),
          updatedAt: new Date('2026-02-01T00:00:00Z'),
        },
      ],
    })),
    listAudit: vi.fn<CreatorReadStore['listAudit']>(async () => [audit]),
    listAlerts: vi.fn<CreatorReadStore['listAlerts']>(async () => []),
    listClaims: vi.fn<CreatorReadStore['listClaims']>(async () => [claim]),
    findClaimCode: vi.fn<CreatorReadStore['findClaimCode']>(async () => ({
      id: claim.id,
      ciphertext: encryption.encrypt('HB-9F2C-4471'),
    })),
    recordClaimReveal: vi.fn<CreatorReadStore['recordClaimReveal']>(
      async () => undefined,
    ),
  };
  return {
    useCases: createReadUseCases(store, encryption),
    store,
    claim,
  };
}

describe('creator read use cases', () => {
  it('maps the stored order snapshot to the view', async () => {
    const { useCases } = fixture();
    expect(await useCases.listOrders('creator-1', 'project-1', 10)).toEqual([
      {
        id: 'order-1',
        project_id: 'project-1',
        sellable_item_id: 'item-1',
        slug: 'item-one',
        plan_version_id: 'plan-1',
        provider: 'stripe',
        payment_status: 'paid',
        fulfillment_status: 'fulfilled',
        price_minor: 500,
        currency: 'USD',
        paid_amount_minor: 500,
        paid_currency: 'USD',
        quota: 100,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        product_ref: 'product-1',
        display_metadata: order.displayMetadata,
        mode: 'live',
        created_at: '2026-03-01T00:00:00.000Z',
      },
    ]);
  });

  it('marks an off-platform order with its ticket state and leaves a card row unchanged', async () => {
    const { useCases, store } = fixture();
    vi.mocked(store.listOrders).mockResolvedValueOnce([
      {
        ...order,
        source: 'direct_sale',
        paymentCode: 'WX-2026-000123',
        channel: 'wechat',
        ticketState: 'active',
      },
      order,
    ]);
    const views = await useCases.listOrders('creator-1', 'project-1', 10);
    expect(views[0]).toMatchObject({
      source: 'direct_sale',
      payment_code: 'WX-2026-000123',
      channel: 'wechat',
      ticket_state: 'active',
    });
    expect(views[1]).not.toHaveProperty('source');
    expect(views[1]).not.toHaveProperty('payment_code');
    expect(views[1]).not.toHaveProperty('channel');
    expect(views[1]).not.toHaveProperty('ticket_state');
  });

  it('shows a payment code only on an off-platform claim', async () => {
    const { useCases, store, claim } = fixture();
    vi.mocked(store.listClaims).mockResolvedValueOnce([
      {
        ...claim,
        id: 'off-platform-claim',
        source: 'direct_sale',
        paymentCode: 'WX-2026-000123',
      },
      claim,
    ]);
    const views = await useCases.listClaims('creator-1', 'project-1', 10);
    expect(views[0]).toMatchObject({ payment_code: 'WX-2026-000123' });
    expect(views[1]).not.toHaveProperty('payment_code');
  });

  it('scopes every read to the creator and the requested limit', async () => {
    const { useCases, store } = fixture();
    await useCases.listOrders('creator-1', 'project-1', 25);
    await useCases.getOrder('creator-1', 'project-1', 'order-1');
    await useCases.listEntitlements('creator-1', 'project-1', 5);
    await useCases.listConnections('creator-1', 'project-1');
    await useCases.listAudit('creator-1', 'project-1', 10);
    expect(store.listOrders).toHaveBeenCalledWith('creator-1', 'project-1', 25);
    expect(store.findOrder).toHaveBeenCalledWith(
      'creator-1',
      'project-1',
      'order-1',
    );
    expect(store.listEntitlements).toHaveBeenCalledWith(
      'creator-1',
      'project-1',
      5,
    );
    expect(store.listConnections).toHaveBeenCalledWith(
      'creator-1',
      'project-1',
    );
    expect(store.listAudit).toHaveBeenCalledWith('creator-1', 'project-1', 10);
  });

  it('returns null for an order outside the tenant', async () => {
    const { useCases, store } = fixture();
    vi.mocked(store.findOrder).mockResolvedValueOnce(null);
    expect(
      await useCases.getOrder('creator-1', 'project-1', 'other-order'),
    ).toBeNull();
  });

  it('maps entitlement timestamps, budget and the masked buyer reference', async () => {
    const { useCases, store } = fixture();
    vi.mocked(store.listEntitlements).mockResolvedValueOnce([
      { ...entitlement, revokedAt: new Date('2026-03-02T00:00:00Z') },
      {
        ...entitlement,
        id: 'entitlement-2',
        orderId: null,
        planVersionId: null,
        createdAt: null,
        slug: null,
        buyerHandleHash: null,
        used: 0,
        held: 0,
      },
    ]);
    expect(
      await useCases.listEntitlements('creator-1', 'project-1', 10),
    ).toEqual([
      {
        id: 'entitlement-1',
        project_id: 'project-1',
        order_id: 'order-1',
        plan_version_id: 'plan-1',
        quota: 100,
        expires_at: '2030-04-01T00:00:00.000Z',
        revoked_at: '2026-03-02T00:00:00.000Z',
        created_at: '2026-03-01T00:00:00.000Z',
        slug: 'item-one',
        buyer_ref: 'buyer ••••9f2c1a2b',
        used: 34,
        held: 6,
        remaining: 60,
        state: 'revoked',
      },
      {
        id: 'entitlement-2',
        project_id: 'project-1',
        order_id: null,
        plan_version_id: null,
        quota: 100,
        expires_at: '2030-04-01T00:00:00.000Z',
        revoked_at: null,
        created_at: null,
        slug: null,
        buyer_ref: null,
        used: 0,
        held: 0,
        remaining: 100,
        state: 'issued',
      },
    ]);
  });

  it('reads one state word from the ledger, with revoked over expiry', async () => {
    const { useCases, store } = fixture();
    vi.mocked(store.listEntitlements).mockResolvedValueOnce([
      entitlement,
      { ...entitlement, id: 'nearly', used: 82, held: 0 },
      { ...entitlement, id: 'exactly-nearly', used: 80, held: 0 },
      { ...entitlement, id: 'spent', used: 100 },
      { ...entitlement, id: 'held-spent', used: 90, held: 10 },
      {
        ...entitlement,
        id: 'issued',
        used: 0,
        held: 0,
        expiresAt: new Date('2030-04-01T00:00:00Z'),
      },
      {
        ...entitlement,
        id: 'expired',
        used: 0,
        held: 0,
        expiresAt: new Date('2020-04-01T00:00:00Z'),
      },
      {
        ...entitlement,
        id: 'revoked-expired',
        expiresAt: new Date('2020-04-01T00:00:00Z'),
        revokedAt: new Date('2026-03-02T00:00:00Z'),
      },
    ]);

    const views = await useCases.listEntitlements('creator-1', 'project-1', 10);
    expect(views.map((view) => view.state)).toEqual([
      'active',
      'nearly_spent',
      'nearly_spent',
      'spent',
      'spent',
      'issued',
      'expired',
      'revoked',
    ]);
    expect(views.map((view) => view.remaining)).toEqual([
      60, 18, 20, 0, 0, 100, 100, 60,
    ]);
  });

  it('maps connections without credentials', async () => {
    const { useCases } = fixture();
    expect(await useCases.listConnections('creator-1', 'project-1')).toEqual({
      display_name: null,
      creator_connections: [
        {
          id: 'creator-connection-1',
          project_id: 'project-1',
          endpoint_url: 'https://creator.example/api',
          created_at: '2026-02-01T00:00:00.000Z',
          updated_at: '2026-02-01T00:00:00.000Z',
        },
      ],
    });
  });

  it('maps claims with one state word and the ledger budget, never the code', async () => {
    const { useCases, store, claim } = fixture();
    vi.mocked(store.listClaims).mockResolvedValueOnce([
      {
        ...claim,
        id: 'issue',
        redeemedAt: null,
        validUntil: null,
        remaining: null,
        total: null,
      },
      claim,
      { ...claim, id: 'expire', validUntil: new Date('2020-01-01T00:00:00Z') },
      {
        ...claim,
        id: 'void',
        paymentStatus: 'failed',
        fulfillmentStatus: 'awaiting_payment',
        redeemedAt: null,
      },
    ]);

    const views = await useCases.listClaims('creator-1', 'project-1', 10);
    expect(views.map((view) => view.state)).toEqual([
      'issued',
      'redeemed',
      'expired',
      'void',
    ]);
    expect(views[0]).toMatchObject({
      remaining: null,
      total: null,
      valid_until: null,
    });
    expect(views[1]).toMatchObject({
      remaining: 66,
      total: 100,
      valid_until: '2030-04-01T00:00:00.000Z',
    });
    expect(store.listClaims).toHaveBeenCalledWith('creator-1', 'project-1', 10);
    expect(JSON.stringify(views)).not.toContain('HB-9F2C');
  });

  it('reveals one claim and records exactly one audit row', async () => {
    const { useCases, store, claim } = fixture();
    expect(
      await useCases.revealClaim(
        'creator-1',
        'project-1',
        claim.id,
        'creator-1',
      ),
    ).toEqual({ id: claim.id, claim_code: 'HB-9F2C-4471' });
    expect(store.recordClaimReveal).toHaveBeenCalledTimes(1);
    expect(store.recordClaimReveal).toHaveBeenCalledWith(
      'creator-1',
      'project-1',
      claim.id,
      'creator-1',
      expect.any(Date),
    );
  });

  it('returns null instead of revealing a claim outside the tenant', async () => {
    const { useCases, store, claim } = fixture();
    vi.mocked(store.findClaimCode).mockResolvedValueOnce(null);
    expect(
      await useCases.revealClaim(
        'other-creator',
        'project-1',
        claim.id,
        'other-creator',
      ),
    ).toBeNull();
    expect(store.findClaimCode).toHaveBeenCalledWith(
      'other-creator',
      'project-1',
      claim.id,
    );
    expect(store.recordClaimReveal).not.toHaveBeenCalled();
  });

  it('maps an audit entry with its before and after state', async () => {
    const { useCases } = fixture();
    expect(await useCases.listAudit('creator-1', 'project-1', 10)).toEqual([
      {
        id: '12',
        project_id: 'project-1',
        actor_type: 'creator_service',
        actor_id: 'creator-1',
        entity_type: 'plan_version',
        entity_id: 'plan-1',
        action: 'plan_created',
        before_state: {},
        after_state: { name: 'starter' },
        occurred_at: '2026-03-01T00:00:00.000Z',
      },
    ]);
  });
});

describe('commerce use cases', () => {
  it('lists only orders in the project current mode', async () => {
    const { useCases, store } = fixture();
    vi.mocked(store.listOrders).mockResolvedValueOnce([
      { ...order, id: 'order-live', mode: 'live' },
    ]);
    const views = await useCases.listOrders('creator-1', 'project-1', 10);
    expect(views.map((view) => view.mode)).toEqual(['live']);
    expect(views.map((view) => view.id)).toEqual(['order-live']);
  });
});
