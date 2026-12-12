import type { CreatorMetadata } from '@hummingbird/contracts/commerce';

export type ReserveInput = {
  connectionId: string;
  productRef: string;
  attemptKey: string;
  /** The buyer run this reservation answers; sent to the creator service. */
  runId?: string | undefined;
};

export type ConfirmInput = {
  connectionId: string;
  reservationId: string;
  confirmationKey: string;
  runId?: string | undefined;
};

export type ReservationService = {
  reserve(
    input: ReserveInput,
  ): Promise<
    | { status: 'reserved'; reservationId: string; expiresAt: Date }
    | { status: 'unavailable' }
  >;
  confirm(input: ConfirmInput): Promise<'consumed' | 'expired' | 'unknown'>;
};

export type CreatorService = ReservationService & {
  fetchMetadata(input: {
    connectionId: string;
    productRef: string;
    runId?: string | undefined;
  }): Promise<CreatorMetadata>;
  /**
   * Save-time reachability read against an endpoint that is not stored yet.
   * Resolves when the candidate answered at all; throws when it gave none.
   */
  probeEndpoint(input: {
    endpointUrl: string;
    bearerToken: string;
    runId?: string | undefined;
  }): Promise<void>;
};
