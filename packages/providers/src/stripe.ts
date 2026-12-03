import { createHash } from 'node:crypto';
import Stripe from 'stripe';
import type {
  CreateCheckoutInput,
  PaymentProvider,
  PaymentProviderReader,
  CreateDiscountInput,
  StripeConnectionCredentials,
  StripeConnectionReader,
  VerifiedPayment,
  VerifyPaymentInput,
  ProviderDiscount,
} from './commerce.js';
import {
  PaymentProviderError,
  createPaymentProviderReader,
} from './commerce.js';

const checkoutSessionPaymentEvents = new Set([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
]);

export type StripePaymentProviderConfig = {
  connections: StripeConnectionReader;
  successUrl: string;
  cancelUrl: string;
  checkoutExpiresInSeconds?: number;
  apiVersion?: Stripe.LatestApiVersion;
  now?: () => Date;
  createClient?: (apiKey: string) => Stripe;
};

export function createStripePaymentProvider(
  config: StripePaymentProviderConfig,
): PaymentProvider {
  const now = config.now ?? (() => new Date());
  const checkoutExpiresInSeconds = config.checkoutExpiresInSeconds ?? 1800;
  const createClient =
    config.createClient ??
    ((apiKey: string) =>
      new Stripe(
        apiKey,
        config.apiVersion ? { apiVersion: config.apiVersion } : undefined,
      ));

  async function resolveConnection(
    connectionId: string,
  ): Promise<StripeConnectionCredentials> {
    const connection =
      await config.connections.forStripeConnection(connectionId);
    if (!connection)
      throw new PaymentProviderError(
        'connection_not_found',
        'Stripe connection not found',
      );
    return connection;
  }

  return {
    name: 'stripe',

    async createCheckout(
      input: CreateCheckoutInput & { connectionId: string },
    ): Promise<{
      sessionId: string;
      checkoutUrl: string;
      expiresAt: Date;
    }> {
      const connection = await resolveConnection(input.connectionId);
      const stripe = createClient(connection.apiKey);
      const expiresAt =
        Math.floor(now().getTime() / 1000) + checkoutExpiresInSeconds;
      const metadata = {
        order_id: input.orderId,
        ...(input.checkoutNonce ? { checkout_nonce: input.checkoutNonce } : {}),
      };
      const session = await stripe.checkout.sessions.create(
        {
          mode: 'payment',
          client_reference_id: input.orderId,
          success_url: config.successUrl,
          cancel_url: config.cancelUrl,
          expires_at: expiresAt,
          line_items: [
            {
              quantity: 1,
              metadata,
              ...(input.providerPriceId
                ? { price: input.providerPriceId }
                : {
                    price_data: {
                      currency: input.currency.toLowerCase(),
                      unit_amount: input.amountMinor,
                      product_data: {
                        name: input.itemName ?? `Order ${input.orderId}`,
                        metadata,
                      },
                    },
                  }),
            },
          ],
          ...(input.providerDiscountRef
            ? { discounts: [{ coupon: input.providerDiscountRef }] }
            : {}),
          metadata,
          payment_intent_data: { metadata },
        },
        {
          idempotencyKey: input.idempotencyKey,
          stripeAccount: connection.providerAccountId,
        },
      );
      if (!session.url)
        throw new PaymentProviderError(
          'checkout_unavailable',
          'Stripe did not return a checkout URL',
        );
      return {
        sessionId: session.id,
        checkoutUrl: session.url,
        expiresAt: new Date(session.expires_at * 1000),
      };
    },

    async createDiscount(
      input: CreateDiscountInput,
    ): Promise<ProviderDiscount> {
      const connection = await resolveConnection(input.connectionId);
      const stripe = createClient(connection.apiKey);
      const params: Stripe.CouponCreateParams = {
        duration: 'forever',
        name: input.code.slice(0, 40),
        ...(input.discountType === 'percent'
          ? { percent_off: input.percent! }
          : {
              amount_off: input.amountMinor!,
              currency: input.currency.toLowerCase(),
            }),
        ...(input.maxRedemptions
          ? { max_redemptions: input.maxRedemptions }
          : {}),
        ...(input.endsAt
          ? { redeem_by: Math.floor(input.endsAt.getTime() / 1000) }
          : {}),
      };
      try {
        const coupon = await stripe.coupons.create(params, {
          idempotencyKey: input.idempotencyKey,
          stripeAccount: connection.providerAccountId,
        });
        return { id: coupon.id };
      } catch {
        throw new PaymentProviderError(
          'checkout_unavailable',
          'Stripe coupon creation failed',
        );
      }
    },

    async verifyPayment(
      input: VerifyPaymentInput,
    ): Promise<VerifiedPayment | null> {
      const connection = await resolveConnection(input.connectionId);
      const stripe = createClient(connection.apiKey);
      let event: Stripe.Event;
      try {
        event = stripe.webhooks.constructEvent(
          input.rawBody,
          input.signature,
          connection.webhookSecret,
        );
      } catch (error) {
        throw new PaymentProviderError(
          error instanceof Stripe.errors.StripeSignatureVerificationError
            ? 'invalid_signature'
            : 'invalid_payload',
          'Stripe webhook verification failed',
        );
      }

      if (!checkoutSessionPaymentEvents.has(event.type)) return null;
      if (event.account !== connection.providerAccountId)
        throw new PaymentProviderError(
          'account_mismatch',
          'Stripe event account does not match the provisioned account',
        );

      const session = event.data.object as Stripe.Checkout.Session;
      if (session.object !== 'checkout.session')
        throw new PaymentProviderError(
          'invalid_payload',
          'Stripe event does not contain a Checkout Session',
        );
      if (session.payment_status !== 'paid') return null;
      if (typeof session.id !== 'string' || session.id.length === 0)
        throw new PaymentProviderError(
          'invalid_payload',
          'Checkout Session id is missing',
        );

      const orderId = session.metadata?.order_id;
      if (!orderId)
        throw new PaymentProviderError(
          'invalid_payload',
          'Checkout Session metadata.order_id is missing',
        );
      if (
        session.amount_total === null ||
        !Number.isSafeInteger(session.amount_total) ||
        session.amount_total <= 0
      )
        throw new PaymentProviderError(
          'invalid_payload',
          'Checkout Session amount_total is invalid',
        );
      if (!session.currency)
        throw new PaymentProviderError(
          'invalid_payload',
          'Checkout Session currency is missing',
        );

      const checkoutNonce = session.metadata?.checkout_nonce;
      const paymentIntent =
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : session.payment_intent?.id;
      return {
        provider: 'stripe',
        connectionId: input.connectionId,
        eventId: event.id,
        orderId,
        providerSessionId: session.id,
        ...(paymentIntent ? { providerTransactionId: paymentIntent } : {}),
        amountMinor: session.amount_total,
        currency: session.currency.toUpperCase(),
        payloadHash: createHash('sha256').update(input.rawBody).digest('hex'),
        ...(checkoutNonce ? { checkoutNonce } : {}),
        verified: true,
      };
    },
  };
}

export function createStripePaymentProviderReader(
  config: StripePaymentProviderConfig,
): PaymentProviderReader {
  return createPaymentProviderReader([createStripePaymentProvider(config)]);
}
