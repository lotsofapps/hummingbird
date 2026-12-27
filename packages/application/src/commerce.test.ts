import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type {
  ClaimRedemptionResult,
  CommerceStore,
  EmailSender,
  PurchaseSnapshot,
} from './commerce.js';
import {
  createAesGcmEncryption,
  createCommerceUseCases,
  createPurchaseHandleSigner,
} from './commerce.js';
import {
  CreatorRequestError,
  withCheckoutProbe,
} from '@hummingbird/providers/commerce';
import type { CreatorService } from '@hummingbird/providers/commerce';

const snapshot: PurchaseSnapshot = {
  sellableItemId: 'item-1',
  creatorId: 'creator-1',
  projectId: 'project-1',
  slug: 'starter',
  productRef: 'product-1',
  planVersionId: 'plan-1',
  creatorConnectionId: 'creator-connection-1',
  endpointUrl: 'https://creator.example/api',
  priceMinor: 500,
  currency: 'USD',
  quota: 100,
  quotaUnit: 'credits',
  validitySeconds: 86400,
  metadata: { name: 'Starter' },
};

const projectConfig = {
  sandbox: {
    service_url: null,
    payment_paths: [],
    checkout_url: null,
    params: {},
  },
  live: {
    service_url: null,
    payment_paths: ['provider_checkout' as const],
    checkout_url: 'https://creator.example/checkout',
    params: {},
  },
};

const saleBase = {
  projectStatus: 'live' as const,
  projectConfig,
  plan: { paid: true, within_live_slots: true },
  offerStage: 'published' as const,
  offerServiceUrl: null,
  linkId: 'linkid123456',
  coverUrl: null,
  videoUrl: null,
  galleryUrls: [],
  galleryLayout: null,
  offerPosition: 1,
  project: {
    public_id: 'pub_project_1',
    name: 'Default',
    status: 'live' as const,
    theme: 'slip' as const,
    accent: 'rust' as const,
    mark_url: null,
    cover_url: null,
    intro_video_url: null,
    list_layout: null,
    cover_style: null,
  },
};

const cachedMetadata = {
  name: 'Starter',
  description: 'A starter plan',
  image_url: 'https://img.example/starter.png',
};

const id = (value: string) => createHash('sha256').update(value).digest('hex');

function fixture(
  options: { checkoutUrl?: string; platformBaseUrl?: string } = {},
) {
  const fixtureConfig = options.checkoutUrl
    ? {
        ...projectConfig,
        live: { ...projectConfig.live, checkout_url: options.checkoutUrl },
      }
    : projectConfig;
  let record: Awaited<ReturnType<CommerceStore['beginCheckout']>> | null = null;
  const store: CommerceStore = {
    findPublishedItem: vi.fn(async () => ({
      ...saleBase,
      projectConfig: fixtureConfig,
      snapshot: { ...snapshot, metadata: cachedMetadata },
    })),
    findPublicProject: vi.fn(async () => null),
    findCheckout: vi.fn(async () => record),
    beginCheckout: vi.fn(async (input) => {
      if (record) return record;
      record = {
        payloadHash: input.payloadHash,
        orderId: 'order-1',
        checkoutSessionId: 'checkout-1',
        snapshot: input.snapshot,
        purchaseHandleHash: input.purchaseHandleHash,
        purchaseHandleNonceCiphertext: input.purchaseHandleNonceCiphertext,
        purchaseHandleKeyVersion: input.purchaseHandleKeyVersion,
        checkoutNonceCiphertext: input.checkoutNonceCiphertext ?? null,
        providerIdempotencyKey: input.providerIdempotencyKey,
        reservationAttemptKey: input.reservationAttemptKey,
        reservationId: null,
        reservationExpiresAt: null,
        paymentDueAt: input.paymentDueAt,
        providerSessionId: null,
        providerCheckoutUrlCiphertext: null,
        providerCheckoutExpiresAt: null,
      };
      return record;
    }),
    saveProviderCheckout: vi.fn(
      async ({
        record: saved,
        providerSessionId,
        checkoutUrlCiphertext,
        expiresAt,
      }) => {
        if (record && record.orderId === saved.orderId) {
          record = {
            ...record,
            providerSessionId,
            providerCheckoutUrlCiphertext: checkoutUrlCiphertext,
            providerCheckoutExpiresAt: expiresAt,
          };
        }
      },
    ),
    getOrderForPayment: vi.fn(async () => ({
      orderId: 'order-1',
      creatorId: 'creator-1',
      projectId: 'project-1',
      paymentStatus: 'pending' as const,
      fulfillmentStatus: 'awaiting_payment' as const,
      amountMinor: 500,
      currency: 'USD',
      reservationId: null,
      mode: 'live' as const,
      creatorConnectionId: snapshot.creatorConnectionId,
      confirmationKey: null,
      providerSessionId: 'session-1',
      productRef: snapshot.productRef,
      createdAt: new Date('2026-02-01T00:00:00Z'),
      paymentDueAt: new Date('2026-10-29T12:30:00Z'),
    })),
    completeFulfillment: vi.fn(async () => ({ claimId: 'claim-1' })),
    setResolutionRequired: vi.fn(async () => undefined),
    closeDueOrders: vi.fn(async () => 0),
    claimDueConfirmations: vi.fn(async () => []),
    recordConfirmationFailure: vi.fn(async () => ({
      alert: false,
      creatorId: 'creator-1',
    })),
    claimDueAlerts: vi.fn(async () => []),
    markAlertDelivered: vi.fn(async () => undefined),
    recordAlertFailure: vi.fn(async () => undefined),
    redeemClaim: vi.fn(async () => ({
      status: 'redeemed' as const,
      entitlementId: 'entitlement-1',
      expiresAt: new Date('2026-10-30T12:00:00Z'),
      serviceUrl: null,
    })),
    findClaimPreview: vi.fn(async () => ({
      itemName: 'Starter',
      itemDescription: 'A starter plan',
      itemImageUrl: 'https://img.example/starter.png',
      priceMinor: 500,
      currency: 'USD',
      quota: 100,
      quotaUnit: 'credits',
      validitySeconds: 86400,
      sellerName: 'Willow Labs',
      endpointUrl: 'https://creator.example/api',
      createdAt: new Date('2026-10-29T12:00:00Z'),
    })),
    findRecoverableOrders: vi.fn(async () => [
      {
        orderId: 'order-1',
        itemSlug: 'starter',
        purchasedAt: new Date('2026-10-20T09:00:00Z'),
      },
    ]),
    countRecoveryAttempts: vi.fn(async () => ({ byClient: 0, byEmail: 0 })),
    recordRecoveryAttempt: vi.fn(async () => undefined),
    createRecoveryChallenge: vi.fn(async () => undefined),
    consumeRecoveryChallenge: vi.fn(async () => 'ok' as const),
    findRecoverySession: vi.fn(async () => ({
      emailHash: 'hash',
      orderIds: ['order-1'],
    })),
    getRecoveryOrders: vi.fn(async () => [
      {
        orderId: 'order-1',
        itemSlug: 'starter',
        purchasedAt: new Date('2026-10-20T09:00:00Z'),
      },
    ]),
    issueReplacementHandle: vi.fn(
      async (): Promise<'ok' | 'not_found' | 'claim_not_redeemable'> => 'ok',
    ),
    ensurePurchaseHandle: vi.fn(async (input) => ({
      handleHash: input.handleHash,
      nonceCiphertext: input.nonceCiphertext,
      keyVersion: input.keyVersion,
    })),
    issueSupportHandle: vi.fn(async () => 'ok' as const),
    purgeRecoveryData: vi.fn(async () => undefined),
    getRecoveryEmail: vi.fn(async () => null),
    markClaimDelivered: vi.fn(async () => undefined),
    getPurchaseStatus: vi.fn(async () => ({
      paymentStatus: 'pending' as const,
      fulfillmentStatus: 'awaiting_payment' as const,
      claimCodeCiphertext: null,
      orderId: 'order-1',
      snapshot,
      createdAt: new Date('2026-10-29T12:00:00Z'),
      paymentDueAt: new Date('2026-10-29T12:30:00Z'),
      offerLinkId: 'starter',
      redeemedAt: null,
      serviceUrl: null,
      entitlement: null,
    })),
  };
  const reserve = vi.fn<CreatorService['reserve']>(async () => ({
    status: 'reserved',
    reservationId: 'reservation-1',
    expiresAt: new Date('2026-10-29T12:10:00Z'),
  }));
  const confirm = vi.fn<CreatorService['confirm']>(async () => 'consumed');
  const checkAvailability = vi.fn<CreatorService['checkAvailability']>(
    async () => ({ available: true }),
  );
  const probeEndpoint = vi.fn<CreatorService['probeEndpoint']>(async () => {});
  const testEndpoint = vi.fn<CreatorService['testEndpoint']>(async () => ({
    availability: { outcome: 'not_answering' as const },
    checkoutUrls: [],
  }));
  const reservationCalls: CreatorService = {
    reserve,
    confirm,
    checkAvailability,
    probeEndpoint,
    testEndpoint,
  };
  const creator = reservationCalls satisfies CreatorService;
  const encryption = createAesGcmEncryption('11'.repeat(32));
  const handles = createPurchaseHandleSigner('v1', '22'.repeat(32));
  const alert = vi.fn(async () => undefined);
  const log = { warn: vi.fn() };
  const email = { send: vi.fn<EmailSender['send']>(async () => undefined) };
  const useCases = createCommerceUseCases({
    store,
    creator,
    handles,
    encryption,
    email,
    alert,
    log,
    now: () => new Date('2026-10-29T12:00:00Z'),
    platformBaseUrl: options.platformBaseUrl,
    random: (() => {
      let next = 0;
      return () => `random-${++next}`;
    })(),
  });
  return {
    store,
    creator,
    reserve,
    confirm,
    checkAvailability,
    encryption,
    handles,
    alert,
    log,
    email,
    useCases,
  };
}

describe('commerce use cases', () => {
  it('hands the buyer to the creator checkout with a 30-minute payment window and reuses persisted results on retry', async () => {
    const f = fixture({ checkoutUrl: 'https://creator.example/checkout' });
    const request = {
      sellable_item_link_id: 'starter',
      idempotency_key: 'checkout-key',
    };
    const first = await f.useCases.checkout(request);
    const retry = await f.useCases.checkout(request);
    expect(first.order_id).toBe('order-1');
    expect(first.checkout_url).toContain('https://creator.example/checkout');
    expect(retry.order_id).toBe(first.order_id);
    expect(retry.checkout_url).toBe(first.checkout_url);
    expect(retry.purchase_handle).toBe(first.purchase_handle);
    expect(f.store.beginCheckout).toHaveBeenCalledTimes(1);
    expect(f.store.beginCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentDueAt: new Date('2026-10-29T12:30:00Z'),
      }),
    );
    expect(f.store.saveProviderCheckout).toHaveBeenCalledTimes(1);
    expect(f.reserve).not.toHaveBeenCalled();
    expect(f.checkAvailability).not.toHaveBeenCalled();
  });

  it('refuses checkout with the derived on-sale reason and never falls back to purchase', async () => {
    const f = fixture();
    vi.mocked(f.store.findPublishedItem).mockResolvedValue({
      ...saleBase,
      projectStatus: 'sandbox',
      snapshot: { ...snapshot, metadata: cachedMetadata },
    });
    await expect(
      f.useCases.checkout({
        sellable_item_link_id: 'starter',
        idempotency_key: 'checkout-key',
      }),
    ).rejects.toMatchObject({
      code: 'project_sandbox',
      message:
        'This project is in Sandbox, so it cannot sell. Go live before selling.',
      fixUrl: '/setup/project',
    });
    expect(f.store.beginCheckout).not.toHaveBeenCalled();
  });

  it('uses the live mode checkout page for every offer and refuses when no path is chosen', async () => {
    const f = fixture({
      checkoutUrl: 'https://creator.example/checkout',
    });
    const result = await f.useCases.checkout({
      sellable_item_link_id: 'starter',
      idempotency_key: 'checkout-key',
    });
    expect(result.checkout_url).toContain('https://creator.example/checkout?');
    expect(
      vi.mocked(f.store.saveProviderCheckout).mock.calls[0]![0].handoffResult,
    ).toBe(result.checkout_url);

    const g = fixture();
    vi.mocked(g.store.findPublishedItem).mockResolvedValue({
      ...saleBase,
      projectConfig: {
        ...projectConfig,
        live: { ...projectConfig.live, payment_paths: [], checkout_url: null },
      },
      snapshot: { ...snapshot, metadata: cachedMetadata },
    });
    await expect(
      g.useCases.checkout({
        sellable_item_link_id: 'starter',
        idempotency_key: 'another-key',
      }),
    ).rejects.toMatchObject({
      code: 'payment_path_missing',
      fixUrl: '/setup/project',
    });
  });

  it('allows both payment paths in one mode and refuses on-site checkout for direct sale alone', async () => {
    const f = fixture({ checkoutUrl: 'https://creator.example/checkout' });
    vi.mocked(f.store.findPublishedItem).mockResolvedValue({
      ...saleBase,
      projectConfig: {
        ...projectConfig,
        live: {
          ...projectConfig.live,
          payment_paths: ['provider_checkout', 'direct_sale'],
        },
      },
      snapshot: { ...snapshot, metadata: cachedMetadata },
    });
    await expect(f.useCases.getPublicItem('starter')).resolves.toMatchObject({
      purchasable: true,
      on_sale: { on_sale: true },
    });
    await expect(
      f.useCases.checkout({
        sellable_item_link_id: 'starter',
        idempotency_key: 'both-paths-key',
      }),
    ).resolves.toMatchObject({ order_id: 'order-1' });
    expect(f.store.beginCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        snapshot: expect.objectContaining({ paymentPath: 'provider_checkout' }),
      }),
    );

    const g = fixture();
    vi.mocked(g.store.findPublishedItem).mockResolvedValue({
      ...saleBase,
      projectConfig: {
        ...projectConfig,
        live: {
          ...projectConfig.live,
          payment_paths: ['direct_sale'],
          checkout_url: null,
        },
      },
      snapshot: { ...snapshot, metadata: cachedMetadata },
    });
    await expect(g.useCases.getPublicItem('starter')).resolves.toMatchObject({
      purchasable: false,
      on_sale: { on_sale: true },
    });
    await expect(
      g.useCases.checkout({
        sellable_item_link_id: 'starter',
        idempotency_key: 'direct-only-key',
      }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'Direct sale does not start an on-site checkout.',
    });
    expect(g.store.beginCheckout).not.toHaveBeenCalled();
  });

  it('passes mode and offer detail in the handoff and refuses a mismatched paid notice mode', async () => {
    const f = fixture({ checkoutUrl: 'https://creator.example/checkout' });
    const live = {
      ...projectConfig.live,
      service_url: 'https://creator.example/service',
      params: { tier: 'live' },
    };
    vi.mocked(f.store.findPublishedItem).mockResolvedValue({
      ...saleBase,
      projectConfig: { ...projectConfig, live },
      snapshot: { ...snapshot, metadata: cachedMetadata },
    });
    const result = await f.useCases.checkout({
      sellable_item_link_id: 'starter',
      idempotency_key: 'checkout-key',
    });
    const handoff = new URL(result.checkout_url);
    expect(handoff.searchParams.get('mode')).toBe('live');
    expect(handoff.searchParams.get('offer_id')).toBe('item-1');
    expect(handoff.searchParams.get('offer_slug')).toBe('starter');
    expect(handoff.searchParams.get('offer_name')).toBe('Starter');
    expect(handoff.searchParams.get('plan_version_id')).toBe('plan-1');
    expect(handoff.searchParams.has('price_id')).toBe(false);
    expect(handoff.searchParams.get('order_id')).toBe('order-1');
    expect(handoff.searchParams.get('checkout_key')).toBeTruthy();
    expect(handoff.searchParams.get('params')).toBe(
      JSON.stringify({ tier: 'live' }),
    );
    expect(f.reserve).not.toHaveBeenCalled();
    expect(f.checkAvailability).not.toHaveBeenCalled();
    expect(vi.mocked(f.store.beginCheckout).mock.calls[0]![0].snapshot).toEqual(
      expect.objectContaining({
        mode: 'live',
        handoffUrl: 'https://creator.example/checkout',
        handoffParams: { tier: 'live' },
        handoffResult: null,
      }),
    );
    f.store.recordPaidNotice = vi.fn<
      NonNullable<CommerceStore['recordPaidNotice']>
    >(async () => ({ outcome: 'paid', claimId: 'claim-1' }));
    await expect(
      f.useCases.markPaidNotice({
        creatorId: 'creator-1',
        orderId: 'order-1',
        actorId: 'creator-1',
        source: 'service',
        checkoutKey: 'checkout-key',
        amountMinor: 500,
        currency: 'USD',
        mode: 'sandbox',
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(f.store.recordPaidNotice).not.toHaveBeenCalled();
    await expect(
      f.useCases.markPaidNotice({
        creatorId: 'creator-1',
        orderId: 'order-1',
        actorId: 'creator-1',
        source: 'service',
        checkoutKey: 'checkout-key',
        amountMinor: 500,
        currency: 'USD',
        mode: 'live',
      }),
    ).resolves.toEqual({ outcome: 'paid' });
  });

  it('uses the slug when the display name is blank on public, checkout, and status reads', async () => {
    const f = fixture({ checkoutUrl: 'https://creator.example/checkout' });
    const blankNameSnapshot = {
      ...snapshot,
      metadata: { ...cachedMetadata, name: '   ' },
    };
    vi.mocked(f.store.findPublishedItem).mockResolvedValue({
      ...saleBase,
      projectConfig,
      snapshot: blankNameSnapshot,
    });
    await expect(f.useCases.getPublicItem('starter')).resolves.toMatchObject({
      name: 'starter',
    });
    const result = await f.useCases.checkout({
      sellable_item_link_id: 'starter',
      idempotency_key: 'checkout-key',
    });
    const handoff = new URL(result.checkout_url);
    expect(handoff.searchParams.get('offer_name')).toBe('starter');
    expect(
      vi.mocked(f.store.beginCheckout).mock.calls[0]![0].snapshot.metadata,
    ).toEqual(expect.objectContaining({ name: 'starter' }));
    vi.mocked(f.store.getPurchaseStatus).mockResolvedValueOnce({
      paymentStatus: 'pending',
      fulfillmentStatus: 'awaiting_payment',
      claimCodeCiphertext: null,
      orderId: 'order-1',
      snapshot: blankNameSnapshot,
      createdAt: new Date('2026-10-29T12:00:00Z'),
      paymentDueAt: new Date('2026-10-29T12:30:00Z'),
      offerLinkId: 'starter',
      redeemedAt: null,
      serviceUrl: null,
      entitlement: null,
    });
    await expect(f.useCases.purchaseStatus('handle')).resolves.toMatchObject({
      offer_name: 'starter',
    });
  });

  it('puts the platform origin on the creator checkout handoff', async () => {
    const f = fixture({
      checkoutUrl: 'https://creator.example/checkout',
      platformBaseUrl: 'https://platform.example//',
    });
    const result = await f.useCases.checkout({
      sellable_item_link_id: 'starter',
      idempotency_key: 'checkout-key',
    });
    const handoff = new URL(result.checkout_url);
    expect(handoff.origin + handoff.pathname).toBe(
      'https://creator.example/checkout',
    );
    expect(handoff.searchParams.get('order_id')).toBe('order-1');
    expect(handoff.searchParams.get('platform_base_url')).toBe(
      'https://platform.example',
    );
  });

  it('uses the same handoff parameter names for the buyer handoff and the console probe', async () => {
    const f = fixture({
      checkoutUrl: 'https://creator.example/checkout',
      platformBaseUrl: 'https://platform.example/',
    });
    const live = {
      ...projectConfig.live,
      params: { tier: 'live', region: 'eu' },
    };
    vi.mocked(f.store.findPublishedItem).mockResolvedValue({
      ...saleBase,
      projectConfig: { ...projectConfig, live },
      snapshot: { ...snapshot, metadata: cachedMetadata },
    });
    const result = await f.useCases.checkout({
      sellable_item_link_id: 'starter',
      idempotency_key: 'checkout-key',
    });
    const handoff = new URL(result.checkout_url);
    const probe = withCheckoutProbe(
      new URL('https://creator.example/checkout'),
      {
        creatorId: 'creator-1',
        mode: 'live',
        params: { tier: 'live', region: 'eu' },
        platformBaseUrl: 'https://platform.example/',
      },
    );
    expect([...probe.searchParams.keys()].sort()).toEqual(
      [...handoff.searchParams.keys()].sort(),
    );
    expect(probe.searchParams.get('mode')).toBe(
      handoff.searchParams.get('mode'),
    );
    expect(probe.searchParams.get('params')).toBe(
      handoff.searchParams.get('params'),
    );
    expect(probe.searchParams.get('creator_id')).toBe(
      handoff.searchParams.get('creator_id'),
    );
    expect(probe.searchParams.get('platform_base_url')).toBe(
      handoff.searchParams.get('platform_base_url'),
    );
  });

  it('omits the platform origin from the handoff when none is configured', async () => {
    const f = fixture({ checkoutUrl: 'https://creator.example/checkout' });
    const result = await f.useCases.checkout({
      sellable_item_link_id: 'starter',
      idempotency_key: 'checkout-key',
    });
    const handoff = new URL(result.checkout_url);
    expect(handoff.searchParams.has('platform_base_url')).toBe(false);
  });

  it('reuses the stored snapshot on retry without checking availability again', async () => {
    const f = fixture();
    const request = {
      sellable_item_link_id: 'starter',
      idempotency_key: 'checkout-key',
    };
    const first = await f.useCases.checkout(request);
    vi.mocked(f.store.findPublishedItem).mockResolvedValueOnce({
      ...saleBase,
      snapshot: {
        ...snapshot,
        priceMinor: 900,
        metadata: cachedMetadata,
      },
    });
    const retry = await f.useCases.checkout(request);
    expect(retry.order_id).toBe(first.order_id);
    expect(retry.checkout_url).toBe(first.checkout_url);
    expect(f.checkAvailability).not.toHaveBeenCalled();
    expect(f.store.beginCheckout).toHaveBeenCalledTimes(1);
  });

  it('starts checkout even when availability reports the service unavailable', async () => {
    const f = fixture();
    f.checkAvailability.mockResolvedValueOnce({
      available: false,
      reason: 'maintenance',
    });
    await expect(
      f.useCases.checkout({
        sellable_item_link_id: 'starter',
        idempotency_key: 'key',
      }),
    ).resolves.toMatchObject({ order_id: 'order-1' });
    expect(f.checkAvailability).not.toHaveBeenCalled();
    expect(f.reserve).not.toHaveBeenCalled();
    expect(f.store.saveProviderCheckout).toHaveBeenCalledTimes(1);
  });

  it('records actor, time, before and after for each state change', async () => {
    const f = fixture();
    const at = new Date('2026-10-29T12:00:00Z');
    const expectAudit = (audit: unknown) => {
      expect(audit).toMatchObject({
        actorType: expect.any(String),
        actorId: expect.any(String),
        before: expect.any(Object),
        after: expect.any(Object),
        occurredAt: at,
      });
    };

    await f.useCases.checkout({
      sellable_item_link_id: 'starter',
      idempotency_key: 'checkout',
    });
    const started = vi.mocked(f.store.beginCheckout).mock.calls[0]![0].audit;
    expectAudit(started);
    expect(started).toMatchObject({
      actorType: 'buyer',
      action: 'checkout_started',
      after: {
        paymentStatus: 'pending',
        fulfillmentStatus: 'awaiting_payment',
      },
    });
    const session = vi.mocked(f.store.saveProviderCheckout).mock.calls[0]![0]
      .audit;
    expectAudit(session);
    expect(session).toMatchObject({
      actorType: 'system',
      action: 'creator_checkout_handoff',
    });

    vi.mocked(f.store.claimDueConfirmations).mockResolvedValueOnce([
      {
        creatorId: 'creator-1',
        orderId: 'order-1',
        creatorConnectionId: snapshot.creatorConnectionId,
        productRef: snapshot.productRef,
        reservationId: 'reservation-1',
        confirmationKey: 'confirmation-1',
      },
    ]);
    await f.useCases.retryLegacyConfirmations();
    const fulfilled = vi.mocked(f.store.completeFulfillment).mock.calls[0]![0]
      .audit;
    expectAudit(fulfilled);
    expect(fulfilled).toMatchObject({
      actorType: 'system',
      action: 'reservation_consumed',
      before: { fulfillmentStatus: 'pending_confirmation' },
      after: { fulfillmentStatus: 'fulfilled' },
    });

    await f.useCases.redeemClaim({ claim_code: 'code-1' }, '203.0.113.5');
    const redeemed = vi.mocked(f.store.redeemClaim).mock.calls[0]![0].audit;
    expect(redeemed).toMatchObject({
      actorId: 'buyer',
      payloadHash: expect.any(String),
      idempotencyKeyHash: expect.any(String),
    });
  });

  it('drains legacy pending_confirmation orders after confirmation consumes the reservation', async () => {
    const f = fixture();
    vi.mocked(f.store.claimDueConfirmations).mockResolvedValueOnce([
      {
        creatorId: 'creator-1',
        orderId: 'order-1',
        creatorConnectionId: snapshot.creatorConnectionId,
        productRef: snapshot.productRef,
        reservationId: 'reservation-1',
        confirmationKey: 'confirm:order-1',
      },
    ]);
    await expect(f.useCases.retryLegacyConfirmations()).resolves.toBe(1);
    expect(f.creator.confirm).toHaveBeenCalledWith({
      connectionId: snapshot.creatorConnectionId,
      mode: 'live',
      params: {},
      serviceUrl: null,
      reservationId: 'reservation-1',
      confirmationKey: 'confirm:order-1',
    });
    expect(f.store.completeFulfillment).toHaveBeenCalledOnce();
    expect(f.store.completeFulfillment).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        orderId: 'order-1',
        codeHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
    );
  });

  it.each(['expired', 'unknown'] as const)(
    'moves a legacy confirmation to resolution_required when it is explicitly %s',
    async (status) => {
      const f = fixture();
      vi.mocked(f.store.claimDueConfirmations).mockResolvedValueOnce([
        {
          creatorId: 'creator-1',
          orderId: 'order-1',
          creatorConnectionId: snapshot.creatorConnectionId,
          productRef: snapshot.productRef,
          reservationId: 'reservation-1',
          confirmationKey: 'confirm:order-1',
        },
      ]);
      f.confirm.mockResolvedValueOnce(status);

      await expect(f.useCases.retryLegacyConfirmations()).resolves.toBe(0);

      expect(f.store.setResolutionRequired).toHaveBeenCalledWith(
        expect.objectContaining({
          reason: `reservation confirmation ${status}`,
        }),
      );
      expect(f.reserve).not.toHaveBeenCalled();
      expect(f.store.completeFulfillment).not.toHaveBeenCalled();
    },
  );

  it('does not replace a reservation when a legacy confirmation times out', async () => {
    const f = fixture();
    await f.useCases.checkout({
      sellable_item_link_id: 'starter',
      idempotency_key: 'checkout',
    });
    vi.mocked(f.store.claimDueConfirmations).mockResolvedValueOnce([
      {
        creatorId: 'creator-1',
        orderId: 'order-1',
        creatorConnectionId: snapshot.creatorConnectionId,
        productRef: snapshot.productRef,
        reservationId: 'reservation-1',
        confirmationKey: 'confirm:order-1',
      },
    ]);
    f.confirm.mockRejectedValueOnce(new Error('creator timed out'));

    await expect(f.useCases.retryLegacyConfirmations()).resolves.toBe(0);

    expect(f.reserve).not.toHaveBeenCalled();
    expect(f.store.recordConfirmationFailure).toHaveBeenCalledOnce();
    expect(f.store.setResolutionRequired).not.toHaveBeenCalled();
    expect(f.store.completeFulfillment).not.toHaveBeenCalled();
  });

  it('delivers due alerts and marks them delivered', async () => {
    const f = fixture();
    vi.mocked(f.store.claimDueAlerts).mockResolvedValueOnce([
      {
        type: 'confirmation_pending',
        creatorId: 'creator-1',
        orderId: 'order-1',
      },
    ]);

    await expect(f.useCases.deliverAlerts()).resolves.toBe(1);
    expect(f.alert).toHaveBeenCalledWith({
      type: 'confirmation_pending',
      creatorId: 'creator-1',
      orderId: 'order-1',
    });
    expect(f.store.markAlertDelivered).toHaveBeenCalledWith({
      type: 'confirmation_pending',
      creatorId: 'creator-1',
      orderId: 'order-1',
      now: new Date('2026-10-29T12:00:00Z'),
    });
    expect(f.store.recordAlertFailure).not.toHaveBeenCalled();
  });

  it('records a failed alert for retry instead of losing it', async () => {
    const f = fixture();
    vi.mocked(f.store.claimDueAlerts).mockResolvedValueOnce([
      {
        type: 'replacement_unavailable',
        creatorId: 'creator-1',
        orderId: 'order-1',
      },
    ]);
    f.alert.mockRejectedValueOnce(new Error('webhook returned 500'));

    await expect(f.useCases.deliverAlerts()).resolves.toBe(0);
    expect(f.store.markAlertDelivered).not.toHaveBeenCalled();
    expect(f.store.recordAlertFailure).toHaveBeenCalledWith({
      type: 'replacement_unavailable',
      creatorId: 'creator-1',
      orderId: 'order-1',
      error: 'webhook returned 500',
    });
  });

  it('retries legacy pending confirmation with the persisted key and completes once', async () => {
    const f = fixture();
    vi.mocked(f.store.claimDueConfirmations).mockResolvedValueOnce([
      {
        creatorId: 'creator-1',
        orderId: 'order-1',
        creatorConnectionId: snapshot.creatorConnectionId,
        productRef: snapshot.productRef,
        reservationId: 'reservation-1',
        confirmationKey: 'persisted-confirmation-key',
      },
    ]);
    f.confirm.mockResolvedValueOnce('consumed');

    await expect(f.useCases.retryLegacyConfirmations()).resolves.toBe(1);
    expect(f.confirm).toHaveBeenCalledWith({
      connectionId: snapshot.creatorConnectionId,
      mode: 'live',
      params: {},
      serviceUrl: null,
      reservationId: 'reservation-1',
      confirmationKey: 'persisted-confirmation-key',
    });
    expect(f.store.completeFulfillment).toHaveBeenCalledOnce();
    expect(f.store.recordConfirmationFailure).not.toHaveBeenCalled();
  });

  it('keeps legacy retry work pending when confirmation fails', async () => {
    const f = fixture();
    const work = {
      creatorId: 'creator-1',
      orderId: 'order-1',
      creatorConnectionId: snapshot.creatorConnectionId,
      productRef: snapshot.productRef,
      reservationId: 'reservation-1',
      confirmationKey: 'persisted-confirmation-key',
    };
    vi.mocked(f.store.claimDueConfirmations)
      .mockResolvedValueOnce([work])
      .mockResolvedValueOnce([work]);
    f.confirm
      .mockRejectedValueOnce(new Error('creator timed out'))
      .mockRejectedValueOnce(new Error('creator timed out'));

    await expect(f.useCases.retryLegacyConfirmations()).resolves.toBe(0);
    await expect(f.useCases.retryLegacyConfirmations()).resolves.toBe(0);
    expect(f.confirm).toHaveBeenNthCalledWith(1, {
      connectionId: snapshot.creatorConnectionId,
      mode: 'live',
      params: {},
      serviceUrl: null,
      reservationId: work.reservationId,
      confirmationKey: work.confirmationKey,
    });
    expect(f.confirm).toHaveBeenNthCalledWith(2, {
      connectionId: snapshot.creatorConnectionId,
      mode: 'live',
      params: {},
      serviceUrl: null,
      reservationId: work.reservationId,
      confirmationKey: work.confirmationKey,
    });
    expect(f.store.recordConfirmationFailure).toHaveBeenCalledTimes(2);
    expect(f.store.completeFulfillment).not.toHaveBeenCalled();
  });

  it('records a legacy order with missing confirmation data as a retry failure', async () => {
    const f = fixture();
    vi.mocked(f.store.claimDueConfirmations).mockResolvedValueOnce([
      {
        creatorId: 'creator-1',
        orderId: 'order-1',
        creatorConnectionId: snapshot.creatorConnectionId,
        productRef: snapshot.productRef,
        reservationId: null,
        confirmationKey: null,
      },
    ]);

    await expect(f.useCases.retryLegacyConfirmations()).resolves.toBe(0);
    expect(f.confirm).not.toHaveBeenCalled();
    expect(f.store.recordConfirmationFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        error: 'reservation confirmation data missing',
      }),
    );
  });

  it('expires due unpaid orders through the store in bounded batches', async () => {
    const f = fixture();
    vi.mocked(f.store.closeDueOrders)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(0);
    await expect(f.useCases.expireUnpaidOrders()).resolves.toBe(2);
    expect(f.store.closeDueOrders).toHaveBeenCalledTimes(2);
    expect(f.store.closeDueOrders).toHaveBeenNthCalledWith(
      1,
      new Date('2026-10-29T12:00:00Z'),
      100,
    );
    expect(f.store.closeDueOrders).toHaveBeenNthCalledWith(
      2,
      new Date('2026-10-29T12:00:00Z'),
      98,
    );
  });

  it('keeps claim codes hidden until both order states are complete', async () => {
    const f = fixture();
    vi.mocked(f.store.getPurchaseStatus).mockResolvedValueOnce({
      paymentStatus: 'paid',
      fulfillmentStatus: 'pending_confirmation',
      claimCodeCiphertext: f.encryption.encrypt('claim-secret'),
      orderId: 'order-1',
      snapshot,
      createdAt: new Date('2026-10-29T12:00:00Z'),
      paymentDueAt: new Date('2026-10-29T12:30:00Z'),
      offerLinkId: 'starter',
      redeemedAt: null,
      serviceUrl: null,
      entitlement: null,
    });
    expect(await f.useCases.purchaseStatus('handle')).toMatchObject({
      claim_code: null,
    });
    vi.mocked(f.store.getPurchaseStatus).mockResolvedValueOnce({
      paymentStatus: 'paid',
      fulfillmentStatus: 'fulfilled',
      claimCodeCiphertext: f.encryption.encrypt('claim-secret'),
      orderId: 'order-1',
      snapshot,
      createdAt: new Date('2026-10-29T12:00:00Z'),
      paymentDueAt: new Date('2026-10-29T12:30:00Z'),
      offerLinkId: 'starter',
      redeemedAt: null,
      serviceUrl: null,
      entitlement: null,
    });
    expect(await f.useCases.purchaseStatus('handle')).toMatchObject({
      claim_code: 'claim-secret',
    });
  });

  it('reports the payment due time and offer link id on purchase status', async () => {
    const f = fixture();
    vi.mocked(f.store.getPurchaseStatus).mockResolvedValueOnce({
      paymentStatus: 'pending',
      fulfillmentStatus: 'awaiting_payment',
      claimCodeCiphertext: null,
      orderId: 'order-1',
      snapshot,
      createdAt: new Date('2026-10-29T12:00:00Z'),
      paymentDueAt: new Date('2026-10-29T12:30:00Z'),
      offerLinkId: 'starter',
      redeemedAt: null,
      serviceUrl: null,
      entitlement: null,
    });
    await expect(f.useCases.purchaseStatus('handle')).resolves.toMatchObject({
      payment_due_at: '2026-10-29T12:30:00.000Z',
      offer_link_id: 'starter',
    });
  });

  it('builds a use link on redemption only when the item names a service URL', async () => {
    const f = fixture();
    vi.mocked(f.store.redeemClaim).mockResolvedValueOnce({
      status: 'redeemed',
      entitlementId: 'entitlement-1',
      expiresAt: new Date('2026-10-30T12:00:00Z'),
      serviceUrl: 'https://creator.example/use',
    });
    await expect(
      f.useCases.redeemClaim({ claim_code: 'code-1' }, '203.0.113.5'),
    ).resolves.toMatchObject({
      use_link: 'https://creator.example/use?hb_use=random-1',
    });
    const redeemed = vi.mocked(f.store.redeemClaim).mock.calls[0]![0];
    expect(f.encryption.decrypt(redeemed.accessSecretCiphertext)).toBe(
      'random-1',
    );
  });

  it('returns the existing purchase handle when redemption extends it', async () => {
    const f = fixture();
    const existing = f.handles.sign('existing-nonce');
    vi.mocked(f.store.ensurePurchaseHandle!).mockResolvedValueOnce({
      handleHash: existing.hash,
      nonceCiphertext: f.encryption.encrypt('existing-nonce'),
      keyVersion: 'v1',
    });
    vi.mocked(f.store.redeemClaim).mockResolvedValueOnce({
      status: 'redeemed',
      orderId: 'order-1',
      entitlementId: 'entitlement-1',
      expiresAt: new Date('2026-10-30T12:00:00Z'),
      serviceUrl: null,
    });
    const redeemed = await f.useCases.redeemClaim(
      { claim_code: 'code-1' },
      '203.0.113.5',
    );
    expect(redeemed.purchase_handle).toBe(existing.raw);
    const input = vi.mocked(f.store.ensurePurchaseHandle!).mock.calls[0]![0];
    expect(input).toMatchObject({
      orderId: 'order-1',
      keyVersion: 'v1',
      expiresAt: new Date('2026-11-28T12:00:00Z'),
      now: new Date('2026-10-29T12:00:00Z'),
    });
    expect(
      f.handles.sign(f.encryption.decrypt(input.nonceCiphertext)).hash,
    ).toBe(input.handleHash);
  });

  it('keeps redemption working when the purchase handle cannot be added', async () => {
    const f = fixture();
    vi.mocked(f.store.ensurePurchaseHandle!).mockRejectedValueOnce(
      new Error('database unavailable'),
    );
    vi.mocked(f.store.redeemClaim).mockResolvedValueOnce({
      status: 'redeemed',
      orderId: 'order-1',
      entitlementId: 'entitlement-1',
      expiresAt: new Date('2026-10-30T12:00:00Z'),
      serviceUrl: null,
    });
    const redeemed = await f.useCases.redeemClaim(
      { claim_code: 'code-1' },
      '203.0.113.5',
    );
    expect(redeemed).toMatchObject({
      entitlement_id: 'entitlement-1',
      access_secret: 'random-1',
    });
    expect(redeemed).not.toHaveProperty('purchase_handle');
    expect(f.log.warn).toHaveBeenCalledWith(
      {
        event: 'purchase_handle.ensure.failed',
        order_id: 'order-1',
        cause: 'database unavailable',
      },
      'purchase handle was not added for this order',
    );
    expect(JSON.stringify(f.log.warn.mock.calls)).not.toContain('random-1');
  });

  it('appends hb_use to a service URL that already has a query', async () => {
    const f = fixture();
    const serviceUrl = 'https://creator.example/use?channel=web&lang=en';
    vi.mocked(f.store.redeemClaim).mockResolvedValueOnce({
      status: 'redeemed',
      entitlementId: 'entitlement-1',
      expiresAt: new Date('2026-10-30T12:00:00Z'),
      serviceUrl,
    });
    await expect(
      f.useCases.redeemClaim({ claim_code: 'code-1' }, '203.0.113.5'),
    ).resolves.toMatchObject({
      use_link: `${serviceUrl}&hb_use=random-1`,
    });
    vi.mocked(f.store.getPurchaseStatus).mockResolvedValueOnce({
      paymentStatus: 'paid',
      fulfillmentStatus: 'fulfilled',
      claimCodeCiphertext: null,
      orderId: 'order-1',
      snapshot,
      createdAt: new Date('2026-10-29T12:00:00Z'),
      paymentDueAt: new Date('2026-10-29T12:30:00Z'),
      offerLinkId: 'starter',
      redeemedAt: new Date('2026-10-29T12:00:00Z'),
      serviceUrl,
      entitlement: {
        expiresAt: new Date('2026-10-30T12:00:00Z'),
        revokedAt: null,
        accessSecretCiphertext: f.encryption.encrypt('random-1'),
      },
    });
    await expect(f.useCases.purchaseStatus('handle')).resolves.toMatchObject({
      service_url: serviceUrl,
      use_link: `${serviceUrl}&hb_use=random-1`,
    });
  });

  it('shows an active use link on the purchase page and hides it after revocation or expiry', async () => {
    const f = fixture();
    const active = {
      paymentStatus: 'paid' as const,
      fulfillmentStatus: 'fulfilled' as const,
      claimCodeCiphertext: null,
      orderId: 'order-1',
      snapshot,
      createdAt: new Date('2026-10-29T12:00:00Z'),
      paymentDueAt: new Date('2026-10-29T12:30:00Z'),
      offerLinkId: 'starter',
      redeemedAt: new Date('2026-10-29T12:00:00Z'),
      serviceUrl: 'https://creator.example/use',
      entitlement: {
        expiresAt: new Date('2026-10-30T12:00:00Z'),
        revokedAt: null,
        accessSecretCiphertext: f.encryption.encrypt('random-1'),
      },
    };
    vi.mocked(f.store.getPurchaseStatus).mockResolvedValueOnce(active);
    await expect(f.useCases.purchaseStatus('handle')).resolves.toMatchObject({
      service_url: 'https://creator.example/use',
      access_active: true,
      use_link: 'https://creator.example/use?hb_use=random-1',
    });
    vi.mocked(f.store.getPurchaseStatus).mockResolvedValueOnce({
      ...active,
      serviceUrl: null,
    });
    await expect(f.useCases.purchaseStatus('handle')).resolves.toMatchObject({
      service_url: null,
      access_active: true,
      use_link: null,
    });
    vi.mocked(f.store.getPurchaseStatus).mockResolvedValueOnce({
      ...active,
      entitlement: {
        ...active.entitlement,
        revokedAt: new Date('2026-10-29T12:00:00Z'),
      },
    });
    await expect(f.useCases.purchaseStatus('handle')).resolves.toMatchObject({
      access_active: false,
      use_link: null,
    });
    vi.mocked(f.store.getPurchaseStatus).mockResolvedValueOnce({
      ...active,
      entitlement: {
        ...active.entitlement,
        expiresAt: new Date('2026-10-29T12:00:00Z'),
      },
    });
    await expect(f.useCases.purchaseStatus('handle')).resolves.toMatchObject({
      access_active: false,
      use_link: null,
    });
  });

  it('serves saved display metadata and checks creator availability on each offer load', async () => {
    const f = fixture();
    const item = {
      slug: 'starter',
      name: 'Starter',
      description: 'A starter plan',
      image_url: 'https://img.example/starter.png',
      cover_url: null,
      video_url: null,
      gallery_urls: [],
      gallery_layout: null,
      offer_position: 1,
      project: {
        public_id: 'pub_project_1',
        name: 'Default',
        status: 'live',
        theme: 'slip',
        accent: 'rust',
        mark_url: null,
        cover_url: null,
        intro_video_url: null,
        list_layout: null,
        cover_style: null,
      },
      offer_state: 'published',
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86400,
      endpoint_url: 'https://creator.example/api',
      seller_name: 'the seller',
      operations: {},
      on_sale: { on_sale: true },
      availability: 'available' as const,
      available: true,
      unavailable_reason: null,
      purchasable: true,
    };
    await expect(f.useCases.getPublicItem('starter')).resolves.toEqual(item);
    await expect(f.useCases.getPublicItem('starter')).resolves.toEqual(item);
    expect(f.checkAvailability).toHaveBeenCalledTimes(2);
    expect(f.checkAvailability).toHaveBeenCalledWith({
      connectionId: snapshot.creatorConnectionId,
      productRef: snapshot.productRef,
      mode: 'live',
      params: {},
      serviceUrl: null,
    });
    expect(f.reserve).not.toHaveBeenCalled();
  });

  it('serves a live project page with its theme and only published offers', async () => {
    const f = fixture({ checkoutUrl: 'https://creator.example/checkout' });
    const publishedOffer = {
      ...saleBase,
      projectConfig,
      snapshot: { ...snapshot, metadata: cachedMetadata },
    };
    const secondOffer = {
      ...saleBase,
      snapshot: {
        ...snapshot,
        slug: 'second',
        productRef: 'product-2',
        metadata: { ...cachedMetadata, name: 'Second' },
      },
      coverUrl: 'https://media.example/second.png',
    };
    const archivedOffer = {
      ...publishedOffer,
      offerStage: 'archived' as const,
    };
    vi.mocked(f.store.findPublicProject).mockResolvedValueOnce({
      sellerName: 'Willow Labs',
      project: {
        public_id: 'pub_project_1',
        name: 'Default',
        status: 'live',
        theme: 'index',
        accent: 'plum',
        mark_url: 'https://media.example/mark.png',
        cover_url: 'https://media.example/cover.png',
        intro_video_url: 'https://media.example/intro.mp4',
        list_layout: null,
        cover_style: null,
      },
      offers: [publishedOffer, archivedOffer, secondOffer],
    });
    await expect(f.useCases.getPublicProject('pub_project_1')).resolves.toEqual(
      {
        public_id: 'pub_project_1',
        name: 'Default',
        seller_name: 'Willow Labs',
        theme: 'index',
        accent: 'plum',
        mark_url: 'https://media.example/mark.png',
        cover_url: 'https://media.example/cover.png',
        intro_video_url: 'https://media.example/intro.mp4',
        list_layout: null,
        cover_style: null,
        offers: [
          {
            link_id: 'linkid123456',
            slug: 'starter',
            name: 'Starter',
            cover_url: null,
            gallery_layout: null,
            offer_position: 1,
            price_minor: 500,
            currency: 'USD',
            quota: 100,
            quota_unit: 'credits',
            validity_seconds: 86400,
            availability: 'available',
            purchasable: true,
          },
          {
            link_id: 'linkid123456',
            slug: 'second',
            name: 'Second',
            cover_url: 'https://media.example/second.png',
            gallery_layout: null,
            offer_position: 2,
            price_minor: 500,
            currency: 'USD',
            quota: 100,
            quota_unit: 'credits',
            validity_seconds: 86400,
            availability: 'available',
            purchasable: true,
          },
        ],
      },
    );
    expect(f.checkAvailability).toHaveBeenCalledTimes(2);
  });

  it('treats an unavailable or direct-sale offer on a project page as not purchasable', async () => {
    const f = fixture();
    f.checkAvailability.mockResolvedValueOnce({
      available: false,
      reason: 'maintenance',
    });
    vi.mocked(f.store.findPublicProject).mockResolvedValueOnce({
      project: {
        public_id: 'pub_project_1',
        name: 'Default',
        status: 'live',
        theme: 'slip',
        accent: 'rust',
        mark_url: null,
        cover_url: null,
        intro_video_url: null,
        list_layout: null,
        cover_style: null,
      },
      offers: [
        {
          ...saleBase,
          projectConfig,
          snapshot: { ...snapshot, metadata: cachedMetadata },
        },
        {
          ...saleBase,
          projectConfig: {
            ...projectConfig,
            live: { ...projectConfig.live, payment_paths: ['direct_sale'] },
          },
          snapshot: {
            ...snapshot,
            slug: 'direct',
            metadata: { ...cachedMetadata, name: 'Direct' },
          },
        },
      ],
    });
    const project = await f.useCases.getPublicProject('pub_project_1');
    expect(project?.seller_name).toBe('the seller');
    expect(project?.offers).toEqual([
      expect.objectContaining({
        slug: 'starter',
        availability: 'unavailable',
        purchasable: false,
      }),
      expect.objectContaining({
        slug: 'direct',
        availability: 'available',
        purchasable: false,
      }),
    ]);
  });

  it('serves an unknown project offer when availability cannot be checked', async () => {
    const f = fixture();
    f.checkAvailability.mockRejectedValueOnce(new Error('creator timed out'));
    vi.mocked(f.store.findPublicProject).mockResolvedValueOnce({
      project: {
        public_id: 'pub_project_1',
        name: 'Default',
        status: 'live',
        theme: 'slip',
        accent: 'rust',
        list_layout: null,
        cover_style: null,
        mark_url: null,
        cover_url: null,
        intro_video_url: null,
      },
      offers: [
        {
          ...saleBase,
          projectConfig,
          snapshot: { ...snapshot, metadata: cachedMetadata },
        },
      ],
    });
    await expect(
      f.useCases.getPublicProject('pub_project_1'),
    ).resolves.toMatchObject({
      offers: [
        {
          slug: 'starter',
          availability: 'unknown',
          purchasable: false,
        },
      ],
    });
  });

  it('hides a project page that is not live or missing', async () => {
    const f = fixture();
    await expect(f.useCases.getPublicProject('missing')).resolves.toBeNull();
    vi.mocked(f.store.findPublicProject).mockResolvedValueOnce({
      project: {
        public_id: 'pub_project_1',
        name: 'Default',
        status: 'sandbox',
        theme: 'slip',
        accent: 'rust',
        mark_url: null,
        cover_url: null,
        intro_video_url: null,
        list_layout: null,
        cover_style: null,
      },
      offers: [],
    });
    await expect(
      f.useCases.getPublicProject('pub_project_1'),
    ).resolves.toBeNull();
  });

  it('shows the reason the creator returned when availability is false', async () => {
    const f = fixture();
    f.checkAvailability.mockResolvedValueOnce({
      available: false,
      reason: 'maintenance',
    });

    await expect(f.useCases.getPublicItem('starter')).resolves.toMatchObject({
      name: 'Starter',
      description: 'A starter plan',
      availability: 'unavailable',
      available: false,
      unavailable_reason: 'maintenance',
      purchasable: false,
    });
  });

  it('uses the not-answering reason when availability has no reason', async () => {
    const f = fixture();
    f.checkAvailability.mockResolvedValueOnce({
      available: false,
      reason: null,
    });

    await expect(f.useCases.getPublicItem('starter')).resolves.toMatchObject({
      availability: 'unavailable',
      available: false,
      unavailable_reason: "the seller's service is not answering",
      purchasable: false,
    });
  });

  it('treats an availability transport failure as unknown and still allows checkout', async () => {
    const f = fixture();
    f.checkAvailability.mockRejectedValueOnce(new Error('creator timed out'));

    await expect(f.useCases.getPublicItem('starter')).resolves.toMatchObject({
      name: 'Starter',
      description: 'A starter plan',
      availability: 'unknown',
      available: false,
      unavailable_reason: null,
      purchasable: false,
    });
    await expect(
      f.useCases.checkout({
        sellable_item_link_id: 'starter',
        idempotency_key: 'key',
      }),
    ).resolves.toMatchObject({ order_id: 'order-1' });
    expect(f.log.warn).toHaveBeenCalledTimes(1);
    expect(f.log.warn).toHaveBeenCalledWith(
      {
        event: 'availability.check.failed',
        slug: 'starter',
        product_ref: 'product-1',
        cause: 'creator timed out',
      },
      'creator availability check failed; availability is unknown',
    );
  });

  it.each([
    ['timeout', new CreatorRequestError('timeout', 'creator timed out')],
    [
      'HTTP 500',
      new CreatorRequestError('http_status', 'creator answered HTTP 500', 500),
    ],
    [
      'invalid body',
      new CreatorRequestError(
        'invalid_response',
        'invalid creator availability response',
      ),
    ],
  ])('treats a %s as availability unknown', async (_label, failure) => {
    const f = fixture();
    f.checkAvailability.mockRejectedValueOnce(failure);
    await expect(f.useCases.getPublicItem('starter')).resolves.toMatchObject({
      availability: 'unknown',
      available: false,
      unavailable_reason: null,
      purchasable: false,
    });
  });

  it('previews an unredeemed claim by hashed code without redeeming it', async () => {
    const f = fixture();
    await expect(f.useCases.previewClaim('code-1')).resolves.toEqual({
      name: 'Starter',
      description: 'A starter plan',
      image_url: 'https://img.example/starter.png',
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86400,
      seller_name: 'Willow Labs',
      endpoint_url: 'https://creator.example/api',
      created_at: '2026-10-29T12:00:00.000Z',
    });
    expect(f.store.findClaimPreview).toHaveBeenCalledWith({
      codeHash: id('code-1'),
    });
    expect(f.store.redeemClaim).not.toHaveBeenCalled();
  });

  it('answers one generic not_found for an unknown or redeemed claim preview', async () => {
    const f = fixture();
    vi.mocked(f.store.findClaimPreview!).mockResolvedValueOnce(null);
    await expect(f.useCases.previewClaim('missing')).rejects.toMatchObject({
      code: 'not_found',
      message: 'claim not found',
    });
    expect(f.store.redeemClaim).not.toHaveBeenCalled();
  });

  it('redeems a claim with the code and client hashed', async () => {
    const f = fixture();
    await expect(
      f.useCases.redeemClaim({ claim_code: 'code-1' }, '203.0.113.5'),
    ).resolves.toEqual({
      entitlement_id: 'entitlement-1',
      access_secret: 'random-1',
      expires_at: '2026-10-30T12:00:00.000Z',
      use_link: null,
    });
    expect(f.store.redeemClaim).toHaveBeenCalledWith({
      codeHash: id('code-1'),
      clientHash: id('203.0.113.5'),
      accessSecretHash: id('random-1'),
      accessSecretCiphertext: expect.any(String),
      now: new Date('2026-10-29T12:00:00Z'),
      audit: {
        actorId: 'buyer',
        payloadHash: id('code-1'),
        idempotencyKeyHash: id('code-1'),
      },
    });
  });

  it.each([
    ['not_found', 'not_found'],
    ['already_redeemed', 'conflict'],
    ['locked', 'locked'],
    ['rate_limited', 'rate_limited'],
  ] as const)('refuses a %s claim', async (status, code) => {
    const f = fixture();
    vi.mocked(f.store.redeemClaim).mockResolvedValueOnce({
      status,
    } as ClaimRedemptionResult);
    await expect(
      f.useCases.redeemClaim({ claim_code: 'code-1' }, '203.0.113.5'),
    ).rejects.toMatchObject({ code });
  });

  it('sends a recovery code only when an order matches the email', async () => {
    const f = fixture();
    await expect(
      f.useCases.requestRecovery(
        { email: ' Buyer@Example.com ' },
        '203.0.113.5',
      ),
    ).resolves.toBeUndefined();
    expect(f.store.findRecoverableOrders).toHaveBeenCalledWith({
      emailHash: f.encryption.keyedHash('buyer@example.com'),
      since: new Date('2026-09-29T12:00:00Z'),
      now: new Date('2026-10-29T12:00:00Z'),
    });
    const sent = vi.mocked(f.email.send).mock.calls[0]?.[0];
    expect(sent).toMatchObject({ to: 'buyer@example.com' });
    const code = /code is ([0-9]{6})/.exec(sent?.text ?? '')?.[1];
    expect(code).toMatch(/^[0-9]{6}$/);
    expect(f.store.createRecoveryChallenge).toHaveBeenCalledWith({
      emailHash: f.encryption.keyedHash('buyer@example.com'),
      codeHash: id(code!),
      clientHash: id('203.0.113.5'),
      expiresAt: new Date('2026-10-29T12:15:00Z'),
      now: new Date('2026-10-29T12:00:00Z'),
    });
  });

  it('does not wait for the recovery email before responding', async () => {
    const f = fixture();
    let deliver: (() => void) | undefined;
    vi.mocked(f.email.send).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          deliver = resolve;
        }),
    );
    await expect(
      f.useCases.requestRecovery({ email: 'buyer@example.com' }, '203.0.113.5'),
    ).resolves.toBeUndefined();
    expect(deliver).toBeDefined();
    deliver!();
  });

  it('sends nothing when no order matches the email', async () => {
    const f = fixture();
    vi.mocked(f.store.findRecoverableOrders).mockResolvedValueOnce([]);
    await expect(
      f.useCases.requestRecovery(
        { email: 'nobody@example.com' },
        '203.0.113.5',
      ),
    ).resolves.toBeUndefined();
    expect(f.email.send).not.toHaveBeenCalled();
    // The challenge is always created so the work and the timing do not
    // depend on whether the email has an order.
    expect(f.store.createRecoveryChallenge).toHaveBeenCalledTimes(1);
  });

  it('stays generic when the recovery request is rate limited', async () => {
    const f = fixture();
    vi.mocked(f.store.countRecoveryAttempts).mockResolvedValueOnce({
      byClient: 20,
      byEmail: 0,
    });
    await expect(
      f.useCases.requestRecovery({ email: 'buyer@example.com' }, '203.0.113.5'),
    ).resolves.toBeUndefined();
    expect(f.store.recordRecoveryAttempt).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'rate_limited' }),
    );
    expect(f.email.send).not.toHaveBeenCalled();
  });

  it('opens a short recovery session for a valid code', async () => {
    const f = fixture();
    await expect(
      f.useCases.verifyRecovery(
        { email: 'buyer@example.com', code: '123456' },
        '203.0.113.5',
      ),
    ).resolves.toEqual({ recovery_session: 'random-1' });
    expect(f.store.consumeRecoveryChallenge).toHaveBeenCalledWith({
      emailHash: f.encryption.keyedHash('buyer@example.com'),
      codeHash: id('123456'),
      clientHash: id('203.0.113.5'),
      now: new Date('2026-10-29T12:00:00Z'),
      session: {
        tokenHash: id('random-1'),
        orderIds: ['order-1'],
        expiresAt: new Date('2026-10-29T12:10:00Z'),
      },
    });
  });

  it.each(['invalid', 'expired', 'attempts_exceeded', 'missing'] as const)(
    'refuses a recovery code that is %s',
    async (status) => {
      const f = fixture();
      vi.mocked(f.store.consumeRecoveryChallenge).mockResolvedValueOnce(status);
      await expect(
        f.useCases.verifyRecovery(
          { email: 'buyer@example.com', code: '123456' },
          '203.0.113.5',
        ),
      ).rejects.toMatchObject({ code: 'invalid_request' });
      expect(f.store.consumeRecoveryChallenge).toHaveBeenCalledTimes(1);
    },
  );

  it('does not consume a code when no paid order matches', async () => {
    const f = fixture();
    vi.mocked(f.store.findRecoverableOrders).mockResolvedValueOnce([]);
    await expect(
      f.useCases.verifyRecovery(
        { email: 'buyer@example.com', code: '123456' },
        '203.0.113.5',
      ),
    ).rejects.toMatchObject({ code: 'invalid_request' });
    expect(f.store.consumeRecoveryChallenge).not.toHaveBeenCalled();
  });

  it('rate-limits recovery verification per address', async () => {
    const f = fixture();
    vi.mocked(f.store.countRecoveryAttempts).mockResolvedValueOnce({
      byClient: 30,
      byEmail: 0,
    });
    await expect(
      f.useCases.verifyRecovery(
        { email: 'buyer@example.com', code: '123456' },
        '203.0.113.5',
      ),
    ).rejects.toMatchObject({ code: 'rate_limited' });
    expect(f.store.consumeRecoveryChallenge).not.toHaveBeenCalled();
  });

  it('lists only the orders captured by the recovery session', async () => {
    const f = fixture();
    await expect(f.useCases.recoveryOrders('token')).resolves.toEqual({
      orders: [
        {
          order_id: 'order-1',
          item_slug: 'starter',
          purchased_at: '2026-10-20T09:00:00.000Z',
        },
      ],
    });
    expect(f.store.findRecoverySession).toHaveBeenCalledWith({
      tokenHash: id('token'),
      now: new Date('2026-10-29T12:00:00Z'),
    });
    expect(f.store.getRecoveryOrders).toHaveBeenCalledWith({
      orderIds: ['order-1'],
      now: new Date('2026-10-29T12:00:00Z'),
    });
  });

  it('issues a replacement handle idempotently for a session order', async () => {
    const f = fixture();
    const nonce = id('recovery:token:order-1');
    const expected = f.handles.sign(nonce);
    await expect(
      f.useCases.recoveryHandle('token', 'order-1'),
    ).resolves.toEqual({ purchase_handle: expected.raw });
    await expect(
      f.useCases.recoveryHandle('token', 'order-1'),
    ).resolves.toEqual({ purchase_handle: expected.raw });
    expect(f.store.issueReplacementHandle).toHaveBeenCalledWith({
      orderId: 'order-1',
      handleHash: expected.hash,
      nonceCiphertext: expect.any(String),
      keyVersion: 'v1',
      expiresAt: new Date('2026-11-28T12:00:00Z'),
      now: new Date('2026-10-29T12:00:00Z'),
      audit: expect.objectContaining({
        actorType: 'buyer',
        actorId: 'email-recovery',
        entityType: 'order',
        entityId: 'order-1',
        action: 'purchase_handle_issued',
        after: { keyVersion: 'v1' },
        occurredAt: new Date('2026-10-29T12:00:00Z'),
      }),
    });
    const stored = vi.mocked(f.store.issueReplacementHandle).mock.calls[0]?.[0];
    expect(f.encryption.decrypt(stored!.nonceCiphertext)).toBe(nonce);
  });

  it('refuses a handle for an order outside the session', async () => {
    const f = fixture();
    await expect(
      f.useCases.recoveryHandle('token', 'order-2'),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(f.store.issueReplacementHandle).not.toHaveBeenCalled();
  });

  it('refuses a replacement handle when the claim is not redeemable', async () => {
    const f = fixture();
    vi.mocked(f.store.issueReplacementHandle).mockResolvedValueOnce(
      'claim_not_redeemable',
    );
    await expect(
      f.useCases.recoveryHandle('token', 'order-1'),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('refuses a replacement handle for an order that no longer exists', async () => {
    const f = fixture();
    vi.mocked(f.store.issueReplacementHandle).mockResolvedValueOnce(
      'not_found',
    );
    await expect(
      f.useCases.recoveryHandle('token', 'order-1'),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('keeps the email hash keyed rather than a plain digest', () => {
    const encryption = createAesGcmEncryption('11'.repeat(32));
    const hash = encryption.keyedHash('buyer@example.com');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(encryption.keyedHash('buyer@example.com'));
    expect(hash).not.toBe(id('buyer@example.com'));
  });

  it('captures the optional recovery email encrypted at checkout', async () => {
    const f = fixture();
    await f.useCases.checkout({
      sellable_item_link_id: 'starter',
      idempotency_key: 'key',
      recovery_email: ' Buyer@Example.com ',
    });
    const stored = vi.mocked(f.store.beginCheckout).mock.calls[0]?.[0]
      .recoveryEmail;
    expect(stored?.hash).toBe(f.encryption.keyedHash('buyer@example.com'));
    expect(f.encryption.decrypt(stored!.ciphertext)).toBe('buyer@example.com');
    expect(stored?.deleteAt).toEqual(new Date('2026-11-28T12:00:00Z'));
  });

  it('emails the claim code at once when a paid notice issues the claim', async () => {
    const f = fixture();
    f.store.recordPaidNotice = vi.fn<
      NonNullable<CommerceStore['recordPaidNotice']>
    >(async () => ({ outcome: 'paid', claimId: 'claim-1' }));
    vi.mocked(f.store.getRecoveryEmail).mockResolvedValueOnce(
      f.encryption.encrypt('buyer@example.com'),
    );

    await expect(
      f.useCases.markPaidNotice({
        creatorId: 'creator-1',
        orderId: 'order-1',
        actorId: 'creator-1',
        source: 'service',
        checkoutKey: 'checkout-key',
        amountMinor: 500,
        currency: 'USD',
        mode: 'live',
      }),
    ).resolves.toEqual({ outcome: 'paid' });
    expect(f.email.send).toHaveBeenCalledTimes(1);
    expect(f.email.send).toHaveBeenCalledWith({
      to: 'buyer@example.com',
      subject: 'Your claim code',
      text: expect.stringContaining('random-1'),
    });
    expect(f.store.markClaimDelivered).toHaveBeenCalledWith(
      'creator-1',
      'order-1',
      new Date('2026-10-29T12:00:00Z'),
    );
    expect(f.checkAvailability).not.toHaveBeenCalled();
    expect(f.reserve).not.toHaveBeenCalled();
  });

  it('does not email a claim when the buyer left no address', async () => {
    const f = fixture();
    f.store.recordPaidNotice = vi.fn<
      NonNullable<CommerceStore['recordPaidNotice']>
    >(async () => ({ outcome: 'paid', claimId: 'claim-1' }));

    await expect(
      f.useCases.markPaidNotice({
        creatorId: 'creator-1',
        orderId: 'order-1',
        actorId: 'creator-1',
        source: 'service',
        amountMinor: 500,
        currency: 'USD',
      }),
    ).resolves.toEqual({ outcome: 'paid' });
    expect(f.email.send).not.toHaveBeenCalled();
    expect(f.store.markClaimDelivered).not.toHaveBeenCalled();
  });

  it('retries claim delivery three times before giving up', async () => {
    const f = fixture();
    f.store.recordPaidNotice = vi.fn<
      NonNullable<CommerceStore['recordPaidNotice']>
    >(async () => ({ outcome: 'paid', claimId: 'claim-1' }));
    vi.mocked(f.store.getRecoveryEmail).mockResolvedValueOnce(
      f.encryption.encrypt('buyer@example.com'),
    );
    f.email.send.mockRejectedValue(new Error('smtp down'));

    await expect(
      f.useCases.markPaidNotice({
        creatorId: 'creator-1',
        orderId: 'order-1',
        actorId: 'creator-1',
        source: 'service',
        amountMinor: 500,
        currency: 'USD',
      }),
    ).resolves.toEqual({ outcome: 'paid' });
    expect(f.email.send).toHaveBeenCalledTimes(3);
    expect(f.store.markClaimDelivered).not.toHaveBeenCalled();
  });

  it('stops retrying claim delivery after a success', async () => {
    const f = fixture();
    f.store.recordPaidNotice = vi.fn<
      NonNullable<CommerceStore['recordPaidNotice']>
    >(async () => ({ outcome: 'paid', claimId: 'claim-1' }));
    vi.mocked(f.store.getRecoveryEmail).mockResolvedValueOnce(
      f.encryption.encrypt('buyer@example.com'),
    );
    f.email.send
      .mockRejectedValueOnce(new Error('smtp down'))
      .mockResolvedValueOnce(undefined);

    await expect(
      f.useCases.markPaidNotice({
        creatorId: 'creator-1',
        orderId: 'order-1',
        actorId: 'creator-1',
        source: 'service',
        amountMinor: 500,
        currency: 'USD',
      }),
    ).resolves.toEqual({ outcome: 'paid' });
    expect(f.email.send).toHaveBeenCalledTimes(2);
    expect(f.store.markClaimDelivered).toHaveBeenCalledOnce();
  });
});

describe('purchase handle signer', () => {
  it('can resume a handle signed under a previous key', () => {
    const previousKey = '33'.repeat(32);
    const original = createPurchaseHandleSigner('v1', previousKey);
    const raw = original.sign('nonce-1').raw;
    const rotated = createPurchaseHandleSigner('v2', '44'.repeat(32), {
      v1: previousKey,
    });
    expect(rotated.sign('nonce-1', 'v1').raw).toBe(raw);
    expect(rotated.keyVersion).toBe('v2');
  });
});

describe('support handle recovery', () => {
  const request = {
    orderId: 'order-1',
    actorId: 'support-1',
    reason: 'buyer lost the purchase link',
  };

  it('issues a deterministic handle and records the operator assertion', async () => {
    const f = fixture();
    const nonce = id('support:order-1');
    const expected = f.handles.sign(nonce);
    await expect(f.useCases.issueSupportHandle(request)).resolves.toEqual({
      purchase_handle: expected.raw,
    });
    await expect(f.useCases.issueSupportHandle(request)).resolves.toEqual({
      purchase_handle: expected.raw,
    });
    expect(f.store.issueSupportHandle).toHaveBeenCalledWith({
      orderId: 'order-1',
      actorId: 'support-1',
      reason: 'buyer lost the purchase link',
      handleHash: expected.hash,
      nonceCiphertext: expect.any(String),
      keyVersion: 'v1',
      expiresAt: new Date('2026-11-28T12:00:00Z'),
      now: new Date('2026-10-29T12:00:00Z'),
    });
    const stored = vi.mocked(f.store.issueSupportHandle).mock.calls[0]?.[0];
    expect(f.encryption.decrypt(stored!.nonceCiphertext)).toBe(nonce);
  });

  it('refuses an unknown order, an unpaid order, and a redeemed claim', async () => {
    const f = fixture();
    vi.mocked(f.store.issueSupportHandle).mockResolvedValueOnce('not_found');
    await expect(f.useCases.issueSupportHandle(request)).rejects.toMatchObject({
      code: 'not_found',
    });

    vi.mocked(f.store.issueSupportHandle).mockResolvedValueOnce(
      'payment_not_confirmed',
    );
    await expect(f.useCases.issueSupportHandle(request)).rejects.toMatchObject({
      code: 'conflict',
      message: 'payment is not confirmed',
    });

    vi.mocked(f.store.issueSupportHandle).mockResolvedValueOnce(
      'claim_not_redeemable',
    );
    await expect(f.useCases.issueSupportHandle(request)).rejects.toMatchObject({
      code: 'conflict',
      message: 'claim is not redeemable',
    });
  });

  it('marks an order paid from a creator notice with its reported amount, currency and claim code', async () => {
    const f = fixture();
    f.store.recordPaidNotice = vi.fn<
      NonNullable<CommerceStore['recordPaidNotice']>
    >(async () => ({ outcome: 'paid', claimId: 'claim-1' }));
    expect(
      await f.useCases.markPaidNotice({
        creatorId: 'creator-1',
        orderId: 'order-1',
        actorId: 'creator-1',
        source: 'service',
        checkoutKey: 'checkout-key',
        amountMinor: 499,
        currency: 'EUR',
      }),
    ).toEqual({ outcome: 'paid' });
    expect(f.store.recordPaidNotice).toHaveBeenCalledWith(
      expect.objectContaining({
        order: expect.objectContaining({
          orderId: 'order-1',
          paymentDueAt: new Date('2026-10-29T12:30:00Z'),
        }),
        actorId: 'creator-1',
        source: 'service',
        checkoutKey: 'checkout-key',
        amountMinor: 499,
        currency: 'EUR',
        claimCodeHash: expect.stringMatching(/^[0-9a-f]{64}$/),
        claimCodeCiphertext: expect.any(String),
        now: new Date('2026-10-29T12:00:00Z'),
      }),
    );
    const stored = vi.mocked(f.store.recordPaidNotice).mock.calls[0]![0];
    expect(f.encryption.decrypt(stored.claimCodeCiphertext)).toBe('random-1');
    expect(stored.claimCodeHash).toBe(id('random-1'));
  });

  it('answers duplicate when the paid notice was already recorded and sends no email', async () => {
    const f = fixture();
    f.store.recordPaidNotice = vi.fn<
      NonNullable<CommerceStore['recordPaidNotice']>
    >(async () => ({
      outcome: 'duplicate',
    }));
    expect(
      await f.useCases.markPaidNotice({
        creatorId: 'creator-1',
        orderId: 'order-1',
        actorId: 'creator-1',
        source: 'dashboard',
        amountMinor: 500,
        currency: 'USD',
      }),
    ).toEqual({ outcome: 'duplicate' });
    expect(f.email.send).not.toHaveBeenCalled();
  });

  it('refuses a paid notice for another tenant order', async () => {
    const f = fixture();
    f.store.recordPaidNotice = vi.fn<
      NonNullable<CommerceStore['recordPaidNotice']>
    >(async () => ({ outcome: 'paid', claimId: 'claim-1' }));
    await expect(
      f.useCases.markPaidNotice({
        creatorId: 'creator-2',
        orderId: 'order-1',
        actorId: 'creator-2',
        source: 'service',
        amountMinor: 500,
        currency: 'USD',
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(f.store.recordPaidNotice).not.toHaveBeenCalled();
  });

  it('refuses a paid notice from another tenant inside the store', async () => {
    const f = fixture();
    f.store.recordPaidNotice = vi.fn<
      NonNullable<CommerceStore['recordPaidNotice']>
    >(async () => ({ outcome: 'refused', reason: 'tenant' }));
    await expect(
      f.useCases.markPaidNotice({
        creatorId: 'creator-1',
        orderId: 'order-1',
        actorId: 'creator-1',
        source: 'service',
        amountMinor: 500,
        currency: 'USD',
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it.each([
    ['key', 'forbidden', 'checkout key does not match'],
    ['late', 'conflict', 'the payment window has closed'],
    ['state', 'conflict', 'the order is not pending payment'],
  ] as const)('maps a %s refusal to %s', async (reason, code, message) => {
    const f = fixture();
    f.store.recordPaidNotice = vi.fn<
      NonNullable<CommerceStore['recordPaidNotice']>
    >(async () => ({ outcome: 'refused', reason }));
    await expect(
      f.useCases.markPaidNotice({
        creatorId: 'creator-1',
        orderId: 'order-1',
        actorId: 'creator-1',
        source: 'service',
        checkoutKey: 'checkout-key',
        amountMinor: 500,
        currency: 'USD',
      }),
    ).rejects.toMatchObject({ code, message });
  });
});

describe('commerce key material', () => {
  it('rejects encryption keys that are not 32 bytes', () => {
    expect(() => createAesGcmEncryption('00')).toThrow(
      'COMMERCE_ENCRYPTION_KEY must be 32-byte hex',
    );
  });

  it('derives a deterministic ticket token from a nonce', () => {
    const encryption = createAesGcmEncryption('11'.repeat(32));
    const first = encryption.deriveTicketToken('nonce-1');
    expect(first).toBe(encryption.deriveTicketToken('nonce-1'));
    expect(first).not.toBe(encryption.deriveTicketToken('nonce-2'));
    expect(first).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('rejects short purchase handle keys and unavailable versions', () => {
    expect(() => createPurchaseHandleSigner('v1', '00')).toThrow(
      'purchase handle key v1 must be at least 32-byte hex',
    );
    const signer = createPurchaseHandleSigner('v1', '22'.repeat(32));
    expect(signer.sign('nonce-1', 'v1').raw).toMatch(/^v1\.nonce-1\./);
    expect(() => signer.sign('nonce-1', 'old')).toThrow(
      'purchase handle key old is unavailable',
    );
  });
});
