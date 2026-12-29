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
    waffoOrderId: null,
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
  seen = new Set<string>();
  addons = new Map<
    string,
    { status: 'active' | 'past_due' | 'canceling' | 'canceled' }
  >();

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
    const dedupeKey = `${event.eventType}:${event.eventId}`;
    if (this.seen.has(dedupeKey))
      return {
        changed: false,
        creatorId,
        newlyRestricted: [],
        newlyRestored: [],
      };
    this.seen.add(dedupeKey);
    if (event.scope === 'extra_block') {
      const before = restrictedServiceIds(
        stateOf(this.plan, now),
        this.projects,
        this.services,
        now,
      );
      const status =
        event.kind === 'past_due'
          ? 'past_due'
          : event.kind === 'canceled'
            ? 'canceled'
            : event.kind === 'canceling'
              ? 'canceling'
              : 'active';
      this.addons.set(event.subscriptionId, { status });
      const addonCount = [...this.addons.values()].filter(
        (addon) => addon.status !== 'canceled',
      ).length;
      const blocks = this.plan.tier === 'studio' ? addonCount : 0;
      const canceling = [...this.addons.values()].some(
        (addon) => addon.status === 'canceling',
      );
      const clearsPending =
        this.plan.pendingTier === this.plan.tier &&
        this.plan.pendingStudioExtraBlocks === blocks &&
        !canceling;
      this.plan = {
        ...this.plan,
        studioExtraBlocks: blocks,
        pendingTier: clearsPending ? null : this.plan.pendingTier,
        pendingStudioExtraBlocks: clearsPending
          ? null
          : this.plan.pendingStudioExtraBlocks,
        pendingEffectiveAt: clearsPending ? null : this.plan.pendingEffectiveAt,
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
      return this.diff(before, after);
    }
    const orderMismatch =
      this.plan.waffoOrderId !== null &&
      this.plan.waffoOrderId !== event.subscriptionId;
    if (
      orderMismatch &&
      event.kind !== 'activate' &&
      event.kind !== 'plan_changed' &&
      event.kind !== 'plan_change_scheduled' &&
      event.kind !== 'plan_change_failed'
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
    const addonCount = [...this.addons.values()].filter(
      (addon) => addon.status !== 'canceled',
    ).length;
    const blocksFor = (tier: ServicePlanRecord['tier']) =>
      tier === 'studio' ? addonCount : 0;
    let status = event.status;
    let graceEndsAt = event.graceEndsAt;
    let orderId = this.plan.waffoOrderId;
    let tier: ServicePlanRecord['tier'] = event.tier;
    let blocks = blocksFor(event.tier);
    let periodStart = event.currentPeriodStart;
    let periodEnd = event.currentPeriodEnd;
    let pendingTier = this.plan.pendingTier;
    let pendingBlocks = this.plan.pendingStudioExtraBlocks;
    let pendingAt = this.plan.pendingEffectiveAt;
    if (event.kind === 'plan_change_scheduled') {
      pendingTier = event.tier;
      pendingBlocks = event.studioExtraBlocks;
      pendingAt = event.effectiveAt;
      tier = this.plan.tier;
      blocks = this.plan.studioExtraBlocks;
      status = this.plan.status;
      graceEndsAt = this.plan.graceEndsAt;
      orderId = this.plan.waffoOrderId;
      periodStart = this.plan.currentPeriodStart;
      periodEnd = this.plan.currentPeriodEnd;
    } else if (event.kind === 'plan_change_failed') {
      pendingTier = null;
      pendingBlocks = null;
      pendingAt = null;
      tier = this.plan.tier;
      blocks = this.plan.studioExtraBlocks;
      status = this.plan.status;
      graceEndsAt = this.plan.graceEndsAt;
      orderId = this.plan.waffoOrderId;
      periodStart = this.plan.currentPeriodStart;
      periodEnd = this.plan.currentPeriodEnd;
    } else if (event.kind === 'canceled') {
      if (
        this.plan.status === 'past_due' &&
        this.plan.graceEndsAt &&
        this.plan.graceEndsAt.getTime() > event.occurredAt.getTime()
      ) {
        status = 'past_due';
        graceEndsAt = this.plan.graceEndsAt;
      }
      pendingTier = null;
      pendingBlocks = null;
      pendingAt = null;
      periodStart = event.currentPeriodStart ?? this.plan.currentPeriodStart;
      periodEnd = event.currentPeriodEnd ?? this.plan.currentPeriodEnd;
    } else if (event.kind === 'past_due') {
      graceEndsAt = event.graceEndsAt;
      periodStart = event.currentPeriodStart ?? this.plan.currentPeriodStart;
      periodEnd = event.currentPeriodEnd ?? this.plan.currentPeriodEnd;
    } else if (event.kind === 'activate' || event.kind === 'plan_changed') {
      orderId = event.subscriptionId;
      pendingTier = null;
      pendingBlocks = null;
      pendingAt = null;
      periodStart = event.currentPeriodStart ?? this.plan.currentPeriodStart;
      periodEnd = event.currentPeriodEnd ?? this.plan.currentPeriodEnd;
    } else {
      orderId = this.plan.waffoOrderId ?? event.subscriptionId;
      periodStart = event.currentPeriodStart ?? this.plan.currentPeriodStart;
      periodEnd = event.currentPeriodEnd ?? this.plan.currentPeriodEnd;
      const clearsPending =
        this.plan.pendingEffectiveAt === null ||
        (this.plan.pendingTier === event.tier &&
          this.plan.pendingStudioExtraBlocks === event.studioExtraBlocks);
      if (clearsPending) {
        pendingTier = null;
        pendingBlocks = null;
        pendingAt = null;
      }
    }
    this.plan = {
      ...this.plan,
      status,
      tier,
      studioExtraBlocks: blocks,
      pendingTier,
      pendingStudioExtraBlocks: pendingBlocks,
      pendingEffectiveAt: pendingAt,
      waffoOrderId: orderId,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      graceEndsAt,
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
    return this.diff(before, after);
  }

  diff(before: Set<string>, after: Set<string>) {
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

  async listCancellableExtraBlockOrderIds() {
    return [...this.addons.entries()]
      .filter(
        ([, addon]) => addon.status === 'active' || addon.status === 'past_due',
      )
      .map(([orderId]) => orderId);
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

function billing() {
  const startCheckout = vi.fn(async () => ({
    checkoutUrl: 'https://pay.example/checkout',
  }));
  const changeSubscription = vi.fn(async () => ({
    checkoutUrl: 'https://pay.example/change',
  }));
  const startExtraBlockCheckout = vi.fn(async () => ({
    checkoutUrl: 'https://pay.example/block',
  }));
  const cancelExtraBlock = vi.fn(async () => undefined);
  const parseWebhookEvent = vi.fn(
    (payload: unknown): ServicePlanWebhookEvent | null => {
      const value = payload as {
        eventId: string;
        eventType?: string;
        kind?: ServicePlanWebhookEvent['kind'];
        scope?: ServicePlanWebhookEvent['scope'];
        subscriptionId: string;
        creatorId?: string | null;
        status?: ServicePlanWebhookEvent['status'];
        tier: ServicePlanWebhookEvent['tier'];
        studioExtraBlocks?: number;
        occurredAt?: string;
        currentPeriodStart?: string | null;
        currentPeriodEnd?: string | null;
        graceEndsAt?: string | null;
        effectiveAt?: string | null;
      };
      const kind = value.kind ?? 'activate';
      return {
        eventId: value.eventId,
        eventType: value.eventType ?? `subscription.${kind}`,
        kind,
        scope: value.scope ?? 'plan',
        subscriptionId: value.subscriptionId,
        creatorId: value.creatorId ?? creatorId,
        status: value.status ?? 'active',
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
        effectiveAt: value.effectiveAt ? new Date(value.effectiveAt) : null,
      };
    },
  );
  const verifyWebhookSignature = vi.fn(() => undefined);
  const billing: ServicePlanBilling = {
    startCheckout,
    changeSubscription,
    startExtraBlockCheckout,
    cancelExtraBlock,
    verifyWebhookSignature,
    parseWebhookEvent,
  };
  return {
    billing,
    startCheckout,
    changeSubscription,
    startExtraBlockCheckout,
    cancelExtraBlock,
    parseWebhookEvent,
    verifyWebhookSignature,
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

type WebhookPayloadInput = Partial<
  Omit<
    ServicePlanWebhookEvent,
    | 'occurredAt'
    | 'currentPeriodStart'
    | 'currentPeriodEnd'
    | 'graceEndsAt'
    | 'effectiveAt'
  >
> & {
  occurredAt?: string | Date;
  currentPeriodStart?: string | Date | null;
  currentPeriodEnd?: string | Date | null;
  graceEndsAt?: string | Date | null;
  effectiveAt?: string | Date | null;
};

function webhookPayload(
  overrides: WebhookPayloadInput = {},
): ServicePlanWebhookEvent {
  const toDate = (value: string | Date | null | undefined): Date | null =>
    value === null || value === undefined ? null : new Date(value);
  return {
    eventId: 'evt-1',
    eventType: 'subscription.activated',
    kind: 'activate',
    scope: 'plan',
    subscriptionId: 'sub-1',
    creatorId,
    status: 'active',
    tier: 'builder',
    studioExtraBlocks: 0,
    ...overrides,
    occurredAt: new Date(overrides.occurredAt ?? '2026-12-01T10:00:00Z'),
    currentPeriodStart:
      overrides.currentPeriodStart === undefined
        ? new Date('2026-12-01T00:00:00Z')
        : toDate(overrides.currentPeriodStart),
    currentPeriodEnd:
      overrides.currentPeriodEnd === undefined
        ? new Date('2027-01-01T00:00:00Z')
        : toDate(overrides.currentPeriodEnd),
    graceEndsAt: toDate(overrides.graceEndsAt),
    effectiveAt: toDate(overrides.effectiveAt),
  };
}

describe('service plan use cases', () => {
  it('starts checkout for a paid plan and records the pending choice', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    await expect(
      plan.startCheckout(creatorId, { tier: 'studio' }),
    ).resolves.toEqual({ checkout_url: 'https://pay.example/checkout' });
    expect(mocked.startCheckout).toHaveBeenCalledWith({
      creatorId,
      tier: 'studio',
      studioExtraBlocks: 0,
    });
    expect(memory.plan).toMatchObject({
      pendingTier: 'studio',
      pendingStudioExtraBlocks: 0,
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

  it('refuses Studio extra blocks at initial checkout', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    await expect(
      plan.startCheckout(creatorId, {
        tier: 'studio',
        studio_extra_blocks: 2,
      }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message:
        'Start with a plan, then add Studio extra blocks after it is active.',
    });
    expect(mocked.startCheckout).not.toHaveBeenCalled();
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
      waffoOrderId: 'sub-1',
    });
    const view = await plan.getPlan(creatorId);
    expect(view).toMatchObject({
      tier: 'starter',
      live_service_limit: 1,
      live_services: 2,
      available_live_services: 0,
      restricted_service_count: 1,
      sandbox_limit: 2,
      waffo_order_id: 'sub-1',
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

  it('treats duplicate and stale Waffo webhooks as idempotent no-ops', async () => {
    const now = new Date('2026-12-01T10:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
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
            eventId: 'evt-old-order',
            eventType: 'subscription.canceled',
            kind: 'canceled',
            subscriptionId: 'sub-old',
            status: 'canceled',
            tier: 'starter',
          }),
        ),
        signature: 'sig',
      }),
    ).resolves.toEqual({ received: true, changed: false });
    mocked.parseWebhookEvent.mockReturnValueOnce(null);
    await expect(
      plan.handleWebhook({
        rawBody: JSON.stringify({
          eventType: 'subscription.payment_succeeded',
        }),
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

  it('builds a 7-day grace window when a payment fails', async () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    const plan = useCases(memory, () => now);
    await plan.handleWebhook({
      rawBody: JSON.stringify(
        webhookPayload({
          eventId: 'evt-past-due',
          eventType: 'subscription.past_due',
          kind: 'past_due',
          status: 'past_due',
          occurredAt: '2026-12-10T12:00:00Z',
        }),
      ),
      signature: 'sig',
    });
    expect(memory.plan).toMatchObject({
      status: 'past_due',
      graceEndsAt: new Date('2026-12-17T12:00:00Z'),
    });
  });

  it('starts a hosted immediate upgrade and keeps the current plan until the webhook', async () => {
    const now = new Date('2026-12-16T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      tier: 'starter',
      waffoOrderId: 'sub-1',
      currentPeriodStart: new Date('2026-12-01T00:00:00Z'),
      currentPeriodEnd: new Date('2026-12-31T00:00:00Z'),
    };
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    const result = await plan.changePlan(creatorId, { tier: 'builder' });
    expect(result).toEqual({ checkout_url: 'https://pay.example/change' });
    expect(mocked.changeSubscription).toHaveBeenCalledWith({
      creatorId,
      subscriptionId: 'sub-1',
      tier: 'builder',
      studioExtraBlocks: 0,
      changeTiming: 'immediate',
    });
    expect(memory.audits.at(-1)).toMatchObject({
      action: 'service_plan_change_requested',
      after: expect.objectContaining({
        requested_tier: 'builder',
        requested_studio_extra_blocks: 0,
        change_timing: 'immediate',
      }),
    });
    const view = await plan.getPlan(creatorId);
    expect(view.tier).toBe('starter');
    expect(view.pending_change).toBeNull();
    expect(memory.plan.pendingTier).toBeNull();
  });

  it('starts a hosted downgrade and records pending only when Waffo schedules it', async () => {
    const now = new Date('2026-12-16T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      tier: 'builder',
      waffoOrderId: 'sub-1',
      currentPeriodStart: new Date('2026-12-01T00:00:00Z'),
      currentPeriodEnd: new Date('2026-12-31T00:00:00Z'),
    };
    memory.projects = [project('p1')];
    memory.services = [service('s1', 'p1')];
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    await expect(
      plan.changePlan(creatorId, { tier: 'starter' }),
    ).resolves.toEqual({ checkout_url: 'https://pay.example/change' });
    expect(mocked.changeSubscription).toHaveBeenCalledWith({
      creatorId,
      subscriptionId: 'sub-1',
      tier: 'starter',
      studioExtraBlocks: 0,
      changeTiming: 'next_period',
    });
    const view = await plan.getPlan(creatorId);
    expect(view.tier).toBe('builder');
    expect(view.live_service_limit).toBe(3);
    expect(view.pending_change).toBeNull();

    await plan.handleWebhook({
      rawBody: JSON.stringify(
        webhookPayload({
          eventId: 'scheduled-1',
          eventType: 'subscription.plan_change_scheduled',
          kind: 'plan_change_scheduled',
          subscriptionId: 'sub-2',
          tier: 'starter',
          studioExtraBlocks: 0,
          effectiveAt: '2026-12-31T00:00:00.000Z',
          occurredAt: '2026-12-16T00:00:00.000Z',
        }),
      ),
      signature: 'sig',
    });
    const scheduled = await plan.getPlan(creatorId);
    expect(scheduled.tier).toBe('builder');
    expect(scheduled.waffo_order_id).toBe('sub-1');
    expect(scheduled.pending_change).toEqual({
      tier: 'starter',
      studio_extra_blocks: 0,
      effective_at: '2026-12-31T00:00:00.000Z',
    });

    await plan.handleWebhook({
      rawBody: JSON.stringify(
        webhookPayload({
          eventId: 'failed-1',
          eventType: 'subscription.plan_change_failed',
          kind: 'plan_change_failed',
          subscriptionId: 'sub-2',
          tier: 'starter',
          studioExtraBlocks: 0,
          occurredAt: '2026-12-16T00:05:00.000Z',
        }),
      ),
      signature: 'sig',
    });
    const failed = await plan.getPlan(creatorId);
    expect(failed.tier).toBe('builder');
    expect(failed.waffo_order_id).toBe('sub-1');
    expect(failed.pending_change).toBeNull();

    await plan.handleWebhook({
      rawBody: JSON.stringify(
        webhookPayload({
          eventId: 'scheduled-2',
          eventType: 'subscription.plan_change_scheduled',
          kind: 'plan_change_scheduled',
          subscriptionId: 'sub-3',
          tier: 'starter',
          studioExtraBlocks: 0,
          effectiveAt: '2026-12-31T00:00:00.000Z',
          occurredAt: '2026-12-16T00:10:00.000Z',
        }),
      ),
      signature: 'sig',
    });
    await plan.handleWebhook({
      rawBody: JSON.stringify(
        webhookPayload({
          eventId: 'changed-1',
          eventType: 'subscription.plan_changed',
          kind: 'plan_changed',
          subscriptionId: 'sub-3',
          tier: 'starter',
          studioExtraBlocks: 0,
          occurredAt: '2026-12-31T00:00:00.000Z',
          currentPeriodStart: '2026-12-31T00:00:00.000Z',
          currentPeriodEnd: '2027-01-31T00:00:00.000Z',
        }),
      ),
      signature: 'sig',
    });
    const changed = await plan.getPlan(creatorId);
    expect(changed).toMatchObject({
      tier: 'starter',
      waffo_order_id: 'sub-3',
      pending_change: null,
    });
  });

  it('uses next-period timing when the upgrade charge is under the minimum', async () => {
    const now = new Date('2026-12-30T22:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      tier: 'starter',
      waffoOrderId: 'sub-1',
      currentPeriodStart: new Date('2026-12-01T00:00:00Z'),
      currentPeriodEnd: new Date('2026-12-31T00:00:00Z'),
    };
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    await plan.changePlan(creatorId, { tier: 'builder' });
    expect(mocked.changeSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        changeTiming: 'next_period',
      }),
    );
  });

  it('refuses a next-period change in the last hour of the period', async () => {
    const now = new Date('2026-12-30T23:30:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      tier: 'builder',
      waffoOrderId: 'sub-1',
      currentPeriodStart: new Date('2026-12-01T00:00:00Z'),
      currentPeriodEnd: new Date('2026-12-31T00:00:00Z'),
    };
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    await expect(
      plan.changePlan(creatorId, { tier: 'starter' }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'The current billing period ends too soon to change plans.',
    });
    expect(mocked.changeSubscription).not.toHaveBeenCalled();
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
      waffoOrderId: 'sub-1',
    };
    await expect(
      plan.changePlan(creatorId, { tier: 'starter' }),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(mocked.changeSubscription).not.toHaveBeenCalled();
  });

  it('adds one Studio extra block through a hosted checkout', async () => {
    const now = new Date('2026-12-16T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      tier: 'studio',
      studioExtraBlocks: 1,
      waffoOrderId: 'sub-1',
      currentPeriodStart: new Date('2026-12-01T00:00:00Z'),
      currentPeriodEnd: new Date('2026-12-31T00:00:00Z'),
    };
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    await expect(
      plan.changePlan(creatorId, { tier: 'studio', studio_extra_blocks: 2 }),
    ).resolves.toEqual({ checkout_url: 'https://pay.example/block' });
    expect(mocked.startExtraBlockCheckout).toHaveBeenCalledWith({ creatorId });
    expect(mocked.changeSubscription).not.toHaveBeenCalled();
    expect(memory.plan.studioExtraBlocks).toBe(1);
    expect(memory.audits.at(-1)).toMatchObject({
      action: 'service_plan_extra_block_checkout_started',
      after: {
        studio_extra_blocks: 1,
        requested_studio_extra_blocks: 2,
      },
    });
  });

  it('removes one Studio extra block at period end and applies the canceling webhook', async () => {
    const now = new Date('2026-12-16T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      tier: 'studio',
      studioExtraBlocks: 2,
      waffoOrderId: 'sub-1',
      currentPeriodStart: new Date('2026-12-01T00:00:00Z'),
      currentPeriodEnd: new Date('2026-12-31T00:00:00Z'),
    };
    memory.addons.set('ord-a', { status: 'active' });
    memory.addons.set('ord-b', { status: 'active' });
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    await expect(
      plan.changePlan(creatorId, { tier: 'studio', studio_extra_blocks: 1 }),
    ).resolves.toEqual({ checkout_url: null });
    expect(mocked.cancelExtraBlock).toHaveBeenCalledWith({ orderId: 'ord-a' });
    const pending = await plan.getPlan(creatorId);
    expect(pending.studio_extra_blocks).toBe(2);
    expect(pending.pending_change).toEqual({
      tier: 'studio',
      studio_extra_blocks: 1,
      effective_at: '2026-12-31T00:00:00.000Z',
    });

    await plan.handleWebhook({
      rawBody: JSON.stringify(
        webhookPayload({
          eventId: 'block-canceled',
          eventType: 'subscription.canceled',
          kind: 'canceled',
          scope: 'extra_block',
          subscriptionId: 'ord-a',
          status: 'canceled',
          tier: 'studio',
          studioExtraBlocks: 1,
          occurredAt: '2026-12-31T00:00:00.000Z',
        }),
      ),
      signature: 'sig',
    });
    const after = await plan.getPlan(creatorId);
    expect(after.studio_extra_blocks).toBe(1);
    expect(after.pending_change).toBeNull();
  });

  it('accounts for canceling Studio blocks on a second removal before period end', async () => {
    const now = new Date('2026-12-16T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      tier: 'studio',
      studioExtraBlocks: 2,
      waffoOrderId: 'sub-1',
      currentPeriodStart: new Date('2026-12-01T00:00:00Z'),
      currentPeriodEnd: new Date('2026-12-31T00:00:00Z'),
    };
    memory.addons.set('ord-a', { status: 'active' });
    memory.addons.set('ord-b', { status: 'active' });
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);

    await expect(
      plan.changePlan(creatorId, { tier: 'studio', studio_extra_blocks: 1 }),
    ).resolves.toEqual({ checkout_url: null });
    expect(mocked.cancelExtraBlock).toHaveBeenLastCalledWith({
      orderId: 'ord-a',
    });
    expect((await plan.getPlan(creatorId)).pending_change).toEqual({
      tier: 'studio',
      studio_extra_blocks: 1,
      effective_at: '2026-12-31T00:00:00.000Z',
    });

    await plan.handleWebhook({
      rawBody: JSON.stringify(
        webhookPayload({
          eventId: 'block-a-canceling',
          eventType: 'subscription.canceling',
          kind: 'canceling',
          scope: 'extra_block',
          subscriptionId: 'ord-a',
          status: 'active',
          tier: 'studio',
          studioExtraBlocks: 1,
          occurredAt: '2026-12-16T01:00:00.000Z',
        }),
      ),
      signature: 'sig',
    });
    expect(memory.plan.studioExtraBlocks).toBe(2);

    await expect(
      plan.changePlan(creatorId, { tier: 'studio', studio_extra_blocks: 1 }),
    ).resolves.toEqual({ checkout_url: null });
    expect(mocked.cancelExtraBlock).toHaveBeenLastCalledWith({
      orderId: 'ord-b',
    });
    expect((await plan.getPlan(creatorId)).pending_change).toEqual({
      tier: 'studio',
      studio_extra_blocks: 0,
      effective_at: '2026-12-31T00:00:00.000Z',
    });

    await plan.handleWebhook({
      rawBody: JSON.stringify(
        webhookPayload({
          eventId: 'block-a-canceled',
          eventType: 'subscription.canceled',
          kind: 'canceled',
          scope: 'extra_block',
          subscriptionId: 'ord-a',
          status: 'canceled',
          tier: 'studio',
          studioExtraBlocks: 1,
          occurredAt: '2026-12-31T00:00:00.000Z',
        }),
      ),
      signature: 'sig',
    });
    expect(memory.plan.studioExtraBlocks).toBe(1);
    expect(memory.plan.pendingStudioExtraBlocks).toBe(0);
    expect(memory.plan.pendingEffectiveAt).not.toBeNull();

    await plan.handleWebhook({
      rawBody: JSON.stringify(
        webhookPayload({
          eventId: 'block-b-canceled',
          eventType: 'subscription.canceled',
          kind: 'canceled',
          scope: 'extra_block',
          subscriptionId: 'ord-b',
          status: 'canceled',
          tier: 'studio',
          studioExtraBlocks: 1,
          occurredAt: '2026-12-31T00:00:01.000Z',
        }),
      ),
      signature: 'sig',
    });
    const after = await plan.getPlan(creatorId);
    expect(after.studio_extra_blocks).toBe(0);
    expect(after.pending_change).toBeNull();
  });

  it('refuses invalid Studio extra-block changes', async () => {
    const now = new Date('2026-12-16T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      tier: 'studio',
      studioExtraBlocks: 1,
      waffoOrderId: 'sub-1',
      currentPeriodEnd: new Date('2026-12-31T00:00:00Z'),
    };
    const mocked = billing();
    const plan = useCases(memory, () => now, mocked);
    await expect(
      plan.changePlan(creatorId, { tier: 'builder' }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'Remove Studio extra blocks before changing to another plan.',
    });
    await expect(
      plan.changePlan(creatorId, { tier: 'studio', studio_extra_blocks: 3 }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'Change one Studio extra block at a time.',
    });
    await expect(
      plan.changePlan(creatorId, { tier: 'studio', studio_extra_blocks: 0 }),
    ).rejects.toMatchObject({
      code: 'conflict',
      message: 'No Studio extra block is available to remove.',
    });
    memory.plan = {
      ...memory.plan,
      tier: 'builder',
      studioExtraBlocks: 0,
    };
    await expect(
      plan.changePlan(creatorId, { tier: 'studio', studio_extra_blocks: 1 }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'Choose Studio before adding Studio extra blocks.',
    });
    expect(mocked.startExtraBlockCheckout).not.toHaveBeenCalled();
    expect(mocked.cancelExtraBlock).not.toHaveBeenCalled();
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
