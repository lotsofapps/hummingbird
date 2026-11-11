import { createHash } from 'node:crypto';
import type {
  AuthorizeRequest,
  ReleaseRequest,
  SettleRequest,
} from '@flea-market/contracts';
import { LedgerError } from '@flea-market/domain/errors';

export type TrustedCreator = { creatorId: string };
export type OperationPolicyReader = {
  unitsForOperation(input: {
    creatorId: string;
    entitlementId: string;
    operation: string;
  }): Promise<number | null>;
};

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
};

export type Ledger = {
  authorize(input: {
    creatorId: string;
    entitlementId: string;
    accessSecretHash: string;
    operation: string;
    units: number;
    idempotencyKeyHash: string;
    payloadHash: string;
    now: Date;
    expiresAt: Date;
    audit: AuditContext;
  }): Promise<{
    decision: 'allowed' | 'denied';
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

export function createLedgerUseCases(
  ledger: Ledger,
  operationPolicies: OperationPolicyReader,
  now: () => Date = () => new Date(),
) {
  return {
    ...createBalanceUseCase(ledger, now),

    async authorize(creator: TrustedCreator, request: AuthorizeRequest) {
      const units = await operationPolicies.unitsForOperation({
        creatorId: creator.creatorId,
        entitlementId: request.entitlement_id,
        operation: request.operation,
      });
      if (!Number.isSafeInteger(units) || !units || units < 1)
        throw new LedgerError('forbidden', 'unknown operation');
      const at = now();
      const idempotencyKeyHash = hashIdempotencyKey(request.idempotency_key);
      const accessSecretHash = hashAccessSecret(request.access_secret);
      const payloadHash = hashPayload({
        entitlementId: request.entitlement_id,
        operation: request.operation,
        accessSecretHash,
      });
      const audit = auditContext(
        creator.creatorId,
        'authorize',
        'entitlement',
        request.entitlement_id,
        { remaining: null },
        { operation: request.operation, units },
        idempotencyKeyHash,
        payloadHash,
        at,
      );
      return ledger.authorize({
        creatorId: creator.creatorId,
        entitlementId: request.entitlement_id,
        accessSecretHash,
        operation: request.operation,
        units,
        idempotencyKeyHash,
        payloadHash,
        now: at,
        expiresAt: new Date(at.getTime() + 5 * 60_000),
        audit,
      });
    },

    settle(creator: TrustedCreator, request: SettleRequest) {
      const at = now();
      const idempotencyKeyHash = hashIdempotencyKey(request.idempotency_key);
      const payloadHash = hashPayload({
        holdId: request.hold_id,
        actualUnits: request.actual_units,
      });
      return ledger.settle({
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
        ),
      });
    },

    release(creator: TrustedCreator, request: ReleaseRequest) {
      const at = now();
      const idempotencyKeyHash = hashIdempotencyKey(request.idempotency_key);
      const payloadHash = hashPayload({ holdId: request.hold_id });
      return ledger.release({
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
        ),
      });
    },
  };
}

export function createBalanceUseCase(
  ledger: Ledger,
  now: () => Date = () => new Date(),
) {
  return {
    balance(creator: TrustedCreator, entitlementId: string) {
      return ledger.balance({
        creatorId: creator.creatorId,
        entitlementId,
        now: now(),
      });
    },
  };
}
