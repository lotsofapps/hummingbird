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
import { oneRow } from './rows.js';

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
  waffo_order_id: string | null;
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
  waffo_order_id,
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
    waffoOrderId: row.waffo_order_id,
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
  status: 'sandbox' | 'live' | 'archived';
  made_live_at: Date | null;
  created_at: Date;
};

function projectRecord(row: ProjectRow): ServicePlanProject {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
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
    `SELECT id, name, status, made_live_at, created_at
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
  return oneRow(result.rows);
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

type ExtraBlockRow = {
  order_id: string;
  creator_id: string;
  status: 'active' | 'past_due' | 'canceling' | 'canceled';
  last_event_at: Date | null;
};

const extraBlockColumns = `order_id, creator_id, status, last_event_at`;

async function ensurePlanRow(
  client: PoolClient,
  creatorId: string,
): Promise<void> {
  const existing = await client.query(
    `SELECT 1 FROM creator_service_plan WHERE creator_id = $1`,
    [creatorId],
  );
  if (existing.rowCount) return;
  const creator = await client.query(`SELECT 1 FROM creator WHERE id = $1`, [
    creatorId,
  ]);
  if (!creator.rowCount)
    throw new CommerceError('invalid_request', 'unknown creator');
  await client.query(
    `INSERT INTO creator_service_plan (creator_id)
     VALUES ($1) ON CONFLICT (creator_id) DO NOTHING`,
    [creatorId],
  );
}

async function extraBlockCounts(
  client: PoolClient,
  creatorId: string,
): Promise<{ blocks: number; canceling: number }> {
  const result = await client.query<{ blocks: number; canceling: number }>(
    `SELECT count(*)::int AS blocks,
            count(*) FILTER (WHERE status = 'canceling')::int AS canceling
     FROM creator_service_plan_extra_block
     WHERE creator_id = $1 AND status IN ('active', 'past_due', 'canceling')`,
    [creatorId],
  );
  return oneRow(result.rows);
}

type PlanUpdate = {
  orderId: string | null;
  status: ServicePlanRecord['status'];
  tier: ServicePlanRecord['tier'];
  studioExtraBlocks: number;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  graceEndsAt: Date | null;
  pendingTier: ServicePlanRecord['pendingTier'];
  pendingStudioExtraBlocks: number | null;
  pendingEffectiveAt: Date | null;
};

function unchangedPlan(plan: ServicePlanRecord): PlanUpdate {
  return {
    orderId: plan.waffoOrderId,
    status: plan.status,
    tier: plan.tier,
    studioExtraBlocks: plan.studioExtraBlocks,
    currentPeriodStart: plan.currentPeriodStart,
    currentPeriodEnd: plan.currentPeriodEnd,
    graceEndsAt: plan.graceEndsAt,
    pendingTier: plan.pendingTier,
    pendingStudioExtraBlocks: plan.pendingStudioExtraBlocks,
    pendingEffectiveAt: plan.pendingEffectiveAt,
  };
}

function applyPlanEventUpdate(
  plan: ServicePlanRecord,
  event: ServicePlanWebhookEvent,
  addonCount: number,
): PlanUpdate | null {
  const next = unchangedPlan(plan);
  const blocksFor = (tier: ServicePlanRecord['tier']) =>
    tier === 'studio' ? addonCount : 0;
  switch (event.kind) {
    case 'plan_change_scheduled':
      next.pendingTier = event.tier;
      next.pendingStudioExtraBlocks = event.studioExtraBlocks;
      next.pendingEffectiveAt = event.effectiveAt ?? plan.currentPeriodEnd;
      return next;
    case 'plan_change_failed':
      next.pendingTier = null;
      next.pendingStudioExtraBlocks = null;
      next.pendingEffectiveAt = null;
      return next;
    case 'canceled':
      if (
        plan.status === 'past_due' &&
        plan.graceEndsAt &&
        plan.graceEndsAt.getTime() > event.occurredAt.getTime()
      ) {
        next.status = 'past_due';
        next.graceEndsAt = plan.graceEndsAt;
      } else {
        next.status = 'canceled';
        next.graceEndsAt = event.graceEndsAt;
      }
      next.tier = event.tier;
      next.studioExtraBlocks = blocksFor(event.tier);
      next.currentPeriodStart =
        event.currentPeriodStart ?? plan.currentPeriodStart;
      next.currentPeriodEnd = event.currentPeriodEnd ?? plan.currentPeriodEnd;
      next.pendingTier = null;
      next.pendingStudioExtraBlocks = null;
      next.pendingEffectiveAt = null;
      return next;
    case 'past_due':
      next.status = 'past_due';
      next.tier = event.tier;
      next.studioExtraBlocks = blocksFor(event.tier);
      next.currentPeriodStart =
        event.currentPeriodStart ?? plan.currentPeriodStart;
      next.currentPeriodEnd = event.currentPeriodEnd ?? plan.currentPeriodEnd;
      next.graceEndsAt = event.graceEndsAt;
      return next;
    case 'activate':
    case 'plan_changed':
      next.orderId = event.subscriptionId;
      next.status = 'active';
      next.tier = event.tier;
      next.studioExtraBlocks = blocksFor(event.tier);
      next.currentPeriodStart =
        event.currentPeriodStart ?? plan.currentPeriodStart;
      next.currentPeriodEnd = event.currentPeriodEnd ?? plan.currentPeriodEnd;
      next.graceEndsAt = null;
      next.pendingTier = null;
      next.pendingStudioExtraBlocks = null;
      next.pendingEffectiveAt = null;
      return next;
    case 'renew':
    case 'recover':
    case 'canceling':
    case 'uncancel': {
      next.orderId = plan.waffoOrderId ?? event.subscriptionId;
      next.status = 'active';
      next.tier = event.tier;
      next.studioExtraBlocks = blocksFor(event.tier);
      next.currentPeriodStart =
        event.currentPeriodStart ?? plan.currentPeriodStart;
      next.currentPeriodEnd = event.currentPeriodEnd ?? plan.currentPeriodEnd;
      next.graceEndsAt = event.graceEndsAt;
      const clearsPending =
        plan.pendingEffectiveAt === null ||
        (plan.pendingTier === event.tier &&
          plan.pendingStudioExtraBlocks === event.studioExtraBlocks);
      if (clearsPending) {
        next.pendingTier = null;
        next.pendingStudioExtraBlocks = null;
        next.pendingEffectiveAt = null;
      }
      return next;
    }
  }
}

async function applyPlanEvent(
  client: PoolClient,
  event: ServicePlanWebhookEvent,
  now: Date,
): Promise<ServicePlanChange & { creatorId?: string }> {
  let creatorId = event.creatorId;
  const byOrder = await client.query<{ creator_id: string }>(
    `SELECT creator_id FROM creator_service_plan WHERE waffo_order_id = $1`,
    [event.subscriptionId],
  );
  const found = byOrder.rows[0];
  if (found) {
    if (event.creatorId && event.creatorId !== found.creator_id)
      throw new CommerceError(
        'invalid_request',
        'subscription does not match creator',
      );
    creatorId = found.creator_id;
  }
  if (!creatorId)
    throw new CommerceError('not_found', 'service plan not found');
  await ensurePlanRow(client, creatorId);
  const locked = await lockPlan(client, creatorId);
  creatorId = locked.creator_id;
  const beforePlan = planRecord(locked);
  if (
    beforePlan.lastEventAt &&
    event.occurredAt.getTime() <= beforePlan.lastEventAt.getTime()
  )
    return {
      changed: false,
      creatorId,
      newlyRestricted: [],
      newlyRestored: [],
    };
  const orderMismatch =
    beforePlan.waffoOrderId !== null &&
    beforePlan.waffoOrderId !== event.subscriptionId;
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
  const addonCount = (await extraBlockCounts(client, creatorId)).blocks;
  const update = applyPlanEventUpdate(beforePlan, event, addonCount);
  if (!update)
    return {
      changed: false,
      creatorId,
      newlyRestricted: [],
      newlyRestored: [],
    };
  const projects = await loadProjects(client, creatorId);
  const services = await loadServices(client, creatorId);
  const beforeRestricted = restrictedServiceIds(
    stateOf(beforePlan, now),
    projects,
    services,
    now,
  );
  const updated = await client.query<PlanRow>(
    `UPDATE creator_service_plan
     SET waffo_order_id = $2,
         status = $3,
         tier = $4,
         studio_extra_blocks = $5,
         current_period_start = $6,
         current_period_end = $7,
         grace_ends_at = $8,
         pending_tier = $9,
         pending_studio_extra_blocks = $10,
         pending_effective_at = $11,
         last_event_at = $12,
         last_event_id = $13,
         updated_at = $14
     WHERE creator_id = $1
     RETURNING ${planColumns}`,
    [
      creatorId,
      update.orderId,
      update.status,
      update.tier,
      update.studioExtraBlocks,
      update.currentPeriodStart,
      update.currentPeriodEnd,
      update.graceEndsAt,
      update.pendingTier,
      update.pendingStudioExtraBlocks,
      update.pendingEffectiveAt,
      event.occurredAt,
      event.eventId,
      now,
    ],
  );
  const afterPlan = planRecord(oneRow(updated.rows));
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
    actorId: 'waffo_webhook',
    entityType: 'service_plan',
    entityId: creatorId,
    action: 'service_plan_webhook_updated',
    before: {
      status: beforePlan.status,
      tier: beforePlan.tier,
      studio_extra_blocks: beforePlan.studioExtraBlocks,
      waffo_order_id: beforePlan.waffoOrderId,
    },
    after: {
      status: afterPlan.status,
      tier: afterPlan.tier,
      studio_extra_blocks: afterPlan.studioExtraBlocks,
      waffo_order_id: afterPlan.waffoOrderId,
      event_type: event.eventType,
      current_period_start: afterPlan.currentPeriodStart?.toISOString() ?? null,
      current_period_end: afterPlan.currentPeriodEnd?.toISOString() ?? null,
      pending_tier: afterPlan.pendingTier,
      pending_studio_extra_blocks: afterPlan.pendingStudioExtraBlocks,
      pending_effective_at: afterPlan.pendingEffectiveAt?.toISOString() ?? null,
      grace_ends_at: afterPlan.graceEndsAt?.toISOString() ?? null,
    },
    occurredAt: now,
  });
  for (const service of newlyRestricted)
    await appendAudit(client, creatorId, {
      actorType: 'system',
      actorId: 'waffo_webhook',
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
      actorId: 'waffo_webhook',
      entityType: 'project_service',
      entityId: service.id,
      action: 'project_service_restored',
      before: { restricted: true },
      after: { restricted: false, project_id: service.projectId },
      occurredAt: now,
      projectId: service.projectId,
    });
  return { changed: true, creatorId, newlyRestricted, newlyRestored };
}

function addonStatus(
  kind: ServicePlanWebhookEvent['kind'],
): ExtraBlockRow['status'] {
  if (kind === 'past_due') return 'past_due';
  if (kind === 'canceled') return 'canceled';
  if (kind === 'canceling') return 'canceling';
  return 'active';
}

async function applyExtraBlockEvent(
  client: PoolClient,
  event: ServicePlanWebhookEvent,
  now: Date,
): Promise<ServicePlanChange & { creatorId?: string }> {
  if (
    event.kind === 'plan_change_scheduled' ||
    event.kind === 'plan_change_failed' ||
    event.kind === 'plan_changed'
  )
    return { changed: false, newlyRestricted: [], newlyRestored: [] };
  const found = await client.query<{ creator_id: string }>(
    `SELECT creator_id FROM creator_service_plan_extra_block
     WHERE order_id = $1`,
    [event.subscriptionId],
  );
  let creatorId = event.creatorId;
  if (found.rows[0]) {
    if (event.creatorId && event.creatorId !== found.rows[0].creator_id)
      throw new CommerceError(
        'invalid_request',
        'subscription does not match creator',
      );
    creatorId = found.rows[0].creator_id;
  }
  if (!creatorId)
    throw new CommerceError('not_found', 'service plan not found');
  await ensurePlanRow(client, creatorId);
  const locked = await lockPlan(client, creatorId);
  creatorId = locked.creator_id;
  const beforePlan = planRecord(locked);
  const existing = await client.query<ExtraBlockRow>(
    `SELECT ${extraBlockColumns} FROM creator_service_plan_extra_block
     WHERE order_id = $1 FOR UPDATE`,
    [event.subscriptionId],
  );
  const beforeAddon = existing.rows[0] ?? null;
  if (
    beforeAddon?.last_event_at &&
    event.occurredAt.getTime() <= beforeAddon.last_event_at.getTime()
  )
    return {
      changed: false,
      creatorId,
      newlyRestricted: [],
      newlyRestored: [],
    };
  const status = addonStatus(event.kind);
  await client.query(
    `INSERT INTO creator_service_plan_extra_block
       (order_id, creator_id, status, current_period_start, current_period_end,
        last_event_at, last_event_id, last_event_type, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (order_id) DO UPDATE
     SET status = EXCLUDED.status,
         current_period_start =
           COALESCE(EXCLUDED.current_period_start, creator_service_plan_extra_block.current_period_start),
         current_period_end =
           COALESCE(EXCLUDED.current_period_end, creator_service_plan_extra_block.current_period_end),
         last_event_at = EXCLUDED.last_event_at,
         last_event_id = EXCLUDED.last_event_id,
         last_event_type = EXCLUDED.last_event_type,
         updated_at = EXCLUDED.updated_at`,
    [
      event.subscriptionId,
      creatorId,
      status,
      event.currentPeriodStart,
      event.currentPeriodEnd,
      event.occurredAt,
      event.eventId,
      event.eventType,
      now,
    ],
  );
  const counts = await extraBlockCounts(client, creatorId);
  const newBlocks = beforePlan.tier === 'studio' ? counts.blocks : 0;
  const clearsPending =
    beforePlan.pendingTier === beforePlan.tier &&
    beforePlan.pendingStudioExtraBlocks === newBlocks &&
    counts.canceling === 0;
  const projects = await loadProjects(client, creatorId);
  const services = await loadServices(client, creatorId);
  const beforeRestricted = restrictedServiceIds(
    stateOf(beforePlan, now),
    projects,
    services,
    now,
  );
  const updated = await client.query<PlanRow>(
    `UPDATE creator_service_plan
     SET studio_extra_blocks = $2,
         pending_tier = CASE WHEN $3 THEN NULL ELSE pending_tier END,
         pending_studio_extra_blocks =
           CASE WHEN $3 THEN NULL ELSE pending_studio_extra_blocks END,
         pending_effective_at = CASE WHEN $3 THEN NULL ELSE pending_effective_at END,
         updated_at = $4
     WHERE creator_id = $1
     RETURNING ${planColumns}`,
    [creatorId, newBlocks, clearsPending, now],
  );
  const afterPlan = planRecord(oneRow(updated.rows));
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
    actorId: 'waffo_webhook',
    entityType: 'service_plan',
    entityId: creatorId,
    action: 'service_plan_extra_block_webhook_updated',
    before: {
      status: beforePlan.status,
      tier: beforePlan.tier,
      studio_extra_blocks: beforePlan.studioExtraBlocks,
      extra_block_order_id: event.subscriptionId,
      extra_block_status: beforeAddon?.status ?? null,
    },
    after: {
      status: afterPlan.status,
      tier: afterPlan.tier,
      studio_extra_blocks: afterPlan.studioExtraBlocks,
      extra_block_order_id: event.subscriptionId,
      extra_block_status: status,
      pending_studio_extra_blocks: afterPlan.pendingStudioExtraBlocks,
    },
    occurredAt: now,
  });
  for (const service of newlyRestricted)
    await appendAudit(client, creatorId, {
      actorType: 'system',
      actorId: 'waffo_webhook',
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
      actorId: 'waffo_webhook',
      entityType: 'project_service',
      entityId: service.id,
      action: 'project_service_restored',
      before: { restricted: true },
      after: { restricted: false, project_id: service.projectId },
      occurredAt: now,
      projectId: service.projectId,
    });
  return { changed: true, creatorId, newlyRestricted, newlyRestored };
}

export class PostgresServicePlanStore implements ServicePlanStore {
  constructor(private readonly pool: Pool) {}

  async getSnapshot(
    creatorId: string,
    _now: Date,
  ): Promise<{
    plan: ServicePlanRecord | null;
    projects: ServicePlanProject[];
    services: ServicePlanService[];
  }> {
    const plan = await this.pool.query<PlanRow>(
      `SELECT ${planColumns} FROM creator_service_plan WHERE creator_id = $1`,
      [creatorId],
    );
    const projects = await this.pool.query<ProjectRow>(
      `SELECT id, name, status, made_live_at, created_at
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
      return planRecord(oneRow(updated.rows));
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
      return planRecord(oneRow(updated.rows));
    });
  }

  async applySubscriptionEvent(input: {
    event: ServicePlanWebhookEvent;
    now: Date;
  }): Promise<ServicePlanChange & { creatorId?: string }> {
    const { event, now } = input;
    return transaction(this.pool, async (client) => {
      const dedupe = await client.query(
        `INSERT INTO creator_service_plan_webhook_event
           (event_type, event_id, received_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (event_type, event_id) DO NOTHING
         RETURNING event_id`,
        [event.eventType, event.eventId, now],
      );
      if (dedupe.rowCount === 0)
        return { changed: false, newlyRestricted: [], newlyRestored: [] };
      if (event.scope === 'extra_block')
        return applyExtraBlockEvent(client, event, now);
      return applyPlanEvent(client, event, now);
    });
  }

  async listCancellableExtraBlockOrderIds(
    creatorId: string,
  ): Promise<string[]> {
    const result = await this.pool.query<{ order_id: string }>(
      `SELECT order_id FROM creator_service_plan_extra_block
       WHERE creator_id = $1 AND status IN ('active', 'past_due')
       ORDER BY created_at ASC, order_id ASC`,
      [creatorId],
    );
    return result.rows.map((row) => row.order_id);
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
        const afterPlan = planRecord(oneRow(updated.rows));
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
                   AND notice_project.status = 'live') AS live_service_count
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
        if (row.live_service_count > 0 && row.launch_grace_ends_at) {
          const limit = servicePlanTierLiveLimit(
            row.tier,
            row.studio_extra_blocks,
          );
          events.push({
            creatorId: row.creator_id,
            code: 'launch_grace',
            text: `You have ${row.live_service_count} live service(s) from before launch and your plan covers ${limit} live service(s). Choose a plan or add Studio blocks by ${row.launch_grace_ends_at.toISOString()} or the newest excess live services will be restricted.`,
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
  }): Promise<{ id: string; name: string; status: 'live' }> {
    return transaction(this.pool, async (client) => {
      const plan = planRecord(await lockPlan(client, input.creatorId));
      const project = await client.query<ProjectRow>(
        `SELECT id, name, status, made_live_at, created_at
         FROM project WHERE creator_id = $1 AND id = $2 FOR UPDATE`,
        [input.creatorId, input.projectId],
      );
      const row = project.rows[0];
      if (!row) throw new CommerceError('not_found', 'project not found');
      if (row.status === 'archived')
        throw new CommerceError('project_archived', 'The project is archived.');
      if (row.status === 'live')
        return { id: row.id, name: row.name, status: 'live' };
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
         SET status = 'live', made_live_at = $3, updated_at = $3
         WHERE creator_id = $1 AND id = $2`,
        [input.creatorId, input.projectId, input.now],
      );
      await appendAudit(client, input.creatorId, input.audit);
      return { id: row.id, name: row.name, status: 'live' };
    });
  }

  async demoteProject(input: {
    creatorId: string;
    projectId: string;
    now: Date;
    audit: ServicePlanAudit;
  }): Promise<{ id: string; name: string; status: 'sandbox' }> {
    return transaction(this.pool, async (client) => {
      const plan = planRecord(await lockPlan(client, input.creatorId));
      const project = await client.query<ProjectRow>(
        `SELECT id, name, status, made_live_at, created_at
         FROM project WHERE creator_id = $1 AND id = $2 FOR UPDATE`,
        [input.creatorId, input.projectId],
      );
      const row = project.rows[0];
      if (!row) throw new CommerceError('not_found', 'project not found');
      if (row.status === 'archived')
        throw new CommerceError('project_archived', 'The project is archived.');
      if (row.status === 'sandbox')
        return { id: row.id, name: row.name, status: 'sandbox' };
      const sandbox = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM project
         WHERE creator_id = $1 AND status = 'sandbox'`,
        [input.creatorId],
      );
      const limit = sandboxLimit(stateOf(plan, input.now), input.now);
      if (oneRow(sandbox.rows).count >= limit)
        throw new CommerceError(
          'sandbox_limit',
          `The sandbox project limit (${limit}) is reached. Choose a larger plan for another sandbox project.`,
          '/setup',
        );
      await client.query(
        `UPDATE project
         SET status = 'sandbox', made_live_at = NULL, updated_at = $3
         WHERE creator_id = $1 AND id = $2`,
        [input.creatorId, input.projectId, input.now],
      );
      await appendAudit(client, input.creatorId, input.audit);
      return { id: row.id, name: row.name, status: 'sandbox' };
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
