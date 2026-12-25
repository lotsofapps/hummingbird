import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Ledger } from '@hummingbird/application';
import type {
  CheckoutRecord,
  CommerceEncryption,
  CommerceStore,
  PurchaseHandleSigner,
  TicketRecord,
} from '@hummingbird/application/commerce';
import {
  createAesGcmEncryption,
  createPurchaseHandleSigner,
} from '@hummingbird/application/commerce';
import type { OfferStore } from '@hummingbird/application/offers';
import { PlanInUseError } from '@hummingbird/application/offers';
import type {
  AlertRecord,
  AuditEntryRecord,
  ClaimCodeRecord,
  ClaimRecord,
  ConnectionsRecord,
  CreatorReadStore,
  EntitlementRecord,
  OrderRecord,
} from '@hummingbird/application/reads';
import type { IdentityProvider } from '@hummingbird/application/session';
import {
  createPayloadSigner,
  pendingLoginTtlMs,
} from '@hummingbird/application/session';
import type { CreatorService } from '@hummingbird/providers';
import {
  CreatorRequestError,
  createCreatorService,
  noCreatorEndpoints,
} from '@hummingbird/providers';
import type { ConnectionStore } from '@hummingbird/db';
import { ConnectionExistsError, ConnectionInputError } from '@hummingbird/db';
import { CommerceError, LedgerError } from '@hummingbird/domain/errors';
import type { DashboardAuth } from './server.js';
import { parseTrustProxy } from './deployment.js';
import { createServer, type CreatorApiDependencies } from './server.js';
import { createSignInAuth } from './sign-in.js';

const projectId = '11111111-1111-4111-8111-111111111111';
const emptyModeConfig = {
  service_url: null,
  payment_paths: [],
  checkout_url: null,
  params: {},
};
const liveModeConfig = {
  service_url: 'https://creator.example/api',
  payment_paths: ['provider_checkout' as const],
  checkout_url: 'https://creator.example/checkout',
  params: {},
};
const project = {
  id: projectId,
  name: 'Default',
  publicId: 'default-public-id',
  status: 'live' as const,
  config: { sandbox: emptyModeConfig, live: liveModeConfig },
  theme: 'slip' as const,
  accent: 'rust' as const,
  markUrl: null,
  coverUrl: null,
  introVideoUrl: null,
  listLayout: null,
  coverStyle: null,
  endpointCount: 0,
  planCount: 0,
  itemCount: 0,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};

const plan = {
  id: 'plan-1',
  projectId,
  name: 'starter',
  version: 1,
  priceMinor: 500,
  currency: 'USD',
  quota: 100,
  quotaUnit: 'credits',
  validitySeconds: 86_400,
  operations: {},
  createdAt: new Date('2026-01-01T00:00:00Z'),
  current: true,
  items: 0,
};

const claimEncryption = createAesGcmEncryption('11'.repeat(32));

function offers(): OfferStore {
  return {
    findActiveApiToken: vi.fn<OfferStore['findActiveApiToken']>(async (hash) =>
      hash === 'hashed:creator-token' ? 'creator-1' : null,
    ),
    listProjects: vi.fn<OfferStore['listProjects']>(async () => [project]),
    findProject: vi.fn<OfferStore['findProject']>(async () => project),
    createProject: vi.fn<OfferStore['createProject']>(async () => project),
    renameProject: vi.fn<OfferStore['renameProject']>(async () => project),
    saveProjectConfig: vi.fn<OfferStore['saveProjectConfig']>(
      async ({ mode, config }) => ({
        ...project,
        config: { ...project.config, [mode]: config },
      }),
    ),
    saveProjectMarketplace: vi.fn<OfferStore['saveProjectMarketplace']>(
      async ({ marketplace }) => ({
        ...project,
        theme: marketplace.theme,
        accent: marketplace.accent,
        markUrl: marketplace.mark_url,
        coverUrl: marketplace.cover_url,
        introVideoUrl: marketplace.intro_video_url,
        listLayout: marketplace.list_layout,
        coverStyle: marketplace.cover_style,
      }),
    ),
    archiveProject: vi.fn<OfferStore['archiveProject']>(async () => ({
      ...project,
      status: 'archived',
    })),
    unarchiveProject: vi.fn<OfferStore['unarchiveProject']>(async () => ({
      ...project,
      status: 'sandbox',
    })),
    createPlan: vi.fn<OfferStore['createPlan']>(async () => plan),
    addPlanVersion: vi.fn<OfferStore['addPlanVersion']>(async () => plan),
    rollbackPlan: vi.fn<OfferStore['rollbackPlan']>(async () => plan),
    renamePlan: vi.fn<OfferStore['renamePlan']>(async ({ newName }) => ({
      ...plan,
      name: newName,
    })),
    deletePlan: vi.fn<OfferStore['deletePlan']>(async () => ({
      name: plan.name,
      versions: 1,
    })),
    listPlans: vi.fn<OfferStore['listPlans']>(async () => []),
    findCreatorEndpoint: vi.fn<NonNullable<OfferStore['findCreatorEndpoint']>>(
      async () => 'https://creator.example/api',
    ),
    createItem: vi.fn<OfferStore['createItem']>(),
    createOffer: vi.fn<NonNullable<OfferStore['createOffer']>>(async () => ({
      plan,
      item: {
        id: 'item-1',
        projectId,
        slug: 'item-one',
        linkId: 'itemLink0001',
        planVersionId: plan.id,
        productRef: 'product-1',
        endpointUrl: 'https://creator.example/api',
        creatorConnectionId: 'creator-connection-1',
        displayMetadata: {
          name: 'Starter',
          description: 'A starter item',
          image_url: 'https://creator.example/image.png',
        },
        coverUrl: null,
        videoUrl: null,
        galleryUrls: [],
        galleryLayout: null,
        serviceId: null,
        serviceName: null,
        serviceUrl: null,
        withinLiveSlots: true,
        stage: 'draft',
        publishedAt: null,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
    })),
    findItem: vi.fn<OfferStore['findItem']>(async () => null),
    updateItem: vi.fn<OfferStore['updateItem']>(),
    publishItem: vi.fn<OfferStore['publishItem']>(),
    archiveItem: vi.fn<OfferStore['archiveItem']>(),
    unarchiveItem: vi.fn<OfferStore['unarchiveItem']>(),
    listItems: vi.fn<OfferStore['listItems']>(async () => []),
    provisionCreator: vi.fn<OfferStore['provisionCreator']>(async () => ({
      creatorId: 'creator-2',
      userId: 'user-2',
      tokenId: 'key-2',
    })),
    setCreatorVerifiedEmail: vi.fn<OfferStore['setCreatorVerifiedEmail']>(
      async () => undefined,
    ),
    issueApiToken: vi.fn<OfferStore['issueApiToken']>(async () => ({
      tokenId: 'key-3',
    })),
    listApiTokens: vi.fn<OfferStore['listApiTokens']>(async () => [
      {
        id: 'key-1',
        createdAt: new Date('2026-01-01T00:00:00Z'),
        revokedAt: null,
      },
    ]),
    revokeApiToken: vi.fn<OfferStore['revokeApiToken']>(async () => true),
  };
}

function emptyReads(): CreatorReadStore {
  return {
    resolveCreatorForVerifiedIdentity: vi.fn<
      CreatorReadStore['resolveCreatorForVerifiedIdentity']
    >(async () => null),
    findCreatorForSubject: vi.fn<CreatorReadStore['findCreatorForSubject']>(
      async () => null,
    ),
    listOrders: vi.fn<CreatorReadStore['listOrders']>(async () => []),
    findOrder: vi.fn<CreatorReadStore['findOrder']>(async () => null),
    listEntitlements: vi.fn<CreatorReadStore['listEntitlements']>(
      async () => [],
    ),
    listConnections: vi.fn<CreatorReadStore['listConnections']>(async () => ({
      displayName: null,
      creatorConnections: [],
    })),
    listAudit: vi.fn<CreatorReadStore['listAudit']>(async () => []),
    listAlerts: vi.fn<CreatorReadStore['listAlerts']>(async () => []),
    listClaims: vi.fn<CreatorReadStore['listClaims']>(async () => []),
    findClaimCode: vi.fn<CreatorReadStore['findClaimCode']>(async () => null),
    recordClaimReveal: vi.fn<CreatorReadStore['recordClaimReveal']>(
      async () => undefined,
    ),
  };
}

function inMemoryConnections(
  heldByItems: Record<string, string[]> = {},
): ConnectionStore {
  const creatorRows: {
    id: string;
    creatorId: string;
    projectId: string;
    endpointUrl: string;
    serviceSecret: string;
  }[] = [];
  let issued = 0;
  function nextId(): string {
    issued += 1;
    return `00000000-0000-4000-8000-${String(issued).padStart(12, '0')}`;
  }
  return {
    async provisionCreator(input) {
      const endpointUrl = new URL(input.endpointUrl).toString();
      const existing = creatorRows.find(
        (row) =>
          row.creatorId === input.creatorId &&
          row.projectId === input.projectId &&
          row.endpointUrl === endpointUrl,
      );
      if (existing)
        throw new ConnectionExistsError(
          `creator connection ${existing.id} already exists for creator ${input.creatorId}`,
          existing.id,
        );
      const id = nextId();
      creatorRows.push({
        id,
        creatorId: input.creatorId,
        projectId: input.projectId,
        endpointUrl,
        serviceSecret: input.bearerToken,
      });
      return id;
    },
    async setDisplayName() {
      // The name lives on the tenant row, which this double does not model; the
      // routes are proved through the application use case's own test.
    },
    async forCreatorEndpoint(creatorId, projectId, connectionId) {
      const row = creatorRows.find(
        (candidate) =>
          candidate.id === connectionId &&
          candidate.creatorId === creatorId &&
          candidate.projectId === projectId,
      );
      return row
        ? { endpointUrl: row.endpointUrl, serviceSecret: row.serviceSecret }
        : null;
    },
    async saveCreatorEndpoint(input) {
      const endpointUrl = new URL(input.endpointUrl).toString();
      const row = input.connectionId
        ? creatorRows.find(
            (candidate) =>
              candidate.id === input.connectionId &&
              candidate.creatorId === input.creatorId &&
              candidate.projectId === input.projectId,
          )
        : undefined;
      if (input.connectionId && !row) return null;
      if (row) {
        row.endpointUrl = endpointUrl;
        if (input.serviceSecret) row.serviceSecret = input.serviceSecret;
        return row.id;
      }
      if (!input.serviceSecret)
        throw new ConnectionInputError(
          'creator endpoint needs a service secret',
        );
      const id = nextId();
      creatorRows.push({
        id,
        creatorId: input.creatorId,
        projectId: input.projectId,
        endpointUrl,
        serviceSecret: input.serviceSecret,
      });
      return id;
    },
    async regenerateCreatorServiceSecret(input) {
      const row = creatorRows.find(
        (candidate) =>
          candidate.id === input.connectionId &&
          candidate.creatorId === input.creatorId &&
          candidate.projectId === input.projectId,
      );
      if (!row) return null;
      row.serviceSecret = input.serviceSecret;
      return row.id;
    },
    async removeCreatorEndpoint(input) {
      const index = creatorRows.findIndex(
        (candidate) =>
          candidate.id === input.connectionId &&
          candidate.creatorId === input.creatorId &&
          candidate.projectId === input.projectId,
      );
      if (index < 0) return { outcome: 'not_found' as const };
      const slugs = heldByItems[input.connectionId] ?? [];
      if (slugs.length)
        return { outcome: 'referenced' as const, itemSlugs: slugs };
      creatorRows.splice(index, 1);
      return { outcome: 'removed' as const };
    },
    async forCreatorConnection(id) {
      const row = creatorRows.find((candidate) => candidate.id === id);
      return row
        ? { endpointUrl: row.endpointUrl, bearerToken: row.serviceSecret }
        : null;
    },
    async projectContext() {
      return {
        mode: 'live' as const,
        params: {},
        serviceUrl: null,
        checkoutUrls: [],
      };
    },
  };
}

/** A server whose connection store and creator adapter a test can watch. */
function creatorServer(
  connections: ConnectionStore,
  creator: Partial<CreatorService> = {},
  options: {
    store?: CommerceStore;
    offers?: OfferStore;
    reads?: CreatorReadStore;
    operatorToken?: string;
    handles?: PurchaseHandleSigner;
    platformBaseUrl?: string;
  } = {},
): FastifyInstance {
  return createServer({
    store: options.store ?? ({} as CommerceStore),
    offers: options.offers ?? offers(),
    reads: options.reads ?? emptyReads(),
    ledger: { balance: vi.fn() } as unknown as Ledger,
    notifications: {
      get: vi.fn(async () => ({ email: null })),
      set: vi.fn(async () => ({ email: null })),
    },
    creator: {
      reserve: vi.fn(),
      confirm: vi.fn(),
      checkAvailability: vi.fn(async () => ({ available: true as const })),
      probeEndpoint: vi.fn(),
      testEndpoint: vi.fn(async () => ({
        availability: { outcome: 'not_answering' as const },
        checkoutUrls: [],
      })),
      ...creator,
    } as CreatorService,
    connections,
    handles: options.handles ?? ({} as PurchaseHandleSigner),
    encryption: claimEncryption,
    hashToken: (raw) => `hashed:${raw}`,
    ticketBaseUrl: 'https://dash.example',
    operatorToken: options.operatorToken,
    ...(options.platformBaseUrl !== undefined
      ? { platformBaseUrl: options.platformBaseUrl }
      : {}),
  });
}

function app(
  store: OfferStore,
  operatorToken?: string,
  reads: CreatorReadStore = emptyReads(),
  auth?: DashboardAuth,
  ledger: Ledger = { balance: vi.fn() } as unknown as Ledger,
  dashboardOrigin?: string,
  operational: Pick<CreatorApiDependencies, 'readiness' | 'gauges'> = {},
  deployment: Pick<CreatorApiDependencies, 'trustProxy' | 'logger'> = {},
  operatorRequests?: CreatorApiDependencies['operatorRequests'],
): FastifyInstance {
  return createServer({
    store: {} as CommerceStore,
    offers: store,
    reads,
    ledger,
    notifications: {
      get: vi.fn(async () => ({ email: null })),
      set: vi.fn(async () => ({ email: null })),
    },
    creator: {
      reserve: vi.fn(),
      confirm: vi.fn(),
      checkAvailability: vi.fn(async () => ({ available: true as const })),
      probeEndpoint: vi.fn(),
      testEndpoint: vi.fn(async () => ({
        availability: { outcome: 'not_answering' as const },
        checkoutUrls: [],
      })),
    } satisfies CreatorService,
    connections: inMemoryConnections(),
    handles: {} as PurchaseHandleSigner,
    encryption: claimEncryption,
    hashToken: (raw) => `hashed:${raw}`,
    operatorToken,
    ...(operatorRequests ? { operatorRequests } : {}),
    auth,
    dashboardOrigin,
    readiness: operational.readiness,
    gauges: operational.gauges,
    trustProxy: deployment.trustProxy,
    logger: deployment.logger,
  });
}

let server: FastifyInstance | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe('creator API routes', () => {
  it('rejects a creator route without an API token', async () => {
    const store = offers();
    server = app(store);
    const response = await server.inject({ method: 'GET', url: '/v1/plans' });
    expect(response.statusCode).toBe(401);
    expect(store.findActiveApiToken).not.toHaveBeenCalled();
  });

  it('rejects an unknown API token', async () => {
    const store = offers();
    server = app(store);
    const response = await server.inject({
      method: 'GET',
      url: '/v1/plans',
      headers: { authorization: 'Bearer other-key' },
    });
    expect(response.statusCode).toBe(401);
  });

  it('creates a plan for the creator derived from the API token', async () => {
    const store = offers();
    server = app(store);
    const response = await server.inject({
      method: 'POST',
      url: '/v1/plans',
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        name: 'starter',
        price_minor: 500,
        currency: 'USD',
        quota: 100,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: { call: 3 },
      },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ id: 'plan-1', name: 'starter' });
    expect(store.createPlan).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId,
        name: 'starter',
      }),
    );
  });

  it('archives and unarchives a project for the API token owner', async () => {
    const store = offers();
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };

    const archived = await server.inject({
      method: 'POST',
      url: `/v1/projects/${projectId}/archive`,
      headers,
    });
    expect(archived.statusCode).toBe(200);
    expect(archived.json()).toMatchObject({
      id: projectId,
      status: 'archived',
    });
    expect(store.archiveProject).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId,
        audit: expect.objectContaining({ action: 'project_archived' }),
      }),
    );

    const restored = await server.inject({
      method: 'POST',
      url: `/v1/projects/${projectId}/unarchive`,
      headers,
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({
      id: projectId,
      status: 'sandbox',
    });
    expect(store.unarchiveProject).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId,
        audit: expect.objectContaining({ action: 'project_unarchived' }),
      }),
    );

    for (const route of ['archive', 'unarchive']) {
      const anonymous = await server.inject({
        method: 'POST',
        url: `/v1/projects/${projectId}/${route}`,
      });
      expect(anonymous.statusCode).toBe(401);
      const invalid = await server.inject({
        method: 'POST',
        url: `/v1/projects/not-a-project/${route}`,
        headers,
      });
      expect(invalid.statusCode).toBe(404);
    }
  });

  it('refuses every selling write in an archived project with project_archived', async () => {
    const store = offers();
    store.saveOfferOptions =
      vi.fn<NonNullable<OfferStore['saveOfferOptions']>>();
    store.createProjectService =
      vi.fn<NonNullable<OfferStore['createProjectService']>>();
    store.updateProjectService =
      vi.fn<NonNullable<OfferStore['updateProjectService']>>();
    store.removeProjectService =
      vi.fn<NonNullable<OfferStore['removeProjectService']>>();
    vi.mocked(store.findProject).mockResolvedValue({
      ...project,
      status: 'archived',
    });
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };
    const itemId = '22222222-2222-4222-8222-222222222222';
    const serviceId = '33333333-3333-4333-8333-333333333333';
    const planRequest = {
      project_id: projectId,
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
    };

    const requests = [
      {
        method: 'PUT' as const,
        url: `/v1/projects/${projectId}/config/live`,
        payload: {
          service_url: 'https://creator.example/api',
          payment_paths: ['provider_checkout'],
          checkout_url: 'https://creator.example/checkout',
          params: {},
        },
      },
      {
        method: 'PUT' as const,
        url: `/v1/projects/${projectId}/offer-options`,
        payload: {
          currencies: ['USD'],
          quota_units: ['credits'],
          validity_presets: [2_592_000],
          operation_names: ['generate'],
        },
      },
      {
        method: 'POST' as const,
        url: '/v1/services',
        payload: {
          project_id: projectId,
          name: 'Credit lookup',
          path: '/use',
        },
      },
      {
        method: 'PUT' as const,
        url: `/v1/services/${serviceId}`,
        payload: {
          project_id: projectId,
          name: 'Credit lookup',
          path: '/use',
        },
      },
      {
        method: 'DELETE' as const,
        url: `/v1/services/${serviceId}?project_id=${projectId}`,
      },
      {
        method: 'POST' as const,
        url: '/v1/plans',
        payload: { name: 'starter', ...planRequest },
      },
      {
        method: 'POST' as const,
        url: '/v1/plans/starter/versions',
        payload: planRequest,
      },
      {
        method: 'POST' as const,
        url: '/v1/plans/starter/rollback',
        payload: { project_id: projectId, version: 1 },
      },
      {
        method: 'PATCH' as const,
        url: '/v1/plans/starter',
        payload: { project_id: projectId, name: 'growth' },
      },
      {
        method: 'DELETE' as const,
        url: `/v1/plans/starter?project_id=${projectId}`,
      },
      {
        method: 'POST' as const,
        url: '/v1/offers',
        payload: {
          project_id: projectId,
          plan: { name: 'starter', ...planRequest },
          item: {
            slug: 'item-one',
            product_ref: 'product-1',
            service_id: '33333333-3333-4333-8333-333333333333',
            display_metadata: {
              name: 'Starter',
              description: 'A starter item',
              image_url: 'https://creator.example/image.png',
            },
          },
        },
      },
      {
        method: 'POST' as const,
        url: '/v1/items',
        payload: {
          project_id: projectId,
          slug: 'item-one',
          plan_version_id: '55555555-5555-4555-8555-555555555555',
          product_ref: 'product-1',
          service_id: '33333333-3333-4333-8333-333333333333',
          display_metadata: {
            name: 'Starter',
            description: 'A starter item',
            image_url: 'https://creator.example/image.png',
          },
        },
      },
      {
        method: 'PATCH' as const,
        url: `/v1/items/${itemId}`,
        payload: { project_id: projectId, product_ref: 'product-2' },
      },
      {
        method: 'POST' as const,
        url: `/v1/items/${itemId}/publish?project_id=${projectId}`,
      },
    ];
    for (const entry of requests) {
      const response = await server.inject({ ...entry, headers });
      expect(response.statusCode, `${entry.method} ${entry.url}`).toBe(409);
      expect(response.json(), `${entry.method} ${entry.url}`).toMatchObject({
        code: 'project_archived',
        message: 'The project is archived.',
      });
    }
    expect(store.saveProjectConfig).not.toHaveBeenCalled();
    expect(store.saveOfferOptions).not.toHaveBeenCalled();
    expect(store.createProjectService).not.toHaveBeenCalled();
    expect(store.updateProjectService).not.toHaveBeenCalled();
    expect(store.removeProjectService).not.toHaveBeenCalled();
    expect(store.createPlan).not.toHaveBeenCalled();
    expect(store.addPlanVersion).not.toHaveBeenCalled();
    expect(store.rollbackPlan).not.toHaveBeenCalled();
    expect(store.renamePlan).not.toHaveBeenCalled();
    expect(store.deletePlan).not.toHaveBeenCalled();
    expect(store.createOffer).not.toHaveBeenCalled();
    expect(store.createItem).not.toHaveBeenCalled();
    expect(store.updateItem).not.toHaveBeenCalled();
    expect(store.publishItem).not.toHaveBeenCalled();
  });

  it('keeps reads working for an archived project', async () => {
    const store = offers();
    const archived = { ...project, status: 'archived' as const };
    vi.mocked(store.findProject).mockResolvedValue(archived);
    vi.mocked(store.listProjects).mockResolvedValue([archived]);
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };
    const query = `?project_id=${projectId}`;

    const projects = await server.inject({
      method: 'GET',
      url: '/v1/projects',
      headers,
    });
    expect(projects.statusCode).toBe(200);
    expect(projects.json()).toEqual([
      expect.objectContaining({ id: projectId, status: 'archived' }),
    ]);

    for (const url of [
      `/v1/projects/${projectId}/offer-options`,
      `/v1/plans${query}`,
      `/v1/items${query}`,
      `/v1/orders${query}`,
      `/v1/claims${query}`,
      `/v1/entitlements${query}`,
      `/v1/audit${query}`,
    ]) {
      const response = await server.inject({
        method: 'GET',
        url,
        headers,
      });
      expect(response.statusCode, url).toBe(200);
    }
  });

  it('saves per-mode config and refuses an invalid checkout URL', async () => {
    const store = offers();
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };
    const live = {
      service_url: 'https://creator.example/api',
      payment_paths: ['direct_sale', 'provider_checkout'],
      checkout_url: 'https://creator.example/checkout',
      params: { tenant: 'acme' },
    };
    const savedLive = {
      ...live,
      payment_paths: ['provider_checkout', 'direct_sale'],
    };
    const accepted = await server.inject({
      method: 'PUT',
      url: `/v1/projects/${projectId}/config/live`,
      headers,
      payload: live,
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({
      id: projectId,
      config: { live: savedLive },
    });
    expect(store.saveProjectConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId,
        mode: 'live',
        config: savedLive,
        audit: expect.objectContaining({ action: 'project_config_saved' }),
      }),
    );

    const sandbox = await server.inject({
      method: 'PUT',
      url: `/v1/projects/${projectId}/config/sandbox`,
      headers,
      payload: {
        service_url: null,
        payment_paths: ['direct_sale'],
        checkout_url: null,
        params: {},
      },
    });
    expect(sandbox.statusCode).toBe(200);
    expect(store.saveProjectConfig).toHaveBeenLastCalledWith(
      expect.objectContaining({
        mode: 'sandbox',
        config: {
          service_url: null,
          payment_paths: ['direct_sale'],
          checkout_url: null,
          params: {},
        },
      }),
    );

    const refused = await server.inject({
      method: 'PUT',
      url: `/v1/projects/${projectId}/config/live`,
      headers,
      payload: {
        service_url: null,
        payment_paths: ['provider_checkout'],
        checkout_url: 'http://creator.example/checkout',
        params: {},
      },
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ code: 'invalid_request' });

    const missingUrl = await server.inject({
      method: 'PUT',
      url: `/v1/projects/${projectId}/config/live`,
      headers,
      payload: {
        service_url: null,
        payment_paths: ['provider_checkout'],
        checkout_url: null,
        params: {},
      },
    });
    expect(missingUrl.statusCode).toBe(400);
    expect(missingUrl.json()).toMatchObject({ code: 'invalid_request' });

    const wrongPath = await server.inject({
      method: 'PUT',
      url: `/v1/projects/${projectId}/config/live`,
      headers,
      payload: {
        service_url: null,
        payment_paths: ['direct_sale'],
        checkout_url: 'https://creator.example/checkout',
        params: {},
      },
    });
    expect(wrongPath.statusCode).toBe(400);
    expect(wrongPath.json()).toMatchObject({ code: 'invalid_request' });

    const badMode = await server.inject({
      method: 'PUT',
      url: `/v1/projects/${projectId}/config/staging`,
      headers,
      payload: live,
    });
    expect(badMode.statusCode).toBe(400);

    vi.mocked(store.findProject).mockResolvedValueOnce(null);
    const missing = await server.inject({
      method: 'PUT',
      url: `/v1/projects/22222222-2222-4222-8222-222222222222/config/live`,
      headers,
      payload: live,
    });
    expect(missing.statusCode).toBe(404);
  });

  it('saves marketplace settings and refuses invalid theme, accent and media links', async () => {
    const store = offers();
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };
    const saved = await server.inject({
      method: 'PUT',
      url: `/v1/projects/${projectId}/marketplace`,
      headers,
      payload: {
        theme: 'exhibit',
        accent: 'sky',
        mark_url: 'https://media.example/mark.png',
        cover_url: null,
        intro_video_url: 'https://media.example/intro.mp4',
        list_layout: 'cards',
        cover_style: 'type',
      },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      id: projectId,
      theme: 'exhibit',
      accent: 'sky',
      mark_url: 'https://media.example/mark.png',
      cover_url: null,
      intro_video_url: 'https://media.example/intro.mp4',
      list_layout: 'cards',
      cover_style: 'type',
    });
    expect(store.saveProjectMarketplace).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId,
        marketplace: {
          theme: 'exhibit',
          accent: 'sky',
          mark_url: 'https://media.example/mark.png',
          cover_url: null,
          intro_video_url: 'https://media.example/intro.mp4',
          list_layout: 'cards',
          cover_style: 'type',
        },
        audit: expect.objectContaining({ action: 'project_marketplace_saved' }),
      }),
    );

    for (const payload of [
      {
        theme: 'slip',
        accent: 'amber',
        mark_url: null,
        cover_url: null,
        intro_video_url: null,
      },
      {
        theme: 'slip',
        accent: 'rust',
        mark_url: 'http://media.example/mark.png',
        cover_url: null,
        intro_video_url: null,
      },
      {
        theme: 'grid',
        accent: 'rust',
        mark_url: null,
        cover_url: null,
        intro_video_url: null,
      },
      {
        theme: 'pillow',
        accent: 'bubblegum',
        list_layout: 'grid',
        mark_url: null,
        cover_url: null,
        intro_video_url: null,
      },
      {
        theme: 'stamp',
        accent: 'tomato',
        cover_style: 'poster',
        mark_url: null,
        cover_url: null,
        intro_video_url: null,
      },
    ]) {
      const refused = await server.inject({
        method: 'PUT',
        url: `/v1/projects/${projectId}/marketplace`,
        headers,
        payload,
      });
      expect(refused.statusCode).toBe(400);
    }

    const anonymous = await server.inject({
      method: 'PUT',
      url: `/v1/projects/${projectId}/marketplace`,
      payload: {
        theme: 'slip',
        accent: 'rust',
        mark_url: null,
        cover_url: null,
        intro_video_url: null,
      },
    });
    expect(anonymous.statusCode).toBe(401);

    vi.mocked(store.findProject).mockResolvedValueOnce(null);
    const missing = await server.inject({
      method: 'PUT',
      url: '/v1/projects/22222222-2222-4222-8222-222222222222/marketplace',
      headers,
      payload: {
        theme: 'slip',
        accent: 'rust',
        mark_url: null,
        cover_url: null,
        intro_video_url: null,
      },
    });
    expect(missing.statusCode).toBe(404);
    expect(store.saveProjectMarketplace).toHaveBeenCalledTimes(1);
  });

  it('defaults omitted marketplace media links to null', async () => {
    const store = offers();
    server = app(store);
    const response = await server.inject({
      method: 'PUT',
      url: `/v1/projects/${projectId}/marketplace`,
      headers: { authorization: 'Bearer creator-token' },
      payload: { theme: 'slip', accent: 'rust' },
    });
    expect(response.statusCode).toBe(200);
    expect(store.saveProjectMarketplace).toHaveBeenCalledWith(
      expect.objectContaining({
        marketplace: {
          theme: 'slip',
          accent: 'rust',
          mark_url: null,
          cover_url: null,
          intro_video_url: null,
          list_layout: null,
          cover_style: null,
        },
      }),
    );
  });

  it('creates the plan version and the item in one offer request', async () => {
    const store = offers();
    server = app(store);
    const response = await server.inject({
      method: 'POST',
      url: '/v1/offers',
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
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
          product_ref: 'product-1',
          service_id: '33333333-3333-4333-8333-333333333333',
          display_metadata: {
            name: 'Starter',
            description: 'A starter item',
            image_url: 'https://creator.example/image.png',
          },
        },
      },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      plan: { name: 'starter', version: 1 },
      item: { slug: 'item-one' },
    });
    expect(store.createOffer).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId,
        name: 'starter',
        item: expect.objectContaining({ slug: 'item-one' }),
        planAudit: expect.objectContaining({ action: 'plan_created' }),
        itemAudit: expect.objectContaining({ action: 'item_created' }),
      }),
    );
  });

  it('refuses a combined offer with no plan name', async () => {
    const store = offers();
    server = app(store);
    const response = await server.inject({
      method: 'POST',
      url: '/v1/offers',
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        plan: {
          price_minor: 500,
          currency: 'USD',
          quota: 100,
          quota_unit: 'credits',
          validity_seconds: 86_400,
        },
        item: {
          slug: 'item-one',
          product_ref: 'product-1',
          service_id: '33333333-3333-4333-8333-333333333333',
          display_metadata: {
            name: 'Starter',
            description: 'A starter item',
            image_url: 'https://creator.example/image.png',
          },
        },
      },
    });
    expect(response.statusCode).toBe(400);
    expect(store.createOffer).not.toHaveBeenCalled();
  });

  it('lists operator requests only for the operator token', async () => {
    const operatorRequests = {
      listRequests: vi.fn(async () => [
        {
          id: 'request-1',
          kind: 'support' as const,
          creator_id: 'creator-1',
          creator_name: 'Willow Labs',
          subject: 'item-one · order-1',
          state: 'paid',
          next_step: 'Confirm fulfilment with the creator service.',
          occurred_at: '2026-12-01T10:00:00.000Z',
        },
      ]),
    };
    server = app(
      offers(),
      'operator-secret',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      operatorRequests,
    );
    const refused = await server.inject({
      method: 'GET',
      url: '/v1/operator/requests',
    });
    expect(refused.statusCode).toBe(401);
    expect(operatorRequests.listRequests).not.toHaveBeenCalled();

    const response = await server.inject({
      method: 'GET',
      url: '/v1/operator/requests',
      headers: { authorization: 'Bearer operator-secret' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      requests: [expect.objectContaining({ id: 'request-1' })],
    });
  });

  it('hides operator routes until an operator token is configured', async () => {
    const store = offers();
    server = app(store);
    const response = await server.inject({
      method: 'POST',
      url: '/v1/operator/creators',
      headers: { authorization: 'Bearer any' },
      payload: { issuer: 'https://issuer.example', subject: 'subject-1' },
    });
    expect(response.statusCode).toBe(404);
    expect(store.provisionCreator).not.toHaveBeenCalled();
  });

  it('requires the operator token to provision a creator', async () => {
    const store = offers();
    server = app(store, 'operator-secret');
    const unauthorized = await server.inject({
      method: 'POST',
      url: '/v1/operator/creators',
      headers: { authorization: 'Bearer creator-token' },
      payload: { issuer: 'https://issuer.example', subject: 'subject-1' },
    });
    expect(unauthorized.statusCode).toBe(401);

    const response = await server.inject({
      method: 'POST',
      url: '/v1/operator/creators',
      headers: { authorization: 'Bearer operator-secret' },
      payload: {
        issuer: 'https://issuer.example',
        subject: 'subject-1',
        email: ' Owner@Example.com ',
      },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      creator_id: 'creator-2',
      user_id: 'user-2',
    });
    expect(typeof response.json().api_token).toBe('string');
    expect(store.provisionCreator).toHaveBeenCalledWith(
      expect.objectContaining({
        issuer: 'https://issuer.example',
        subject: 'subject-1',
        emailKey: 'owner@example.com',
        tokenHash: expect.stringMatching(/^hashed:/),
        actorId: 'operator',
      }),
    );
  });

  it('sets and changes a creator verified email only for the operator', async () => {
    const store = offers();
    server = app(store, 'operator-secret');
    const creatorId = '11111111-1111-1111-1111-111111111111';

    const unauthorized = await server.inject({
      method: 'PUT',
      url: `/v1/operator/creators/${creatorId}/verified-email`,
      headers: { authorization: 'Bearer creator-token' },
      payload: { email: 'owner@example.com' },
    });
    expect(unauthorized.statusCode).toBe(401);

    const invalid = await server.inject({
      method: 'PUT',
      url: `/v1/operator/creators/${creatorId}/verified-email`,
      headers: { authorization: 'Bearer operator-secret' },
      payload: { email: 'not-an-email' },
    });
    expect(invalid.statusCode).toBe(400);

    const set = await server.inject({
      method: 'PUT',
      url: `/v1/operator/creators/${creatorId}/verified-email`,
      headers: { authorization: 'Bearer operator-secret' },
      payload: { email: ' New@Example.com ' },
    });
    expect(set.statusCode).toBe(204);
    expect(store.setCreatorVerifiedEmail).toHaveBeenCalledWith({
      creatorId,
      emailKey: 'new@example.com',
      actorId: 'operator',
      now: expect.any(Date),
    });

    vi.mocked(store.setCreatorVerifiedEmail).mockRejectedValueOnce(
      new CommerceError('not_found', 'creator not found'),
    );
    const missing = await server.inject({
      method: 'PUT',
      url: `/v1/operator/creators/${creatorId}/verified-email`,
      headers: { authorization: 'Bearer operator-secret' },
      payload: { email: 'owner@example.com' },
    });
    expect(missing.statusCode).toBe(404);

    vi.mocked(store.setCreatorVerifiedEmail).mockRejectedValueOnce(
      new CommerceError('conflict', 'verified email is already in use'),
    );
    const conflict = await server.inject({
      method: 'PUT',
      url: `/v1/operator/creators/${creatorId}/verified-email`,
      headers: { authorization: 'Bearer operator-secret' },
      payload: { email: 'owner@example.com' },
    });
    expect(conflict.statusCode).toBe(409);
  });

  it('issues and revokes API tokens only for the operator', async () => {
    const store = offers();
    server = app(store, 'operator-secret');
    const creatorId = '11111111-1111-1111-1111-111111111111';
    const denied = await server.inject({
      method: 'POST',
      url: `/v1/operator/creators/${creatorId}/api-tokens`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(denied.statusCode).toBe(401);

    const issued = await server.inject({
      method: 'POST',
      url: `/v1/operator/creators/${creatorId}/api-tokens`,
      headers: { authorization: 'Bearer operator-secret' },
    });
    expect(issued.statusCode).toBe(201);
    expect(issued.json()).toMatchObject({ token_id: 'key-3' });

    const revoked = await server.inject({
      method: 'DELETE',
      url: `/v1/operator/creators/${creatorId}/api-tokens/22222222-2222-2222-2222-222222222222`,
      headers: { authorization: 'Bearer operator-secret' },
    });
    expect(revoked.statusCode).toBe(204);
  });

  it('revokes an entitlement only for the operator', async () => {
    const revokeEntitlement = vi.fn(async () => ({
      creatorId: 'creator-1',
      revokedAt: new Date('2026-11-11T00:00:00Z'),
    }));
    server = app(offers(), 'operator-secret', emptyReads(), undefined, {
      balance: vi.fn(),
      revokeEntitlement,
    } as unknown as Ledger);
    const entitlementId = '44444444-4444-4444-4444-444444444444';
    const denied = await server.inject({
      method: 'POST',
      url: `/v1/operator/entitlements/${entitlementId}/revoke`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(denied.statusCode).toBe(401);
    expect(revokeEntitlement).not.toHaveBeenCalled();

    const revoked = await server.inject({
      method: 'POST',
      url: `/v1/operator/entitlements/${entitlementId}/revoke`,
      headers: { authorization: 'Bearer operator-secret' },
    });
    expect(revoked.statusCode).toBe(204);
    expect(revokeEntitlement).toHaveBeenCalledWith(
      expect.objectContaining({ entitlementId }),
    );

    const missing = await server.inject({
      method: 'POST',
      url: '/v1/operator/entitlements/not-a-uuid/revoke',
      headers: { authorization: 'Bearer operator-secret' },
    });
    expect(missing.statusCode).toBe(404);
  });
});

describe('creator-api server', () => {
  const order: OrderRecord = {
    id: '33333333-3333-3333-3333-333333333333',
    projectId,
    sellableItemId: 'item-1',
    slug: 'item-one',
    planVersionId: 'plan-1',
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
    id: '44444444-4444-4444-4444-444444444444',
    projectId,
    orderId: order.id,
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
  const claim: ClaimRecord = {
    id: '66666666-6666-4666-8666-666666666666',
    projectId,
    orderId: order.id,
    slug: 'item-one',
    issuedAt: new Date('2026-03-01T00:00:00Z'),
    redeemedAt: new Date('2026-03-02T00:00:00Z'),
    validUntil: new Date('2030-04-01T00:00:00Z'),
    remaining: 34,
    total: 100,
    paymentStatus: 'paid',
    fulfillmentStatus: 'fulfilled',
    revokedAt: null,
    source: 'platform_checkout',
    mode: 'live',
    paymentCode: null,
  };

  function reads(records: {
    orders?: OrderRecord[];
    order?: OrderRecord | null;
    entitlements?: EntitlementRecord[];
    connections?: ConnectionsRecord;
    audit?: AuditEntryRecord[];
    alerts?: AlertRecord[];
    claims?: ClaimRecord[];
    claimCode?: ClaimCodeRecord | null;
  }): CreatorReadStore {
    return {
      findCreatorForSubject: vi.fn<CreatorReadStore['findCreatorForSubject']>(
        async () => 'creator-1',
      ),
      resolveCreatorForVerifiedIdentity: vi.fn<
        CreatorReadStore['resolveCreatorForVerifiedIdentity']
      >(async () => 'creator-1'),
      listOrders: vi.fn<CreatorReadStore['listOrders']>(
        async () => records.orders ?? [],
      ),
      findOrder: vi.fn<CreatorReadStore['findOrder']>(
        async (_creatorId, _projectId, id) =>
          records.order?.id === id ? records.order : null,
      ),
      listEntitlements: vi.fn<CreatorReadStore['listEntitlements']>(
        async () => records.entitlements ?? [],
      ),
      listConnections: vi.fn<CreatorReadStore['listConnections']>(
        async () =>
          records.connections ?? {
            displayName: null,
            creatorConnections: [],
          },
      ),
      listAudit: vi.fn<CreatorReadStore['listAudit']>(
        async () => records.audit ?? [],
      ),
      listAlerts: vi.fn<CreatorReadStore['listAlerts']>(
        async () => records.alerts ?? [],
      ),
      listClaims: vi.fn<CreatorReadStore['listClaims']>(
        async () => records.claims ?? [],
      ),
      findClaimCode: vi.fn<CreatorReadStore['findClaimCode']>(
        async (_creatorId, _projectId, id) =>
          records.claimCode?.id === id ? records.claimCode : null,
      ),
      recordClaimReveal: vi.fn<CreatorReadStore['recordClaimReveal']>(
        async () => undefined,
      ),
    };
  }

  it('requires an API token for reads', async () => {
    server = app(offers(), undefined, reads({}));
    for (const url of [
      '/v1/orders',
      '/v1/claims',
      '/v1/entitlements',
      '/v1/entitlements/44444444-4444-4444-4444-444444444444/balance',
      '/v1/connections',
      '/v1/audit',
      '/v1/alerts',
    ]) {
      const response = await server.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(401);
    }
    const reveal = await server.inject({
      method: 'POST',
      url: '/v1/claims/66666666-6666-4666-8666-666666666666/reveal',
    });
    expect(reveal.statusCode).toBe(401);
  });

  it('lists orders with a bounded limit', async () => {
    const store = reads({ orders: [order] });
    server = app(offers(), undefined, store);
    const response = await server.inject({
      method: 'GET',
      url: `/v1/orders?limit=10&project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      expect.objectContaining({
        id: order.id,
        payment_status: 'paid',
        fulfillment_status: 'fulfilled',
        price_minor: 500,
        quota_unit: 'credits',
        created_at: '2026-03-01T00:00:00.000Z',
      }),
    ]);
    expect(store.listOrders).toHaveBeenCalledWith('creator-1', projectId, 10);

    const invalid = await server.inject({
      method: 'GET',
      url: `/v1/orders?limit=0&project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(invalid.statusCode).toBe(400);
  });

  it('returns one order and hides another tenant order', async () => {
    const store = reads({ order });
    server = app(offers(), undefined, store);
    const response = await server.inject({
      method: 'GET',
      url: `/v1/orders/${order.id}?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      id: order.id,
      slug: 'item-one',
      display_metadata: { name: 'Starter' },
    });

    const missing = await server.inject({
      method: 'GET',
      url: `/v1/orders/55555555-5555-5555-5555-555555555555?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(missing.statusCode).toBe(404);
    const malformed = await server.inject({
      method: 'GET',
      url: '/v1/orders/not-a-uuid',
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(malformed.statusCode).toBe(404);
  });

  it('lists claims with state and budget, never the code, and hides another tenant claim', async () => {
    const store = reads({
      claims: [
        claim,
        {
          ...claim,
          id: '77777777-7777-4777-8777-777777777777',
          redeemedAt: null,
          validUntil: null,
          remaining: null,
          total: null,
        },
      ],
    });
    server = app(offers(), undefined, store);
    const response = await server.inject({
      method: 'GET',
      url: `/v1/claims?limit=10&project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toEqual([
      {
        id: claim.id,
        project_id: projectId,
        order_id: order.id,
        slug: 'item-one',
        issued_at: '2026-03-01T00:00:00.000Z',
        redeemed_at: '2026-03-02T00:00:00.000Z',
        valid_until: '2030-04-01T00:00:00.000Z',
        remaining: 34,
        total: 100,
        state: 'redeemed',
        mode: 'live',
      },
      expect.objectContaining({
        id: '77777777-7777-4777-8777-777777777777',
        state: 'issued',
        remaining: null,
        total: null,
      }),
    ]);
    expect(JSON.stringify(body)).not.toContain('HB-9F2C');
    expect(JSON.stringify(body)).not.toContain('ciphertext');
    expect(store.listClaims).toHaveBeenCalledWith('creator-1', projectId, 10);

    // The same id in another tenant is not found, never revealed.
    const hidden = await server.inject({
      method: 'POST',
      url: `/v1/claims/${claim.id}/reveal?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(hidden.statusCode).toBe(404);
    expect(store.recordClaimReveal).not.toHaveBeenCalled();
  });

  it('reveals the code once, writes one audit row, and the list never contains it', async () => {
    const store = reads({
      claims: [claim],
      claimCode: {
        id: claim.id,
        ciphertext: claimEncryption.encrypt('HB-9F2C-4471'),
      },
    });
    server = app(offers(), undefined, store);
    const response = await server.inject({
      method: 'POST',
      url: `/v1/claims/${claim.id}/reveal?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({
      id: claim.id,
      claim_code: 'HB-9F2C-4471',
    });
    expect(store.recordClaimReveal).toHaveBeenCalledTimes(1);
    expect(store.recordClaimReveal).toHaveBeenCalledWith(
      'creator-1',
      projectId,
      claim.id,
      'creator-1',
      expect.any(Date),
    );

    const list = await server.inject({
      method: 'GET',
      url: `/v1/claims?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(JSON.stringify(list.json())).not.toContain('HB-9F2C-4471');

    const malformed = await server.inject({
      method: 'POST',
      url: '/v1/claims/not-a-uuid/reveal',
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(malformed.statusCode).toBe(404);
  });

  it('lists entitlements for the creator', async () => {
    const store = reads({ entitlements: [entitlement] });
    server = app(offers(), undefined, store);
    const response = await server.inject({
      method: 'GET',
      url: `/v1/entitlements?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      {
        id: entitlement.id,
        project_id: projectId,
        order_id: order.id,
        plan_version_id: 'plan-1',
        quota: 100,
        expires_at: '2030-04-01T00:00:00.000Z',
        revoked_at: null,
        created_at: '2026-03-01T00:00:00.000Z',
        slug: 'item-one',
        buyer_ref: 'buyer ••••9f2c1a2b',
        used: 34,
        held: 6,
        remaining: 60,
        state: 'active',
      },
    ]);
    expect(store.listEntitlements).toHaveBeenCalledWith(
      'creator-1',
      projectId,
      50,
    );
  });

  it('reads an entitlement balance for the tenant', async () => {
    const balance = vi.fn(async () => ({
      remaining: 7,
      held: 5,
      state: 'active' as const,
    }));
    server = app(offers(), undefined, reads({}), undefined, {
      balance,
    } as unknown as Ledger);
    const entitlementId = '44444444-4444-4444-4444-444444444444';
    const response = await server.inject({
      method: 'GET',
      url: `/v1/entitlements/${entitlementId}/balance?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ remaining: 7, held: 5, state: 'active' });
    expect(balance).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        entitlementId,
        projectId,
        now: expect.any(Date),
      }),
    );

    const malformed = await server.inject({
      method: 'GET',
      url: '/v1/entitlements/not-a-uuid/balance',
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(malformed.statusCode).toBe(404);
    expect(balance).toHaveBeenCalledTimes(1);
  });

  it('hides another tenant entitlement as not found', async () => {
    const balance = vi.fn(async () => {
      throw new LedgerError('not_found', 'entitlement not found');
    });
    server = app(offers(), undefined, reads({}), undefined, {
      balance,
    } as unknown as Ledger);
    const response = await server.inject({
      method: 'GET',
      url: `/v1/entitlements/44444444-4444-4444-4444-444444444444/balance?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      code: 'not_found',
      message: 'entitlement not found',
      request_id: expect.any(String),
    });
  });

  it('lists the creator connections without credentials', async () => {
    const store = reads({
      connections: {
        displayName: null,
        creatorConnections: [
          {
            id: 'creator-connection-1',
            projectId,
            endpointUrl: 'https://creator.example/api',
            createdAt: new Date('2026-02-01T00:00:00Z'),
            updatedAt: new Date('2026-02-01T00:00:00Z'),
          },
        ],
      },
    });
    server = app(offers(), undefined, store);
    const response = await server.inject({
      method: 'GET',
      url: `/v1/connections?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      display_name: null,
      creator_connections: [
        {
          id: 'creator-connection-1',
          project_id: projectId,
          endpoint_url: 'https://creator.example/api',
          created_at: '2026-02-01T00:00:00.000Z',
          updated_at: '2026-02-01T00:00:00.000Z',
        },
      ],
    });
    expect(store.listConnections).toHaveBeenCalledWith('creator-1', projectId);
  });

  it('generates a service secret on create and never returns it again', async () => {
    const connections = inMemoryConnections();
    const probeEndpoint = vi.fn(async () => {});
    server = creatorServer(connections, { probeEndpoint });
    const saved = await server.inject({
      method: 'POST',
      url: '/v1/connections',
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        endpoint_url: 'https://creator.example/api',
      },
    });
    expect(saved.statusCode).toBe(201);
    const { connection_id, service_secret } = saved.json() as {
      connection_id: string;
      service_secret: string;
    };
    expect(connection_id).toBeTruthy();
    expect(service_secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(probeEndpoint).toHaveBeenCalledWith({
      endpointUrl: 'https://creator.example/api',
      bearerToken: service_secret,
      mode: 'live',
      params: {},
      serviceUrl: null,
      runId: undefined,
    });

    // The row is there for the tenant, with the generated secret stored.
    const stored = await connections.forCreatorEndpoint(
      'creator-1',
      projectId,
      connection_id,
    );
    expect(stored).toEqual({
      endpointUrl: 'https://creator.example/api',
      serviceSecret: service_secret,
    });

    // Reads offer the host only; the service secret never comes back.
    server = app(
      offers(),
      undefined,
      reads({
        connections: {
          displayName: null,
          creatorConnections: [
            {
              id: connection_id,
              projectId,
              endpointUrl: 'https://creator.example/api',
              createdAt: new Date('2026-02-01T00:00:00Z'),
              updatedAt: new Date('2026-02-01T00:00:00Z'),
            },
          ],
        },
      }),
    );
    const listed = await server.inject({
      method: 'GET',
      url: `/v1/connections?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(listed.statusCode).toBe(200);
    expect(JSON.stringify(listed.json())).toContain(
      'https://creator.example/api',
    );
    expect(JSON.stringify(listed.json())).not.toContain(service_secret);
    expect(JSON.stringify(listed.json())).not.toContain('service_secret');
  });

  it('replaces the endpoint URL and keeps the stored service secret', async () => {
    const connections = inMemoryConnections();
    const existing = await connections.provisionCreator({
      creatorId: 'creator-1',
      projectId,
      endpointUrl: 'https://old.example/api',
      bearerToken: 'old-secret',
      actorId: 'operator-1',
    });
    const probeEndpoint = vi.fn(async () => {});
    server = creatorServer(connections, { probeEndpoint });
    const replaced = await server.inject({
      method: 'PUT',
      url: `/v1/connections/${existing}`,
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        endpoint_url: 'https://new.example/api',
      },
    });
    expect(replaced.statusCode).toBe(200);
    expect(replaced.json()).toEqual({ connection_id: existing });
    expect(probeEndpoint).toHaveBeenCalledWith({
      endpointUrl: 'https://new.example/api',
      bearerToken: 'old-secret',
      mode: 'live',
      params: {},
      serviceUrl: null,
      runId: undefined,
    });
    await expect(
      connections.forCreatorEndpoint('creator-1', projectId, existing),
    ).resolves.toEqual({
      endpointUrl: 'https://new.example/api',
      serviceSecret: 'old-secret',
    });
  });

  it('regenerates the service secret in place without a probe', async () => {
    const connections = inMemoryConnections();
    const existing = await connections.provisionCreator({
      creatorId: 'creator-1',
      projectId,
      endpointUrl: 'https://creator.example/api',
      bearerToken: 'old-secret',
      actorId: 'operator-1',
    });
    const probeEndpoint = vi.fn(async (): Promise<void> => {
      throw new Error('creator request timed out');
    });
    server = creatorServer(connections, { probeEndpoint });
    const rotated = await server.inject({
      method: 'POST',
      url: `/v1/connections/${existing}/secret?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(rotated.statusCode).toBe(200);
    const body = rotated.json() as {
      connection_id: string;
      service_secret: string;
    };
    expect(body.connection_id).toBe(existing);
    expect(body.service_secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(body.service_secret).not.toBe('old-secret');
    expect(probeEndpoint).not.toHaveBeenCalled();

    await expect(
      connections.forCreatorEndpoint('creator-1', projectId, existing),
    ).resolves.toEqual({
      endpointUrl: 'https://creator.example/api',
      serviceSecret: body.service_secret,
    });

    // The next test sends only the new service secret.
    const testEndpoint = vi.fn(async () => ({
      availability: { outcome: 'answered' as const, body: { available: true } },
      checkoutUrls: [],
    }));
    server = creatorServer(connections, { testEndpoint });
    const reachable = await server.inject({
      method: 'POST',
      url: `/v1/connections/${existing}/test?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(reachable.statusCode).toBe(200);
    expect(testEndpoint).toHaveBeenCalledWith({
      endpointUrl: 'https://creator.example/api',
      bearerToken: body.service_secret,
      creatorId: 'creator-1',
      mode: 'live',
      params: {},
      serviceUrl: null,
      checkoutUrls: [],
      runId: undefined,
    });
  });

  it('answers 404 when regenerating an unknown or foreign endpoint', async () => {
    const connections = inMemoryConnections();
    const foreign = await connections.provisionCreator({
      creatorId: 'creator-2',
      projectId,
      endpointUrl: 'https://other.example/api',
      bearerToken: 'other-secret',
      actorId: 'operator-1',
    });
    const probeEndpoint = vi.fn(async () => {});
    server = creatorServer(connections, { probeEndpoint });
    for (const id of [
      foreign,
      '00000000-0000-4000-8000-000000000999',
      'not-a-uuid',
    ]) {
      const response = await server.inject({
        method: 'POST',
        url: `/v1/connections/${id}/secret?project_id=${projectId}`,
        headers: { authorization: 'Bearer creator-token' },
      });
      expect(response.statusCode).toBe(404);
    }
    expect(probeEndpoint).not.toHaveBeenCalled();
    await expect(
      connections.forCreatorEndpoint('creator-2', projectId, foreign),
    ).resolves.toEqual({
      endpointUrl: 'https://other.example/api',
      serviceSecret: 'other-secret',
    });
  });

  it('tests a stored creator endpoint with its stored secret and reports every check', async () => {
    const connections = inMemoryConnections();
    const connectionId = await connections.provisionCreator({
      creatorId: 'creator-1',
      projectId,
      endpointUrl: 'https://creator.example/api',
      bearerToken: 'token-1',
      actorId: 'operator-1',
    });
    const scoped: ConnectionStore = {
      ...connections,
      async projectContext() {
        return {
          mode: 'sandbox' as const,
          params: { tier: 'pro' },
          serviceUrl: null,
          checkoutUrls: [
            {
              mode: 'sandbox' as const,
              url: 'https://pay.example/sandbox',
              params: { tier: 'sandbox' },
            },
            {
              mode: 'live' as const,
              url: 'https://pay.example/live',
              params: { tier: 'live' },
            },
          ],
        };
      },
    };
    const testEndpoint = vi.fn(async () => ({
      availability: {
        outcome: 'answered' as const,
        body: { available: false, reason: 'sold out' },
      },
      checkoutUrls: [
        { outcome: 'answered' as const, status: 200 },
        { outcome: 'answered' as const, status: 404 },
      ],
    }));
    server = creatorServer(
      scoped,
      { testEndpoint },
      { platformBaseUrl: 'https://hub.example' },
    );

    const response = await server.inject({
      method: 'POST',
      url: `/v1/connections/${connectionId}/test?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      checks: [
        {
          kind: 'availability',
          mode: 'sandbox',
          passed: false,
          outcome: 'unavailable',
          message: 'The service answered unavailable: sold out',
          diagnosis:
            'The endpoint is reachable. The offer is not on sale: sold out',
          reason: 'sold out',
        },
        {
          kind: 'checkout',
          mode: 'sandbox',
          passed: true,
          outcome: 'answered',
          status: 200,
          message:
            'The sandbox checkout page accepted the handoff parameters and opened checkout for a test order.',
        },
        {
          kind: 'checkout',
          mode: 'live',
          passed: false,
          outcome: 'wrong_status',
          status: 404,
          message: 'The live checkout URL returned status 404.',
          diagnosis:
            "No checkout page exists at this URL. Check the checkout URL in the project's mode settings.",
        },
      ],
    });
    expect(testEndpoint).toHaveBeenCalledWith({
      endpointUrl: 'https://creator.example/api',
      bearerToken: 'token-1',
      creatorId: 'creator-1',
      mode: 'sandbox',
      params: { tier: 'pro' },
      serviceUrl: null,
      checkoutUrls: [
        {
          mode: 'sandbox',
          url: 'https://pay.example/sandbox',
          params: { tier: 'sandbox' },
        },
        {
          mode: 'live',
          url: 'https://pay.example/live',
          params: { tier: 'live' },
        },
      ],
      platformBaseUrl: 'https://hub.example',
      runId: undefined,
    });
    expect(
      await connections.forCreatorEndpoint(
        'creator-1',
        projectId,
        connectionId,
      ),
    ).toEqual({
      endpointUrl: 'https://creator.example/api',
      serviceSecret: 'token-1',
    });
  });

  it('reports a not-answering endpoint as a failed check, not a route error', async () => {
    const connections = inMemoryConnections();
    const connectionId = await connections.provisionCreator({
      creatorId: 'creator-1',
      projectId,
      endpointUrl: 'https://creator.example/api',
      bearerToken: 'token-1',
      actorId: 'operator-1',
    });
    const testEndpoint = vi.fn(async () => ({
      availability: { outcome: 'not_answering' as const },
      checkoutUrls: [],
    }));
    server = creatorServer(connections, { testEndpoint });

    const response = await server.inject({
      method: 'POST',
      url: `/v1/connections/${connectionId}/test?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      checks: [
        {
          kind: 'availability',
          mode: 'live',
          passed: false,
          outcome: 'not_answering',
          message: 'The service is not answering.',
          diagnosis:
            'The service did not answer. Check that it is running and the endpoint URL is correct.',
        },
      ],
    });
  });

  it('answers 404 when testing an unknown or foreign endpoint', async () => {
    const connections = inMemoryConnections();
    const foreign = await connections.provisionCreator({
      creatorId: 'creator-2',
      projectId,
      endpointUrl: 'https://other.example/api',
      bearerToken: 'other-token',
      actorId: 'operator-1',
    });
    const testEndpoint = vi.fn();
    server = creatorServer(connections, { testEndpoint });
    for (const id of [
      foreign,
      '00000000-0000-4000-8000-000000000999',
      'not-a-uuid',
    ]) {
      const response = await server.inject({
        method: 'POST',
        url: `/v1/connections/${id}/test?project_id=${projectId}`,
        headers: { authorization: 'Bearer creator-token' },
      });
      expect(response.statusCode).toBe(404);
    }
    expect(testEndpoint).not.toHaveBeenCalled();
  });

  it('says which build is serving, so a rollout can be proved', async () => {
    server = createServer({
      store: {} as CommerceStore,
      offers: offers(),
      reads: emptyReads(),
      ledger: { balance: vi.fn() } as unknown as Ledger,
      notifications: {
        get: vi.fn(async () => ({ email: null })),
        set: vi.fn(async () => ({ email: null })),
      },
      creator: {
        reserve: vi.fn(),
        confirm: vi.fn(),
        checkAvailability: vi.fn(async () => ({ available: true as const })),
        probeEndpoint: vi.fn(),
        testEndpoint: vi.fn(async () => ({
          availability: { outcome: 'not_answering' as const },
          checkoutUrls: [],
        })),
      } as CreatorService,
      connections: inMemoryConnections(),
      handles: {} as PurchaseHandleSigner,
      encryption: claimEncryption,
      hashToken: (raw) => `hashed:${raw}`,
      build: { version: '0.1.0', commit: 'a'.repeat(40) },
    });
    const response = await server.inject({ method: 'GET', url: '/version' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      version: '0.1.0',
      commit: 'a'.repeat(40),
    });
  });

  it('saves the one display name and clears it when blank', async () => {
    server = creatorServer(inMemoryConnections());
    const saved = await server.inject({
      method: 'PUT',
      url: '/v1/profile',
      headers: { authorization: 'Bearer creator-token' },
      payload: { display_name: ' Acme ' },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toEqual({ display_name: 'Acme' });

    const cleared = await server.inject({
      method: 'PUT',
      url: '/v1/profile',
      headers: { authorization: 'Bearer creator-token' },
      payload: { display_name: '' },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toEqual({ display_name: null });
  });

  it('refuses a save whose endpoint times out and keeps the old one', async () => {
    const connections = inMemoryConnections();
    const existing = await connections.provisionCreator({
      creatorId: 'creator-1',
      projectId,
      endpointUrl: 'https://old.example/api',
      bearerToken: 'old-token',
      actorId: 'operator-1',
    });
    const probeEndpoint = vi.fn(async () => {
      throw new Error('creator request timed out');
    });
    server = creatorServer(connections, { probeEndpoint });
    const response = await server.inject({
      method: 'PUT',
      url: `/v1/connections/${existing}?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        endpoint_url: 'https://new.example/api',
      },
    });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ code: 'endpoint_unreachable' });
    // One read, no retry loop, and the stored row still serves the items.
    expect(probeEndpoint).toHaveBeenCalledTimes(1);
    await expect(
      connections.forCreatorEndpoint('creator-1', projectId, existing),
    ).resolves.toEqual({
      endpointUrl: 'https://old.example/api',
      serviceSecret: 'old-token',
    });
  });

  it('refuses a save whose endpoint rejects the service secret and keeps the old one', async () => {
    for (const status of [401, 403]) {
      const connections = inMemoryConnections();
      const existing = await connections.provisionCreator({
        creatorId: 'creator-1',
        projectId,
        endpointUrl: 'https://old.example/api',
        bearerToken: 'old-token',
        actorId: 'operator-1',
      });
      const probeEndpoint = vi.fn(async () => {
        throw new CreatorRequestError(
          'http_status',
          'creator endpoint rejected the service secret',
          status,
        );
      });
      server = creatorServer(connections, { probeEndpoint });
      const response = await server.inject({
        method: 'PUT',
        url: `/v1/connections/${existing}?project_id=${projectId}`,
        headers: { authorization: 'Bearer creator-token' },
        payload: {
          project_id: projectId,
          endpoint_url: 'https://new.example/api',
        },
      });
      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({
        code: 'service_secret_rejected',
        message: 'service secret rejected',
      });
      expect(probeEndpoint).toHaveBeenCalledTimes(1);
      await expect(
        connections.forCreatorEndpoint('creator-1', projectId, existing),
      ).resolves.toEqual({
        endpointUrl: 'https://old.example/api',
        serviceSecret: 'old-token',
      });
    }
  });

  it("hides another tenant's endpoint from read, save and remove", async () => {
    const connections = inMemoryConnections();
    const foreign = await connections.provisionCreator({
      creatorId: 'creator-2',
      projectId,
      endpointUrl: 'https://other.example/api',
      bearerToken: 'other-token',
      actorId: 'operator-1',
    });
    server = creatorServer(connections);

    // The lookup carries the tenant, so another creator's id is not found
    // rather than forbidden: it must not confirm the row exists.
    const replace = await server.inject({
      method: 'PUT',
      url: `/v1/connections/${foreign}?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        endpoint_url: 'https://mine.example/api',
      },
    });
    expect(replace.statusCode).toBe(404);
    const remove = await server.inject({
      method: 'DELETE',
      url: `/v1/connections/${foreign}?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(remove.statusCode).toBe(404);
    await expect(
      connections.forCreatorEndpoint('creator-2', projectId, foreign),
    ).resolves.toEqual({
      endpointUrl: 'https://other.example/api',
      serviceSecret: 'other-token',
    });

    // And the read is scoped by the store, not by the response shape.
    server = app(
      offers(),
      undefined,
      reads({
        connections: {
          displayName: null,
          creatorConnections: [],
        },
      }),
    );
    const listed = await server.inject({
      method: 'GET',
      url: `/v1/connections?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(listed.statusCode).toBe(200);
    expect(JSON.stringify(listed.json())).not.toContain('other.example');
  });

  it('serves the platform offer-option template for a project without its own', async () => {
    server = app(offers());
    const response = await server.inject({
      method: 'GET',
      url: `/v1/projects/${projectId}/offer-options`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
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

  it('lists, creates, updates and removes project services', async () => {
    const store = offers();
    const serviceId = '33333333-3333-4333-8333-333333333333';
    const createdAt = new Date('2026-01-01T00:00:00Z');
    const service = {
      id: serviceId,
      projectId,
      name: 'Credit lookup',
      path: '/use',
      normalizedPath: '/use',
      linkedOffers: 2,
      createdAt,
      updatedAt: createdAt,
    };
    store.listProjectServices = vi.fn<
      NonNullable<OfferStore['listProjectServices']>
    >(async () => [service]);
    store.createProjectService = vi.fn<
      NonNullable<OfferStore['createProjectService']>
    >(async ({ name, path, normalizedPath }) => ({
      ...service,
      name,
      path,
      normalizedPath,
      linkedOffers: 0,
    }));
    store.updateProjectService = vi.fn<
      NonNullable<OfferStore['updateProjectService']>
    >(async ({ name, path, normalizedPath }) => ({
      ...service,
      name,
      path,
      normalizedPath,
    }));
    store.removeProjectService = vi.fn<
      NonNullable<OfferStore['removeProjectService']>
    >(async () => ({
      ...service,
    }));
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };

    const listed = await server.inject({
      method: 'GET',
      url: `/v1/services?project_id=${projectId}`,
      headers,
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual([
      {
        id: serviceId,
        project_id: projectId,
        name: 'Credit lookup',
        path: '/use',
        normalized_path: '/use',
        service_url: 'https://creator.example/use',
        linked_offers: 2,
        created_at: createdAt.toISOString(),
        updated_at: createdAt.toISOString(),
      },
    ]);

    const created = await server.inject({
      method: 'POST',
      url: '/v1/services',
      headers,
      payload: {
        project_id: projectId,
        name: 'Credit lookup',
        path: '/use',
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      id: serviceId,
      project_id: projectId,
      name: 'Credit lookup',
      path: '/use',
      normalized_path: '/use',
      service_url: 'https://creator.example/use',
      linked_offers: 0,
    });
    expect(store.createProjectService).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId,
        name: 'Credit lookup',
        path: '/use',
        normalizedPath: '/use',
      }),
    );

    const updated = await server.inject({
      method: 'PUT',
      url: `/v1/services/${serviceId}`,
      headers,
      payload: {
        project_id: projectId,
        name: 'Lookup',
        path: '/lookup',
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      id: serviceId,
      name: 'Lookup',
      path: '/lookup',
      normalized_path: '/lookup',
      service_url: 'https://creator.example/lookup',
    });
    expect(store.updateProjectService).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId,
        serviceId,
        name: 'Lookup',
        path: '/lookup',
        normalizedPath: '/lookup',
      }),
    );

    const removed = await server.inject({
      method: 'DELETE',
      url: `/v1/services/${serviceId}?project_id=${projectId}`,
      headers,
    });
    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toEqual({ id: serviceId });
    expect(store.removeProjectService).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId,
        serviceId,
      }),
    );
  });

  it('validates project service requests and maps route errors', async () => {
    const store = offers();
    const serviceId = '33333333-3333-4333-8333-333333333333';
    store.createProjectService =
      vi.fn<NonNullable<OfferStore['createProjectService']>>();
    store.updateProjectService = vi.fn<
      NonNullable<OfferStore['updateProjectService']>
    >(async () => null);
    store.removeProjectService = vi.fn<
      NonNullable<OfferStore['removeProjectService']>
    >(async () => null);
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };

    const anonymous = await server.inject({
      method: 'GET',
      url: `/v1/services?project_id=${projectId}`,
    });
    expect(anonymous.statusCode).toBe(401);

    for (const path of [
      'http://creator.example/use',
      'use',
      '//evil.example/use',
      '/use with space',
      '/use#fragment',
      '/\\evil.example/use',
    ]) {
      const badPath = await server.inject({
        method: 'POST',
        url: '/v1/services',
        headers,
        payload: {
          project_id: projectId,
          name: 'Credit lookup',
          path,
        },
      });
      expect(badPath.statusCode, path).toBe(400);
    }

    const fullUrl = await server.inject({
      method: 'POST',
      url: '/v1/services',
      headers,
      payload: {
        project_id: projectId,
        name: 'Credit lookup',
        service_url: 'https://creator.example/use',
      },
    });
    expect(fullUrl.statusCode).toBe(400);

    const blankName = await server.inject({
      method: 'POST',
      url: '/v1/services',
      headers,
      payload: {
        project_id: projectId,
        name: '   ',
        path: '/use',
      },
    });
    expect(blankName.statusCode).toBe(400);
    expect(store.createProjectService).not.toHaveBeenCalled();

    vi.mocked(store.findProject).mockResolvedValueOnce(null);
    const unknownProject = await server.inject({
      method: 'POST',
      url: '/v1/services',
      headers,
      payload: {
        project_id: projectId,
        name: 'Credit lookup',
        path: '/use',
      },
    });
    expect(unknownProject.statusCode).toBe(404);

    const badId = await server.inject({
      method: 'PUT',
      url: '/v1/services/not-a-uuid',
      headers,
      payload: {
        project_id: projectId,
        name: 'Credit lookup',
        path: '/use',
      },
    });
    expect(badId.statusCode).toBe(404);

    const missing = await server.inject({
      method: 'PUT',
      url: `/v1/services/${serviceId}`,
      headers,
      payload: {
        project_id: projectId,
        name: 'Credit lookup',
        path: '/use',
      },
    });
    expect(missing.statusCode).toBe(404);

    vi.mocked(store.createProjectService!).mockRejectedValueOnce(
      new CommerceError(
        'conflict',
        'a service with this path already exists in this project',
      ),
    );
    const duplicate = await server.inject({
      method: 'POST',
      url: '/v1/services',
      headers,
      payload: {
        project_id: projectId,
        name: 'Credit lookup',
        path: '/use',
      },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: 'conflict' });
  });

  it('refuses service writes when the project has no Creator endpoint', async () => {
    const store = offers();
    const serviceId = '33333333-3333-4333-8333-333333333333';
    const createdAt = new Date('2026-01-01T00:00:00Z');
    const service = {
      id: serviceId,
      projectId,
      name: 'Credit lookup',
      path: '/use',
      normalizedPath: '/use',
      linkedOffers: 0,
      createdAt,
      updatedAt: createdAt,
    };
    store.listProjectServices = vi.fn<
      NonNullable<OfferStore['listProjectServices']>
    >(async () => [service]);
    store.createProjectService =
      vi.fn<NonNullable<OfferStore['createProjectService']>>();
    store.updateProjectService =
      vi.fn<NonNullable<OfferStore['updateProjectService']>>();
    vi.mocked(store.findCreatorEndpoint!).mockResolvedValue(null);
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };

    const listed = await server.inject({
      method: 'GET',
      url: `/v1/services?project_id=${projectId}`,
      headers,
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual([
      {
        id: serviceId,
        project_id: projectId,
        name: 'Credit lookup',
        path: '/use',
        normalized_path: '/use',
        service_url: null,
        linked_offers: 0,
        created_at: createdAt.toISOString(),
        updated_at: createdAt.toISOString(),
      },
    ]);

    const created = await server.inject({
      method: 'POST',
      url: '/v1/services',
      headers,
      payload: {
        project_id: projectId,
        name: 'Credit lookup',
        path: '/use',
      },
    });
    expect(created.statusCode).toBe(400);
    expect(created.json()).toMatchObject({
      code: 'invalid_request',
      message: 'Set the Creator endpoint URL first.',
    });

    const updated = await server.inject({
      method: 'PUT',
      url: `/v1/services/${serviceId}`,
      headers,
      payload: {
        project_id: projectId,
        name: 'Lookup',
        path: '/lookup',
      },
    });
    expect(updated.statusCode).toBe(400);
    expect(updated.json()).toMatchObject({
      code: 'invalid_request',
      message: 'Set the Creator endpoint URL first.',
    });
    expect(store.createProjectService).not.toHaveBeenCalled();
    expect(store.updateProjectService).not.toHaveBeenCalled();
  });

  it('refuses offer options for a project outside the tenant', async () => {
    const store = offers();
    vi.mocked(store.findProject).mockResolvedValueOnce(null);
    server = app(store);
    const response = await server.inject({
      method: 'GET',
      url: `/v1/projects/${projectId}/offer-options`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(404);
  });

  it('refuses to remove an endpoint an item still names', async () => {
    const connections = inMemoryConnections();
    const existing = await connections.provisionCreator({
      creatorId: 'creator-1',
      projectId,
      endpointUrl: 'https://creator.example/api',
      bearerToken: 'token-1',
      actorId: 'operator-1',
    });
    const held = inMemoryConnections({
      [existing]: ['stg-paid-500', 'stg-pro-2000'],
    });
    await held.provisionCreator({
      creatorId: 'creator-1',
      projectId,
      endpointUrl: 'https://creator.example/api',
      bearerToken: 'token-1',
      actorId: 'operator-1',
    });
    server = creatorServer(held);
    const response = await server.inject({
      method: 'DELETE',
      url: `/v1/connections/${existing}?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'conflict',
      item_slugs: ['stg-paid-500', 'stg-pro-2000'],
    });
    await expect(
      held.forCreatorEndpoint('creator-1', projectId, existing),
    ).resolves.not.toBeNull();
  });

  it('allows the configured dashboard origin with credentials', async () => {
    server = app(
      offers(),
      undefined,
      reads({}),
      undefined,
      undefined,
      'https://dash.example',
    );
    const preflight = await server.inject({
      method: 'OPTIONS',
      url: '/v1/orders',
      headers: {
        origin: 'https://dash.example',
        'access-control-request-method': 'GET',
      },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe(
      'https://dash.example',
    );
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');

    const simple = await server.inject({
      method: 'GET',
      url: '/v1/orders',
      headers: { origin: 'https://dash.example' },
    });
    expect(simple.statusCode).toBe(401);
    expect(simple.headers['access-control-allow-origin']).toBe(
      'https://dash.example',
    );
  });

  it('lists audit history with a bounded limit', async () => {
    const entry: AuditEntryRecord = {
      id: '9',
      projectId,
      actorType: 'creator_service',
      actorId: 'creator-1',
      entityType: 'plan_version',
      entityId: 'plan-1',
      action: 'plan_created',
      before: {},
      after: { name: 'starter' },
      occurredAt: new Date('2026-03-01T00:00:00Z'),
    };
    const store = reads({ audit: [entry] });
    server = app(offers(), undefined, store);
    const response = await server.inject({
      method: 'GET',
      url: `/v1/audit?limit=10&project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      {
        id: '9',
        project_id: projectId,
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
    expect(store.listAudit).toHaveBeenCalledWith('creator-1', projectId, 10);

    const defaulted = await server.inject({
      method: 'GET',
      url: `/v1/audit?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(defaulted.statusCode).toBe(200);
    expect(store.listAudit).toHaveBeenLastCalledWith(
      'creator-1',
      projectId,
      50,
    );

    const invalid = await server.inject({
      method: 'GET',
      url: `/v1/audit?limit=0&project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(invalid.statusCode).toBe(400);
  });
});

describe('API token routes', () => {
  const signer = createPayloadSigner('s'.repeat(32));
  const identity: IdentityProvider = {
    authorizationUrl: vi.fn(async () => 'https://issuer.example/authorize'),
    exchange: vi.fn(async () => ({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      email: 'owner@example.com',
      emailVerified: true,
    })),
  };
  const auth: DashboardAuth = {
    providers: [
      {
        id: 'oidc',
        label: 'OIDC',
        identity,
        loginPath: '/auth/login/oidc',
        callbackPath: '/auth/oidc/callback',
        redirectUri: 'https://api.example/auth/callback',
        defaultLoginPath: '/auth/login',
        defaultCallbackPath: '/auth/callback',
        pendingCookie: 'hb_oidc',
      },
    ],
    signer,
    dashboardUrl: 'https://dash.example/',
  };
  const cookie = `hb_session=${encodeURIComponent(
    signer.sign({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      exp: Date.now() + 60_000,
    }),
  )}`;
  function readStore(): CreatorReadStore {
    return {
      ...emptyReads(),
      findCreatorForSubject: vi.fn<CreatorReadStore['findCreatorForSubject']>(
        async () => 'creator-1',
      ),
    };
  }

  it('lists the signed-in creator’s API tokens without any token value', async () => {
    const store = offers();
    server = app(store, undefined, readStore(), auth);
    const response = await server.inject({
      method: 'GET',
      url: '/v1/api-tokens',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      api_tokens: [
        {
          id: 'key-1',
          created_at: '2026-01-01T00:00:00.000Z',
          revoked_at: null,
        },
      ],
    });
    expect(store.listApiTokens).toHaveBeenCalledWith('creator-1');
  });

  it('issues an API token to the signed-in creator once', async () => {
    const store = offers();
    server = app(store, undefined, readStore(), auth);
    const response = await server.inject({
      method: 'POST',
      url: '/v1/api-tokens',
      headers: { cookie, 'sec-fetch-site': 'same-origin' },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { token_id: string; api_token: string };
    expect(body.token_id).toBe('key-3');
    expect(typeof body.api_token).toBe('string');
    expect(body.api_token.length).toBeGreaterThan(20);
    expect(store.issueApiToken).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        audit: expect.objectContaining({
          actorType: 'creator_service',
          actorId: 'creator-1',
        }),
      }),
    );
  });

  it('revokes only an API token the creator owns', async () => {
    const store = offers();
    server = app(store, undefined, readStore(), auth);
    const revoked = await server.inject({
      method: 'DELETE',
      url: '/v1/api-tokens/22222222-2222-4222-8222-222222222222',
      headers: { cookie, 'sec-fetch-site': 'same-origin' },
    });
    expect(revoked.statusCode).toBe(204);
    expect(store.revokeApiToken).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        tokenId: '22222222-2222-4222-8222-222222222222',
        audit: expect.objectContaining({
          actorType: 'creator_service',
          actorId: 'creator-1',
        }),
      }),
    );

    vi.mocked(store.revokeApiToken).mockResolvedValueOnce(false);
    const unknown = await server.inject({
      method: 'DELETE',
      url: '/v1/api-tokens/33333333-3333-4333-8333-333333333333',
      headers: { cookie, 'sec-fetch-site': 'same-origin' },
    });
    expect(unknown.statusCode).toBe(404);
  });

  it('refuses an API token on API token management', async () => {
    const store = offers();
    server = app(store, undefined, readStore(), auth);
    for (const [method, url] of [
      ['GET', '/v1/api-tokens'],
      ['POST', '/v1/api-tokens'],
      ['DELETE', '/v1/api-tokens/22222222-2222-4222-8222-222222222222'],
    ] as const) {
      const response = await server.inject({
        method,
        url,
        headers: { authorization: 'Bearer creator-token' },
      });
      expect(response.statusCode).toBe(401);
    }
    expect(store.listApiTokens).not.toHaveBeenCalled();
    expect(store.issueApiToken).not.toHaveBeenCalled();
  });

  it('refuses API token management without a session', async () => {
    server = app(offers(), undefined, readStore(), auth);
    const response = await server.inject({
      method: 'GET',
      url: '/v1/api-tokens',
    });
    expect(response.statusCode).toBe(401);
  });
});

describe('dashboard sign-in routes', () => {
  const signer = createPayloadSigner('k'.repeat(32));
  const identity: IdentityProvider = {
    authorizationUrl: vi.fn(
      async () => 'https://issuer.example/authorize?state=generated',
    ),
    exchange: vi.fn(async () => ({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      email: 'owner@example.com',
      emailVerified: true,
    })),
  };
  const auth: DashboardAuth = {
    providers: [
      {
        id: 'oidc',
        label: 'OIDC',
        identity,
        loginPath: '/auth/login/oidc',
        callbackPath: '/auth/oidc/callback',
        redirectUri: 'https://api.example/auth/callback',
        defaultLoginPath: '/auth/login',
        defaultCallbackPath: '/auth/callback',
        pendingCookie: 'hb_oidc',
      },
    ],
    signer,
    dashboardUrl: 'https://dash.example/',
  };

  function readStore(creatorId: string | null = 'creator-1'): CreatorReadStore {
    return {
      ...emptyReads(),
      findCreatorForSubject: vi.fn<CreatorReadStore['findCreatorForSubject']>(
        async () => creatorId,
      ),
      resolveCreatorForVerifiedIdentity: vi.fn<
        CreatorReadStore['resolveCreatorForVerifiedIdentity']
      >(async () => creatorId),
    };
  }

  function pendingLogin(state = 'state-1'): string {
    return signer.sign({
      state,
      nonce: 'nonce-1',
      verifier: 'verifier-1',
      exp: Date.now() + pendingLoginTtlMs,
    });
  }

  function cookies(response: { headers: Record<string, unknown> }): string[] {
    const value = response.headers['set-cookie'];
    if (Array.isArray(value)) return value.map(String);
    return value ? [String(value)] : [];
  }

  function sessionToken(response: {
    headers: Record<string, unknown>;
  }): string {
    const cookie = cookies(response).find((value) =>
      value.startsWith('hb_session='),
    );
    if (!cookie) throw new Error('session cookie missing');
    return decodeURIComponent(
      cookie.split(';')[0]!.slice('hb_session='.length),
    );
  }

  it('starts sign-in and sets a short-lived pending cookie', async () => {
    server = app(offers(), undefined, readStore(), auth);
    const response = await server.inject({ method: 'GET', url: '/auth/login' });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe(
      'https://issuer.example/authorize?state=generated',
    );
    const pending = cookies(response).find((value) =>
      value.startsWith('hb_oidc='),
    );
    expect(pending).toBeDefined();
    expect(pending).toContain('Path=/auth');
    expect(pending).toContain('HttpOnly');
    expect(pending).toContain('SameSite=Lax');
    expect(pending).toContain('Secure');
    expect(pending).toContain('Max-Age=600');
  });

  it('sets a session cookie and redirects to the dashboard', async () => {
    server = app(offers(), undefined, readStore(), auth);
    const response = await server.inject({
      method: 'GET',
      url: '/auth/callback?code=code-1&state=state-1',
      headers: { cookie: `hb_oidc=${encodeURIComponent(pendingLogin())}` },
    });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe('https://dash.example/');
    expect(identity.exchange).toHaveBeenCalledWith({
      code: 'code-1',
      codeVerifier: 'verifier-1',
      nonce: 'nonce-1',
      redirectUri: 'https://api.example/auth/callback',
    });
    const cookie = cookies(response).find((value) =>
      value.startsWith('hb_session='),
    );
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Max-Age=28800');
    expect(
      cookies(response).some((value) => value.startsWith('hb_oidc=;')),
    ).toBe(true);

    const token = sessionToken(response);
    const orders = await server.inject({
      method: 'GET',
      url: `/v1/orders?project_id=${projectId}`,
      headers: { cookie: `hb_session=${encodeURIComponent(token)}` },
    });
    expect(orders.statusCode).toBe(200);
  });

  it('keeps the session cookie to one site when the dashboard shares the host', async () => {
    // The laptop and compose shapes serve the dashboard on the API's own host,
    // so the cookie has no business travelling anywhere else.
    server = app(
      offers(),
      undefined,
      readStore(),
      auth,
      undefined,
      'https://api.example',
    );
    const response = await server.inject({
      method: 'GET',
      url: '/auth/callback?code=code-1&state=state-1',
      headers: {
        host: 'api.example',
        cookie: `hb_oidc=${encodeURIComponent(pendingLogin())}`,
      },
    });
    const cookie = cookies(response).find((value) =>
      value.startsWith('hb_session='),
    );
    expect(cookie).toContain('SameSite=Lax');
  });

  it('lets the session cookie cross sites to a dashboard on another host', async () => {
    // A platform whose domain is a public suffix (onrender.com is) makes the
    // dashboard a different *site*, not just a different origin: a Lax cookie is
    // withheld and every read answers "Not signed in" after a sign-in that
    // actually worked.
    server = app(
      offers(),
      undefined,
      readStore(),
      auth,
      undefined,
      'https://dash.example',
    );
    const response = await server.inject({
      method: 'GET',
      url: '/auth/callback?code=code-1&state=state-1',
      headers: {
        host: 'api.example',
        cookie: `hb_oidc=${encodeURIComponent(pendingLogin())}`,
      },
    });
    const cookie = cookies(response).find((value) =>
      value.startsWith('hb_session='),
    );
    expect(cookie).toContain('SameSite=None');
    expect(cookie).toContain('Secure');

    // Logout has to clear it with the same attribute, or the browser keeps it.
    const out = await server.inject({ method: 'POST', url: '/auth/logout' });
    expect(out.statusCode).toBe(204);
    const cleared = cookies(out).find((value) =>
      value.startsWith('hb_session=;'),
    );
    expect(cleared).toContain('SameSite=None');
  });

  it('records why a sign-in was refused, and never the code', async () => {
    // The route runs at logLevel warn so the authorization code in the query
    // string never reaches a log line. A refusal used to write nothing at all,
    // which read as "the callback never arrived" while it was failing here.
    const lines: string[] = [];
    server = app(
      offers(),
      undefined,
      readStore(),
      auth,
      undefined,
      undefined,
      {},
      {
        logger: {
          level: 'warn',
          stream: {
            write: (line: string) => {
              lines.push(line);
            },
          },
        },
      },
    );
    const response = await server.inject({
      method: 'GET',
      url: '/auth/callback?code=secret-code-1&state=other-state',
      headers: {
        cookie: `hb_oidc=${encodeURIComponent(pendingLogin())}`,
      },
    });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe(
      'https://dash.example/?error=signin_failed',
    );
    const records = lines.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    );
    const refusal = records.filter((record) =>
      String(record.msg ?? '').startsWith('dashboard sign-in refused:'),
    );
    expect(refusal).toHaveLength(1);
    expect(refusal[0]).toMatchObject({ provider: 'oidc' });
    expect(String(refusal[0]?.msg)).toContain(
      'the code exchange or the state check failed',
    );
    expect(lines.join('\n')).not.toContain('secret-code-1');

    // No pending cookie is a different sentence, because it is a different
    // fault: the browser did not carry it, so nothing about the exchange ran.
    lines.length = 0;
    const withoutCookie = await server.inject({
      method: 'GET',
      url: '/auth/callback?code=secret-code-2&state=state-1',
    });
    expect(withoutCookie.headers.location).toBe(
      'https://dash.example/?error=signin_failed',
    );
    const second = lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((record) => String(record.msg ?? '').startsWith('dashboard'));
    expect(String(second[0]?.msg)).toContain(
      'carried no pending sign-in cookie',
    );
  });

  it('sends a failed sign-in back to the dashboard with an error code', async () => {
    server = app(offers(), undefined, readStore(), auth);
    const response = await server.inject({
      method: 'GET',
      url: '/auth/callback?code=code-1&state=other-state',
      headers: { cookie: `hb_oidc=${encodeURIComponent(pendingLogin())}` },
    });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe(
      'https://dash.example/?error=signin_failed',
    );
    expect(
      cookies(response).some((value) => value.startsWith('hb_session=')),
    ).toBe(false);
    expect(
      cookies(response).some((value) => value.startsWith('hb_oidc=;')),
    ).toBe(true);
  });

  it('denies a user without a provisioned creator tenant', async () => {
    server = app(offers(), undefined, readStore(null), auth);
    const response = await server.inject({
      method: 'GET',
      url: '/auth/callback?code=code-1&state=state-1',
      headers: { cookie: `hb_oidc=${encodeURIComponent(pendingLogin())}` },
    });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe(
      'https://dash.example/?error=unprovisioned',
    );
    expect(
      cookies(response).some((value) => value.startsWith('hb_session=')),
    ).toBe(false);
  });

  it('rejects a callback with missing parameters before exchange', async () => {
    server = app(offers(), undefined, readStore(), auth);
    const before = vi.mocked(identity.exchange).mock.calls.length;
    const response = await server.inject({
      method: 'GET',
      url: '/auth/callback',
    });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe(
      'https://dash.example/?error=invalid_request',
    );
    expect(identity.exchange).toHaveBeenCalledTimes(before);
  });

  it('keeps a session created before the cookie rename signed in', async () => {
    server = app(offers(), undefined, readStore(), auth);
    const token = signer.sign({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      exp: Date.now() + 60_000,
    });
    const me = await server.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { cookie: `fm_session=${encodeURIComponent(token)}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({ creator_id: 'creator-1' });
  });

  it('finishes sign-in that started before the rename with the legacy pending cookie', async () => {
    server = app(offers(), undefined, readStore(), auth);
    const response = await server.inject({
      method: 'GET',
      url: '/auth/callback?code=code-1&state=state-1',
      headers: { cookie: `fm_oidc=${encodeURIComponent(pendingLogin())}` },
    });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe('https://dash.example/');
    expect(
      cookies(response).some((value) => value.startsWith('hb_session=')),
    ).toBe(true);
    expect(
      cookies(response).some((value) => value.startsWith('fm_oidc=;')),
    ).toBe(true);
  });

  it('reports the signed-in creator and clears the session on logout', async () => {
    server = app(offers(), undefined, readStore(), auth);
    const token = signer.sign({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      exp: Date.now() + 60_000,
    });
    const cookie = `hb_session=${encodeURIComponent(token)}`;
    const me = await server.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { cookie },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({ creator_id: 'creator-1' });
    const anonymous = await server.inject({
      method: 'GET',
      url: '/auth/me',
    });
    expect(anonymous.statusCode).toBe(401);

    const logout = await server.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: { cookie, 'sec-fetch-site': 'same-origin' },
    });
    expect(logout.statusCode).toBe(204);
    expect(
      cookies(logout).some((value) => value.startsWith('hb_session=;')),
    ).toBe(true);
    expect(
      cookies(logout).some((value) => value.startsWith('fm_session=;')),
    ).toBe(true);
  });

  it('rejects a cookie-authenticated write from another origin', async () => {
    server = app(offers(), undefined, readStore(), auth);
    const token = signer.sign({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      exp: Date.now() + 60_000,
    });
    const cookie = `hb_session=${encodeURIComponent(token)}`;

    const crossSite = await server.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: { cookie, origin: 'https://attacker.example' },
    });
    expect(crossSite.statusCode).toBe(403);

    const sameOrigin = await server.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: { cookie, origin: 'http://dash.test', host: 'dash.test' },
    });
    expect(sameOrigin.statusCode).toBe(204);
  });

  it('leaves the auth routes closed when OIDC is not configured', async () => {
    server = app(offers(), undefined, readStore());
    const response = await server.inject({ method: 'GET', url: '/auth/login' });
    expect(response.statusCode).toBe(404);
  });
});

describe('creator-api server', () => {
  const signer = createPayloadSigner('g'.repeat(32));
  const oidcIdentity: IdentityProvider = {
    authorizationUrl: vi.fn(
      async () => 'https://issuer.example/authorize?state=generated',
    ),
    exchange: vi.fn(async () => ({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      email: 'owner@example.com',
      emailVerified: true,
    })),
  };
  const githubIdentity: IdentityProvider = {
    authorizationUrl: vi.fn(
      async () => 'https://github.com/login/oauth/authorize?state=generated',
    ),
    exchange: vi.fn(async () => ({
      issuer: 'https://github.com',
      subject: '1234567',
      email: 'owner@example.com',
      emailVerified: true,
    })),
  };
  const oidcProvider = {
    id: 'oidc',
    label: 'OIDC',
    identity: oidcIdentity,
    loginPath: '/auth/login/oidc',
    callbackPath: '/auth/oidc/callback',
    redirectUri: 'https://api.example/auth/callback',
    defaultCallbackPath: '/auth/callback',
    pendingCookie: 'hb_oidc',
  };
  const githubProvider = {
    id: 'github',
    label: 'GitHub',
    identity: githubIdentity,
    loginPath: '/auth/login/github',
    callbackPath: '/auth/github/callback',
    redirectUri: 'https://api.example/auth/github/callback',
    pendingCookie: 'hb_github',
  };
  const auth: DashboardAuth = {
    providers: [oidcProvider, githubProvider],
    signer,
    dashboardUrl: 'https://dash.example/',
  };

  beforeEach(() => vi.clearAllMocks());

  function readStore(
    provisioned: readonly {
      issuer: string;
      subject: string;
      email?: string;
      creatorId: string;
    }[],
  ): CreatorReadStore {
    const linked = provisioned.map((entry) => ({ ...entry }));
    return {
      ...emptyReads(),
      resolveCreatorForVerifiedIdentity: vi.fn<
        CreatorReadStore['resolveCreatorForVerifiedIdentity']
      >(async ({ issuer, subject, email }) => {
        const exact = linked.find(
          (entry) => entry.issuer === issuer && entry.subject === subject,
        );
        if (exact) return exact.creatorId;
        const byEmail = linked.find((entry) => entry.email === email);
        if (!byEmail) return null;
        linked.push({ issuer, subject, email, creatorId: byEmail.creatorId });
        return byEmail.creatorId;
      }),
      findCreatorForSubject: vi.fn<CreatorReadStore['findCreatorForSubject']>(
        async (issuer, subject) =>
          linked.find(
            (entry) => entry.issuer === issuer && entry.subject === subject,
          )?.creatorId ?? null,
      ),
    };
  }

  function cookies(response: { headers: Record<string, unknown> }): string[] {
    const value = response.headers['set-cookie'];
    if (Array.isArray(value)) return value.map(String);
    return value ? [String(value)] : [];
  }

  function cookieValue(
    response: { headers: Record<string, unknown> },
    name: string,
  ): string | undefined {
    const cookie = cookies(response).find((value) =>
      value.startsWith(`${name}=`),
    );
    if (!cookie) return undefined;
    return decodeURIComponent(cookie.split(';')[0]!.slice(name.length + 1));
  }

  function pendingState(token: string): string {
    const body = token.slice(0, token.lastIndexOf('.'));
    return (
      JSON.parse(Buffer.from(body, 'base64url').toString()) as {
        state: string;
      }
    ).state;
  }

  it('reports the configured sign-in providers', async () => {
    server = app(offers(), undefined, readStore([]), auth);
    const both = await server.inject({
      method: 'GET',
      url: '/auth/providers',
    });
    expect(both.statusCode).toBe(200);
    expect(both.json()).toEqual({
      providers: [
        { id: 'oidc', label: 'OIDC', login_path: '/auth/login/oidc' },
        { id: 'github', label: 'GitHub', login_path: '/auth/login/github' },
      ],
    });

    // With several providers the default path cannot choose one.
    const defaultValue = await server.inject({
      method: 'GET',
      url: '/auth/login',
    });
    expect(defaultValue.statusCode).toBe(400);
    expect(defaultValue.json()).toMatchObject({
      code: 'invalid_request',
      message: expect.stringContaining('/auth/login/oidc'),
    });
    expect(defaultValue.json().message).toContain('/auth/login/github');
    await server.close();

    server = app(offers(), undefined, readStore([]), {
      providers: [oidcProvider],
      signer,
      dashboardUrl: 'https://dash.example/',
    });
    const oidcOnly = await server.inject({
      method: 'GET',
      url: '/auth/providers',
    });
    expect(oidcOnly.statusCode).toBe(200);
    expect(oidcOnly.json()).toEqual({
      providers: [
        { id: 'oidc', label: 'OIDC', login_path: '/auth/login/oidc' },
      ],
    });
  });

  it('signs a provisioned GitHub identity in and scopes the session to its tenant', async () => {
    const reads = readStore([
      {
        issuer: 'https://github.com',
        subject: '1234567',
        email: 'owner@example.com',
        creatorId: 'creator-github',
      },
      {
        issuer: 'https://issuer.example',
        subject: 'subject-1',
        email: 'owner@example.com',
        creatorId: 'creator-oidc',
      },
    ]);
    server = app(offers(), undefined, reads, auth);

    const login = await server.inject({
      method: 'GET',
      url: '/auth/login/github',
    });
    expect(login.statusCode).toBe(302);
    expect(login.headers.location).toBe(
      'https://github.com/login/oauth/authorize?state=generated',
    );
    const pending = cookieValue(login, 'hb_github');
    expect(pending).toBeDefined();

    const callback = await server.inject({
      method: 'GET',
      url: `/auth/github/callback?code=github-code&state=${encodeURIComponent(pendingState(pending!))}`,
      headers: { cookie: `hb_github=${encodeURIComponent(pending!)}` },
    });
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe('https://dash.example/');
    expect(githubIdentity.exchange).toHaveBeenCalledWith({
      code: 'github-code',
      codeVerifier: expect.any(String),
      nonce: expect.any(String),
      redirectUri: 'https://api.example/auth/github/callback',
    });
    expect(oidcIdentity.exchange).not.toHaveBeenCalled();
    expect(reads.resolveCreatorForVerifiedIdentity).toHaveBeenCalledWith({
      issuer: 'https://github.com',
      subject: '1234567',
      email: 'owner@example.com',
    });

    const token = cookieValue(callback, 'hb_session');
    expect(token).toBeDefined();
    const orders = await server.inject({
      method: 'GET',
      url: `/v1/orders?project_id=${projectId}`,
      headers: { cookie: `hb_session=${encodeURIComponent(token!)}` },
    });
    expect(orders.statusCode).toBe(200);
    expect(reads.listOrders).toHaveBeenCalledWith(
      'creator-github',
      projectId,
      50,
    );

    const me = await server.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { cookie: `hb_session=${encodeURIComponent(token!)}` },
    });
    expect(me.json()).toEqual({ creator_id: 'creator-github' });
  });

  it('signs a second provider in with the same verified email and denies a different email', async () => {
    // The OIDC identity is provisioned; GitHub has no mapping of its own. The
    // verified email reaches the one keyed by it.
    const reads = readStore([
      {
        issuer: 'https://issuer.example',
        subject: 'subject-1',
        email: 'owner@example.com',
        creatorId: 'creator-oidc',
      },
    ]);
    server = app(offers(), undefined, reads, auth);

    const pending = signer.sign({
      state: 'state-1',
      nonce: 'nonce-1',
      verifier: 'verifier-1',
      exp: Date.now() + pendingLoginTtlMs,
    });
    const sameEmail = await server.inject({
      method: 'GET',
      url: '/auth/github/callback?code=github-code&state=state-1',
      headers: { cookie: `hb_github=${encodeURIComponent(pending)}` },
    });
    expect(sameEmail.statusCode).toBe(302);
    expect(sameEmail.headers.location).toBe('https://dash.example/');
    expect(reads.resolveCreatorForVerifiedIdentity).toHaveBeenCalledWith({
      issuer: 'https://github.com',
      subject: '1234567',
      email: 'owner@example.com',
    });
    const token = cookieValue(sameEmail, 'hb_session');
    expect(token).toBeDefined();
    const me = await server.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { cookie: `hb_session=${encodeURIComponent(token!)}` },
    });
    expect(me.json()).toEqual({ creator_id: 'creator-oidc' });

    // A GitHub user with a different verified email reaches no creator.
    vi.mocked(githubIdentity.exchange).mockResolvedValueOnce({
      issuer: 'https://github.com',
      subject: '7654321',
      email: 'other@example.com',
      emailVerified: true,
    });
    const unprovisioned = await server.inject({
      method: 'GET',
      url: '/auth/github/callback?code=github-code&state=state-1',
      headers: { cookie: `hb_github=${encodeURIComponent(pending)}` },
    });
    expect(unprovisioned.statusCode).toBe(302);
    expect(unprovisioned.headers.location).toBe(
      'https://dash.example/?error=unprovisioned',
    );
    expect(
      cookies(unprovisioned).some((value) => value.startsWith('hb_session=')),
    ).toBe(false);
  });

  it('refuses a sign-in whose provider did not verify an email and logs no email', async () => {
    const lines: string[] = [];
    server = app(
      offers(),
      undefined,
      readStore([]),
      auth,
      undefined,
      undefined,
      {},
      {
        logger: {
          level: 'warn',
          stream: {
            write: (line: string) => {
              lines.push(line);
            },
          },
        },
      },
    );
    vi.mocked(oidcIdentity.exchange).mockResolvedValueOnce({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      email: null,
      emailVerified: false,
    });
    const pending = signer.sign({
      state: 'state-1',
      nonce: 'nonce-1',
      verifier: 'verifier-1',
      exp: Date.now() + pendingLoginTtlMs,
    });
    const response = await server.inject({
      method: 'GET',
      url: '/auth/callback?code=code-1&state=state-1',
      headers: { cookie: `hb_oidc=${encodeURIComponent(pending)}` },
    });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe(
      'https://dash.example/?error=email_unverified',
    );
    expect(
      cookies(response).some((value) => value.startsWith('hb_session=')),
    ).toBe(false);

    const records = lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((record) =>
        String(record.msg).includes('did not verify an email address'),
      );
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      provider: 'oidc',
    });
    expect(records[0]).not.toHaveProperty('email');
  });

  it('records the issuer and subject of an unprovisioned sign-in', async () => {
    const lines: string[] = [];
    server = app(
      offers(),
      undefined,
      readStore([]),
      auth,
      undefined,
      undefined,
      {},
      {
        logger: {
          level: 'warn',
          stream: {
            write: (line: string) => {
              lines.push(line);
            },
          },
        },
      },
    );
    const pending = signer.sign({
      state: 'state-1',
      nonce: 'nonce-1',
      verifier: 'verifier-1',
      exp: Date.now() + pendingLoginTtlMs,
    });
    const response = await server.inject({
      method: 'GET',
      url: '/auth/callback?code=code-1&state=state-1',
      headers: { cookie: `hb_oidc=${encodeURIComponent(pending)}` },
    });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe(
      'https://dash.example/?error=unprovisioned',
    );
    expect(
      cookies(response).some((value) => value.startsWith('hb_session=')),
    ).toBe(false);

    const records = lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter(
        (record) =>
          record.msg ===
          'dashboard sign-in refused: the verified identity is not provisioned',
      );
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      provider: 'oidc',
    });
    expect(records[0]).not.toHaveProperty('email');
    expect(records[0]).not.toHaveProperty('token');
  });

  it('leaves the GitHub routes closed when GitHub is not configured', async () => {
    server = app(offers(), undefined, readStore([]), {
      providers: [oidcProvider],
      signer,
      dashboardUrl: 'https://dash.example/',
    });
    const login = await server.inject({
      method: 'GET',
      url: '/auth/login/github',
    });
    expect(login.statusCode).toBe(404);
    const callback = await server.inject({
      method: 'GET',
      url: '/auth/github/callback?code=github-code&state=state-1',
    });
    expect(callback.statusCode).toBe(404);
  });

  const signInEnv = {
    SESSION_KEY: 's'.repeat(32),
    CREATOR_API_PUBLIC_URL: 'https://api.example',
    DASHBOARD_URL: 'https://dash.example/',
    OIDC_ISSUER: 'https://issuer.example',
    OIDC_CLIENT_ID: 'oidc-client',
    OIDC_CLIENT_SECRET: 'oidc-secret',
  };
  const fakeIdentity = (definition: { id: string }): IdentityProvider =>
    definition.id === 'github' ? githubIdentity : oidcIdentity;

  it('offers only the providers whose credentials are complete and refuses the rest', async () => {
    // OIDC is complete; GitHub has only half of its pair.
    const partial = createSignInAuth(
      { ...signInEnv, GITHUB_CLIENT_ID: 'github-client' },
      { createIdentity: fakeIdentity },
    );
    expect(partial.warnings).toHaveLength(1);
    expect(partial.warnings[0]).toMatch(/GitHub sign-in is disabled/);
    expect(partial.warnings[0]).toContain('GITHUB_CLIENT_SECRET');

    server = app(
      offers(),
      undefined,
      readStore([
        {
          issuer: 'https://issuer.example',
          subject: 'subject-1',
          creatorId: 'creator-1',
        },
      ]),
      partial.auth,
    );
    const offered = await server.inject({
      method: 'GET',
      url: '/auth/providers',
    });
    expect(offered.json()).toEqual({
      providers: [
        { id: 'oidc', label: 'OIDC', login_path: '/auth/login/oidc' },
      ],
    });

    // The complete provider is offered and completes a sign-in.
    const login = await server.inject({
      method: 'GET',
      url: '/auth/login/oidc',
    });
    expect(login.statusCode).toBe(302);
    const pending = cookieValue(login, 'hb_oidc');
    expect(pending).toBeDefined();
    const signedIn = await server.inject({
      method: 'GET',
      url: `/auth/oidc/callback?code=code-1&state=${encodeURIComponent(pendingState(pending!))}`,
      headers: { cookie: `hb_oidc=${encodeURIComponent(pending!)}` },
    });
    expect(signedIn.headers.location).toBe('https://dash.example/');
    expect(cookieValue(signedIn, 'hb_session')).toBeDefined();

    // The incomplete provider is absent and both of its routes answer 404.
    for (const url of ['/auth/login/github', '/auth/github/callback']) {
      const refused = await server.inject({ method: 'GET', url });
      expect(refused.statusCode, url).toBe(404);
    }
    await server.close();

    // Zero complete providers leaves sign-in disabled.
    const none = createSignInAuth(
      {
        SESSION_KEY: signInEnv.SESSION_KEY,
        CREATOR_API_PUBLIC_URL: 'https://api.example',
        DASHBOARD_URL: 'https://dash.example/',
      },
      { createIdentity: fakeIdentity },
    );
    expect(none.auth).toBeUndefined();
    server = app(offers(), undefined, readStore([]), none.auth);
    expect(
      (
        await server.inject({
          method: 'GET',
          url: '/auth/providers',
        })
      ).json(),
    ).toEqual({ providers: [] });
    for (const url of ['/auth/login', '/auth/login/oidc', '/auth/me']) {
      const closed = await server.inject({ method: 'GET', url });
      expect(closed.statusCode, url).toBe(404);
    }
  });

  it('signs in the same creator through either provider when the verified email matches', async () => {
    const subject = 'shared-subject';
    const email = 'owner@example.com';
    const issuers: Record<string, string> = {
      oidc: 'https://issuer.example',
      github: 'https://github.com',
    };
    const identities: Record<string, IdentityProvider> = {
      oidc: {
        authorizationUrl: vi.fn(async () => 'https://issuer.example/authorize'),
        exchange: vi.fn(async () => ({
          issuer: issuers.oidc!,
          subject,
          email,
          emailVerified: true,
        })),
      },
      github: {
        authorizationUrl: vi.fn(
          async () => 'https://github.com/login/oauth/authorize',
        ),
        exchange: vi.fn(async () => ({
          issuer: issuers.github!,
          subject,
          email,
          emailVerified: true,
        })),
      },
    };
    const registry = createSignInAuth(
      {
        ...signInEnv,
        GITHUB_CLIENT_ID: 'github-client',
        GITHUB_CLIENT_SECRET: 'github-secret',
      },
      { createIdentity: (definition) => identities[definition.id]! },
    ).auth;
    expect(registry?.providers.map((provider) => provider.id)).toEqual([
      'oidc',
      'github',
    ]);

    // The creator is provisioned once. Either provider reaches it because both
    // report the same verified email, which keys the account.
    const reads = readStore([
      { issuer: issuers.oidc!, subject, email, creatorId: 'creator-oidc' },
    ]);
    server = app(offers(), undefined, reads, registry);

    for (const attempted of registry!.providers) {
      const login = await server.inject({
        method: 'GET',
        url: attempted.loginPath,
      });
      const pending = cookieValue(login, attempted.pendingCookie)!;
      const callback = await server.inject({
        method: 'GET',
        url: `${attempted.callbackPath}?code=code-1&state=${encodeURIComponent(pendingState(pending))}`,
        headers: {
          cookie: `${attempted.pendingCookie}=${encodeURIComponent(pending)}`,
        },
      });
      expect(reads.resolveCreatorForVerifiedIdentity).toHaveBeenCalledWith({
        issuer: issuers[attempted.id]!,
        subject,
        email,
      });
      expect(callback.headers.location).toBe('https://dash.example/');
      const token = cookieValue(callback, 'hb_session');
      expect(token).toBeDefined();
      const me = await server.inject({
        method: 'GET',
        url: '/auth/me',
        headers: {
          cookie: `hb_session=${encodeURIComponent(token!)}`,
        },
      });
      expect(me.json()).toEqual({ creator_id: 'creator-oidc' });
    }
  });

  function connectionServer(
    connections: ConnectionStore,
    creator: CreatorService = {
      reserve: vi.fn(),
      confirm: vi.fn(),
      checkAvailability: vi.fn(async () => ({ available: true as const })),
      probeEndpoint: vi.fn(),
      testEndpoint: vi.fn(async () => ({
        availability: { outcome: 'not_answering' as const },
        checkoutUrls: [],
      })),
    } satisfies CreatorService,
  ): FastifyInstance {
    return createServer({
      store: {} as CommerceStore,
      offers: offers(),
      reads: emptyReads(),
      ledger: { balance: vi.fn() } as unknown as Ledger,
      notifications: {
        get: vi.fn(async () => ({ email: null })),
        set: vi.fn(async () => ({ email: null })),
      },
      creator,
      connections,
      handles: {} as PurchaseHandleSigner,
      encryption: {} as CommerceEncryption,
      hashToken: (raw) => `hashed:${raw}`,
      operatorToken: 'operator-secret',
      creatorEndpoints: noCreatorEndpoints,
    });
  }

  const operatorCreatorId = '11111111-1111-1111-1111-111111111111';

  function operatorHeaders() {
    return { authorization: 'Bearer operator-secret' };
  }

  it('attaches a creator endpoint without SQL', async () => {
    const connections = inMemoryConnections();
    const outbound = vi.fn(async () => ({
      status: 'reserved',
      reservation_id: 'reservation-1',
      expires_at: '2026-11-18T22:00:00.000Z',
    }));
    const creator = createCreatorService(connections, {
      resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
      request: outbound,
    });
    server = connectionServer(connections, creator);

    const endpoint = await server.inject({
      method: 'POST',
      url: `/v1/operator/creators/${operatorCreatorId}/endpoint`,
      headers: operatorHeaders(),
      payload: {
        project_id: projectId,
        url: 'https://creator.example/api',
        bearer_token: 'creator-bearer-fixture',
      },
    });
    expect(endpoint.statusCode).toBe(201);
    expect(endpoint.body).not.toContain('creator-bearer-fixture');
    const creatorConnectionId = endpoint.json().connection_id as string;

    const reservation = await creator.reserve({
      connectionId: creatorConnectionId,
      productRef: 'product-1',
      attemptKey: 'attempt-1',
    });
    expect(reservation).toEqual({
      status: 'reserved',
      reservationId: 'reservation-1',
      expiresAt: new Date('2026-11-18T22:00:00.000Z'),
    });
    const [calledUrl, calledOptions, calledBody] = outbound.mock
      .calls[0] as unknown as [
      URL,
      { headers: Record<string, string> },
      object,
    ];
    expect(String(calledUrl)).toBe(
      'https://creator.example/api/v1/reservations',
    );
    expect(calledOptions.headers.authorization).toBe(
      'Bearer creator-bearer-fixture',
    );
    expect(calledBody).toEqual({
      product_ref: 'product-1',
      attempt_key: 'attempt-1',
      mode: 'live',
      params: {},
    });
  });

  it('refuses an unauthenticated attach, a plaintext endpoint and an unknown creator', async () => {
    const connections = inMemoryConnections();
    server = connectionServer(connections);

    const unauthenticated = await server.inject({
      method: 'POST',
      url: `/v1/operator/creators/${operatorCreatorId}/endpoint`,
      payload: {
        project_id: projectId,
        url: 'https://creator.example/api',
        bearer_token: 'creator-bearer-fixture',
      },
    });
    expect(unauthenticated.statusCode).toBe(401);

    const plaintext = await server.inject({
      method: 'POST',
      url: `/v1/operator/creators/${operatorCreatorId}/endpoint`,
      headers: operatorHeaders(),
      payload: {
        project_id: projectId,
        url: 'http://127.0.0.1:4100/creator',
        bearer_token: 'creator-bearer-fixture',
      },
    });
    expect(plaintext.statusCode).toBe(400);
    expect(plaintext.json()).toEqual({
      code: 'endpoint_not_allowed',
      message:
        'Creator endpoint must be an HTTPS URL with no username or password.',
      request_id: expect.any(String),
    });
    expect(plaintext.body).not.toContain('creator-bearer-fixture');

    const unknownCreator = await server.inject({
      method: 'POST',
      url: '/v1/operator/creators/not-a-uuid/endpoint',
      headers: operatorHeaders(),
      payload: {
        project_id: projectId,
        url: 'https://creator.example/api',
        bearer_token: 'creator-bearer-fixture',
      },
    });
    expect(unknownCreator.statusCode).toBe(404);
  });

  it('records the version a new plan version superseded', async () => {
    const store = offers();
    const next = {
      ...plan,
      id: 'plan-2',
      version: 2,
      priceMinor: 900,
    };
    vi.mocked(store.listPlans).mockResolvedValue([plan]);
    vi.mocked(store.addPlanVersion).mockResolvedValue(next);
    server = app(store);
    const response = await server.inject({
      method: 'POST',
      url: '/v1/plans/starter/versions',
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        price_minor: 900,
        currency: 'USD',
        quota: 100,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: {},
      },
    });
    expect(response.statusCode).toBe(201);
    expect(store.addPlanVersion).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId,
        name: 'starter',
        audit: expect.objectContaining({
          action: 'plan_version_created',
          before: { version: 1, plan_version_id: 'plan-1' },
          after: expect.objectContaining({
            version: 2,
            superseded_version: 1,
            superseded_plan_version_id: 'plan-1',
          }),
        }),
      }),
    );
  });

  it('refuses a rollback to the current version with a named reason', async () => {
    const store = offers();
    const current = {
      ...plan,
      id: 'plan-2',
      version: 2,
    };
    const older = {
      ...plan,
      id: 'plan-1',
      version: 1,
      current: false,
    };
    vi.mocked(store.listPlans).mockResolvedValue([current, older]);
    server = app(store);
    const response = await server.inject({
      method: 'POST',
      url: '/v1/plans/starter/rollback',
      headers: { authorization: 'Bearer creator-token' },
      payload: { project_id: projectId, version: 2 },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      code: 'invalid_request',
      message: 'version is already current',
    });
    expect(store.rollbackPlan).not.toHaveBeenCalled();
  });

  it('renames a plan with a trimmed name, scope and audit record', async () => {
    const store = offers();
    vi.mocked(store.listPlans).mockResolvedValue([plan]);
    vi.mocked(store.renamePlan).mockResolvedValue({
      ...plan,
      name: 'Growth',
    });
    server = app(store);
    const response = await server.inject({
      method: 'PATCH',
      url: '/v1/plans/starter',
      headers: { authorization: 'Bearer creator-token' },
      payload: { project_id: projectId, name: '  Growth  ' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      id: 'plan-1',
      name: 'Growth',
      project_id: projectId,
    });
    expect(store.renamePlan).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      projectId,
      name: 'starter',
      newName: 'Growth',
      now: expect.any(Date),
      audit: expect.objectContaining({
        action: 'plan_renamed',
        entityType: 'plan_version',
        entityId: 'plan-1',
        before: { name: 'starter' },
        after: { name: 'Growth' },
        projectId,
      }),
    });
  });

  it('refuses an invalid, colliding, missing or foreign plan rename', async () => {
    const store = offers();
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };

    const empty = await server.inject({
      method: 'PATCH',
      url: '/v1/plans/starter',
      headers,
      payload: { project_id: projectId, name: '   ' },
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json()).toMatchObject({
      code: 'invalid_request',
      message: 'Plan name is required.',
    });

    const long = await server.inject({
      method: 'PATCH',
      url: '/v1/plans/starter',
      headers,
      payload: { project_id: projectId, name: 'x'.repeat(201) },
    });
    expect(long.statusCode).toBe(400);
    expect(long.json()).toMatchObject({
      code: 'invalid_request',
      message: 'Plan name must be 200 characters or fewer.',
    });

    vi.mocked(store.listPlans).mockResolvedValueOnce([
      plan,
      { ...plan, id: 'plan-2', name: 'growth', version: 1, current: false },
    ]);
    const collision = await server.inject({
      method: 'PATCH',
      url: '/v1/plans/starter',
      headers,
      payload: { project_id: projectId, name: 'growth' },
    });
    expect(collision.statusCode).toBe(409);
    expect(collision.json()).toMatchObject({
      code: 'conflict',
      message: 'a plan named "growth" already exists in this project',
    });

    vi.mocked(store.listPlans).mockResolvedValueOnce([]);
    const missing = await server.inject({
      method: 'PATCH',
      url: '/v1/plans/missing',
      headers,
      payload: { project_id: projectId, name: 'growth' },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({
      code: 'not_found',
      message: 'plan not found',
    });

    vi.mocked(store.findProject).mockResolvedValueOnce(null);
    const foreign = await server.inject({
      method: 'PATCH',
      url: '/v1/plans/starter',
      headers,
      payload: { project_id: projectId, name: 'growth' },
    });
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toMatchObject({
      code: 'not_found',
      message: 'project not found',
    });
    expect(store.renamePlan).not.toHaveBeenCalled();
  });

  it('deletes an unreferenced plan and reports its versions', async () => {
    const store = offers();
    server = app(store);
    const response = await server.inject({
      method: 'DELETE',
      url: `/v1/plans/starter?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ name: 'starter', versions: 1 });
    expect(store.deletePlan).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      projectId,
      name: 'starter',
      now: expect.any(Date),
      audit: expect.objectContaining({
        action: 'plan_deleted',
        entityType: 'plan_version',
        projectId,
      }),
    });
  });

  it('refuses to delete a plan that offers or stored records still reference', async () => {
    const store = offers();
    vi.mocked(store.deletePlan).mockRejectedValueOnce(
      new PlanInUseError(['demo-item', 'second-item']),
    );
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };
    const held = await server.inject({
      method: 'DELETE',
      url: `/v1/plans/starter?project_id=${projectId}`,
      headers,
    });
    expect(held.statusCode).toBe(409);
    expect(held.json()).toMatchObject({
      code: 'conflict',
      message: 'an offer still names this plan: demo-item, second-item',
      item_slugs: ['demo-item', 'second-item'],
    });

    vi.mocked(store.deletePlan).mockRejectedValueOnce(
      new CommerceError(
        'conflict',
        'This plan cannot be deleted because stored records still reference its versions: 1 order.',
      ),
    );
    const referenced = await server.inject({
      method: 'DELETE',
      url: `/v1/plans/starter?project_id=${projectId}`,
      headers,
    });
    expect(referenced.statusCode).toBe(409);
    expect(referenced.json()).toMatchObject({
      code: 'conflict',
      message:
        'This plan cannot be deleted because stored records still reference its versions: 1 order.',
    });

    vi.mocked(store.deletePlan).mockResolvedValueOnce(null);
    const missing = await server.inject({
      method: 'DELETE',
      url: `/v1/plans/missing?project_id=${projectId}`,
      headers,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({
      code: 'not_found',
      message: 'plan not found',
    });
  });
  it("hides another project's and another creator's rows from a project-scoped read", async () => {
    const otherProjectId = '22222222-2222-4222-8222-222222222222';
    const foreignProjectId = '33333333-3333-4333-8333-333333333333';
    const owned = new Map([
      [`creator-1:${projectId}`, project],
      [
        `creator-1:${otherProjectId}`,
        { ...project, id: otherProjectId, name: 'Other' },
      ],
      [
        `creator-2:${foreignProjectId}`,
        { ...project, id: foreignProjectId, name: 'Foreign' },
      ],
    ]);
    const store = offers();
    store.findProject = vi.fn<OfferStore['findProject']>(
      async (creatorId, id) => owned.get(`${creatorId}:${id}`) ?? null,
    );
    const order = (id: string, ownerProjectId: string): OrderRecord => ({
      id,
      projectId: ownerProjectId,
      sellableItemId: 'item-1',
      slug: 'item-one',
      planVersionId: 'plan-1',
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
        description: '',
        image_url: '',
      },
      source: 'platform_checkout',
      mode: 'live',
      paymentCode: null,
      channel: null,
      ticketState: null,
      createdAt: new Date('2026-03-01T00:00:00Z'),
    });
    const rows: { creatorId: string; order: OrderRecord }[] = [
      {
        creatorId: 'creator-1',
        order: order('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', projectId),
      },
      {
        creatorId: 'creator-1',
        order: order('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', otherProjectId),
      },
      {
        creatorId: 'creator-2',
        order: order('cccccccc-cccc-4ccc-8ccc-cccccccccccc', foreignProjectId),
      },
    ];
    const reads: CreatorReadStore = {
      ...emptyReads(),
      listOrders: vi.fn<CreatorReadStore['listOrders']>(
        async (creatorId, id, limit) =>
          rows
            .filter(
              (row) =>
                row.creatorId === creatorId && row.order.projectId === id,
            )
            .slice(0, limit)
            .map((row) => row.order),
      ),
    };
    server = app(store, undefined, reads);

    const mine = await server.inject({
      method: 'GET',
      url: `/v1/orders?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(mine.statusCode).toBe(200);
    expect(mine.json().map((row: { id: string }) => row.id)).toEqual([
      rows[0]!.order.id,
    ]);

    const other = await server.inject({
      method: 'GET',
      url: `/v1/orders?project_id=${otherProjectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(other.statusCode).toBe(200);
    expect(other.json().map((row: { id: string }) => row.id)).toEqual([
      rows[1]!.order.id,
    ]);

    // Another creator's project is not visible even when its id is guessed.
    const foreign = await server.inject({
      method: 'GET',
      url: `/v1/orders?project_id=${foreignProjectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toMatchObject({ code: 'not_found' });
    expect(reads.listOrders).toHaveBeenCalledTimes(2);
  });

  it('serves the item preview to the creator alone and writes nothing', async () => {
    const store = offers();
    const itemId = '22222222-2222-4222-8222-222222222222';
    vi.mocked(store.findItem).mockImplementation(
      async (_creator, _project, id) =>
        id === itemId
          ? {
              id: itemId,
              projectId,
              slug: 'item-one',
              linkId: 'itemLink0001',
              planVersionId: plan.id,
              productRef: 'product-1',
              endpointUrl: 'https://creator.example/api',
              creatorConnectionId: null,
              displayMetadata: {
                name: 'Starter',
                description: 'A starter item',
                image_url: 'https://creator.example/image.png',
              },
              coverUrl: null,
              videoUrl: null,
              galleryUrls: [],
              galleryLayout: null,
              serviceId: null,
              serviceName: null,
              serviceUrl: null,
              withinLiveSlots: true,
              stage: 'published',
              publishedAt: null,
              createdAt: new Date('2026-01-01T00:00:00Z'),
            }
          : null,
    );
    vi.mocked(store.listPlans).mockResolvedValue([plan]);
    server = app(store);

    const response = await server.inject({
      method: 'GET',
      url: `/v1/items/${itemId}/preview?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      slug: 'item-one',
      name: 'Starter',
      description: 'A starter item',
      image_url: 'https://creator.example/image.png',
      cover_url: null,
      video_url: null,
      gallery_urls: [],
      gallery_layout: null,
      offer_position: 1,
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      endpoint_url: 'https://creator.example/api',
      seller_name: 'Default',
      operations: {},
      availability: 'available',
      available: true,
      unavailable_reason: null,
      purchasable: true,
      on_sale: { on_sale: true },
      offer_state: 'published',
      project: {
        public_id: 'default-public-id',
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
    });
    expect(store.findItem).toHaveBeenCalledWith('creator-1', projectId, itemId);
    expect(store.createItem).not.toHaveBeenCalled();
    expect(store.updateItem).not.toHaveBeenCalled();
    expect(store.publishItem).not.toHaveBeenCalled();

    const anonymous = await server.inject({
      method: 'GET',
      url: `/v1/items/${itemId}/preview?project_id=${projectId}`,
    });
    expect(anonymous.statusCode).toBe(401);

    const missing = await server.inject({
      method: 'GET',
      url: `/v1/items/33333333-3333-4333-8333-333333333333/preview?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(missing.statusCode).toBe(404);
  });

  it('serves an item and a plan by id, scoped to the project', async () => {
    const store = offers();
    const itemId = '22222222-2222-4222-8222-222222222222';
    const planId = '55555555-5555-4555-8555-555555555555';
    vi.mocked(store.findItem).mockResolvedValue({
      id: itemId,
      projectId,
      slug: 'item-one',
      linkId: 'itemLink0001',
      planVersionId: planId,
      productRef: 'product-1',
      endpointUrl: 'https://creator.example/api',
      creatorConnectionId: null,
      displayMetadata: {
        name: 'Starter',
        description: 'A starter item',
        image_url: 'https://creator.example/image.png',
      },
      coverUrl: null,
      videoUrl: null,
      galleryUrls: [],
      galleryLayout: null,
      serviceId: null,
      serviceName: null,
      serviceUrl: null,
      withinLiveSlots: true,
      stage: 'published',
      publishedAt: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    vi.mocked(store.listPlans).mockResolvedValue([{ ...plan, id: planId }]);
    server = app(store);

    const itemResponse = await server.inject({
      method: 'GET',
      url: `/v1/items/${itemId}?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(itemResponse.statusCode).toBe(200);
    expect(itemResponse.json()).toMatchObject({
      item: { id: itemId, slug: 'item-one', plan_version_id: planId },
      plan_version: { id: planId, version: 1 },
    });

    const planResponse = await server.inject({
      method: 'GET',
      url: `/v1/plans/${planId}?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(planResponse.statusCode).toBe(200);
    expect(planResponse.json()).toMatchObject({
      plan: { id: planId, name: 'starter' },
      versions: [{ id: planId }],
    });

    const foreign = await server.inject({
      method: 'GET',
      url: `/v1/plans/33333333-3333-4333-8333-333333333333?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(foreign.statusCode).toBe(404);

    const anonymous = await server.inject({
      method: 'GET',
      url: `/v1/items/${itemId}?project_id=${projectId}`,
    });
    expect(anonymous.statusCode).toBe(401);
  });

  it('resolves an item by id without a project when no project is named', async () => {
    const store = offers();
    const itemId = '22222222-2222-4222-8222-222222222222';
    const otherProjectId = '33333333-3333-4333-8333-333333333333';
    vi.mocked(store.findItem).mockResolvedValue({
      id: itemId,
      projectId: otherProjectId,
      slug: 'item-one',
      linkId: 'itemLink0001',
      planVersionId: plan.id,
      productRef: 'product-1',
      endpointUrl: 'https://creator.example/api',
      creatorConnectionId: null,
      displayMetadata: {
        name: 'Starter',
        description: 'A starter item',
        image_url: 'https://creator.example/image.png',
      },
      coverUrl: null,
      videoUrl: null,
      galleryUrls: [],
      galleryLayout: null,
      serviceId: null,
      serviceName: null,
      serviceUrl: null,
      withinLiveSlots: true,
      stage: 'published',
      publishedAt: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    vi.mocked(store.listPlans).mockResolvedValue([
      { ...plan, projectId: otherProjectId },
    ]);
    server = app(store);

    const response = await server.inject({
      method: 'GET',
      url: `/v1/items/${itemId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      item: { id: itemId, project_id: otherProjectId },
      plan_version: { id: plan.id, version: 1 },
    });
    expect(store.findItem).toHaveBeenCalledWith('creator-1', null, itemId);
    expect(store.listPlans).toHaveBeenCalledWith('creator-1', otherProjectId);
    expect(store.findProject).toHaveBeenCalledWith('creator-1', otherProjectId);

    const malformed = await server.inject({
      method: 'GET',
      url: `/v1/items/${itemId}?project_id=not-a-uuid`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(malformed.statusCode).toBe(400);

    vi.mocked(store.findItem).mockResolvedValue(null);
    const missing = await server.inject({
      method: 'GET',
      url: `/v1/items/${itemId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(missing.statusCode).toBe(404);
  });

  it('a gallery over six or a non-https URL is refused', async () => {
    const store = offers();
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };
    const itemId = '22222222-2222-4222-8222-222222222222';

    const tooMany = await server.inject({
      method: 'PATCH',
      url: `/v1/items/${itemId}`,
      headers,
      payload: {
        project_id: projectId,
        gallery_urls: Array.from(
          { length: 7 },
          (_value, index) => `https://img.example/${index}.png`,
        ),
      },
    });
    expect(tooMany.statusCode).toBe(400);

    const insecure = await server.inject({
      method: 'PATCH',
      url: `/v1/items/${itemId}`,
      headers,
      payload: {
        project_id: projectId,
        video_url: 'http://img.example/video.mp4',
      },
    });
    expect(insecure.statusCode).toBe(400);

    const badLayout = await server.inject({
      method: 'PATCH',
      url: `/v1/items/${itemId}`,
      headers,
      payload: {
        project_id: projectId,
        gallery_layout: 'masonry',
      },
    });
    expect(badLayout.statusCode).toBe(400);
    expect(store.updateItem).not.toHaveBeenCalled();
  });

  it('accepts a plan version id on an item update and refuses a malformed one', async () => {
    const store = offers();
    const itemId = '22222222-2222-4222-8222-222222222222';
    const planVersionId = '33333333-3333-4333-8333-333333333333';
    vi.mocked(store.updateItem).mockImplementation(async (input) => ({
      id: itemId,
      projectId,
      slug: 'item-one',
      linkId: 'link-one',
      planVersionId: input.changes.plan_version_id ?? plan.id,
      productRef: 'product-1',
      endpointUrl: 'https://creator.example/api',
      serviceId: null,
      serviceName: null,
      serviceUrl: null,
      withinLiveSlots: true,
      creatorConnectionId: null,
      displayMetadata: {
        name: 'Starter',
        description: 'A starter item',
        image_url: 'https://creator.example/image.png',
      },
      coverUrl: null,
      videoUrl: null,
      galleryUrls: [],
      galleryLayout: null,
      stage: 'published',
      publishedAt: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    }));
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };

    const accepted = await server.inject({
      method: 'PATCH',
      url: `/v1/items/${itemId}`,
      headers,
      payload: { project_id: projectId, plan_version_id: planVersionId },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({
      plan_version_id: planVersionId,
    });
    expect(store.updateItem).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: { plan_version_id: planVersionId },
      }),
    );

    const refused = await server.inject({
      method: 'PATCH',
      url: `/v1/items/${itemId}`,
      headers,
      payload: { project_id: projectId, plan_version_id: 'not-a-uuid' },
    });
    expect(refused.statusCode).toBe(400);
    expect(store.updateItem).toHaveBeenCalledTimes(1);
  });

  it('accepts an omitted display name and renames an item slug', async () => {
    const store = offers();
    const itemId = '22222222-2222-4222-8222-222222222222';
    const serviceId = '33333333-3333-4333-8333-333333333333';
    const planVersionId = '55555555-5555-4555-8555-555555555555';
    const record = (input: {
      slug?: string | undefined;
      display_metadata?:
        | {
            name?: string | undefined;
            description: string;
            image_url: string;
          }
        | undefined;
    }) => ({
      id: itemId,
      projectId,
      slug: input.slug ?? 'item-one',
      linkId: 'link-one',
      planVersionId,
      productRef: 'product-1',
      endpointUrl: 'https://creator.example/api',
      serviceId,
      serviceName: 'Credit lookup',
      serviceUrl: 'https://creator.example/use',
      withinLiveSlots: true,
      creatorConnectionId: null,
      displayMetadata: input.display_metadata
        ? {
            ...(input.display_metadata.name !== undefined
              ? { name: input.display_metadata.name }
              : {}),
            description: input.display_metadata.description,
            image_url: input.display_metadata.image_url,
          }
        : {
            name: 'Starter',
            description: 'A starter item',
            image_url: 'https://creator.example/image.png',
          },
      coverUrl: null,
      videoUrl: null,
      galleryUrls: [],
      galleryLayout: null,
      stage: 'draft' as const,
      publishedAt: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    vi.mocked(store.createItem).mockImplementation(async (input) =>
      record({
        slug: input.item.slug,
        display_metadata: input.item.display_metadata,
      }),
    );
    vi.mocked(store.updateItem).mockImplementation(async (input) =>
      record({
        slug: input.changes.slug,
        display_metadata: input.changes.display_metadata,
      }),
    );
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };
    const metadata = {
      description: 'A starter item',
      image_url: 'https://creator.example/image.png',
    };

    const created = await server.inject({
      method: 'POST',
      url: '/v1/items',
      headers,
      payload: {
        project_id: projectId,
        slug: 'item-one',
        plan_version_id: planVersionId,
        product_ref: 'product-1',
        service_id: serviceId,
        display_metadata: metadata,
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().display_metadata).toEqual(metadata);
    expect(store.createItem).toHaveBeenCalledWith(
      expect.objectContaining({
        item: expect.objectContaining({ display_metadata: metadata }),
      }),
    );

    const renamed = await server.inject({
      method: 'PATCH',
      url: `/v1/items/${itemId}`,
      headers,
      payload: {
        project_id: projectId,
        slug: 'renamed-offer',
        display_metadata: { name: '', ...metadata },
      },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({
      slug: 'renamed-offer',
      display_metadata: { name: '' },
    });
    expect(store.updateItem).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: {
          slug: 'renamed-offer',
          display_metadata: { name: '', ...metadata },
        },
      }),
    );

    const invalidSlug = await server.inject({
      method: 'PATCH',
      url: `/v1/items/${itemId}`,
      headers,
      payload: { project_id: projectId, slug: 'Bad Slug' },
    });
    expect(invalidSlug.statusCode).toBe(400);
    expect(invalidSlug.json()).toMatchObject({
      code: 'invalid_request',
      message:
        'Offer name can use only lowercase letters, numbers, and hyphens, and must start with a letter or number.',
      request_id: expect.any(String),
    });
    expect(store.updateItem).toHaveBeenCalledTimes(1);

    vi.mocked(store.updateItem).mockRejectedValueOnce(
      new CommerceError(
        'conflict',
        'an item with this name already exists in this project',
      ),
    );
    const duplicate = await server.inject({
      method: 'PATCH',
      url: `/v1/items/${itemId}`,
      headers,
      payload: { project_id: projectId, slug: 'taken-offer' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({
      code: 'conflict',
      message: 'an item with this name already exists in this project',
    });
  });

  it('saves a renamed offer from the edit form payload and rejects a bad name', async () => {
    const store = offers();
    const itemId = '22222222-2222-4222-8222-222222222222';
    const serviceId = '33333333-3333-4333-8333-333333333333';
    const planVersionId = '55555555-5555-4555-8555-555555555555';
    const media = {
      cover_url: 'https://creator.example/cover.png',
      video_url: null,
      gallery_urls: ['https://creator.example/one.png'],
      gallery_layout: 'large',
    };
    const displayMetadata = {
      name: 'Spring sale',
      description: 'A starter item',
      image_url: 'https://creator.example/image.png',
    };
    vi.mocked(store.updateItem).mockImplementation(async (input) => ({
      id: itemId,
      projectId,
      slug: input.changes.slug ?? 'item-one',
      linkId: 'link-one',
      planVersionId,
      productRef: input.changes.product_ref ?? 'product-1',
      endpointUrl: 'https://creator.example/api',
      serviceId,
      serviceName: 'Credit lookup',
      serviceUrl: 'https://creator.example/use',
      withinLiveSlots: true,
      creatorConnectionId: null,
      displayMetadata: input.changes.display_metadata
        ? {
            name: input.changes.display_metadata.name ?? 'Spring sale',
            description: input.changes.display_metadata.description,
            image_url: input.changes.display_metadata.image_url,
          }
        : displayMetadata,
      coverUrl: input.changes.cover_url ?? null,
      videoUrl: input.changes.video_url ?? null,
      galleryUrls: input.changes.gallery_urls ?? [],
      galleryLayout: input.changes.gallery_layout ?? null,
      stage: 'draft' as const,
      publishedAt: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    }));
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };
    const payload = {
      project_id: projectId,
      slug: 'spring-sale',
      display_metadata: displayMetadata,
      ...media,
      product_ref: 'product-1',
      service_id: serviceId,
    };

    const renamed = await server.inject({
      method: 'PATCH',
      url: `/v1/items/${itemId}`,
      headers,
      payload,
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({
      slug: 'spring-sale',
      display_metadata: displayMetadata,
      ...media,
      service_id: serviceId,
    });
    expect(store.updateItem).toHaveBeenCalledWith(
      expect.objectContaining({
        itemId,
        changes: {
          slug: 'spring-sale',
          display_metadata: displayMetadata,
          ...media,
          product_ref: 'product-1',
          service_id: serviceId,
        },
      }),
    );

    const badName = await server.inject({
      method: 'PATCH',
      url: `/v1/items/${itemId}`,
      headers,
      payload: { ...payload, slug: 'Spring Sale' },
    });
    expect(badName.statusCode).toBe(400);
    expect(badName.json()).toMatchObject({ code: 'invalid_request' });
    expect(store.updateItem).toHaveBeenCalledTimes(1);
  });

  it('refuses a slug change on an archived offer', async () => {
    const store = offers();
    const itemId = '22222222-2222-4222-8222-222222222222';
    vi.mocked(store.findItem).mockResolvedValueOnce({
      id: itemId,
      projectId,
      slug: 'item-one',
      linkId: 'link-one',
      planVersionId: plan.id,
      productRef: 'product-1',
      endpointUrl: 'https://creator.example/api',
      serviceId: null,
      serviceName: null,
      serviceUrl: null,
      withinLiveSlots: true,
      creatorConnectionId: null,
      displayMetadata: {
        name: 'Starter',
        description: 'A starter item',
        image_url: 'https://creator.example/image.png',
      },
      coverUrl: null,
      videoUrl: null,
      galleryUrls: [],
      galleryLayout: null,
      stage: 'archived',
      publishedAt: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    server = app(store);

    const response = await server.inject({
      method: 'PATCH',
      url: `/v1/items/${itemId}`,
      headers: { authorization: 'Bearer creator-token' },
      payload: { project_id: projectId, slug: 'renamed-offer' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'conflict',
      message: 'The offer is archived.',
    });
    expect(store.updateItem).not.toHaveBeenCalled();
  });

  it('accepts a service id on an item and refuses a missing one', async () => {
    const store = offers();
    const itemId = '22222222-2222-4222-8222-222222222222';
    const serviceId = '33333333-3333-4333-8333-333333333333';
    vi.mocked(store.updateItem).mockImplementation(async (input) => ({
      id: itemId,
      projectId,
      slug: 'item-one',
      linkId: 'link-one',
      planVersionId: plan.id,
      productRef: 'product-1',
      endpointUrl: 'https://creator.example/api',
      serviceId: input.changes.service_id ?? serviceId,
      serviceName: 'Credit lookup',
      serviceUrl: 'https://creator.example/use',
      withinLiveSlots: true,
      creatorConnectionId: null,
      displayMetadata: {
        name: 'Starter',
        description: 'A starter item',
        image_url: 'https://creator.example/image.png',
      },
      coverUrl: null,
      videoUrl: null,
      galleryUrls: [],
      galleryLayout: null,
      stage: 'published',
      publishedAt: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    }));
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };

    const accepted = await server.inject({
      method: 'PATCH',
      url: `/v1/items/${itemId}`,
      headers,
      payload: { project_id: projectId, service_id: serviceId },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({
      service_id: serviceId,
      service_url: 'https://creator.example/use',
    });
    expect(store.updateItem).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: { service_id: serviceId },
      }),
    );

    for (const serviceIdValue of [null, 'not-a-uuid']) {
      const refused = await server.inject({
        method: 'PATCH',
        url: `/v1/items/${itemId}`,
        headers,
        payload: { project_id: projectId, service_id: serviceIdValue },
      });
      expect(refused.statusCode, String(serviceIdValue)).toBe(400);
    }
    expect(store.updateItem).toHaveBeenCalledTimes(1);
  });

  it('requires a service id to create an item or an offer', async () => {
    const store = offers();
    server = app(store);
    const headers = { authorization: 'Bearer creator-token' };
    const item = {
      slug: 'item-one',
      product_ref: 'product-1',
      display_metadata: {
        name: 'Starter',
        description: 'A starter item',
        image_url: 'https://creator.example/image.png',
      },
    };
    const plan = {
      name: 'starter',
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
    };
    for (const serviceIdValue of [undefined, null, 'not-a-uuid']) {
      const withService =
        serviceIdValue === undefined ? {} : { service_id: serviceIdValue };
      const body = {
        project_id: projectId,
        plan_version_id: '55555555-5555-4555-8555-555555555555',
        ...item,
        ...withService,
      };
      const itemResponse = await server.inject({
        method: 'POST',
        url: '/v1/items',
        headers,
        payload: body,
      });
      expect(itemResponse.statusCode, String(serviceIdValue)).toBe(400);
      expect(itemResponse.json()).toMatchObject({ code: 'invalid_request' });
      const offerResponse = await server.inject({
        method: 'POST',
        url: '/v1/offers',
        headers,
        payload: {
          project_id: projectId,
          plan,
          item: { ...item, ...withService },
        },
      });
      expect(offerResponse.statusCode, String(serviceIdValue)).toBe(400);
      expect(offerResponse.json()).toMatchObject({ code: 'invalid_request' });
    }
    expect(store.createItem).not.toHaveBeenCalled();
    expect(store.createOffer).not.toHaveBeenCalled();
  });

  it('refuses to publish an item with no service', async () => {
    const store = offers();
    const itemId = '22222222-2222-4222-8222-222222222222';
    vi.mocked(store.findItem).mockResolvedValue({
      id: itemId,
      projectId,
      slug: 'item-one',
      linkId: 'link-one',
      planVersionId: plan.id,
      productRef: 'product-1',
      endpointUrl: 'https://creator.example/api',
      creatorConnectionId: '22222222-2222-4222-8222-222222222222',
      displayMetadata: {
        name: 'Starter',
        description: 'A starter item',
        image_url: 'https://creator.example/image.png',
      },
      coverUrl: null,
      videoUrl: null,
      galleryUrls: [],
      galleryLayout: null,
      serviceId: null,
      serviceName: null,
      serviceUrl: null,
      withinLiveSlots: true,
      stage: 'published',
      publishedAt: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    server = app(store);
    const response = await server.inject({
      method: 'POST',
      url: `/v1/items/${itemId}/publish?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      code: 'invalid_request',
      message: 'item needs a service before publishing',
    });
    expect(store.publishItem).not.toHaveBeenCalled();
  });

  it("another creator's item cannot be edited", async () => {
    const store = offers();
    const ownItemId = '22222222-2222-4222-8222-222222222222';
    const foreignItemId = '33333333-3333-4333-8333-333333333333';
    vi.mocked(store.updateItem).mockImplementation(async (input) => {
      if (input.creatorId !== 'creator-1' || input.itemId !== ownItemId) {
        throw new CommerceError('not_found', 'item not found');
      }
      return {
        id: ownItemId,
        projectId,
        slug: 'item-one',
        linkId: 'link-one',
        planVersionId: plan.id,
        productRef: 'product-1',
        endpointUrl: 'https://creator.example/api',
        creatorConnectionId: null,
        displayMetadata: {
          name: 'Starter',
          description: 'A starter item',
          image_url: 'https://creator.example/image.png',
        },
        coverUrl: input.changes.cover_url ?? null,
        videoUrl: input.changes.video_url ?? null,
        galleryUrls: input.changes.gallery_urls ?? [],
        galleryLayout: input.changes.gallery_layout ?? null,
        serviceId: null,
        serviceName: null,
        serviceUrl: null,
        withinLiveSlots: true,
        stage: 'published',
        publishedAt: null,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      };
    });
    server = app(store);

    const response = await server.inject({
      method: 'PATCH',
      url: `/v1/items/${foreignItemId}`,
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        cover_url: 'https://creator.example/cover.png',
      },
    });
    expect(response.statusCode).toBe(404);
    expect(store.updateItem).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId,
        itemId: foreignItemId,
      }),
    );
  });

  it('marks an order paid from a creator notice with the matching key', async () => {
    const orderId = '44444444-4444-4444-8444-444444444444';
    const order = {
      orderId,
      creatorId: 'creator-1',
      projectId,
      paymentStatus: 'pending' as const,
      fulfillmentStatus: 'awaiting_payment' as const,
      amountMinor: 500,
      currency: 'USD',
      reservationId: null,
      creatorConnectionId: 'creator-connection-1',
      confirmationKey: null,
      providerSessionId: null,
      productRef: 'product-1',
      createdAt: new Date(),
      checkoutNonceHash: createHash('sha256')
        .update('notice-key-0123456789')
        .digest('hex'),
      sellerOwned: true,
    };
    const recordPaidNotice = vi.fn(
      async (input: { checkoutKey?: string | undefined }) =>
        input.checkoutKey === 'notice-key-0123456789'
          ? { outcome: 'paid' as const }
          : { outcome: 'refused' as const, reason: 'key' as const },
    );
    const store = {
      getOrderForPayment: vi.fn(async () => order),
      recordPaidNotice,
    } as unknown as CommerceStore;
    server = creatorServer(inMemoryConnections(), {}, { store });

    const response = await server.inject({
      method: 'POST',
      url: `/v1/orders/${orderId}/paid-notice`,
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        checkout_key: 'notice-key-0123456789',
        amount_minor: 500,
        currency: 'USD',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ outcome: 'paid' });
    expect(recordPaidNotice).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        order,
        source: 'service',
        checkoutKey: 'notice-key-0123456789',
        amountMinor: 500,
        currency: 'USD',
      }),
    );

    const forged = await server.inject({
      method: 'POST',
      url: `/v1/orders/${orderId}/paid-notice`,
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        checkout_key: 'wrong-key-0123456789',
        amount_minor: 500,
        currency: 'USD',
      },
    });
    expect(forged.statusCode).toBe(400);
  });
});

describe('creator API error envelope', () => {
  it('returns the stable envelope for an unknown route', async () => {
    server = app(offers());
    const response = await server.inject({ method: 'GET', url: '/v1/missing' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      code: 'not_found',
      message: 'Not found',
      request_id: expect.any(String),
    });
  });

  it('hides an unhandled failure behind the envelope', async () => {
    const failing = offers();
    vi.mocked(failing.findActiveApiToken).mockRejectedValueOnce(
      new Error('database password'),
    );
    server = app(failing);
    const response = await server.inject({
      method: 'GET',
      url: '/v1/orders',
      headers: { authorization: 'Bearer whatever' },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      code: 'unavailable',
      message: 'Service unavailable',
      request_id: expect.any(String),
    });
    expect(response.body).not.toContain('database password');
  });
});

describe('creator API meaningful errors', () => {
  const headers = { authorization: 'Bearer creator-token' };

  it('explains an invalid project name or config value', async () => {
    const store = offers();
    server = app(store);
    const projectName = await server.inject({
      method: 'POST',
      url: '/v1/projects',
      headers,
      payload: { name: '   ' },
    });
    expect(projectName.statusCode).toBe(400);
    expect(projectName.json()).toEqual({
      code: 'invalid_request',
      message: 'Project name is required.',
      request_id: expect.any(String),
    });
    const mode = await server.inject({
      method: 'PUT',
      url: `/v1/projects/${projectId}/config/production`,
      headers,
      payload: {
        service_url: null,
        payment_paths: [],
        checkout_url: null,
        params: {},
      },
    });
    expect(mode.statusCode).toBe(400);
    expect(mode.json()).toMatchObject({
      code: 'invalid_request',
      message: 'Mode must be "sandbox" or "live".',
    });
    const serviceUrl = await server.inject({
      method: 'PUT',
      url: `/v1/projects/${projectId}/config/live`,
      headers,
      payload: {
        service_url: 'http://creator.example/api',
        payment_paths: [],
        checkout_url: null,
        params: {},
      },
    });
    expect(serviceUrl.statusCode).toBe(400);
    expect(serviceUrl.json()).toMatchObject({
      code: 'invalid_request',
      message:
        'Service URL must be an HTTPS URL with no username, password, or fragment.',
    });
    expect(store.saveProjectConfig).not.toHaveBeenCalled();
  });

  it('explains invalid plan, coupon and connection fields', async () => {
    const store = offers();
    server = app(store);
    const planName = await server.inject({
      method: 'POST',
      url: '/v1/plans',
      headers,
      payload: {
        project_id: projectId,
        name: '',
        price_minor: 500,
        currency: 'USD',
        quota: 100,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: {},
      },
    });
    expect(planName.statusCode).toBe(400);
    expect(planName.json()).toEqual({
      code: 'invalid_request',
      message: 'Plan name is required.',
      request_id: expect.any(String),
    });
    const coupon = await server.inject({
      method: 'POST',
      url: '/v1/coupons',
      headers,
      payload: {
        sellable_item_id: projectId,
        code: '',
        discount_type: 'percent',
      },
    });
    expect(coupon.statusCode).toBe(400);
    expect(coupon.json()).toEqual({
      code: 'invalid_request',
      message: 'Coupon code is required.',
      request_id: expect.any(String),
    });
    const endpoint = await server.inject({
      method: 'POST',
      url: '/v1/connections',
      headers,
      payload: {
        project_id: projectId,
        endpoint_url: 'not a url',
      },
    });
    expect(endpoint.statusCode).toBe(400);
    expect(endpoint.json()).toEqual({
      code: 'invalid_request',
      message: 'Endpoint URL must be a full URL.',
      request_id: expect.any(String),
    });
    expect(store.createPlan).not.toHaveBeenCalled();
    expect(store.addPlanVersion).not.toHaveBeenCalled();
  });

  it('explains a missing or malformed request body', async () => {
    server = app(offers());
    const missing = await server.inject({
      method: 'POST',
      url: '/v1/projects',
      headers,
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toEqual({
      code: 'invalid_request',
      message: 'The request body is required.',
      request_id: expect.any(String),
    });
    const invalidJson = await server.inject({
      method: 'POST',
      url: '/v1/projects',
      headers: { ...headers, 'content-type': 'application/json' },
      payload: '{"name":',
    });
    expect(invalidJson.statusCode).toBe(400);
    expect(invalidJson.json()).toEqual({
      code: 'invalid_request',
      message: 'The request body is not valid JSON.',
      request_id: expect.any(String),
    });
    const wrongType = await server.inject({
      method: 'POST',
      url: '/v1/projects',
      headers: { ...headers, 'content-type': 'application/xml' },
      payload: '<name>Project</name>',
    });
    expect(wrongType.statusCode).toBe(415);
    expect(wrongType.json()).toEqual({
      code: 'invalid_request',
      message: 'The request body must be JSON.',
      request_id: expect.any(String),
    });
  });

  it('passes an existing business error through unchanged', async () => {
    const store = offers();
    vi.mocked(store.createProject).mockRejectedValueOnce(
      new CommerceError('project_archived', 'The project is archived.'),
    );
    server = app(store);
    const response = await server.inject({
      method: 'POST',
      url: '/v1/projects',
      headers,
      payload: { name: 'Renamed' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      code: 'project_archived',
      message: 'The project is archived.',
      request_id: expect.any(String),
    });
  });

  it('returns an unknown validation body type as a plain message', async () => {
    server = app(offers());
    const response = await server.inject({
      method: 'POST',
      url: '/v1/projects',
      headers: { ...headers, 'content-type': 'application/json' },
      payload: '"text"',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      code: 'invalid_request',
      message: 'The request body must be a JSON object.',
      request_id: expect.any(String),
    });
  });
});

describe('creator API operational routes', () => {
  it('reports liveness and readiness', async () => {
    const readiness = vi.fn(async () => {});
    server = app(
      offers(),
      undefined,
      emptyReads(),
      undefined,
      undefined,
      undefined,
      {
        readiness,
      },
    );
    expect(
      (await server.inject({ method: 'GET', url: '/healthz' })).json(),
    ).toEqual({ status: 'ok' });
    const ready = await server.inject({ method: 'GET', url: '/readyz' });
    expect(ready.statusCode).toBe(200);
    expect(ready.json()).toEqual({ status: 'ok' });
    expect(readiness).toHaveBeenCalledOnce();
  });

  it('fails readiness when the database is unreachable', async () => {
    server = app(
      offers(),
      undefined,
      emptyReads(),
      undefined,
      undefined,
      undefined,
      {
        readiness: async () => {
          throw new Error('database is down');
        },
      },
    );
    const response = await server.inject({ method: 'GET', url: '/readyz' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      status: 'unavailable',
      request_id: expect.any(String),
    });
  });

  it('renders request and business metrics', async () => {
    server = app(
      offers(),
      undefined,
      emptyReads(),
      undefined,
      undefined,
      undefined,
      {
        gauges: async () => [
          {
            name: 'hummingbird_claims_issued',
            help: 'Claim codes issued.',
            value: 3,
          },
        ],
      },
    );
    await server.inject({ method: 'GET', url: '/v1/plans' });
    const response = await server.inject({ method: 'GET', url: '/metrics' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.body).toContain('http_requests_total');
    expect(response.body).toContain('route="/v1/plans",status="401"} 1');
    expect(response.body).toContain('hummingbird_claims_issued 3');
  });

  it('still serves metrics when gauge collection fails', async () => {
    server = app(
      offers(),
      undefined,
      emptyReads(),
      undefined,
      undefined,
      undefined,
      {
        gauges: async () => {
          throw new Error('database is down');
        },
      },
    );
    const response = await server.inject({ method: 'GET', url: '/metrics' });
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain('hummingbird_claims_issued');
  });

  it('accepts the link id on checkout and coupon quote', async () => {
    const fixture = purchaseServer();
    server = fixture.server;
    const checkout = await server.inject({
      method: 'POST',
      url: '/v1/public/checkouts',
      payload: {
        sellable_item_link_id: 'starter-pack',
        idempotency_key: '11111111-1111-4111-8111-111111111111',
      },
    });
    expect(checkout.statusCode).toBe(200);

    const quote = await server.inject({
      method: 'POST',
      url: '/v1/public/coupons/quote',
      payload: { sellable_item_link_id: 'starter-pack', code: 'SAVE10' },
    });
    expect(quote.statusCode).toBe(200);
    expect(quote.json()).toEqual({ valid: false });

    for (const url of ['/v1/public/checkouts', '/v1/public/coupons/quote']) {
      const stale = await server.inject({
        method: 'POST',
        url,
        payload: {
          sellable_item_slug: 'starter-pack',
          idempotency_key: '11111111-1111-4111-8111-111111111111',
          code: 'SAVE10',
        },
      });
      expect(stale.statusCode).toBe(400);
    }
  });
});

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function purchaseServer(
  options: {
    dashboardOrigin?: string;
    buyerOrigin?: string;
    ticketBaseUrl?: string;
    trustProxy?: CreatorApiDependencies['trustProxy'];
    purchaseStatus?: Awaited<
      ReturnType<CommerceStore['getPurchaseStatus']>
    > | null;
    useSecret?: {
      serviceUrl: string;
      secret: string;
      expiresAt?: Date;
      revokedAt?: Date | null;
    };
  } = {},
) {
  const encryption = createAesGcmEncryption('55'.repeat(32));
  const handles = createPurchaseHandleSigner('v1', '66'.repeat(32));
  const checkoutNonce = 'checkout-nonce';
  const checkoutHandle = handles.sign(checkoutNonce).raw;
  const statusHandle = handles.sign('status-nonce').raw;
  const recoverySession = 'recovery-session';
  const snapshot = {
    sellableItemId: 'item-id',
    creatorId: 'creator-id',
    projectId,
    slug: 'starter-pack',
    productRef: 'starter-product',
    planVersionId: 'plan-v1',
    creatorConnectionId: 'creator-connection',
    endpointUrl: 'https://creator.example/fulfillment',
    priceMinor: 500,
    currency: 'USD',
    quota: 100,
    quotaUnit: 'credits',
    validitySeconds: 86_400,
    metadata: {
      name: 'Starter',
      description: '',
      image_url: 'https://example.test/item.png',
    },
  };
  const checkout: CheckoutRecord = {
    paymentDueAt: new Date(Date.now() + 30 * 60_000),
    payloadHash: hash(
      JSON.stringify({
        link_id: 'starter-pack',
        recovery_email: null,
        coupon_code: null,
      }),
    ),
    orderId: '3f0e8a7c-1b2d-4c6e-8a90-123456789abc',
    checkoutSessionId: 'checkout-session-id',
    snapshot,
    purchaseHandleHash: handles.sign(checkoutNonce).hash,
    purchaseHandleNonceCiphertext: encryption.encrypt(checkoutNonce),
    purchaseHandleKeyVersion: 'v1',
    providerIdempotencyKey: 'provider-idempotency',
    reservationAttemptKey: 'reservation-attempt',
    reservationId: 'reservation-id',
    reservationExpiresAt: new Date(Date.now() + 60 * 60_000),
    providerSessionId: 'provider-session',
    providerCheckoutUrlCiphertext: encryption.encrypt(
      'https://payments.example/checkout',
    ),
    providerCheckoutExpiresAt: new Date(Date.now() + 30 * 60_000),
  };
  const store = {
    findPublishedItem: vi.fn(async () => ({
      snapshot,
      metadataExpiresAt: new Date(Date.now() + 60_000),
      checkoutUrl: 'https://creator.example/checkout',
      projectStatus: 'live' as const,
      projectConfig: {
        sandbox: {
          service_url: null,
          payment_paths: [],
          checkout_url: null,
          params: {},
        },
        live: {
          service_url: null,
          payment_paths: ['provider_checkout'],
          checkout_url: 'https://creator.example/checkout',
          params: {},
        },
      },
      plan: { paid: true, within_live_slots: true },
      offerStage: 'published' as const,
    })),
    findPublicProject: vi.fn(async () => null),
    findCheckout: vi.fn(async () => checkout),
    findRecoverySession: vi.fn(async () => ({
      emailHash: 'email-hash',
      orderIds: ['3f0e8a7c-1b2d-4c6e-8a90-123456789abc'],
    })),
    issueReplacementHandle: vi.fn(async () => {}),
    ensurePurchaseHandle: vi.fn(async () => ({
      handleHash: hash(statusHandle),
      nonceCiphertext: encryption.encrypt('status-nonce'),
      keyVersion: 'v1',
    })),
    redeemClaim: vi.fn(async () => ({ status: 'not_found' as const })),
    findClaimPreview: vi.fn(async () => null),
    getPurchaseStatus: vi.fn(async (handleHash: string) =>
      handleHash === hash(statusHandle)
        ? options.purchaseStatus === undefined
          ? {
              paymentStatus: 'paid' as const,
              fulfillmentStatus: 'fulfilled' as const,
              claimCodeCiphertext: null,
              orderId: checkout.orderId,
              snapshot,
              createdAt: new Date('2026-03-01T00:00:00Z'),
              redeemedAt: null,
              serviceUrl: options.useSecret?.serviceUrl ?? null,
              entitlement: options.useSecret
                ? {
                    expiresAt:
                      options.useSecret.expiresAt ??
                      new Date(Date.now() + 60_000),
                    revokedAt: options.useSecret.revokedAt ?? null,
                    accessSecretCiphertext: encryption.encrypt(
                      options.useSecret.secret,
                    ),
                  }
                : null,
            }
          : options.purchaseStatus
        : null,
    ),
  } as unknown as CommerceStore;
  const server = createServer({
    store,
    offers: offers(),
    reads: emptyReads(),
    ledger: { balance: vi.fn() } as unknown as Ledger,
    notifications: {
      get: vi.fn(async () => ({ email: null })),
      set: vi.fn(async () => ({ email: null })),
    },
    creator: {
      reserve: vi.fn(),
      confirm: vi.fn(),
      checkAvailability: vi.fn(async () => ({ available: true as const })),
    } as unknown as CreatorService,
    connections: inMemoryConnections(),
    handles,
    encryption,
    hashToken: (raw) => `hashed:${raw}`,
    dashboardOrigin: options.dashboardOrigin,
    buyerOrigin: options.buyerOrigin,
    ticketBaseUrl: options.ticketBaseUrl,
    trustProxy: options.trustProxy ?? true,
  });
  return {
    server,
    store,
    handles,
    checkoutHandle,
    statusHandle,
    recoverySession,
  };
}

function responseCookies(response: {
  headers: Record<string, unknown>;
}): string[] {
  const value = response.headers['set-cookie'];
  if (Array.isArray(value)) return value.map(String);
  return value ? [String(value)] : [];
}

describe('purchase handle cookie transport', () => {
  it('sets checkout handle in a cross-site HttpOnly cookie and omits it from JSON', async () => {
    const fixture = purchaseServer({ dashboardOrigin: 'https://dash.example' });
    server = fixture.server;
    const response = await server.inject({
      method: 'POST',
      url: '/v1/public/checkouts',
      headers: {
        origin: 'https://dash.example',
        'sec-fetch-site': 'cross-site',
        'x-forwarded-proto': 'https',
      },
      payload: {
        sellable_item_link_id: 'starter-pack',
        idempotency_key: '11111111-1111-4111-8111-111111111111',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      order_id: '3f0e8a7c-1b2d-4c6e-8a90-123456789abc',
      checkout_url: 'https://payments.example/checkout',
    });
    const cookie = responseCookies(response).find((value) =>
      value.startsWith('hb_purchase='),
    );
    expect(cookie).toContain(
      `hb_purchase=${encodeURIComponent(
        JSON.stringify([fixture.checkoutHandle]),
      )}`,
    );
    expect(cookie).toContain('Path=/v1/public');
    expect(cookie).toContain('Max-Age=2592000');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=None');
    expect(cookie).toContain('Secure');
  });

  it('sets Lax and Secure for same-site HTTPS and Lax without Secure on HTTP', async () => {
    const httpsFixture = purchaseServer();
    server = httpsFixture.server;
    const https = await server.inject({
      method: 'POST',
      url: '/v1/public/checkouts',
      headers: { 'x-forwarded-proto': 'https' },
      payload: {
        sellable_item_link_id: 'starter-pack',
        idempotency_key: '11111111-1111-4111-8111-111111111111',
      },
    });
    expect(responseCookies(https)[0]).toContain('SameSite=Lax; Secure');

    await server.close();
    const httpFixture = purchaseServer();
    server = httpFixture.server;
    const http = await server.inject({
      method: 'POST',
      url: '/v1/public/checkouts',
      payload: {
        sellable_item_link_id: 'starter-pack',
        idempotency_key: '11111111-1111-4111-8111-111111111111',
      },
    });
    expect(responseCookies(http)[0]).toContain('SameSite=Lax');
    expect(responseCookies(http)[0]).not.toContain('Secure');
  });

  it('sets a recovery handle only in the cookie for browser recovery', async () => {
    const fixture = purchaseServer({ dashboardOrigin: 'https://dash.example' });
    server = fixture.server;
    const response = await server.inject({
      method: 'POST',
      url: '/v1/public/purchase-recovery/handle',
      headers: {
        authorization: `Bearer ${fixture.recoverySession}`,
        origin: 'https://dash.example',
        'sec-fetch-site': 'cross-site',
      },
      payload: { order_id: '3f0e8a7c-1b2d-4c6e-8a90-123456789abc' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ received: true });
    expect(responseCookies(response)[0]).toContain('hb_purchase=');
    expect(responseCookies(response)[0]).toContain('SameSite=None; Secure');
    expect(response.json()).not.toHaveProperty('purchase_handle');
  });

  it('authenticates status with a cookie or the compatible bearer header', async () => {
    const fixture = purchaseServer();
    server = fixture.server;
    const cookie = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase',
      headers: {
        cookie: `hb_purchase=${encodeURIComponent(fixture.statusHandle)}`,
      },
    });
    expect(cookie.statusCode).toBe(200);

    const header = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase',
      headers: { authorization: `Bearer ${fixture.statusHandle}` },
    });
    expect(header.statusCode).toBe(200);
  });

  it('returns the use link while active and omits it after revocation or expiry', async () => {
    const active = purchaseServer({
      useSecret: {
        serviceUrl: 'https://creator.example/use',
        secret: 'use-secret-1',
      },
    });
    server = active.server;
    const activeStatus = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase',
      headers: {
        cookie: `hb_purchase=${encodeURIComponent(active.statusHandle)}`,
      },
    });
    expect(activeStatus.statusCode).toBe(200);
    expect(activeStatus.json()).toMatchObject({
      payment_status: 'paid',
      use_link: 'https://creator.example/use?hb_use=use-secret-1',
    });
    await server.close();

    const revoked = purchaseServer({
      useSecret: {
        serviceUrl: 'https://creator.example/use',
        secret: 'use-secret-2',
        revokedAt: new Date(),
      },
    });
    server = revoked.server;
    const revokedStatus = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase',
      headers: {
        cookie: `hb_purchase=${encodeURIComponent(revoked.statusHandle)}`,
      },
    });
    expect(revokedStatus.statusCode).toBe(200);
    expect(revokedStatus.json().use_link).toBeNull();
    await server.close();

    const expired = purchaseServer({
      useSecret: {
        serviceUrl: 'https://creator.example/use',
        secret: 'use-secret-3',
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    server = expired.server;
    const expiredStatus = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase',
      headers: {
        cookie: `hb_purchase=${encodeURIComponent(expired.statusHandle)}`,
      },
    });
    expect(expiredStatus.statusCode).toBe(200);
    expect(expiredStatus.json().use_link).toBeNull();
  });

  it('rejects a cookie and authorization header that disagree', async () => {
    const fixture = purchaseServer();
    server = fixture.server;
    const response = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase',
      headers: {
        cookie: `hb_purchase=${encodeURIComponent(fixture.statusHandle)}`,
        authorization: 'Bearer another-handle',
      },
    });
    expect(response.statusCode).toBe(404);
    expect(vi.mocked(fixture.store.getPurchaseStatus)).not.toHaveBeenCalled();
  });

  it('clears an invalid or expired cookie with matching cross-site attributes', async () => {
    const fixture = purchaseServer({
      dashboardOrigin: 'https://dash.example',
      purchaseStatus: null,
    });
    server = fixture.server;
    const response = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase',
      headers: {
        cookie: 'hb_purchase=expired-handle',
        origin: 'https://dash.example',
        'sec-fetch-site': 'cross-site',
      },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'not_found' });
    expect(responseCookies(response)[0]).toContain(
      'hb_purchase=; Path=/v1/public; Max-Age=0',
    );
    expect(responseCookies(response)[0]).toContain(
      'HttpOnly; SameSite=None; Secure',
    );
    expect(responseCookies(response)[1]).toContain(
      'hb_purchase=; Path=/v1/public/purchase; Max-Age=0',
    );
    expect(responseCookies(response)[2]).toContain(
      'fm_purchase=; Path=/v1/public; Max-Age=0',
    );
    expect(responseCookies(response)[3]).toContain(
      'fm_purchase=; Path=/v1/public/purchase; Max-Age=0',
    );
  });

  function purchaseCookieHandles(response: {
    headers: Record<string, unknown>;
  }): string[] {
    const cookie = responseCookies(response).find((value) =>
      value.startsWith('hb_purchase='),
    );
    const value = cookie?.split(';')[0]?.slice('hb_purchase='.length) ?? '';
    return JSON.parse(decodeURIComponent(value)) as string[];
  }

  it('adds a new checkout handle to the list, newest first and deduped', async () => {
    const fixture = purchaseServer();
    server = fixture.server;
    const existing = ['older-handle', fixture.checkoutHandle, 'oldest-handle'];
    const response = await server.inject({
      method: 'POST',
      url: '/v1/public/checkouts',
      headers: {
        cookie: `hb_purchase=${encodeURIComponent(JSON.stringify(existing))}`,
        'sec-fetch-site': 'same-origin',
      },
      payload: {
        sellable_item_link_id: 'starter-pack',
        idempotency_key: '11111111-1111-4111-8111-111111111112',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(purchaseCookieHandles(response)).toEqual([
      fixture.checkoutHandle,
      'older-handle',
      'oldest-handle',
    ]);
    expect(responseCookies(response)).toHaveLength(1);
  });

  it('caps the purchase list at five newest handles', async () => {
    const fixture = purchaseServer();
    server = fixture.server;
    const response = await server.inject({
      method: 'POST',
      url: '/v1/public/checkouts',
      payload: {
        sellable_item_link_id: 'starter-pack',
        idempotency_key: '11111111-1111-4111-8111-111111111113',
      },
      headers: {
        cookie: `hb_purchase=${encodeURIComponent(
          JSON.stringify([
            'handle-1',
            'handle-2',
            'handle-3',
            'handle-4',
            'handle-5',
          ]),
        )}`,
        'sec-fetch-site': 'same-origin',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(purchaseCookieHandles(response)).toEqual([
      fixture.checkoutHandle,
      'handle-1',
      'handle-2',
      'handle-3',
      'handle-4',
    ]);
  });

  it('migrates a pre-list single-handle cookie into the list and clears the old path', async () => {
    const fixture = purchaseServer();
    server = fixture.server;
    const response = await server.inject({
      method: 'POST',
      url: '/v1/public/checkouts',
      headers: {
        cookie: `hb_purchase=${encodeURIComponent('legacy-handle')}`,
        'sec-fetch-site': 'same-origin',
      },
      payload: {
        sellable_item_link_id: 'starter-pack',
        idempotency_key: '11111111-1111-4111-8111-111111111114',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(responseCookies(response)).toHaveLength(2);
    expect(purchaseCookieHandles(response)).toEqual([
      fixture.checkoutHandle,
      'legacy-handle',
    ]);
    expect(responseCookies(response)[0]).toContain('Path=/v1/public;');
    expect(responseCookies(response)[1]).toContain(
      'hb_purchase=; Path=/v1/public/purchase; Max-Age=0',
    );
  });

  it('migrates a pre-list single-handle cookie on purchase status read', async () => {
    const fixture = purchaseServer();
    server = fixture.server;
    const response = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase',
      headers: {
        cookie: `hb_purchase=${encodeURIComponent(fixture.statusHandle)}`,
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().order_id).toBe(
      '3f0e8a7c-1b2d-4c6e-8a90-123456789abc',
    );
    expect(responseCookies(response)).toHaveLength(2);
    expect(purchaseCookieHandles(response)).toEqual([fixture.statusHandle]);
    expect(responseCookies(response)[0]).toContain('Path=/v1/public;');
    expect(responseCookies(response)[1]).toContain(
      'hb_purchase=; Path=/v1/public/purchase; Max-Age=0',
    );
  });

  it('reads a legacy fm_purchase single-handle cookie and migrates it to hb_purchase', async () => {
    const fixture = purchaseServer();
    server = fixture.server;
    const response = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase',
      headers: {
        cookie: `fm_purchase=${encodeURIComponent(fixture.statusHandle)}`,
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().order_id).toBe(
      '3f0e8a7c-1b2d-4c6e-8a90-123456789abc',
    );
    expect(responseCookies(response)).toHaveLength(3);
    expect(purchaseCookieHandles(response)).toEqual([fixture.statusHandle]);
    expect(responseCookies(response)[0]).toContain('Path=/v1/public;');
    expect(responseCookies(response)[1]).toContain(
      'fm_purchase=; Path=/v1/public; Max-Age=0',
    );
    expect(responseCookies(response)[2]).toContain(
      'fm_purchase=; Path=/v1/public/purchase; Max-Age=0',
    );
  });

  it('merges a legacy fm_purchase list into hb_purchase and clears the old cookie', async () => {
    const fixture = purchaseServer();
    server = fixture.server;
    const response = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase',
      headers: {
        cookie: `fm_purchase=${encodeURIComponent(
          JSON.stringify([fixture.statusHandle, 'older-handle']),
        )}`,
      },
    });
    expect(response.statusCode).toBe(200);
    expect(responseCookies(response)).toHaveLength(3);
    expect(purchaseCookieHandles(response)).toEqual([
      fixture.statusHandle,
      'older-handle',
    ]);
    expect(responseCookies(response)[1]).toContain(
      'fm_purchase=; Path=/v1/public; Max-Age=0',
    );
    expect(responseCookies(response)[2]).toContain(
      'fm_purchase=; Path=/v1/public/purchase; Max-Age=0',
    );
  });

  it('reads both cookie names on checkout, writes hb_purchase, and clears the legacy name', async () => {
    const fixture = purchaseServer();
    server = fixture.server;
    const response = await server.inject({
      method: 'POST',
      url: '/v1/public/checkouts',
      headers: {
        cookie: `hb_purchase=${encodeURIComponent(
          JSON.stringify(['current-handle']),
        )}; fm_purchase=${encodeURIComponent(
          JSON.stringify(['legacy-handle']),
        )}`,
        'sec-fetch-site': 'same-origin',
      },
      payload: {
        sellable_item_link_id: 'starter-pack',
        idempotency_key: '11111111-1111-4111-8111-111111111115',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(purchaseCookieHandles(response)).toEqual([
      fixture.checkoutHandle,
      'current-handle',
      'legacy-handle',
    ]);
    const cookies = responseCookies(response);
    expect(cookies).toHaveLength(3);
    expect(cookies[0]).toContain('hb_purchase=');
    expect(cookies[1]).toContain('fm_purchase=; Path=/v1/public; Max-Age=0');
    expect(cookies[2]).toContain(
      'fm_purchase=; Path=/v1/public/purchase; Max-Age=0',
    );
  });

  it('reads and migrates a legacy fm_purchase list on the purchases route', async () => {
    const fixture = purchaseServer();
    server = fixture.server;
    const response = await server.inject({
      method: 'GET',
      url: '/v1/public/purchases',
      headers: {
        cookie: `fm_purchase=${encodeURIComponent(
          JSON.stringify([fixture.statusHandle]),
        )}`,
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().purchases).toHaveLength(1);
    expect(responseCookies(response)).toHaveLength(3);
    expect(purchaseCookieHandles(response)).toEqual([fixture.statusHandle]);
    expect(responseCookies(response)[1]).toContain(
      'fm_purchase=; Path=/v1/public; Max-Age=0',
    );
    expect(responseCookies(response)[2]).toContain(
      'fm_purchase=; Path=/v1/public/purchase; Max-Age=0',
    );
  });

  it('clears a stale legacy fm_purchase cookie on every path', async () => {
    const fixture = purchaseServer({ purchaseStatus: null });
    server = fixture.server;
    const response = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase',
      headers: {
        cookie: `fm_purchase=${encodeURIComponent('expired-handle')}`,
      },
    });
    expect(response.statusCode).toBe(404);
    const cookies = responseCookies(response);
    expect(cookies).toHaveLength(4);
    expect(cookies[0]).toContain('hb_purchase=; Path=/v1/public; Max-Age=0');
    expect(cookies[1]).toContain(
      'hb_purchase=; Path=/v1/public/purchase; Max-Age=0',
    );
    expect(cookies[2]).toContain('fm_purchase=; Path=/v1/public; Max-Age=0');
    expect(cookies[3]).toContain(
      'fm_purchase=; Path=/v1/public/purchase; Max-Age=0',
    );
  });

  it('adds a recovery handle to an existing list', async () => {
    const fixture = purchaseServer({ dashboardOrigin: 'https://dash.example' });
    server = fixture.server;
    const response = await server.inject({
      method: 'POST',
      url: '/v1/public/purchase-recovery/handle',
      headers: {
        authorization: `Bearer ${fixture.recoverySession}`,
        cookie: `hb_purchase=${encodeURIComponent(JSON.stringify(['older-handle']))}`,
      },
      payload: { order_id: '3f0e8a7c-1b2d-4c6e-8a90-123456789abc' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ received: true });
    const handles = purchaseCookieHandles(response);
    expect(handles).toHaveLength(2);
    expect(handles[1]).toBe('older-handle');
    expect(handles[0]).not.toBe('older-handle');
  });

  it('adds the handle to the list after claim redemption and strips it from JSON', async () => {
    const fixture = purchaseServer({
      useSecret: {
        serviceUrl: 'https://creator.example/use',
        secret: 'use-secret-1',
      },
    });
    server = fixture.server;
    vi.mocked(fixture.store.redeemClaim).mockResolvedValueOnce({
      status: 'redeemed',
      orderId: '3f0e8a7c-1b2d-4c6e-8a90-123456789abc',
      entitlementId: 'entitlement-1',
      expiresAt: new Date('2026-10-30T12:00:00Z'),
      serviceUrl: 'https://creator.example/use',
    });
    const response = await server.inject({
      method: 'POST',
      url: '/v1/public/claims/redeem',
      headers: {
        cookie: `hb_purchase=${encodeURIComponent(JSON.stringify(['older-handle']))}`,
        'sec-fetch-site': 'same-origin',
      },
      payload: { claim_code: 'code-1' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      entitlement_id: 'entitlement-1',
      expires_at: '2026-10-30T12:00:00.000Z',
      use_link: expect.stringContaining('https://creator.example/use?hb_use='),
    });
    expect(response.json()).not.toHaveProperty('purchase_handle');
    expect(purchaseCookieHandles(response)).toEqual([
      fixture.statusHandle,
      'older-handle',
    ]);
    expect(responseCookies(response)[0]).toContain('Path=/v1/public;');
    expect(responseCookies(response)[0]).toContain('Max-Age=2592000');
  });

  it('lists remembered purchases newest first with the active use link', async () => {
    const fixture = purchaseServer({
      useSecret: {
        serviceUrl: 'https://creator.example/use',
        secret: 'use-secret-1',
      },
    });
    server = fixture.server;
    const secondHandle = fixture.handles.sign('second-nonce').raw;
    const getStatus = vi.mocked(fixture.store.getPurchaseStatus);
    const base = await getStatus(hash(fixture.statusHandle), new Date());
    if (!base) throw new Error('missing fixture status');
    getStatus.mockImplementation(async (handleHash) => {
      if (handleHash === hash(fixture.statusHandle)) return base;
      if (handleHash === hash(secondHandle))
        return {
          ...base,
          orderId: 'order-2',
          createdAt: new Date('2026-03-02T00:00:00Z'),
        };
      return null;
    });
    const response = await server.inject({
      method: 'GET',
      url: '/v1/public/purchases',
      headers: {
        cookie: `hb_purchase=${encodeURIComponent(
          JSON.stringify([
            secondHandle,
            'unknown-handle',
            fixture.statusHandle,
          ]),
        )}`,
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      purchases: [
        {
          order_id: 'order-2',
          offer_name: 'Starter',
          created_at: '2026-03-02T00:00:00.000Z',
          payment_status: 'paid',
          fulfillment_status: 'fulfilled',
          claimed_at: null,
          access_active: true,
          use_link: 'https://creator.example/use?hb_use=use-secret-1',
        },
        {
          order_id: '3f0e8a7c-1b2d-4c6e-8a90-123456789abc',
          offer_name: 'Starter',
          created_at: '2026-03-01T00:00:00.000Z',
          payment_status: 'paid',
          fulfillment_status: 'fulfilled',
          claimed_at: null,
          access_active: true,
          use_link: 'https://creator.example/use?hb_use=use-secret-1',
        },
      ],
    });
    expect(responseCookies(response)).toEqual([]);
  });

  it('returns an empty purchase list and clears handles that no longer resolve', async () => {
    const fixture = purchaseServer({ purchaseStatus: null });
    server = fixture.server;
    const missing = await server.inject({
      method: 'GET',
      url: '/v1/public/purchases',
      headers: {
        cookie: `hb_purchase=${encodeURIComponent('expired-handle')}`,
      },
    });
    expect(missing.statusCode).toBe(200);
    expect(missing.json()).toEqual({ purchases: [] });
    expect(responseCookies(missing)[0]).toContain(
      'hb_purchase=; Path=/v1/public; Max-Age=0',
    );

    const empty = await server.inject({
      method: 'GET',
      url: '/v1/public/purchases',
    });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toEqual({ purchases: [] });
    expect(responseCookies(empty)).toEqual([]);
  });

  it('selects one purchase by order_id from the list', async () => {
    const fixture = purchaseServer();
    server = fixture.server;
    const secondHandle = fixture.handles.sign('second-nonce').raw;
    const getStatus = vi.mocked(fixture.store.getPurchaseStatus);
    const base = await getStatus(hash(fixture.statusHandle), new Date());
    if (!base) throw new Error('missing fixture status');
    getStatus.mockImplementation(async (handleHash) => {
      if (handleHash === hash(fixture.statusHandle)) return base;
      if (handleHash === hash(secondHandle))
        return { ...base, orderId: 'order-2' };
      return null;
    });
    const cookie = `hb_purchase=${encodeURIComponent(
      JSON.stringify([fixture.statusHandle, secondHandle]),
    )}`;
    const selected = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase?order_id=order-2',
      headers: { cookie },
    });
    expect(selected.statusCode).toBe(200);
    expect(selected.json()).toMatchObject({ order_id: 'order-2' });

    const unknown = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase?order_id=missing',
      headers: { cookie },
    });
    expect(unknown.statusCode).toBe(404);
    expect(responseCookies(unknown)).toEqual([]);

    const headerMismatch = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase?order_id=missing',
      headers: { authorization: `Bearer ${fixture.statusHandle}` },
    });
    expect(headerMismatch.statusCode).toBe(404);
    const headerMatch = await server.inject({
      method: 'GET',
      url: `/v1/public/purchase?order_id=${encodeURIComponent(base.orderId)}`,
      headers: { authorization: `Bearer ${fixture.statusHandle}` },
    });
    expect(headerMatch.statusCode).toBe(200);
  });

  it('clears the cookie when order_id is requested and every handle is stale', async () => {
    const fixture = purchaseServer({ purchaseStatus: null });
    server = fixture.server;
    const response = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase?order_id=missing',
      headers: {
        cookie: `hb_purchase=${encodeURIComponent(
          JSON.stringify(['stale-handle-1', 'stale-handle-2']),
        )}`,
      },
    });
    expect(response.statusCode).toBe(404);
    expect(responseCookies(response)[0]).toContain(
      'hb_purchase=; Path=/v1/public; Max-Age=0',
    );
    expect(responseCookies(response)[1]).toContain(
      'hb_purchase=; Path=/v1/public/purchase; Max-Age=0',
    );
  });

  it('does not clear a cookie for an invalid header-only client', async () => {
    const fixture = purchaseServer({ purchaseStatus: null });
    server = fixture.server;
    const response = await server.inject({
      method: 'GET',
      url: '/v1/public/purchase',
      headers: { authorization: 'Bearer expired-handle' },
    });
    expect(response.statusCode).toBe(404);
    expect(responseCookies(response)).toEqual([]);
  });

  it('allows credentialed CORS only for the configured dashboard origin', async () => {
    const fixture = purchaseServer({ dashboardOrigin: 'https://dash.example' });
    server = fixture.server;
    const allowed = await server.inject({
      method: 'OPTIONS',
      url: '/v1/public/checkouts',
      headers: {
        origin: 'https://dash.example',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });
    expect(allowed.headers['access-control-allow-origin']).toBe(
      'https://dash.example',
    );
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const denied = await server.inject({
      method: 'OPTIONS',
      url: '/v1/public/checkouts',
      headers: {
        origin: 'https://attacker.example',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });
    expect(denied.headers['access-control-allow-origin']).not.toBe(
      'https://attacker.example',
    );
  });

  it('keeps the purchase cookie first-party on the buyer host', async () => {
    const fixture = purchaseServer({
      buyerOrigin: 'https://buyer.example',
      ticketBaseUrl: 'https://buyer.example/',
    });
    server = fixture.server;
    const checkout = await server.inject({
      method: 'POST',
      url: '/v1/public/checkouts',
      headers: {
        origin: 'https://buyer.example',
        'sec-fetch-site': 'same-origin',
        'x-forwarded-proto': 'https',
      },
      payload: {
        sellable_item_link_id: 'starter-pack',
        idempotency_key: '11111111-1111-4111-8111-111111111111',
      },
    });
    expect(checkout.statusCode).toBe(200);
    const cookie = responseCookies(checkout).find((value) =>
      value.startsWith('hb_purchase='),
    );
    expect(cookie).toContain('Path=/v1/public');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Secure');

    const preflight = await server.inject({
      method: 'OPTIONS',
      url: '/v1/public/checkouts',
      headers: {
        origin: 'https://buyer.example',
        'access-control-request-method': 'POST',
      },
    });
    expect(preflight.headers['access-control-allow-origin']).toBe(
      'https://buyer.example',
    );
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');

    const config = await server.inject({
      method: 'GET',
      url: '/v1/public/config',
    });
    expect(config.statusCode).toBe(200);
    expect(config.json()).toEqual({ buyer_url: 'https://buyer.example' });
    expect(config.headers['cache-control']).toBe('no-store');
  });
});

describe('operator support recovery', () => {
  const orderId = '3f0e8a7c-1b2d-4c6e-8a90-123456789abc';
  const body = {
    reason: 'buyer lost the purchase link',
  };

  function supportServer(
    issueSupportHandle: CommerceStore['issueSupportHandle'],
  ): FastifyInstance {
    return createServer({
      store: { issueSupportHandle } as unknown as CommerceStore,
      offers: offers(),
      reads: emptyReads(),
      ledger: { balance: vi.fn() } as unknown as Ledger,
      notifications: {
        get: vi.fn(async () => ({ email: null })),
        set: vi.fn(async () => ({ email: null })),
      },
      creator: {
        reserve: vi.fn(),
        confirm: vi.fn(),
        checkAvailability: vi.fn(async () => ({ available: true as const })),
        probeEndpoint: vi.fn(),
        testEndpoint: vi.fn(async () => ({
          availability: { outcome: 'not_answering' as const },
          checkoutUrls: [],
        })),
      } satisfies CreatorService,
      connections: inMemoryConnections(),
      handles: createPurchaseHandleSigner('v1', '33'.repeat(32)),
      encryption: createAesGcmEncryption('44'.repeat(32)),
      hashToken: (raw) => `hashed:${raw}`,
      operatorToken: 'operator-secret',
      operatorId: 'support-1',
    });
  }

  it('requires the operator token', async () => {
    const issueSupportHandle = vi.fn<CommerceStore['issueSupportHandle']>();
    server = supportServer(issueSupportHandle);
    const response = await server.inject({
      method: 'POST',
      url: `/v1/operator/orders/${orderId}/support-handle`,
      payload: body,
    });
    expect(response.statusCode).toBe(401);
    expect(issueSupportHandle).not.toHaveBeenCalled();
  });

  it('issues a fresh handle and records the actor and reason', async () => {
    const issueSupportHandle = vi.fn<CommerceStore['issueSupportHandle']>(
      async () => 'ok',
    );
    server = supportServer(issueSupportHandle);
    const response = await server.inject({
      method: 'POST',
      url: `/v1/operator/orders/${orderId}/support-handle`,
      headers: { authorization: 'Bearer operator-secret' },
      payload: body,
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({
      purchase_handle: expect.stringMatching(/^v1\.[0-9a-f]{64}\./),
    });
    expect(issueSupportHandle).toHaveBeenCalledWith({
      orderId,
      actorId: 'support-1',
      reason: 'buyer lost the purchase link',
      handleHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      nonceCiphertext: expect.any(String),
      keyVersion: 'v1',
      expiresAt: expect.any(Date),
      now: expect.any(Date),
    });
  });

  it('records the configured operator, not a caller-supplied actor', async () => {
    const issueSupportHandle = vi.fn<CommerceStore['issueSupportHandle']>(
      async () => 'ok',
    );
    server = supportServer(issueSupportHandle);
    const response = await server.inject({
      method: 'POST',
      url: `/v1/operator/orders/${orderId}/support-handle`,
      headers: { authorization: 'Bearer operator-secret' },
      payload: { ...body, actor_id: 'someone-else' },
    });
    expect(response.statusCode).toBe(201);
    expect(issueSupportHandle).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 'support-1' }),
    );
  });

  it('refuses unknown, unpaid, and redeemed orders', async () => {
    const issueSupportHandle = vi.fn<CommerceStore['issueSupportHandle']>(
      async () => 'ok',
    );
    server = supportServer(issueSupportHandle);
    const call = () =>
      server!.inject({
        method: 'POST',
        url: `/v1/operator/orders/${orderId}/support-handle`,
        headers: { authorization: 'Bearer operator-secret' },
        payload: body,
      });

    issueSupportHandle.mockResolvedValueOnce('not_found');
    const missing = await call();
    expect(missing.statusCode).toBe(404);

    issueSupportHandle.mockResolvedValueOnce('payment_not_confirmed');
    const unpaid = await call();
    expect(unpaid.statusCode).toBe(409);
    expect(unpaid.json()).toMatchObject({ code: 'conflict' });

    issueSupportHandle.mockResolvedValueOnce('claim_not_redeemable');
    const redeemed = await call();
    expect(redeemed.statusCode).toBe(409);
    expect(redeemed.json()).toMatchObject({ code: 'conflict' });
  });

  it('rejects a malformed body and an invalid order id', async () => {
    const issueSupportHandle = vi.fn<CommerceStore['issueSupportHandle']>(
      async () => 'ok',
    );
    server = supportServer(issueSupportHandle);
    const invalidBody = await server.inject({
      method: 'POST',
      url: `/v1/operator/orders/${orderId}/support-handle`,
      headers: { authorization: 'Bearer operator-secret' },
      payload: { reason: '' },
    });
    expect(invalidBody.statusCode).toBe(400);
    const invalidId = await server.inject({
      method: 'POST',
      url: '/v1/operator/orders/not-a-uuid/support-handle',
      headers: { authorization: 'Bearer operator-secret' },
      payload: body,
    });
    expect(invalidId.statusCode).toBe(404);
    expect(issueSupportHandle).not.toHaveBeenCalled();
  });
});

describe('creator alert and notification routes', () => {
  const alert: AlertRecord = {
    type: 'confirmation_pending',
    orderId: '33333333-3333-3333-3333-333333333333',
    createdAt: new Date('2026-03-01T00:00:00Z'),
    attempts: 2,
    deliveredAt: null,
    lastError: 'creator timed out',
  };

  function serverWith(
    notifications: CreatorApiDependencies['notifications'],
    alerts: AlertRecord[] = [],
  ): FastifyInstance {
    return createServer({
      store: {} as CommerceStore,
      offers: offers(),
      reads: {
        ...emptyReads(),
        listAlerts: vi.fn<CreatorReadStore['listAlerts']>(async () => alerts),
      },
      ledger: { balance: vi.fn() } as unknown as Ledger,
      notifications,
      creator: {
        reserve: vi.fn(),
        confirm: vi.fn(),
        checkAvailability: vi.fn(async () => ({ available: true as const })),
        probeEndpoint: vi.fn(),
        testEndpoint: vi.fn(async () => ({
          availability: { outcome: 'not_answering' as const },
          checkoutUrls: [],
        })),
      } satisfies CreatorService,
      connections: inMemoryConnections(),
      handles: {} as PurchaseHandleSigner,
      encryption: {} as CommerceEncryption,
      hashToken: (raw) => `hashed:${raw}`,
    });
  }

  it('lists the authenticated creator alerts newest first', async () => {
    server = serverWith(
      {
        get: vi.fn(async () => ({ email: null })),
        set: vi.fn(async () => ({ email: null })),
      },
      [alert],
    );
    const response = await server.inject({
      method: 'GET',
      url: `/v1/alerts?limit=10&project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      alerts: [
        {
          type: 'confirmation_pending',
          order_id: alert.orderId,
          created_at: '2026-03-01T00:00:00.000Z',
          attempts: 2,
          delivered_at: null,
          last_error: 'creator timed out',
        },
      ],
    });
  });

  it('binds and clears the notification email for the authenticated creator', async () => {
    const notifications = {
      get: vi.fn(async () => ({ email: 'o****@example.com' })),
      set: vi.fn(async () => ({ email: 'o****@example.com' })),
    };
    server = serverWith(notifications);
    const bound = await server.inject({
      method: 'PUT',
      url: '/v1/notifications',
      headers: { authorization: 'Bearer creator-token' },
      payload: { email: '  owner@example.com ' },
    });
    expect(bound.statusCode).toBe(200);
    expect(notifications.set).toHaveBeenCalledWith(
      'creator-1',
      'owner@example.com',
    );

    const cleared = await server.inject({
      method: 'PUT',
      url: '/v1/notifications',
      headers: { authorization: 'Bearer creator-token' },
      payload: { email: null },
    });
    expect(cleared.statusCode).toBe(200);
    expect(notifications.set).toHaveBeenLastCalledWith('creator-1', null);
  });

  it('reads the masked notification email for the authenticated creator', async () => {
    const notifications = {
      get: vi.fn(async () => ({ email: 'o****@example.com' })),
      set: vi.fn(async () => ({ email: null })),
    };
    server = serverWith(notifications);
    const response = await server.inject({
      method: 'GET',
      url: '/v1/notifications',
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ email: 'o****@example.com' });
    expect(notifications.get).toHaveBeenCalledWith('creator-1');
    expect(JSON.stringify(response.json())).not.toContain('owner');
  });

  it('requires an API token to read the notification email', async () => {
    const notifications = {
      get: vi.fn(async () => ({ email: null })),
      set: vi.fn(async () => ({ email: null })),
    };
    server = serverWith(notifications);
    const response = await server.inject({
      method: 'GET',
      url: '/v1/notifications',
    });
    expect(response.statusCode).toBe(401);
    expect(notifications.get).not.toHaveBeenCalled();
  });

  it('rejects a malformed notification email without storing it', async () => {
    const notifications = {
      get: vi.fn(async () => ({ email: null })),
      set: vi.fn(async () => ({ email: null })),
    };
    server = serverWith(notifications);
    const response = await server.inject({
      method: 'PUT',
      url: '/v1/notifications',
      headers: { authorization: 'Bearer creator-token' },
      payload: { email: 'not-an-email' },
    });
    expect(response.statusCode).toBe(400);
    expect(notifications.set).not.toHaveBeenCalled();
  });
});

describe('deployment contract', () => {
  it('refuses to start in production without TRUST_PROXY', () => {
    expect(() => parseTrustProxy(undefined, { production: true })).toThrow(
      'TRUST_PROXY must be set in production; use TRUST_PROXY=none when no proxy terminates TLS',
    );
    expect(() => parseTrustProxy('   ', { production: true })).toThrow(
      /TRUST_PROXY/,
    );
  });

  it('accepts TRUST_PROXY=none as the explicit no-proxy contract', () => {
    expect(parseTrustProxy('none', { production: true })).toBe(false);
    expect(parseTrustProxy('none')).toBe(false);
    expect(parseTrustProxy('false', { production: true })).toBe(false);
  });

  it('refuses TRUST_PROXY=true in every environment', () => {
    expect(() => parseTrustProxy('true')).toThrow(/TRUST_PROXY=true/);
    expect(() => parseTrustProxy('true', { production: true })).toThrow(
      /TRUST_PROXY=true/,
    );
  });

  it('trusts only the proxy addresses it is given', () => {
    expect(parseTrustProxy('127.0.0.1, 10.0.0.0/8')).toEqual([
      '127.0.0.1',
      '10.0.0.0/8',
    ]);
  });

  it('counts and warns once when X-Forwarded-For arrives without a trusted proxy', async () => {
    const lines: string[] = [];
    server = app(
      offers(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {},
      {
        trustProxy: false,
        logger: {
          level: 'warn',
          stream: {
            write: (line: string) => {
              lines.push(line);
            },
          },
        },
      },
    );
    const first = await server.inject({
      method: 'GET',
      url: '/v1/plans',
      headers: { 'x-forwarded-for': '203.0.113.7' },
    });
    const second = await server.inject({
      method: 'GET',
      url: '/v1/plans',
      headers: { 'x-forwarded-for': '203.0.113.8' },
    });
    expect(first.statusCode).toBe(401);
    expect(second.statusCode).toBe(401);
    expect(
      lines.filter((line) => line.includes('X-Forwarded-For')),
    ).toHaveLength(1);
    const rendered = await server.inject({ method: 'GET', url: '/metrics' });
    expect(rendered.body).toMatch(
      /^hummingbird_forwarded_for_ignored_total 2$/m,
    );
  });

  it('uses the socket address when no proxy is trusted, not the forwarded one', async () => {
    const fixture = purchaseServer({ trustProxy: false });
    server = fixture.server;
    const response = await server.inject({
      method: 'POST',
      url: '/v1/public/claims/redeem',
      headers: { 'x-forwarded-for': '203.0.113.7' },
      payload: { claim_code: 'ABCDEF' },
    });
    expect(response.statusCode).toBe(404);
    expect(fixture.store.redeemClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        clientHash: createHash('sha256').update('127.0.0.1').digest('hex'),
      }),
    );
  });

  it('serves a live public project page and hides a missing or non-live one', async () => {
    const fixture = purchaseServer();
    server = fixture.server;
    const projectMeta = {
      public_id: 'pub_project_1',
      name: 'Default',
      status: 'live' as const,
      theme: 'exhibit' as const,
      accent: 'sky' as const,
      mark_url: 'https://media.example/mark.png',
      cover_url: 'https://media.example/cover.png',
      intro_video_url: null,
      list_layout: null,
      cover_style: null,
    };
    const offer = {
      snapshot: {
        sellableItemId: 'item-id',
        creatorId: 'creator-id',
        projectId,
        slug: 'starter-pack',
        productRef: 'starter-product',
        planVersionId: 'plan-v1',
        creatorConnectionId: 'creator-connection',
        endpointUrl: 'https://creator.example/fulfillment',
        priceMinor: 500,
        currency: 'USD',
        quota: 100,
        quotaUnit: 'credits',
        validitySeconds: 86_400,
        metadata: {
          name: 'Starter',
          description: '',
          image_url: 'https://example.test/item.png',
        },
      },
      linkId: 'starter-pack',
      coverUrl: 'https://media.example/offer.png',
      videoUrl: null,
      galleryUrls: ['https://media.example/gallery-1.png'],
      galleryLayout: null,
      offerPosition: 1,
      project: projectMeta,
      projectStatus: 'live' as const,
      projectConfig: {
        sandbox: emptyModeConfig,
        live: liveModeConfig,
      },
      plan: { paid: true, within_live_slots: true },
      offerStage: 'published' as const,
      offerServiceUrl: null,
    };
    vi.mocked(fixture.store.findPublicProject).mockResolvedValueOnce({
      sellerName: 'Willow Labs',
      project: projectMeta,
      offers: [
        offer,
        {
          ...offer,
          snapshot: {
            ...offer.snapshot,
            slug: 'archived',
            metadata: { ...offer.snapshot.metadata, name: 'Archived' },
          },
          linkId: 'archived-link',
          offerStage: 'archived' as const,
        },
      ],
    });
    const response = await server.inject({
      method: 'GET',
      url: '/v1/public/projects/pub_project_1',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      public_id: 'pub_project_1',
      name: 'Default',
      seller_name: 'Willow Labs',
      theme: 'exhibit',
      accent: 'sky',
      mark_url: 'https://media.example/mark.png',
      cover_url: 'https://media.example/cover.png',
      intro_video_url: null,
      list_layout: null,
      cover_style: null,
      offers: [
        {
          link_id: 'starter-pack',
          slug: 'starter-pack',
          name: 'Starter',
          cover_url: 'https://media.example/offer.png',
          gallery_layout: null,
          offer_position: 1,
          price_minor: 500,
          currency: 'USD',
          quota: 100,
          quota_unit: 'credits',
          validity_seconds: 86_400,
          availability: 'available',
          purchasable: true,
        },
      ],
    });

    const missing = await server.inject({
      method: 'GET',
      url: '/v1/public/projects/missing',
    });
    expect(missing.statusCode).toBe(404);

    vi.mocked(fixture.store.findPublicProject).mockResolvedValueOnce({
      project: { ...projectMeta, status: 'sandbox' },
      offers: [],
    });
    const hidden = await server.inject({
      method: 'GET',
      url: '/v1/public/projects/pub_project_1',
    });
    expect(hidden.statusCode).toBe(404);
  });

  it('keeps the purchase cookie Secure only when a trusted proxy reports HTTPS', async () => {
    const checkout = {
      method: 'POST' as const,
      url: '/v1/public/checkouts',
      headers: {
        'x-forwarded-for': '203.0.113.7',
        'x-forwarded-proto': 'https',
      },
      payload: {
        sellable_item_link_id: 'starter-pack',
        idempotency_key: '11111111-1111-4111-8111-111111111111',
      },
    };
    const trusted = purchaseServer({ trustProxy: ['127.0.0.1'] });
    server = trusted.server;
    const secure = await server.inject(checkout);
    expect(secure.statusCode).toBe(200);
    expect(responseCookies(secure)[0]).toContain('Secure');

    await server.close();
    const untrusted = purchaseServer({ trustProxy: false });
    server = untrusted.server;
    const plain = await server.inject(checkout);
    expect(plain.statusCode).toBe(200);
    expect(responseCookies(plain)[0]).not.toContain('Secure');
  });

  it('marks the purchase, recovery, auth and creator responses no-store', async () => {
    const fixture = purchaseServer();
    server = fixture.server;
    const responses = await Promise.all([
      server.inject({
        method: 'POST',
        url: '/v1/public/checkouts',
        payload: {
          sellable_item_link_id: 'starter-pack',
          idempotency_key: '11111111-1111-4111-8111-111111111111',
        },
      }),
      server.inject({
        method: 'GET',
        url: '/v1/public/purchase',
        headers: {
          cookie: `hb_purchase=${encodeURIComponent(fixture.statusHandle)}`,
        },
      }),
      server.inject({
        method: 'POST',
        url: '/v1/public/claims/preview',
        payload: { claim_code: 'ABCDEF' },
      }),
      server.inject({
        method: 'POST',
        url: '/v1/public/claims/redeem',
        payload: { claim_code: 'ABCDEF' },
      }),
      server.inject({
        method: 'POST',
        url: '/v1/public/purchase-recovery',
        payload: {},
      }),
      server.inject({
        method: 'POST',
        url: '/v1/public/purchase-recovery/verify',
        payload: {},
      }),
      server.inject({
        method: 'GET',
        url: '/v1/public/items/starter-pack',
      }),
      server.inject({ method: 'GET', url: '/v1/plans' }),
    ]);
    for (const response of responses)
      expect(response.headers['cache-control']).toBe('no-store');

    const token = createPayloadSigner('k'.repeat(32)).sign({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      exp: Date.now() + 60_000,
    });
    await server.close();
    server = app(offers(), undefined, emptyReads(), {
      providers: [
        {
          id: 'oidc',
          label: 'OIDC',
          identity: {
            authorizationUrl: vi.fn(
              async () => 'https://issuer.example/authorize',
            ),
            exchange: vi.fn(async () => ({
              issuer: 'https://issuer.example',
              subject: 'subject-1',
              email: 'owner@example.com',
              emailVerified: true,
            })),
          },
          loginPath: '/auth/login/oidc',
          callbackPath: '/auth/oidc/callback',
          redirectUri: 'https://api.example/auth/callback',
          defaultCallbackPath: '/auth/callback',
          pendingCookie: 'hb_oidc',
        },
      ],
      signer: createPayloadSigner('k'.repeat(32)),
      dashboardUrl: 'https://dash.example/',
    });
    const me = await server.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { cookie: `hb_session=${encodeURIComponent(token)}` },
    });
    expect(me.statusCode).toBe(401);
    expect(me.headers['cache-control']).toBe('no-store');

    const health = await server.inject({ method: 'GET', url: '/healthz' });
    expect(health.statusCode).toBe(200);
    expect(health.headers['cache-control']).toBeUndefined();
  });

  it('refuses a metrics scrape that arrived through the edge', async () => {
    server = app(offers());
    await server.inject({ method: 'GET', url: '/v1/plans' });
    const edge = await server.inject({
      method: 'GET',
      url: '/metrics',
      headers: { 'x-forwarded-for': '203.0.113.7' },
    });
    expect(edge.statusCode).toBe(404);
    expect(edge.body).not.toContain('http_requests_total');
    const direct = await server.inject({ method: 'GET', url: '/metrics' });
    expect(direct.statusCode).toBe(200);
    expect(direct.body).toContain('http_requests_total');
  });
});

describe('off-platform ticket routes', () => {
  const token = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0UvW';
  const tokenHash = createHash('sha256').update(token).digest('hex');

  function ticket(overrides: Partial<TicketRecord> = {}): TicketRecord {
    return {
      id: 'ticket-1',
      creatorId: 'creator-1',
      projectId,
      sellableItemId: '22222222-2222-4222-8222-222222222222',
      orderId: '33333333-3333-4333-8333-333333333333',
      tokenHash,
      tokenNonce: 'nonce-1',
      state: 'active',
      spendKind: null,
      attestorId: 'creator-1',
      amountMinor: 500,
      currency: 'USD',
      paymentCode: null,
      channel: 'wechat',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      expiresAt: new Date('2030-01-31T00:00:00Z'),
      spentAt: null,
      quota: 100,
      quotaUnit: 'credits',
      validitySeconds: 86_400,
      itemName: 'Starter',
      itemDescription: 'A starter item',
      itemImageUrl: 'https://creator.example/image.png',
      sellerName: 'Seller',
      ...overrides,
    };
  }

  /** A creator adapter the ticket path must never call. */
  function forbiddenCreator() {
    const fail = () =>
      vi.fn(async () => {
        throw new Error('creator is not part of the ticket path');
      });
    return {
      reserve: fail(),
      confirm: fail(),
      checkAvailability: fail(),
      probeEndpoint: fail(),
      testEndpoint: fail(),
    };
  }

  function expectNoCreatorCalls(creator: ReturnType<typeof forbiddenCreator>) {
    expect(creator.reserve).not.toHaveBeenCalled();
    expect(creator.confirm).not.toHaveBeenCalled();
    expect(creator.checkAvailability).not.toHaveBeenCalled();
    expect(creator.probeEndpoint).not.toHaveBeenCalled();
    expect(creator.testEndpoint).not.toHaveBeenCalled();
  }

  function ticketStore(overrides: Record<string, unknown> = {}) {
    return {
      findTicketByTokenHash: vi.fn(async () => null),
      findTicketItem: vi.fn(async () => null),
      createTicket: vi.fn(),
      findTicketByMintKey: vi.fn(async () => null),
      claimTicketMint: vi.fn(async () => ({ status: 'claimed' as const })),
      releaseTicketMint: vi.fn(async () => undefined),
      expireTicket: vi.fn(async () => undefined),
      expireTickets: vi.fn(async () => 0),
      spendTicket: vi.fn(async () => ({ status: 'spent' as const })),
      findClaimCodeByOrder: vi.fn(async () => null),
      createIntegrationLink: vi.fn(),
      listIntegrationLinks: vi.fn(async () => []),
      revokeIntegrationLink: vi.fn(async () => null),
      findIntegrationLinkByTokenHash: vi.fn(async () => null),
      findClaimPreview: vi.fn(async () => null),
      redeemClaim: vi.fn(async () => ({ status: 'not_found' as const })),
      ...overrides,
    } as unknown as CommerceStore;
  }

  it('refuses a mint without an API token and writes nothing', async () => {
    const store = ticketStore();
    const creator = forbiddenCreator();
    server = creatorServer(inMemoryConnections(), creator, { store });
    const response = await server.inject({
      method: 'POST',
      url: '/v1/tickets',
      payload: {
        project_id: projectId,
        sellable_item_id: '22222222-2222-4222-8222-222222222222',
        idempotency_key: '44444444-4444-4444-8444-444444444444',
      },
    });
    expect(response.statusCode).toBe(401);
    expect(store.findTicketItem).not.toHaveBeenCalled();
    expect(store.createTicket).not.toHaveBeenCalled();
    expectNoCreatorCalls(creator);
  });

  it("refuses a mint naming another tenant's item and writes nothing", async () => {
    const store = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store });
    const response = await server.inject({
      method: 'POST',
      url: '/v1/tickets',
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        sellable_item_id: '22222222-2222-4222-8222-222222222222',
        idempotency_key: '44444444-4444-4444-8444-444444444444',
      },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      code: 'not_found',
      message: 'item not found',
    });
    expect(store.createTicket).not.toHaveBeenCalled();
  });

  it('answers a repeated mint for a spent ticket with a conflict, not a server error', async () => {
    const store = ticketStore({
      findTicketByMintKey: vi.fn(async () =>
        ticket({ state: 'spent', tokenNonce: null, tokenHash: null }),
      ),
    });
    server = creatorServer(inMemoryConnections(), {}, { store });
    const response = await server.inject({
      method: 'POST',
      url: '/v1/tickets',
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        sellable_item_id: '22222222-2222-4222-8222-222222222222',
        idempotency_key: '44444444-4444-4444-8444-444444444444',
      },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'conflict',
      message: 'ticket link is no longer available',
    });
    expect(store.createTicket).not.toHaveBeenCalled();
  });

  it('issues a claim code for an item and returns nothing else', async () => {
    const store = ticketStore({
      findTicketByMintKey: vi.fn(async () =>
        ticket({
          state: 'spent',
          spendKind: 'claim_code',
          tokenNonce: null,
          tokenHash: null,
        }),
      ),
      findClaimCodeByOrder: vi.fn(async () => ({
        id: 'claim-1',
        ciphertext: claimEncryption.encrypt('HB-9F2C-4471'),
      })),
    });
    server = creatorServer(inMemoryConnections(), {}, { store });
    const response = await server.inject({
      method: 'POST',
      url: '/v1/items/22222222-2222-4222-8222-222222222222/claim-code',
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        idempotency_key: '44444444-4444-4444-8444-444444444444',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ claim_code: 'HB-9F2C-4471' });
    expect(store.createTicket).not.toHaveBeenCalled();
    expect(store.spendTicket).not.toHaveBeenCalled();
  });

  it('accepts a non-UUID transaction number as the claim-code idempotency key', async () => {
    const store = ticketStore({
      findTicketByMintKey: vi.fn(async () =>
        ticket({
          state: 'spent',
          spendKind: 'claim_code',
          tokenNonce: null,
          tokenHash: null,
        }),
      ),
      findClaimCodeByOrder: vi.fn(async () => ({
        id: 'claim-1',
        ciphertext: claimEncryption.encrypt('HB-9F2C-4471'),
      })),
    });
    server = creatorServer(inMemoryConnections(), {}, { store });
    const response = await server.inject({
      method: 'POST',
      url: '/v1/items/22222222-2222-4222-8222-222222222222/claim-code',
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        idempotency_key: 'SHOP-2026-000123',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ claim_code: 'HB-9F2C-4471' });
  });

  it('refuses a claim-code idempotency key shorter than 8, longer than 128, or not printable ASCII', async () => {
    const store = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store });
    const keys = [
      '1234567',
      'a'.repeat(129),
      'valid-key\nwith-newline',
      'café-key',
    ];
    for (const key of keys) {
      const response = await server.inject({
        method: 'POST',
        url: '/v1/items/22222222-2222-4222-8222-222222222222/claim-code',
        headers: { authorization: 'Bearer creator-token' },
        payload: {
          project_id: projectId,
          idempotency_key: key,
        },
      });
      expect(response.statusCode).toBe(400);
      expect(store.findTicketByMintKey).not.toHaveBeenCalled();
      expect(store.createTicket).not.toHaveBeenCalled();
      expect(store.spendTicket).not.toHaveBeenCalled();
    }
  });

  it('accepts claim-code idempotency keys of exactly 8 and 128 printable ASCII characters', async () => {
    const store = ticketStore({
      findTicketByMintKey: vi.fn(async () =>
        ticket({
          state: 'spent',
          spendKind: 'claim_code',
          tokenNonce: null,
          tokenHash: null,
        }),
      ),
      findClaimCodeByOrder: vi.fn(async () => ({
        id: 'claim-1',
        ciphertext: claimEncryption.encrypt('HB-9F2C-4471'),
      })),
    });
    server = creatorServer(inMemoryConnections(), {}, { store });
    for (const key of ['12345678', 'a'.repeat(128)]) {
      const response = await server.inject({
        method: 'POST',
        url: '/v1/items/22222222-2222-4222-8222-222222222222/claim-code',
        headers: { authorization: 'Bearer creator-token' },
        payload: {
          project_id: projectId,
          idempotency_key: key,
        },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ claim_code: 'HB-9F2C-4471' });
    }
  });

  it('keeps the ticket route on the UUID idempotency key', async () => {
    const store = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store });
    const response = await server.inject({
      method: 'POST',
      url: '/v1/tickets',
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        sellable_item_id: '22222222-2222-4222-8222-222222222222',
        idempotency_key: 'SHOP-2026-000123',
      },
    });
    expect(response.statusCode).toBe(400);
    expect(store.findTicketByMintKey).not.toHaveBeenCalled();
  });

  it('refuses a claim-code issue without an API token and writes nothing', async () => {
    const store = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store });
    const response = await server.inject({
      method: 'POST',
      url: '/v1/items/22222222-2222-4222-8222-222222222222/claim-code',
      payload: {
        project_id: projectId,
        idempotency_key: '44444444-4444-4444-8444-444444444444',
      },
    });
    expect(response.statusCode).toBe(401);
    expect(store.findTicketByMintKey).not.toHaveBeenCalled();
    expect(store.spendTicket).not.toHaveBeenCalled();
  });

  it('refuses a claim-code issue for a malformed item id before any lookup', async () => {
    const store = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store });
    const response = await server.inject({
      method: 'POST',
      url: '/v1/items/not-an-item/claim-code',
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        idempotency_key: '44444444-4444-4444-8444-444444444444',
      },
    });
    expect(response.statusCode).toBe(404);
    expect(store.findTicketByMintKey).not.toHaveBeenCalled();
  });

  it('answers every ticket route with one generic refusal and no cached copy', async () => {
    const store = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store });

    const routes: { method: 'GET' | 'POST'; url: string }[] = [
      { method: 'GET', url: `/v1/public/tickets/${token}` },
      { method: 'POST', url: `/v1/public/tickets/${token}/redeem` },
      { method: 'POST', url: `/v1/public/tickets/${token}/claim-code` },
    ];
    for (const route of routes) {
      const response = await server.inject(route);
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({
        code: 'not_found',
        message: 'ticket not found',
      });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['referrer-policy']).toBe('no-referrer');
      expect(response.body).not.toContain(token);
    }
  });

  it("shows an unredeemed claim code's item and hidden facts without the code", async () => {
    const store = ticketStore({
      findClaimPreview: vi.fn(async () => ({
        itemName: 'Starter',
        itemDescription: 'A starter item',
        itemImageUrl: 'https://creator.example/image.png',
        priceMinor: 500,
        currency: 'USD',
        quota: 100,
        quotaUnit: 'credits',
        validitySeconds: 86_400,
        sellerName: 'Seller',
        endpointUrl: 'https://creator.example/api',
        createdAt: new Date('2026-01-01T00:00:00Z'),
      })),
    });
    server = creatorServer(inMemoryConnections(), {}, { store });
    const response = await server.inject({
      method: 'POST',
      url: '/v1/public/claims/preview',
      payload: { claim_code: 'ABC-123' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      name: 'Starter',
      description: 'A starter item',
      image_url: 'https://creator.example/image.png',
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      seller_name: 'Seller',
      endpoint_url: 'https://creator.example/api',
      created_at: '2026-01-01T00:00:00.000Z',
    });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.body).not.toContain('ABC-123');
    expect(response.body).not.toContain(
      createHash('sha256').update('ABC-123').digest('hex'),
    );
    expect(store.findClaimPreview).toHaveBeenCalledWith({
      codeHash: createHash('sha256').update('ABC-123').digest('hex'),
    });
    expect(store.redeemClaim).not.toHaveBeenCalled();
  });

  it('answers unknown and already redeemed claim previews with one generic refusal', async () => {
    const store = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store });
    const response = await server.inject({
      method: 'POST',
      url: '/v1/public/claims/preview',
      payload: { claim_code: 'MISSING' },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      code: 'not_found',
      message: 'claim not found',
    });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(store.redeemClaim).not.toHaveBeenCalled();
  });

  it('refuses a malformed claim preview body without a lookup', async () => {
    const store = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store });
    const malformed = await server.inject({
      method: 'POST',
      url: '/v1/public/claims/preview',
      payload: {},
    });
    expect(malformed.statusCode).toBe(400);
    expect(store.findClaimPreview).not.toHaveBeenCalled();
  });

  it('limits claim preview requests to 60 a minute per client', async () => {
    const store = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store });
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const response = await server.inject({
        method: 'POST',
        url: '/v1/public/claims/preview',
        payload: { claim_code: 'MISSING' },
      });
      expect(response.statusCode, `attempt ${attempt}`).toBe(404);
    }
    const limited = await server.inject({
      method: 'POST',
      url: '/v1/public/claims/preview',
      payload: { claim_code: 'MISSING' },
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ code: 'rate_limited' });
  });

  it('refuses a malformed token without looking it up', async () => {
    const store = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store });
    const response = await server.inject({
      method: 'GET',
      url: '/v1/public/tickets/too-short',
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      code: 'not_found',
      message: 'ticket not found',
    });
    expect(store.findTicketByTokenHash).not.toHaveBeenCalled();
  });

  it('shows one active ticket without its link and never returns the token', async () => {
    const store = ticketStore({
      findTicketByTokenHash: vi.fn(async () => ticket()),
    });
    server = creatorServer(inMemoryConnections(), {}, { store });
    const response = await server.inject({
      method: 'GET',
      url: `/v1/public/tickets/${token}`,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      name: 'Starter',
      description: 'A starter item',
      image_url: 'https://creator.example/image.png',
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      seller_name: 'Seller',
      channel: 'wechat',
      expires_at: '2030-01-31T00:00:00.000Z',
    });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.body).not.toContain(token);
    expect(response.body).not.toContain(tokenHash);
  });

  it('spends a ticket once by direct redeem and answers no-store', async () => {
    const store = ticketStore({
      findTicketByTokenHash: vi.fn(async () => ticket()),
      spendTicket: vi.fn(async () => ({
        status: 'spent' as const,
        entitlementId: 'entitlement-1',
        expiresAt: new Date('2026-01-02T00:00:00Z'),
      })),
    });
    const creator = forbiddenCreator();
    server = creatorServer(inMemoryConnections(), creator, { store });
    const response = await server.inject({
      method: 'POST',
      url: `/v1/public/tickets/${token}/redeem`,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      entitlement_id: 'entitlement-1',
      expires_at: '2026-01-02T00:00:00.000Z',
      access_secret: expect.any(String),
    });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).not.toContain(token);
    expectNoCreatorCalls(creator);
  });

  it('generates a claim code once and never an access secret', async () => {
    const store = ticketStore({
      findTicketByTokenHash: vi.fn(async () => ticket()),
      spendTicket: vi.fn(async () => ({
        status: 'spent' as const,
        claimId: 'claim-1',
      })),
    });
    const creator = forbiddenCreator();
    server = creatorServer(inMemoryConnections(), creator, { store });
    const response = await server.inject({
      method: 'POST',
      url: `/v1/public/tickets/${token}/claim-code`,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ claim_code: expect.any(String) });
    expect(response.json()).not.toHaveProperty('access_secret');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).not.toContain(token);
    expectNoCreatorCalls(creator);
  });

  it('adds the redeemed ticket handle to the list and omits it from JSON', async () => {
    const ticketHandles = createPurchaseHandleSigner('v1', '22'.repeat(32));
    const signed = ticketHandles.sign('ticket-handle-nonce');
    const store = ticketStore({
      findTicketByTokenHash: vi.fn(async () => ticket()),
      spendTicket: vi.fn(async () => ({
        status: 'spent' as const,
        entitlementId: 'entitlement-1',
        expiresAt: new Date('2026-01-02T00:00:00Z'),
      })),
      ensurePurchaseHandle: vi.fn(async () => ({
        handleHash: signed.hash,
        nonceCiphertext: claimEncryption.encrypt('ticket-handle-nonce'),
        keyVersion: 'v1',
      })),
    });
    const creator = forbiddenCreator();
    server = creatorServer(inMemoryConnections(), creator, {
      store,
      handles: ticketHandles,
    });
    const response = await server.inject({
      method: 'POST',
      url: `/v1/public/tickets/${token}/redeem`,
      headers: {
        cookie: `hb_purchase=${encodeURIComponent(JSON.stringify(['older-handle']))}`,
        'sec-fetch-site': 'same-origin',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      entitlement_id: 'entitlement-1',
      access_secret: expect.any(String),
    });
    expect(response.json()).not.toHaveProperty('purchase_handle');
    const cookie = responseCookies(response).find((value) =>
      value.startsWith('hb_purchase='),
    );
    expect(cookie).toContain('Path=/v1/public;');
    const value = cookie?.split(';')[0]?.slice('hb_purchase='.length) ?? '';
    expect(JSON.parse(decodeURIComponent(value))).toEqual([
      signed.raw,
      'older-handle',
    ]);
    expectNoCreatorCalls(creator);
  });

  it('adds the ticket claim-code handle to the list and returns only the claim code', async () => {
    const ticketHandles = createPurchaseHandleSigner('v1', '22'.repeat(32));
    const signed = ticketHandles.sign('ticket-claim-nonce');
    const store = ticketStore({
      findTicketByTokenHash: vi.fn(async () => ticket()),
      spendTicket: vi.fn(async () => ({
        status: 'spent' as const,
        claimId: 'claim-1',
      })),
      ensurePurchaseHandle: vi.fn(async () => ({
        handleHash: signed.hash,
        nonceCiphertext: claimEncryption.encrypt('ticket-claim-nonce'),
        keyVersion: 'v1',
      })),
    });
    const creator = forbiddenCreator();
    server = creatorServer(inMemoryConnections(), creator, {
      store,
      handles: ticketHandles,
    });
    const response = await server.inject({
      method: 'POST',
      url: `/v1/public/tickets/${token}/claim-code`,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ claim_code: expect.any(String) });
    expect(response.json()).not.toHaveProperty('purchase_handle');
    const cookie = responseCookies(response).find((value) =>
      value.startsWith('hb_purchase='),
    );
    expect(cookie).toContain('Path=/v1/public;');
    const value = cookie?.split(';')[0]?.slice('hb_purchase='.length) ?? '';
    expect(JSON.parse(decodeURIComponent(value))).toEqual([signed.raw]);
    expectNoCreatorCalls(creator);
  });

  it('records an external payment code on the sale and returns only the claim code', async () => {
    const store = ticketStore({
      findTicketItem: vi.fn(async () => ({
        creatorId: 'creator-1',
        projectId,
        projectStatus: 'live' as const,
        projectConfig: {
          sandbox: {
            service_url: null,
            payment_paths: [],
            checkout_url: null,
            params: {},
          },
          live: {
            service_url: null,
            payment_paths: ['direct_sale'],
            checkout_url: null,
            params: {},
          },
        },
        plan: { paid: true, within_live_slots: true },
        offerStage: 'published' as const,
        sellableItemId: '22222222-2222-4222-8222-222222222222',
        slug: 'demo-item',
        productRef: 'product-1',
        planVersionId: '11111111-1111-4111-8111-111111111111',
        planCurrent: true,
        creatorConnectionId: 'connection-1',
        endpointUrl: 'https://creator.example/metadata',
        priceMinor: 500,
        currency: 'USD',
        quota: 100,
        quotaUnit: 'credits',
        validitySeconds: 86_400,
        displayMetadata: {
          name: 'Starter',
          description: 'A starter item',
          image_url: 'https://creator.example/image.png',
        },
        publishedAt: new Date('2026-01-01T00:00:00Z'),
      })),
      createTicket: vi.fn(async () =>
        ticket({ state: 'active', paymentCode: 'WX-2026-000123' }),
      ),
      findTicketByTokenHash: vi.fn(async () => ticket()),
      spendTicket: vi.fn(async () => ({
        status: 'spent' as const,
        claimId: 'claim-1',
      })),
      findClaimCodeByOrder: vi.fn(async () => ({
        id: 'claim-1',
        ciphertext: claimEncryption.encrypt('HB-9F2C-4471'),
      })),
    });
    const creator = forbiddenCreator();
    server = creatorServer(inMemoryConnections(), creator, { store });
    const response = await server.inject({
      method: 'POST',
      url: '/v1/items/22222222-2222-4222-8222-222222222222/claim-code',
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        idempotency_key: '44444444-4444-4444-8444-444444444444',
        payment_code: '  WX-2026-000123  ',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ claim_code: expect.any(String) });
    expect(store.createTicket).toHaveBeenCalledWith(
      expect.objectContaining({ paymentCode: 'WX-2026-000123' }),
    );
    expect(response.body).not.toContain('WX-2026-000123');
    expectNoCreatorCalls(creator);
  });

  it('refuses a payment code that is empty, too long or not printable ASCII', async () => {
    const store = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store });
    for (const paymentCode of [
      '',
      '   ',
      'a'.repeat(129),
      'code\nline',
      'café',
    ]) {
      const response = await server.inject({
        method: 'POST',
        url: '/v1/items/22222222-2222-4222-8222-222222222222/claim-code',
        headers: { authorization: 'Bearer creator-token' },
        payload: {
          project_id: projectId,
          idempotency_key: '44444444-4444-4444-8444-444444444444',
          payment_code: paymentCode,
        },
      });
      expect(response.statusCode).toBe(400);
      expect(store.createTicket).not.toHaveBeenCalled();
    }
  });

  it('returns the payment code on a minted ticket link', async () => {
    const store = ticketStore({
      findTicketItem: vi.fn(async () => ({
        creatorId: 'creator-1',
        projectId,
        projectStatus: 'live' as const,
        projectConfig: {
          sandbox: {
            service_url: null,
            payment_paths: [],
            checkout_url: null,
            params: {},
          },
          live: {
            service_url: null,
            payment_paths: ['direct_sale'],
            checkout_url: null,
            params: {},
          },
        },
        plan: { paid: true, within_live_slots: true },
        offerStage: 'published' as const,
        sellableItemId: '22222222-2222-4222-8222-222222222222',
        slug: 'demo-item',
        productRef: 'product-1',
        planVersionId: '11111111-1111-4111-8111-111111111111',
        planCurrent: true,
        creatorConnectionId: 'connection-1',
        endpointUrl: 'https://creator.example/metadata',
        priceMinor: 500,
        currency: 'USD',
        quota: 100,
        quotaUnit: 'credits',
        validitySeconds: 86_400,
        displayMetadata: {
          name: 'Starter',
          description: 'A starter item',
          image_url: 'https://creator.example/image.png',
        },
        publishedAt: new Date('2026-01-01T00:00:00Z'),
      })),
      createTicket: vi.fn(async () =>
        ticket({ state: 'active', paymentCode: 'WX-2026-000123' }),
      ),
    });
    const creator = forbiddenCreator();
    server = creatorServer(inMemoryConnections(), creator, { store });
    const response = await server.inject({
      method: 'POST',
      url: '/v1/tickets',
      headers: { authorization: 'Bearer creator-token' },
      payload: {
        project_id: projectId,
        sellable_item_id: '22222222-2222-4222-8222-222222222222',
        idempotency_key: '44444444-4444-4444-8444-444444444444',
        payment_code: 'WX-2026-000123',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      state: 'active',
      payment_code: 'WX-2026-000123',
    });
    expect(store.createTicket).toHaveBeenCalledWith(
      expect.objectContaining({ paymentCode: 'WX-2026-000123' }),
    );
    expectNoCreatorCalls(creator);
  });

  const integrationItemId = '22222222-2222-4222-8222-222222222222';
  const integrationLinkRecord = {
    id: '55555555-5555-4555-8555-555555555555',
    creatorId: 'creator-1',
    projectId,
    sellableItemId: integrationItemId,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    revokedAt: null,
  };

  it('requires an API token and a valid body to manage integration links', async () => {
    const store = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store });
    const unauthorized = await server.inject({
      method: 'POST',
      url: `/v1/items/${integrationItemId}/integration-links`,
      payload: { project_id: projectId },
    });
    expect(unauthorized.statusCode).toBe(401);
    expect(store.createIntegrationLink).not.toHaveBeenCalled();

    for (const payload of [
      {},
      { project_id: 'not-a-uuid' },
      { project_id: projectId, sellable_item_id: integrationItemId },
    ]) {
      const response = await server.inject({
        method: 'POST',
        url: `/v1/items/${integrationItemId}/integration-links`,
        headers: { authorization: 'Bearer creator-token' },
        payload,
      });
      expect(response.statusCode).toBe(400);
    }
    expect(store.createIntegrationLink).not.toHaveBeenCalled();

    const malformed = await server.inject({
      method: 'POST',
      url: '/v1/items/not-an-item/integration-links',
      headers: { authorization: 'Bearer creator-token' },
      payload: { project_id: projectId },
    });
    expect(malformed.statusCode).toBe(404);
    expect(store.createIntegrationLink).not.toHaveBeenCalled();

    const list = await server.inject({
      method: 'GET',
      url: `/v1/items/${integrationItemId}/integration-links`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(list.statusCode).toBe(400);
    expect(store.listIntegrationLinks).not.toHaveBeenCalled();

    const revoke = await server.inject({
      method: 'DELETE',
      url: '/v1/integration-links/not-a-link?project_id=' + projectId,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(revoke.statusCode).toBe(404);
    expect(store.revokeIntegrationLink).not.toHaveBeenCalled();
  });

  it('creates one link that is shown once and stores only its hash', async () => {
    const store = ticketStore({
      findTicketItem: vi.fn(async () => ({
        creatorId: 'creator-1',
        projectId,
        projectStatus: 'live' as const,
        projectConfig: {
          sandbox: {
            service_url: null,
            payment_paths: [],
            checkout_url: null,
            params: {},
          },
          live: {
            service_url: null,
            payment_paths: ['direct_sale'],
            checkout_url: null,
            params: {},
          },
        },
        plan: { paid: true, within_live_slots: true },
        offerStage: 'published' as const,
        sellableItemId: integrationItemId,
        slug: 'demo-item',
        productRef: 'product-1',
        planVersionId: '11111111-1111-4111-8111-111111111111',
        planCurrent: true,
        creatorConnectionId: 'connection-1',
        endpointUrl: 'https://creator.example/metadata',
        priceMinor: 500,
        currency: 'USD',
        quota: 100,
        quotaUnit: 'credits',
        validitySeconds: 86_400,
        displayMetadata: {
          name: 'Starter',
          description: 'A starter item',
          image_url: 'https://creator.example/image.png',
        },
        publishedAt: new Date('2026-01-01T00:00:00Z'),
      })),
      createIntegrationLink: vi.fn(async (input) => ({
        ...integrationLinkRecord,
        id: input.id,
        creatorId: input.creatorId,
        projectId: input.projectId,
        sellableItemId: input.sellableItemId,
        createdAt: input.now,
      })),
    });
    server = creatorServer(inMemoryConnections(), {}, { store });
    const response = await server.inject({
      method: 'POST',
      url: `/v1/items/${integrationItemId}/integration-links`,
      headers: { authorization: 'Bearer creator-token' },
      payload: { project_id: projectId },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body).toMatchObject({
      id: expect.any(String),
      created_at: expect.any(String),
    });
    const match =
      /^https:\/\/dash\.example\/v1\/public\/integrations\/([A-Za-z0-9_-]{20,128})\/claim-code$/.exec(
        body.link,
      );
    expect(match).not.toBeNull();
    const token = match![1]!;
    expect(store.createIntegrationLink).toHaveBeenCalledWith(
      expect.objectContaining({
        id: body.id,
        creatorId: 'creator-1',
        projectId,
        sellableItemId: integrationItemId,
        tokenHash: createHash('sha256').update(token).digest('hex'),
      }),
    );
    const stored = JSON.stringify(
      vi.mocked(store.createIntegrationLink!).mock.calls,
    );
    expect(stored).not.toContain(token);
  });

  it('lists links without tokens and revokes one', async () => {
    const store = ticketStore({
      listIntegrationLinks: vi.fn(async () => [
        integrationLinkRecord,
        {
          ...integrationLinkRecord,
          id: '66666666-6666-4666-8666-666666666666',
          revokedAt: new Date('2026-01-02T00:00:00Z'),
        },
      ]),
      revokeIntegrationLink: vi
        .fn()
        .mockResolvedValueOnce({
          ...integrationLinkRecord,
          revokedAt: new Date(),
        })
        .mockResolvedValueOnce(null),
    });
    server = creatorServer(inMemoryConnections(), {}, { store });
    const listed = await server.inject({
      method: 'GET',
      url: `/v1/items/${integrationItemId}/integration-links?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual({
      integration_links: [
        {
          id: integrationLinkRecord.id,
          created_at: integrationLinkRecord.createdAt.toISOString(),
          revoked_at: null,
        },
        {
          id: '66666666-6666-4666-8666-666666666666',
          created_at: integrationLinkRecord.createdAt.toISOString(),
          revoked_at: '2026-01-02T00:00:00.000Z',
        },
      ],
    });
    expect(listed.body).not.toContain('https://');
    expect(listed.body).not.toContain('token');

    const revoked = await server.inject({
      method: 'DELETE',
      url: `/v1/integration-links/${integrationLinkRecord.id}?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(revoked.statusCode).toBe(204);
    expect(store.revokeIntegrationLink).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        projectId,
        linkId: integrationLinkRecord.id,
      }),
    );

    const missing = await server.inject({
      method: 'DELETE',
      url: `/v1/integration-links/${integrationLinkRecord.id}?project_id=${projectId}`,
      headers: { authorization: 'Bearer creator-token' },
    });
    expect(missing.statusCode).toBe(404);
  });

  it('namespaces an integration link call by link, uses no key, and returns only the claim code', async () => {
    const store = ticketStore({
      findIntegrationLinkByTokenHash: vi.fn(async () => integrationLinkRecord),
      findTicketItem: vi.fn(async () => ({
        creatorId: 'creator-1',
        projectId,
        projectStatus: 'live' as const,
        projectConfig: {
          sandbox: {
            service_url: null,
            payment_paths: [],
            checkout_url: null,
            params: {},
          },
          live: {
            service_url: null,
            payment_paths: ['direct_sale'],
            checkout_url: null,
            params: {},
          },
        },
        plan: { paid: true, within_live_slots: true },
        offerStage: 'published' as const,
        sellableItemId: integrationItemId,
        slug: 'demo-item',
        productRef: 'product-1',
        planVersionId: '11111111-1111-4111-8111-111111111111',
        planCurrent: true,
        creatorConnectionId: 'connection-1',
        endpointUrl: 'https://creator.example/metadata',
        priceMinor: 500,
        currency: 'USD',
        quota: 100,
        quotaUnit: 'credits',
        validitySeconds: 86_400,
        displayMetadata: {
          name: 'Starter',
          description: 'A starter item',
          image_url: 'https://creator.example/image.png',
        },
        publishedAt: new Date('2026-01-01T00:00:00Z'),
      })),
      createTicket: vi.fn(async () =>
        ticket({ state: 'active', paymentCode: 'WX-2026-000123' }),
      ),
      findTicketByTokenHash: vi.fn(async () => ticket()),
      spendTicket: vi.fn(async () => ({
        status: 'spent' as const,
        claimId: 'claim-1',
      })),
      findClaimCodeByOrder: vi.fn(async () => ({
        id: 'claim-1',
        ciphertext: claimEncryption.encrypt('HB-9F2C-4471'),
      })),
    });
    const creator = forbiddenCreator();
    server = creatorServer(inMemoryConnections(), creator, { store });
    const response = await server.inject({
      method: 'POST',
      url: `/v1/public/integrations/${token}/claim-code`,
      payload: {
        idempotency_key: 'SHOP-2026-000123',
        payment_code: 'WX-2026-000123',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ claim_code: expect.any(String) });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.body).not.toContain(token);
    expect(store.findIntegrationLinkByTokenHash).toHaveBeenCalledWith(
      tokenHash,
    );
    expect(store.createTicket).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentCode: 'WX-2026-000123',
        idempotencyKeyHash: createHash('sha256')
          .update(`${integrationLinkRecord.id}:SHOP-2026-000123`)
          .digest('hex'),
      }),
    );
    expectNoCreatorCalls(creator);
  });

  it('refuses unknown, malformed and revoked integration links with one generic response', async () => {
    const unknown = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store: unknown });
    const unknownResponse = await server.inject({
      method: 'POST',
      url: `/v1/public/integrations/${token}/claim-code`,
      payload: { idempotency_key: 'SHOP-2026-000123' },
    });
    expect(unknownResponse.statusCode).toBe(404);
    expect(unknownResponse.json()).toMatchObject({
      code: 'not_found',
      message: 'integration link not found',
    });
    expect(unknown.findIntegrationLinkByTokenHash).toHaveBeenCalledWith(
      tokenHash,
    );
    expect(unknownResponse.body).not.toContain(token);
    await server.close();

    const revoked = ticketStore({
      findIntegrationLinkByTokenHash: vi.fn(async () => ({
        ...integrationLinkRecord,
        revokedAt: new Date('2026-01-02T00:00:00Z'),
      })),
    });
    server = creatorServer(inMemoryConnections(), {}, { store: revoked });
    const revokedResponse = await server.inject({
      method: 'POST',
      url: `/v1/public/integrations/${token}/claim-code`,
      payload: { idempotency_key: 'SHOP-2026-000123' },
    });
    expect(revokedResponse.statusCode).toBe(404);
    expect(revokedResponse.json()).toMatchObject({
      code: 'not_found',
      message: 'integration link not found',
    });
    expect(revoked.createTicket).not.toHaveBeenCalled();
    await server.close();

    const malformed = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store: malformed });
    const malformedResponse = await server.inject({
      method: 'POST',
      url: '/v1/public/integrations/too-short/claim-code',
      payload: { idempotency_key: 'SHOP-2026-000123' },
    });
    expect(malformedResponse.statusCode).toBe(404);
    expect(malformedResponse.json()).toMatchObject({
      code: 'not_found',
      message: 'integration link not found',
    });
    expect(malformed.findIntegrationLinkByTokenHash).not.toHaveBeenCalled();
  });

  it('rate limits the public integration route after 60 requests a minute', async () => {
    const store = ticketStore();
    server = creatorServer(inMemoryConnections(), {}, { store });
    for (let index = 0; index < 60; index += 1) {
      const response = await server.inject({
        method: 'POST',
        url: '/v1/public/integrations/too-short/claim-code',
        payload: { idempotency_key: 'SHOP-2026-000123' },
      });
      expect(response.statusCode).toBe(404);
    }
    const limited = await server.inject({
      method: 'POST',
      url: '/v1/public/integrations/too-short/claim-code',
      payload: { idempotency_key: 'SHOP-2026-000123' },
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ code: 'rate_limited' });
  });
});
