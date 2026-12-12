import Stripe from 'stripe';
import type {
  CreateCheckoutInput,
  PaymentProvider,
  PaymentProviderReader,
  CreateDiscountInput,
  StripeConnectionCredentials,
  StripeConnectionReader,
  ProviderDiscount,
} from './commerce.js';
import {
  PaymentProviderError,
  createPaymentProviderReader,
} from './commerce.js';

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
  };
}

export function createStripePaymentProviderReader(
  config: StripePaymentProviderConfig,
): PaymentProviderReader {
  return createPaymentProviderReader([createStripePaymentProvider(config)]);
}
