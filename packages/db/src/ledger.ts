import { createHash, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type {
  AuditContext,
  HoldDenial,
  Ledger,
} from '@hummingbird/application';
import { LedgerError } from '@hummingbird/domain/errors';
import { oneRow } from './rows.js';

type IdempotencyResult<T> = { value: T; replayed: true };

class CommitError extends Error {
  constructor(readonly original: Error) {
    super(original.message);
  }
}

async function withTransaction<T>(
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
    if (error instanceof CommitError) {
      await client.query('COMMIT');
      throw error.original;
    }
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

async function appendAudit(
  client: PoolClient,
  audit: AuditContext,
  creatorId: string,
  entitlementId: string,
) {
  await client.query(
    `INSERT INTO audit_log
      (creator_id, entitlement_id, actor_type, actor_id, entity_type, entity_id,
       action, before_state, after_state, payload_hash, idempotency_key_hash,
       occurred_at, correlation_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      creatorId,
      entitlementId,
      audit.actorType,
      audit.actorId,
      audit.entityType,
      audit.entityId,
      audit.action,
      audit.before,
      audit.after,
      audit.payloadHash,
      audit.idempotencyKeyHash,
      audit.occurredAt,
      audit.correlationId ?? null,
    ],
  );
}

function expirationAudit(holdId: string, now: Date): AuditContext {
  const idempotencyKeyHash = createHash('sha256')
    .update(`expire:${holdId}`)
    .digest('hex');
  const payloadHash = createHash('sha256').update(holdId).digest('hex');
  return {
    action: 'expire',
    actorType: 'system',
    actorId: 'hold-expiry-sweeper',
    entityType: 'budget_hold',
    entityId: holdId,
    before: { state: 'open' },
    after: { state: 'released', reason: 'expired' },
    idempotencyKeyHash,
    payloadHash,
    occurredAt: now,
  };
}

async function appendExpirationAudits(
  client: PoolClient,
  creatorId: string,
  entitlementId: string,
  holdIds: readonly string[],
  now: Date,
): Promise<void> {
  for (const holdId of holdIds) {
    await appendAudit(
      client,
      expirationAudit(holdId, now),
      creatorId,
      entitlementId,
    );
  }
}

async function replay<T>(
  client: PoolClient,
  input: {
    creatorId: string;
    entitlementId: string;
    action: string;
    keyHash: string;
    payloadHash: string;
  },
): Promise<IdempotencyResult<T> | null> {
  const result = await client.query<{ payload_hash: string; response: T }>(
    `SELECT payload_hash, response FROM ledger_idempotency
     WHERE creator_id = $1 AND entitlement_id = $2 AND action = $3 AND key_hash = $4`,
    [input.creatorId, input.entitlementId, input.action, input.keyHash],
  );
  const saved = result.rows[0];
  if (!saved) return null;
  if (saved.payload_hash !== input.payloadHash)
    throw new LedgerError(
      'conflict',
      'idempotency key reused with different input',
    );
  return { value: saved.response, replayed: true };
}

async function saveResponse(
  client: PoolClient,
  input: {
    creatorId: string;
    entitlementId: string;
    action: string;
    keyHash: string;
    payloadHash: string;
    response: object;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO ledger_idempotency
      (creator_id, entitlement_id, action, key_hash, payload_hash, response)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      input.creatorId,
      input.entitlementId,
      input.action,
      input.keyHash,
      input.payloadHash,
      input.response,
    ],
  );
}

async function lockEntitlement(
  client: PoolClient,
  creatorId: string,
  entitlementId: string,
) {
  const result = await client.query<{
    quota: string;
    expires_at: Date;
    revoked_at: Date | null;
    access_secret_hash: string | null;
  }>(
    `SELECT quota, expires_at, revoked_at, access_secret_hash FROM entitlement
     WHERE creator_id = $1 AND id = $2 FOR UPDATE`,
    [creatorId, entitlementId],
  );
  const row = result.rows[0];
  if (!row) throw new LedgerError('not_found', 'entitlement not found');
  return {
    quota: Number(row.quota),
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    accessSecretHash: row.access_secret_hash,
  };
}

function secretsMatch(stored: string | null, presented: string): boolean {
  if (stored === null) return false;
  const expected = Buffer.from(stored, 'hex');
  const actual = Buffer.from(presented, 'hex');
  return (
    expected.length > 0 &&
    expected.length === actual.length &&
    timingSafeEqual(expected, actual)
  );
}

async function expireDueHolds(
  client: PoolClient,
  creatorId: string,
  entitlementId: string,
  now: Date,
  limit = 2_147_483_647,
): Promise<string[]> {
  if (limit <= 0) return [];
  const due = await client.query<{ id: string; units: string }>(
    `SELECT id, units FROM budget_hold
     WHERE creator_id = $1 AND entitlement_id = $2 AND state = 'open' AND expires_at <= $3
     ORDER BY expires_at LIMIT $4 FOR UPDATE`,
    [creatorId, entitlementId, now, limit],
  );
  const expiredIds: string[] = [];
  for (const hold of due.rows) {
    await client.query(
      `UPDATE budget_hold SET state = 'released' WHERE id = $1`,
      [hold.id],
    );
    await client.query(
      `INSERT INTO ledger_entry (creator_id, entitlement_id, hold_id, kind, units, created_at)
       VALUES ($1, $2, $3, 'expire', $4, $5)`,
      [creatorId, entitlementId, hold.id, hold.units, now],
    );
    expiredIds.push(hold.id);
  }
  return expiredIds;
}

async function remaining(
  client: PoolClient,
  creatorId: string,
  entitlementId: string,
  quota: number,
) {
  const result = await client.query<{ settled: string; held: string }>(
    `SELECT
       COALESCE((SELECT SUM(units) FROM ledger_entry WHERE creator_id = $1 AND entitlement_id = $2 AND kind = 'settle'), 0) AS settled,
       COALESCE((SELECT SUM(units) FROM budget_hold WHERE creator_id = $1 AND entitlement_id = $2 AND state = 'open'), 0) AS held`,
    [creatorId, entitlementId],
  );
  const held = Number(result.rows[0]?.held ?? 0);
  return {
    remaining: quota - Number(result.rows[0]?.settled ?? 0) - held,
    held,
  };
}

async function recordExpirations(
  client: PoolClient,
  creatorId: string,
  entitlementId: string,
  now: Date,
): Promise<void> {
  const expired = await expireDueHolds(client, creatorId, entitlementId, now);
  await appendExpirationAudits(client, creatorId, entitlementId, expired, now);
}

export class PostgresLedger implements Ledger {
  constructor(private readonly pool: Pool) {}

  async resolveEntitlementBySecret(input: {
    creatorId: string;
    accessSecretHash: string;
  }): Promise<string | null> {
    const result = await this.pool.query<{ id: string }>(
      `SELECT id FROM entitlement
       WHERE creator_id = $1 AND access_secret_hash = $2
       LIMIT 2`,
      [input.creatorId, input.accessSecretHash],
    );
    return result.rows.length === 1 ? oneRow(result.rows).id : null;
  }

  async expireDue(now = new Date(), batchSize = 100): Promise<number> {
    if (!Number.isSafeInteger(batchSize) || batchSize < 1)
      throw new RangeError('batchSize must be a positive safe integer');
    return withTransaction(this.pool, async (client) => {
      const due = await client.query<{
        creator_id: string;
        entitlement_id: string;
      }>(
        `SELECT DISTINCT creator_id, entitlement_id
         FROM budget_hold
         WHERE state = 'open' AND expires_at <= $1
         ORDER BY creator_id, entitlement_id
         LIMIT $2`,
        [now, batchSize],
      );
      let expiredCount = 0;
      for (const entitlement of due.rows) {
        if (expiredCount >= batchSize) break;
        await lockEntitlement(
          client,
          entitlement.creator_id,
          entitlement.entitlement_id,
        );
        const expired = await expireDueHolds(
          client,
          entitlement.creator_id,
          entitlement.entitlement_id,
          now,
          batchSize - expiredCount,
        );
        await appendExpirationAudits(
          client,
          entitlement.creator_id,
          entitlement.entitlement_id,
          expired,
          now,
        );
        expiredCount += expired.length;
      }
      return expiredCount;
    });
  }

  async hold(input: Parameters<Ledger['hold']>[0]) {
    return withTransaction(this.pool, async (client) => {
      const entitlement = await lockEntitlement(
        client,
        input.creatorId,
        input.entitlementId,
      );
      const previous = await replay<{
        decision: 'allowed' | 'denied';
        reason: HoldDenial | null;
        holdId: string | null;
        unitsHeld: number;
        remaining: number;
        expiresAt: string | null;
      }>(client, {
        creatorId: input.creatorId,
        entitlementId: input.entitlementId,
        action: 'authorize',
        keyHash: input.idempotencyKeyHash,
        payloadHash: input.payloadHash,
      });
      if (previous) {
        const value = previous.value;
        return {
          ...value,
          reason: value.reason ?? null,
          expiresAt: value.expiresAt ? new Date(value.expiresAt) : null,
        };
      }
      await recordExpirations(
        client,
        input.creatorId,
        input.entitlementId,
        input.now,
      );
      const totals = await remaining(
        client,
        input.creatorId,
        input.entitlementId,
        entitlement.quota,
      );
      const deny = async (
        reason: HoldDenial,
        options: { persist: boolean },
      ) => {
        const value = {
          decision: 'denied' as const,
          reason,
          holdId: null,
          unitsHeld: 0,
          remaining: totals.remaining,
          expiresAt: null,
        };
        // A credential or plan refusal is not a budget decision, so it keeps
        // no idempotency record: a retry after the client or the operator
        // fixes the cause is judged afresh instead of replaying the refusal.
        if (options.persist)
          await saveResponse(client, {
            creatorId: input.creatorId,
            entitlementId: input.entitlementId,
            action: 'authorize',
            keyHash: input.idempotencyKeyHash,
            payloadHash: input.payloadHash,
            response: value,
          });
        await appendAudit(
          client,
          {
            ...input.audit,
            entityType: 'entitlement',
            entityId: input.entitlementId,
            before: { remaining: totals.remaining, held: totals.held },
            after: {
              decision: value.decision,
              reason,
              remaining: totals.remaining,
              held: totals.held,
            },
          },
          input.creatorId,
          input.entitlementId,
        );
        return { ...value, expiresAt: null };
      };
      // AC-8: the stored hash is compared on every call, before the operation
      // cost is used, so a missing, mismatched or purged secret is always a
      // credential refusal even when the entitlement is misconfigured.
      if (!secretsMatch(entitlement.accessSecretHash, input.accessSecretHash))
        return deny('invalid_access_secret', { persist: false });
      if (entitlement.revokedAt) return deny('revoked', { persist: true });
      if (input.now >= entitlement.expiresAt)
        return deny('expired', { persist: true });
      if (input.cost.status === 'not_configured')
        return deny('not_configured', { persist: false });
      if (input.cost.status === 'unknown_operation')
        return deny('unknown_operation', { persist: false });
      const units = input.units;
      if (units > totals.remaining)
        return deny('insufficient_budget', { persist: true });
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO budget_hold (creator_id, entitlement_id, units, expires_at, state)
         VALUES ($1, $2, $3, $4, 'open') RETURNING id`,
        [input.creatorId, input.entitlementId, units, input.expiresAt],
      );
      const holdId = inserted.rows[0]?.id ?? null;
      if (!holdId) throw new Error('failed to create hold');
      await client.query(
        `INSERT INTO ledger_entry (creator_id, entitlement_id, hold_id, kind, units, created_at)
         VALUES ($1, $2, $3, 'hold', $4, $5)`,
        [input.creatorId, input.entitlementId, holdId, units, input.now],
      );
      const value = {
        decision: 'allowed' as const,
        reason: null,
        holdId,
        unitsHeld: units,
        remaining: totals.remaining - units,
        expiresAt: input.expiresAt.toISOString(),
      };
      await saveResponse(client, {
        creatorId: input.creatorId,
        entitlementId: input.entitlementId,
        action: 'authorize',
        keyHash: input.idempotencyKeyHash,
        payloadHash: input.payloadHash,
        response: value,
      });
      await appendAudit(
        client,
        {
          ...input.audit,
          entityType: 'budget_hold',
          entityId: holdId,
          before: { remaining: totals.remaining, held: totals.held },
          after: {
            decision: value.decision,
            remaining: value.remaining,
            held: totals.held + value.unitsHeld,
          },
        },
        input.creatorId,
        input.entitlementId,
      );
      return { ...value, expiresAt: input.expiresAt };
    });
  }

  async revokeEntitlement(input: Parameters<Ledger['revokeEntitlement']>[0]) {
    return withTransaction(this.pool, async (client) => {
      const result = await client.query<{
        creator_id: string;
        revoked_at: Date | null;
        access_secret_hash: string | null;
        access_secret_ciphertext: string | null;
      }>(
        `SELECT creator_id, revoked_at, access_secret_hash,
                access_secret_ciphertext
         FROM entitlement
         WHERE id = $1 FOR UPDATE`,
        [input.entitlementId],
      );
      const row = result.rows[0];
      if (!row) throw new LedgerError('not_found', 'entitlement not found');
      if (row.revoked_at)
        return { creatorId: row.creator_id, revokedAt: row.revoked_at };
      await client.query(
        `UPDATE entitlement
         SET revoked_at = $2, access_secret_hash = NULL,
             access_secret_ciphertext = NULL
         WHERE id = $1`,
        [input.entitlementId, input.now],
      );
      await appendAudit(
        client,
        {
          ...input.audit,
          before: {
            revoked: false,
            secret_purged:
              row.access_secret_hash === null &&
              row.access_secret_ciphertext === null,
          },
          after: { revoked: true, secret_purged: true },
        },
        row.creator_id,
        input.entitlementId,
      );
      return { creatorId: row.creator_id, revokedAt: input.now };
    });
  }

  async settle(input: Parameters<Ledger['settle']>[0]) {
    return withTransaction(this.pool, async (client) => {
      const identity = await client.query<{ entitlement_id: string }>(
        `SELECT entitlement_id FROM budget_hold WHERE id = $1 AND creator_id = $2`,
        [input.holdId, input.creatorId],
      );
      const entitlementId = identity.rows[0]?.entitlement_id;
      if (!entitlementId) throw new LedgerError('not_found', 'hold not found');
      const entitlement = await lockEntitlement(
        client,
        input.creatorId,
        entitlementId,
      );
      const holdResult = await client.query<{
        entitlement_id: string;
        units: string;
        state: 'open' | 'settled' | 'released';
        expires_at: Date;
      }>(
        `SELECT entitlement_id, units, state, expires_at FROM budget_hold
         WHERE id = $1 AND creator_id = $2 FOR UPDATE`,
        [input.holdId, input.creatorId],
      );
      const hold = holdResult.rows[0];
      if (!hold) throw new LedgerError('not_found', 'hold not found');
      const previous = await replay<{
        settled: number;
        unitsReturned: number;
        remaining: number;
      }>(client, {
        creatorId: input.creatorId,
        entitlementId,
        action: 'settle',
        keyHash: input.idempotencyKeyHash,
        payloadHash: input.payloadHash,
      });
      if (previous) return previous.value;
      const expired = await expireDueHolds(
        client,
        input.creatorId,
        entitlementId,
        input.now,
      );
      await appendExpirationAudits(
        client,
        input.creatorId,
        entitlementId,
        expired,
        input.now,
      );
      if (expired.includes(input.holdId))
        throw new CommitError(new LedgerError('conflict', 'hold has expired'));
      if (hold.state !== 'open' || input.now >= hold.expires_at)
        throw new LedgerError('conflict', 'hold is not open');
      if (
        !Number.isSafeInteger(input.actualUnits) ||
        input.actualUnits <= 0 ||
        input.actualUnits > Number(hold.units)
      ) {
        throw new LedgerError(
          'conflict',
          'actual_units exceeds held units or is invalid',
        );
      }
      await client.query(
        `UPDATE budget_hold SET state = 'settled' WHERE id = $1`,
        [input.holdId],
      );
      await client.query(
        `INSERT INTO ledger_entry (creator_id, entitlement_id, hold_id, kind, units, created_at)
         VALUES ($1, $2, $3, 'settle', $4, $5)`,
        [
          input.creatorId,
          entitlementId,
          input.holdId,
          input.actualUnits,
          input.now,
        ],
      );
      const returned = Number(hold.units) - input.actualUnits;
      if (returned > 0) {
        await client.query(
          `INSERT INTO ledger_entry (creator_id, entitlement_id, hold_id, kind, units, created_at)
           VALUES ($1, $2, $3, 'release', $4, $5)`,
          [input.creatorId, entitlementId, input.holdId, returned, input.now],
        );
      }
      const totals = await remaining(
        client,
        input.creatorId,
        entitlementId,
        entitlement.quota,
      );
      const value = {
        settled: input.actualUnits,
        unitsReturned: returned,
        remaining: totals.remaining,
      };
      await saveResponse(client, {
        creatorId: input.creatorId,
        entitlementId,
        action: 'settle',
        keyHash: input.idempotencyKeyHash,
        payloadHash: input.payloadHash,
        response: value,
      });
      await appendAudit(
        client,
        {
          ...input.audit,
          before: { state: hold.state, units: Number(hold.units) },
          entityType: 'budget_hold',
          entityId: input.holdId,
          after: {
            state: 'settled',
            units: input.actualUnits,
            unitsReturned: returned,
          },
        },
        input.creatorId,
        entitlementId,
      );
      return value;
    });
  }

  async release(input: Parameters<Ledger['release']>[0]) {
    return withTransaction(this.pool, async (client) => {
      const identity = await client.query<{ entitlement_id: string }>(
        `SELECT entitlement_id FROM budget_hold WHERE id = $1 AND creator_id = $2`,
        [input.holdId, input.creatorId],
      );
      const entitlementId = identity.rows[0]?.entitlement_id;
      if (!entitlementId) throw new LedgerError('not_found', 'hold not found');
      const entitlement = await lockEntitlement(
        client,
        input.creatorId,
        entitlementId,
      );
      const holdResult = await client.query<{
        entitlement_id: string;
        units: string;
        state: 'open' | 'settled' | 'released';
      }>(
        `SELECT entitlement_id, units, state FROM budget_hold WHERE id = $1 AND creator_id = $2 FOR UPDATE`,
        [input.holdId, input.creatorId],
      );
      const hold = holdResult.rows[0];
      if (!hold) throw new LedgerError('not_found', 'hold not found');
      const previous = await replay<{ released: boolean; remaining: number }>(
        client,
        {
          creatorId: input.creatorId,
          entitlementId,
          action: 'release',
          keyHash: input.idempotencyKeyHash,
          payloadHash: input.payloadHash,
        },
      );
      if (previous) return previous.value;
      const expired = await expireDueHolds(
        client,
        input.creatorId,
        entitlementId,
        input.now,
      );
      await appendExpirationAudits(
        client,
        input.creatorId,
        entitlementId,
        expired,
        input.now,
      );
      if (expired.includes(input.holdId))
        throw new CommitError(new LedgerError('conflict', 'hold has expired'));
      if (hold.state !== 'open')
        throw new LedgerError('conflict', 'hold is not open');
      await client.query(
        `UPDATE budget_hold SET state = 'released' WHERE id = $1`,
        [input.holdId],
      );
      await client.query(
        `INSERT INTO ledger_entry (creator_id, entitlement_id, hold_id, kind, units, created_at)
         VALUES ($1, $2, $3, 'release', $4, $5)`,
        [input.creatorId, entitlementId, input.holdId, hold.units, input.now],
      );
      const totals = await remaining(
        client,
        input.creatorId,
        entitlementId,
        entitlement.quota,
      );
      const value = { released: true, remaining: totals.remaining };
      await saveResponse(client, {
        creatorId: input.creatorId,
        entitlementId,
        action: 'release',
        keyHash: input.idempotencyKeyHash,
        payloadHash: input.payloadHash,
        response: value,
      });
      await appendAudit(
        client,
        {
          ...input.audit,
          before: { state: hold.state, units: Number(hold.units) },
          after: { state: 'released', units: Number(hold.units) },
        },
        input.creatorId,
        entitlementId,
      );
      return value;
    });
  }

  async balance(input: Parameters<Ledger['balance']>[0]) {
    return withTransaction(this.pool, async (client) => {
      const entitlement = await client.query<{
        quota: string;
        expires_at: Date;
        revoked_at: Date | null;
      }>(
        `SELECT quota, expires_at, revoked_at FROM entitlement
         WHERE creator_id = $1 AND id = $2
           AND ($3::uuid IS NULL OR project_id = $3)
         FOR UPDATE`,
        [input.creatorId, input.entitlementId, input.projectId ?? null],
      );
      const row = entitlement.rows[0];
      if (!row) throw new LedgerError('not_found', 'entitlement not found');
      const quota = Number(row.quota);
      await recordExpirations(
        client,
        input.creatorId,
        input.entitlementId,
        input.now,
      );
      const totals = await remaining(
        client,
        input.creatorId,
        input.entitlementId,
        quota,
      );
      return {
        ...totals,
        state: row.revoked_at
          ? ('revoked' as const)
          : input.now >= row.expires_at
            ? ('expired' as const)
            : totals.remaining === 0
              ? ('exhausted' as const)
              : ('active' as const),
      };
    });
  }
}
