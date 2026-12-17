import type {
  ServicePlanCheckoutRequest,
  ServicePlanCheckoutView,
  ServicePlanNotice,
  ServicePlanStatus,
  ServicePlanView,
} from '@hummingbird/contracts';
import { CommerceError } from '@hummingbird/domain/errors';
import {
  activePlanStatus,
  availableLiveSlots,
  effectivePlanStatus,
  graceEndAfterFailure,
  inLaunchGrace,
  liveProjects,
  restrictedProjectIds,
  sandboxLimit,
  type ServicePlanProject,
  type ServicePlanState,
} from '@hummingbird/domain/service-plan';
import type { CommerceEncryption } from './commerce.js';
import type { EmailSender } from './commerce.js';

export type ServicePlanRecord = {
  creatorId: string;
  status: ServicePlanStatus;
  paidLiveSlots: number;
  pendingLiveSlots: number | null;
  paddleSubscriptionId: string | null;
  paddleCustomerId: string | null;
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
  entityType: 'service_plan' | 'project';
  entityId: string;
  action: string;
  before: object;
  after: object;
  occurredAt: Date;
  projectId?: string | null;
};

export type ServicePlanWebhookEvent = {
  eventId: string;
  subscriptionId: string;
  customerId: string | null;
  creatorId: string | null;
  status: ServicePlanStatus;
  paidLiveSlots: number;
  occurredAt: Date;
  currentPeriodEnd: Date | null;
  graceEndsAt: Date | null;
};

export type ServicePlanProjectChange = { id: string; name: string };

export type ServicePlanChange = {
  changed: boolean;
  creatorId?: string;
  newlyRestricted: ServicePlanProjectChange[];
  newlyRestored: ServicePlanProjectChange[];
};

export type ServicePlanSweepEvent = {
  creatorId: string;
  code: 'restricted' | 'launch_grace' | 'launch_grace_restricted';
  text: string;
};

export type ServicePlanStore = {
  getSnapshot(
    creatorId: string,
    now: Date,
  ): Promise<{
    plan: ServicePlanRecord | null;
    projects: ServicePlanProject[];
  }>;
  recordAudit(creatorId: string, audit: ServicePlanAudit): Promise<void>;
  savePendingCheckout(input: {
    creatorId: string;
    liveSlots: number;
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
  }): Promise<{ id: string; name: string; environment: 'live' }>;
  getNotificationEmailCiphertext(creatorId: string): Promise<string | null>;
};

export type ServicePlanBilling = {
  startCheckout(input: {
    creatorId: string;
    liveSlots: number;
    subscriptionId: string | null;
  }): Promise<{ checkoutUrl: string }>;
  verifyWebhookSignature(input: {
    rawBody: string | Uint8Array;
    signature: string | undefined;
    now: Date;
  }): void;
  parseWebhookEvent(payload: unknown, now: Date): ServicePlanWebhookEvent;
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

function planState(plan: ServicePlanRecord, now: Date): ServicePlanState {
  return {
    status: effectivePlanStatus(plan, now),
    paidLiveSlots: plan.paidLiveSlots,
    graceEndsAt: plan.graceEndsAt,
    launchGraceEndsAt: plan.launchGraceEndsAt,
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

  function changeText(
    kind: 'restricted' | 'restored',
    projects: readonly ServicePlanProjectChange[],
  ): string {
    const names = projects.map((project) => project.name).join(', ');
    return kind === 'restricted'
      ? `Your paid live slot count dropped. These projects are restricted and hidden from buyers: ${names}. Existing buyers keep access.`
      : `Your paid live slots were restored. These projects are live again: ${names}.`;
  }

  async function viewPlan(
    creatorId: string,
    at: Date,
  ): Promise<ServicePlanView> {
    const { plan: stored, projects } = await store.getSnapshot(creatorId, at);
    const plan = stored ?? defaultPlan(creatorId, at);
    const state = planState(plan, at);
    const restricted = restrictedProjectIds(state, projects, at);
    const live = liveProjects(projects);
    const sandbox = projects.filter(
      (project) =>
        project.environment === 'sandbox' && project.stage !== 'archived',
    );
    const notices: ServicePlanNotice[] = [];
    if (inLaunchGrace(plan, at) && live.length > 0) {
      notices.push({
        code: 'launch_grace',
        message: `You have live projects from before launch. Buy enough live slots by ${plan.launchGraceEndsAt!.toISOString()} or the newest excess projects will be restricted.`,
      });
    }
    if (state.status === 'past_due') {
      notices.push({
        code: 'past_due',
        message:
          'Your last payment failed. Live projects keep serving during the 7-day grace period; pay to avoid restriction.',
      });
    }
    if (state.status === 'restricted') {
      notices.push({
        code: 'restricted',
        message:
          'Your account is restricted. Live projects cannot sell, extra sandbox projects are read-only, and new checkout and promotion are refused. Existing buyers keep access.',
      });
    } else if (restricted.size > 0) {
      notices.push({
        code: 'slot_drop',
        message: `Your paid live slots are fewer than your live projects. The most recently made-live projects are restricted: ${live
          .filter((project) => restricted.has(project.id))
          .map((project) => project.name)
          .join(', ')}.`,
      });
    }
    const locked = restricted.size;
    const view: ServicePlanView = {
      status: state.status,
      paid_live_slots: plan.paidLiveSlots,
      live_projects: live.length,
      available_live_slots: availableLiveSlots(state, projects, at),
      sandbox_limit: sandboxLimit(state, at),
      sandbox_projects: sandbox.length,
      locked_projects:
        locked +
        (state.status === 'restricted' ? Math.max(0, sandbox.length - 1) : 0),
      notices,
      paddle_subscription_id: plan.paddleSubscriptionId,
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
        paid_live_slots: plan.paidLiveSlots,
        restricted_projects: restricted.size,
      },
      occurredAt: at,
    });
    return view;
  }

  return {
    async getPlan(creatorId: string): Promise<ServicePlanView> {
      return viewPlan(creatorId, now());
    },

    async startCheckout(
      creatorId: string,
      request: ServicePlanCheckoutRequest,
    ): Promise<ServicePlanCheckoutView> {
      if (!Number.isSafeInteger(request.live_slots) || request.live_slots <= 0)
        throw new CommerceError(
          'invalid_request',
          'live_slots must be a positive integer',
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
        liveSlots: request.live_slots,
        now: at,
        audit: {
          actorType: 'creator_service',
          actorId: creatorId,
          entityType: 'service_plan',
          entityId: creatorId,
          action: 'service_plan_checkout_started',
          before: {
            pending_live_slots: plan.pendingLiveSlots,
            status: plan.status,
          },
          after: {
            pending_live_slots: request.live_slots,
            status: plan.status,
          },
          occurredAt: at,
        },
      });
      const started = await billing.startCheckout({
        creatorId,
        liveSlots: request.live_slots,
        subscriptionId: plan.paddleSubscriptionId,
      });
      if (!started.checkoutUrl)
        throw new CommerceError('unavailable', 'checkout did not start');
      return { checkout_url: started.checkoutUrl };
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
      let parsed: ServicePlanWebhookEvent;
      try {
        parsed = billing.parseWebhookEvent(payload, at);
      } catch {
        throw new CommerceError('invalid_request', 'invalid webhook event');
      }
      const status = parsed.status;
      const graceEndsAt =
        status === 'past_due'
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
          'Live projects restricted after slot change',
          changeText('restricted', change.newlyRestricted),
        );
      if (change.newlyRestored.length > 0)
        await notify(
          change.creatorId ?? event.creatorId ?? '',
          'Live projects restored',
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
            ? 'Buy live project slots before launch grace ends'
            : event.code === 'launch_grace_restricted'
              ? 'Live projects restricted after launch grace'
              : 'Service plan restricted',
          event.text,
        );
      }
      return { notices: events.length };
    },

    async promoteProject(
      creatorId: string,
      projectId: string,
    ): Promise<{ id: string; name: string; environment: 'live' }> {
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
          before: { environment: 'sandbox' },
          after: { environment: 'live' },
          occurredAt: at,
          projectId,
        },
      });
    },
  };
}

/** Local and test boots can read plans, but checkout and webhooks fail closed. */
export function createUnavailableServicePlanBilling(): ServicePlanBilling {
  return {
    async startCheckout() {
      throw new CommerceError(
        'misconfigured',
        'Platform Paddle billing is not configured.',
      );
    },
    verifyWebhookSignature() {
      throw new CommerceError(
        'misconfigured',
        'Platform Paddle billing is not configured.',
      );
    },
    parseWebhookEvent() {
      throw new CommerceError(
        'misconfigured',
        'Platform Paddle billing is not configured.',
      );
    },
  };
}
