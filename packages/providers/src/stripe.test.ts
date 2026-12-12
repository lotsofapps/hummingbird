import Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import type { StripeConnectionReader } from './commerce.js';
import {
  PaymentProviderError,
  createPaymentProviderReader,
} from './commerce.js';
import { createStripePaymentProvider } from './stripe.js';

const apiKey = 'sk_test_123';

function fixture() {
  const stripe = new Stripe(apiKey);
  const now = new Date('2026-10-31T12:00:00Z');
  const forStripeConnection = vi.fn<
    StripeConnectionReader['forStripeConnection']
  >(async (connectionId) =>
    connectionId === 'conn-1'
      ? { providerAccountId: 'acct_test', apiKey }
      : null,
  );
  const provider = createStripePaymentProvider({
    connections: { forStripeConnection },
    successUrl: 'https://example.test/checkout/success',
    cancelUrl: 'https://example.test/checkout/cancel',
    now: () => now,
    createClient: () => stripe,
  });

  return { stripe, now, forStripeConnection, provider };
}

describe('Stripe payment provider', () => {
  it('creates a hosted Checkout Session with order references and idempotency', async () => {
    const f = fixture();
    const expiresAt = Math.floor(f.now.getTime() / 1000) + 1800;
    const create = vi
      .spyOn(f.stripe.checkout.sessions, 'create')
      .mockResolvedValue({
        id: 'cs_test_1',
        object: 'checkout.session',
        url: 'https://checkout.stripe.com/c/pay/cs_test_1',
        expires_at: expiresAt,
        lastResponse: {
          headers: {},
          requestId: 'req_test',
          statusCode: 200,
        },
      } as unknown as Stripe.Response<Stripe.Checkout.Session>);

    const checkout = await f.provider.createCheckout({
      connectionId: 'conn-1',
      orderId: 'order-1',
      amountMinor: 500,
      currency: 'USD',
      idempotencyKey: 'idem-1',
    });

    expect(f.forStripeConnection).toHaveBeenCalledWith('conn-1');
    expect(create).toHaveBeenCalledWith(
      {
        mode: 'payment',
        client_reference_id: 'order-1',
        success_url: 'https://example.test/checkout/success',
        cancel_url: 'https://example.test/checkout/cancel',
        expires_at: expiresAt,
        line_items: [
          {
            quantity: 1,
            metadata: { order_id: 'order-1' },
            price_data: {
              currency: 'usd',
              unit_amount: 500,
              product_data: {
                name: 'Order order-1',
                metadata: { order_id: 'order-1' },
              },
            },
          },
        ],
        metadata: { order_id: 'order-1' },
        payment_intent_data: { metadata: { order_id: 'order-1' } },
      },
      { idempotencyKey: 'idem-1', stripeAccount: 'acct_test' },
    );
    expect(checkout).toEqual({
      sessionId: 'cs_test_1',
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1',
      expiresAt: new Date(expiresAt * 1000),
    });
  });

  it('fails closed when Stripe returns no checkout URL', async () => {
    const f = fixture();
    vi.spyOn(f.stripe.checkout.sessions, 'create').mockResolvedValue({
      id: 'cs_test_1',
      object: 'checkout.session',
      url: null,
      expires_at: 1761913800,
    } as unknown as Stripe.Response<Stripe.Checkout.Session>);

    await expect(
      f.provider.createCheckout({
        connectionId: 'conn-1',
        orderId: 'order-1',
        amountMinor: 500,
        currency: 'USD',
        idempotencyKey: 'idem-1',
      }),
    ).rejects.toMatchObject({ code: 'checkout_unavailable' });
  });

  it('rejects an unknown connection before calling Stripe', async () => {
    const f = fixture();
    await expect(
      f.provider.createCheckout({
        connectionId: 'conn-missing',
        orderId: 'order-1',
        amountMinor: 500,
        currency: 'USD',
        idempotencyKey: 'idem-1',
      }),
    ).rejects.toMatchObject({ code: 'connection_not_found' });
  });

  it('provides a provider reader that preserves provider names', () => {
    const f = fixture();
    const reader = createPaymentProviderReader([f.provider]);
    expect(reader.forProvider('stripe')).toBe(f.provider);
    expect(() => reader.forProvider('paddle')).toThrow(PaymentProviderError);
  });

  it('creates a forever coupon on the connected account with an idempotency key', async () => {
    const f = fixture();
    const create = vi.spyOn(f.stripe.coupons, 'create').mockResolvedValue({
      id: 'coupon_test_1',
    } as Stripe.Response<Stripe.Coupon>);
    const discount = await f.provider.createDiscount!({
      connectionId: 'conn-1',
      code: 'SAVE10',
      discountType: 'percent',
      percent: 10,
      currency: 'USD',
      idempotencyKey: 'coupon-key',
    });
    expect(create).toHaveBeenCalledWith(
      { duration: 'forever', name: 'SAVE10', percent_off: 10 },
      { idempotencyKey: 'coupon-key', stripeAccount: 'acct_test' },
    );
    expect(discount).toEqual({ id: 'coupon_test_1' });
  });
});
