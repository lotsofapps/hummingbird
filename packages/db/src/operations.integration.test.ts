import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyMigrations } from './migrate.js';
import { PostgresOperationPolicies } from './operations.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const policies = new PostgresOperationPolicies(pool);
let creatorId = '';
let projectId = '';
let firstPlanVersionId = '';
let secondPlanVersionId = '';
let firstEntitlementId = '';
let secondEntitlementId = '';
let unversionedEntitlementId = '';

suite('Postgres operation policies', () => {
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
    const first = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
        (creator_id, project_id, version, name, price_minor, currency, quota,
         quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400,
         '{"generate":3,"summarize":1}') RETURNING id`,
      [creatorId, projectId],
    );
    firstPlanVersionId = first.rows[0]!.id;
    const second = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
        (creator_id, project_id, version, name, price_minor, currency, quota,
         quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 2, 'starter', 900, 'USD', 25, 'credits', 86400,
         '{"generate":9}') RETURNING id`,
      [creatorId, projectId],
    );
    secondPlanVersionId = second.rows[0]!.id;
    firstEntitlementId = await insertEntitlement(firstPlanVersionId);
    secondEntitlementId = await insertEntitlement(secondPlanVersionId);
    unversionedEntitlementId = await insertEntitlement(null);
  });

  async function insertEntitlement(planVersionId: string | null) {
    const entitlement = await pool.query<{ id: string }>(
      `INSERT INTO entitlement
        (creator_id, project_id, quota, expires_at, plan_version_id, created_at)
       VALUES ($1, $2, 100, '2027-01-01T00:00:00Z', $3, now()) RETURNING id`,
      [creatorId, projectId, planVersionId],
    );
    return entitlement.rows[0]!.id;
  }

  afterAll(async () => {
    await pool.end();
  });

  it('returns the operation cost of the purchased plan version', async () => {
    expect(
      await policies.operationCost({
        creatorId,
        entitlementId: firstEntitlementId,
        operation: 'generate',
      }),
    ).toEqual({ status: 'priced', units: 3 });
    expect(
      await policies.operationCost({
        creatorId,
        entitlementId: firstEntitlementId,
        operation: 'summarize',
      }),
    ).toEqual({ status: 'priced', units: 1 });
    expect(
      await policies.operationCost({
        creatorId,
        entitlementId: firstEntitlementId,
        operation: 'unknown',
      }),
    ).toEqual({ status: 'unknown_operation' });
  });

  it('keeps each entitlement on the version it purchased', async () => {
    expect(
      await policies.operationCost({
        creatorId,
        entitlementId: secondEntitlementId,
        operation: 'generate',
      }),
    ).toEqual({ status: 'priced', units: 9 });
    expect(
      await policies.operationCost({
        creatorId,
        entitlementId: secondEntitlementId,
        operation: 'summarize',
      }),
    ).toEqual({ status: 'unknown_operation' });
  });

  it('reports a missing plan version and an unknown tenant apart', async () => {
    const missingPlan = await policies.operationCost({
      creatorId,
      entitlementId: unversionedEntitlementId,
      operation: 'generate',
    });
    expect(missingPlan).toEqual({ status: 'not_configured' });
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    expect(
      await policies.operationCost({
        creatorId: other.rows[0]!.id,
        entitlementId: firstEntitlementId,
        operation: 'generate',
      }),
    ).toBeNull();
  });
});
