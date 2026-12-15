import { createHash, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createLedgerUseCases } from '@hummingbird/application';
import { PostgresLedger } from './ledger.js';
import { applyMigrations } from './migrate.js';
import { PostgresOperationPolicies } from './operations.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const useCases = createLedgerUseCases(
  new PostgresLedger(pool),
  new PostgresOperationPolicies(pool),
);

const ACCESS_SECRET = 'buyer-secret';
const ACCESS_SECRET_HASH = createHash('sha256')
  .update(ACCESS_SECRET)
  .digest('hex');
let creatorId = '';
let projectId = '';
let configuredEntitlementId = '';
let unversionedEntitlementId = '';

suite('usage authorize refusals', () => {
  beforeAll(async () => {
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE creator CASCADE');
    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    creatorId = creator.rows[0]!.id;
    const project = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name) VALUES ($1, 'Default') RETURNING id`,
      [creatorId],
    );
    projectId = project.rows[0]!.id;
    const plan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
        (creator_id, project_id, version, name, price_minor, currency, quota,
         quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400,
         '{"generate":3,"summarize":1}') RETURNING id`,
      [creatorId, projectId],
    );
    configuredEntitlementId = await insertEntitlement(plan.rows[0]!.id);
    unversionedEntitlementId = await insertEntitlement(null);
  });

  async function insertEntitlement(planVersionId: string | null) {
    const entitlement = await pool.query<{ id: string }>(
      `INSERT INTO entitlement
        (creator_id, project_id, quota, expires_at, plan_version_id, access_secret_hash)
       VALUES ($1, $2, 100, now() + interval '1 day', $3, $4) RETURNING id`,
      [creatorId, projectId, planVersionId, ACCESS_SECRET_HASH],
    );
    return entitlement.rows[0]!.id;
  }

  function authorize(
    entitlementId: string,
    accessSecret: string,
    operation = 'generate',
    idempotencyKey = randomUUID(),
  ) {
    return useCases.authorize(
      { creatorId },
      {
        entitlement_id: entitlementId,
        access_secret: accessSecret,
        operation,
        idempotency_key: idempotencyKey,
      },
    );
  }

  afterAll(async () => {
    await pool.end();
  });

  it('authorizes an operation priced by the purchased plan', async () => {
    await expect(
      authorize(configuredEntitlementId, ACCESS_SECRET),
    ).resolves.toMatchObject({
      decision: 'allowed',
      unitsHeld: 3,
      reason: null,
    });
    const holds = await pool.query(
      "SELECT count(*)::int AS count FROM budget_hold WHERE state = 'open'",
    );
    expect(holds.rows[0]?.count).toBe(1);
  });

  it('refuses a wrong access secret as a credential failure', async () => {
    await expect(
      authorize(configuredEntitlementId, 'wrong-secret'),
    ).rejects.toMatchObject({
      code: 'forbidden',
      message: 'invalid access secret',
    });
    const holds = await pool.query(
      'SELECT count(*)::int AS count FROM budget_hold',
    );
    expect(holds.rows[0]?.count).toBe(0);
    const audited = await pool.query<{ after_state: Record<string, unknown> }>(
      `SELECT after_state FROM audit_log
       WHERE action = 'authorize' AND entitlement_id = $1`,
      [configuredEntitlementId],
    );
    expect(audited.rows).toHaveLength(1);
    expect(audited.rows[0]?.after_state).toMatchObject({
      decision: 'denied',
      reason: 'invalid_access_secret',
    });
  });

  it('reports a plan without a version as an operator misconfiguration', async () => {
    await expect(
      authorize(unversionedEntitlementId, ACCESS_SECRET),
    ).rejects.toMatchObject({
      code: 'misconfigured',
      message: 'entitlement is not configured for usage',
    });
  });

  it('keeps the two causes apart: the secret outranks the plan', async () => {
    await expect(
      authorize(unversionedEntitlementId, 'wrong-secret'),
    ).rejects.toMatchObject({
      code: 'forbidden',
      message: 'invalid access secret',
    });
  });

  it('rejects an operation the plan does not price', async () => {
    await expect(
      authorize(configuredEntitlementId, ACCESS_SECRET, 'export'),
    ).rejects.toMatchObject({
      code: 'forbidden',
      message: 'unknown operation',
    });
    const holds = await pool.query(
      'SELECT count(*)::int AS count FROM budget_hold',
    );
    expect(holds.rows[0]?.count).toBe(0);
  });

  it('resolves the entitlement from the access secret alone', async () => {
    await pool.query('DELETE FROM entitlement WHERE id = $1', [
      unversionedEntitlementId,
    ]);
    await expect(
      useCases.authorize(
        { creatorId },
        {
          access_secret: ACCESS_SECRET,
          operation: 'generate',
          idempotency_key: randomUUID(),
        },
      ),
    ).resolves.toMatchObject({
      decision: 'allowed',
      unitsHeld: 3,
      reason: null,
    });
  });

  it('refuses a secret that matches no entitlement and refuses an ambiguous one', async () => {
    await expect(
      useCases.authorize(
        { creatorId },
        {
          access_secret: 'wrong-secret',
          operation: 'generate',
          idempotency_key: randomUUID(),
        },
      ),
    ).rejects.toMatchObject({
      code: 'forbidden',
      message: 'invalid access secret',
    });
    // Two entitlements share the hash in this fixture; fail closed.
    await expect(
      useCases.authorize(
        { creatorId },
        {
          access_secret: ACCESS_SECRET,
          operation: 'generate',
          idempotency_key: randomUUID(),
        },
      ),
    ).rejects.toMatchObject({
      code: 'forbidden',
      message: 'invalid access secret',
    });
  });

  it('does not burn the idempotency key on a refusal', async () => {
    const key = randomUUID();
    await expect(
      authorize(configuredEntitlementId, 'wrong-secret', 'generate', key),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      authorize(configuredEntitlementId, ACCESS_SECRET, 'generate', key),
    ).resolves.toMatchObject({ decision: 'allowed' });
  });
});
