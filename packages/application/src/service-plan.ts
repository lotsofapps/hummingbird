import type {
  PaidServicePlanTier,
  ServicePlanChangeRequest,
  ServicePlanChangeView,
  ServicePlanCheckoutRequest,
  ServicePlanCheckoutView,
  ServicePlanNotice,
  ServicePlanStatus,
  ServicePlanTier,
  ServicePlanView,
} from '@hummingbird/contracts';
import { CommerceError } from '@hummingbird/domain/errors';
import {
  activePlanStatus,
  availableLiveServices,
  effectivePlanStatus,
  estimatedProrationMinor,
  graceEndAfterFailure,
  inLaunchGrace,
  isPaidServicePlanTier,
  liveServiceLimit,
  orderedLiveServices,
  planIsActive,
  restrictedServiceIds,
  sandboxLimit,
  servicePlanPriceCurrency,
  servicePlanTierLiveLimit,
  servicePlanTierPriceMinor,
  upgradeChangeTiming,
  type ServicePlanProject,
  type ServicePlanService,
  type ServicePlanState,
} from '@hummingbird/domain/service-plan';
import type { CommerceEncryption } from './commerce.js';
import type { EmailSender } from './commerce.js';

export type ServicePlanRecord = {
  creatorId: string;
  status: ServicePlanStatus;
  tier: ServicePlanTier;
  studioExtraBlocks: number;
  pendingTier: PaidServicePlanTier | null;
  pendingStudioExtraBlocks: number | null;
  pendingEffectiveAt: Date | null;
  waffoOrderId: string | null;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  graceEndsAt: Date | null;
  launchGraceEndsAt: Date | null;
  launchGraceNotifiedAt: Date | null;
  launchGraceClosedAt: Date | null;
  lastEventAt: Date | null;
  lastEventId: string | null;
  updatedAt: Date;
};

export type ServicePlanAudit = {
  actorType: 'creator_service' | 'system';
  actorId: string;
  entityType: 'service_plan' | 'project' | 'project_service';
  entityId: string;
  action: string;
  before: object;
  after: object;
  occurredAt: Date;
  projectId?: string | null;
};

export type ServicePlanWebhookKind =
  | 'activate'
  | 'renew'
  | 'recover'
  | 'canceling'
  | 'uncancel'
  | 'plan_changed'
  | 'plan_change_scheduled'
  | 'plan_change_failed'
  | 'canceled'
  | 'past_due';

export type ServicePlanWebhookEvent = {
  eventId: string;
  eventType: string;
  kind: ServicePlanWebhookKind;
  scope: 'plan' | 'extra_block';
  subscriptionId: string;
  creatorId: string | null;
  status: ServicePlanStatus;
  tier: PaidServicePlanTier;
  studioExtraBlocks: number;
  occurredAt: Date;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  graceEndsAt: Date | null;
  effectiveAt: Date | null;
};

export type ServicePlanServiceChange = {
  id: string;
  name: string;
  projectId: string;
  projectName: string;
};

export type ServicePlanChange = {
  changed: boolean;
  creatorId?: string;
  newlyRestricted: ServicePlanServiceChange[];
  newlyRestored: ServicePlanServiceChange[];
};

export type ServicePlanSweepEvent = {
  creatorId: string;
  code: 'restricted' | 'launch_grace' | 'launch_grace_restricted';
  text: string;
};

export type PendingServicePlanChange = {
  tier: PaidServicePlanTier;
  studioExtraBlocks: number;
  effectiveAt: Date;
};

export type ServicePlanStore = {
  getSnapshot(
    creatorId: string,
    now: Date,
  ): Promise<{
    plan: ServicePlanRecord | null;
    projects: ServicePlanProject[];
    services: ServicePlanService[];
  }>;
  recordAudit(creatorId: string, audit: ServicePlanAudit): Promise<void>;
  savePendingCheckout(input: {
    creatorId: string;
    tier: PaidServicePlanTier;
    studioExtraBlocks: number;
    now: Date;
    audit: ServicePlanAudit;
  }): Promise<ServicePlanRecord>;
  savePendingChange(input: {
    creatorId: string;
    pending: PendingServicePlanChange | null;
    now: Date;
    audit: ServicePlanAudit;
  }): Promise<ServicePlanRecord>;
  applySubscriptionEvent(input: {
    event: ServicePlanWebhookEvent;
    now: Date;
  }): Promise<ServicePlanChange>;
  sweep(now: Date): Promise<ServicePlanSweepEvent[]>;
  promoteProject(input: {
    creatorId: string;
    projectId: string;
    now: Date;
    audit: ServicePlanAudit;
  }): Promise<{ id: string; name: string; status: 'live' }>;
  demoteProject(input: {
    creatorId: string;
    projectId: string;
    now: Date;
    audit: ServicePlanAudit;
  }): Promise<{ id: string; name: string; status: 'sandbox' }>;
  getNotificationEmailCiphertext(creatorId: string): Promise<string | null>;
  listCancellableExtraBlockOrderIds(creatorId: string): Promise<string[]>;
};

export type ServicePlanBilling = {
  startCheckout(input: {
    creatorId: string;
    tier: PaidServicePlanTier;
    studioExtraBlocks: number;
  }): Promise<{ checkoutUrl: string }>;
  changeSubscription(input: {
    creatorId: string;
    subscriptionId: string;
    tier: PaidServicePlanTier;
    studioExtraBlocks: number;
    changeTiming: 'immediate' | 'next_period';
  }): Promise<{ checkoutUrl: string }>;
  startExtraBlockCheckout(input: {
    creatorId: string;
  }): Promise<{ checkoutUrl: string }>;
  cancelExtraBlock(input: { orderId: string }): Promise<void>;
  verifyWebhookSignature(input: {
    rawBody: string | Uint8Array;
    signature: string | undefined;
    now: Date;
  }): void;
  parseWebhookEvent(
    payload: unknown,
    now: Date,
  ): ServicePlanWebhookEvent | null;
};

export type ServicePlanDependencies = {
  store: ServicePlanStore;
  billing: ServicePlanBilling;
  encryption: CommerceEncryption;
  email?: EmailSender | undefined;
  now?: (() => Date) | undefined;
};

export type ServicePlanUseCases = ReturnType<typeof createServicePlanUseCases>;

function defaultPlan(creatorId: string, now: Date): ServicePlanRecord {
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

function planState(plan: ServicePlanRecord, now: Date): ServicePlanState {
  return {
    status: effectivePlanStatus(plan, now),
    tier: plan.tier,
    studioExtraBlocks: plan.studioExtraBlocks,
    graceEndsAt: plan.graceEndsAt,
    launchGraceEndsAt: plan.launchGraceEndsAt,
  };
}

function planSelection(request: {
  tier: string;
  studio_extra_blocks?: number | undefined;
}): { tier: PaidServicePlanTier; studioExtraBlocks: number } {
  if (!isPaidServicePlanTier(request.tier))
    throw new CommerceError('invalid_request', 'tier is invalid');
  const blocks = request.studio_extra_blocks ?? 0;
  if (!Number.isSafeInteger(blocks) || blocks < 0)
    throw new CommerceError(
      'invalid_request',
      'studio_extra_blocks must be a non-negative integer',
    );
  if (request.tier !== 'studio' && blocks > 0)
    throw new CommerceError(
      'invalid_request',
      'studio_extra_blocks is only allowed with the studio tier',
    );
  return {
    tier: request.tier,
    studioExtraBlocks: request.tier === 'studio' ? blocks : 0,
  };
}

export function createServicePlanUseCases({
  store,
  billing,
  encryption,
  email,
  now = () => new Date(),
}: ServicePlanDependencies) {
  function iso(value: Date | null): string | null {
    return value?.toISOString() ?? null;
  }

  async function notify(
    creatorId: string,
    subject: string,
    text: string,
  ): Promise<void> {
    if (!email) return;
    const ciphertext = await store.getNotificationEmailCiphertext(creatorId);
    if (!ciphertext) return;
    try {
      const to = encryption.decrypt(ciphertext);
      await email.send({ to, subject, text });
    } catch {
      // Email is a notice beside the dashboard; never fail the state change.
    }
  }

  function serviceLabel(service: ServicePlanServiceChange): string {
    return `${service.projectName} / ${service.name}`;
  }

  function changeText(
    kind: 'restricted' | 'restored',
    services: readonly ServicePlanServiceChange[],
  ): string {
    const names = services.map(serviceLabel).join(', ');
    return kind === 'restricted'
      ? `Your plan covers fewer live services. These live services are restricted and their offers are paused: ${names}. Existing buyers keep access.`
      : `Your plan's live-service capacity was restored. These live services are selling again: ${names}.`;
  }

  async function viewPlan(
    creatorId: string,
    at: Date,
  ): Promise<ServicePlanView> {
    const {
      plan: stored,
      projects,
      services,
    } = await store.getSnapshot(creatorId, at);
    const plan = stored ?? defaultPlan(creatorId, at);
    const state = planState(plan, at);
    const restrictedIds = restrictedServiceIds(state, projects, services, at);
    const ordered = orderedLiveServices(projects, services);
    const restrictedServices = ordered
      .filter((service) => restrictedIds.has(service.id))
      .map((service) => ({
        id: service.id,
        name: service.name,
        project_id: service.projectId,
        project_name: service.projectName,
      }));
    const sandbox = projects.filter((project) => project.status === 'sandbox');
    const limit = liveServiceLimit(state, at);
    const notices: ServicePlanNotice[] = [];
    const launchGraceEndsAt = plan.launchGraceEndsAt;
    if (inLaunchGrace(plan, at) && launchGraceEndsAt && ordered.length > 0) {
      notices.push({
        code: 'launch_grace',
        message: `You have ${ordered.length} live services from before launch. Your plan covers ${servicePlanTierLiveLimit(plan.tier, plan.studioExtraBlocks)} live services. Choose a plan or add Studio blocks by ${launchGraceEndsAt.toISOString()} or the newest excess live services will be restricted.`,
      });
    }
    if (state.status === 'past_due') {
      notices.push({
        code: 'past_due',
        message:
          'Your last payment failed. Live services keep serving during the 7-day grace period; pay to avoid restriction.',
      });
    }
    if (state.status === 'restricted') {
      notices.push({
        code: 'restricted',
        message:
          'Your account is restricted. Live services cannot sell, extra sandbox projects are read-only, and new checkout and plan changes are refused. Existing buyers keep access.',
      });
    } else if (restrictedServices.length > 0) {
      notices.push({
        code: 'slot_drop',
        message: `Your plan covers ${limit} live services, but you have ${ordered.length}. The newest live services are restricted: ${restrictedServices.map((service) => `${service.project_name} / ${service.name}`).join(', ')}. Existing buyers keep access.`,
      });
    }
    const view: ServicePlanView = {
      status: state.status,
      tier: plan.tier,
      studio_extra_blocks: plan.studioExtraBlocks,
      price_minor: servicePlanTierPriceMinor(plan.tier, plan.studioExtraBlocks),
      currency: servicePlanPriceCurrency,
      live_service_limit: limit,
      live_services: ordered.length,
      available_live_services: availableLiveServices(
        state,
        projects,
        services,
        at,
      ),
      sandbox_limit: sandboxLimit(state, at),
      sandbox_projects: sandbox.length,
      restricted_service_count: restrictedServices.length,
      restricted_services: restrictedServices,
      pending_change:
        plan.pendingTier !== null &&
        plan.pendingStudioExtraBlocks !== null &&
        plan.pendingEffectiveAt !== null
          ? {
              tier: plan.pendingTier,
              studio_extra_blocks: plan.pendingStudioExtraBlocks,
              effective_at: plan.pendingEffectiveAt.toISOString(),
            }
          : null,
      notices,
      waffo_order_id: plan.waffoOrderId,
      current_period_start: iso(plan.currentPeriodStart),
      current_period_end: iso(plan.currentPeriodEnd),
      grace_ends_at: iso(plan.graceEndsAt),
      launch_grace_ends_at: iso(plan.launchGraceEndsAt),
    };
    await store.recordAudit(creatorId, {
      actorType: 'creator_service',
      actorId: creatorId,
      entityType: 'service_plan',
      entityId: creatorId,
      action: 'service_plan_read',
      before: {},
      after: {
        status: state.status,
        tier: plan.tier,
        studio_extra_blocks: plan.studioExtraBlocks,
        restricted_services: restrictedServices.length,
      },
      occurredAt: at,
    });
    return view;
  }

  async function addStudioExtraBlock(input: {
    creatorId: string;
    plan: ServicePlanRecord;
    selection: { tier: PaidServicePlanTier; studioExtraBlocks: number };
    at: Date;
  }): Promise<ServicePlanChangeView> {
    const { creatorId, plan, selection, at } = input;
    let started: { checkoutUrl: string };
    try {
      started = await billing.startExtraBlockCheckout({ creatorId });
    } catch {
      throw new CommerceError('unavailable', 'plan change could not start');
    }
    if (!started.checkoutUrl)
      throw new CommerceError('unavailable', 'checkout did not start');
    await store.recordAudit(creatorId, {
      actorType: 'creator_service',
      actorId: creatorId,
      entityType: 'service_plan',
      entityId: creatorId,
      action: 'service_plan_extra_block_checkout_started',
      before: { studio_extra_blocks: plan.studioExtraBlocks },
      after: {
        studio_extra_blocks: plan.studioExtraBlocks,
        requested_studio_extra_blocks: selection.studioExtraBlocks,
      },
      occurredAt: at,
    });
    return { checkout_url: started.checkoutUrl };
  }

  async function removeStudioExtraBlock(input: {
    creatorId: string;
    plan: ServicePlanRecord;
    at: Date;
  }): Promise<ServicePlanChangeView> {
    const { creatorId, plan, at } = input;
    if (!plan.currentPeriodEnd)
      throw new CommerceError(
        'invalid_request',
        'The current billing period is not known yet.',
      );
    const orderIds = await store.listCancellableExtraBlockOrderIds(creatorId);
    const orderId = orderIds[0];
    if (!orderId)
      throw new CommerceError(
        'conflict',
        'No Studio extra block is available to remove.',
      );
    try {
      await billing.cancelExtraBlock({ orderId });
    } catch {
      throw new CommerceError('unavailable', 'plan change could not start');
    }
    // Blocks already in `canceling` still count in the current total but leave
    // at period end, so the pending target is the remaining active orders.
    const pending: PendingServicePlanChange = {
      tier: 'studio',
      studioExtraBlocks: orderIds.length - 1,
      effectiveAt: plan.currentPeriodEnd,
    };
    await store.savePendingChange({
      creatorId,
      pending,
      now: at,
      audit: {
        actorType: 'creator_service',
        actorId: creatorId,
        entityType: 'service_plan',
        entityId: creatorId,
        action: 'service_plan_extra_block_cancel_scheduled',
        before: {
          studio_extra_blocks: plan.studioExtraBlocks,
          pending_tier: plan.pendingTier,
          pending_studio_extra_blocks: plan.pendingStudioExtraBlocks,
          pending_effective_at: iso(plan.pendingEffectiveAt),
        },
        after: {
          studio_extra_blocks: plan.studioExtraBlocks,
          pending_tier: pending.tier,
          pending_studio_extra_blocks: pending.studioExtraBlocks,
          pending_effective_at: iso(pending.effectiveAt),
        },
        occurredAt: at,
      },
    });
    return { checkout_url: null };
  }

  async function startPlanTierChange(input: {
    creatorId: string;
    plan: ServicePlanRecord;
    subscriptionId: string;
    selection: { tier: PaidServicePlanTier; studioExtraBlocks: number };
    at: Date;
  }): Promise<ServicePlanChangeView> {
    const { creatorId, plan, subscriptionId, selection, at } = input;
    const currentPrice = servicePlanTierPriceMinor(
      plan.tier,
      plan.studioExtraBlocks,
    );
    const newPrice = servicePlanTierPriceMinor(
      selection.tier,
      selection.studioExtraBlocks,
    );
    if (newPrice === currentPrice)
      throw new CommerceError('conflict', 'This is already your current plan.');
    if (!plan.currentPeriodEnd)
      throw new CommerceError(
        'invalid_request',
        'The current billing period is not known yet.',
      );
    const upgrade = newPrice > currentPrice;
    const estimate = upgrade
      ? estimatedProrationMinor({
          currentTier: plan.tier,
          currentStudioExtraBlocks: plan.studioExtraBlocks,
          newTier: selection.tier,
          newStudioExtraBlocks: selection.studioExtraBlocks,
          periodStart: plan.currentPeriodStart,
          periodEnd: plan.currentPeriodEnd,
          now: at,
        })
      : 0;
    const changeTiming = upgrade
      ? upgradeChangeTiming({
          estimatedMinor: estimate,
          periodEnd: plan.currentPeriodEnd,
          now: at,
        })
      : 'next_period';
    if (
      changeTiming === 'next_period' &&
      plan.currentPeriodEnd.getTime() - at.getTime() < 60 * 60 * 1000
    )
      throw new CommerceError(
        'invalid_request',
        'The current billing period ends too soon to change plans.',
      );
    let started: { checkoutUrl: string };
    try {
      started = await billing.changeSubscription({
        creatorId,
        subscriptionId,
        tier: selection.tier,
        studioExtraBlocks: selection.studioExtraBlocks,
        changeTiming,
      });
    } catch {
      throw new CommerceError('unavailable', 'plan change could not start');
    }
    if (!started.checkoutUrl)
      throw new CommerceError('unavailable', 'plan change did not start');
    await store.recordAudit(creatorId, {
      actorType: 'creator_service',
      actorId: creatorId,
      entityType: 'service_plan',
      entityId: creatorId,
      action: 'service_plan_change_requested',
      before: {
        tier: plan.tier,
        studio_extra_blocks: plan.studioExtraBlocks,
        pending_tier: plan.pendingTier,
        pending_studio_extra_blocks: plan.pendingStudioExtraBlocks,
        pending_effective_at: iso(plan.pendingEffectiveAt),
      },
      after: {
        tier: plan.tier,
        studio_extra_blocks: plan.studioExtraBlocks,
        pending_tier: plan.pendingTier,
        pending_studio_extra_blocks: plan.pendingStudioExtraBlocks,
        pending_effective_at: iso(plan.pendingEffectiveAt),
        requested_tier: selection.tier,
        requested_studio_extra_blocks: selection.studioExtraBlocks,
        change_timing: changeTiming,
      },
      occurredAt: at,
    });
    return { checkout_url: started.checkoutUrl };
  }

  return {
    async getPlan(creatorId: string): Promise<ServicePlanView> {
      return viewPlan(creatorId, now());
    },

    async startCheckout(
      creatorId: string,
      request: ServicePlanCheckoutRequest,
    ): Promise<ServicePlanCheckoutView> {
      const selection = planSelection(request);
      if (selection.studioExtraBlocks > 0)
        throw new CommerceError(
          'invalid_request',
          'Start with a plan, then add Studio extra blocks after it is active.',
        );
      const at = now();
      const { plan: stored } = await store.getSnapshot(creatorId, at);
      const plan = stored ?? defaultPlan(creatorId, at);
      if (!activePlanStatus(effectivePlanStatus(plan, at)))
        throw new CommerceError(
          'service_plan_restricted',
          'The service plan is restricted.',
        );
      await store.savePendingCheckout({
        creatorId,
        tier: selection.tier,
        studioExtraBlocks: selection.studioExtraBlocks,
        now: at,
        audit: {
          actorType: 'creator_service',
          actorId: creatorId,
          entityType: 'service_plan',
          entityId: creatorId,
          action: 'service_plan_checkout_started',
          before: {
            pending_tier: plan.pendingTier,
            pending_studio_extra_blocks: plan.pendingStudioExtraBlocks,
            pending_effective_at: iso(plan.pendingEffectiveAt),
            status: plan.status,
          },
          after: {
            pending_tier: selection.tier,
            pending_studio_extra_blocks: selection.studioExtraBlocks,
            pending_effective_at: null,
            status: plan.status,
          },
          occurredAt: at,
        },
      });
      let started: { checkoutUrl: string };
      try {
        started = await billing.startCheckout({
          creatorId,
          tier: selection.tier,
          studioExtraBlocks: selection.studioExtraBlocks,
        });
      } catch {
        throw new CommerceError('unavailable', 'checkout could not start');
      }
      if (!started.checkoutUrl)
        throw new CommerceError('unavailable', 'checkout did not start');
      return { checkout_url: started.checkoutUrl };
    },

    async changePlan(
      creatorId: string,
      request: ServicePlanChangeRequest,
    ): Promise<ServicePlanChangeView> {
      const selection = planSelection(request);
      const at = now();
      const { plan: stored } = await store.getSnapshot(creatorId, at);
      const plan = stored ?? defaultPlan(creatorId, at);
      if (!planIsActive(plan, at))
        throw new CommerceError(
          'service_plan_restricted',
          'The service plan is restricted.',
        );
      if (!plan.waffoOrderId)
        throw new CommerceError(
          'invalid_request',
          'Start a subscription before changing plans.',
        );
      if (
        plan.tier === selection.tier &&
        plan.studioExtraBlocks === selection.studioExtraBlocks
      )
        throw new CommerceError(
          'conflict',
          'This is already your current plan.',
        );
      if (selection.tier !== 'studio' && plan.studioExtraBlocks > 0)
        throw new CommerceError(
          'invalid_request',
          'Remove Studio extra blocks before changing to another plan.',
        );
      if (plan.tier !== 'studio' && selection.studioExtraBlocks > 0)
        throw new CommerceError(
          'invalid_request',
          'Choose Studio before adding Studio extra blocks.',
        );
      if (plan.tier === 'studio' && selection.tier === 'studio') {
        const delta = selection.studioExtraBlocks - plan.studioExtraBlocks;
        if (Math.abs(delta) !== 1)
          throw new CommerceError(
            'invalid_request',
            'Change one Studio extra block at a time.',
          );
        return delta > 0
          ? addStudioExtraBlock({ creatorId, plan, selection, at })
          : removeStudioExtraBlock({ creatorId, plan, at });
      }
      return startPlanTierChange({
        creatorId,
        plan,
        subscriptionId: plan.waffoOrderId,
        selection,
        at,
      });
    },

    async handleWebhook(input: {
      rawBody: string | Uint8Array;
      signature: string | undefined;
    }): Promise<{ received: true; changed: boolean }> {
      const at = now();
      try {
        billing.verifyWebhookSignature({
          rawBody: input.rawBody,
          signature: input.signature,
          now: at,
        });
      } catch {
        throw new CommerceError('invalid_request', 'invalid webhook signature');
      }
      let payload: unknown;
      try {
        const text =
          typeof input.rawBody === 'string'
            ? input.rawBody
            : new TextDecoder().decode(input.rawBody);
        payload = JSON.parse(text);
      } catch {
        throw new CommerceError('invalid_request', 'invalid webhook payload');
      }
      let parsed: ServicePlanWebhookEvent | null;
      try {
        parsed = billing.parseWebhookEvent(payload, at);
      } catch {
        throw new CommerceError('invalid_request', 'invalid webhook event');
      }
      if (!parsed) return { received: true, changed: false };
      const status = parsed.status;
      const graceEndsAt =
        parsed.kind === 'past_due'
          ? (parsed.graceEndsAt ?? graceEndAfterFailure(parsed.occurredAt))
          : status === 'active'
            ? null
            : parsed.graceEndsAt;
      const event: ServicePlanWebhookEvent = {
        ...parsed,
        status,
        graceEndsAt,
      };
      const change = await store.applySubscriptionEvent({ event, now: at });
      if (change.newlyRestricted.length > 0)
        await notify(
          change.creatorId ?? event.creatorId ?? '',
          'Live services restricted after plan change',
          changeText('restricted', change.newlyRestricted),
        );
      if (change.newlyRestored.length > 0)
        await notify(
          change.creatorId ?? event.creatorId ?? '',
          'Live services restored',
          changeText('restored', change.newlyRestored),
        );
      return { received: true, changed: change.changed };
    },

    async sweep(): Promise<{ notices: number }> {
      const at = now();
      const events = await store.sweep(at);
      for (const event of events) {
        await notify(
          event.creatorId,
          event.code === 'launch_grace'
            ? 'Choose a plan before launch grace ends'
            : event.code === 'launch_grace_restricted'
              ? 'Live services restricted after launch grace'
              : 'Service plan restricted',
          event.text,
        );
      }
      return { notices: events.length };
    },

    async promoteProject(
      creatorId: string,
      projectId: string,
    ): Promise<{ id: string; name: string; status: 'live' }> {
      const at = now();
      return store.promoteProject({
        creatorId,
        projectId,
        now: at,
        audit: {
          actorType: 'creator_service',
          actorId: creatorId,
          entityType: 'project',
          entityId: projectId,
          action: 'project_promoted',
          before: { status: 'sandbox' },
          after: { status: 'live' },
          occurredAt: at,
          projectId,
        },
      });
    },

    async demoteProject(
      creatorId: string,
      projectId: string,
    ): Promise<{ id: string; name: string; status: 'sandbox' }> {
      const at = now();
      return store.demoteProject({
        creatorId,
        projectId,
        now: at,
        audit: {
          actorType: 'creator_service',
          actorId: creatorId,
          entityType: 'project',
          entityId: projectId,
          action: 'project_demoted',
          before: { status: 'live' },
          after: { status: 'sandbox' },
          occurredAt: at,
          projectId,
        },
      });
    },
  };
}

/** Local and test boots can read plans, but billing fails closed. */
export function createUnavailableServicePlanBilling(): ServicePlanBilling {
  const unavailable = (): Promise<never> =>
    Promise.reject(
      new CommerceError(
        'misconfigured',
        'Platform Waffo billing is not configured.',
      ),
    );
  return {
    startCheckout: unavailable,
    changeSubscription: unavailable,
    startExtraBlockCheckout: unavailable,
    cancelExtraBlock: unavailable,
    verifyWebhookSignature() {
      throw new CommerceError(
        'misconfigured',
        'Platform Waffo billing is not configured.',
      );
    },
    parseWebhookEvent() {
      throw new CommerceError(
        'misconfigured',
        'Platform Waffo billing is not configured.',
      );
    },
  };
}
