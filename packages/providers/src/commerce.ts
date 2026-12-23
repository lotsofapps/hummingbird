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

/** The values that open a creator checkout page for one order. */
export type CheckoutHandoff = {
  orderId: string;
  creatorId: string;
  checkoutKey: string;
  priceMinor: number;
  currency: string;
  mode: CreatorMode;
  offerId: string;
  offerSlug: string;
  offerName: string;
  planVersionId: string;
  quota: number;
  quotaUnit: string;
  validitySeconds: number;
  params: Record<string, string>;
  platformBaseUrl?: string | undefined;
};

/**
 * Append the handoff query parameters to a checkout URL. The buyer handoff
 * and the console test call both use this builder, so the parameter names and
 * encoding cannot drift between them.
 */
export function withCheckoutHandoff(url: URL, handoff: CheckoutHandoff): URL {
  url.searchParams.set('order_id', handoff.orderId);
  url.searchParams.set('creator_id', handoff.creatorId);
  url.searchParams.set('checkout_key', handoff.checkoutKey);
  url.searchParams.set('amount_minor', String(handoff.priceMinor));
  url.searchParams.set('currency', handoff.currency);
  // Paddle-compatible names are kept so a creator page built for the
  // Paddle handoff does not need a second shape.
  url.searchParams.set('custom_data[order_id]', handoff.orderId);
  url.searchParams.set('custom_data[checkout_nonce]', handoff.checkoutKey);
  url.searchParams.set('custom_data[creator_id]', handoff.creatorId);
  url.searchParams.set('mode', handoff.mode);
  url.searchParams.set('offer_id', handoff.offerId);
  url.searchParams.set('offer_slug', handoff.offerSlug);
  url.searchParams.set('offer_name', handoff.offerName);
  url.searchParams.set('plan_version_id', handoff.planVersionId);
  url.searchParams.set('quota', String(handoff.quota));
  url.searchParams.set('quota_unit', handoff.quotaUnit);
  url.searchParams.set('validity_seconds', String(handoff.validitySeconds));
  url.searchParams.set('params', JSON.stringify(handoff.params));
  if (handoff.platformBaseUrl)
    url.searchParams.set(
      'platform_base_url',
      handoff.platformBaseUrl.replace(/\/+$/, ''),
    );
  return url;
}

/** Fixed fake order values that the console checkout check sends. */
export const checkoutProbe = {
  orderId: '00000000-0000-4000-8000-000000000001',
  checkoutKey: 'probe-checkout-key-000000000000000000000000',
  priceMinor: 1,
  currency: 'USD',
  offerId: '00000000-0000-4000-8000-000000000002',
  offerSlug: 'probe-offer',
  offerName: 'Probe offer',
  planVersionId: '00000000-0000-4000-8000-000000000003',
  quota: 1,
  quotaUnit: 'probe',
  validitySeconds: 60,
} as const;

export type CheckoutProbe = {
  creatorId: string;
  mode: CreatorMode;
  params?: Record<string, string> | undefined;
  platformBaseUrl?: string | undefined;
};

/** Build the checkout URL the console test asks, as a buyer handoff would. */
export function withCheckoutProbe(url: URL, probe: CheckoutProbe): URL {
  return withCheckoutHandoff(url, {
    orderId: checkoutProbe.orderId,
    creatorId: probe.creatorId,
    checkoutKey: checkoutProbe.checkoutKey,
    priceMinor: checkoutProbe.priceMinor,
    currency: checkoutProbe.currency,
    mode: probe.mode,
    offerId: checkoutProbe.offerId,
    offerSlug: checkoutProbe.offerSlug,
    offerName: checkoutProbe.offerName,
    planVersionId: checkoutProbe.planVersionId,
    quota: checkoutProbe.quota,
    quotaUnit: checkoutProbe.quotaUnit,
    validitySeconds: checkoutProbe.validitySeconds,
    params: probe.params ?? {},
    platformBaseUrl: probe.platformBaseUrl,
  });
}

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
   * throws when it gave none or rejected the service secret.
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
   * URLs, each called as a buyer handoff with fixed probe values. Reports
   * what each one answered without throwing on failure.
   */
  testEndpoint(
    input: CreatorRequestContext & {
      endpointUrl: string;
      bearerToken: string;
      creatorId: string;
      checkoutUrls?: readonly CheckoutTestTarget[] | undefined;
      platformBaseUrl?: string | undefined;
      runId?: string | undefined;
    },
  ): Promise<EndpointTestOutcome>;
};

/** One checkout URL to probe, with the params stored for its mode. */
export type CheckoutTestTarget = {
  mode: CreatorMode;
  url: string;
  params?: Record<string, string> | undefined;
};
