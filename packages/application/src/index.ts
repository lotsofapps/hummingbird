import { createHash } from 'node:crypto';
import type {
  HoldRequest,
  ReleaseRequest,
  SettleRequest,
} from '@hummingbird/contracts';
import { LedgerError } from '@hummingbird/domain/errors';
import type { RunLog } from '@hummingbird/observability';
import { noRunLog } from '@hummingbird/observability';

export type TrustedCreator = { creatorId: string };
export type OperationCost =
  | { status: 'priced'; units: number }
  | { status: 'unknown_operation' }
  | { status: 'not_configured' };
export type OperationPolicyReader = {
  operationCost(input: {
    creatorId: string;
    entitlementId: string;
    operation: string;
  }): Promise<OperationCost | null>;
};

export type HoldDenial =
  | 'invalid_access_secret'
  | 'revoked'
  | 'expired'
  | 'insufficient_budget'
  | 'unknown_operation'
  | 'not_configured';

export type AuditContext = {
  action: 'authorize' | 'settle' | 'release' | 'expire' | 'revoke';
  actorType: 'creator_service' | 'system' | 'operator';
  actorId: string;
  entityType: 'entitlement' | 'budget_hold';
  entityId: string;
  before: object;
  after: object;
  idempotencyKeyHash: string;
  payloadHash: string;
  occurredAt: Date;
  /** The caller's run id, so the audit row joins the run log line. */
  correlationId?: string | null;
};

export type Ledger = {
  /** Resolve the one entitlement for a presented access secret hash. */
  resolveEntitlementBySecret(input: {
    creatorId: string;
    accessSecretHash: string;
  }): Promise<string | null>;
  hold(input: {
    creatorId: string;
    entitlementId: string;
    accessSecretHash: string;
    operation: string;
    /** The plan check for the operation: priced, unknown, or unconfigured. */
    cost: OperationCost;
    /** The block of units to hold. */
    units: number;
    idempotencyKeyHash: string;
    payloadHash: string;
    now: Date;
    expiresAt: Date;
    audit: AuditContext;
  }): Promise<{
    decision: 'allowed' | 'denied';
    reason: HoldDenial | null;
    holdId: string | null;
    unitsHeld: number;
    remaining: number;
    expiresAt: Date | null;
  }>;
  settle(input: {
    creatorId: string;
    holdId: string;
    actualUnits: number;
    idempotencyKeyHash: string;
    payloadHash: string;
    now: Date;
    audit: AuditContext;
  }): Promise<{ settled: number; unitsReturned: number; remaining: number }>;
  release(input: {
    creatorId: string;
    holdId: string;
    idempotencyKeyHash: string;
    payloadHash: string;
    now: Date;
    audit: AuditContext;
  }): Promise<{ released: boolean; remaining: number }>;
  balance(input: {
    creatorId: string;
    entitlementId: string;
    /** When set, the entitlement must belong to this project too. */
    projectId?: string | undefined;
    now: Date;
  }): Promise<{
    remaining: number;
    held: number;
    state: 'active' | 'exhausted' | 'expired' | 'revoked';
  }>;
  revokeEntitlement(input: {
    entitlementId: string;
    now: Date;
    audit: AuditContext;
  }): Promise<{ creatorId: string; revokedAt: Date }>;
};

export type CreatorKeyReader = {
  findActiveCreatorKey(keyHash: string): Promise<string | null>;
};

export function hashIdempotencyKey(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function hashAccessSecret(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function hashPayload(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function auditContext(
  creatorId: string,
  action: AuditContext['action'],
  entityType: AuditContext['entityType'],
  entityId: string,
  before: object,
  after: object,
  keyHash: string,
  payloadHash: string,
  at: Date,
  run: RunLog,
): AuditContext {
  return {
    action,
    actorType: 'creator_service',
    actorId: creatorId,
    entityType,
    entityId,
    before,
    after,
    idempotencyKeyHash: keyHash,
    payloadHash,
    occurredAt: at,
    ...(run.runId ? { correlationId: run.runId } : {}),
  };
}

export function createEntitlementRevocationUseCase(
  ledger: Ledger,
  now: () => Date = () => new Date(),
) {
  return {
    revoke(entitlementId: string, actorId: string) {
      const at = now();
      return ledger.revokeEntitlement({
        entitlementId,
        now: at,
        audit: {
          action: 'revoke',
          actorType: 'operator',
          actorId,
          entityType: 'entitlement',
          entityId: entitlementId,
          before: {},
          after: {},
          idempotencyKeyHash: hashIdempotencyKey(`revoke:${entitlementId}`),
          payloadHash: hashPayload({ entitlementId }),
          occurredAt: at,
        },
      });
    },
  };
}

function refusalError(reason: HoldDenial): LedgerError | null {
  switch (reason) {
    case 'invalid_access_secret':
      return new LedgerError('forbidden', 'invalid access secret');
    case 'unknown_operation':
      return new LedgerError('forbidden', 'unknown operation');
    case 'not_configured':
      return new LedgerError(
        'misconfigured',
        'entitlement is not configured for usage',
      );
    default:
      // Expired, revoked and over-budget calls are decisions, not refusals.
      return null;
  }
}

export function createLedgerUseCases(
  ledger: Ledger,
  operationPolicies: OperationPolicyReader,
  now: () => Date = () => new Date(),
) {
  return {
    ...createBalanceUseCase(ledger, now),

    async hold(
      creator: TrustedCreator,
      request: HoldRequest,
      run: RunLog = noRunLog,
    ) {
      const accessSecretHash = hashAccessSecret(request.access_secret);
      const entitlementId =
        request.entitlement_id ??
        (await ledger.resolveEntitlementBySecret({
          creatorId: creator.creatorId,
          accessSecretHash,
        }));
      if (!entitlementId) {
        const error = new LedgerError('forbidden', 'invalid access secret');
        run.event('run.failed', { cause: error.message });
        throw error;
      }
      const cost = await operationPolicies.operationCost({
        creatorId: creator.creatorId,
        entitlementId,
        operation: request.operation,
      });
      if (!cost) throw new LedgerError('not_found', 'entitlement not found');
      const at = now();
      const idempotencyKeyHash = hashIdempotencyKey(request.idempotency_key);
      const payloadHash = hashPayload({
        entitlementId,
        operation: request.operation,
        accessSecretHash,
        units: request.units,
        ttlSeconds: request.ttl_seconds,
      });
      const audit = auditContext(
        creator.creatorId,
        'authorize',
        'entitlement',
        entitlementId,
        { remaining: null },
        { operation: request.operation },
        idempotencyKeyHash,
        payloadHash,
        at,
        run,
      );
      // The ledger decides, and records, the refusal in one transaction. It
      // compares the access secret before it uses the cost, so a bad secret is
      // never reported as a plan or operation problem.
      const result = await ledger.hold({
        creatorId: creator.creatorId,
        entitlementId,
        accessSecretHash,
        operation: request.operation,
        cost,
        units: request.units,
        idempotencyKeyHash,
        payloadHash,
        now: at,
        expiresAt: new Date(at.getTime() + request.ttl_seconds * 1000),
        audit,
      });
      const error = result.reason ? refusalError(result.reason) : null;
      if (error) {
        run.event('run.failed', {
          cause: error.message,
          entitlement_id: entitlementId,
        });
        throw error;
      }
      run.event('usage.authorized', {
        outcome: result.decision,
        entitlement_id: entitlementId,
        hold_id: result.holdId,
        operation: request.operation,
      });
      return result;
    },

    async settle(
      creator: TrustedCreator,
      request: SettleRequest,
      run: RunLog = noRunLog,
    ) {
      const at = now();
      const idempotencyKeyHash = hashIdempotencyKey(request.idempotency_key);
      const payloadHash = hashPayload({
        holdId: request.hold_id,
        actualUnits: request.actual_units,
      });
      const result = await ledger
        .settle({
          creatorId: creator.creatorId,
          holdId: request.hold_id,
          actualUnits: request.actual_units,
          idempotencyKeyHash,
          payloadHash,
          now: at,
          audit: auditContext(
            creator.creatorId,
            'settle',
            'budget_hold',
            request.hold_id,
            { state: 'open' },
            { state: 'settled', actualUnits: request.actual_units },
            idempotencyKeyHash,
            payloadHash,
            at,
            run,
          ),
        })
        .catch((error: unknown) => {
          run.event('run.failed', {
            cause: error instanceof Error ? error.message : 'settle failed',
            hold_id: request.hold_id,
          });
          throw error;
        });
      run.event('usage.settled', {
        outcome: 'settled',
        hold_id: request.hold_id,
      });
      return result;
    },

    async release(
      creator: TrustedCreator,
      request: ReleaseRequest,
      run: RunLog = noRunLog,
    ) {
      const at = now();
      const idempotencyKeyHash = hashIdempotencyKey(request.idempotency_key);
      const payloadHash = hashPayload({ holdId: request.hold_id });
      const result = await ledger
        .release({
          creatorId: creator.creatorId,
          holdId: request.hold_id,
          idempotencyKeyHash,
          payloadHash,
          now: at,
          audit: auditContext(
            creator.creatorId,
            'release',
            'budget_hold',
            request.hold_id,
            { state: 'open' },
            { state: 'released' },
            idempotencyKeyHash,
            payloadHash,
            at,
            run,
          ),
        })
        .catch((error: unknown) => {
          run.event('run.failed', {
            cause: error instanceof Error ? error.message : 'release failed',
            hold_id: request.hold_id,
          });
          throw error;
        });
      run.event('usage.released', {
        outcome: result.released ? 'released' : 'already_released',
        hold_id: request.hold_id,
      });
      return result;
    },
  };
}

export function createBalanceUseCase(
  ledger: Ledger,
  now: () => Date = () => new Date(),
) {
  return {
    balance(
      creator: TrustedCreator,
      entitlementId: string,
      projectId?: string,
    ) {
      return ledger.balance({
        creatorId: creator.creatorId,
        entitlementId,
        ...(projectId === undefined ? {} : { projectId }),
        now: now(),
      });
    },
  };
}
