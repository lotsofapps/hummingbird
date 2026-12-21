export type CreatorFailureKind =
  | 'http_status'
  | 'timeout'
  | 'unreachable'
  | 'invalid_response'
  | 'product_mismatch'
  | 'unsafe_host'
  | 'connection_not_found';

/**
 * A creator call that did not produce a usable answer. The message stays safe
 * to log and show; the kind and HTTP status let callers name the real cause.
 */
export class CreatorRequestError extends Error {
  constructor(
    readonly kind: CreatorFailureKind,
    message: string,
    readonly status?: number | undefined,
    readonly causeCode?: string | undefined,
    readonly responseText?: string | undefined,
  ) {
    super(message);
    this.name = 'CreatorRequestError';
  }
}

export type CreatorMode = 'sandbox' | 'live';

export type CreatorRequestContext = {
  /** The sales mode this request belongs to; carried in header and body. */
  mode?: CreatorMode | undefined;
  /** The active mode params; carried in header and body. */
  params?: Record<string, string> | undefined;
  /** Per-mode service base URL override; falls back to the connection URL. */
  serviceUrl?: string | null | undefined;
};

export type ReserveInput = CreatorRequestContext & {
  connectionId: string;
  productRef: string;
  attemptKey: string;
  /** The buyer run this reservation answers; sent to the creator service. */
  runId?: string | undefined;
};

export type ConfirmInput = CreatorRequestContext & {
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

export type AvailabilityCheck =
  { available: true } | { available: false; reason: string | null };

/** Why a service did not answer; named when the client can tell. */
export type EndpointFailureCause =
  'timeout' | 'dns' | 'connection' | 'tls' | 'unsafe_host' | 'unknown';

/** What the test availability call received, before plain wording is chosen. */
export type EndpointAvailabilityOutcome =
  | { outcome: 'answered'; body: unknown; serviceMessage?: string }
  | { outcome: 'status'; status: number; serviceMessage?: string }
  | { outcome: 'invalid_response'; serviceMessage?: string }
  | { outcome: 'not_answering'; cause?: EndpointFailureCause };

/** What a checkout URL check received. */
export type EndpointUrlOutcome =
  | { outcome: 'answered'; status: number; serviceMessage?: string }
  | { outcome: 'not_answering'; cause?: EndpointFailureCause };

export type EndpointTestOutcome = {
  availability: EndpointAvailabilityOutcome;
  checkoutUrls: EndpointUrlOutcome[];
};

export {
  bodyServiceMessage,
  extractServiceMessage,
  sanitizeServiceMessage,
} from './creator-service-message.js';

export type CreatorService = ReservationService & {
  checkAvailability(
    input: CreatorRequestContext & {
      connectionId: string;
      productRef: string;
      runId?: string | undefined;
    },
  ): Promise<AvailabilityCheck>;
  /**
   * Save-time reachability read against an endpoint that is not stored yet.
   * Resolves when the candidate answered with a status other than 401 or 403;
   * throws when it gave none or rejected the endpoint secret.
   */
  probeEndpoint(
    input: CreatorRequestContext & {
      endpointUrl: string;
      bearerToken: string;
      runId?: string | undefined;
    },
  ): Promise<void>;
  /**
   * Console test read: the availability call and any configured checkout
   * URLs, reporting what each one answered without throwing on failure.
   */
  testEndpoint(
    input: CreatorRequestContext & {
      endpointUrl: string;
      bearerToken: string;
      checkoutUrls?: readonly string[] | undefined;
      runId?: string | undefined;
    },
  ): Promise<EndpointTestOutcome>;
};
