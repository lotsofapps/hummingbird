import { afterEach, describe, expect, it, vi } from 'vitest';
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
  availableLiveSlots,
  effectivePlanStatus,
  restrictedProjectIds,
  type ServicePlanProject,
  type ServicePlanState,
} from '@hummingbird/domain/service-plan';
import { CommerceError } from '@hummingbird/domain/errors';
import type { CreatorService } from '@hummingbird/providers';
import { createPaddleServicePlanBilling } from '@hummingbird/providers';
import type { ConnectionStore } from '@hummingbird/db';
import { createServer } from './server.js';

const NOW = new Date('2026-12-16T12:00:00.000Z');
const CHECKOUT_URL = 'https://pay.paddle.test/checkout';
const projectA = '11111111-1111-4111-8111-111111111111';
const projectB = '22222222-2222-4222-8222-222222222222';
const projectC = '33333333-3333-4333-8333-333333333333';
const foreignProject = '44444444-4444-4444-8444-444444444444';
const itemId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

type FixtureProject = {
  id: string;
  creatorId: string;
  name: string;
  environment: 'sandbox' | 'live';
  stage: 'published' | 'archived';
  madeLiveAt: Date | null;
  createdAt: Date;
};

type FixtureOptions = {
  plans?: Record<string, Partial<ServicePlanRecord>>;
  projects?: Array<{
    id: string;
    creatorId?: string;
    name?: string;
    environment?: 'sandbox' | 'live';
    stage?: 'published' | 'archived';
    madeLiveAt?: Date | null;
    createdAt?: Date;
  }>;
};

function defaultPlan(creatorId: string): ServicePlanRecord {
  return {
    creatorId,
    status: 'active',
    paidLiveSlots: 0,
    pendingLiveSlots: null,
    paddleSubscriptionId: null,
    paddleCustomerId: null,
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
    paidLiveSlots: plan.paidLiveSlots,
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
      environment: project.environment ?? 'sandbox',
      stage: project.stage ?? 'published',
      madeLiveAt:
        project.madeLiveAt === undefined ? createdAt : project.madeLiveAt,
      createdAt,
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
        environment: project.environment,
        stage: project.stage,
        madeLiveAt: project.madeLiveAt,
        createdAt: project.createdAt,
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
      };
    },
    async recordAudit(_creatorId, audit) {
      audits.push(audit);
    },
    async savePendingCheckout({ creatorId, liveSlots, now, audit }) {
      const next = {
        ...planFor(creatorId),
        pendingLiveSlots: liveSlots,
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
      if (!project || project.creatorId !== creatorId)
        throw new CommerceError('not_found', 'project not found');
      const plan = planFor(creatorId);
      if (!activePlanStatus(effectivePlanStatus(plan, now)))
        throw new CommerceError(
          'service_plan_restricted',
          'The service plan is restricted.',
        );
      if (
        availableLiveSlots(
          stateOf(plan, now),
          domainProjects(creatorId),
          now,
        ) <= 0
      )
        throw new CommerceError('no_live_slot', 'no live slot is available');
      project.environment = 'live';
      project.stage = 'published';
      project.madeLiveAt = now;
      audits.push(audit);
      return { id: project.id, name: project.name, environment: 'live' };
    },
    async getNotificationEmailCiphertext() {
      return null;
    },
  };

  const fetchImpl = vi.fn(
    async (
      input: string | URL | Request,
      init?: RequestInit,
    ): Promise<Response> => {
      void input;
      void init;
      return {
        ok: true,
        status: 201,
        json: async () => ({ data: { checkout: { url: CHECKOUT_URL } } }),
      } as Response;
    },
  );
  const billing = createPaddleServicePlanBilling({
    apiKey: 'pdl_test_key',
    webhookSecret: 'whsec_test_secret',
    priceId: 'pri_test_live_slot',
    apiBase: 'https://paddle.test',
    fetchImpl,
  });
  const encryption: CommerceEncryption = createAesGcmEncryption(
    '11'.repeat(32),
  );

  function restrictedFor(creatorId: string, project: FixtureProject): boolean {
    return restrictedProjectIds(
      stateOf(planFor(creatorId), NOW),
      domainProjects(creatorId),
      NOW,
    ).has(project.id);
  }

  function projectRecord(project: FixtureProject) {
    return {
      id: project.id,
      name: project.name,
      environment: project.environment,
      restricted: restrictedFor(project.creatorId, project),
      stage: project.stage,
      mode: project.environment,
      config: {
        sandbox: {
          service_url: null,
          payment_path: null,
          checkout_url: null,
          params: {},
        },
        live: {
          service_url: null,
          payment_path: null,
          checkout_url: null,
          params: {},
        },
      },
      endpointCount: 0,
      planCount: 0,
      itemCount: 0,
      createdAt: project.createdAt,
      updatedAt: project.createdAt,
    };
  }

  const offersStore = {
    findActiveCreatorKey: vi.fn(async (hash: string) => {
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
      return project && project.creatorId === creatorId
        ? projectRecord(project)
        : null;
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
        projectStage: project.stage,
        projectMode: project.environment,
        plan: {
          paid: true,
          within_live_slots: !restrictedFor(project.creatorId, project),
        },
        offerStage: 'published' as const,
        projectConfig: {
          sandbox: {
            service_url: null,
            payment_path: null,
            checkout_url: null,
            params: {},
          },
          live: {
            service_url: 'https://creator.example/api',
            payment_path: 'provider_checkout' as const,
            checkout_url: 'https://creator.example/checkout',
            params: {},
          },
        },
        projectRestricted: restrictedFor(project.creatorId, project),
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
    fees: { listFeeModels: vi.fn(async () => []) },
    notifications: { set: vi.fn(async () => ({ email: null })) },
    servicePlan,
    creator: {
      reserve: vi.fn(),
      confirm: vi.fn(),
      fetchMetadata: vi.fn(),
      probeEndpoint: vi.fn(),
    } as CreatorService,
    connections: {} as ConnectionStore,
    handles: {} as PurchaseHandleSigner,
    encryption,
    hashKey: (raw) => `hashed:${raw}`,
    ticketBaseUrl: 'https://dash.example',
  });
  servers.push(server);
  return { server, plans, projects, audits, fetchImpl, applySubscriptionEvent };
}

function auth(key = 'key-1') {
  return { authorization: `Bearer ${key}` };
}

describe('creator API routes', () => {
  it('refuses to sell a sandbox project and keeps its setup reads working', async () => {
    const { server } = setup({
      plans: { 'creator-1': { paidLiveSlots: 0 } },
      projects: [{ id: projectA, environment: 'sandbox' }],
    });

    const projectsResponse = await server.inject({
      method: 'GET',
      url: '/v1/projects',
      headers: auth(),
    });
    expect(projectsResponse.statusCode).toBe(200);
    expect(projectsResponse.json()[0]).toMatchObject({
      id: projectA,
      mode: 'sandbox',
    });

    const planResponse = await server.inject({
      method: 'GET',
      url: '/v1/service-plan',
      headers: auth(),
    });
    expect(planResponse.statusCode).toBe(200);
    expect(planResponse.json()).toMatchObject({ sandbox_limit: 1 });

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
    expect(ticket.json().code).toBe('test_mode');
  });

  it('refuses an unsigned or wrongly signed Paddle webhook and changes nothing', async () => {
    const { server, plans, applySubscriptionEvent } = setup({
      plans: { 'creator-1': { paidLiveSlots: 0 } },
      projects: [{ id: projectA, environment: 'sandbox' }],
    });
    const payload = JSON.stringify({
      event_id: 'evt_1',
      event_type: 'subscription.activated',
      occurred_at: NOW.toISOString(),
      data: {
        id: 'sub_1',
        status: 'active',
        customer_id: 'ctm_1',
        quantity: 2,
        custom_data: { creator_id: 'creator-1' },
      },
    });

    const unsigned = await server.inject({
      method: 'POST',
      url: '/v1/billing/paddle/webhook',
      headers: { 'content-type': 'application/json' },
      payload,
    });
    expect(unsigned.statusCode).toBe(400);
    expect(unsigned.json().code).toBe('invalid_request');

    const timestamp = Math.floor(NOW.getTime() / 1000);
    const wronglySigned = await server.inject({
      method: 'POST',
      url: '/v1/billing/paddle/webhook',
      headers: {
        'content-type': 'application/json',
        'paddle-signature': `ts=${timestamp};h1=${'00'.repeat(32)}`,
      },
      payload,
    });
    expect(wronglySigned.statusCode).toBe(400);
    expect(wronglySigned.json().code).toBe('invalid_request');

    expect(applySubscriptionEvent).not.toHaveBeenCalled();
    expect(plans.get('creator-1')?.paidLiveSlots).toBe(0);
  });

  it('never grants a slot from a browser return alone', async () => {
    const { server, plans, applySubscriptionEvent } = setup({
      plans: { 'creator-1': { paidLiveSlots: 0 } },
      projects: [{ id: projectA, environment: 'sandbox' }],
    });

    const returned = await server.inject({
      method: 'GET',
      url: '/v1/service-plan?checkout=success&subscription_id=sub_1&live_slots=3',
      headers: auth(),
    });
    expect(returned.statusCode).toBe(200);
    expect(returned.json().paid_live_slots).toBe(0);

    const checkout = await server.inject({
      method: 'POST',
      url: '/v1/service-plan/checkout',
      headers: auth(),
      payload: { live_slots: 2 },
    });
    expect(checkout.statusCode).toBe(200);
    expect(checkout.json().checkout_url).toBe(CHECKOUT_URL);

    const afterCheckout = await server.inject({
      method: 'GET',
      url: '/v1/service-plan?paid_live_slots=2',
      headers: auth(),
    });
    expect(afterCheckout.json().paid_live_slots).toBe(0);
    expect(plans.get('creator-1')?.paidLiveSlots).toBe(0);
    expect(applySubscriptionEvent).not.toHaveBeenCalled();
  });

  it('refuses promotion without an available live slot and leaves the project sandbox', async () => {
    const { server } = setup({
      plans: { 'creator-1': { paidLiveSlots: 0 } },
      projects: [{ id: projectA, environment: 'sandbox' }],
    });

    const promoted = await server.inject({
      method: 'POST',
      url: `/v1/projects/${projectA}/promote`,
      headers: auth(),
    });
    expect(promoted.statusCode).toBe(409);
    expect(promoted.json().code).toBe('no_live_slot');

    const projects = await server.inject({
      method: 'GET',
      url: '/v1/projects',
      headers: auth(),
    });
    expect(projects.json()[0]).toMatchObject({
      id: projectA,
      mode: 'sandbox',
    });
  });

  it('refuses new checkout and promotion on a restricted account and keeps reads working', async () => {
    const { server } = setup({
      plans: { 'creator-1': { status: 'restricted', paidLiveSlots: 0 } },
      projects: [{ id: projectA, environment: 'sandbox' }],
    });

    const plan = await server.inject({
      method: 'GET',
      url: '/v1/service-plan',
      headers: auth(),
    });
    expect(plan.statusCode).toBe(200);
    expect(plan.json().status).toBe('restricted');

    const projects = await server.inject({
      method: 'GET',
      url: '/v1/projects',
      headers: auth(),
    });
    expect(projects.statusCode).toBe(200);

    const checkout = await server.inject({
      method: 'POST',
      url: '/v1/service-plan/checkout',
      headers: auth(),
      payload: { live_slots: 1 },
    });
    expect(checkout.statusCode).toBe(409);
    expect(checkout.json().code).toBe('service_plan_restricted');

    const promote = await server.inject({
      method: 'POST',
      url: `/v1/projects/${projectA}/promote`,
      headers: auth(),
    });
    expect(promote.statusCode).toBe(409);
    expect(promote.json().code).toBe('service_plan_restricted');
  });

  it('scopes service-plan reads, checkout and project promotion to the authenticated creator', async () => {
    const { server, fetchImpl } = setup({
      plans: {
        'creator-1': { paidLiveSlots: 1 },
        'creator-2': { paidLiveSlots: 4 },
      },
      projects: [
        { id: projectA, creatorId: 'creator-1', environment: 'sandbox' },
        { id: foreignProject, creatorId: 'creator-2', environment: 'sandbox' },
      ],
    });

    const firstPlan = await server.inject({
      method: 'GET',
      url: '/v1/service-plan',
      headers: auth('key-1'),
    });
    expect(firstPlan.json().paid_live_slots).toBe(1);

    const secondPlan = await server.inject({
      method: 'GET',
      url: '/v1/service-plan',
      headers: auth('key-2'),
    });
    expect(secondPlan.json().paid_live_slots).toBe(4);

    const foreignPromote = await server.inject({
      method: 'POST',
      url: `/v1/projects/${foreignProject}/promote`,
      headers: auth('key-1'),
    });
    expect(foreignPromote.statusCode).toBe(404);

    const ownPromote = await server.inject({
      method: 'POST',
      url: `/v1/projects/${projectA}/promote`,
      headers: auth('key-1'),
    });
    expect(ownPromote.statusCode).toBe(200);
    expect(ownPromote.json().mode).toBe('live');

    const foreignCheckout = await server.inject({
      method: 'POST',
      url: '/v1/service-plan/checkout',
      headers: auth('key-2'),
      payload: { live_slots: 2, creator_id: 'creator-1' },
    });
    expect(foreignCheckout.statusCode).toBe(200);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe('https://paddle.test/transactions');
    const body = JSON.parse(String(init?.body));
    expect(body.items).toEqual([
      { price_id: 'pri_test_live_slot', quantity: 2 },
    ]);
    expect(body.custom_data).toEqual({ creator_id: 'creator-2' });
  });

  it('exposes the launch grace notice and buys slots through Paddle checkout', async () => {
    const launchGraceEndsAt = new Date(NOW.getTime() + 14 * 86_400_000);
    const { server, fetchImpl } = setup({
      plans: {
        'creator-1': {
          paidLiveSlots: 0,
          launchGraceEndsAt,
        },
      },
      projects: [
        {
          id: projectA,
          environment: 'live',
          createdAt: new Date(NOW.getTime() - 86_400_000),
        },
      ],
    });

    const plan = await server.inject({
      method: 'GET',
      url: '/v1/service-plan',
      headers: auth(),
    });
    expect(plan.statusCode).toBe(200);
    expect(plan.json()).toMatchObject({
      launch_grace_ends_at: launchGraceEndsAt.toISOString(),
      paid_live_slots: 0,
      live_projects: 1,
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
      payload: { live_slots: 2 },
    });
    expect(checkout.statusCode).toBe(200);
    expect(checkout.json()).toEqual({ checkout_url: CHECKOUT_URL });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe('https://paddle.test/transactions');
    expect((init?.headers as Record<string, string>).authorization).toBe(
      'Bearer pdl_test_key',
    );
    const body = JSON.parse(String(init?.body));
    expect(body.items).toEqual([
      { price_id: 'pri_test_live_slot', quantity: 2 },
    ]);
    expect(body.custom_data).toEqual({ creator_id: 'creator-1' });
  });

  it('exposes slot-drop notices and refuses sales for restricted projects', async () => {
    const { server } = setup({
      plans: { 'creator-1': { paidLiveSlots: 1 } },
      projects: [
        {
          id: projectA,
          name: 'Oldest',
          environment: 'live',
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
        {
          id: projectB,
          name: 'Middle',
          environment: 'live',
          createdAt: new Date('2026-02-01T00:00:00Z'),
        },
        {
          id: projectC,
          name: 'Newest',
          environment: 'live',
          createdAt: new Date('2026-03-01T00:00:00Z'),
        },
      ],
    });

    const plan = await server.inject({
      method: 'GET',
      url: '/v1/service-plan',
      headers: auth(),
    });
    expect(plan.statusCode).toBe(200);
    expect(plan.json()).toMatchObject({
      paid_live_slots: 1,
      live_projects: 3,
      locked_projects: 2,
    });
    expect(plan.json().notices).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'slot_drop' })]),
    );

    for (const linkId of ['link-middle', 'link-newest']) {
      const item = await server.inject({
        method: 'GET',
        url: `/v1/public/items/${linkId}`,
      });
      expect(item.statusCode).toBe(404);

      const checkout = await server.inject({
        method: 'POST',
        url: '/v1/public/checkouts',
        payload: {
          sellable_item_link_id: linkId,
          idempotency_key: '77777777-7777-4777-8777-777777777777',
        },
      });
      expect(checkout.statusCode).toBe(404);
    }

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
  });
});
