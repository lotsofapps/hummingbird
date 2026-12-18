import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type {
  PendingServicePlanChange,
  ServicePlanAudit,
  ServicePlanChange,
  ServicePlanRecord,
  ServicePlanServiceChange,
  ServicePlanStore,
  ServicePlanSweepEvent,
  ServicePlanWebhookEvent,
} from '@hummingbird/application/service-plan';
import { CommerceError } from '@hummingbird/domain/errors';
import {
  activePlanStatus,
  availableLiveServices,
  effectivePlanStatus,
  orderedLiveServices,
  restrictedServiceIds,
  sandboxLimit,
  servicePlanTierLiveLimit,
  type ServicePlanProject,
  type ServicePlanService,
  type ServicePlanState,
} from '@hummingbird/domain/service-plan';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

async function appendAudit(
  client: PoolClient,
  creatorId: string,
  audit: ServicePlanAudit,
): Promise<void> {
  await client.query(
    `INSERT INTO audit_log
      (creator_id, project_id, entitlement_id, actor_type, actor_id, entity_type,
       entity_id, action, before_state, after_state, payload_hash,
       idempotency_key_hash, occurred_at)
     VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      creatorId,
      audit.projectId ?? null,
      audit.actorType,
      audit.actorId,
      audit.entityType,
      audit.entityId,
      audit.action,
      audit.before,
      audit.after,
      sha256(JSON.stringify({ before: audit.before, after: audit.after })),
      sha256(
        `${audit.action}:${audit.entityId}:${audit.occurredAt.toISOString()}:${randomUUID()}`,
      ),
      audit.occurredAt,
    ],
  );
}

type PlanRow = {
  creator_id: string;
  status: ServicePlanRecord['status'];
  tier: ServicePlanRecord['tier'];
  studio_extra_blocks: number;
  pending_tier: ServicePlanRecord['pendingTier'];
  pending_studio_extra_blocks: number | null;
  pending_effective_at: Date | null;
  paddle_subscription_id: string | null;
  paddle_customer_id: string | null;
  current_period_start: Date | null;
  current_period_end: Date | null;
  grace_ends_at: Date | null;
  launch_grace_ends_at: Date | null;
  launch_grace_notified_at: Date | null;
  launch_grace_closed_at: Date | null;
  last_event_at: Date | null;
  last_event_id: string | null;
  updated_at: Date;
};

const planColumns = `creator_id, status, tier, studio_extra_blocks,
  pending_tier, pending_studio_extra_blocks, pending_effective_at,
  paddle_subscription_id, paddle_customer_id,
  current_period_start, current_period_end, grace_ends_at,
  launch_grace_ends_at, launch_grace_notified_at, launch_grace_closed_at,
  last_event_at, last_event_id, updated_at`;

function planRecord(row: PlanRow): ServicePlanRecord {
  return {
    creatorId: row.creator_id,
    status: row.status,
    tier: row.tier,
    studioExtraBlocks: row.studio_extra_blocks,
    pendingTier: row.pending_tier,
    pendingStudioExtraBlocks: row.pending_studio_extra_blocks,
    pendingEffectiveAt: row.pending_effective_at,
    paddleSubscriptionId: row.paddle_subscription_id,
    paddleCustomerId: row.paddle_customer_id,
    currentPeriodStart: row.current_period_start,
    currentPeriodEnd: row.current_period_end,
    graceEndsAt: row.grace_ends_at,
    launchGraceEndsAt: row.launch_grace_ends_at,
    launchGraceNotifiedAt: row.launch_grace_notified_at,
    launchGraceClosedAt: row.launch_grace_closed_at,
    lastEventAt: row.last_event_at,
    lastEventId: row.last_event_id,
    updatedAt: row.updated_at,
  };
}

type ProjectRow = {
  id: string;
  name: string;
  environment: 'sandbox' | 'live';
  stage: 'draft' | 'published' | 'archived';
  made_live_at: Date | null;
  created_at: Date;
};

function projectRecord(row: ProjectRow): ServicePlanProject {
  return {
    id: row.id,
    name: row.name,
    environment: row.environment,
    stage: row.stage,
    madeLiveAt: row.made_live_at,
    createdAt: row.created_at,
  };
}

type ServiceRow = {
  id: string;
  project_id: string;
  name: string;
  created_at: Date;
};

function serviceRecord(row: ServiceRow): ServicePlanService {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    createdAt: row.created_at,
  };
}

async function loadProjects(
  client: Pick<PoolClient, 'query'>,
  creatorId: string,
): Promise<ServicePlanProject[]> {
  const result = await client.query<ProjectRow>(
    `SELECT id, name, environment, stage, made_live_at, created_at
     FROM project WHERE creator_id = $1
     ORDER BY made_live_at ASC NULLS LAST, created_at ASC, id ASC`,
    [creatorId],
  );
  return result.rows.map(projectRecord);
}

async function loadServices(
  client: Pick<PoolClient, 'query'>,
  creatorId: string,
): Promise<ServicePlanService[]> {
  const result = await client.query<ServiceRow>(
    `SELECT id, project_id, name, created_at
     FROM project_service WHERE creator_id = $1
     ORDER BY created_at ASC, id ASC`,
    [creatorId],
  );
  return result.rows.map(serviceRecord);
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

async function lockPlan(
  client: PoolClient,
  creatorId: string,
): Promise<PlanRow> {
  await client.query(
    `INSERT INTO creator_service_plan (creator_id)
     VALUES ($1) ON CONFLICT (creator_id) DO NOTHING`,
    [creatorId],
  );
  const result = await client.query<PlanRow>(
    `SELECT ${planColumns} FROM creator_service_plan
     WHERE creator_id = $1 FOR UPDATE`,
    [creatorId],
  );
  return result.rows[0]!;
}

async function transaction<T>(
  pool: Pool,
  run: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original transaction error.
    }
    throw error;
  } finally {
    client.release();
  }
}

function changedServices(
  before: Set<string>,
  after: Set<string>,
  projects: readonly ServicePlanProject[],
  services: readonly ServicePlanService[],
  kind: 'restricted' | 'restored',
): ServicePlanServiceChange[] {
  const ordered = orderedLiveServices(projects, services);
  const selected =
    kind === 'restricted'
      ? ordered
          .filter((service) => after.has(service.id) && !before.has(service.id))
          .reverse()
      : ordered.filter(
          (service) => before.has(service.id) && !after.has(service.id),
        );
  return selected.map((service) => ({
    id: service.id,
    name: service.name,
    projectId: service.projectId,
    projectName: service.projectName,
  }));
}

function serviceNames(services: readonly ServicePlanServiceChange[]): string {
  return services
    .map((service) => `${service.projectName} / ${service.name}`)
    .join(', ');
}

export class PostgresServicePlanStore implements ServicePlanStore {
  constructor(private readonly pool: Pool) {}

  async getSnapshot(
    creatorId: string,
    now: Date,
  ): Promise<{
    plan: ServicePlanRecord | null;
    projects: ServicePlanProject[];
    services: ServicePlanService[];
  }> {
    void now;
    const plan = await this.pool.query<PlanRow>(
      `SELECT ${planColumns} FROM creator_service_plan WHERE creator_id = $1`,
      [creatorId],
    );
    const projects = await this.pool.query<ProjectRow>(
      `SELECT id, name, environment, stage, made_live_at, created_at
       FROM project WHERE creator_id = $1
       ORDER BY made_live_at ASC NULLS LAST, created_at ASC, id ASC`,
      [creatorId],
    );
    const services = await this.pool.query<ServiceRow>(
      `SELECT id, project_id, name, created_at
       FROM project_service WHERE creator_id = $1
       ORDER BY created_at ASC, id ASC`,
      [creatorId],
    );
    return {
      plan: plan.rows[0] ? planRecord(plan.rows[0]) : null,
      projects: projects.rows.map(projectRecord),
      services: services.rows.map(serviceRecord),
    };
  }

  async recordAudit(creatorId: string, audit: ServicePlanAudit): Promise<void> {
    const client = await this.pool.connect();
    try {
      await appendAudit(client, creatorId, audit);
    } finally {
      client.release();
    }
  }

  async savePendingCheckout(input: {
    creatorId: string;
    tier: ServicePlanRecord['tier'];
    studioExtraBlocks: number;
    now: Date;
    audit: ServicePlanAudit;
  }): Promise<ServicePlanRecord> {
    return transaction(this.pool, async (client) => {
      const current = await lockPlan(client, input.creatorId);
      if (
        !activePlanStatus(effectivePlanStatus(planRecord(current), input.now))
      )
        throw new CommerceError(
          'service_plan_restricted',
          'The service plan is restricted.',
        );
      const updated = await client.query<PlanRow>(
        `UPDATE creator_service_plan
         SET pending_tier = $2,
             pending_studio_extra_blocks = $3,
             pending_effective_at = NULL,
             updated_at = $4
         WHERE creator_id = $1
         RETURNING ${planColumns}`,
        [input.creatorId, input.tier, input.studioExtraBlocks, input.now],
      );
      await appendAudit(client, input.creatorId, input.audit);
      return planRecord(updated.rows[0]!);
    });
  }

  async savePendingChange(input: {
    creatorId: string;
    pending: PendingServicePlanChange | null;
    now: Date;
    audit: ServicePlanAudit;
  }): Promise<ServicePlanRecord> {
    return transaction(this.pool, async (client) => {
      const current = await lockPlan(client, input.creatorId);
      if (
        !activePlanStatus(effectivePlanStatus(planRecord(current), input.now))
      )
        throw new CommerceError(
          'service_plan_restricted',
          'The service plan is restricted.',
        );
      const pending = input.pending;
      const updated = await client.query<PlanRow>(
        `UPDATE creator_service_plan
         SET pending_tier = $2,
             pending_studio_extra_blocks = $3,
             pending_effective_at = $4,
             updated_at = $5
         WHERE creator_id = $1
         RETURNING ${planColumns}`,
        [
          input.creatorId,
          pending?.tier ?? null,
          pending?.studioExtraBlocks ?? null,
          pending?.effectiveAt ?? null,
          input.now,
        ],
      );
      await appendAudit(client, input.creatorId, input.audit);
      return planRecord(updated.rows[0]!);
    });
  }

  async applySubscriptionEvent(input: {
    event: ServicePlanWebhookEvent;
    now: Date;
  }): Promise<ServicePlanChange & { creatorId: string }> {
    const { event, now } = input;
    return transaction(this.pool, async (client) => {
      let found: { creator_id: string } | undefined;
      if (event.subscriptionId) {
        const bySubscription = await client.query<{ creator_id: string }>(
          `SELECT creator_id FROM creator_service_plan
           WHERE paddle_subscription_id = $1`,
          [event.subscriptionId],
        );
        found = bySubscription.rows[0];
      }
      if (!found && event.customerId) {
        const byCustomer = await client.query<{ creator_id: string }>(
          `SELECT creator_id FROM creator_service_plan
           WHERE paddle_customer_id = $1`,
          [event.customerId],
        );
        found = byCustomer.rows[0];
      }
      let creatorId = found?.creator_id ?? event.creatorId;
      if (found && event.creatorId && event.creatorId !== found.creator_id)
        throw new CommerceError(
          'invalid_request',
          'subscription does not match creator',
        );
      if (!creatorId)
        throw new CommerceError('not_found', 'service plan not found');
      if (!found) {
        const existing = await client.query<{ creator_id: string }>(
          `SELECT creator_id FROM creator_service_plan WHERE creator_id = $1`,
          [creatorId],
        );
        if (existing.rowCount === 0) {
          const creator = await client.query(
            `SELECT 1 FROM creator WHERE id = $1`,
            [creatorId],
          );
          if (!creator.rowCount)
            throw new CommerceError('invalid_request', 'unknown creator');
          await client.query(
            `INSERT INTO creator_service_plan (creator_id)
             VALUES ($1) ON CONFLICT (creator_id) DO NOTHING`,
            [creatorId],
          );
        }
      }
      const locked = await lockPlan(client, creatorId);
      creatorId = locked.creator_id;
      const beforePlan = planRecord(locked);
      if (
        locked.last_event_id === event.eventId ||
        (locked.last_event_at &&
          event.occurredAt.getTime() <= locked.last_event_at.getTime())
      ) {
        return {
          changed: false,
          creatorId,
          newlyRestricted: [],
          newlyRestored: [],
        };
      }
      const projects = await loadProjects(client, creatorId);
      const services = await loadServices(client, creatorId);
      const beforeRestricted = restrictedServiceIds(
        stateOf(beforePlan, now),
        projects,
        services,
        now,
      );
      const clearsPending =
        event.status === 'canceled' ||
        (event.status === 'active' && beforePlan.pendingEffectiveAt === null) ||
        (beforePlan.pendingTier === event.tier &&
          beforePlan.pendingStudioExtraBlocks === event.studioExtraBlocks);
      const pendingTier = clearsPending ? null : beforePlan.pendingTier;
      const pendingBlocks = clearsPending
        ? null
        : beforePlan.pendingStudioExtraBlocks;
      const pendingEffectiveAt = clearsPending
        ? null
        : beforePlan.pendingEffectiveAt;
      const updated = await client.query<PlanRow>(
        `UPDATE creator_service_plan
         SET paddle_subscription_id = COALESCE($2, paddle_subscription_id),
             paddle_customer_id = COALESCE($3, paddle_customer_id),
             status = $4,
             tier = $5,
             studio_extra_blocks = $6,
             current_period_start = COALESCE($7, current_period_start),
             current_period_end = $8,
             grace_ends_at = $9,
             pending_tier = $10,
             pending_studio_extra_blocks = $11,
             pending_effective_at = $12,
             last_event_at = $13,
             last_event_id = $14,
             updated_at = $15
         WHERE creator_id = $1
         RETURNING ${planColumns}`,
        [
          creatorId,
          event.subscriptionId,
          event.customerId,
          event.status,
          event.tier,
          event.studioExtraBlocks,
          event.currentPeriodStart,
          event.currentPeriodEnd,
          event.graceEndsAt,
          pendingTier,
          pendingBlocks,
          pendingEffectiveAt,
          event.occurredAt,
          event.eventId,
          now,
        ],
      );
      const afterPlan = planRecord(updated.rows[0]!);
      const afterRestricted = restrictedServiceIds(
        stateOf(afterPlan, now),
        projects,
        services,
        now,
      );
      const newlyRestricted = changedServices(
        beforeRestricted,
        afterRestricted,
        projects,
        services,
        'restricted',
      );
      const newlyRestored = changedServices(
        beforeRestricted,
        afterRestricted,
        projects,
        services,
        'restored',
      );
      await appendAudit(client, creatorId, {
        actorType: 'system',
        actorId: 'paddle_webhook',
        entityType: 'service_plan',
        entityId: creatorId,
        action: 'service_plan_webhook_updated',
        before: {
          status: beforePlan.status,
          tier: beforePlan.tier,
          studio_extra_blocks: beforePlan.studioExtraBlocks,
          subscription_id: beforePlan.paddleSubscriptionId,
        },
        after: {
          status: afterPlan.status,
          tier: afterPlan.tier,
          studio_extra_blocks: afterPlan.studioExtraBlocks,
          subscription_id: afterPlan.paddleSubscriptionId,
          current_period_start:
            afterPlan.currentPeriodStart?.toISOString() ?? null,
          current_period_end: afterPlan.currentPeriodEnd?.toISOString() ?? null,
          pending_tier: afterPlan.pendingTier,
          pending_studio_extra_blocks: afterPlan.pendingStudioExtraBlocks,
          grace_ends_at: afterPlan.graceEndsAt?.toISOString() ?? null,
        },
        occurredAt: now,
      });
      for (const service of newlyRestricted)
        await appendAudit(client, creatorId, {
          actorType: 'system',
          actorId: 'paddle_webhook',
          entityType: 'project_service',
          entityId: service.id,
          action: 'project_service_restricted',
          before: { restricted: false },
          after: {
            restricted: true,
            reason: 'over_live_slots',
            project_id: service.projectId,
          },
          occurredAt: now,
          projectId: service.projectId,
        });
      for (const service of newlyRestored)
        await appendAudit(client, creatorId, {
          actorType: 'system',
          actorId: 'paddle_webhook',
          entityType: 'project_service',
          entityId: service.id,
          action: 'project_service_restored',
          before: { restricted: true },
          after: { restricted: false, project_id: service.projectId },
          occurredAt: now,
          projectId: service.projectId,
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
    return transaction(this.pool, async (client) => {
      const events: ServicePlanSweepEvent[] = [];

      // Past-due accounts past day 7 become restricted once.
      const due = await client.query<PlanRow>(
        `SELECT ${planColumns} FROM creator_service_plan
         WHERE status = 'past_due' AND grace_ends_at IS NOT NULL
           AND grace_ends_at <= $1
         FOR UPDATE SKIP LOCKED`,
        [now],
      );
      for (const row of due.rows) {
        const beforePlan = planRecord(row);
        const projects = await loadProjects(client, row.creator_id);
        const services = await loadServices(client, row.creator_id);
        // Compare as if the 7-day grace had not elapsed yet, so services
        // restricted by this transition get their own audit rows.
        const beforeRestricted = restrictedServiceIds(
          {
            ...stateOf(beforePlan, now),
            status: 'past_due',
            graceEndsAt: null,
          },
          projects,
          services,
          now,
        );
        const updated = await client.query<PlanRow>(
          `UPDATE creator_service_plan
           SET status = 'restricted', updated_at = $2
           WHERE creator_id = $1 RETURNING ${planColumns}`,
          [row.creator_id, now],
        );
        const afterPlan = planRecord(updated.rows[0]!);
        const afterRestricted = restrictedServiceIds(
          stateOf(afterPlan, now),
          projects,
          services,
          now,
        );
        const newly = changedServices(
          beforeRestricted,
          afterRestricted,
          projects,
          services,
          'restricted',
        );
        await appendAudit(client, row.creator_id, {
          actorType: 'system',
          actorId: 'service_plan_sweep',
          entityType: 'service_plan',
          entityId: row.creator_id,
          action: 'service_plan_restricted',
          before: { status: beforePlan.status },
          after: { status: afterPlan.status },
          occurredAt: now,
        });
        for (const service of newly)
          await appendAudit(client, row.creator_id, {
            actorType: 'system',
            actorId: 'service_plan_sweep',
            entityType: 'project_service',
            entityId: service.id,
            action: 'project_service_restricted',
            before: { restricted: false },
            after: {
              restricted: true,
              reason: 'service_plan_restricted',
              project_id: service.projectId,
            },
            occurredAt: now,
            projectId: service.projectId,
          });
        events.push({
          creatorId: row.creator_id,
          code: 'restricted',
          text: `Your service plan is restricted after 7 days past due. ${newly.length} live service(s) are restricted${newly.length > 0 ? `: ${serviceNames(newly)}` : ''}; existing buyers keep access.`,
        });
      }

      // One launch-grace notice per account with live services.
      const graceNotices = await client.query<
        PlanRow & { live_service_count: number }
      >(
        `SELECT ${planColumns},
                (SELECT count(*)::int
                 FROM project_service AS notice_service
                 JOIN project AS notice_project
                   ON notice_project.creator_id = notice_service.creator_id
                  AND notice_project.id = notice_service.project_id
                 WHERE notice_service.creator_id = creator_service_plan.creator_id
                   AND notice_project.environment = 'live'
                   AND notice_project.stage <> 'archived') AS live_service_count
         FROM creator_service_plan
         WHERE launch_grace_ends_at > $1
           AND launch_grace_notified_at IS NULL
         FOR UPDATE OF creator_service_plan SKIP LOCKED`,
        [now],
      );
      for (const row of graceNotices.rows) {
        await client.query(
          `UPDATE creator_service_plan SET launch_grace_notified_at = $2,
             updated_at = $2 WHERE creator_id = $1`,
          [row.creator_id, now],
        );
        if (row.live_service_count > 0) {
          const limit = servicePlanTierLiveLimit(
            row.tier,
            row.studio_extra_blocks,
          );
          events.push({
            creatorId: row.creator_id,
            code: 'launch_grace',
            text: `You have ${row.live_service_count} live service(s) from before launch and your plan covers ${limit} live service(s). Choose a plan or add Studio blocks by ${row.launch_grace_ends_at!.toISOString()} or the newest excess live services will be restricted.`,
          });
        }
      }

      // Limit launch grace ends: restrict excess live services once.
      const graceEnds = await client.query<PlanRow>(
        `SELECT ${planColumns} FROM creator_service_plan
         WHERE launch_grace_ends_at IS NOT NULL
           AND launch_grace_ends_at <= $1
           AND launch_grace_closed_at IS NULL
         FOR UPDATE SKIP LOCKED`,
        [now],
      );
      for (const row of graceEnds.rows) {
        const plan = planRecord(row);
        const projects = await loadProjects(client, row.creator_id);
        const services = await loadServices(client, row.creator_id);
        const before = new Set<string>();
        const after = restrictedServiceIds(
          stateOf(plan, now),
          projects,
          services,
          now,
        );
        const newly = changedServices(
          before,
          after,
          projects,
          services,
          'restricted',
        );
        await client.query(
          `UPDATE creator_service_plan
           SET launch_grace_closed_at = $2,
               launch_grace_notified_at = COALESCE(launch_grace_notified_at, $2),
               updated_at = $2
           WHERE creator_id = $1`,
          [row.creator_id, now],
        );
        for (const service of newly)
          await appendAudit(client, row.creator_id, {
            actorType: 'system',
            actorId: 'service_plan_sweep',
            entityType: 'project_service',
            entityId: service.id,
            action: 'project_service_restricted',
            before: { restricted: false },
            after: {
              restricted: true,
              reason: 'launch_grace_ended',
              project_id: service.projectId,
            },
            occurredAt: now,
            projectId: service.projectId,
          });
        if (newly.length > 0)
          events.push({
            creatorId: row.creator_id,
            code: 'launch_grace_restricted',
            text: `Launch grace ended. ${newly.length} live service(s) are restricted${newly.length > 0 ? `: ${serviceNames(newly)}` : ''}; existing buyers keep access.`,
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
  }): Promise<{ id: string; name: string; environment: 'live' }> {
    return transaction(this.pool, async (client) => {
      const plan = planRecord(await lockPlan(client, input.creatorId));
      const project = await client.query<ProjectRow>(
        `SELECT id, name, environment, stage, made_live_at, created_at
         FROM project WHERE creator_id = $1 AND id = $2 FOR UPDATE`,
        [input.creatorId, input.projectId],
      );
      const row = project.rows[0];
      if (!row) throw new CommerceError('not_found', 'project not found');
      if (row.environment === 'live')
        return { id: row.id, name: row.name, environment: 'live' };
      const state = stateOf(plan, input.now);
      if (!activePlanStatus(state.status))
        throw new CommerceError(
          'over_live_slots',
          'Your service plan is not active. Choose a plan to make this project live.',
          '/setup',
        );
      const projects = await loadProjects(client, input.creatorId);
      const services = await loadServices(client, input.creatorId);
      const available = availableLiveServices(
        state,
        projects,
        services,
        input.now,
      );
      const needed = services.filter(
        (service) => service.projectId === input.projectId,
      ).length;
      if (available < needed)
        throw new CommerceError(
          'over_live_slots',
          `This project has ${needed} live service(s), but your plan has ${available} live-service capacity available. Choose a larger plan or add Studio blocks.`,
          '/setup',
        );
      await client.query(
        `UPDATE project
         SET environment = 'live', stage = 'published', made_live_at = $3,
           updated_at = $3
         WHERE creator_id = $1 AND id = $2`,
        [input.creatorId, input.projectId, input.now],
      );
      await appendAudit(client, input.creatorId, input.audit);
      return { id: row.id, name: row.name, environment: 'live' };
    });
  }

  async demoteProject(input: {
    creatorId: string;
    projectId: string;
    now: Date;
    audit: ServicePlanAudit;
  }): Promise<{ id: string; name: string; environment: 'sandbox' }> {
    return transaction(this.pool, async (client) => {
      const plan = planRecord(await lockPlan(client, input.creatorId));
      const project = await client.query<ProjectRow>(
        `SELECT id, name, environment, stage, made_live_at, created_at
         FROM project WHERE creator_id = $1 AND id = $2 FOR UPDATE`,
        [input.creatorId, input.projectId],
      );
      const row = project.rows[0];
      if (!row) throw new CommerceError('not_found', 'project not found');
      if (row.environment === 'sandbox')
        return { id: row.id, name: row.name, environment: 'sandbox' };
      if (row.stage !== 'archived') {
        const sandbox = await client.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM project
           WHERE creator_id = $1 AND environment = 'sandbox' AND stage <> 'archived'`,
          [input.creatorId],
        );
        const limit = sandboxLimit(stateOf(plan, input.now), input.now);
        if (sandbox.rows[0]!.count >= limit)
          throw new CommerceError(
            'sandbox_limit',
            `The sandbox project limit (${limit}) is reached. Choose a larger plan for another sandbox project.`,
            '/setup',
          );
      }
      await client.query(
        `UPDATE project
         SET environment = 'sandbox', made_live_at = NULL, updated_at = $3
         WHERE creator_id = $1 AND id = $2`,
        [input.creatorId, input.projectId, input.now],
      );
      await appendAudit(client, input.creatorId, input.audit);
      return { id: row.id, name: row.name, environment: 'sandbox' };
    });
  }

  async getNotificationEmailCiphertext(
    creatorId: string,
  ): Promise<string | null> {
    const result = await this.pool.query<{
      notification_email_ciphertext: string | null;
    }>(`SELECT notification_email_ciphertext FROM creator WHERE id = $1`, [
      creatorId,
    ]);
    return result.rows[0]?.notification_email_ciphertext ?? null;
  }
}
