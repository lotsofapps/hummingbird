import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createAesGcmEncryption,
  createCommerceUseCases,
  createPurchaseHandleSigner,
} from '@hummingbird/application/commerce';
import { createRunEventLog } from '@hummingbird/application/run-events';
import type { CreatorService } from '@hummingbird/providers/commerce';
import { PostgresCommerceStore } from './commerce.js';
import { PostgresConnectionStore } from './connections.js';
import { applyMigrations } from './migrate.js';
import { PostgresRunEvents } from './run-events.js';
import { purgeRunEvents } from './purge-run-events.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const store = new PostgresCommerceStore(pool);

suite('db run events integration', () => {
  let creatorId = '';

  beforeAll(async () => {
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE creator CASCADE');
    await pool.query('DELETE FROM run_event');
    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    creatorId = creator.rows[0]!.id;
    await pool.query(
      `INSERT INTO creator_service_plan (creator_id, status, tier, studio_extra_blocks)
       VALUES ($1, 'active', 'studio', 0)`,
      [creatorId],
    );
    const project = await pool.query<{ id: string }>(
      `INSERT INTO project
         (creator_id, name, environment, stage, made_live_at, config)
       VALUES ($1, 'Default', 'live', 'published', now(),
         '{"sandbox":{"service_url":null,"payment_path":null,"checkout_url":null,"params":{}},"live":{"service_url":"https://creator.example/api","payment_path":"provider_checkout","checkout_url":"https://creator.example/checkout","params":{}}}'::jsonb)
       RETURNING id`,
      [creatorId],
    );
    const projectId = project.rows[0]!.id;
    const connections = new PostgresConnectionStore(
      pool,
      createAesGcmEncryption('11'.repeat(32)),
    );
    const creatorConnectionId = await connections.provisionCreator({
      creatorId,
      projectId,
      endpointUrl: 'https://creator.example/api',
      bearerToken: 'creator-secret-fixture',
      actorId: 'operator-test',
    });
    const plan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
        (creator_id, project_id, version, name, price_minor, currency, quota,
         quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400,
         '{"call":3}')
       RETURNING id`,
      [creatorId, projectId],
    );
    const item = await pool.query<{ id: string }>(
      `INSERT INTO sellable_item
        (creator_id, project_id, slug, link_id, plan_version_id, provider,
         product_ref, endpoint_url, creator_connection_id,
         display_metadata, published_at, stage)
       VALUES ($1, $2, 'item-one', 'runEvent0001', $3, 'stripe', 'product-1',
         'https://creator.example/api', $4, '{"name":"Starter"}', now(),
         'published')
       RETURNING id`,
      [creatorId, projectId, plan.rows[0]!.id, creatorConnectionId],
    );
    await pool.query(
      `INSERT INTO provider_price_link
        (creator_id, sellable_item_id, plan_version_id, provider,
         provider_price_id, acknowledged_at, acknowledged_by)
       VALUES ($1, $2, $3, 'stripe', 'price_test', now(), 'creator-test')`,
      [creatorId, item.rows[0]!.id, plan.rows[0]!.id],
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  it('keeps one durable row per checkout step under the run id', async () => {
    const at = new Date();
    const creator: CreatorService = {
      reserve: async () => ({
        status: 'reserved',
        reservationId: 'reservation-1',
        expiresAt: new Date(at.getTime() + 3_600_000),
      }),
      confirm: async () => 'consumed',
      fetchMetadata: async () => ({
        product_ref: 'product-1',
        name: 'Starter',
        description: 'A starter plan',
        image_url: 'https://img.example/starter.png',
      }),
      probeEndpoint: async () => {},
    };
    const useCases = createCommerceUseCases({
      store,
      creator,
      handles: createPurchaseHandleSigner('v1', '22'.repeat(32)),
      encryption: createAesGcmEncryption('11'.repeat(32)),
      email: { send: async () => undefined },
      now: () => at,
      random: () => randomBytes(32).toString('base64url'),
    });

    const runEvents = new PostgresRunEvents(pool);
    const runId = `run-${randomUUID()}`;
    const run = createRunEventLog({
      runId,
      service: 'creator-api',
      write: () => undefined,
      port: runEvents,
    });

    const checkout = await useCases.checkout(
      {
        sellable_item_link_id: 'runEvent0001',
        idempotency_key: 'run-event-key',
      },
      run,
    );
    const checkoutNonce = new URL(checkout.checkout_url).searchParams.get(
      'checkout_key',
    );
    const noticed = await useCases.markPaidNotice({
      creatorId,
      orderId: checkout.order_id,
      actorId: creatorId,
      source: 'service',
      checkoutKey: checkoutNonce ?? undefined,
      amountMinor: 500,
      currency: 'USD',
    });
    expect(noticed.outcome).toBe('paid');
    await runEvents.flush();

    const rows = await pool.query<{
      run_id: string;
      service: string;
      event: string;
    }>('SELECT run_id, service, event FROM run_event ORDER BY id');

    // One row per checkout step, all under the same run, in the order the run
    // met them. The paid notice carries no run id and writes no run row.
    expect(rows.rows.map((row) => row.event)).toEqual([
      'checkout.started',
      'reservation.created',
      'checkout.handed_off',
    ]);
    expect(new Set(rows.rows.map((row) => row.run_id))).toEqual(
      new Set([runId]),
    );
    expect(new Set(rows.rows.map((row) => row.service))).toEqual(
      new Set(['creator-api']),
    );

    // The row joins to audit_log on the run id, and to the order it names.
    const joined = await pool.query<{ joined: number }>(
      `SELECT count(*)::int AS joined
         FROM run_event r
         JOIN audit_log a
           ON a.correlation_id = r.run_id
          AND a.entity_id = r.order_id::text
        WHERE r.run_id = $1`,
      [runId],
    );
    expect(joined.rows[0]!.joined).toBeGreaterThan(0);
  });

  it('purges only rows past the retention period', async () => {
    const now = new Date();
    const orderId = randomUUID();
    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    await pool.query(
      `INSERT INTO audit_log
        (creator_id, actor_type, actor_id, entity_type, entity_id, action,
         before_state, after_state, payload_hash, idempotency_key_hash,
         occurred_at)
       VALUES ($1, 'system', 'purge-test', 'order', $2, 'purge_test',
         '{}', '{}', $3, $3, now())`,
      [creator.rows[0]!.id, orderId, 'a'.repeat(64)],
    );
    const auditBefore = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM audit_log',
    );
    await pool.query(
      `INSERT INTO run_event (at, run_id, service, event)
       VALUES ($1, 'run-old', 'jobs', 'run.events.purged'),
              ($2, 'run-recent', 'jobs', 'run.events.purged')`,
      [
        new Date(now.getTime() - 401 * 86_400_000),
        new Date(now.getTime() - 399 * 86_400_000),
      ],
    );

    const purged = await purgeRunEvents(pool, { days: 400, now });

    expect(purged).toBe(1);
    const remaining = await pool.query<{ run_id: string }>(
      'SELECT run_id FROM run_event ORDER BY id',
    );
    expect(remaining.rows).toEqual([{ run_id: 'run-recent' }]);
    const auditAfter = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM audit_log',
    );
    expect(auditAfter.rows[0]!.count).toBe(auditBefore.rows[0]!.count);
  });
});
