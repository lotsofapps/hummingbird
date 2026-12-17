import { describe, expect, it, vi } from 'vitest';
import type { CouponView, ProjectConfigView } from '@hummingbird/contracts';
import {
  CreatorRequestError,
  type CreatorService,
} from '@hummingbird/providers/commerce';
import { CommerceError } from '@hummingbird/domain/errors';
import type { ItemRecord, OfferStore, PlanRecord } from './offers.js';
import { createOfferUseCases } from './offers.js';

function liveConfig(
  live: Partial<ProjectConfigView['live']> = {},
): ProjectConfigView {
  return {
    sandbox: {
      service_url: null,
      payment_path: null,
      checkout_url: null,
      params: {},
    },
    live: {
      service_url: 'https://creator.example/api',
      payment_path: 'provider_checkout',
      checkout_url: 'https://creator.example/pay',
      params: {},
      ...live,
    },
  };
}

const plan: PlanRecord = {
  id: 'plan-1',
  projectId: 'project-1',
  name: 'starter',
  version: 1,
  priceMinor: 500,
  currency: 'USD',
  quota: 100,
  quotaUnit: 'credits',
  validitySeconds: 86_400,
  operations: { call: 3 },
  createdAt: new Date('2026-01-01T00:00:00Z'),
  current: true,
  items: 0,
};

const item: ItemRecord = {
  id: 'item-1',
  projectId: 'project-1',
  slug: 'item-one',
  linkId: 'linkid123456',
  planVersionId: 'plan-1',
  provider: 'stripe',
  productRef: 'product-1',
  endpointUrl: 'https://creator.example/api',
  serviceId: 'service-1',
  serviceName: 'Credit lookup',
  serviceUrl: 'https://creator.example/use',
  withinLiveSlots: true,
  creatorConnectionId: 'creator-connection-1',
  displayMetadata: {
    name: 'Starter',
    description: 'A starter item',
    image_url: 'https://creator.example/image.png',
  },
  presentation: {
    layout: 'classic',
    icon_url: null,
    hero_url: null,
    gallery_urls: [],
  },
  stage: 'draft',
  publishedAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
};

const coupon: CouponView = {
  id: 'coupon-1',
  sellable_item_id: 'item-1',
  code: 'SAVE10',
  discount_type: 'percent',
  percent: 10,
  amount_minor: null,
  currency: null,
  starts_at: null,
  ends_at: null,
  max_redemptions: null,
  reserved_count: 0,
  redeemed_count: 0,
  active: true,
  provider_discount_ref: 'provider-coupon-1',
};

function fixture(
  log?: {
    warn: (context: Record<string, unknown>, message: string) => void;
  },
  options: { coupon?: CouponView } = {},
) {
  const fetchMetadata = vi.fn<CreatorService['fetchMetadata']>(async () => ({
    product_ref: 'product-1',
    name: 'Fetched',
    description: 'Fetched description',
    image_url: 'https://creator.example/fetched.png',
  }));
  const creator: CreatorService = {
    reserve: vi.fn(),
    confirm: vi.fn(),
    fetchMetadata,
    probeEndpoint: vi.fn<CreatorService['probeEndpoint']>(async () => {}),
  };
  let savedConfig = liveConfig();
  const store: OfferStore = {
    findActiveCreatorKey: vi.fn<OfferStore['findActiveCreatorKey']>(
      async () => 'creator-1',
    ),
    listProjects: vi.fn<OfferStore['listProjects']>(async () => []),
    findProject: vi.fn<OfferStore['findProject']>(async () => null),
    createProject: vi.fn<OfferStore['createProject']>(async () => ({
      id: 'project-1',
      name: 'Default',
      stage: 'draft',
      mode: 'live',
      config: liveConfig(),
      endpointCount: 0,
      planCount: 0,
      itemCount: 0,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    })),
    renameProject: vi.fn<OfferStore['renameProject']>(async () => ({
      id: 'project-1',
      name: 'Renamed',
      stage: 'published',
      mode: 'live',
      config: liveConfig(),
      endpointCount: 0,
      planCount: 0,
      itemCount: 0,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    })),
    archiveProject: vi.fn<OfferStore['archiveProject']>(async () => ({
      id: 'project-1',
      name: 'Default',
      stage: 'archived',
      mode: 'live',
      config: liveConfig(),
      endpointCount: 0,
      planCount: 0,
      itemCount: 0,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    })),
    unarchiveProject: vi.fn<OfferStore['unarchiveProject']>(async () => ({
      id: 'project-1',
      name: 'Default',
      stage: 'published',
      mode: 'live',
      config: liveConfig(),
      endpointCount: 0,
      planCount: 0,
      itemCount: 0,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    })),
    saveProjectConfig: vi.fn<OfferStore['saveProjectConfig']>(async (input) => {
      savedConfig = { ...savedConfig, [input.mode]: input.config };
      return {
        id: input.projectId,
        name: 'Default',
        stage: 'published',
        mode: 'live',
        config: savedConfig,
        endpointCount: 0,
        planCount: 0,
        itemCount: 0,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: input.now,
      };
    }),
    publishProject: vi.fn<OfferStore['publishProject']>(async (input) => ({
      id: input.projectId,
      name: 'Default',
      stage: 'published',
      mode: 'live',
      config: liveConfig(),
      endpointCount: 0,
      planCount: 0,
      itemCount: 0,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: input.now,
    })),
    createPlan: vi.fn<OfferStore['createPlan']>(async () => plan),
    addPlanVersion: vi.fn<OfferStore['addPlanVersion']>(async () => plan),
    rollbackPlan: vi.fn<OfferStore['rollbackPlan']>(async () => plan),
    listPlans: vi.fn<OfferStore['listPlans']>(async () => [plan]),
    findCreatorEndpoint: vi.fn<NonNullable<OfferStore['findCreatorEndpoint']>>(
      async () => 'https://creator.example/api',
    ),
    createItem: vi.fn<OfferStore['createItem']>(async () => item),
    createOffer: vi.fn<NonNullable<OfferStore['createOffer']>>(async () => ({
      plan,
      item,
    })),
    findItem: vi.fn<OfferStore['findItem']>(async () => item),
    updateItem: vi.fn<OfferStore['updateItem']>(async () => item),
    publishItem: vi.fn<OfferStore['publishItem']>(async () => ({
      ...item,
      stage: 'published',
      publishedAt: new Date('2026-01-02T00:00:00Z'),
    })),
    archiveItem: vi.fn<OfferStore['archiveItem']>(async () => ({
      ...item,
      stage: 'archived',
      publishedAt: new Date('2026-01-02T00:00:00Z'),
    })),
    unarchiveItem: vi.fn<OfferStore['unarchiveItem']>(async () => ({
      ...item,
      stage: 'published',
      publishedAt: new Date('2026-01-02T00:00:00Z'),
    })),
    listItems: vi.fn<OfferStore['listItems']>(async () => [item]),
    provisionCreator: vi.fn<OfferStore['provisionCreator']>(async () => ({
      creatorId: 'creator-1',
      userId: 'user-1',
      keyId: 'key-1',
    })),
    setCreatorVerifiedEmail: vi.fn<OfferStore['setCreatorVerifiedEmail']>(
      async () => undefined,
    ),
    issueCreatorKey: vi.fn<OfferStore['issueCreatorKey']>(async () => ({
      keyId: 'key-2',
    })),
    listCreatorKeys: vi.fn<OfferStore['listCreatorKeys']>(async () => [
      {
        id: 'key-1',
        createdAt: new Date('2026-01-01T00:00:00Z'),
        revokedAt: null,
      },
    ]),
    revokeCreatorKey: vi.fn<OfferStore['revokeCreatorKey']>(async () => true),
    listCoupons: vi.fn<NonNullable<OfferStore['listCoupons']>>(async () => [
      options.coupon ?? coupon,
    ]),
    createCoupon: vi.fn<NonNullable<OfferStore['createCoupon']>>(
      async () => options.coupon ?? coupon,
    ),
    updateCoupon: vi.fn<NonNullable<OfferStore['updateCoupon']>>(
      async () => options.coupon ?? coupon,
    ),
    deactivateCoupon: vi.fn<NonNullable<OfferStore['deactivateCoupon']>>(
      async () => options.coupon ?? coupon,
    ),
    findCoupon: vi.fn<NonNullable<OfferStore['findCoupon']>>(
      async () => options.coupon ?? coupon,
    ),
  };
  const useCases = createOfferUseCases({
    store,
    creator,
    hashKey: (raw) => `hashed:${raw}`,
    now: () => new Date('2026-01-01T00:00:00Z'),
    newKey: () => 'raw-key',
    newLinkId: () => 'linkid123456',
    newServiceId: () => 'service-1',
    ...(log ? { log } : {}),
  });
  return { useCases, store, fetchMetadata };
}

const planRequest = {
  project_id: 'project-1',
  name: 'starter',
  price_minor: 500,
  currency: 'USD',
  quota: 100,
  quota_unit: 'credits',
  validity_seconds: 86_400,
  operations: { call: 3 },
};

function itemRequest() {
  return {
    project_id: 'project-1',
    slug: 'item-one',
    plan_version_id: 'plan-1',
    provider: 'stripe' as const,
    product_ref: 'product-1',
    endpoint_url: 'https://creator.example/api',
    service_id: 'service-1',
    creator_connection_id: 'creator-connection-1',
    display_metadata: item.displayMetadata,
  };
}

describe('offer use cases', () => {
  it('authenticates a creator key by its hash', async () => {
    const { useCases, store } = fixture();
    expect(await useCases.authenticate('hashed')).toBe('creator-1');
    expect(store.findActiveCreatorKey).toHaveBeenCalledWith('hashed');
  });

  it('creates a plan with an operator-visible audit record', async () => {
    const { useCases, store } = fixture();
    const view = await useCases.createPlan(
      'creator-1',
      'project-1',
      planRequest,
    );
    expect(view).toMatchObject({
      id: 'plan-1',
      name: 'starter',
      version: 1,
      price_minor: 500,
      quota_unit: 'credits',
      operations: { call: 3 },
    });
    expect(store.createPlan).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      projectId: 'project-1',
      name: 'starter',
      plan: {
        priceMinor: 500,
        currency: 'USD',
        quota: 100,
        quotaUnit: 'credits',
        validitySeconds: 86_400,
        operations: { call: 3 },
      },
      now: new Date('2026-01-01T00:00:00Z'),
      audit: expect.objectContaining({
        actorType: 'creator_service',
        actorId: 'creator-1',
        entityType: 'plan_version',
        action: 'plan_created',
      }),
    });
  });

  it('saves sandbox and live configs independently and never copies a payment path between modes', async () => {
    const { useCases, store } = fixture();
    const sandbox = await useCases.saveProjectConfig(
      'creator-1',
      'project-1',
      'sandbox',
      {
        service_url: 'https://sandbox.example/use',
        payment_path: 'direct_sale',
        checkout_url: null,
        params: { stage: 'test' },
      },
    );
    expect(sandbox.config.sandbox).toEqual({
      service_url: 'https://sandbox.example/use',
      payment_path: 'direct_sale',
      checkout_url: null,
      params: { stage: 'test' },
    });
    expect(store.saveProjectConfig).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      projectId: 'project-1',
      mode: 'sandbox',
      config: {
        service_url: 'https://sandbox.example/use',
        payment_path: 'direct_sale',
        checkout_url: null,
        params: { stage: 'test' },
      },
      now: new Date('2026-01-01T00:00:00Z'),
      audit: expect.objectContaining({
        action: 'project_config_saved',
        after: {
          mode: 'sandbox',
          config: expect.objectContaining({ payment_path: 'direct_sale' }),
        },
      }),
    });

    const live = await useCases.saveProjectConfig(
      'creator-1',
      'project-1',
      'live',
      {
        service_url: null,
        payment_path: 'provider_checkout',
        checkout_url: 'https://creator.example/checkout',
        params: {},
      },
    );
    expect(live.config.live).toEqual({
      service_url: null,
      payment_path: 'provider_checkout',
      checkout_url: 'https://creator.example/checkout',
      params: {},
    });
    expect(live.config.sandbox.payment_path).toBe('direct_sale');
    expect(store.saveProjectConfig).toHaveBeenLastCalledWith(
      expect.objectContaining({
        mode: 'live',
        config: expect.objectContaining({
          payment_path: 'provider_checkout',
          checkout_url: 'https://creator.example/checkout',
        }),
      }),
    );

    await expect(
      useCases.saveProjectConfig('creator-1', 'project-1', 'live', {
        service_url: null,
        payment_path: 'provider_checkout',
        checkout_url: 'http://creator.example/pay',
        params: {},
      }),
    ).rejects.toMatchObject({ code: 'invalid_request' });
    await expect(
      useCases.saveProjectConfig('creator-1', 'project-1', 'live', {
        service_url: null,
        payment_path: 'direct_sale',
        checkout_url: 'https://creator.example/checkout',
        params: {},
      }),
    ).rejects.toMatchObject({ code: 'invalid_request' });
  });

  it('publishes and archives an offer stage independently of its project', async () => {
    const { useCases, store } = fixture();
    vi.mocked(store.findProject).mockResolvedValue({
      id: 'project-1',
      name: 'Default',
      stage: 'published',
      mode: 'live',
      config: liveConfig(),
      endpointCount: 1,
      planCount: 1,
      itemCount: 1,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    });
    const published = await useCases.publishItem(
      'creator-1',
      'project-1',
      'item-1',
    );
    expect(published.stage).toBe('published');
    expect(store.publishProject).not.toHaveBeenCalled();

    const archived = await useCases.archiveItem(
      'creator-1',
      'project-1',
      'item-1',
    );
    expect(archived.stage).toBe('archived');
    expect(store.archiveItem).toHaveBeenCalledWith(
      expect.objectContaining({
        audit: expect.objectContaining({
          action: 'item_archived',
          after: { stage: 'archived' },
        }),
      }),
    );

    const restored = await useCases.unarchiveItem(
      'creator-1',
      'project-1',
      'item-1',
    );
    expect(restored.stage).toBe('published');
    expect(store.unarchiveItem).toHaveBeenCalled();
  });

  it('adds a plan version for the creator', async () => {
    const { useCases, store } = fixture();
    await useCases.addPlanVersion('creator-1', 'project-1', 'starter', {
      project_id: 'project-1',
      price_minor: 900,
      currency: 'USD',
      quota: 200,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: {},
    });
    expect(store.addPlanVersion).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId: 'project-1',
        name: 'starter',
        plan: expect.objectContaining({ priceMinor: 900, quota: 200 }),
        audit: expect.objectContaining({ action: 'plan_version_created' }),
      }),
    );
  });

  it('creates an unpublished item scoped to the creator', async () => {
    const { useCases, store } = fixture();
    const view = await useCases.createItem(
      'creator-1',
      'project-1',
      itemRequest(),
    );
    expect(view).toMatchObject({
      id: 'item-1',
      link_id: 'linkid123456',
      published_at: null,
    });
    expect(store.createItem).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId: 'project-1',
        item: { ...itemRequest() },
        linkId: 'linkid123456',
      }),
    );
  });

  it('creates the plan version and the item in one offer step', async () => {
    const { useCases, store } = fixture();
    const view = await useCases.createOffer('creator-1', 'project-1', {
      project_id: 'project-1',
      plan: {
        name: 'starter',
        price_minor: 500,
        currency: 'USD',
        quota: 100,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: { call: 3 },
      },
      item: {
        slug: 'item-one',
        provider: 'stripe',
        product_ref: 'product-1',
        endpoint_url: 'https://creator.example/api',
        service_id: 'service-1',
        creator_connection_id: 'creator-connection-1',
        display_metadata: item.displayMetadata,
      },
    });
    expect(view.plan).toMatchObject({ name: 'starter', version: 1 });
    expect(view.item).toMatchObject({ id: 'item-1', slug: 'item-one' });
    expect(store.createOffer).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId: 'project-1',
        name: 'starter',
        plan: expect.objectContaining({
          priceMinor: 500,
          quota: 100,
          operations: { call: 3 },
        }),
        item: expect.objectContaining({ slug: 'item-one' }),
        linkId: 'linkid123456',
        planAudit: expect.objectContaining({ action: 'plan_created' }),
        itemAudit: expect.objectContaining({ action: 'item_created' }),
      }),
    );
  });

  it('refuses a combined offer when the store cannot write it atomically', async () => {
    const { useCases, store } = fixture();
    delete store.createOffer;
    await expect(
      useCases.createOffer('creator-1', 'project-1', {
        project_id: 'project-1',
        plan: {
          name: 'starter',
          price_minor: 500,
          currency: 'USD',
          quota: 100,
          quota_unit: 'credits',
          validity_seconds: 86_400,
          operations: {},
        },
        item: {
          slug: 'item-one',
          provider: 'stripe',
          product_ref: 'product-1',
          endpoint_url: 'https://creator.example/api',
          service_id: 'service-1',
          creator_connection_id: 'creator-connection-1',
          display_metadata: item.displayMetadata,
        },
      }),
    ).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('refuses to publish or restore an item without a linked service', async () => {
    const { useCases, store, fetchMetadata } = fixture();
    vi.mocked(store.findItem).mockResolvedValueOnce({
      ...item,
      serviceId: null,
      serviceName: null,
      serviceUrl: null,
    });
    await expect(
      useCases.publishItem('creator-1', 'project-1', 'item-1'),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'item needs a service before publishing',
    });
    expect(fetchMetadata).not.toHaveBeenCalled();
    expect(store.publishItem).not.toHaveBeenCalled();

    vi.mocked(store.findItem).mockResolvedValueOnce({
      ...item,
      serviceId: null,
      serviceName: null,
      serviceUrl: null,
    });
    await expect(
      useCases.unarchiveItem('creator-1', 'project-1', 'item-1'),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'Choose a service before restoring this offer.',
    });
    expect(store.unarchiveItem).not.toHaveBeenCalled();
  });

  it('refuses to publish when the linked service has no resolved URL', async () => {
    const { useCases, store, fetchMetadata } = fixture();
    vi.mocked(store.findItem).mockResolvedValueOnce({
      ...item,
      serviceUrl: null,
    });
    await expect(
      useCases.publishItem('creator-1', 'project-1', 'item-1'),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message:
        'service URL is unavailable. Set the Creator endpoint URL first.',
    });
    expect(fetchMetadata).not.toHaveBeenCalled();
    expect(store.publishItem).not.toHaveBeenCalled();
  });

  it('allows only a service change on an archived offer', async () => {
    const { useCases, store } = fixture();
    vi.mocked(store.findItem).mockResolvedValueOnce({
      ...item,
      stage: 'archived',
    });
    await expect(
      useCases.updateItem('creator-1', 'project-1', 'item-1', {
        project_id: 'project-1',
        display_metadata: item.displayMetadata,
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(store.updateItem).not.toHaveBeenCalled();
  });

  it('publishes an item only after creator metadata validates', async () => {
    const { useCases, store, fetchMetadata } = fixture();
    const view = await useCases.publishItem('creator-1', 'project-1', 'item-1');
    expect(fetchMetadata).toHaveBeenCalledWith({
      connectionId: 'creator-connection-1',
      productRef: 'product-1',
    });
    expect(store.publishItem).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId: 'project-1',
        itemId: 'item-1',
        displayMetadata: {
          name: 'Fetched',
          description: 'Fetched description',
          image_url: 'https://creator.example/fetched.png',
        },
      }),
    );
    expect(view.published_at).toBe('2026-01-02T00:00:00.000Z');
  });

  it('refuses metadata for a different product reference', async () => {
    const warn = vi.fn();
    const { useCases, store, fetchMetadata } = fixture({ warn });
    fetchMetadata.mockResolvedValueOnce({
      product_ref: 'another-product',
      name: 'Fetched',
      description: '',
      image_url: 'https://creator.example/fetched.png',
    });
    await expect(
      useCases.publishItem('creator-1', 'project-1', 'item-1'),
    ).rejects.toThrow(
      'Creator metadata came back for a different product reference. Check the item product reference and the creator service.',
    );
    expect(warn).toHaveBeenCalledWith(
      {
        event: 'metadata.fetch.failed',
        creator_connection_id: 'creator-connection-1',
        cause: 'creator metadata product reference does not match the item',
        failure_kind: 'product_mismatch',
      },
      'creator metadata fetch failed during publish',
    );
    expect(store.publishItem).not.toHaveBeenCalled();
  });

  it('warns once with the connection and cause when metadata fails', async () => {
    const warn = vi.fn();
    const { useCases, store, fetchMetadata } = fixture({ warn });
    fetchMetadata.mockRejectedValueOnce(
      new Error('invalid creator metadata response'),
    );
    await expect(
      useCases.publishItem('creator-1', 'project-1', 'item-1'),
    ).rejects.toThrow(
      'Creator metadata response was invalid. Check that the creator service answers /v1/metadata in the expected format.',
    );
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      {
        event: 'metadata.fetch.failed',
        creator_connection_id: 'creator-connection-1',
        cause: 'invalid creator metadata response',
        failure_kind: 'invalid_response',
      },
      'creator metadata fetch failed during publish',
    );
    expect(store.publishItem).not.toHaveBeenCalled();
  });

  it.each([
    [
      404,
      'Creator metadata endpoint returned 404 (not found). Check the creator connection endpoint URL in Setup.',
    ],
    [
      401,
      'Creator metadata endpoint returned 401 (unauthorized). Check the creator connection server key in Setup.',
    ],
    [
      500,
      'Creator metadata endpoint returned 500. Check the creator service health and the creator connection in Setup.',
    ],
  ])(
    'names the creator HTTP status when metadata answers %i',
    async (status, message) => {
      const warn = vi.fn();
      const { useCases, store, fetchMetadata } = fixture({ warn });
      fetchMetadata.mockRejectedValueOnce(
        new CreatorRequestError(
          'http_status',
          `creator request failed with status ${status}`,
          status,
        ),
      );
      await expect(
        useCases.publishItem('creator-1', 'project-1', 'item-1'),
      ).rejects.toThrow(message);
      expect(warn).toHaveBeenCalledWith(
        {
          event: 'metadata.fetch.failed',
          creator_connection_id: 'creator-connection-1',
          cause: `creator request failed with status ${status}`,
          failure_kind: 'http_status',
          http_status: status,
        },
        'creator metadata fetch failed during publish',
      );
      expect(store.publishItem).not.toHaveBeenCalled();
    },
  );

  it('names a timeout in the publish error and log', async () => {
    const warn = vi.fn();
    const { useCases, store, fetchMetadata } = fixture({ warn });
    fetchMetadata.mockRejectedValueOnce(
      new CreatorRequestError('timeout', 'creator request timed out'),
    );
    await expect(
      useCases.publishItem('creator-1', 'project-1', 'item-1'),
    ).rejects.toThrow(
      'Creator metadata request timed out. Check that the creator service is running and reachable.',
    );
    expect(warn).toHaveBeenCalledWith(
      {
        event: 'metadata.fetch.failed',
        creator_connection_id: 'creator-connection-1',
        cause: 'creator request timed out',
        failure_kind: 'timeout',
      },
      'creator metadata fetch failed during publish',
    );
    expect(store.publishItem).not.toHaveBeenCalled();
  });

  it('names an unreachable creator endpoint in the publish error and log', async () => {
    const warn = vi.fn();
    const { useCases, store, fetchMetadata } = fixture({ warn });
    fetchMetadata.mockRejectedValueOnce(
      new CreatorRequestError(
        'unreachable',
        'could not reach creator service (ECONNREFUSED)',
      ),
    );
    await expect(
      useCases.publishItem('creator-1', 'project-1', 'item-1'),
    ).rejects.toThrow(
      'Could not reach the creator metadata endpoint. Check the creator connection endpoint URL in Setup.',
    );
    expect(warn).toHaveBeenCalledWith(
      {
        event: 'metadata.fetch.failed',
        creator_connection_id: 'creator-connection-1',
        cause: 'could not reach creator service (ECONNREFUSED)',
        failure_kind: 'unreachable',
      },
      'creator metadata fetch failed during publish',
    );
    expect(store.publishItem).not.toHaveBeenCalled();
  });

  it('refuses to publish an item without a creator connection', async () => {
    const { useCases, store } = fixture();
    vi.mocked(store.findItem).mockResolvedValueOnce({
      ...item,
      creatorConnectionId: null,
    });
    await expect(
      useCases.publishItem('creator-1', 'project-1', 'item-1'),
    ).rejects.toThrow(CommerceError);
    expect(store.publishItem).not.toHaveBeenCalled();
  });

  it('provisions a creator and returns a hashed, one-time key', async () => {
    const { useCases, store } = fixture();
    const created = await useCases.provisionCreator(
      'https://issuer.example',
      'subject-1',
      'operator-1',
      ' Owner@Example.com ',
    );
    expect(created).toEqual({
      creatorId: 'creator-1',
      userId: 'user-1',
      apiKey: 'raw-key',
    });
    expect(store.provisionCreator).toHaveBeenCalledWith({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      emailKey: 'owner@example.com',
      keyHash: 'hashed:raw-key',
      actorId: 'operator-1',
      now: new Date('2026-01-01T00:00:00Z'),
    });
  });

  it('sets a creator verified email with the normalized key', async () => {
    const { useCases, store } = fixture();
    await useCases.setCreatorVerifiedEmail(
      'creator-1',
      ' New@Example.com ',
      'operator-1',
    );
    expect(store.setCreatorVerifiedEmail).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      emailKey: 'new@example.com',
      actorId: 'operator-1',
      now: new Date('2026-01-01T00:00:00Z'),
    });
  });

  it('issues and revokes keys as an operator without storing the raw value', async () => {
    const { useCases, store } = fixture();
    const issued = await useCases.issueCreatorKey('creator-1', 'operator-1');
    expect(issued).toEqual({ keyId: 'key-2', apiKey: 'raw-key' });
    expect(store.issueCreatorKey).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      keyHash: 'hashed:raw-key',
      now: new Date('2026-01-01T00:00:00Z'),
      audit: expect.objectContaining({
        actorType: 'operator',
        actorId: 'operator-1',
        entityType: 'creator_key',
        action: 'creator_key_issued',
      }),
    });

    expect(
      await useCases.revokeCreatorKey('creator-1', 'key-2', 'operator-1'),
    ).toBe(true);
    expect(store.revokeCreatorKey).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        keyId: 'key-2',
        audit: expect.objectContaining({ action: 'creator_key_revoked' }),
      }),
    );
  });

  it('lists a creator key by id and never by its secret', async () => {
    const { useCases, store } = fixture();
    expect(await useCases.listCreatorKeys('creator-1')).toEqual([
      {
        id: 'key-1',
        created_at: '2026-01-01T00:00:00.000Z',
        revoked_at: null,
      },
    ]);
    expect(store.listCreatorKeys).toHaveBeenCalledWith('creator-1');
  });

  it('records a creator-issued key as the creator, not the operator', async () => {
    const { useCases, store } = fixture();
    await useCases.issueCreatorKey('creator-1', 'creator-1', 'creator_service');
    expect(store.issueCreatorKey).toHaveBeenCalledWith(
      expect.objectContaining({
        audit: expect.objectContaining({
          actorType: 'creator_service',
          actorId: 'creator-1',
        }),
      }),
    );
    await useCases.revokeCreatorKey(
      'creator-1',
      'key-2',
      'creator-1',
      'creator_service',
    );
    expect(store.revokeCreatorKey).toHaveBeenCalledWith(
      expect.objectContaining({
        audit: expect.objectContaining({
          actorType: 'creator_service',
          actorId: 'creator-1',
        }),
      }),
    );
  });

  it("stores a coupon with the creator's provider reference", async () => {
    const { useCases, store } = fixture();
    await useCases.createCoupon('creator-1', {
      sellable_item_id: 'item-1',
      code: 'SAVE10',
      discount_type: 'percent',
      percent: 10,
      provider_discount_ref: 'discount-1',
    });
    expect(store.createCoupon).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({
          provider_discount_ref: 'discount-1',
        }),
      }),
    );
  });

  it('updates a coupon without a provider call', async () => {
    const { useCases, store } = fixture();
    await useCases.updateCoupon('creator-1', 'coupon-1', { code: 'SAVE20' });
    expect(store.updateCoupon).toHaveBeenCalledWith(
      expect.objectContaining({
        couponId: 'coupon-1',
        request: expect.objectContaining({ code: 'SAVE20' }),
      }),
    );
  });

  it('seeds a project with the platform template until it saves its own', async () => {
    const { useCases } = fixture();
    expect(await useCases.getOfferOptions('creator-1', 'project-1')).toEqual({
      currencies: [
        'USD',
        'EUR',
        'GBP',
        'JPY',
        'CAD',
        'AUD',
        'CHF',
        'CNY',
        'INR',
        'BRL',
      ],
      quota_units: ['credits', 'requests', 'tokens', 'minutes'],
      validity_presets: [2_592_000, 7_776_000, 31_536_000],
      operation_names: ['generate', 'analyze', 'render'],
      updated_at: null,
    });
  });

  it('refuses every selling write in an archived project and writes nothing', async () => {
    const { useCases, store, fetchMetadata } = fixture();
    vi.mocked(store.findProject).mockResolvedValue({
      id: 'project-1',
      name: 'Default',
      stage: 'archived',
      mode: 'live',
      config: liveConfig(),
      endpointCount: 1,
      planCount: 1,
      itemCount: 1,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    });
    store.saveOfferOptions = vi.fn<NonNullable<OfferStore['saveOfferOptions']>>(
      async ({ options }) => ({
        currencies: options.currencies,
        quotaUnits: options.quota_units,
        validityPresets: options.validity_presets,
        operationNames: options.operation_names,
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      }),
    );
    const refused = {
      code: 'project_archived',
      message: 'The project is archived.',
    };

    await expect(
      useCases.saveOfferOptions('creator-1', 'project-1', {
        currencies: ['USD'],
        quota_units: ['credits'],
        validity_presets: [2_592_000],
        operation_names: ['generate'],
      }),
    ).rejects.toMatchObject(refused);
    expect(store.saveOfferOptions).not.toHaveBeenCalled();

    await expect(
      useCases.saveProjectConfig('creator-1', 'project-1', 'live', {
        service_url: null,
        payment_path: 'provider_checkout',
        checkout_url: 'https://creator.example/checkout',
        params: {},
      }),
    ).rejects.toMatchObject(refused);
    expect(store.saveProjectConfig).not.toHaveBeenCalled();

    await expect(
      useCases.createPlan('creator-1', 'project-1', planRequest),
    ).rejects.toMatchObject(refused);
    expect(store.createPlan).not.toHaveBeenCalled();

    await expect(
      useCases.addPlanVersion('creator-1', 'project-1', 'starter', {
        project_id: 'project-1',
        price_minor: 900,
        currency: 'USD',
        quota: 200,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: {},
      }),
    ).rejects.toMatchObject(refused);
    expect(store.addPlanVersion).not.toHaveBeenCalled();

    await expect(
      useCases.rollbackPlan('creator-1', 'project-1', 'starter', 1),
    ).rejects.toMatchObject(refused);
    expect(store.rollbackPlan).not.toHaveBeenCalled();

    await expect(
      useCases.createItem('creator-1', 'project-1', itemRequest()),
    ).rejects.toMatchObject(refused);
    expect(store.createItem).not.toHaveBeenCalled();

    await expect(
      useCases.createOffer('creator-1', 'project-1', {
        project_id: 'project-1',
        plan: {
          name: 'starter',
          price_minor: 500,
          currency: 'USD',
          quota: 100,
          quota_unit: 'credits',
          validity_seconds: 86_400,
          operations: { call: 3 },
        },
        item: {
          slug: 'item-one',
          provider: 'stripe',
          product_ref: 'product-1',
          endpoint_url: 'https://creator.example/api',
          service_id: 'service-1',
          creator_connection_id: 'creator-connection-1',
          display_metadata: item.displayMetadata,
        },
      }),
    ).rejects.toMatchObject(refused);
    expect(store.createOffer).not.toHaveBeenCalled();

    await expect(
      useCases.updateItem('creator-1', 'project-1', 'item-1', {
        project_id: 'project-1',
        product_ref: 'product-2',
      }),
    ).rejects.toMatchObject(refused);
    expect(store.updateItem).not.toHaveBeenCalled();

    await expect(
      useCases.publishItem('creator-1', 'project-1', 'item-1'),
    ).rejects.toMatchObject(refused);
    expect(store.publishItem).not.toHaveBeenCalled();
    expect(fetchMetadata).not.toHaveBeenCalled();
  });

  it('keeps offer reads working in an archived project', async () => {
    const { useCases, store } = fixture();
    const archived = {
      id: 'project-1',
      name: 'Default',
      stage: 'archived' as const,
      mode: 'live' as const,
      config: liveConfig(),
      endpointCount: 1,
      planCount: 1,
      itemCount: 1,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    };
    vi.mocked(store.findProject).mockResolvedValue(archived);
    vi.mocked(store.listProjects).mockResolvedValue([archived]);

    expect(await useCases.listProjects('creator-1')).toEqual([
      expect.objectContaining({ id: 'project-1', stage: 'archived' }),
    ]);
    expect(await useCases.getProject('creator-1', 'project-1')).toMatchObject({
      id: 'project-1',
      stage: 'archived',
    });
    expect(await useCases.listPlans('creator-1', 'project-1')).toHaveLength(1);
    expect(
      await useCases.getPlan('creator-1', 'project-1', 'plan-1'),
    ).toMatchObject({ plan: { id: 'plan-1' }, versions: [{ id: 'plan-1' }] });
    expect(await useCases.listItems('creator-1', 'project-1')).toHaveLength(1);
    expect(
      await useCases.getItem('creator-1', 'project-1', 'item-1'),
    ).toMatchObject({ item: { id: 'item-1' } });
    expect(
      await useCases.previewItem('creator-1', 'project-1', 'item-1'),
    ).toMatchObject({ slug: 'item-one', seller_name: 'Default' });
    expect(
      await useCases.getOfferOptions('creator-1', 'project-1'),
    ).toMatchObject({ currencies: expect.arrayContaining(['USD']) });
  });

  it('resolves an item by id without a project inside its own project', async () => {
    const { useCases, store } = fixture();

    expect(await useCases.getItem('creator-1', null, 'item-1')).toMatchObject({
      item: { id: 'item-1', project_id: 'project-1' },
    });
    expect(store.findItem).toHaveBeenCalledWith('creator-1', null, 'item-1');
    expect(store.listPlans).toHaveBeenCalledWith('creator-1', 'project-1');
  });

  it('unarchives a project and records the live transition', async () => {
    const { useCases, store } = fixture();
    const view = await useCases.unarchiveProject('creator-1', 'project-1');
    expect(view.stage).toBe('published');
    expect(store.unarchiveProject).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId: 'project-1',
        audit: expect.objectContaining({
          entityType: 'project',
          entityId: 'project-1',
          action: 'project_unarchived',
          before: { stage: 'archived' },
          after: { stage: 'published' },
        }),
      }),
    );
  });

  it('saves the per-project picks whole, de-duplicated and sorted', async () => {
    const { useCases, store } = fixture();
    store.saveOfferOptions = vi.fn<NonNullable<OfferStore['saveOfferOptions']>>(
      async ({ options }) => ({
        currencies: options.currencies,
        quotaUnits: options.quota_units,
        validityPresets: options.validity_presets,
        operationNames: options.operation_names,
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      }),
    );

    expect(
      await useCases.saveOfferOptions('creator-1', 'project-1', {
        currencies: ['USD', 'USD', 'EUR'],
        quota_units: ['credits', 'credits'],
        validity_presets: [7_776_000, 2_592_000],
        operation_names: ['generate'],
      }),
    ).toMatchObject({
      currencies: ['USD', 'EUR'],
      quota_units: ['credits'],
      validity_presets: [2_592_000, 7_776_000],
      operation_names: ['generate'],
    });
    expect(store.saveOfferOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId: 'project-1',
        audit: expect.objectContaining({
          entityType: 'offer_option',
          entityId: 'project-1',
          action: 'offer_options_saved',
        }),
      }),
    );
  });

  it('lists, creates, updates and removes project services with audit', async () => {
    const { useCases, store } = fixture();
    const recordedAt = new Date('2026-01-01T00:00:00Z');
    const service = {
      id: 'service-1',
      projectId: 'project-1',
      name: 'Credit lookup',
      path: '/use',
      normalizedPath: '/use',
      linkedOffers: 0,
      createdAt: recordedAt,
      updatedAt: recordedAt,
    };
    expect(
      await useCases.listProjectServices('creator-1', 'project-1'),
    ).toEqual([]);

    store.listProjectServices = vi.fn<
      NonNullable<OfferStore['listProjectServices']>
    >(async () => [service]);
    expect(
      await useCases.listProjectServices('creator-1', 'project-1'),
    ).toEqual([
      {
        id: 'service-1',
        project_id: 'project-1',
        name: 'Credit lookup',
        path: '/use',
        normalized_path: '/use',
        service_url: 'https://creator.example/use',
        linked_offers: 0,
        created_at: recordedAt.toISOString(),
        updated_at: recordedAt.toISOString(),
      },
    ]);

    store.createProjectService = vi.fn<
      NonNullable<OfferStore['createProjectService']>
    >(async ({ name, path, normalizedPath }) => ({
      ...service,
      name,
      path,
      normalizedPath,
    }));
    expect(
      await useCases.createProjectService('creator-1', 'project-1', {
        name: '  Credit lookup  ',
        path: '  /use/  ',
      }),
    ).toMatchObject({ id: 'service-1', name: 'Credit lookup', path: '/use/' });
    expect(store.createProjectService).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId: 'project-1',
        id: 'service-1',
        name: 'Credit lookup',
        path: '/use/',
        normalizedPath: '/use',
        audit: expect.objectContaining({
          entityType: 'project_service',
          entityId: 'service-1',
          action: 'project_service_created',
          after: {
            name: 'Credit lookup',
            path: '/use/',
            normalized_path: '/use',
          },
        }),
      }),
    );

    store.updateProjectService = vi.fn<
      NonNullable<OfferStore['updateProjectService']>
    >(async ({ name, path, normalizedPath }) => ({
      ...service,
      name,
      path,
      normalizedPath,
    }));
    expect(
      await useCases.updateProjectService(
        'creator-1',
        'project-1',
        'service-1',
        {
          name: ' Lookup ',
          path: '/lookup',
        },
      ),
    ).toMatchObject({
      id: 'service-1',
      name: 'Lookup',
      path: '/lookup',
      service_url: 'https://creator.example/lookup',
    });
    expect(store.updateProjectService).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId: 'project-1',
        serviceId: 'service-1',
        name: 'Lookup',
        path: '/lookup',
        normalizedPath: '/lookup',
        audit: expect.objectContaining({
          entityType: 'project_service',
          entityId: 'service-1',
          action: 'project_service_updated',
          after: {
            name: 'Lookup',
            path: '/lookup',
            normalized_path: '/lookup',
          },
        }),
      }),
    );

    store.removeProjectService = vi.fn<
      NonNullable<OfferStore['removeProjectService']>
    >(async () => service);
    expect(
      await useCases.removeProjectService(
        'creator-1',
        'project-1',
        'service-1',
      ),
    ).toEqual({ id: 'service-1' });
    expect(store.removeProjectService).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId: 'project-1',
        serviceId: 'service-1',
        audit: expect.objectContaining({
          entityType: 'project_service',
          entityId: 'service-1',
          action: 'project_service_removed',
        }),
      }),
    );
  });

  it('resolves service paths against the current Creator endpoint origin', async () => {
    const { useCases, store } = fixture();
    const recordedAt = new Date('2026-01-01T00:00:00Z');
    const service = {
      id: 'service-1',
      projectId: 'project-1',
      name: 'Credit lookup',
      path: '/use?plan=pro',
      normalizedPath: '/use?plan=pro',
      linkedOffers: 0,
      createdAt: recordedAt,
      updatedAt: recordedAt,
    };
    vi.mocked(store.findCreatorEndpoint!).mockResolvedValue(
      'https://creator.example:8443/api',
    );
    store.createProjectService = vi.fn<
      NonNullable<OfferStore['createProjectService']>
    >(async ({ name, path, normalizedPath }) => ({
      ...service,
      name,
      path,
      normalizedPath,
    }));

    await expect(
      useCases.createProjectService('creator-1', 'project-1', {
        name: 'Credit lookup',
        path: '/use?plan=pro',
      }),
    ).resolves.toMatchObject({
      path: '/use?plan=pro',
      normalized_path: '/use?plan=pro',
      service_url: 'https://creator.example:8443/use?plan=pro',
    });
    expect(store.createProjectService).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/use?plan=pro',
        normalizedPath: '/use?plan=pro',
        audit: expect.objectContaining({
          after: {
            name: 'Credit lookup',
            path: '/use?plan=pro',
            normalized_path: '/use?plan=pro',
          },
        }),
      }),
    );
  });

  it('refuses invalid service paths and missing services', async () => {
    const { useCases, store } = fixture();
    store.createProjectService =
      vi.fn<NonNullable<OfferStore['createProjectService']>>();
    store.updateProjectService = vi.fn<
      NonNullable<OfferStore['updateProjectService']>
    >(async () => null);
    store.removeProjectService = vi.fn<
      NonNullable<OfferStore['removeProjectService']>
    >(async () => null);

    for (const path of [
      '',
      'use',
      '//evil.example/use',
      'https://creator.example/use',
      '/use with space',
      '/use#fragment',
      '/\\evil.example/use',
    ]) {
      await expect(
        useCases.createProjectService('creator-1', 'project-1', {
          name: 'Credit lookup',
          path,
        }),
      ).rejects.toMatchObject({ code: 'invalid_request' });
    }
    expect(store.createProjectService).not.toHaveBeenCalled();

    vi.mocked(store.findCreatorEndpoint!).mockResolvedValue(null);
    store.createProjectService =
      vi.fn<NonNullable<OfferStore['createProjectService']>>();
    store.updateProjectService =
      vi.fn<NonNullable<OfferStore['updateProjectService']>>();
    const missingEndpoint = {
      code: 'invalid_request',
      message: 'Set the Creator endpoint URL first.',
    };
    await expect(
      useCases.createProjectService('creator-1', 'project-1', {
        name: 'Credit lookup',
        path: '/use',
      }),
    ).rejects.toMatchObject(missingEndpoint);
    await expect(
      useCases.updateProjectService('creator-1', 'project-1', 'service-1', {
        name: 'Credit lookup',
        path: '/use',
      }),
    ).rejects.toMatchObject(missingEndpoint);
    expect(store.createProjectService).not.toHaveBeenCalled();
    expect(store.updateProjectService).not.toHaveBeenCalled();

    vi.mocked(store.findCreatorEndpoint!).mockResolvedValue(
      'https://creator.example/api',
    );
    store.updateProjectService = vi.fn<
      NonNullable<OfferStore['updateProjectService']>
    >(async () => null);
    await expect(
      useCases.updateProjectService('creator-1', 'project-1', 'missing', {
        name: 'Credit lookup',
        path: '/use',
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      useCases.removeProjectService('creator-1', 'project-1', 'missing'),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('resolves stored services and offer links against the current endpoint', async () => {
    const { useCases, store } = fixture();
    const recordedAt = new Date('2026-01-01T00:00:00Z');
    const oldService = {
      id: 'service-1',
      projectId: 'project-1',
      name: 'Credit lookup',
      path: '/use',
      normalizedPath: '/use',
      linkedOffers: 1,
      createdAt: recordedAt,
      updatedAt: recordedAt,
    };
    vi.mocked(store.findCreatorEndpoint!).mockResolvedValue(
      'https://new.example/api',
    );
    store.listProjectServices = vi.fn<
      NonNullable<OfferStore['listProjectServices']>
    >(async () => [oldService]);
    store.updateProjectService = vi.fn<
      NonNullable<OfferStore['updateProjectService']>
    >(async ({ name, path, normalizedPath }) => ({
      ...oldService,
      name,
      path,
      normalizedPath,
    }));
    store.listItems = vi.fn<OfferStore['listItems']>(async () => [
      {
        id: 'item-1',
        projectId: 'project-1',
        slug: 'item-one',
        linkId: 'itemLink0001',
        planVersionId: 'plan-1',
        provider: 'stripe',
        productRef: 'product-1',
        endpointUrl: 'https://old.example/api',
        creatorConnectionId: 'connection-1',
        displayMetadata: {
          name: 'Starter',
          description: 'A starter item',
          image_url: 'https://old.example/image.png',
        },
        presentation: {
          layout: 'classic',
          icon_url: null,
          hero_url: null,
          gallery_urls: [],
        },
        serviceId: 'service-1',
        serviceName: 'Credit lookup',
        serviceUrl: 'https://new.example/use',
        withinLiveSlots: true,
        stage: 'draft',
        publishedAt: null,
        createdAt: recordedAt,
      },
    ]);

    expect(
      await useCases.listProjectServices('creator-1', 'project-1'),
    ).toMatchObject([
      {
        service_url: 'https://new.example/use',
        linked_offers: 1,
      },
    ]);
    await useCases.updateProjectService('creator-1', 'project-1', 'service-1', {
      name: 'Credit lookup',
      path: '/lookup',
    });
    expect(store.updateProjectService).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/lookup',
        normalizedPath: '/lookup',
      }),
    );
    expect(store.updateItem).not.toHaveBeenCalled();
    expect(store.updateProjectService).not.toHaveBeenCalledWith(
      expect.objectContaining({ item: expect.anything() }),
    );
  });

  it('refuses service writes in an archived project but still lists them', async () => {
    const { useCases, store } = fixture();
    vi.mocked(store.findProject).mockResolvedValue({
      id: 'project-1',
      name: 'Default',
      stage: 'archived',
      mode: 'live',
      config: liveConfig(),
      endpointCount: 1,
      planCount: 1,
      itemCount: 1,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    });
    store.listProjectServices = vi.fn<
      NonNullable<OfferStore['listProjectServices']>
    >(async () => []);
    store.createProjectService =
      vi.fn<NonNullable<OfferStore['createProjectService']>>();
    store.updateProjectService =
      vi.fn<NonNullable<OfferStore['updateProjectService']>>();
    store.removeProjectService =
      vi.fn<NonNullable<OfferStore['removeProjectService']>>();
    const refused = {
      code: 'project_archived',
      message: 'The project is archived.',
    };

    expect(
      await useCases.listProjectServices('creator-1', 'project-1'),
    ).toEqual([]);
    await expect(
      useCases.createProjectService('creator-1', 'project-1', {
        name: 'Credit lookup',
        path: '/use',
      }),
    ).rejects.toMatchObject(refused);
    await expect(
      useCases.updateProjectService('creator-1', 'project-1', 'service-1', {
        name: 'Credit lookup',
        path: '/use',
      }),
    ).rejects.toMatchObject(refused);
    await expect(
      useCases.removeProjectService('creator-1', 'project-1', 'service-1'),
    ).rejects.toMatchObject(refused);
    expect(store.createProjectService).not.toHaveBeenCalled();
    expect(store.updateProjectService).not.toHaveBeenCalled();
    expect(store.removeProjectService).not.toHaveBeenCalled();
  });
});
