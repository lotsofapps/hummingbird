import type {
  CreatorMetadata,
  ProviderName,
} from '@hummingbird/contracts/commerce';

export type CreateCheckoutInput = {
  orderId: string;
  amountMinor: number;
  currency: string;
  idempotencyKey: string;
  itemName?: string;
  itemDescription?: string;
  providerPriceId?: string | null;
  providerDiscountRef?: string | null;
  creatorId?: string;
  checkoutNonce?: string;
};

export type CreateDiscountInput = {
  connectionId: string;
  code: string;
  discountType: 'percent' | 'fixed';
  percent?: number | undefined;
  amountMinor?: number | undefined;
  currency: string;
  startsAt?: Date | undefined;
  endsAt?: Date | undefined;
  maxRedemptions?: number | undefined;
  /** Stable for one coupon payload, so a retry creates nothing new. */
  idempotencyKey: string;
};

export type ProviderDiscount = { id: string };

export type ProviderCheckout = {
  sessionId: string;
  checkoutUrl: string;
  expiresAt: Date;
};

export type VerifyPaymentInput = {
  connectionId: string;
  rawBody: Buffer;
  signature: string;
  headers?: Record<string, string | undefined> | undefined;
};

export type VerifiedPayment = {
  provider: ProviderName;
  connectionId: string;
  eventId: string;
  orderId: string;
  providerSessionId: string;
  providerTransactionId?: string;
  amountMinor: number;
  currency: string;
  payloadHash: string;
  checkoutNonce?: string;
  verified: true;
};

export type StripeConnectionCredentials = {
  providerAccountId: string;
  apiKey: string;
  webhookSecret: string;
};

export type StripeConnectionReader = {
  forStripeConnection(
    connectionId: string,
  ): Promise<StripeConnectionCredentials | null>;
};

export type PaddleConnectionCredentials = {
  providerAccountId: string | null;
  sellerOwned: boolean;
  apiKey: string | null;
  webhookSecret: string | null;
  checkoutUrl: string | null;
  verificationState: 'pending' | 'verified' | 'invalid';
};

export type PaddleConnectionReader = {
  forPaddleConnection(
    connectionId: string,
  ): Promise<PaddleConnectionCredentials | null>;
  markNotificationVerified?(connectionId: string, at: Date): Promise<void>;
};

export type PaypalConnectionCredentials = {
  providerAccountId: string;
  clientId: string;
  clientSecret: string;
  webhookId: string;
};

export type PaypalConnectionReader = {
  forPaypalConnection(
    connectionId: string,
  ): Promise<PaypalConnectionCredentials | null>;
};

export type PaymentProviderErrorCode =
  | 'connection_not_found'
  | 'provider_not_configured'
  | 'checkout_unavailable'
  | 'invalid_signature'
  | 'invalid_payload'
  | 'account_mismatch';

export class PaymentProviderError extends Error {
  constructor(
    readonly code: PaymentProviderErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentProviderError';
  }
}

export type PaymentProvider = {
  name: ProviderName;
  createCheckout(
    input: CreateCheckoutInput & { connectionId: string },
  ): Promise<ProviderCheckout>;
  verifyPayment(input: VerifyPaymentInput): Promise<VerifiedPayment | null>;
  createDiscount?(input: CreateDiscountInput): Promise<ProviderDiscount>;
  fetchPayment?(input: {
    connectionId: string;
    providerSessionId: string;
  }): Promise<VerifiedPayment | null>;
};

export function createPaymentProviderReader(
  providers: readonly PaymentProvider[],
): PaymentProviderReader {
  const byName = new Map<ProviderName, PaymentProvider>(
    providers.map((provider) => [provider.name, provider]),
  );
  return {
    forProvider(name) {
      const provider = byName.get(name);
      if (!provider)
        throw new PaymentProviderError(
          'provider_not_configured',
          `no payment provider configured for ${name}`,
        );
      return provider;
    },
  };
}

export type PaymentProviderReader = {
  forProvider(name: ProviderName): PaymentProvider;
};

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
