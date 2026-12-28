import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { OfferAudit } from '@hummingbird/application/offers';
import type {
  ServicePlanAudit,
  ServicePlanWebhookEvent,
} from '@hummingbird/application/service-plan';
import { PostgresOfferStore } from './offers.js';
import { applyMigrations } from './migrate.js';
import { PostgresServicePlanStore } from './service-plan.js';
import {
  availableLiveServices,
  effectivePlanStatus,
  orderedLiveServices,
  restrictedServiceIds,
  type ServicePlanState,
} from '@hummingbird/domain/service-plan';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const offerStore = new PostgresOfferStore(pool);
const planStore = new PostgresServicePlanStore(pool);
const now = new Date('2026-02-01T00:00:00Z');
let creatorId = '';
let projectId = '';

function projectAudit(at: Date): OfferAudit {
  return {
    actorType: 'creator_service',
    actorId: creatorId,
    entityType: 'project',
    entityId: creatorId,
    action: 'project_created',
    before: {},
    after: {},
    occurredAt: at,
  };
}

function createProject(name: string, at = now): Promise<{ id: string }> {
  return offerStore.createProject({
    creatorId,
    name,
    now: at,
    audit: projectAudit(at),
  });
}

async function addService(
  project: string,
  name: string,
  at = now,
): Promise<string> {
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO project_service
      (creator_id, project_id, name, path, normalized_path, created_at, updated_at)
     VALUES ($1, $2, $3, '/use', '/use', $4, $4) RETURNING id`,
    [creatorId, project, name, at],
  );
  return inserted.rows[0]!.id;
}

function promotionAudit(id: string, at: Date): ServicePlanAudit {
  return {
    actorType: 'creator_service',
    actorId: creatorId,
    entityType: 'project',
    entityId: id,
    action: 'project_promoted',
    before: { status: 'sandbox' },
    after: { status: 'live' },
    occurredAt: at,
    projectId: id,
  };
}

function demotionAudit(id: string, at: Date): ServicePlanAudit {
  return {
    actorType: 'creator_service',
    actorId: creatorId,
    entityType: 'project',
    entityId: id,
    action: 'project_demoted',
    before: { status: 'live' },
    after: { status: 'sandbox' },
    occurredAt: at,
    projectId: id,
  };
}

function projectAuditFor(id: string, at: Date): OfferAudit {
  return {
    actorType: 'creator_service',
    actorId: creatorId,
    entityType: 'project',
    entityId: id,
    action: 'project_created',
    before: {},
    after: {},
    occurredAt: at,
  };
}

function subscriptionEvent(
  overrides: Partial<ServicePlanWebhookEvent>,
): ServicePlanWebhookEvent {
  return {
    eventId: 'evt-1',
    eventType: 'subscription.activated',
    kind: 'activate',
    scope: 'plan',
    subscriptionId: 'sub-1',
    creatorId,
    status: 'active',
    tier: 'starter',
    studioExtraBlocks: 0,
    occurredAt: now,
    currentPeriodStart: new Date(now.getTime() - 10 * 86_400_000),
    currentPeriodEnd: new Date(now.getTime() + 20 * 86_400_000),
    graceEndsAt: null,
    effectiveAt: null,
    ...overrides,
  };
}

function stateOf(
  plan: NonNullable<
    Awaited<ReturnType<PostgresServicePlanStore['getSnapshot']>>['plan']
  >,
  at: Date,
): ServicePlanState {
  return {
    status: effectivePlanStatus(plan, at),
    tier: plan.tier,
    studioExtraBlocks: plan.studioExtraBlocks,
    graceEndsAt: plan.graceEndsAt,
    launchGraceEndsAt: plan.launchGraceEndsAt,
  };
}

beforeAll(async () => {
  await applyMigrations(pool);
});

beforeEach(async () => {
  await pool.query('TRUNCATE creator CASCADE');
  await pool.query('DELETE FROM platform_user');
  const creator = await pool.query<{ id: string }>(
    'INSERT INTO creator DEFAULT VALUES RETURNING id',
  );
  creatorId = creator.rows[0]!.id;
  projectId = (await createProject('Default')).id;
});

afterAll(async () => {
  await pool.end();
});

suite('db service plan integration', () => {
  it('stores tier and add-on blocks on the creator account and no paid flag on projects', async () => {
    const change = await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-store-1',
        subscriptionId: 'sub-store-1',
        tier: 'studio',
      }),
      now,
    });
    expect(change.changed).toBe(true);
    for (const [index, orderId] of ['ord-block-1', 'ord-block-2'].entries()) {
      const addon = await planStore.applySubscriptionEvent({
        event: subscriptionEvent({
          eventId: `evt-block-${index}`,
          scope: 'extra_block',
          subscriptionId: orderId,
          tier: 'studio',
          studioExtraBlocks: 1,
        }),
        now,
      });
      expect(addon.changed).toBe(true);
    }

    const stored = await pool.query(
      `SELECT status, tier, studio_extra_blocks, waffo_order_id
       FROM creator_service_plan WHERE creator_id = $1`,
      [creatorId],
    );
    expect(stored.rows[0]).toEqual({
      status: 'active',
      tier: 'studio',
      studio_extra_blocks: 2,
      waffo_order_id: 'sub-store-1',
    });
    const planColumns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'creator_service_plan'`,
    );
    expect(
      planColumns.rows.some((row) => row.column_name === 'paddle_customer_id'),
    ).toBe(false);
    expect(
      planColumns.rows.some(
        (row) => row.column_name === 'paddle_subscription_id',
      ),
    ).toBe(false);

    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'project'`,
    );
    const names = columns.rows.map((row) => row.column_name);
    expect(names.some((name) => /paid|slot|restrict/i.test(name))).toBe(false);

    const snapshot = await planStore.getSnapshot(creatorId, now);
    expect(snapshot.plan).toMatchObject({
      tier: 'studio',
      studioExtraBlocks: 2,
    });
    expect(snapshot.projects).toEqual([
      expect.objectContaining({ id: projectId, status: 'sandbox' }),
    ]);
  });

  it('stores the pending checkout choice and audits checkout start', async () => {
    const saved = await planStore.savePendingCheckout({
      creatorId,
      tier: 'studio',
      studioExtraBlocks: 2,
      now,
      audit: {
        actorType: 'creator_service',
        actorId: creatorId,
        entityType: 'service_plan',
        entityId: creatorId,
        action: 'service_plan_checkout_started',
        before: {},
        after: { pending_tier: 'studio', pending_studio_extra_blocks: 2 },
        occurredAt: now,
      },
    });
    expect(saved).toMatchObject({
      pendingTier: 'studio',
      pendingStudioExtraBlocks: 2,
      pendingEffectiveAt: null,
    });
    const stored = await pool.query(
      `SELECT pending_tier, pending_studio_extra_blocks, pending_effective_at
       FROM creator_service_plan WHERE creator_id = $1`,
      [creatorId],
    );
    expect(stored.rows[0]).toEqual({
      pending_tier: 'studio',
      pending_studio_extra_blocks: 2,
      pending_effective_at: null,
    });
    const audits = await pool.query(
      `SELECT action, actor_type, actor_id FROM audit_log
       WHERE creator_id = $1 AND action = 'service_plan_checkout_started'`,
      [creatorId],
    );
    expect(audits.rows).toEqual([
      {
        action: 'service_plan_checkout_started',
        actor_type: 'creator_service',
        actor_id: creatorId,
      },
    ]);
  });

  it('persists grace, restriction state and service restriction across restart', async () => {
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-active',
        subscriptionId: 'sub-grace',
        tier: 'starter',
        occurredAt: now,
      }),
      now,
    });
    const serviceId = await addService(projectId, 'Lookup');
    await planStore.promoteProject({
      creatorId,
      projectId,
      now,
      audit: promotionAudit(projectId, now),
    });
    const graceEndsAt = new Date(now.getTime() + 7 * 86_400_000);
    const failedAt = new Date(now.getTime() + 1000);
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-past-due',
        eventType: 'subscription.past_due',
        kind: 'past_due',
        subscriptionId: 'sub-grace',
        status: 'past_due',
        tier: 'starter',
        occurredAt: failedAt,
        graceEndsAt,
      }),
      now: failedAt,
    });

    const restarted = new PostgresServicePlanStore(pool);
    const beforeEnd = await restarted.getSnapshot(creatorId, failedAt);
    expect(beforeEnd.plan).toMatchObject({
      status: 'past_due',
      graceEndsAt,
    });
    expect(
      restrictedServiceIds(
        stateOf(beforeEnd.plan!, failedAt),
        beforeEnd.projects,
        beforeEnd.services,
        failedAt,
      ).has(serviceId),
    ).toBe(false);

    await restarted.sweep(graceEndsAt);

    const afterRestart = await new PostgresServicePlanStore(pool).getSnapshot(
      creatorId,
      graceEndsAt,
    );
    expect(afterRestart.plan).toMatchObject({ status: 'restricted' });
    expect(
      restrictedServiceIds(
        stateOf(afterRestart.plan!, graceEndsAt),
        afterRestart.projects,
        afterRestart.services,
        graceEndsAt,
      ).has(serviceId),
    ).toBe(true);
    const serviceAudits = await pool.query<{ action: string }>(
      `SELECT action FROM audit_log
       WHERE creator_id = $1 AND entity_type = 'project_service'
         AND entity_id = $2 ORDER BY id`,
      [creatorId, serviceId],
    );
    expect(serviceAudits.rows.map((row) => row.action)).toEqual([
      'project_service_restricted',
    ]);
    expect(afterRestart.projects[0]).toMatchObject({
      id: projectId,
      status: 'live',
    });
  });

  it('enforces the sandbox limit when unarchiving a sandbox project', async () => {
    const audit = (action: string, id: string): OfferAudit => ({
      actorType: 'creator_service',
      actorId: creatorId,
      entityType: 'project',
      entityId: id,
      action,
      before: {},
      after: {},
      occurredAt: now,
    });
    await offerStore.archiveProject({
      creatorId,
      projectId,
      now,
      audit: audit('project_archived', projectId),
    });
    await createProject('Replacement');
    await expect(
      offerStore.unarchiveProject({
        creatorId,
        projectId,
        now,
        audit: audit('project_unarchived', projectId),
      }),
    ).rejects.toMatchObject({ code: 'sandbox_limit' });

    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-sandbox-slot',
        subscriptionId: 'sub-sandbox-slot',
        tier: 'starter',
      }),
      now,
    });
    const restored = await offerStore.unarchiveProject({
      creatorId,
      projectId,
      now,
      audit: audit('project_unarchived', projectId),
    });
    expect(restored.status).toBe('sandbox');
  });

  it('derives service-level restriction from live order and restores in reverse', async () => {
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-three',
        subscriptionId: 'sub-drop',
        tier: 'builder',
        occurredAt: now,
      }),
      now,
    });
    const second = await createProject(
      'Second',
      new Date(now.getTime() + 1000),
    );
    const third = await createProject('Third', new Date(now.getTime() + 2000));
    const ids = [projectId, second.id, third.id];
    const serviceIds = [
      await addService(projectId, 'First service'),
      await addService(second.id, 'Second service'),
      await addService(third.id, 'Third service'),
    ];
    const promotedAt = [
      new Date(now.getTime() + 1000),
      new Date(now.getTime() + 2000),
      new Date(now.getTime() + 3000),
    ];
    for (const [index, id] of ids.entries()) {
      await planStore.promoteProject({
        creatorId,
        projectId: id,
        now: promotedAt[index]!,
        audit: promotionAudit(id, promotedAt[index]!),
      });
    }
    const droppedAt = new Date(now.getTime() + 10_000);
    const change = await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-one',
        subscriptionId: 'sub-drop',
        tier: 'starter',
        occurredAt: droppedAt,
      }),
      now: droppedAt,
    });
    expect(change.changed).toBe(true);
    expect(change.newlyRestricted.map((service) => service.id)).toEqual([
      serviceIds[2],
      serviceIds[1],
    ]);
    expect(change.newlyRestored).toEqual([]);

    const snapshot = await new PostgresServicePlanStore(pool).getSnapshot(
      creatorId,
      droppedAt,
    );
    expect(snapshot.plan?.tier).toBe('starter');
    const restricted = restrictedServiceIds(
      stateOf(snapshot.plan!, droppedAt),
      snapshot.projects,
      snapshot.services,
      droppedAt,
    );
    expect(restricted.has(serviceIds[0]!)).toBe(false);
    expect(restricted.has(serviceIds[1]!)).toBe(true);
    expect(restricted.has(serviceIds[2]!)).toBe(true);
    const audits = await pool.query<{
      action: string;
      entity_id: string;
    }>(
      `SELECT action, entity_id FROM audit_log
       WHERE creator_id = $1 AND entity_type = 'project_service'
       ORDER BY id`,
      [creatorId],
    );
    expect(audits.rows.map((row) => [row.action, row.entity_id])).toEqual([
      ['project_service_restricted', serviceIds[2]],
      ['project_service_restricted', serviceIds[1]],
    ]);

    const restoredAt = new Date(now.getTime() + 20_000);
    const restored = await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-three-again',
        subscriptionId: 'sub-drop',
        tier: 'builder',
        occurredAt: restoredAt,
      }),
      now: restoredAt,
    });
    expect(restored.newlyRestored.map((service) => service.id)).toEqual([
      serviceIds[1],
      serviceIds[2],
    ]);
    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'project'`,
    );
    expect(
      columns.rows.some((row) => /paid|slot|restrict/i.test(row.column_name)),
    ).toBe(false);
  });

  it('demotes a live project, frees live-service capacity, keeps configs and audits it', async () => {
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-demote',
        subscriptionId: 'sub-demote',
        tier: 'starter',
      }),
      now,
    });
    await addService(projectId, 'Lookup');
    await planStore.promoteProject({
      creatorId,
      projectId,
      now,
      audit: promotionAudit(projectId, now),
    });
    const liveConfig = {
      service_url: 'https://creator.example/use',
      payment_paths: ['provider_checkout' as const],
      checkout_url: 'https://creator.example/checkout',
      params: { tenant: 'acme' },
    };
    const sandboxConfig = {
      service_url: 'https://creator.example/sandbox',
      payment_paths: ['direct_sale' as const],
      checkout_url: null,
      params: { env: 'test' },
    };
    await offerStore.saveProjectConfig({
      creatorId,
      projectId,
      mode: 'live',
      config: liveConfig,
      now,
      audit: projectAuditFor(projectId, now),
    });
    await offerStore.saveProjectConfig({
      creatorId,
      projectId,
      mode: 'sandbox',
      config: sandboxConfig,
      now,
      audit: projectAuditFor(projectId, now),
    });
    const promoted = await planStore.getSnapshot(creatorId, now);
    expect(
      availableLiveServices(
        stateOf(promoted.plan!, now),
        promoted.projects,
        promoted.services,
        now,
      ),
    ).toBe(0);
    expect(
      orderedLiveServices(promoted.projects, promoted.services),
    ).toHaveLength(1);

    const demotedAt = new Date(now.getTime() + 1000);
    await expect(
      planStore.demoteProject({
        creatorId,
        projectId,
        now: demotedAt,
        audit: demotionAudit(projectId, demotedAt),
      }),
    ).resolves.toMatchObject({ id: projectId, status: 'sandbox' });

    const demoted = await planStore.getSnapshot(creatorId, demotedAt);
    expect(demoted.projects[0]).toMatchObject({
      status: 'sandbox',
      madeLiveAt: null,
    });
    expect(
      availableLiveServices(
        stateOf(demoted.plan!, demotedAt),
        demoted.projects,
        demoted.services,
        demotedAt,
      ),
    ).toBe(1);
    expect(orderedLiveServices(demoted.projects, demoted.services)).toEqual([]);

    const storedConfig = await pool.query<{ config: unknown }>(
      'SELECT config FROM project WHERE creator_id = $1 AND id = $2',
      [creatorId, projectId],
    );
    expect(storedConfig.rows[0]!.config).toMatchObject({
      live: liveConfig,
      sandbox: sandboxConfig,
    });

    const audits = await pool.query<{
      action: string;
      before_state: unknown;
      after_state: unknown;
    }>(
      `SELECT action, before_state, after_state FROM audit_log
       WHERE creator_id = $1 AND project_id = $2 AND action = 'project_demoted'`,
      [creatorId, projectId],
    );
    expect(audits.rows).toEqual([
      {
        action: 'project_demoted',
        before_state: { status: 'live' },
        after_state: { status: 'sandbox' },
      },
    ]);
  });

  it('refuses demotion when the sandbox project limit is full', async () => {
    await planStore.promoteProject({
      creatorId,
      projectId,
      now,
      audit: promotionAudit(projectId, now),
    });
    const sandbox = await createProject('Sandbox', new Date(now.getTime() + 1));
    await expect(
      planStore.demoteProject({
        creatorId,
        projectId,
        now,
        audit: demotionAudit(projectId, now),
      }),
    ).rejects.toMatchObject({ code: 'sandbox_limit', fixUrl: '/setup' });
    const stillLive = await pool.query(
      `SELECT 1 FROM project
       WHERE creator_id = $1 AND id = $2 AND status = 'live'`,
      [creatorId, projectId],
    );
    expect(stillLive.rowCount).toBe(1);
    const audits = await pool.query(
      `SELECT 1 FROM audit_log
       WHERE creator_id = $1 AND action = 'project_demoted'`,
      [creatorId],
    );
    expect(audits.rowCount).toBe(0);

    await offerStore.archiveProject({
      creatorId,
      projectId: sandbox.id,
      now,
      audit: {
        ...projectAuditFor(sandbox.id, now),
        action: 'project_archived',
      },
    });
    await expect(
      planStore.demoteProject({
        creatorId,
        projectId,
        now,
        audit: demotionAudit(projectId, now),
      }),
    ).resolves.toMatchObject({ id: projectId, status: 'sandbox' });
  });

  it('treats demoting a sandbox project as a no-op without an audit row', async () => {
    await expect(
      planStore.demoteProject({
        creatorId,
        projectId,
        now,
        audit: demotionAudit(projectId, now),
      }),
    ).resolves.toMatchObject({ id: projectId, status: 'sandbox' });
    const audits = await pool.query(
      `SELECT 1 FROM audit_log
       WHERE creator_id = $1 AND action = 'project_demoted'`,
      [creatorId],
    );
    expect(audits.rowCount).toBe(0);
  });

  it('deduplicates webhook event pairs and ignores stale subscription events', async () => {
    const event = subscriptionEvent({
      eventId: 'evt-dedupe',
      eventType: 'subscription.activated',
      subscriptionId: 'sub-new',
      tier: 'builder',
    });
    const first = await planStore.applySubscriptionEvent({ event, now });
    expect(first.changed).toBe(true);
    const duplicate = await planStore.applySubscriptionEvent({ event, now });
    expect(duplicate).toEqual({
      changed: false,
      newlyRestricted: [],
      newlyRestored: [],
    });
    const stale = await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-stale-cancel',
        eventType: 'subscription.canceled',
        kind: 'canceled',
        subscriptionId: 'sub-old',
        status: 'canceled',
        tier: 'builder',
      }),
      now: new Date(now.getTime() + 1000),
    });
    expect(stale.changed).toBe(false);
    const snapshot = await planStore.getSnapshot(creatorId, now);
    expect(snapshot.plan).toMatchObject({
      status: 'active',
      tier: 'builder',
      waffoOrderId: 'sub-new',
    });

    const renewedAt = new Date(now.getTime() + 1000);
    const renewedEnd = new Date('2027-01-01T00:00:00Z');
    const renewed = await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-renewed',
        eventType: 'subscription.renewed',
        kind: 'renew',
        subscriptionId: 'sub-new',
        tier: 'builder',
        occurredAt: renewedAt,
        currentPeriodEnd: renewedEnd,
      }),
      now: renewedAt,
    });
    expect(renewed.changed).toBe(true);
    const latePastDue = await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-late-past-due',
        eventType: 'subscription.past_due',
        kind: 'past_due',
        subscriptionId: 'sub-new',
        status: 'past_due',
        tier: 'builder',
        occurredAt: new Date(now.getTime() + 500),
        currentPeriodEnd: new Date('2026-12-01T00:00:00Z'),
        graceEndsAt: new Date('2026-12-08T00:00:00Z'),
      }),
      now: renewedAt,
    });
    expect(latePastDue.changed).toBe(false);
    const afterLatePastDue = await planStore.getSnapshot(creatorId, renewedAt);
    expect(afterLatePastDue.plan).toMatchObject({
      status: 'active',
      tier: 'builder',
      currentPeriodEnd: renewedEnd,
      graceEndsAt: null,
      lastEventId: 'evt-renewed',
    });

    const canceledAt = new Date(now.getTime() + 2000);
    const canceled = await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-canceled',
        eventType: 'subscription.canceled',
        kind: 'canceled',
        subscriptionId: 'sub-new',
        status: 'canceled',
        tier: 'builder',
        occurredAt: canceledAt,
      }),
      now: canceledAt,
    });
    expect(canceled.changed).toBe(true);
    const lateActivation = await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-late-activation',
        eventType: 'subscription.activated',
        kind: 'activate',
        subscriptionId: 'sub-new',
        tier: 'builder',
        occurredAt: new Date(now.getTime() + 1500),
      }),
      now: canceledAt,
    });
    expect(lateActivation.changed).toBe(false);
    const afterLateActivation = await planStore.getSnapshot(
      creatorId,
      canceledAt,
    );
    expect(afterLateActivation.plan).toMatchObject({
      status: 'canceled',
      tier: 'builder',
      waffoOrderId: 'sub-new',
      lastEventId: 'evt-canceled',
    });
  });

  it('ignores out-of-order extra-block webhook events', async () => {
    const firstAt = new Date(now.getTime());
    const renewAt = new Date(now.getTime() + 1000);
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-plan-studio',
        subscriptionId: 'sub-studio-ooo',
        tier: 'studio',
        occurredAt: firstAt,
      }),
      now: firstAt,
    });
    const first = await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-block-active',
        scope: 'extra_block',
        subscriptionId: 'ord-ooo',
        tier: 'studio',
        studioExtraBlocks: 1,
        occurredAt: firstAt,
      }),
      now: firstAt,
    });
    expect(first.changed).toBe(true);
    const renewed = await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-block-renewed',
        eventType: 'subscription.renewed',
        kind: 'renew',
        scope: 'extra_block',
        subscriptionId: 'ord-ooo',
        tier: 'studio',
        studioExtraBlocks: 1,
        occurredAt: renewAt,
      }),
      now: renewAt,
    });
    expect(renewed.changed).toBe(true);
    const latePastDue = await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-block-late-past-due',
        eventType: 'subscription.past_due',
        kind: 'past_due',
        scope: 'extra_block',
        subscriptionId: 'ord-ooo',
        status: 'past_due',
        tier: 'studio',
        studioExtraBlocks: 1,
        occurredAt: firstAt,
      }),
      now: renewAt,
    });
    expect(latePastDue.changed).toBe(false);
    const addon = await pool.query(
      `SELECT status, last_event_id FROM creator_service_plan_extra_block
       WHERE order_id = $1`,
      ['ord-ooo'],
    );
    expect(addon.rows[0]).toEqual({
      status: 'active',
      last_event_id: 'evt-block-renewed',
    });
    const snapshot = await planStore.getSnapshot(creatorId, renewAt);
    expect(snapshot.plan).toMatchObject({
      studioExtraBlocks: 1,
      lastEventId: 'evt-plan-studio',
    });
  });

  it('clears a pending Studio block target only after canceling orders leave', async () => {
    const base = new Date(now.getTime());
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-pending-plan',
        subscriptionId: 'sub-pending',
        tier: 'studio',
        occurredAt: base,
      }),
      now: base,
    });
    for (const [index, orderId] of [
      'ord-pending-1',
      'ord-pending-2',
    ].entries()) {
      const at = new Date(base.getTime() + index * 1000);
      await planStore.applySubscriptionEvent({
        event: subscriptionEvent({
          eventId: `evt-pending-block-${index}`,
          scope: 'extra_block',
          subscriptionId: orderId,
          tier: 'studio',
          studioExtraBlocks: 1,
          occurredAt: at,
        }),
        now: at,
      });
    }
    const pendingEffectiveAt = new Date(base.getTime() + 30 * 86_400_000);
    await planStore.savePendingChange({
      creatorId,
      pending: {
        tier: 'studio',
        studioExtraBlocks: 0,
        effectiveAt: pendingEffectiveAt,
      },
      now: base,
      audit: {
        actorType: 'creator_service',
        actorId: creatorId,
        entityType: 'service_plan',
        entityId: creatorId,
        action: 'service_plan_extra_block_cancel_scheduled',
        before: {},
        after: {},
        occurredAt: base,
      },
    });
    for (const [index, orderId] of [
      'ord-pending-1',
      'ord-pending-2',
    ].entries()) {
      const at = new Date(base.getTime() + (index + 1) * 1000);
      await planStore.applySubscriptionEvent({
        event: subscriptionEvent({
          eventId: `evt-pending-canceling-${index}`,
          eventType: 'subscription.canceling',
          kind: 'canceling',
          scope: 'extra_block',
          subscriptionId: orderId,
          tier: 'studio',
          studioExtraBlocks: 1,
          occurredAt: at,
        }),
        now: at,
      });
    }
    const afterCanceling = await planStore.getSnapshot(
      creatorId,
      new Date(base.getTime() + 2000),
    );
    expect(afterCanceling.plan).toMatchObject({
      studioExtraBlocks: 2,
      pendingStudioExtraBlocks: 0,
      pendingEffectiveAt,
    });
    const firstCanceledAt = new Date(base.getTime() + 3000);
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-pending-canceled-1',
        eventType: 'subscription.canceled',
        kind: 'canceled',
        scope: 'extra_block',
        subscriptionId: 'ord-pending-1',
        status: 'canceled',
        tier: 'studio',
        studioExtraBlocks: 1,
        occurredAt: firstCanceledAt,
      }),
      now: firstCanceledAt,
    });
    const afterFirstCanceled = await planStore.getSnapshot(
      creatorId,
      firstCanceledAt,
    );
    expect(afterFirstCanceled.plan).toMatchObject({
      studioExtraBlocks: 1,
      pendingStudioExtraBlocks: 0,
      pendingEffectiveAt,
    });
    const secondCanceledAt = new Date(base.getTime() + 4000);
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-pending-canceled-2',
        eventType: 'subscription.canceled',
        kind: 'canceled',
        scope: 'extra_block',
        subscriptionId: 'ord-pending-2',
        status: 'canceled',
        tier: 'studio',
        studioExtraBlocks: 1,
        occurredAt: secondCanceledAt,
      }),
      now: secondCanceledAt,
    });
    const afterSecondCanceled = await planStore.getSnapshot(
      creatorId,
      secondCanceledAt,
    );
    expect(afterSecondCanceled.plan).toMatchObject({
      studioExtraBlocks: 0,
      pendingStudioExtraBlocks: null,
      pendingEffectiveAt: null,
    });
  });

  it('tracks scheduled plan changes without granting access until plan_changed', async () => {
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-plan-started',
        subscriptionId: 'sub-plan-1',
        tier: 'builder',
      }),
      now,
    });
    const effectiveAt = new Date(now.getTime() + 20 * 86_400_000);
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-plan-scheduled',
        eventType: 'subscription.plan_change_scheduled',
        kind: 'plan_change_scheduled',
        subscriptionId: 'sub-plan-2',
        tier: 'starter',
        effectiveAt,
        occurredAt: new Date(now.getTime() + 1000),
      }),
      now: new Date(now.getTime() + 1000),
    });
    const scheduled = await planStore.getSnapshot(
      creatorId,
      new Date(now.getTime() + 1000),
    );
    expect(scheduled.plan).toMatchObject({
      tier: 'builder',
      studioExtraBlocks: 0,
      waffoOrderId: 'sub-plan-1',
      pendingTier: 'starter',
      pendingStudioExtraBlocks: 0,
      pendingEffectiveAt: effectiveAt,
    });
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-plan-failed',
        eventType: 'subscription.plan_change_failed',
        kind: 'plan_change_failed',
        subscriptionId: 'sub-plan-2',
        tier: 'starter',
        occurredAt: new Date(now.getTime() + 2000),
      }),
      now: new Date(now.getTime() + 2000),
    });
    const failed = await planStore.getSnapshot(
      creatorId,
      new Date(now.getTime() + 2000),
    );
    expect(failed.plan).toMatchObject({
      status: 'active',
      tier: 'builder',
      waffoOrderId: 'sub-plan-1',
      pendingTier: null,
      pendingEffectiveAt: null,
    });
  });

  it('preserves grace when a past-due subscription is canceled during the grace window', async () => {
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-grace-start',
        subscriptionId: 'sub-grace-cancel',
        tier: 'starter',
      }),
      now,
    });
    const graceEndsAt = new Date(now.getTime() + 7 * 86_400_000);
    const failedAt = new Date(now.getTime() + 1000);
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-grace-past-due',
        eventType: 'subscription.past_due',
        kind: 'past_due',
        subscriptionId: 'sub-grace-cancel',
        status: 'past_due',
        tier: 'starter',
        occurredAt: failedAt,
        graceEndsAt,
      }),
      now: failedAt,
    });
    const canceledAt = new Date(now.getTime() + 2000);
    const canceled = await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-grace-canceled',
        eventType: 'subscription.canceled',
        kind: 'canceled',
        subscriptionId: 'sub-grace-cancel',
        status: 'canceled',
        tier: 'starter',
        occurredAt: canceledAt,
        graceEndsAt: null,
      }),
      now: canceledAt,
    });
    expect(canceled.changed).toBe(true);
    const snapshot = await planStore.getSnapshot(creatorId, canceledAt);
    expect(snapshot.plan).toMatchObject({
      status: 'past_due',
      graceEndsAt,
    });
  });

  it('refuses concurrent promotions beyond live-service capacity', async () => {
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-cap',
        subscriptionId: 'sub-cap',
        tier: 'starter',
        occurredAt: now,
      }),
      now,
    });
    const second = await createProject('Second');
    await addService(projectId, 'First service');
    await addService(second.id, 'Second service');
    const results = await Promise.allSettled([
      planStore.promoteProject({
        creatorId,
        projectId,
        now,
        audit: promotionAudit(projectId, now),
      }),
      planStore.promoteProject({
        creatorId,
        projectId: second.id,
        now,
        audit: promotionAudit(second.id, now),
      }),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({
      code: 'over_live_slots',
      fixUrl: '/setup',
    });
    const live = await pool.query(
      `SELECT 1 FROM project WHERE creator_id = $1 AND status = 'live'`,
      [creatorId],
    );
    expect(live.rowCount).toBe(1);
  });
});
