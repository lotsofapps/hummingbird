import { describe, expect, it, vi } from 'vitest';
import { createAesGcmEncryption } from './commerce.js';
import { CommerceError } from '@hummingbird/domain/errors';
import {
  availableLiveServices,
  effectivePlanStatus,
  orderedLiveServices,
  restrictedServiceIds,
  sandboxLimit,
  type ServicePlanProject,
  type ServicePlanService,
  type ServicePlanState,
} from '@hummingbird/domain/service-plan';
import {
  createServicePlanUseCases,
  type PendingServicePlanChange,
  type ServicePlanAudit,
  type ServicePlanBilling,
  type ServicePlanRecord,
  type ServicePlanStore,
  type ServicePlanWebhookEvent,
} from './service-plan.js';

const creatorId = 'creator-1';
const encryption = createAesGcmEncryption('11'.repeat(32));

function defaultPlan(now: Date): ServicePlanRecord {
  return {
    creatorId,
    status: 'active',
    tier: 'free',
    studioExtraBlocks: 0,
    pendingTier: null,
    pendingStudioExtraBlocks: null,
    pendingEffectiveAt: null,
    paddleSubscriptionId: null,
    paddleCustomerId: null,
    currentPeriodStart: null,
    currentPeriodEnd: null,
    graceEndsAt: null,
    launchGraceEndsAt: null,
    launchGraceNotifiedAt: null,
    launchGraceClosedAt: null,
    lastEventAt: null,
    lastEventId: null,
    updatedAt: now,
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

class MemoryServicePlanStore implements ServicePlanStore {
  plan: ServicePlanRecord;
  projects: ServicePlanProject[];
  services: ServicePlanService[];
  audits: ServicePlanAudit[] = [];

  constructor(now: Date) {
    this.plan = defaultPlan(now);
    this.projects = [];
    this.services = [];
  }

  async getSnapshot() {
    return {
      plan: this.plan,
      projects: this.projects,
      services: this.services,
    };
  }

  async recordAudit(_creatorId: string, audit: ServicePlanAudit) {
    this.audits.push(audit);
  }

  async savePendingCheckout(input: {
    creatorId: string;
    tier: ServicePlanRecord['tier'];
    studioExtraBlocks: number;
    now: Date;
    audit: ServicePlanAudit;
  }) {
    this.plan = {
      ...this.plan,
      pendingTier: input.tier as PendingServicePlanChange['tier'],
      pendingStudioExtraBlocks: input.studioExtraBlocks,
      pendingEffectiveAt: null,
      updatedAt: input.now,
    };
    this.audits.push(input.audit);
    return this.plan;
  }

  async savePendingChange(input: {
    creatorId: string;
    pending: PendingServicePlanChange | null;
    now: Date;
    audit: ServicePlanAudit;
  }) {
    this.plan = {
      ...this.plan,
      pendingTier: input.pending?.tier ?? null,
      pendingStudioExtraBlocks: input.pending?.studioExtraBlocks ?? null,
      pendingEffectiveAt: input.pending?.effectiveAt ?? null,
      updatedAt: input.now,
    };
    this.audits.push(input.audit);
    return this.plan;
  }

  async applySubscriptionEvent(input: {
    event: ServicePlanWebhookEvent;
    now: Date;
  }) {
    const { event, now } = input;
    if (event.eventId === this.plan.lastEventId)
      return {
        changed: false,
        creatorId,
        newlyRestricted: [],
        newlyRestored: [],
      };
    if (
      this.plan.lastEventAt &&
      event.occurredAt.getTime() < this.plan.lastEventAt.getTime()
    )
      return {
        changed: false,
        creatorId,
        newlyRestricted: [],
        newlyRestored: [],
      };
    const before = restrictedServiceIds(
      stateOf(this.plan, now),
      this.projects,
      this.services,
      now,
    );
    const pendingMatches =
      event.status === 'canceled' ||
      (event.status === 'active' && this.plan.pendingEffectiveAt === null) ||
      (this.plan.pendingTier === event.tier &&
        this.plan.pendingStudioExtraBlocks === event.studioExtraBlocks);
    this.plan = {
      ...this.plan,
      status: event.status,
      tier: event.tier,
      studioExtraBlocks: event.studioExtraBlocks,
      pendingTier: pendingMatches ? null : this.plan.pendingTier,
      pendingStudioExtraBlocks: pendingMatches
        ? null
        : this.plan.pendingStudioExtraBlocks,
      pendingEffectiveAt: pendingMatches ? null : this.plan.pendingEffectiveAt,
      paddleSubscriptionId: event.subscriptionId,
      paddleCustomerId: event.customerId,
      currentPeriodStart: event.currentPeriodStart,
      currentPeriodEnd: event.currentPeriodEnd,
      graceEndsAt: event.graceEndsAt,
      lastEventAt: event.occurredAt,
      lastEventId: event.eventId,
      updatedAt: now,
    };
    const after = restrictedServiceIds(
      stateOf(this.plan, now),
      this.projects,
      this.services,
      now,
    );
    const ordered = orderedLiveServices(this.projects, this.services);
    const change = (id: string) => {
      const service = ordered.find((entry) => entry.id === id)!;
      return {
        id,
        name: service.name,
        projectId: service.projectId,
        projectName: service.projectName,
      };
    };
    const newlyRestricted = ordered
      .filter((entry) => after.has(entry.id) && !before.has(entry.id))
      .reverse()
      .map((entry) => change(entry.id));
    const newlyRestored = ordered
      .filter((entry) => before.has(entry.id) && !after.has(entry.id))
      .map((entry) => change(entry.id));
    return { changed: true, creatorId, newlyRestricted, newlyRestored };
  }

  async sweep() {
    return [];
  }

  async promoteProject(input: {
    creatorId: string;
    projectId: string;
    now: Date;
    audit: ServicePlanAudit;
  }) {
    const state = stateOf(this.plan, input.now);
    const project = this.projects.find((entry) => entry.id === input.projectId);
    if (!project) throw new CommerceError('not_found', 'project not found');
    const available = availableLiveServices(
      state,
      this.projects,
      this.services,
      input.now,
    );
    const needed = this.services.filter(
      (service) => service.projectId === project.id,
    ).length;
    if (state.status === 'restricted' || state.status === 'canceled')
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
    if (available < needed)
      throw new CommerceError(
        'over_live_slots',
        `This project has ${needed} live service(s), but your plan has ${available} live-service capacity available. Choose a larger plan or add Studio blocks.`,
        '/setup',
      );
    this.projects = this.projects.map((entry) =>
      entry.id === project.id
        ? { ...entry, status: 'live', madeLiveAt: input.now }
        : entry,
    );
    this.audits.push(input.audit);
    return { id: project.id, name: project.name, status: 'live' as const };
  }

  async demoteProject(input: {
    creatorId: string;
    projectId: string;
    now: Date;
    audit: ServicePlanAudit;
  }) {
    const state = stateOf(this.plan, input.now);
    const project = this.projects.find((entry) => entry.id === input.projectId);
    if (!project) throw new CommerceError('not_found', 'project not found');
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
    const count = this.projects.filter(
      (entry) => entry.status === 'sandbox',
    ).length;
    const limit = sandboxLimit(state, input.now);
    if (count >= limit)
      throw new CommerceError(
        'sandbox_limit',
        `The sandbox project limit (${limit}) is reached. Choose a larger plan for another sandbox project.`,
        '/setup',
      );
    this.projects = this.projects.map((entry) =>
      entry.id === project.id
        ? { ...entry, status: 'sandbox', madeLiveAt: null }
        : entry,
    );
    this.audits.push(input.audit);
    return {
      id: project.id,
      name: project.name,
      status: 'sandbox' as const,
    };
  }

  async getNotificationEmailCiphertext() {
    return null;
  }
}

function project(
  id: string,
  overrides: Partial<ServicePlanProject> = {},
): ServicePlanProject {
  return {
    id,
    name: `Project ${id}`,
    status: 'live',
    madeLiveAt: new Date('2026-01-01T00:00:00Z'),
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function service(
  id: string,
  projectId: string,
  createdAt = new Date('2026-01-02T00:00:00Z'),
): ServicePlanService {
  return { id, projectId, name: `Service ${id}`, createdAt };
}

function billing(secret = 'whsec_test') {
  const startCheckout = vi.fn(async () => ({
    checkoutUrl: 'https://pay.example/checkout',
  }));
  const changeSubscription = vi.fn(async () => undefined);
  const parseWebhookEvent = vi.fn((payload: unknown) => {
    const value = payload as {
      eventId: string;
      subscriptionId: string;
      customerId?: string | null;
      creatorId?: string | null;
      status: ServicePlanWebhookEvent['status'];
      tier: ServicePlanWebhookEvent['tier'];
      studioExtraBlocks?: number;
      occurredAt?: string;
      currentPeriodStart?: string | null;
      currentPeriodEnd?: string | null;
      graceEndsAt?: string | null;
    };
    return {
      eventId: value.eventId,
      subscriptionId: value.subscriptionId,
      customerId: value.customerId ?? null,
      creatorId: value.creatorId ?? creatorId,
      status: value.status,
      tier: value.tier,
      studioExtraBlocks: value.studioExtraBlocks ?? 0,
      occurredAt: new Date(value.occurredAt ?? '2026-12-01T10:00:00Z'),
      currentPeriodStart: value.currentPeriodStart
        ? new Date(value.currentPeriodStart)
        : null,
      currentPeriodEnd: value.currentPeriodEnd
        ? new Date(value.currentPeriodEnd)
        : null,
      graceEndsAt: value.graceEndsAt ? new Date(value.graceEndsAt) : null,
    };
  });
  const verifyWebhookSignature = vi.fn(() => undefined);
  const billing: ServicePlanBilling = {
    startCheckout,
    changeSubscription,
    verifyWebhookSignature,
    parseWebhookEvent,
  };
  return {
    billing,
    startCheckout,
    changeSubscription,
    parseWebhookEvent,
    verifyWebhookSignature,
    secret,
  };
}

function useCases(
  memory: MemoryServicePlanStore,
  at: () => Date,
  mocked = billing(),
) {
  return createServicePlanUseCases({
    store: memory,
    billing: mocked.billing,
    encryption,
    now: at,
  });
}

function webhookPayload(
  overrides: Partial<ServicePlanWebhookEvent> = {},
): ServicePlanWebhookEvent {
  return {
    eventId: 'evt-1',
    subscriptionId: 'sub-1',
    customerId: 'ctm-1',
    creatorId,
    status: 'active',
    tier: 'builder',
    studioExtraBlocks: 0,
    occurredAt: new Date('2026-12-01T10:00:00Z'),
    currentPeriodStart: new Date('2026-12-01T00:00:00Z'),
    currentPeriodEnd: new Date('2027-01-01T00:00:00Z'),
    graceEndsAt: null,
    ...overrides,
  };
}

describe('service plan use cases', () => {
  it('starts checkout with the chosen tier and Studio extra blocks', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    await expect(
      plan.startCheckout(creatorId, {
        tier: 'studio',
        studio_extra_blocks: 2,
      }),
    ).resolves.toEqual({ checkout_url: 'https://pay.example/checkout' });
    expect(mocked.startCheckout).toHaveBeenCalledWith({
      creatorId,
      tier: 'studio',
      studioExtraBlocks: 2,
      subscriptionId: null,
    });
    expect(memory.plan).toMatchObject({
      pendingTier: 'studio',
      pendingStudioExtraBlocks: 2,
      pendingEffectiveAt: null,
    });
    expect(memory.audits).toEqual([
      expect.objectContaining({
        actorType: 'creator_service',
        actorId: creatorId,
        entityType: 'service_plan',
        entityId: creatorId,
        action: 'service_plan_checkout_started',
      }),
    ]);
  });

  it('refuses checkout while the plan is restricted', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = { ...memory.plan, status: 'restricted' };
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    await expect(
      plan.startCheckout(creatorId, { tier: 'starter' }),
    ).rejects.toMatchObject({ code: 'service_plan_restricted' });
    expect(mocked.startCheckout).not.toHaveBeenCalled();
  });

  it('applies a signed webhook to capacity and audits service restrictions', async () => {
    const now = new Date('2026-12-01T10:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.projects = [project('p1'), project('p2')];
    memory.services = [
      service('s1', 'p1', new Date('2026-01-02T00:00:00Z')),
      service('s2', 'p2', new Date('2026-01-03T00:00:00Z')),
    ];
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    await expect(
      plan.handleWebhook({
        rawBody: JSON.stringify(webhookPayload({ tier: 'starter' })),
        signature: 'sig',
      }),
    ).resolves.toEqual({ received: true, changed: true });
    expect(memory.plan).toMatchObject({
      tier: 'starter',
      studioExtraBlocks: 0,
      paddleSubscriptionId: 'sub-1',
    });
    const view = await plan.getPlan(creatorId);
    expect(view).toMatchObject({
      tier: 'starter',
      live_service_limit: 1,
      live_services: 2,
      available_live_services: 0,
      restricted_service_count: 1,
      sandbox_limit: 2,
    });
    expect(view.restricted_services).toEqual([
      {
        id: 's2',
        name: 'Service s2',
        project_id: 'p2',
        project_name: 'Project p2',
      },
    ]);
    expect(view.notices.some((notice) => notice.code === 'slot_drop')).toBe(
      true,
    );
  });

  it('treats duplicate and older Paddle webhooks as idempotent no-ops', async () => {
    const now = new Date('2026-12-01T10:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    const plan = useCases(memory, () => now);
    await plan.handleWebhook({
      rawBody: JSON.stringify(webhookPayload({ eventId: 'evt-2' })),
      signature: 'sig',
    });
    const audits = memory.audits.length;
    await expect(
      plan.handleWebhook({
        rawBody: JSON.stringify(webhookPayload({ eventId: 'evt-2' })),
        signature: 'sig',
      }),
    ).resolves.toEqual({ received: true, changed: false });
    await expect(
      plan.handleWebhook({
        rawBody: JSON.stringify(
          webhookPayload({
            eventId: 'evt-1',
            occurredAt: new Date('2026-12-01T09:00:00Z'),
            tier: 'starter',
          }),
        ),
        signature: 'sig',
      }),
    ).resolves.toEqual({ received: true, changed: false });
    expect(memory.plan.tier).toBe('builder');
    expect(memory.audits.length).toBe(audits);
  });

  it('rejects a bad webhook signature or payload', async () => {
    const now = new Date('2026-12-01T10:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    const mocked = billing();
    mocked.verifyWebhookSignature.mockImplementationOnce(() => {
      throw new Error('bad signature');
    });
    const plan = useCases(memory, () => now, mocked);
    await expect(
      plan.handleWebhook({ rawBody: '{}', signature: 'bad' }),
    ).rejects.toMatchObject({ code: 'invalid_request' });
  });

  it('upgrades immediately with a prorated charge estimate and clears pending change', async () => {
    const now = new Date('2026-12-16T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      tier: 'starter',
      paddleSubscriptionId: 'sub-1',
      currentPeriodStart: new Date('2026-12-01T00:00:00Z'),
      currentPeriodEnd: new Date('2026-12-31T00:00:00Z'),
      pendingTier: 'studio',
      pendingStudioExtraBlocks: 0,
      pendingEffectiveAt: new Date('2026-12-31T00:00:00Z'),
    };
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    const view = await plan.changePlan(creatorId, { tier: 'builder' });
    expect(mocked.changeSubscription).toHaveBeenCalledWith({
      subscriptionId: 'sub-1',
      tier: 'builder',
      studioExtraBlocks: 0,
      mode: 'upgrade',
      prorationBillingMode: 'prorated_immediately',
    });
    expect(view.tier).toBe('starter');
    expect(view.pending_change).toBeNull();
    expect(memory.plan.pendingTier).toBeNull();
  });

  it('schedules a downgrade for the period end and keeps current capacity until the webhook', async () => {
    const now = new Date('2026-12-16T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      tier: 'builder',
      paddleSubscriptionId: 'sub-1',
      currentPeriodStart: new Date('2026-12-01T00:00:00Z'),
      currentPeriodEnd: new Date('2026-12-31T00:00:00Z'),
    };
    memory.projects = [project('p1')];
    memory.services = [service('s1', 'p1')];
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    const view = await plan.changePlan(creatorId, { tier: 'starter' });
    expect(mocked.changeSubscription).toHaveBeenCalledWith({
      subscriptionId: 'sub-1',
      tier: 'starter',
      studioExtraBlocks: 0,
      mode: 'downgrade',
    });
    expect(view.tier).toBe('builder');
    expect(view.live_service_limit).toBe(3);
    expect(view.pending_change).toEqual({
      tier: 'starter',
      studio_extra_blocks: 0,
      effective_at: '2026-12-31T00:00:00.000Z',
    });
  });

  it('uses next-period billing when the upgrade proration is under the minimum', async () => {
    const now = new Date('2026-12-30T23:59:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      tier: 'starter',
      paddleSubscriptionId: 'sub-1',
      currentPeriodStart: new Date('2026-12-01T00:00:00Z'),
      currentPeriodEnd: new Date('2026-12-31T00:00:00Z'),
    };
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    await plan.changePlan(creatorId, { tier: 'builder' });
    expect(mocked.changeSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'upgrade',
        prorationBillingMode: 'prorated_next_billing_period',
      }),
    );
  });

  it('refuses a no-op plan change and changes without a subscription', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    await expect(
      plan.changePlan(creatorId, { tier: 'starter' }),
    ).rejects.toMatchObject({ code: 'invalid_request' });
    memory.plan = {
      ...memory.plan,
      tier: 'starter',
      paddleSubscriptionId: 'sub-1',
    };
    await expect(
      plan.changePlan(creatorId, { tier: 'starter' }),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(mocked.changeSubscription).not.toHaveBeenCalled();
  });

  it('gives Studio blocks their live-service and sandbox capacity', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      tier: 'studio',
      studioExtraBlocks: 2,
    };
    const plan = useCases(memory, () => now);
    const view = await plan.getPlan(creatorId);
    expect(view).toMatchObject({
      tier: 'studio',
      studio_extra_blocks: 2,
      price_minor: 3000,
      live_service_limit: 20,
      sandbox_limit: 8,
    });
  });

  it('keeps launch-grace live services serving and counts them in the notice', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      launchGraceEndsAt: new Date('2026-12-15T00:00:00Z'),
    };
    memory.projects = [project('p1'), project('p2')];
    memory.services = [
      service('s1', 'p1', new Date('2026-01-02T00:00:00Z')),
      service('s2', 'p2', new Date('2026-01-03T00:00:00Z')),
    ];
    const plan = useCases(memory, () => now);
    const view = await plan.getPlan(creatorId);
    expect(view).toMatchObject({
      live_services: 2,
      live_service_limit: 0,
      available_live_services: 0,
      restricted_service_count: 0,
    });
    expect(view.notices.some((notice) => notice.code === 'launch_grace')).toBe(
      true,
    );
    expect(view.notices[0]!.message).toContain('2 live services');
  });

  it('restricts services after past-due grace and reports them', async () => {
    const now = new Date('2026-12-10T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      status: 'past_due',
      tier: 'builder',
      graceEndsAt: new Date('2026-12-09T00:00:00Z'),
    };
    memory.projects = [project('p1')];
    memory.services = [service('s1', 'p1')];
    const plan = useCases(memory, () => now);
    const view = await plan.getPlan(creatorId);
    expect(view).toMatchObject({
      status: 'restricted',
      live_service_limit: 0,
      available_live_services: 0,
      restricted_service_count: 1,
      sandbox_limit: 1,
    });
  });

  it('promotes a sandbox project through the plan store with audit', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = { ...memory.plan, tier: 'starter' };
    memory.projects = [
      project('p1', {
        status: 'sandbox',
        madeLiveAt: null,
        createdAt: now,
      }),
    ];
    memory.services = [service('s1', 'p1', now)];
    const plan = useCases(memory, () => now);
    await expect(plan.promoteProject(creatorId, 'p1')).resolves.toMatchObject({
      id: 'p1',
      status: 'live',
    });
    expect(memory.projects[0]!.status).toBe('live');
    expect(memory.audits.at(-1)).toMatchObject({
      action: 'project_promoted',
      entityType: 'project',
      projectId: 'p1',
    });
  });

  it('demotes a live project through the plan store with audit', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = { ...memory.plan, tier: 'starter' };
    memory.projects = [
      project('p1', { status: 'live', madeLiveAt: now, createdAt: now }),
    ];
    memory.services = [service('s1', 'p1', now)];
    const plan = useCases(memory, () => now);
    await expect(plan.demoteProject(creatorId, 'p1')).resolves.toMatchObject({
      id: 'p1',
      status: 'sandbox',
    });
    expect(memory.projects[0]!.status).toBe('sandbox');
    expect(memory.projects[0]!.madeLiveAt).toBeNull();
    expect(memory.audits.at(-1)).toMatchObject({
      action: 'project_demoted',
      entityType: 'project',
      entityId: 'p1',
      before: { status: 'live' },
      after: { status: 'sandbox' },
      projectId: 'p1',
    });
  });

  it('refuses demotion when the sandbox project limit is full', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.projects = [
      project('live', { status: 'live', madeLiveAt: now, createdAt: now }),
      project('sandbox', {
        status: 'sandbox',
        madeLiveAt: null,
        createdAt: now,
      }),
    ];
    const plan = useCases(memory, () => now);
    await expect(plan.demoteProject(creatorId, 'live')).rejects.toMatchObject({
      code: 'sandbox_limit',
      fixUrl: '/setup',
    });
    expect(memory.projects[0]!.status).toBe('live');
    expect(memory.audits).toHaveLength(0);
  });
});
