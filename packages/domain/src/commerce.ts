import { CommerceError } from './errors.js';

export type PaymentStatus = 'pending' | 'paid' | 'failed';
export type FulfillmentStatus =
  | 'awaiting_reservation'
  | 'awaiting_payment'
  | 'pending_confirmation'
  | 'fulfilled'
  | 'resolution_required'
  | 'expired';

export function canIssueClaim(
  paymentStatus: PaymentStatus,
  fulfillmentStatus: FulfillmentStatus,
): boolean {
  return paymentStatus === 'paid' && fulfillmentStatus === 'fulfilled';
}

export const ticketLifetimeMs = 30 * 24 * 60 * 60_000;

/** A ticket link is dead at its expiry instant, not after it. */
export function ticketExpired(expiresAt: Date, now: Date): boolean {
  return expiresAt.getTime() <= now.getTime();
}

export const claimRateWindowMs = 10 * 60_000;
export const claimFailedAttemptLimit = 10;
export const claimClientAttemptLimit = 30;
export const claimCreatorAttemptLimit = 300;

export const recoveryCodeTtlMs = 15 * 60_000;
export const recoveryCodeAttemptLimit = 5;
export const recoverySessionTtlMs = 10 * 60_000;
export const recoveryEmailRetentionMs = 30 * 24 * 60 * 60_000;
export const recoveryWindowMs = 60 * 60_000;
export const recoveryRequestLimitPerEmail = 5;
export const recoveryRequestLimitPerClient = 20;
export const recoveryVerifyLimitPerEmail = 10;
export const recoveryVerifyLimitPerClient = 30;

export function validatePurchaseSnapshot(snapshot: {
  priceMinor: number;
  currency: string;
  quota: number;
  validitySeconds: number;
  metadata: unknown;
}): void {
  if (
    !Number.isSafeInteger(snapshot.priceMinor) ||
    snapshot.priceMinor <= 0 ||
    !/^[A-Z]{3}$/.test(snapshot.currency) ||
    !Number.isSafeInteger(snapshot.quota) ||
    snapshot.quota <= 0 ||
    !Number.isSafeInteger(snapshot.validitySeconds) ||
    snapshot.validitySeconds <= 0 ||
    typeof snapshot.metadata !== 'object' ||
    snapshot.metadata === null ||
    Array.isArray(snapshot.metadata)
  ) {
    throw new CommerceError('invalid_request', 'invalid purchase snapshot');
  }
}
