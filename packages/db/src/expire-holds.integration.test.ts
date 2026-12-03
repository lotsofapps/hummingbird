import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sweepExpiredHolds } from './expire-holds.js';
import { PostgresLedger } from './ledger.js';
import { applyMigrations } from './migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const ledger = new PostgresLedger(pool);
const sweep = (now: Date, batchSize: number) =>
  sweepExpiredHolds({
    expireDue: (at, size) => ledger.expireDue(at, size),
    now,
    batchSize,
  });

async function createExpiredHold(expiresAt: Date): Promise<string> {
  const creator = await pool.query<{ id: string }>(
    'INSERT INTO creator DEFAULT VALUES RETURNING id',
  );
  const creatorId = creator.rows[0]!.id;
  const project = await pool.query<{ id: string }>(
    `INSERT INTO project (creator_id, name) VALUES ($1, 'Default') RETURNING id`,
    [creatorId],
  );
  const entitlement = await pool.query<{ id: string }>(
    `INSERT INTO entitlement (creator_id, project_id, quota, expires_at)
     VALUES ($1, $2, 100, now() + interval '1 day') RETURNING id`,
    [creatorId, project.rows[0]!.id],
  );
  const hold = await pool.query<{ id: string }>(
    `INSERT INTO budget_hold (creator_id, entitlement_id, units, expires_at, state)
     VALUES ($1, $2, 5, $3, 'open') RETURNING id`,
    [creatorId, entitlement.rows[0]!.id, expiresAt],
  );
  return hold.rows[0]!.id;
}

suite('expired-hold sweep', () => {
  beforeAll(async () => {
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE creator CASCADE');
  });

  afterAll(async () => {
    await pool.end();
  });

  it('releases holds across entitlements and continues past a partial batch', async () => {
    const now = new Date();
    const past = new Date(now.getTime() - 60_000);
    const holds = [
      await createExpiredHold(past),
      await createExpiredHold(past),
      await createExpiredHold(past),
    ];

    // Three entitlements, one hold each, two entitlements per transaction: the
    // second batch returns one row and the loop only stops on the empty third.
    await expect(sweep(now, 2)).resolves.toEqual({
      expired: 3,
      batches: 3,
      capped: false,
    });

    const states = await pool.query<{ id: string; state: string }>(
      'SELECT id, state FROM budget_hold WHERE id = ANY($1)',
      [holds],
    );
    const ordered = [...holds].sort((left, right) => left.localeCompare(right));
    expect(
      states.rows.sort((left, right) => left.id.localeCompare(right.id)),
    ).toEqual(ordered.map((id) => ({ id, state: 'released' })));
    const entries = await pool.query<{ hold_id: string }>(
      "SELECT hold_id FROM ledger_entry WHERE kind = 'expire' AND hold_id = ANY($1)",
      [holds],
    );
    expect(entries.rows.map((row) => row.hold_id).sort()).toEqual(ordered);
  });

  it('sweeps nothing on a repeated run', async () => {
    const now = new Date();
    await createExpiredHold(new Date(now.getTime() - 60_000));

    // The single-hold batch is partial, so the loop makes one more call.
    await expect(sweep(now, 100)).resolves.toEqual({
      expired: 1,
      batches: 2,
      capped: false,
    });
    await expect(sweep(now, 100)).resolves.toEqual({
      expired: 0,
      batches: 1,
      capped: false,
    });
  });

  it('releases each hold once when two sweeps run concurrently', async () => {
    const now = new Date();
    const past = new Date(now.getTime() - 60_000);
    const holds = [
      await createExpiredHold(past),
      await createExpiredHold(past),
      await createExpiredHold(past),
    ];

    const results = await Promise.all([sweep(now, 2), sweep(now, 2)]);
    expect(results.reduce((total, result) => total + result.expired, 0)).toBe(
      3,
    );
    const entries = await pool.query<{ hold_id: string }>(
      "SELECT hold_id FROM ledger_entry WHERE kind = 'expire' AND hold_id = ANY($1)",
      [holds],
    );
    expect(entries.rows.map((row) => row.hold_id).sort()).toEqual(
      [...holds].sort(),
    );
  });
});
