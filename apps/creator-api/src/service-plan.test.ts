import {
  createHash,
  createSign,
  createVerify,
  generateKeyPairSync,
} from 'node:crypto';
import { createServer as createHttpServer, type Server } from 'node:http';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Ledger } from '@hummingbird/application';
import type {
  CommerceEncryption,
  CommerceStore,
  PurchaseHandleSigner,
} from '@hummingbird/application/commerce';
import { createAesGcmEncryption } from '@hummingbird/application/commerce';
import type { OfferStore } from '@hummingbird/application/offers';
import type { CreatorReadStore } from '@hummingbird/application/reads';
import {
  createServicePlanUseCases,
  type ServicePlanAudit,
  type ServicePlanRecord,
  type ServicePlanStore,
  type ServicePlanWebhookEvent,
} from '@hummingbird/application/service-plan';
import {
  activePlanStatus,
  availableLiveServices,
  effectivePlanStatus,
  projectWithinLiveServices,
  restrictedServiceIds,
  sandboxLimit,
  type ServicePlanProject,
  type ServicePlanService,
  type ServicePlanState,
} from '@hummingbird/domain/service-plan';
import { CommerceError } from '@hummingbird/domain/errors';
import type { CreatorService } from '@hummingbird/providers';
import { createWaffoServicePlanBilling } from '@hummingbird/providers';
import type { ConnectionStore } from '@hummingbird/db';
import { createServer } from './server.js';

const NOW = new Date('2026-12-16T12:00:00.000Z');
const CHECKOUT_URL =
  'https://pancake.waffo.ai/store/test-store/checkout/cs_test?test=true';
const CHANGE_URL =
  'https://pancake.waffo.ai/store/test-store/change/cs_change?test=true';
const BLOCK_URL =
  'https://pancake.waffo.ai/store/test-store/checkout/cs_block?test=true';

const merchantKeys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const webhookKeys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

type RecordedWaffoRequest = {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
};

const waffoRequests: RecordedWaffoRequest[] = [];
let waffoBaseUrl = '';
let fakeWaffo: Server | undefined;

function headerValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string {
  const value = headers[name];
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

beforeAll(async () => {
  const server = createHttpServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const path = request.url ?? '';
      const method = request.method ?? 'GET';
      waffoRequests.push({
        method,
        path,
        headers: request.headers,
        body: rawBody,
      });
      const timestamp = headerValue(request.headers, 'x-timestamp');
      const signature = headerValue(request.headers, 'x-signature');
      const bodyHash = createHash('sha256').update(rawBody).digest('base64');
      const verifier = createVerify('RSA-SHA256');
      verifier.update(`${method}\n${path}\n${timestamp}\n${bodyHash}`);
      verifier.end();
      let valid = false;
      try {
        valid = verifier.verify(merchantKeys.publicKey, signature, 'base64');
      } catch {
        valid = false;
      }
      if (
        headerValue(request.headers, 'x-merchant-id') !== 'merchant_test' ||
        !valid
      ) {
        response.writeHead(401, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            data: null,
            errors: [{ message: 'invalid signature', layer: 'auth' }],
          }),
        );
        return;
      }
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        body = {};
      }
      response.setHeader('content-type', 'application/json');
      if (path === '/v1/actions/checkout/create-session') {
        const origin =
          typeof body.originOrderId === 'string' ? body.originOrderId : null;
        const metadata = body.metadata as Record<string, unknown> | undefined;
        const kind =
          metadata?.kind === 'extra_block'
            ? 'block'
            : origin
              ? 'change'
              : 'checkout';
        const sessionId =
          kind === 'block'
            ? 'cs_block'
            : kind === 'change'
              ? 'cs_change'
              : 'cs_test';
        const segment = kind === 'change' ? 'change' : 'checkout';
        response.end(
          JSON.stringify({
            data: {
              sessionId,
              checkoutUrl: `https://pancake.waffo.ai/store/test-store/${segment}/${sessionId}`,
              expiresAt: '2026-12-16T13:00:00.000Z',
            },
          }),
        );
        return;
      }
      if (path === '/v1/actions/subscription-order/cancel-order') {
        const orderId = typeof body.orderId === 'string' ? body.orderId : '';
        response.end(
          JSON.stringify({ data: { orderId, status: 'canceling' } }),
        );
        return;
      }
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          data: null,
          errors: [{ message: 'not found', layer: 'test' }],
        }),
      );
    });
  });
  fakeWaffo = server;
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('fake Waffo server has no port');
  waffoBaseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  if (!fakeWaffo) return;
  await new Promise<void>((resolve, reject) => {
    fakeWaffo?.close((error) => (error ? reject(error) : resolve()));
  });
});

function signWebhook(rawBody: string, at = NOW): string {
  const timestamp = at.getTime();
  const signer = createSign('RSA-SHA256');
  signer.update(`${timestamp}.${rawBody}`);
  signer.end();
  return `t=${timestamp},v1=${signer.sign(webhookKeys.privateKey, 'base64')}`;
}
const projectA = '11111111-1111-4111-8111-111111111111';
const projectB = '22222222-2222-4222-8222-222222222222';
const projectC = '33333333-3333-4333-8333-333333333333';
const foreignProject = '44444444-4444-4444-8444-444444444444';
const itemId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const serviceA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const serviceB = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const serviceC = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

type FixtureProject = {
  id: string;
  creatorId: string;
  name: string;
  status: 'sandbox' | 'live' | 'archived';
  madeLiveAt: Date | null;
  createdAt: Date;
};

type FixtureService = {
  id: string;
  creatorId: string;
  projectId: string;
  name: string;
  createdAt: Date;
};

type FixtureOptions = {
  plans?: Record<string, Partial<ServicePlanRecord>>;
  projects?: {
    id: string;
    creatorId?: string;
    name?: string;
    status?: 'sandbox' | 'live' | 'archived';
    madeLiveAt?: Date | null;
    createdAt?: Date;
  }[];
  services?: {
    id: string;
    projectId: string;
    name?: string;
    createdAt?: Date;
  }[];
};

function defaultPlan(creatorId: string): ServicePlanRecord {
  return {
    creatorId,
    status: 'active',
    tier: 'free',
    studioExtraBlocks: 0,
    pendingTier: null,
    pendingStudioExtraBlocks: null,
    pendingEffectiveAt: null,
    waffoOrderId: null,
    currentPeriodStart: null,
    currentPeriodEnd: null,
    graceEndsAt: null,
    launchGraceEndsAt: null,
    launchGraceNotifiedAt: null,
    launchGraceClosedAt: null,
    lastEventAt: null,
    lastEventId: null,
    updatedAt: NOW,
  };
}

function stateOf(plan: ServicePlanRecord, now: Date): ServicePlanState {
  return {
    status: effectivePlanStatus(plan, now),
    tier: plan.tier,
    studioExtraBlocks: plan.studioExtraBlocks,
    graceEndsAt: plan.graceEndsAt,
    launchGraceEndsAt: plan.launchGraceEndsAt,
  };
}

const servers: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

function setup(options: FixtureOptions = {}) {
  const plans = new Map<string, ServicePlanRecord>();
  for (const [creatorId, plan] of Object.entries(options.plans ?? {}))
    plans.set(creatorId, { ...defaultPlan(creatorId), ...plan });
  const projects = new Map<string, FixtureProject>();
  for (const project of options.projects ?? []) {
    const createdAt = project.createdAt ?? NOW;
    projects.set(project.id, {
      id: project.id,
      creatorId: project.creatorId ?? 'creator-1',
      name: project.name ?? 'Project',
      status: project.status ?? 'sandbox',
      madeLiveAt:
        project.madeLiveAt === undefined ? createdAt : project.madeLiveAt,
      createdAt,
    });
  }
  const services = new Map<string, FixtureService>();
  for (const service of options.services ?? []) {
    const project = projects.get(service.projectId);
    if (!project) throw new Error(`missing project for service ${service.id}`);
    services.set(service.id, {
      id: service.id,
      creatorId: project.creatorId,
      projectId: service.projectId,
      name: service.name ?? 'Service',
      createdAt: service.createdAt ?? project.createdAt,
    });
  }
  const audits: ServicePlanAudit[] = [];
  const applySubscriptionEvent = vi.fn<
    (input: {
      event: ServicePlanWebhookEvent;
      now: Date;
    }) => Promise<{ changed: boolean; newlyRestricted: []; newlyRestored: [] }>
  >(async () => ({
    changed: false,
    newlyRestricted: [],
    newlyRestored: [],
  }));

  function domainProjects(creatorId: string): ServicePlanProject[] {
    return [...projects.values()]
      .filter((project) => project.creatorId === creatorId)
      .map((project) => ({
        id: project.id,
        name: project.name,
        status: project.status,
        madeLiveAt: project.madeLiveAt,
        createdAt: project.createdAt,
      }));
  }

  function domainServices(creatorId: string): ServicePlanService[] {
    return [...services.values()]
      .filter((service) => service.creatorId === creatorId)
      .map((service) => ({
        id: service.id,
        projectId: service.projectId,
        name: service.name,
        createdAt: service.createdAt,
      }));
  }

  function planFor(creatorId: string): ServicePlanRecord {
    return plans.get(creatorId) ?? defaultPlan(creatorId);
  }

  const store: ServicePlanStore = {
    async getSnapshot(creatorId, now) {
      const plan = plans.get(creatorId);
      return {
        plan: plan ? { ...plan, updatedAt: now } : null,
        projects: domainProjects(creatorId),
        services: domainServices(creatorId),
      };
    },
    async recordAudit(_creatorId, audit) {
      audits.push(audit);
    },
    async savePendingCheckout({
      creatorId,
      tier,
      studioExtraBlocks,
      now,
      audit,
    }) {
      const next = {
        ...planFor(creatorId),
        pendingTier: tier,
        pendingStudioExtraBlocks: studioExtraBlocks,
        pendingEffectiveAt: null,
        updatedAt: now,
      };
      plans.set(creatorId, next);
      audits.push(audit);
      return next;
    },
    async savePendingChange({ creatorId, pending, now, audit }) {
      const next = {
        ...planFor(creatorId),
        pendingTier: pending?.tier ?? null,
        pendingStudioExtraBlocks: pending?.studioExtraBlocks ?? null,
        pendingEffectiveAt: pending?.effectiveAt ?? null,
        updatedAt: now,
      };
      plans.set(creatorId, next);
      audits.push(audit);
      return next;
    },
    applySubscriptionEvent,
    async sweep() {
      return [];
    },
    async promoteProject({ creatorId, projectId, now, audit }) {
      const project = projects.get(projectId);
      if (project?.creatorId !== creatorId)
        throw new CommerceError('not_found', 'project not found');
      const plan = planFor(creatorId);
      if (!activePlanStatus(effectivePlanStatus(plan, now)))
        throw new CommerceError(
          'over_live_slots',
          'Your service plan is not active. Choose a plan to make this project live.',
          '/setup',
        );
      if (project.status === 'archived')
        throw new CommerceError(
          'project_archived',
          'This project is archived, so it cannot sell.',
          '/setup/project',
        );
      if (project.status === 'live')
        return { id: project.id, name: project.name, status: 'live' as const };
      const projectServices = domainServices(creatorId).filter(
        (service) => service.projectId === projectId,
      );
      if (
        projectServices.length > 0 &&
        availableLiveServices(
          stateOf(plan, now),
          domainProjects(creatorId),
          domainServices(creatorId),
          now,
        ) < projectServices.length
      )
        throw new CommerceError(
          'over_live_slots',
          'The project has more live services than the plan allows.',
          '/setup',
        );
      project.status = 'live';
      project.madeLiveAt = now;
      audits.push(audit);
      return { id: project.id, name: project.name, status: 'live' as const };
    },
    async demoteProject({ creatorId, projectId, now, audit }) {
      const project = projects.get(projectId);
      if (project?.creatorId !== creatorId)
        throw new CommerceError('not_found', 'project not found');
      if (project.status === 'archived')
        throw new CommerceError(
          'project_archived',
          'This project is archived, so it cannot sell.',
          '/setup/project',
        );
      if (project.status === 'sandbox')
        return {
          id: project.id,
          name: project.name,
          status: 'sandbox' as const,
        };
      const sandboxCount = domainProjects(creatorId).filter(
        (entry) => entry.status === 'sandbox',
      ).length;
      const limit = sandboxLimit(stateOf(planFor(creatorId), now), now);
      if (sandboxCount >= limit)
        throw new CommerceError(
          'sandbox_limit',
          `The sandbox project limit (${limit}) is reached. Choose a larger plan for another sandbox project.`,
          '/setup',
        );
      project.status = 'sandbox';
      project.madeLiveAt = null;
      audits.push(audit);
      return {
        id: project.id,
        name: project.name,
        status: 'sandbox' as const,
      };
    },
    async getNotificationEmailCiphertext() {
      return null;
    },
    async listCancellableExtraBlockOrderIds() {
      return [];
    },
  };

  waffoRequests.length = 0;
  const billing = createWaffoServicePlanBilling({
    merchantId: 'merchant_test',
    privateKey: merchantKeys.privateKey,
    webhookPublicKey: webhookKeys.publicKey,
    storeSlug: 'test-store',
    productIds: {
      starter: 'prod_starter',
      builder: 'prod_builder',
      studio: 'prod_studio',
      studioExtraBlock: 'prod_studio_block',
    },
    environment: 'test',
    apiBase: waffoBaseUrl,
  });
  const encryption: CommerceEncryption = createAesGcmEncryption(
    '11'.repeat(32),
  );

  function restrictedIds(creatorId: string): Set<string> {
    return restrictedServiceIds(
      stateOf(planFor(creatorId), NOW),
      domainProjects(creatorId),
      domainServices(creatorId),
      NOW,
    );
  }

  function projectWithin(creatorId: string, project: FixtureProject): boolean {
    return projectWithinLiveServices(
      {
        id: project.id,
        name: project.name,
        status: project.status,
        madeLiveAt: project.madeLiveAt,
        createdAt: project.createdAt,
      },
      restrictedIds(creatorId),
      domainServices(creatorId),
    );
  }

  function projectRecord(project: FixtureProject) {
    const paid = activePlanStatus(
      effectivePlanStatus(planFor(project.creatorId), NOW),
    );
    return {
      id: project.id,
      name: project.name,
      status: project.status,
      config: {
        sandbox: {
          service_url: null,
          payment_paths: [],
          checkout_url: null,
          params: {},
        },
        live: {
          service_url: null,
          payment_paths: [],
          checkout_url: null,
          params: {},
        },
      },
      plan: {
        paid,
        withinLiveSlots: projectWithin(project.creatorId, project),
      },
      endpointCount: 0,
      planCount: 0,
      itemCount: 0,
      createdAt: project.createdAt,
      updatedAt: project.createdAt,
    };
  }

  const offersStore = {
    findActiveApiToken: vi.fn(async (hash: string) => {
      if (hash === 'hashed:key-1') return 'creator-1';
      if (hash === 'hashed:key-2') return 'creator-2';
      return null;
    }),
    listProjects: vi.fn(async (creatorId: string) =>
      [...projects.values()]
        .filter((project) => project.creatorId === creatorId)
        .map(projectRecord),
    ),
    findProject: vi.fn(async (creatorId: string, projectId: string) => {
      const project = projects.get(projectId);
      return project?.creatorId === creatorId ? projectRecord(project) : null;
    }),
    listPlans: vi.fn(async () => []),
    listItems: vi.fn(async () => []),
  } as unknown as OfferStore;

  const commerceStore = {
    findPublishedItem: vi.fn(async () => null),
    findTicketByMintKey: vi.fn(async () => null),
    findTicketItem: vi.fn(async (input: { projectId: string }) => {
      const project = projects.get(input.projectId);
      if (!project) return null;
      return {
        creatorId: project.creatorId,
        projectId: project.id,
        projectStatus: project.status,
        plan: {
          paid: activePlanStatus(
            effectivePlanStatus(planFor(project.creatorId), NOW),
          ),
          within_live_slots: projectWithin(project.creatorId, project),
        },
        offerStage: 'published' as const,
        projectConfig: {
          sandbox: {
            service_url: null,
            payment_paths: [],
            checkout_url: null,
            params: {},
          },
          live: {
            service_url: 'https://creator.example/api',
            payment_paths: ['provider_checkout'],
            checkout_url: 'https://creator.example/checkout',
            params: {},
          },
        },
        offerServiceUrl: 'https://creator.example/use',
        sellableItemId: itemId,
        slug: 'item-one',
        productRef: 'product-1',
        planVersionId: 'plan-version-1',
        planCurrent: true,
        provider: 'paddle' as const,
        creatorConnectionId: null,
        endpointUrl: 'https://creator.example/api',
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
        publishedAt: NOW,
      };
    }),
    createTicket: vi.fn(),
    claimTicketMint: vi.fn(),
    releaseTicketMint: vi.fn(),
    findTicketByTokenHash: vi.fn(),
    expireTicket: vi.fn(),
    spendTicket: vi.fn(),
    findClaimCodeByOrder: vi.fn(),
  } as unknown as CommerceStore;

  const servicePlan = createServicePlanUseCases({
    store,
    billing,
    encryption,
    now: () => NOW,
  });

  const server = createServer({
    store: commerceStore,
    offers: offersStore,
    reads: {} as CreatorReadStore,
    ledger: { balance: vi.fn() } as unknown as Ledger,
    notifications: {
      get: vi.fn(async () => ({ email: null })),
      set: vi.fn(async () => ({ email: null })),
    },
    servicePlan,
    creator: {
      reserve: vi.fn(),
      confirm: vi.fn(),
      checkAvailability: vi.fn(async () => ({ available: true as const })),
      probeEndpoint: vi.fn(),
      testEndpoint: vi.fn(),
    } as CreatorService,
    connections: {} as ConnectionStore,
    handles: {} as PurchaseHandleSigner,
    encryption,
    hashToken: (raw) => `hashed:${raw}`,
    ticketBaseUrl: 'https://dash.example',
  });
  servers.push(server);
  return {
    server,
    plans,
    projects,
    audits,
    requests: waffoRequests,
    applySubscriptionEvent,
  };
}

function auth(key = 'key-1') {
  return { authorization: `Bearer ${key}` };
}

describe('creator API routes', () => {
  it('refuses to sell a sandbox project and keeps its setup reads working', async () => {
    const { server } = setup({
      projects: [{ id: projectA, status: 'sandbox' }],
    });

    const projectsResponse = await server.inject({
      method: 'GET',
      url: '/v1/projects',
      headers: auth(),
    });
    expect(projectsResponse.statusCode).toBe(200);
    expect(projectsResponse.json()[0]).toMatchObject({
      id: projectA,
      status: 'sandbox',
    });

    const planResponse = await server.inject({
      method: 'GET',
      url: '/v1/service-plan',
      headers: auth(),
    });
    expect(planResponse.statusCode).toBe(200);
    expect(planResponse.json()).toMatchObject({
      tier: 'free',
      sandbox_limit: 1,
      live_service_limit: 0,
    });

    const publicItem = await server.inject({
      method: 'GET',
      url: '/v1/public/items/link-1',
    });
    expect(publicItem.statusCode).toBe(404);

    const checkout = await server.inject({
      method: 'POST',
      url: '/v1/public/checkouts',
      payload: {
        sellable_item_link_id: 'link-1',
        idempotency_key: '55555555-5555-4555-8555-555555555555',
      },
    });
    expect(checkout.statusCode).toBe(404);

    const ticket = await server.inject({
      method: 'POST',
      url: '/v1/tickets',
      headers: auth(),
      payload: {
        project_id: projectA,
        sellable_item_id: itemId,
        idempotency_key: '66666666-6666-4666-8666-666666666666',
      },
    });
    expect(ticket.statusCode).toBe(409);
    expect(ticket.json().code).toBe('project_sandbox');
  });

  it('refuses unsigned or wrongly signed Waffo webhooks and accepts a signed event', async () => {
    const { server, applySubscriptionEvent } = setup({
      projects: [{ id: projectA, status: 'sandbox' }],
    });
    const payload = JSON.stringify({
      id: 'evt_1',
      timestamp: '2026-12-16T12:00:00.000Z',
      eventType: 'subscription.activated',
      eventId: 'evt_1',
      storeId: 'store_1',
      storeName: 'Test store',
      mode: 'test',
      data: {
        orderId: 'sub_1',
        orderStatus: 'active',
        orderMetadata: {
          creator_id: 'creator-1',
          tier: 'starter',
          studio_extra_blocks: 0,
        },
        orderMerchantExternalId: 'creator-1',
        currentPeriodStart: '2026-12-01T00:00:00.000Z',
        currentPeriodEnd: '2027-01-01T00:00:00.000Z',
      },
    });

    const unsigned = await server.inject({
      method: 'POST',
      url: '/v1/billing/waffo/webhook',
      headers: { 'content-type': 'application/json' },
      payload,
    });
    expect(unsigned.statusCode).toBe(400);
    expect(unsigned.json().code).toBe('invalid_request');

    const wronglySigned = await server.inject({
      method: 'POST',
      url: '/v1/billing/waffo/webhook',
      headers: {
        'content-type': 'application/json',
        'x-waffo-signature': `t=${NOW.getTime()},v1=AAAA`,
      },
      payload,
    });
    expect(wronglySigned.statusCode).toBe(400);
    expect(wronglySigned.json().code).toBe('invalid_request');
    expect(applySubscriptionEvent).not.toHaveBeenCalled();

    const accepted = await server.inject({
      method: 'POST',
      url: '/v1/billing/waffo/webhook',
      headers: {
        'content-type': 'application/json',
        'x-waffo-signature': signWebhook(payload),
      },
      payload,
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toEqual({ received: true, changed: false });
    expect(applySubscriptionEvent).toHaveBeenCalledWith({
      event: expect.objectContaining({
        eventId: 'evt_1',
        eventType: 'subscription.activated',
        kind: 'activate',
        scope: 'plan',
        subscriptionId: 'sub_1',
        creatorId: 'creator-1',
        tier: 'starter',
        studioExtraBlocks: 0,
      }),
      now: NOW,
    });
  });

  it('never grants capacity from a browser return alone', async () => {
    const { server, plans, applySubscriptionEvent } = setup({
      projects: [{ id: projectA, status: 'sandbox' }],
    });

    const returned = await server.inject({
      method: 'GET',
      url: '/v1/service-plan?checkout=success&subscription_id=sub_1&tier=studio',
      headers: auth(),
    });
    expect(returned.statusCode).toBe(200);
    expect(returned.json().tier).toBe('free');

    const checkout = await server.inject({
      method: 'POST',
      url: '/v1/service-plan/checkout',
      headers: auth(),
      payload: { tier: 'starter' },
    });
    expect(checkout.statusCode).toBe(200);
    expect(checkout.json().checkout_url).toBe(CHECKOUT_URL);

    const afterCheckout = await server.inject({
      method: 'GET',
      url: '/v1/service-plan?tier=studio',
      headers: auth(),
    });
    expect(afterCheckout.json().tier).toBe('free');
    expect(plans.get('creator-1')?.tier ?? 'free').toBe('free');
    expect(applySubscriptionEvent).not.toHaveBeenCalled();
  });

  it('refuses promotion when the project has more services than the plan covers', async () => {
    const { server } = setup({
      projects: [{ id: projectA, status: 'sandbox' }],
      services: [{ id: serviceA, projectId: projectA }],
    });

    const promoted = await server.inject({
      method: 'POST',
      url: `/v1/projects/${projectA}/promote`,
      headers: auth(),
    });
    expect(promoted.statusCode).toBe(409);
    expect(promoted.json()).toMatchObject({
      code: 'over_live_slots',
      reason_code: 'over_live_slots',
      fix_url: '/setup',
    });

    const projects = await server.inject({
      method: 'GET',
      url: '/v1/projects',
      headers: auth(),
    });
    expect(projects.json()[0]).toMatchObject({
      id: projectA,
      status: 'sandbox',
    });
  });

  it('promotes a sandbox project with no services without a paid plan', async () => {
    const { server } = setup({
      projects: [{ id: projectA, status: 'sandbox' }],
    });
    const promoted = await server.inject({
      method: 'POST',
      url: `/v1/projects/${projectA}/promote`,
      headers: auth(),
    });
    expect(promoted.statusCode).toBe(200);
    expect(promoted.json().status).toBe('live');
  });

  it('demotes a live project to sandbox, audits it and frees its live services', async () => {
    const { server, audits } = setup({
      plans: { 'creator-1': { tier: 'starter' } },
      projects: [
        { id: projectA, status: 'live', madeLiveAt: NOW, createdAt: NOW },
      ],
      services: [{ id: serviceA, projectId: projectA }],
    });

    const before = await server.inject({
      method: 'GET',
      url: '/v1/service-plan',
      headers: auth(),
    });
    expect(before.json()).toMatchObject({
      live_services: 1,
      available_live_services: 0,
    });

    const demoted = await server.inject({
      method: 'POST',
      url: `/v1/projects/${projectA}/demote`,
      headers: auth(),
    });
    expect(demoted.statusCode).toBe(200);
    expect(demoted.json()).toMatchObject({
      id: projectA,
      status: 'sandbox',
    });
    expect(audits.at(-1)).toMatchObject({
      action: 'project_demoted',
      entityType: 'project',
      entityId: projectA,
      before: { status: 'live' },
      after: { status: 'sandbox' },
      projectId: projectA,
    });

    const after = await server.inject({
      method: 'GET',
      url: '/v1/service-plan',
      headers: auth(),
    });
    expect(after.json()).toMatchObject({
      live_services: 0,
      available_live_services: 1,
    });
  });

  it('refuses demotion when the sandbox project limit is reached', async () => {
    const { server, audits } = setup({
      projects: [
        { id: projectA, status: 'live', madeLiveAt: NOW, createdAt: NOW },
        { id: projectB, status: 'sandbox', createdAt: NOW },
      ],
    });

    const demoted = await server.inject({
      method: 'POST',
      url: `/v1/projects/${projectA}/demote`,
      headers: auth(),
    });
    expect(demoted.statusCode).toBe(409);
    expect(demoted.json()).toMatchObject({
      code: 'sandbox_limit',
      reason_code: 'sandbox_limit',
      fix_url: '/setup',
    });
    expect(
      audits.filter((audit) => audit.action === 'project_demoted'),
    ).toEqual([]);
    const projects = await server.inject({
      method: 'GET',
      url: '/v1/projects',
      headers: auth(),
    });
    expect(
      projects
        .json()
        .find((project: { id: string }) => project.id === projectA),
    ).toMatchObject({ status: 'live' });
  });

  it('treats demoting a sandbox project as a no-op without an audit row', async () => {
    const { server, audits } = setup({
      projects: [{ id: projectA, status: 'sandbox' }],
    });
    const demoted = await server.inject({
      method: 'POST',
      url: `/v1/projects/${projectA}/demote`,
      headers: auth(),
    });
    expect(demoted.statusCode).toBe(200);
    expect(demoted.json().status).toBe('sandbox');
    expect(
      audits.filter((audit) => audit.action === 'project_demoted'),
    ).toEqual([]);
  });

  it('scopes demotion to the authenticated creator', async () => {
    const { server, projects } = setup({
      projects: [
        {
          id: foreignProject,
          creatorId: 'creator-2',
          status: 'live',
          madeLiveAt: NOW,
          createdAt: NOW,
        },
      ],
    });
    const foreignDemote = await server.inject({
      method: 'POST',
      url: `/v1/projects/${foreignProject}/demote`,
      headers: auth('key-1'),
    });
    expect(foreignDemote.statusCode).toBe(404);
    expect(projects.get(foreignProject)!.status).toBe('live');
  });

  it('refuses new checkout, plan change and promotion on a restricted account', async () => {
    const { server } = setup({
      plans: { 'creator-1': { status: 'restricted', tier: 'starter' } },
      projects: [{ id: projectA, status: 'sandbox' }],
    });

    const plan = await server.inject({
      method: 'GET',
      url: '/v1/service-plan',
      headers: auth(),
    });
    expect(plan.statusCode).toBe(200);
    expect(plan.json().status).toBe('restricted');
    expect(plan.json().live_service_limit).toBe(0);

    const checkout = await server.inject({
      method: 'POST',
      url: '/v1/service-plan/checkout',
      headers: auth(),
      payload: { tier: 'starter' },
    });
    expect(checkout.statusCode).toBe(409);
    expect(checkout.json().code).toBe('service_plan_restricted');

    const change = await server.inject({
      method: 'POST',
      url: '/v1/service-plan/change',
      headers: auth(),
      payload: { tier: 'builder' },
    });
    expect(change.statusCode).toBe(409);
    expect(change.json().code).toBe('service_plan_restricted');

    const promote = await server.inject({
      method: 'POST',
      url: `/v1/projects/${projectA}/promote`,
      headers: auth(),
    });
    expect(promote.statusCode).toBe(409);
    expect(promote.json()).toMatchObject({
      code: 'over_live_slots',
      reason_code: 'over_live_slots',
      fix_url: '/setup',
    });
  });

  it('scopes service-plan reads, checkout and plan change to the authenticated creator', async () => {
    const periodStart = new Date(NOW.getTime() - 10 * 86_400_000);
    const periodEnd = new Date(NOW.getTime() + 20 * 86_400_000);
    const { server, requests, plans } = setup({
      plans: {
        'creator-1': { tier: 'starter' },
        'creator-2': {
          tier: 'builder',
          waffoOrderId: 'sub_2',
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
        },
      },
      projects: [
        { id: projectA, creatorId: 'creator-1', status: 'sandbox' },
        { id: foreignProject, creatorId: 'creator-2', status: 'sandbox' },
      ],
    });

    const firstPlan = await server.inject({
      method: 'GET',
      url: '/v1/service-plan',
      headers: auth('key-1'),
    });
    expect(firstPlan.json()).toMatchObject({
      tier: 'starter',
      live_service_limit: 1,
    });

    const secondPlan = await server.inject({
      method: 'GET',
      url: '/v1/service-plan',
      headers: auth('key-2'),
    });
    expect(secondPlan.json()).toMatchObject({
      tier: 'builder',
      live_service_limit: 3,
      waffo_order_id: 'sub_2',
    });

    const foreignPromote = await server.inject({
      method: 'POST',
      url: `/v1/projects/${foreignProject}/promote`,
      headers: auth('key-1'),
    });
    expect(foreignPromote.statusCode).toBe(404);

    const foreignCheckout = await server.inject({
      method: 'POST',
      url: '/v1/service-plan/checkout',
      headers: auth('key-2'),
      payload: {
        tier: 'studio',
        studio_extra_blocks: 0,
        creator_id: 'creator-1',
      },
    });
    expect(foreignCheckout.statusCode).toBe(200);
    expect(foreignCheckout.json()).toEqual({ checkout_url: CHECKOUT_URL });
    const checkoutRequest = requests.at(-1);
    expect(checkoutRequest?.path).toBe('/v1/actions/checkout/create-session');
    const checkoutBody = JSON.parse(checkoutRequest?.body ?? '{}');
    expect(checkoutBody).toEqual({
      productId: 'prod_studio',
      currency: 'USD',
      metadata: {
        creator_id: 'creator-2',
        tier: 'studio',
        studio_extra_blocks: 0,
      },
      orderMerchantExternalId: 'creator-2',
    });
    expect(plans.get('creator-2')).toMatchObject({
      pendingTier: 'studio',
      pendingStudioExtraBlocks: 0,
    });
    expect(plans.get('creator-1')?.pendingTier ?? null).toBeNull();

    const change = await server.inject({
      method: 'POST',
      url: '/v1/service-plan/change',
      headers: auth('key-2'),
      payload: { tier: 'studio', creator_id: 'creator-1' },
    });
    expect(change.statusCode).toBe(200);
    expect(change.json()).toEqual({ checkout_url: CHANGE_URL });
    const changeRequest = requests.at(-1);
    expect(changeRequest?.path).toBe('/v1/actions/checkout/create-session');
    expect(headerValue(changeRequest?.headers ?? {}, 'x-merchant-id')).toBe(
      'merchant_test',
    );
    const changeBody = JSON.parse(changeRequest?.body ?? '{}');
    expect(changeBody).toEqual({
      productId: 'prod_studio',
      currency: 'USD',
      originOrderId: 'sub_2',
      changeTiming: 'immediate',
      metadata: {
        creator_id: 'creator-2',
        tier: 'studio',
        studio_extra_blocks: 0,
      },
      orderMerchantExternalId: 'creator-2',
    });
  });

  it('adds a Studio extra block through a separate hosted checkout', async () => {
    const periodStart = new Date(NOW.getTime() - 10 * 86_400_000);
    const periodEnd = new Date(NOW.getTime() + 20 * 86_400_000);
    const { server, requests } = setup({
      plans: {
        'creator-1': {
          tier: 'studio',
          studioExtraBlocks: 1,
          waffoOrderId: 'sub_studio',
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
        },
      },
    });
    const change = await server.inject({
      method: 'POST',
      url: '/v1/service-plan/change',
      headers: auth(),
      payload: { tier: 'studio', studio_extra_blocks: 2 },
    });
    expect(change.statusCode).toBe(200);
    expect(change.json()).toEqual({ checkout_url: BLOCK_URL });
    const request = requests.at(-1);
    const body = JSON.parse(request?.body ?? '{}');
    expect(body).toEqual({
      productId: 'prod_studio_block',
      currency: 'USD',
      metadata: {
        creator_id: 'creator-1',
        kind: 'extra_block',
        tier: 'studio',
        studio_extra_blocks: 1,
      },
      orderMerchantExternalId: 'creator-1',
    });
  });

  it('exposes the launch grace notice and buys a tier through Waffo checkout', async () => {
    const launchGraceEndsAt = new Date(NOW.getTime() + 14 * 86_400_000);
    const { server, requests, plans, audits } = setup({
      plans: {
        'creator-1': { launchGraceEndsAt },
      },
      projects: [
        {
          id: projectA,
          status: 'live',
          createdAt: new Date(NOW.getTime() - 86_400_000),
        },
      ],
      services: [{ id: serviceA, projectId: projectA }],
    });

    const plan = await server.inject({
      method: 'GET',
      url: '/v1/service-plan',
      headers: auth(),
    });
    expect(plan.statusCode).toBe(200);
    expect(plan.json()).toMatchObject({
      launch_grace_ends_at: launchGraceEndsAt.toISOString(),
      tier: 'free',
      live_services: 1,
      live_service_limit: 0,
    });
    expect(plan.json().notices).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'launch_grace' }),
      ]),
    );

    const checkout = await server.inject({
      method: 'POST',
      url: '/v1/service-plan/checkout',
      headers: auth(),
      payload: { tier: 'starter' },
    });
    expect(checkout.statusCode).toBe(200);
    expect(checkout.json()).toEqual({ checkout_url: CHECKOUT_URL });
    expect(plans.get('creator-1')).toMatchObject({
      pendingTier: 'starter',
      pendingStudioExtraBlocks: 0,
      pendingEffectiveAt: null,
    });
    expect(audits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'service_plan_checkout_started',
          actorType: 'creator_service',
          actorId: 'creator-1',
          entityType: 'service_plan',
          entityId: 'creator-1',
        }),
      ]),
    );

    expect(requests).toHaveLength(1);
    const request = requests[0];
    expect(request?.method).toBe('POST');
    expect(request?.path).toBe('/v1/actions/checkout/create-session');
    expect(headerValue(request?.headers ?? {}, 'x-merchant-id')).toBe(
      'merchant_test',
    );
    const body = JSON.parse(request?.body ?? '{}');
    expect(body).toEqual({
      productId: 'prod_starter',
      currency: 'USD',
      metadata: {
        creator_id: 'creator-1',
        tier: 'starter',
        studio_extra_blocks: 0,
      },
      orderMerchantExternalId: 'creator-1',
    });
  });

  it('refuses extra Studio blocks on other tiers', async () => {
    const { server, requests } = setup();
    const checkout = await server.inject({
      method: 'POST',
      url: '/v1/service-plan/checkout',
      headers: auth(),
      payload: { tier: 'starter', studio_extra_blocks: 1 },
    });
    expect(checkout.statusCode).toBe(400);
    expect(requests).toHaveLength(0);
  });

  it('exposes service-level restriction notices and refuses sales for restricted services', async () => {
    const { server } = setup({
      plans: { 'creator-1': { tier: 'starter' } },
      projects: [
        {
          id: projectA,
          name: 'Oldest',
          status: 'live',
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
        {
          id: projectB,
          name: 'Middle',
          status: 'live',
          createdAt: new Date('2026-02-01T00:00:00Z'),
        },
        {
          id: projectC,
          name: 'Newest',
          status: 'live',
          createdAt: new Date('2026-03-01T00:00:00Z'),
        },
      ],
      services: [
        { id: serviceA, projectId: projectA, name: 'Lookup' },
        { id: serviceB, projectId: projectB, name: 'Middle tool' },
        { id: serviceC, projectId: projectC, name: 'Newest tool' },
      ],
    });

    const plan = await server.inject({
      method: 'GET',
      url: '/v1/service-plan',
      headers: auth(),
    });
    expect(plan.statusCode).toBe(200);
    expect(plan.json()).toMatchObject({
      tier: 'starter',
      live_service_limit: 1,
      live_services: 3,
      restricted_service_count: 2,
    });
    expect(plan.json().restricted_services).toEqual([
      expect.objectContaining({ id: serviceB, project_name: 'Middle' }),
      expect.objectContaining({ id: serviceC, project_name: 'Newest' }),
    ]);
    expect(plan.json().notices).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'slot_drop' })]),
    );

    const ticket = await server.inject({
      method: 'POST',
      url: '/v1/tickets',
      headers: auth(),
      payload: {
        project_id: projectC,
        sellable_item_id: itemId,
        idempotency_key: '88888888-8888-4888-8888-888888888888',
      },
    });
    expect(ticket.statusCode).toBe(409);
    expect(ticket.json().code).toBe('over_live_slots');
    expect(ticket.json().reason).toContain('live services');
  });
});
