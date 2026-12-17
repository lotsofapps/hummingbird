import { LedgerError } from './errors.js';

export { LedgerError, CommerceError } from './errors.js';
export * from './service-plan.js';
export * from './service-path.js';
export * from './sales.js';
export {
  canIssueClaim,
  claimClientAttemptLimit,
  claimCreatorAttemptLimit,
  claimFailedAttemptLimit,
  claimRateWindowMs,
  recoveryCodeAttemptLimit,
  recoveryCodeTtlMs,
  recoveryEmailRetentionMs,
  recoveryRequestLimitPerClient,
  recoveryRequestLimitPerEmail,
  recoverySessionTtlMs,
  recoveryVerifyLimitPerClient,
  recoveryVerifyLimitPerEmail,
  recoveryWindowMs,
  ticketExpired,
  ticketLifetimeMs,
  validatePurchaseSnapshot,
} from './commerce.js';
export type { FulfillmentStatus, PaymentStatus } from './commerce.js';

export type HoldState = 'open' | 'settled' | 'released';

export type Hold = {
  id: string;
  entitlementId: string;
  units: number;
  expiresAt: Date;
  state: HoldState;
};

export type LedgerEntry = {
  kind: 'hold' | 'settle' | 'release' | 'expire';
  units: number;
  holdId: string;
};

export function remainingUnits(
  quota: number,
  entries: readonly LedgerEntry[],
  holds: readonly Hold[],
): number {
  const settled = entries
    .filter((entry) => entry.kind === 'settle')
    .reduce((total, entry) => total + entry.units, 0);
  const reserved = holds
    .filter((hold) => hold.state === 'open')
    .reduce((total, hold) => total + hold.units, 0);
  return quota - settled - reserved;
}

export function validatePositiveUnits(units: number, field: string): void {
  if (!Number.isSafeInteger(units) || units <= 0) {
    throw new LedgerError(
      'invalid_request',
      `${field} must be a positive safe integer`,
    );
  }
}

export function settleHold(hold: Hold, actualUnits: number, now: Date): Hold {
  validatePositiveUnits(actualUnits, 'actual_units');
  if (hold.state !== 'open')
    throw new LedgerError('conflict', 'hold is not open');
  if (now >= hold.expiresAt)
    throw new LedgerError('conflict', 'hold has expired');
  if (actualUnits > hold.units)
    throw new LedgerError('conflict', 'actual_units exceeds held units');
  return { ...hold, state: 'settled' };
}

export function releaseHold(hold: Hold): Hold {
  if (hold.state !== 'open')
    throw new LedgerError('conflict', 'hold is not open');
  return { ...hold, state: 'released' };
}
