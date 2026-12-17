import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ServicePlanWebhookEvent } from './service-plan.js';
import {
  createServicePlanUseCases,
  type ServicePlanAudit,
  type ServicePlanBilling,
  type ServicePlanRecord,
  type ServicePlanStore,
  type ServicePlanSweepEvent,
} from './service-plan.js';
import type { OfferAudit, OfferStore } from './offers.js';
import { createOfferUseCases } from './offers.js';
import { createAesGcmEncryption } from './commerce.js';
import { CommerceError } from '@hummingbird/domain/errors';
import {
  activePlanStatus,
  availableLiveSlots,
  effectivePlanStatus,
  liveProjects,
  restrictedProjectIds,
  sandboxLimit,
  type ServicePlanProject,
  type ServicePlanState,
} from '@hummingbird/domain/service-plan';

const creatorId = 'creator-1';
const encryption = createAesGcmEncryption('11'.repeat(32));

function stateOf(plan: ServicePlanRecord, now: Date): ServicePlanState {
  return {
    status: effectivePlanStatus(plan, now),
    paidLiveSlots: plan.paidLiveSlots,
    graceEndsAt: plan.graceEndsAt,
    launchGraceEndsAt: plan.launchGraceEndsAt,
  };
}

function defaultPlan(now: Date): ServicePlanRecord {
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
    updatedAt: now,
  };
}

class MemoryServicePlanStore implements ServicePlanStore {
  plan: ServicePlanRecord;
  projects: ServicePlanProject[] = [];
  audits: Array<ServicePlanAudit | OfferAudit> = [];
  emailCiphertext: string | null = null;
  entitlements = ['entitlement-1'];
  private queue: Promise<unknown> = Promise.resolve();

  constructor(now: Date) {
    this.plan = defaultPlan(now);
  }

  private serial<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private restricted(plan: ServicePlanRecord, now: Date): Set<string> {
    return restrictedProjectIds(stateOf(plan, now), this.projects, now);
  }

  async getSnapshot() {
    return {
      plan: { ...this.plan },
      projects: this.projects.map((project) => ({ ...project })),
    };
  }

  async recordAudit(_creatorId: string, audit: ServicePlanAudit) {
    this.audits.push(audit);
  }

  async savePendingCheckout(input: {
    creatorId: string;
    liveSlots: number;
    now: Date;
    audit: ServicePlanAudit;
  }) {
    return this.serial(async () => {
      if (!activePlanStatus(effectivePlanStatus(this.plan, input.now)))
        throw new CommerceError(
          'service_plan_restricted',
          'The service plan is restricted.',
        );
      this.plan = {
        ...this.plan,
        pendingLiveSlots: input.liveSlots,
        updatedAt: input.now,
      };
      this.audits.push(input.audit);
      return { ...this.plan };
    });
  }

  async applySubscriptionEvent(input: {
    event: ServicePlanWebhookEvent;
    now: Date;
  }) {
    const { event, now } = input;
    return this.serial(async () => {
      if (
        this.plan.lastEventId === event.eventId ||
        (this.plan.lastEventAt &&
          event.occurredAt.getTime() <= this.plan.lastEventAt.getTime())
      )
        return {
          changed: false,
          creatorId,
          newlyRestricted: [],
          newlyRestored: [],
        };
      const beforePlan = this.plan;
      const before = this.restricted(beforePlan, now);
      this.plan = {
        ...beforePlan,
        status: event.status,
        paidLiveSlots: event.paidLiveSlots,
        paddleSubscriptionId: event.subscriptionId,
        paddleCustomerId: event.customerId,
        currentPeriodEnd: event.currentPeriodEnd,
        graceEndsAt: event.graceEndsAt,
        pendingLiveSlots:
          event.status === 'active' ? null : beforePlan.pendingLiveSlots,
        lastEventAt: event.occurredAt,
        lastEventId: event.eventId,
        updatedAt: now,
      };
      const afterPlan = this.plan;
      const after = this.restricted(afterPlan, now);
      const byNewest = (left: ServicePlanProject, right: ServicePlanProject) =>
        (right.madeLiveAt ?? right.createdAt).getTime() -
          (left.madeLiveAt ?? left.createdAt).getTime() ||
        right.id.localeCompare(left.id);
      const byOldest = (left: ServicePlanProject, right: ServicePlanProject) =>
        (left.madeLiveAt ?? left.createdAt).getTime() -
          (right.madeLiveAt ?? right.createdAt).getTime() ||
        left.id.localeCompare(right.id);
      const newlyRestricted = this.projects
        .filter((project) => after.has(project.id) && !before.has(project.id))
        .sort(byNewest)
        .map((project) => ({ id: project.id, name: project.name }));
      const newlyRestored = this.projects
        .filter((project) => before.has(project.id) && !after.has(project.id))
        .sort(byOldest)
        .map((project) => ({ id: project.id, name: project.name }));
      this.audits.push({
        actorType: 'system',
        actorId: 'paddle_webhook',
        entityType: 'service_plan',
        entityId: creatorId,
        action: 'service_plan_webhook_updated',
        before: { status: beforePlan.status },
        after: { status: afterPlan.status },
        occurredAt: now,
      });
      for (const project of newlyRestricted)
        this.audits.push({
          actorType: 'system',
          actorId: 'paddle_webhook',
          entityType: 'project',
          entityId: project.id,
          action: 'project_restricted',
          before: { restricted: false },
          after: { restricted: true },
          occurredAt: now,
          projectId: project.id,
        });
      for (const project of newlyRestored)
        this.audits.push({
          actorType: 'system',
          actorId: 'paddle_webhook',
          entityType: 'project',
          entityId: project.id,
          action: 'project_restored',
          before: { restricted: true },
          after: { restricted: false },
          occurredAt: now,
          projectId: project.id,
        });
      return {
        changed: true,
        creatorId,
        newlyRestricted,
        newlyRestored,
      };
    });
  }

  async sweep(now: Date): Promise<ServicePlanSweepEvent[]> {
    return this.serial(async () => {
      const events: ServicePlanSweepEvent[] = [];
      if (
        this.plan.status === 'past_due' &&
        this.plan.graceEndsAt &&
        this.plan.graceEndsAt <= now
      ) {
        const before = restrictedProjectIds(
          { ...stateOf(this.plan, now), status: 'past_due', graceEndsAt: null },
          this.projects,
          now,
        );
        this.plan = { ...this.plan, status: 'restricted', updatedAt: now };
        const after = this.restricted(this.plan, now);
        this.audits.push({
          actorType: 'system',
          actorId: 'service_plan_sweep',
          entityType: 'service_plan',
          entityId: creatorId,
          action: 'service_plan_restricted',
          before: { status: 'past_due' },
          after: { status: 'restricted' },
          occurredAt: now,
        });
        for (const project of this.projects.filter(
          (entry) => after.has(entry.id) && !before.has(entry.id),
        )) {
          this.audits.push({
            actorType: 'system',
            actorId: 'service_plan_sweep',
            entityType: 'project',
            entityId: project.id,
            action: 'project_restricted',
            before: { restricted: false },
            after: { restricted: true },
            occurredAt: now,
            projectId: project.id,
          });
        }
        events.push({
          creatorId,
          code: 'restricted',
          text: 'Your service plan is restricted.',
        });
      }
      if (
        this.plan.launchGraceEndsAt &&
        this.plan.launchGraceEndsAt > now &&
        !this.plan.launchGraceNotifiedAt
      ) {
        this.plan = { ...this.plan, launchGraceNotifiedAt: now };
        if (liveProjects(this.projects).length > 0)
          events.push({
            creatorId,
            code: 'launch_grace',
            text: 'Buy live slots before launch grace ends.',
          });
      }
      if (
        this.plan.launchGraceEndsAt &&
        this.plan.launchGraceEndsAt <= now &&
        !this.plan.launchGraceClosedAt
      ) {
        this.plan = {
          ...this.plan,
          launchGraceClosedAt: now,
          launchGraceNotifiedAt: this.plan.launchGraceNotifiedAt ?? now,
        };
        const after = this.restricted(this.plan, now);
        const newly = this.projects.filter((project) => after.has(project.id));
        for (const project of newly) {
          this.audits.push({
            actorType: 'system',
            actorId: 'service_plan_sweep',
            entityType: 'project',
            entityId: project.id,
            action: 'project_restricted',
            before: { restricted: false },
            after: { restricted: true },
            occurredAt: now,
            projectId: project.id,
          });
        }
        if (newly.length > 0)
          events.push({
            creatorId,
            code: 'launch_grace_restricted',
            text: 'Launch grace ended and excess projects are restricted.',
          });
      }
      return events;
    });
  }

  async promoteProject(input: {
    creatorId: string;
    projectId: string;
    now: Date;
    audit: ServicePlanAudit;
  }) {
    return this.serial(async () => {
      const project = this.projects.find(
        (entry) => entry.id === input.projectId,
      );
      if (!project) throw new CommerceError('not_found', 'project not found');
      if (project.environment === 'live' && project.stage !== 'archived')
        return {
          id: project.id,
          name: project.name,
          environment: 'live' as const,
        };
      if (
        !activePlanStatus(effectivePlanStatus(this.plan, input.now)) ||
        availableLiveSlots(
          stateOf(this.plan, input.now),
          this.projects,
          input.now,
        ) <= 0
      )
        throw new CommerceError(
          'no_live_slot',
          'No live slot is available for this account.',
        );
      project.environment = 'live';
      project.stage = 'published';
      project.madeLiveAt = input.now;
      this.audits.push(input.audit);
      return {
        id: project.id,
        name: project.name,
        environment: 'live' as const,
      };
    });
  }

  async getNotificationEmailCiphertext() {
    return this.emailCiphertext;
  }
}

function project(
  id: string,
  overrides: Partial<ServicePlanProject> = {},
): ServicePlanProject {
  return {
    id,
    name: `Project ${id}`,
    environment: 'live',
    stage: 'published',
    madeLiveAt: new Date('2026-01-01T00:00:00Z'),
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function billing(secret = 'whsec_test'): ServicePlanBilling {
  return {
    async startCheckout() {
      return { checkoutUrl: 'https://pay.example/checkout' };
    },
    verifyWebhookSignature({ rawBody, signature, now }) {
      const timestamp = Math.floor(now.getTime() / 1000);
      const body = Buffer.from(rawBody);
      const digest = createHmac('sha256', secret)
        .update(`${timestamp}:`)
        .update(body)
        .digest('hex');
      if (signature !== `ts=${timestamp};h1=${digest}`)
        throw new Error('bad signature');
    },
    parseWebhookEvent(payload, now) {
      const event = payload as Record<string, unknown>;
      return {
        eventId: String(event.event_id),
        subscriptionId: String(event.subscription_id ?? 'sub_1'),
        customerId: (event.customer_id as string | null) ?? null,
        creatorId: (event.creator_id as string | null) ?? creatorId,
        status: event.status as ServicePlanWebhookEvent['status'],
        paidLiveSlots: Number(event.quantity ?? 0),
        occurredAt: new Date(String(event.occurred_at ?? now.toISOString())),
        currentPeriodEnd: null,
        graceEndsAt: null,
      };
    },
  };
}

function signed(
  secret: string,
  now: Date,
  payload: Record<string, unknown>,
): { rawBody: string; signature: string } {
  const rawBody = JSON.stringify(payload);
  const timestamp = Math.floor(now.getTime() / 1000);
  const digest = createHmac('sha256', secret)
    .update(`${timestamp}:`)
    .update(rawBody)
    .digest('hex');
  return { rawBody, signature: `ts=${timestamp};h1=${digest}` };
}

function webhookPayload(
  overrides: Partial<{
    event_id: string;
    status: ServicePlanWebhookEvent['status'];
    quantity: number;
    occurred_at: string;
  }> = {},
) {
  return {
    event_id: overrides.event_id ?? 'evt_1',
    creator_id: creatorId,
    subscription_id: 'sub_1',
    customer_id: 'ctm_1',
    status: overrides.status ?? 'active',
    quantity: overrides.quantity ?? 2,
    occurred_at: overrides.occurred_at ?? '2026-12-01T10:00:00.000Z',
  };
}

function offerStoreFor(
  memory: MemoryServicePlanStore,
  at: () => Date,
): OfferStore {
  const record = (entry: ServicePlanProject) => {
    const now = at();
    const restricted = restrictedProjectIds(
      stateOf(memory.plan, now),
      memory.projects,
      now,
    ).has(entry.id);
    return {
      id: entry.id,
      name: entry.name,
      stage: entry.stage,
      mode: entry.environment,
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
      plan: {
        paid: activePlanStatus(effectivePlanStatus(memory.plan, now)),
        withinLiveSlots: !restricted,
      },
      endpointCount: 0,
      planCount: 0,
      itemCount: 0,
      createdAt: entry.createdAt,
      updatedAt: entry.createdAt,
    };
  };
  return {
    async createProject(input: Parameters<OfferStore['createProject']>[0]) {
      const now = input.now;
      const limit = sandboxLimit(stateOf(memory.plan, now), now);
      const count = memory.projects.filter(
        (entry) =>
          entry.environment === 'sandbox' && entry.stage !== 'archived',
      ).length;
      if (count >= limit)
        throw new CommerceError(
          'sandbox_limit',
          'The sandbox project limit is reached.',
        );
      const created = project(`project-${memory.projects.length + 1}`, {
        name: input.name,
        environment: 'sandbox',
        stage: 'draft',
        madeLiveAt: null,
        createdAt: now,
      });
      memory.projects.push(created);
      memory.audits.push(input.audit);
      return record(created);
    },
    async listProjects() {
      return memory.projects.map(record);
    },
    async findProject(_creator: string, id: string) {
      const found = memory.projects.find((entry) => entry.id === id);
      return found ? record(found) : null;
    },
    async archiveProject(input: Parameters<OfferStore['archiveProject']>[0]) {
      const found = memory.projects.find(
        (entry) => entry.id === input.projectId,
      );
      if (!found) throw new CommerceError('not_found', 'project not found');
      found.stage = 'archived';
      memory.audits.push(input.audit);
      return record(found);
    },
    async unarchiveProject(
      input: Parameters<OfferStore['unarchiveProject']>[0],
    ) {
      const found = memory.projects.find(
        (entry) => entry.id === input.projectId,
      );
      if (!found) throw new CommerceError('not_found', 'project not found');
      if (found.stage === 'archived') {
        const now = input.now;
        if (found.environment === 'live') {
          if (
            !activePlanStatus(effectivePlanStatus(memory.plan, now)) ||
            memory.projects.filter(
              (entry) =>
                entry.environment === 'live' && entry.stage !== 'archived',
            ).length >= memory.plan.paidLiveSlots
          )
            throw new CommerceError(
              'no_live_slot',
              'No live slot is available.',
            );
          found.madeLiveAt = now;
        }
        found.stage = 'published';
      }
      memory.audits.push(input.audit);
      return record(found);
    },
  } as unknown as OfferStore;
}

function offersFor(memory: MemoryServicePlanStore, at: () => Date) {
  return createOfferUseCases({
    store: offerStoreFor(memory, at),
    creator: {} as never,
    hashKey: (value) => value,
    now: at,
  });
}

function useCases(
  memory: MemoryServicePlanStore,
  at: () => Date,
  secret = 'whsec_test',
  email?: { send: ReturnType<typeof vi.fn> },
) {
  return createServicePlanUseCases({
    store: memory,
    billing: billing(secret),
    encryption,
    email,
    now: at,
  });
}

describe('service plan use cases', () => {
  it('allows one free sandbox project and refuses a second without a paid slot', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    const offers = offersFor(memory, () => now);
    await offers.createProject(creatorId, { name: 'First' });
    await expect(
      offers.createProject(creatorId, { name: 'Second' }),
    ).rejects.toMatchObject({ code: 'sandbox_limit' });
    expect(memory.projects).toHaveLength(1);
  });

  it('adds one sandbox slot per paid live slot and enforces the sandbox limit', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = { ...memory.plan, paidLiveSlots: 2 };
    const offers = offersFor(memory, () => now);
    await offers.createProject(creatorId, { name: 'One' });
    await offers.createProject(creatorId, { name: 'Two' });
    await offers.createProject(creatorId, { name: 'Three' });
    await expect(
      offers.createProject(creatorId, { name: 'Four' }),
    ).rejects.toMatchObject({ code: 'sandbox_limit' });
    expect(memory.projects).toHaveLength(3);
    expect(sandboxLimit(stateOf(memory.plan, now), now)).toBe(3);
  });

  it('grants live slots from a verified signed Paddle webhook to the creator account', async () => {
    const now = new Date('2026-12-01T10:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    const plan = useCases(memory, () => now);
    await plan.startCheckout(creatorId, { live_slots: 2 });
    const payload = webhookPayload({ quantity: 2 });
    const result = await plan.handleWebhook(signed('whsec_test', now, payload));
    expect(result).toEqual({ received: true, changed: true });
    expect(memory.plan.paddleSubscriptionId).toBe('sub_1');
    expect(memory.plan.status).toBe('active');
    expect(memory.plan.paidLiveSlots).toBe(2);
    const view = await plan.getPlan(creatorId);
    expect(view.paid_live_slots).toBe(2);
    expect(view.available_live_slots).toBe(2);
    expect(view.sandbox_limit).toBe(3);
    expect(memory.projects.every((entry) => !('paid' in entry))).toBe(true);
  });

  it('treats duplicate and out-of-order Paddle webhooks as idempotent no-ops', async () => {
    const now = new Date('2026-12-01T10:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    const plan = useCases(memory, () => now);
    const first = signed(
      'whsec_test',
      now,
      webhookPayload({
        event_id: 'evt_2',
        quantity: 3,
        occurred_at: '2026-12-01T10:00:00Z',
      }),
    );
    await plan.handleWebhook(first);
    const audits = memory.audits.length;
    expect(await plan.handleWebhook(first)).toEqual({
      received: true,
      changed: false,
    });
    const older = signed(
      'whsec_test',
      now,
      webhookPayload({
        event_id: 'evt_1',
        quantity: 1,
        occurred_at: '2026-12-01T09:00:00Z',
      }),
    );
    expect(await plan.handleWebhook(older)).toEqual({
      received: true,
      changed: false,
    });
    expect(memory.plan.paidLiveSlots).toBe(3);
    expect(memory.audits.length).toBe(audits);
  });

  it('promotes a project only when the account has an available live slot', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = { ...memory.plan, paidLiveSlots: 2 };
    memory.projects = [
      project('p1', { environment: 'sandbox', madeLiveAt: null }),
      project('p2', { environment: 'sandbox', madeLiveAt: null }),
      project('p3', { environment: 'sandbox', madeLiveAt: null }),
    ];
    const plan = useCases(memory, () => now);
    await plan.promoteProject(creatorId, 'p1');
    await plan.promoteProject(creatorId, 'p2');
    expect(
      memory.projects.find((entry) => entry.id === 'p1')?.environment,
    ).toBe('live');
    expect(
      memory.projects.find((entry) => entry.id === 'p2')?.environment,
    ).toBe('live');
    await expect(plan.promoteProject(creatorId, 'p3')).rejects.toMatchObject({
      code: 'no_live_slot',
    });
    expect(
      memory.projects.find((entry) => entry.id === 'p3')?.environment,
    ).toBe('sandbox');
  });

  it('lets exactly one of two concurrent promotions take the last live slot', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = { ...memory.plan, paidLiveSlots: 1 };
    memory.projects = [
      project('p1', { environment: 'sandbox', madeLiveAt: null }),
      project('p2', { environment: 'sandbox', madeLiveAt: null }),
    ];
    const plan = useCases(memory, () => now);
    const results = await Promise.allSettled([
      plan.promoteProject(creatorId, 'p1'),
      plan.promoteProject(creatorId, 'p2'),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1);
    expect(
      memory.projects.filter((entry) => entry.environment === 'live'),
    ).toHaveLength(1);
  });

  it('frees a live slot on archive and requires one to unarchive a live project', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = { ...memory.plan, paidLiveSlots: 1 };
    memory.projects = [
      project('p1', { environment: 'sandbox', madeLiveAt: null }),
      project('p2', { environment: 'live' }),
      project('p3', { environment: 'live', stage: 'archived' }),
    ];
    const offers = offersFor(memory, () => now);
    await expect(
      offers.unarchiveProject(creatorId, 'p3'),
    ).rejects.toMatchObject({ code: 'no_live_slot' });
    expect(memory.projects.find((entry) => entry.id === 'p3')?.stage).toBe(
      'archived',
    );
    await offers.archiveProject(creatorId, 'p2');
    const plan = useCases(memory, () => now);
    await plan.promoteProject(creatorId, 'p1');
    await expect(
      offers.unarchiveProject(creatorId, 'p3'),
    ).rejects.toMatchObject({ code: 'no_live_slot' });
    await offers.archiveProject(creatorId, 'p1');
    const restored = await offers.unarchiveProject(creatorId, 'p3');
    expect(restored.stage).toBe('published');
    expect(restored.mode).toBe('live');
  });

  it('keeps live projects serving for 7 days past due and restricts them after day 7', async () => {
    let now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      paidLiveSlots: 1,
      paddleSubscriptionId: 'sub_1',
    };
    memory.projects = [project('p1')];
    const plan = useCases(memory, () => now);
    await plan.handleWebhook(
      signed('whsec_test', now, {
        ...webhookPayload({
          event_id: 'evt_past',
          status: 'past_due',
          quantity: 1,
        }),
        occurred_at: '2026-12-01T00:00:00Z',
      }),
    );
    now = new Date('2026-12-07T23:59:59Z');
    expect((await plan.getPlan(creatorId)).status).toBe('past_due');
    expect(memory.plan.status).toBe('past_due');
    expect(
      restrictedProjectIds(stateOf(memory.plan, now), memory.projects, now)
        .size,
    ).toBe(0);
    expect(await plan.sweep()).toEqual({ notices: 0 });
    now = new Date('2026-12-08T00:00:01Z');
    expect((await plan.getPlan(creatorId)).status).toBe('restricted');
    expect(await plan.sweep()).toEqual({ notices: 1 });
    expect(
      restrictedProjectIds(stateOf(memory.plan, now), memory.projects, now).has(
        'p1',
      ),
    ).toBe(true);
  });

  it('keeps existing buyer access and data after restriction', async () => {
    let now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = { ...memory.plan, paidLiveSlots: 1 };
    memory.projects = [project('p1')];
    memory.entitlements = ['ent-1'];
    const plan = useCases(memory, () => now);
    await plan.handleWebhook(
      signed('whsec_test', now, {
        ...webhookPayload({
          event_id: 'evt_past',
          status: 'past_due',
          quantity: 1,
        }),
        occurred_at: '2026-12-01T00:00:00Z',
      }),
    );
    now = new Date('2026-12-09T00:00:00Z');
    await plan.sweep();
    expect(memory.entitlements).toEqual(['ent-1']);
    expect(memory.projects).toHaveLength(1);
    expect(memory.projects[0]!.stage).toBe('published');
    expect(
      memory.audits.some((audit) => audit.action === 'project_restricted'),
    ).toBe(true);
  });

  it('restores active live slots and sandbox slots on verified payment', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      status: 'restricted',
      paidLiveSlots: 1,
      graceEndsAt: new Date('2026-12-08T00:00:00Z'),
    };
    memory.projects = [project('p1')];
    const plan = useCases(memory, () => now);
    await plan.handleWebhook(
      signed('whsec_test', now, {
        ...webhookPayload({
          event_id: 'evt_active',
          status: 'active',
          quantity: 2,
        }),
        occurred_at: '2026-12-01T00:00:00Z',
      }),
    );
    const view = await plan.getPlan(creatorId);
    expect(view.status).toBe('active');
    expect(view.paid_live_slots).toBe(2);
    expect(view.available_live_slots).toBe(1);
    expect(view.sandbox_limit).toBe(3);
    expect(
      restrictedProjectIds(stateOf(memory.plan, now), memory.projects, now)
        .size,
    ).toBe(0);
  });

  it('audits plan changes, promotions and restriction with actor and time', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = { ...memory.plan, paidLiveSlots: 1 };
    memory.projects = [
      project('p1', { environment: 'sandbox', madeLiveAt: null }),
    ];
    const plan = useCases(memory, () => now);
    await plan.getPlan(creatorId);
    await plan.startCheckout(creatorId, { live_slots: 1 });
    await plan.promoteProject(creatorId, 'p1');
    await plan.handleWebhook(
      signed('whsec_test', now, {
        ...webhookPayload({ event_id: 'evt_1', status: 'active', quantity: 1 }),
        occurred_at: '2026-12-01T00:00:00Z',
      }),
    );
    const actions = memory.audits.map((audit) => audit.action);
    expect(actions).toContain('service_plan_read');
    expect(actions).toContain('service_plan_checkout_started');
    expect(actions).toContain('project_promoted');
    expect(actions).toContain('service_plan_webhook_updated');
    for (const audit of memory.audits) {
      expect(audit.actorId).toBeTruthy();
      expect(audit.occurredAt).toBeInstanceOf(Date);
    }
  });

  it('logs no Paddle credential, webhook secret or card data', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    const plan = useCases(memory, () => now, 'super-secret-webhook');
    await plan.getPlan(creatorId);
    await plan.startCheckout(creatorId, { live_slots: 1 });
    await plan.handleWebhook(
      signed('super-secret-webhook', now, {
        ...webhookPayload({ event_id: 'evt_1', quantity: 2 }),
        card: '4242424242424242',
      }),
    );
    const recorded = JSON.stringify({
      audits: memory.audits,
      plan: memory.plan,
    });
    expect(recorded).not.toContain('super-secret-webhook');
    expect(recorded).not.toContain('pdl_apikey');
    expect(recorded).not.toContain('4242424242424242');
  });

  it('keeps launch live projects serving for 14 days of grace and sends dashboard and email notice', async () => {
    let now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      launchGraceEndsAt: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
    };
    memory.emailCiphertext = encryption.encrypt('creator@example.com');
    memory.projects = [
      project('p1', { madeLiveAt: new Date('2026-01-01T00:00:00Z') }),
      project('p2', { madeLiveAt: new Date('2026-02-01T00:00:00Z') }),
    ];
    const send = vi.fn(async () => undefined);
    const plan = useCases(memory, () => now, 'whsec_test', { send });
    const view = await plan.getPlan(creatorId);
    expect(view.notices.map((notice) => notice.code)).toContain('launch_grace');
    expect(view.locked_projects).toBe(0);
    expect(view.paid_live_slots).toBe(0);
    expect(
      restrictedProjectIds(stateOf(memory.plan, now), memory.projects, now)
        .size,
    ).toBe(0);
    await plan.sweep();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'creator@example.com',
        subject: expect.stringContaining('grace'),
      }),
    );
    now = new Date(now.getTime() + 13 * 24 * 60 * 60 * 1000);
    expect(
      restrictedProjectIds(stateOf(memory.plan, now), memory.projects, now)
        .size,
    ).toBe(0);
    now = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
    await plan.sweep();
    expect(
      restrictedProjectIds(stateOf(memory.plan, now), memory.projects, now).has(
        'p2',
      ),
    ).toBe(true);
    expect(memory.projects.every((entry) => !('paid' in entry))).toBe(true);
  });

  it('restricts the newest live projects when paid slots drop and restores them in reverse order', async () => {
    let now = new Date('2026-12-01T00:00:00Z');
    const memory = new MemoryServicePlanStore(now);
    memory.plan = {
      ...memory.plan,
      paidLiveSlots: 3,
      paddleSubscriptionId: 'sub_1',
    };
    memory.emailCiphertext = encryption.encrypt('creator@example.com');
    memory.projects = [
      project('old', {
        name: 'Old',
        madeLiveAt: new Date('2026-01-01T00:00:00Z'),
      }),
      project('mid', {
        name: 'Mid',
        madeLiveAt: new Date('2026-02-01T00:00:00Z'),
      }),
      project('new', {
        name: 'New',
        madeLiveAt: new Date('2026-03-01T00:00:00Z'),
      }),
    ];
    const send = vi.fn(async () => undefined);
    const plan = useCases(memory, () => now, 'whsec_test', { send });
    const applied = vi.spyOn(memory, 'applySubscriptionEvent');
    const result = await plan.handleWebhook(
      signed('whsec_test', now, {
        ...webhookPayload({ event_id: 'evt_drop', quantity: 1 }),
        occurred_at: '2026-12-01T00:00:00Z',
      }),
    );
    expect(result).toEqual({ received: true, changed: true });
    const change = await applied.mock.results[0]!.value;
    expect(change.newlyRestricted).toEqual([
      { id: 'new', name: 'New' },
      { id: 'mid', name: 'Mid' },
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    const view = await plan.getPlan(creatorId);
    expect(view.notices.map((notice) => notice.code)).toContain('slot_drop');
    expect(view.locked_projects).toBe(2);
    expect(view.available_live_slots).toBe(0);
    expect(view.sandbox_limit).toBe(2);
    expect([
      ...restrictedProjectIds(stateOf(memory.plan, now), memory.projects, now),
    ]).toEqual(expect.arrayContaining(['mid', 'new']));
    expect(
      restrictedProjectIds(stateOf(memory.plan, now), memory.projects, now).has(
        'old',
      ),
    ).toBe(false);
    now = new Date('2026-12-02T00:00:00Z');
    const restored = await memory.applySubscriptionEvent({
      event: {
        eventId: 'evt_up',
        subscriptionId: 'sub_1',
        customerId: null,
        creatorId,
        status: 'active',
        paidLiveSlots: 3,
        occurredAt: now,
        currentPeriodEnd: null,
        graceEndsAt: null,
      },
      now,
    });
    expect(restored.newlyRestored).toEqual([
      { id: 'mid', name: 'Mid' },
      { id: 'new', name: 'New' },
    ]);
    expect(
      memory.audits
        .filter((audit) => audit.action === 'project_restored')
        .map((audit) => audit.entityId),
    ).toEqual(['mid', 'new']);
    await expect(
      plan.handleWebhook({
        rawBody: JSON.stringify(webhookPayload({ event_id: 'evt_bad' })),
        signature: 'ts=1;h1=bad',
      }),
    ).rejects.toMatchObject({ code: 'invalid_request' });
  });
});
