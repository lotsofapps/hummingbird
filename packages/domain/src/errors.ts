export type LedgerErrorCode =
  'not_found' | 'invalid_request' | 'conflict' | 'forbidden' | 'misconfigured';

export type CommerceErrorCode =
  | LedgerErrorCode
  | 'unavailable'
  | 'rate_limited'
  | 'locked'
  | 'project_archived'
  | 'project_restricted'
  | 'sandbox_limit'
  | 'no_live_slot'
  | 'service_plan_restricted';

export class LedgerError extends Error {
  constructor(
    readonly code: LedgerErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'LedgerError';
  }
}

export class CommerceError extends Error {
  constructor(
    readonly code: CommerceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CommerceError';
  }
}
