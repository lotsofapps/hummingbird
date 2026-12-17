import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type {
  ServicePlanAudit,
  ServicePlanChange,
  ServicePlanRecord,
  ServicePlanStore,
  ServicePlanSweepEvent,
  ServicePlanWebhookEvent,
} from '@hummingbird/application/service-plan';
import { CommerceError } from '@hummingbird/domain/errors';
import {
  activePlanStatus,
  availableLiveSlots,
  effectivePlanStatus,
  restrictedProjectIds,
  type ServicePlanProject,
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
  paid_live_slots: number;
  pending_live_slots: number | null;
  paddle_subscription_id: string | null;
  paddle_customer_id: string | null;
  current_period_end: Date | null;
  grace_ends_at: Date | null;
  launch_grace_ends_at: Date | null;
  launch_grace_notified_at: Date | null;
  launch_grace_closed_at: Date | null;
  last_event_at: Date | null;
  last_event_id: string | null;
  updated_at: Date;
};

const planColumns = `creator_id, status, paid_live_slots, pending_live_slots,
  paddle_subscription_id, paddle_customer_id, current_period_end, grace_ends_at,
  launch_grace_ends_at, launch_grace_notified_at, launch_grace_closed_at,
  last_event_at, last_event_id, updated_at`;

function planRecord(row: PlanRow): ServicePlanRecord {
  return {
    creatorId: row.creator_id,
    status: row.status,
    paidLiveSlots: row.paid_live_slots,
    pendingLiveSlots: row.pending_live_slots,
    paddleSubscriptionId: row.paddle_subscription_id,
    paddleCustomerId: row.paddle_customer_id,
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

function stateOf(plan: ServicePlanRecord, now: Date): ServicePlanState {
  return {
    status: effectivePlanStatus(plan, now),
    paidLiveSlots: plan.paidLiveSlots,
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

function changedProjects(
  before: Set<string>,
  after: Set<string>,
  projects: readonly ServicePlanProject[],
): ServicePlanChange['newlyRestricted'] {
  return projects
    .filter((project) => after.has(project.id) && !before.has(project.id))
    .sort((left, right) => {
      const leftAt = (left.madeLiveAt ?? left.createdAt).getTime();
      const rightAt = (right.madeLiveAt ?? right.createdAt).getTime();
      return rightAt - leftAt || right.id.localeCompare(left.id);
    })
    .map((project) => ({ id: project.id, name: project.name }));
}

function restoredProjects(
  before: Set<string>,
  after: Set<string>,
  projects: readonly ServicePlanProject[],
): ServicePlanChange['newlyRestored'] {
  return projects
    .filter((project) => before.has(project.id) && !after.has(project.id))
    .sort((left, right) => {
      const leftAt = (left.madeLiveAt ?? left.createdAt).getTime();
      const rightAt = (right.madeLiveAt ?? right.createdAt).getTime();
      return leftAt - rightAt || left.id.localeCompare(right.id);
    })
    .map((project) => ({ id: project.id, name: project.name }));
}

export class PostgresServicePlanStore implements ServicePlanStore {
  constructor(private readonly pool: Pool) {}

  async getSnapshot(
    creatorId: string,
    now: Date,
  ): Promise<{
    plan: ServicePlanRecord | null;
    projects: ServicePlanProject[];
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
    return {
      plan: plan.rows[0] ? planRecord(plan.rows[0]) : null,
      projects: projects.rows.map(projectRecord),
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
    liveSlots: number;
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
         SET pending_live_slots = $2, updated_at = $3
         WHERE creator_id = $1
         RETURNING ${planColumns}`,
        [input.creatorId, input.liveSlots, input.now],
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
      const beforeRestricted = restrictedProjectIds(
        stateOf(beforePlan, now),
        projects,
        now,
      );
      const updated = await client.query<PlanRow>(
        `UPDATE creator_service_plan
         SET paddle_subscription_id = COALESCE($2, paddle_subscription_id),
             paddle_customer_id = COALESCE($3, paddle_customer_id),
             status = $4,
             paid_live_slots = $5,
             current_period_end = $6,
             grace_ends_at = $7,
             last_event_at = $8,
             last_event_id = $9,
             pending_live_slots = CASE WHEN $4 = 'active' THEN NULL ELSE pending_live_slots END,
             updated_at = $10
         WHERE creator_id = $1
         RETURNING ${planColumns}`,
        [
          creatorId,
          event.subscriptionId,
          event.customerId,
          event.status,
          event.paidLiveSlots,
          event.currentPeriodEnd,
          event.graceEndsAt,
          event.occurredAt,
          event.eventId,
          now,
        ],
      );
      const afterPlan = planRecord(updated.rows[0]!);
      const afterRestricted = restrictedProjectIds(
        stateOf(afterPlan, now),
        projects,
        now,
      );
      const newlyRestricted = changedProjects(
        beforeRestricted,
        afterRestricted,
        projects,
      );
      const newlyRestored = restoredProjects(
        beforeRestricted,
        afterRestricted,
        projects,
      );
      await appendAudit(client, creatorId, {
        actorType: 'system',
        actorId: 'paddle_webhook',
        entityType: 'service_plan',
        entityId: creatorId,
        action: 'service_plan_webhook_updated',
        before: {
          status: beforePlan.status,
          paid_live_slots: beforePlan.paidLiveSlots,
          subscription_id: beforePlan.paddleSubscriptionId,
        },
        after: {
          status: afterPlan.status,
          paid_live_slots: afterPlan.paidLiveSlots,
          subscription_id: afterPlan.paddleSubscriptionId,
          grace_ends_at: afterPlan.graceEndsAt?.toISOString() ?? null,
        },
        occurredAt: now,
      });
      for (const project of newlyRestricted)
        await appendAudit(client, creatorId, {
          actorType: 'system',
          actorId: 'paddle_webhook',
          entityType: 'project',
          entityId: project.id,
          action: 'project_restricted',
          before: { restricted: false },
          after: { restricted: true, reason: 'paid_live_slots' },
          occurredAt: now,
          projectId: project.id,
        });
      for (const project of newlyRestored)
        await appendAudit(client, creatorId, {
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
        // Compare as if the 7-day grace had not elapsed yet, so the projects
        // restricted by this transition get their own audit rows.
        const beforeRestricted = restrictedProjectIds(
          {
            ...stateOf(beforePlan, now),
            status: 'past_due',
            graceEndsAt: null,
          },
          projects,
          now,
        );
        const updated = await client.query<PlanRow>(
          `UPDATE creator_service_plan
           SET status = 'restricted', updated_at = $2
           WHERE creator_id = $1 RETURNING ${planColumns}`,
          [row.creator_id, now],
        );
        const afterPlan = planRecord(updated.rows[0]!);
        const afterRestricted = restrictedProjectIds(
          stateOf(afterPlan, now),
          projects,
          now,
        );
        const newly = changedProjects(
          beforeRestricted,
          afterRestricted,
          projects,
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
        for (const project of newly)
          await appendAudit(client, row.creator_id, {
            actorType: 'system',
            actorId: 'service_plan_sweep',
            entityType: 'project',
            entityId: project.id,
            action: 'project_restricted',
            before: { restricted: false },
            after: { restricted: true, reason: 'service_plan_restricted' },
            occurredAt: now,
            projectId: project.id,
          });
        events.push({
          creatorId: row.creator_id,
          code: 'restricted',
          text: `Your service plan is restricted after 7 days past due. ${newly.length} live project(s) are restricted; existing buyers keep access.`,
        });
      }

      // One launch-grace notice per account with live projects.
      const graceNotices = await client.query<{
        creator_id: string;
        launch_grace_ends_at: Date;
        paid_live_slots: number;
        live_count: number;
      }>(
        `SELECT plan.creator_id, plan.launch_grace_ends_at, plan.paid_live_slots,
                (SELECT count(*)::int FROM project
                 WHERE project.creator_id = plan.creator_id
                   AND project.environment = 'live' AND project.stage <> 'archived') AS live_count
         FROM creator_service_plan AS plan
         WHERE plan.launch_grace_ends_at > $1
           AND plan.launch_grace_notified_at IS NULL
         FOR UPDATE OF plan SKIP LOCKED`,
        [now],
      );
      for (const row of graceNotices.rows) {
        await client.query(
          `UPDATE creator_service_plan SET launch_grace_notified_at = $2,
             updated_at = $2 WHERE creator_id = $1`,
          [row.creator_id, now],
        );
        if (row.live_count > 0)
          events.push({
            creatorId: row.creator_id,
            code: 'launch_grace',
            text: `You have ${row.live_count} live project(s) from before launch and ${row.paid_live_slots} paid live slot(s). Buy enough live slots by ${row.launch_grace_ends_at.toISOString()} or the newest excess projects will be restricted.`,
          });
      }

      // Limit launch grace ends: restrict excess live projects once.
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
        const before = new Set<string>();
        const after = restrictedProjectIds(stateOf(plan, now), projects, now);
        const newly = changedProjects(before, after, projects);
        await client.query(
          `UPDATE creator_service_plan
           SET launch_grace_closed_at = $2,
               launch_grace_notified_at = COALESCE(launch_grace_notified_at, $2),
               updated_at = $2
           WHERE creator_id = $1`,
          [row.creator_id, now],
        );
        for (const project of newly)
          await appendAudit(client, row.creator_id, {
            actorType: 'system',
            actorId: 'service_plan_sweep',
            entityType: 'project',
            entityId: project.id,
            action: 'project_restricted',
            before: { restricted: false },
            after: { restricted: true, reason: 'launch_grace_ended' },
            occurredAt: now,
            projectId: project.id,
          });
        if (newly.length > 0)
          events.push({
            creatorId: row.creator_id,
            code: 'launch_grace_restricted',
            text: `Launch grace ended. ${newly.length} live project(s) without a paid slot are restricted; existing buyers keep access.`,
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
      if (!activePlanStatus(effectivePlanStatus(plan, input.now)))
        throw new CommerceError(
          'no_live_slot',
          'No live slot is available for this account.',
        );
      const projects = await loadProjects(client, input.creatorId);
      const slots = availableLiveSlots(
        stateOf(plan, input.now),
        projects,
        input.now,
      );
      if (slots <= 0)
        throw new CommerceError(
          'no_live_slot',
          'No live slot is available for this account.',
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
