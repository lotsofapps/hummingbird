import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AuditContext } from '@hummingbird/application';
import { PostgresLedger } from './ledger.js';
import { applyMigrations } from './migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const ledger = new PostgresLedger(pool);
let creatorId = '';
let entitlementId = '';
let projectId = '';
const ACCESS_SECRET = 'ledger-secret';
const ACCESS_SECRET_HASH = createHash('sha256')
  .update(ACCESS_SECRET)
  .digest('hex');

function audit(
  action: AuditContext['action'],
  key: string,
  payload: string,
  actorType: AuditContext['actorType'] = 'creator_service',
): AuditContext {
  return {
    action,
    actorType,
    actorId:
      actorType === 'operator' ? 'operator-test' : 'creator-service-test',
    entityType: action === 'authorize' ? 'entitlement' : 'budget_hold',
    entityId:
      action === 'authorize'
        ? entitlementId
        : '00000000-0000-4000-8000-000000000000',
    before: {},
    after: {},
    idempotencyKeyHash: createHash('sha256').update(key).digest('hex'),
    payloadHash: createHash('sha256').update(payload).digest('hex'),
    occurredAt: new Date(),
  };
}

async function createEntitlement(quota: number): Promise<void> {
  const creator = await pool.query<{ id: string }>(
    'INSERT INTO creator DEFAULT VALUES RETURNING id',
  );
  creatorId = creator.rows[0]!.id;
  const project = await pool.query<{ id: string }>(
    `INSERT INTO project (creator_id, name) VALUES ($1, 'Default') RETURNING id`,
    [creatorId],
  );
  projectId = project.rows[0]!.id;
  const entitlement = await pool.query<{ id: string }>(
    `INSERT INTO entitlement
       (creator_id, project_id, quota, expires_at, access_secret_hash,
        access_secret_ciphertext)
     VALUES ($1, $2, $3, now() + interval '1 day', $4, $5) RETURNING id`,
    [
      creatorId,
      project.rows[0]!.id,
      quota,
      ACCESS_SECRET_HASH,
      'cipher:ledger-secret',
    ],
  );
  entitlementId = entitlement.rows[0]!.id;
}

suite('Postgres ledger', () => {
  beforeAll(async () => {
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE creator CASCADE');
    await createEntitlement(100);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('does not overspend under 100 concurrent two-unit authorizations', async () => {
    const now = new Date();
    const outcomes = await Promise.all(
      Array.from({ length: 100 }, (_, index) => {
        const idempotencyKeyHash = createHash('sha256')
          .update(`authorize-${index}`)
          .digest('hex');
        const payloadHash = createHash('sha256')
          .update(`payload-${index}`)
          .digest('hex');
        return ledger.hold({
          accessSecretHash: ACCESS_SECRET_HASH,
          creatorId,
          entitlementId,
          operation: 'call',
          units: 2,
          cost: { status: 'priced', units: 2 },
          idempotencyKeyHash,
          payloadHash,
          now,
          expiresAt: new Date(now.getTime() + 5 * 60_000),
          audit: audit('authorize', idempotencyKeyHash, payloadHash),
        });
      }),
    );
    expect(
      outcomes.filter((outcome) => outcome.decision === 'allowed'),
    ).toHaveLength(50);
    expect(
      outcomes.reduce((total, outcome) => total + outcome.unitsHeld, 0),
    ).toBe(100);
  });

  it('allows exactly the budget boundary and denies the next unit', async () => {
    await pool.query('UPDATE entitlement SET quota = 99 WHERE id = $1', [
      entitlementId,
    ]);
    const now = new Date();
    const outcomes = await Promise.all(
      Array.from({ length: 100 }, (_, index) => {
        const key = createHash('sha256').update(`unit-${index}`).digest('hex');
        return ledger.hold({
          accessSecretHash: ACCESS_SECRET_HASH,
          creatorId,
          entitlementId,
          operation: 'call',
          units: 1,
          cost: { status: 'priced', units: 1 },
          idempotencyKeyHash: key,
          payloadHash: key,
          now,
          expiresAt: new Date(now.getTime() + 5 * 60_000),
          audit: audit('authorize', key, key),
        });
      }),
    );
    expect(
      outcomes.filter((outcome) => outcome.decision === 'allowed'),
    ).toHaveLength(99);
    expect(
      outcomes.filter((outcome) => outcome.decision === 'denied'),
    ).toHaveLength(1);
  });

  it('allows an exact one-unit request and denies a two-unit request', async () => {
    await pool.query('UPDATE entitlement SET quota = 1 WHERE id = $1', [
      entitlementId,
    ]);
    const now = new Date();
    const denied = await ledger.hold({
      accessSecretHash: ACCESS_SECRET_HASH,
      creatorId,
      entitlementId,
      operation: 'call',
      units: 2,
      cost: { status: 'priced', units: 2 },
      idempotencyKeyHash: createHash('sha256')
        .update('two-units')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('two-units-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: audit('authorize', 'two-units', 'two-units-payload'),
    });
    expect(denied).toMatchObject({
      decision: 'denied',
      holdId: null,
      remaining: 1,
    });
    const allowed = await ledger.hold({
      accessSecretHash: ACCESS_SECRET_HASH,
      creatorId,
      entitlementId,
      operation: 'call',
      units: 1,
      cost: { status: 'priced', units: 1 },
      idempotencyKeyHash: createHash('sha256').update('one-unit').digest('hex'),
      payloadHash: createHash('sha256')
        .update('one-unit-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: audit('authorize', 'one-unit', 'one-unit-payload'),
    });
    expect(allowed).toMatchObject({
      decision: 'allowed',
      unitsHeld: 1,
      remaining: 0,
    });
  });

  it('denies authorization for expired and revoked entitlements', async () => {
    const now = new Date();
    await pool.query('UPDATE entitlement SET expires_at = $2 WHERE id = $1', [
      entitlementId,
      new Date(now.getTime() - 1000),
    ]);
    await expect(
      ledger.hold({
        accessSecretHash: ACCESS_SECRET_HASH,
        creatorId,
        entitlementId,
        operation: 'call',
        units: 1,
        cost: { status: 'priced', units: 1 },
        idempotencyKeyHash: createHash('sha256')
          .update('expired-key')
          .digest('hex'),
        payloadHash: createHash('sha256')
          .update('expired-payload')
          .digest('hex'),
        now,
        expiresAt: new Date(now.getTime() + 5 * 60_000),
        audit: audit('authorize', 'expired-key', 'expired-payload'),
      }),
    ).resolves.toMatchObject({
      decision: 'denied',
      holdId: null,
      remaining: 100,
    });

    await createEntitlement(100);
    await pool.query('UPDATE entitlement SET revoked_at = $2 WHERE id = $1', [
      entitlementId,
      now,
    ]);
    await expect(
      ledger.hold({
        accessSecretHash: ACCESS_SECRET_HASH,
        creatorId,
        entitlementId,
        operation: 'call',
        units: 1,
        cost: { status: 'priced', units: 1 },
        idempotencyKeyHash: createHash('sha256')
          .update('revoked-key')
          .digest('hex'),
        payloadHash: createHash('sha256')
          .update('revoked-payload')
          .digest('hex'),
        now,
        expiresAt: new Date(now.getTime() + 5 * 60_000),
        audit: audit('authorize', 'revoked-key', 'revoked-payload'),
      }),
    ).resolves.toMatchObject({
      decision: 'denied',
      holdId: null,
      remaining: 100,
    });
    const holds = await pool.query(
      "SELECT count(*)::int AS count FROM budget_hold WHERE state = 'open'",
    );
    expect(holds.rows[0]?.count).toBe(0);
  });

  it('denies an authorize whose access secret does not match', async () => {
    const now = new Date();
    const denied = await ledger.hold({
      creatorId,
      entitlementId,
      accessSecretHash: createHash('sha256').update('wrong').digest('hex'),
      operation: 'call',
      units: 1,
      cost: { status: 'priced', units: 1 },
      idempotencyKeyHash: createHash('sha256')
        .update('wrong-secret-key')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('wrong-secret-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: audit('authorize', 'wrong-secret-key', 'wrong-secret-payload'),
    });
    expect(denied).toMatchObject({ decision: 'denied', holdId: null });
  });

  it('refuses a mismatched secret before it reports a missing plan', async () => {
    const now = new Date();
    const attempt = (
      accessSecret: string,
      cost: Parameters<PostgresLedger['hold']>[0]['cost'],
      key: string,
    ) =>
      ledger.hold({
        creatorId,
        entitlementId,
        accessSecretHash: createHash('sha256')
          .update(accessSecret)
          .digest('hex'),
        operation: 'call',
        units: 1,
        cost,
        idempotencyKeyHash: createHash('sha256').update(key).digest('hex'),
        payloadHash: createHash('sha256')
          .update(`payload-${key}`)
          .digest('hex'),
        now,
        expiresAt: new Date(now.getTime() + 5 * 60_000),
        audit: audit('authorize', key, `payload-${key}`),
      });

    // The entitlement in this fixture has no plan version. A wrong secret must
    // still read as a credential failure, not as a plan problem.
    await expect(
      attempt('wrong', { status: 'not_configured' }, 'mismatch-key'),
    ).resolves.toMatchObject({
      decision: 'denied',
      reason: 'invalid_access_secret',
    });
    await expect(
      attempt(ACCESS_SECRET, { status: 'not_configured' }, 'mismatch-key'),
    ).resolves.toMatchObject({ decision: 'denied', reason: 'not_configured' });

    // A refusal keeps no idempotency record, so the same key works once the
    // caller presents the right secret.
    await expect(
      attempt(ACCESS_SECRET, { status: 'priced', units: 1 }, 'mismatch-key'),
    ).resolves.toMatchObject({ decision: 'allowed', unitsHeld: 1 });

    const holds = await pool.query(
      "SELECT count(*)::int AS count FROM budget_hold WHERE state = 'open'",
    );
    expect(holds.rows[0]?.count).toBe(1);
    const audited = await pool.query<{ after_state: Record<string, unknown> }>(
      "SELECT after_state FROM audit_log WHERE action = 'authorize'",
    );
    const outcomes = audited.rows.map((row) =>
      String(row.after_state.reason ?? row.after_state.decision),
    );
    expect(outcomes.sort()).toEqual([
      'allowed',
      'invalid_access_secret',
      'not_configured',
    ]);
  });

  it('refuses to replay a stored decision when the payload differs', async () => {
    const now = new Date();
    const idempotencyKeyHash = createHash('sha256')
      .update('replay-key')
      .digest('hex');
    const allowed = await ledger.hold({
      creatorId,
      entitlementId,
      accessSecretHash: ACCESS_SECRET_HASH,
      operation: 'call',
      units: 1,
      cost: { status: 'priced', units: 1 },
      idempotencyKeyHash,
      payloadHash: createHash('sha256')
        .update('replay-payload-matching')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: audit('authorize', 'replay-key', 'replay-payload-matching'),
    });
    expect(allowed.decision).toBe('allowed');

    await expect(
      ledger.hold({
        creatorId,
        entitlementId,
        accessSecretHash: createHash('sha256').update('wrong').digest('hex'),
        operation: 'call',
        units: 1,
        cost: { status: 'priced', units: 1 },
        idempotencyKeyHash,
        payloadHash: createHash('sha256')
          .update('replay-payload-wrong')
          .digest('hex'),
        now,
        expiresAt: new Date(now.getTime() + 5 * 60_000),
        audit: audit('authorize', 'replay-key', 'replay-payload-wrong'),
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    const holds = await pool.query(
      "SELECT count(*)::int AS count FROM budget_hold WHERE state = 'open'",
    );
    expect(holds.rows[0]?.count).toBe(1);
  });

  it('revokes an entitlement, purges the secret and leaves open holds settlable', async () => {
    const now = new Date();
    const hold = await ledger.hold({
      creatorId,
      entitlementId,
      accessSecretHash: ACCESS_SECRET_HASH,
      operation: 'call',
      units: 4,
      cost: { status: 'priced', units: 4 },
      idempotencyKeyHash: createHash('sha256')
        .update('pre-revoke-key')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('pre-revoke-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: audit('authorize', 'pre-revoke-key', 'pre-revoke-payload'),
    });
    expect(hold.decision).toBe('allowed');

    const revoked = await ledger.revokeEntitlement({
      entitlementId,
      now,
      audit: audit('revoke', 'revoke-key', 'revoke-payload', 'operator'),
    });
    expect(revoked).toEqual({ creatorId, revokedAt: now });

    expect(
      await ledger.resolveEntitlementBySecret({
        creatorId,
        accessSecretHash: ACCESS_SECRET_HASH,
      }),
    ).toBeNull();
    const stored = await pool.query<{
      revoked_at: Date | null;
      access_secret_hash: string | null;
      access_secret_ciphertext: string | null;
    }>(
      `SELECT revoked_at, access_secret_hash, access_secret_ciphertext
       FROM entitlement WHERE id = $1`,
      [entitlementId],
    );
    expect(stored.rows[0]?.revoked_at).toEqual(now);
    expect(stored.rows[0]?.access_secret_hash).toBeNull();
    expect(stored.rows[0]?.access_secret_ciphertext).toBeNull();
    expect(
      await ledger.resolveEntitlementBySecret({
        creatorId,
        accessSecretHash: ACCESS_SECRET_HASH,
      }),
    ).toBeNull();

    const denied = await ledger.hold({
      creatorId,
      entitlementId,
      accessSecretHash: ACCESS_SECRET_HASH,
      operation: 'call',
      units: 1,
      cost: { status: 'priced', units: 1 },
      idempotencyKeyHash: createHash('sha256')
        .update('post-revoke-key')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('post-revoke-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: audit('authorize', 'post-revoke-key', 'post-revoke-payload'),
    });
    expect(denied).toMatchObject({ decision: 'denied', holdId: null });

    const settled = await ledger.settle({
      creatorId,
      holdId: hold.holdId!,
      actualUnits: 3,
      idempotencyKeyHash: createHash('sha256')
        .update('settle-key')
        .digest('hex'),
      payloadHash: createHash('sha256').update('settle-payload').digest('hex'),
      now,
      audit: audit('settle', 'settle-key', 'settle-payload'),
    });
    expect(settled).toMatchObject({ settled: 3, unitsReturned: 1 });

    const audited = await pool.query<{
      actor_type: string;
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
    }>(
      `SELECT actor_type, before_state, after_state FROM audit_log
       WHERE action = 'revoke' AND entitlement_id = $1`,
      [entitlementId],
    );
    expect(audited.rows).toEqual([
      {
        actor_type: 'operator',
        before_state: { revoked: false, secret_purged: false },
        after_state: { revoked: true, secret_purged: true },
      },
    ]);
  });

  it('releases a hold authorized before revocation and returns its units', async () => {
    const now = new Date();
    const hold = await ledger.hold({
      creatorId,
      entitlementId,
      accessSecretHash: ACCESS_SECRET_HASH,
      operation: 'call',
      units: 10,
      cost: { status: 'priced', units: 10 },
      idempotencyKeyHash: createHash('sha256')
        .update('pre-revoke-release-key')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('pre-revoke-release-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: audit(
        'authorize',
        'pre-revoke-release-key',
        'pre-revoke-release-payload',
      ),
    });
    expect(hold.decision).toBe('allowed');

    await ledger.revokeEntitlement({
      entitlementId,
      now,
      audit: audit(
        'revoke',
        'revoke-release-key',
        'revoke-release-payload',
        'operator',
      ),
    });

    const released = await ledger.release({
      creatorId,
      holdId: hold.holdId!,
      idempotencyKeyHash: createHash('sha256')
        .update('pre-revoke-release')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('pre-revoke-release-body')
        .digest('hex'),
      now,
      audit: audit('release', 'pre-revoke-release', 'pre-revoke-release-body'),
    });
    expect(released).toEqual({ released: true, remaining: 100 });

    const entries = await pool.query<{ kind: string; units: string }>(
      `SELECT kind, units FROM ledger_entry WHERE hold_id = $1`,
      [hold.holdId],
    );
    expect(entries.rows).toEqual([
      { kind: 'hold', units: '10' },
      { kind: 'release', units: '10' },
    ]);

    const balance = await ledger.balance({ creatorId, entitlementId, now });
    expect(balance).toMatchObject({
      remaining: 100,
      held: 0,
      state: 'revoked',
    });
  });

  it('treats a repeated revoke as a no-op', async () => {
    const now = new Date();
    await ledger.revokeEntitlement({
      entitlementId,
      now,
      audit: audit('revoke', 'revoke-a', 'revoke-a-payload', 'operator'),
    });
    const again = await ledger.revokeEntitlement({
      entitlementId,
      now: new Date(now.getTime() + 1000),
      audit: audit('revoke', 'revoke-b', 'revoke-b-payload', 'operator'),
    });
    expect(again.revokedAt).toEqual(now);
    const rows = await pool.query(
      "SELECT count(*)::int AS count FROM audit_log WHERE action = 'revoke'",
    );
    expect(rows.rows[0]?.count).toBe(1);
  });

  it('replays authorization without creating a second hold', async () => {
    const now = new Date();
    const input: Parameters<PostgresLedger['hold']>[0] = {
      creatorId,
      entitlementId,
      accessSecretHash: ACCESS_SECRET_HASH,
      operation: 'call',
      units: 10,
      cost: { status: 'priced', units: 10 },
      idempotencyKeyHash: createHash('sha256').update('same-key').digest('hex'),
      payloadHash: createHash('sha256').update('same-payload').digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: audit('authorize', 'same-key', 'same-payload'),
    };
    const first = await ledger.hold(input);
    const retry = await ledger.hold(input);
    expect(retry.holdId).toBe(first.holdId);
    const count = await pool.query(
      "SELECT count(*)::int AS count FROM ledger_entry WHERE kind = 'hold'",
    );
    expect(count.rows[0]?.count).toBe(1);
  });

  it('replays settle five times without deducting twice', async () => {
    const now = new Date();
    const hold = await ledger.hold({
      accessSecretHash: ACCESS_SECRET_HASH,
      creatorId,
      entitlementId,
      operation: 'call',
      units: 10,
      cost: { status: 'priced', units: 10 },
      idempotencyKeyHash: createHash('sha256')
        .update('retry-auth')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('retry-auth-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: audit('authorize', 'retry-auth', 'retry-auth-payload'),
    });
    const input = {
      creatorId,
      holdId: hold.holdId!,
      actualUnits: 6,
      idempotencyKeyHash: createHash('sha256')
        .update('retry-settle')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('retry-settle-payload')
        .digest('hex'),
      now,
      audit: audit('settle', 'retry-settle', 'retry-settle-payload'),
    };
    const first = await ledger.settle(input);
    for (let retry = 0; retry < 5; retry++)
      expect(await ledger.settle(input)).toEqual(first);
    const settlements = await pool.query(
      "SELECT count(*)::int AS count FROM ledger_entry WHERE hold_id = $1 AND kind = 'settle'",
      [hold.holdId],
    );
    expect(settlements.rows[0]?.count).toBe(1);
  });

  it('settles partial usage and replays the result', async () => {
    const now = new Date();
    const hold = await ledger.hold({
      accessSecretHash: ACCESS_SECRET_HASH,
      creatorId,
      entitlementId,
      operation: 'call',
      units: 10,
      cost: { status: 'priced', units: 10 },
      idempotencyKeyHash: createHash('sha256')
        .update('auth-partial')
        .digest('hex'),
      payloadHash: createHash('sha256').update('auth-payload').digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: audit('authorize', 'auth-partial', 'auth-payload'),
    });
    const settleInput = {
      creatorId,
      holdId: hold.holdId!,
      actualUnits: 6,
      idempotencyKeyHash: createHash('sha256')
        .update('settle-partial')
        .digest('hex'),
      payloadHash: createHash('sha256').update('settle-payload').digest('hex'),
      now,
      audit: audit('settle', 'settle-partial', 'settle-payload'),
    };
    expect(await ledger.settle(settleInput)).toEqual({
      settled: 6,
      unitsReturned: 4,
      remaining: 94,
    });
    expect(await ledger.settle(settleInput)).toEqual({
      settled: 6,
      unitsReturned: 4,
      remaining: 94,
    });
    const entries = await pool.query<{ kind: string; units: string }>(
      'SELECT kind, units FROM ledger_entry WHERE hold_id = $1 ORDER BY id',
      [hold.holdId],
    );
    expect(entries.rows.map((row) => [row.kind, Number(row.units)])).toEqual([
      ['hold', 10],
      ['settle', 6],
      ['release', 4],
    ]);
  });

  it('releases a hold and returns the full amount once', async () => {
    const now = new Date();
    const hold = await ledger.hold({
      accessSecretHash: ACCESS_SECRET_HASH,
      creatorId,
      entitlementId,
      operation: 'call',
      units: 10,
      cost: { status: 'priced', units: 10 },
      idempotencyKeyHash: createHash('sha256')
        .update('release-auth')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('release-auth-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: audit('authorize', 'release-auth', 'release-auth-payload'),
    });
    const input = {
      creatorId,
      holdId: hold.holdId!,
      idempotencyKeyHash: createHash('sha256')
        .update('release-key')
        .digest('hex'),
      payloadHash: createHash('sha256').update('release-payload').digest('hex'),
      now,
      audit: audit('release', 'release-key', 'release-payload'),
    };
    const first = await ledger.release(input);
    expect(first).toEqual({ released: true, remaining: 100 });
    expect(await ledger.release(input)).toEqual(first);
    const entries = await pool.query(
      "SELECT count(*)::int AS count FROM ledger_entry WHERE hold_id = $1 AND kind = 'release'",
      [hold.holdId],
    );
    expect(entries.rows[0]?.count).toBe(1);
  });

  it('sweeps expired holds without a later entitlement request', async () => {
    const now = new Date();
    const hold = await ledger.hold({
      accessSecretHash: ACCESS_SECRET_HASH,
      creatorId,
      entitlementId,
      operation: 'call',
      units: 10,
      cost: { status: 'priced', units: 10 },
      idempotencyKeyHash: createHash('sha256')
        .update('sweep-auth')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('sweep-auth-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 1000),
      audit: audit('authorize', 'sweep-auth', 'sweep-auth-payload'),
    });
    const expiredAt = new Date(now.getTime() + 2000);
    expect(await ledger.expireDue(expiredAt)).toBe(1);
    const state = await pool.query<{ kind: string; state: string }>(
      `SELECT entry.kind, hold.state
       FROM ledger_entry AS entry
       JOIN budget_hold AS hold ON hold.id = entry.hold_id
       WHERE entry.hold_id = $1 AND entry.kind = 'expire'`,
      [hold.holdId],
    );
    expect(state.rows).toEqual([{ kind: 'expire', state: 'released' }]);
    expect(await ledger.expireDue(expiredAt)).toBe(0);
  });

  it('serializes concurrent expiry and settlement without deadlock', async () => {
    const now = new Date();
    const first = await ledger.hold({
      accessSecretHash: ACCESS_SECRET_HASH,
      creatorId,
      entitlementId,
      operation: 'call',
      units: 10,
      cost: { status: 'priced', units: 10 },
      idempotencyKeyHash: createHash('sha256')
        .update('race-first')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('race-first-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 1000),
      audit: audit('authorize', 'race-first', 'race-first-payload'),
    });
    const second = await ledger.hold({
      accessSecretHash: ACCESS_SECRET_HASH,
      creatorId,
      entitlementId,
      operation: 'call',
      units: 10,
      cost: { status: 'priced', units: 10 },
      idempotencyKeyHash: createHash('sha256')
        .update('race-second')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('race-second-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 2000),
      audit: audit('authorize', 'race-second', 'race-second-payload'),
    });
    const expiredAt = new Date(now.getTime() + 3000);
    const results = await Promise.allSettled([
      ledger.expireDue(expiredAt),
      ledger.settle({
        creatorId,
        holdId: second.holdId!,
        actualUnits: 5,
        idempotencyKeyHash: createHash('sha256')
          .update('race-settle')
          .digest('hex'),
        payloadHash: createHash('sha256')
          .update('race-settle-payload')
          .digest('hex'),
        now: expiredAt,
        audit: audit('settle', 'race-settle', 'race-settle-payload'),
      }),
    ]);
    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1);
    const expired = await pool.query<{ hold_id: string; kind: string }>(
      "SELECT hold_id, kind FROM ledger_entry WHERE kind IN ('expire', 'settle') ORDER BY hold_id",
    );
    expect(expired.rows.filter((row) => row.hold_id === first.holdId)).toEqual([
      { hold_id: first.holdId, kind: 'expire' },
    ]);
    expect(expired.rows.filter((row) => row.hold_id === second.holdId)).toEqual(
      [{ hold_id: second.holdId, kind: 'expire' }],
    );
  });

  it('expires a hold on a late release attempt and keeps the expiry', async () => {
    const now = new Date();
    const hold = await ledger.hold({
      accessSecretHash: ACCESS_SECRET_HASH,
      creatorId,
      entitlementId,
      operation: 'call',
      units: 10,
      cost: { status: 'priced', units: 10 },
      idempotencyKeyHash: createHash('sha256')
        .update('auth-expire')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('auth-expire-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 1000),
      audit: audit('authorize', 'auth-expire', 'auth-expire-payload'),
    });
    const expiredAt = new Date(now.getTime() + 2000);
    await expect(
      ledger.release({
        creatorId,
        holdId: hold.holdId!,
        idempotencyKeyHash: createHash('sha256')
          .update('late-release')
          .digest('hex'),
        payloadHash: createHash('sha256')
          .update('late-release-payload')
          .digest('hex'),
        now: expiredAt,
        audit: audit('release', 'late-release', 'late-release-payload'),
      }),
    ).rejects.toThrow(/expired/);
    const result = await pool.query<{ kind: string; state: string }>(
      `SELECT entry.kind, hold.state
       FROM ledger_entry AS entry
       JOIN budget_hold AS hold ON hold.id = entry.hold_id
       WHERE entry.hold_id = $1 AND entry.kind = 'expire'`,
      [hold.holdId],
    );
    expect(result.rows).toEqual([{ kind: 'expire', state: 'released' }]);
    const balance = await ledger.balance({
      creatorId,
      entitlementId,
      now: expiredAt,
    });
    expect(balance).toMatchObject({ remaining: 100, held: 0 });
  });

  it('refuses a balance read whose entitlement belongs to another project', async () => {
    const other = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name) VALUES ($1, 'Other') RETURNING id`,
      [creatorId],
    );
    const now = new Date();
    await expect(
      ledger.balance({
        creatorId,
        entitlementId,
        projectId: other.rows[0]!.id,
        now,
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      ledger.balance({ creatorId, entitlementId, projectId, now }),
    ).resolves.toMatchObject({ remaining: 100, held: 0 });
  });

  it('expires a hold on a late settle attempt and keeps the expiry', async () => {
    const now = new Date();
    const hold = await ledger.hold({
      accessSecretHash: ACCESS_SECRET_HASH,
      creatorId,
      entitlementId,
      operation: 'call',
      units: 10,
      cost: { status: 'priced', units: 10 },
      idempotencyKeyHash: createHash('sha256')
        .update('auth-late-settle')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('auth-late-settle-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 1000),
      audit: audit('authorize', 'auth-late-settle', 'auth-late-settle-payload'),
    });
    const expiredAt = new Date(now.getTime() + 2000);
    await expect(
      ledger.settle({
        creatorId,
        holdId: hold.holdId!,
        actualUnits: 5,
        idempotencyKeyHash: createHash('sha256')
          .update('late-settle')
          .digest('hex'),
        payloadHash: createHash('sha256')
          .update('late-settle-payload')
          .digest('hex'),
        now: expiredAt,
        audit: audit('settle', 'late-settle', 'late-settle-payload'),
      }),
    ).rejects.toThrow(/expired/);
    const result = await pool.query<{ kind: string; state: string }>(
      `SELECT entry.kind, hold.state
       FROM ledger_entry AS entry
       JOIN budget_hold AS hold ON hold.id = entry.hold_id
       WHERE entry.hold_id = $1 AND entry.kind = 'expire'`,
      [hold.holdId],
    );
    expect(result.rows).toEqual([{ kind: 'expire', state: 'released' }]);
  });

  it('holds the requested units rather than the plan cost', async () => {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 120_000);
    const result = await ledger.hold({
      creatorId,
      entitlementId,
      accessSecretHash: ACCESS_SECRET_HASH,
      operation: 'call',
      cost: { status: 'priced', units: 3 },
      units: 5,
      idempotencyKeyHash: createHash('sha256')
        .update('block-units-key')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('block-units-payload')
        .digest('hex'),
      now,
      expiresAt,
      audit: audit('authorize', 'block-units-key', 'block-units-payload'),
    });
    expect(result).toMatchObject({
      decision: 'allowed',
      unitsHeld: 5,
      remaining: 95,
      expiresAt,
    });
  });

  it('rolls back ledger state when the audit insert fails', async () => {
    const now = new Date();
    await expect(
      ledger.hold({
        accessSecretHash: ACCESS_SECRET_HASH,
        creatorId,
        entitlementId,
        operation: 'call',
        units: 10,
        cost: { status: 'priced', units: 10 },
        idempotencyKeyHash: createHash('sha256')
          .update('audit-failure')
          .digest('hex'),
        payloadHash: createHash('sha256').update('audit-payload').digest('hex'),
        now,
        expiresAt: new Date(now.getTime() + 5 * 60_000),
        audit: {
          ...audit('authorize', 'audit-failure', 'audit-payload'),
          idempotencyKeyHash: 'bad-key-hash',
        },
      }),
    ).rejects.toThrow();
    const count = await pool.query(
      "SELECT count(*)::int AS count FROM ledger_entry WHERE kind = 'hold'",
    );
    expect(count.rows[0]?.count).toBe(0);
  });

  it('rejects deletes from the append-only audit log', async () => {
    const now = new Date();
    await ledger.hold({
      accessSecretHash: ACCESS_SECRET_HASH,
      creatorId,
      entitlementId,
      operation: 'call',
      units: 1,
      cost: { status: 'priced', units: 1 },
      idempotencyKeyHash: createHash('sha256')
        .update('audit-delete-key')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('audit-delete-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: audit('authorize', 'audit-delete-key', 'audit-delete-payload'),
    });
    await expect(pool.query('DELETE FROM audit_log')).rejects.toThrow(
      /append-only/,
    );
  });

  it('records audit actor and state values and rejects mutation', async () => {
    const now = new Date();
    const hold = await ledger.hold({
      accessSecretHash: ACCESS_SECRET_HASH,
      creatorId,
      entitlementId,
      operation: 'call',
      units: 10,
      cost: { status: 'priced', units: 10 },
      idempotencyKeyHash: createHash('sha256')
        .update('audit-key')
        .digest('hex'),
      payloadHash: createHash('sha256').update('audit-payload').digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: {
        ...audit('authorize', 'audit-key', 'audit-payload'),
        actorType: 'creator_service',
        actorId: creatorId,
        entityType: 'entitlement',
        entityId: entitlementId,
        before: { remaining: 100 },
        after: { remaining: 90 },
      },
    });
    await ledger.settle({
      creatorId,
      holdId: hold.holdId!,
      actualUnits: 6,
      idempotencyKeyHash: createHash('sha256')
        .update('audit-settle')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('audit-settle-payload')
        .digest('hex'),
      now,
      audit: {
        ...audit('settle', 'audit-settle', 'audit-settle-payload'),
        actorType: 'creator_service',
        actorId: creatorId,
        entityType: 'budget_hold',
        entityId: hold.holdId!,
        before: { state: 'open', units: 10 },
        after: { state: 'settled', units: 6, unitsReturned: 4 },
      },
    });
    const result = await pool.query<{
      actor_type: string;
      entity_id: string;
      before_state: object;
      after_state: object;
    }>(
      `SELECT actor_type, entity_id, before_state, after_state
       FROM audit_log WHERE action = 'settle'`,
    );
    expect(result.rows).toEqual([
      {
        actor_type: 'creator_service',
        entity_id: hold.holdId,
        before_state: { state: 'open', units: 10 },
        after_state: { state: 'settled', units: 6, unitsReturned: 4 },
      },
    ]);
    await expect(
      pool.query(
        "UPDATE audit_log SET action = 'changed' WHERE action = 'settle'",
      ),
    ).rejects.toThrow(/append-only/);
  });

  it('rejects mutation of ledger entries', async () => {
    const now = new Date();
    const hold = await ledger.hold({
      accessSecretHash: ACCESS_SECRET_HASH,
      creatorId,
      entitlementId,
      operation: 'call',
      units: 1,
      cost: { status: 'priced', units: 1 },
      idempotencyKeyHash: createHash('sha256')
        .update('ledger-append-only-key')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('ledger-append-only-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: audit(
        'authorize',
        'ledger-append-only-key',
        'ledger-append-only-payload',
      ),
    });
    await expect(
      pool.query('UPDATE ledger_entry SET units = 2 WHERE hold_id = $1', [
        hold.holdId,
      ]),
    ).rejects.toThrow(/append-only/);
    await expect(
      pool.query('DELETE FROM ledger_entry WHERE hold_id = $1', [hold.holdId]),
    ).rejects.toThrow(/append-only/);
    const entries = await pool.query(
      'SELECT kind, units FROM ledger_entry WHERE hold_id = $1',
      [hold.holdId],
    );
    expect(entries.rows).toEqual([{ kind: 'hold', units: '1' }]);
  });

  it('rejects another creator using a hold without changing the ledger', async () => {
    const now = new Date();
    const hold = await ledger.hold({
      accessSecretHash: ACCESS_SECRET_HASH,
      creatorId,
      entitlementId,
      operation: 'call',
      units: 10,
      cost: { status: 'priced', units: 10 },
      idempotencyKeyHash: createHash('sha256')
        .update('tenant-auth')
        .digest('hex'),
      payloadHash: createHash('sha256')
        .update('tenant-auth-payload')
        .digest('hex'),
      now,
      expiresAt: new Date(now.getTime() + 5 * 60_000),
      audit: audit('authorize', 'tenant-auth', 'tenant-auth-payload'),
    });
    const otherCreator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const otherCreatorId = otherCreator.rows[0]!.id;
    const settleKey = createHash('sha256')
      .update('tenant-settle')
      .digest('hex');
    await expect(
      ledger.settle({
        creatorId: otherCreatorId,
        holdId: hold.holdId!,
        actualUnits: 1,
        idempotencyKeyHash: settleKey,
        payloadHash: createHash('sha256')
          .update('tenant-settle-payload')
          .digest('hex'),
        now,
        audit: audit('settle', 'tenant-settle', 'tenant-settle-payload'),
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      ledger.release({
        creatorId: otherCreatorId,
        holdId: hold.holdId!,
        idempotencyKeyHash: createHash('sha256')
          .update('tenant-release')
          .digest('hex'),
        payloadHash: createHash('sha256')
          .update('tenant-release-payload')
          .digest('hex'),
        now,
        audit: audit('release', 'tenant-release', 'tenant-release-payload'),
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
    const entries = await pool.query(
      'SELECT kind, units FROM ledger_entry WHERE hold_id = $1 ORDER BY id',
      [hold.holdId],
    );
    expect(entries.rows).toEqual([{ kind: 'hold', units: '10' }]);
  });
});
