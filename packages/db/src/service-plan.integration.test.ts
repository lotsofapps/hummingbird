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
  effectivePlanStatus,
  restrictedProjectIds,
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

function promotionAudit(id: string, at: Date): ServicePlanAudit {
  return {
    actorType: 'creator_service',
    actorId: creatorId,
    entityType: 'project',
    entityId: id,
    action: 'project_promoted',
    before: { environment: 'sandbox' },
    after: { environment: 'live' },
    occurredAt: at,
    projectId: id,
  };
}

function subscriptionEvent(
  overrides: Partial<ServicePlanWebhookEvent>,
): ServicePlanWebhookEvent {
  return {
    eventId: 'evt-1',
    subscriptionId: 'sub-1',
    customerId: 'ctm-1',
    creatorId,
    status: 'active',
    paidLiveSlots: 1,
    occurredAt: now,
    currentPeriodEnd: new Date(now.getTime() + 30 * 86_400_000),
    graceEndsAt: null,
    ...overrides,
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
  it('stores the subscription on the creator account and no paid flag on projects', async () => {
    const change = await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-store-1',
        subscriptionId: 'sub-store-1',
        customerId: 'ctm-store-1',
        paidLiveSlots: 3,
      }),
      now,
    });
    expect(change.changed).toBe(true);

    const stored = await pool.query(
      `SELECT status, paid_live_slots, paddle_subscription_id, paddle_customer_id
       FROM creator_service_plan WHERE creator_id = $1`,
      [creatorId],
    );
    expect(stored.rows[0]).toEqual({
      status: 'active',
      paid_live_slots: 3,
      paddle_subscription_id: 'sub-store-1',
      paddle_customer_id: 'ctm-store-1',
    });

    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'project'`,
    );
    const names = columns.rows.map((row) => row.column_name);
    expect(names.some((name) => /paid|slot|restrict/i.test(name))).toBe(false);

    const snapshot = await planStore.getSnapshot(creatorId, now);
    expect(snapshot.plan?.paidLiveSlots).toBe(3);
    expect(snapshot.projects).toEqual([
      expect.objectContaining({ id: projectId, environment: 'sandbox' }),
    ]);
  });

  it('persists the grace end and restriction state across restart', async () => {
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-active',
        subscriptionId: 'sub-grace',
        paidLiveSlots: 1,
        occurredAt: now,
      }),
      now,
    });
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
        subscriptionId: 'sub-grace',
        status: 'past_due',
        paidLiveSlots: 1,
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
    expect(beforeEnd.plan?.graceEndsAt?.toISOString()).toBe(
      graceEndsAt.toISOString(),
    );
    expect(
      restrictedProjectIds(
        {
          status: effectivePlanStatus(beforeEnd.plan!, failedAt),
          paidLiveSlots: beforeEnd.plan!.paidLiveSlots,
          graceEndsAt: beforeEnd.plan!.graceEndsAt,
          launchGraceEndsAt: beforeEnd.plan!.launchGraceEndsAt,
        },
        beforeEnd.projects,
        failedAt,
      ).has(projectId),
    ).toBe(false);

    await restarted.sweep(graceEndsAt);

    const afterRestart = await new PostgresServicePlanStore(pool).getSnapshot(
      creatorId,
      graceEndsAt,
    );
    expect(afterRestart.plan).toMatchObject({ status: 'restricted' });
    expect(afterRestart.plan?.graceEndsAt?.toISOString()).toBe(
      graceEndsAt.toISOString(),
    );
    expect(
      restrictedProjectIds(
        {
          status: effectivePlanStatus(afterRestart.plan!, graceEndsAt),
          paidLiveSlots: afterRestart.plan!.paidLiveSlots,
          graceEndsAt: afterRestart.plan!.graceEndsAt,
          launchGraceEndsAt: afterRestart.plan!.launchGraceEndsAt,
        },
        afterRestart.projects,
        graceEndsAt,
      ).has(projectId),
    ).toBe(true);
    expect(afterRestart.projects[0]).toMatchObject({
      id: projectId,
      environment: 'live',
      stage: 'published',
    });
  });

  it('enforces the sandbox limit when unarchiving a sandbox project', async () => {
    const projectAudit = (action: string, id: string): OfferAudit => ({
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
      audit: projectAudit('project_archived', projectId),
    });
    await createProject('Replacement');
    await expect(
      offerStore.unarchiveProject({
        creatorId,
        projectId,
        now,
        audit: projectAudit('project_unarchived', projectId),
      }),
    ).rejects.toMatchObject({ code: 'sandbox_limit' });

    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-sandbox-slot',
        subscriptionId: 'sub-sandbox-slot',
        paidLiveSlots: 1,
      }),
      now,
    });
    const restored = await offerStore.unarchiveProject({
      creatorId,
      projectId,
      now,
      audit: projectAudit('project_unarchived', projectId),
    });
    expect(restored.stage).toBe('published');
  });

  it('derives slot-drop restriction from live order with no paid flag', async () => {
    await planStore.applySubscriptionEvent({
      event: subscriptionEvent({
        eventId: 'evt-three-slots',
        subscriptionId: 'sub-drop',
        paidLiveSlots: 3,
        occurredAt: now,
      }),
      now,
    });
    const second = await createProject(
      'Second',
      new Date(now.getTime() + 1000),
    );
    const third = await createProject('Third', new Date(now.getTime() + 2000));
    const promotedAt = [
      new Date(now.getTime() + 1000),
      new Date(now.getTime() + 2000),
      new Date(now.getTime() + 3000),
    ];
    const ids = [projectId, second.id, third.id];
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
        eventId: 'evt-one-slot',
        subscriptionId: 'sub-drop',
        paidLiveSlots: 1,
        occurredAt: droppedAt,
      }),
      now: droppedAt,
    });
    expect(change.changed).toBe(true);
    expect(change.newlyRestricted.map((project) => project.id)).toEqual([
      third.id,
      second.id,
    ]);
    expect(change.newlyRestored).toEqual([]);

    const snapshot = await new PostgresServicePlanStore(pool).getSnapshot(
      creatorId,
      droppedAt,
    );
    expect(snapshot.plan?.paidLiveSlots).toBe(1);
    expect(
      snapshot.projects.every((project) => project.environment === 'live'),
    ).toBe(true);
    const restricted = restrictedProjectIds(
      {
        status: effectivePlanStatus(snapshot.plan!, droppedAt),
        paidLiveSlots: snapshot.plan!.paidLiveSlots,
        graceEndsAt: snapshot.plan!.graceEndsAt,
        launchGraceEndsAt: snapshot.plan!.launchGraceEndsAt,
      },
      snapshot.projects,
      droppedAt,
    );
    expect(restricted.has(projectId)).toBe(false);
    expect(restricted.has(second.id)).toBe(true);
    expect(restricted.has(third.id)).toBe(true);
    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'project'`,
    );
    expect(
      columns.rows.some((row) => /paid|slot|restrict/i.test(row.column_name)),
    ).toBe(false);
  });
});
