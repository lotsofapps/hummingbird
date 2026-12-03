import { createHash } from 'node:crypto';
import Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import type { StripeConnectionReader } from './commerce.js';
import {
  PaymentProviderError,
  createPaymentProviderReader,
} from './commerce.js';
import { createStripePaymentProvider } from './stripe.js';

const apiKey = 'sk_test_123';
const webhookSecret = 'whsec_test_secret';

function fixture() {
  const stripe = new Stripe(apiKey);
  const now = new Date('2026-10-31T12:00:00Z');
  const forStripeConnection = vi.fn<
    StripeConnectionReader['forStripeConnection']
  >(async (connectionId) =>
    connectionId === 'conn-1'
      ? { providerAccountId: 'acct_test', apiKey, webhookSecret }
      : null,
  );
  const provider = createStripePaymentProvider({
    connections: { forStripeConnection },
    successUrl: 'https://example.test/checkout/success',
    cancelUrl: 'https://example.test/checkout/cancel',
    now: () => now,
    createClient: () => stripe,
  });

  function signedEvent(
    overrides: Partial<Stripe.Checkout.Session> = {},
    type = 'checkout.session.completed',
    account: string | null = 'acct_test',
  ) {
    const payload = JSON.stringify({
      id: 'evt_test_1',
      object: 'event',
      ...(account === null ? {} : { account }),
      api_version: '2026-10-28.endive',
      created: 1761912000,
      data: {
        object: {
          id: 'cs_test_1',
          object: 'checkout.session',
          amount_total: 500,
          currency: 'usd',
          metadata: { order_id: 'order-1' },
          payment_status: 'paid',
          ...overrides,
        },
      },
      livemode: false,
      pending_webhooks: 0,
      request: null,
      type,
    });
    return {
      payload,
      rawBody: Buffer.from(payload),
      signature: stripe.webhooks.generateTestHeaderString({
        payload,
        secret: webhookSecret,
      }),
    };
  }

  return { stripe, now, forStripeConnection, provider, signedEvent };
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

  it('verifies a paid Checkout Session and returns the payment fields', async () => {
    const f = fixture();
    const event = f.signedEvent();

    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: event.rawBody,
        signature: event.signature,
      }),
    ).resolves.toEqual({
      provider: 'stripe',
      connectionId: 'conn-1',
      eventId: 'evt_test_1',
      orderId: 'order-1',
      providerSessionId: 'cs_test_1',
      amountMinor: 500,
      currency: 'USD',
      payloadHash: createHash('sha256').update(event.payload).digest('hex'),
      verified: true,
    });
  });

  it('accepts a paid delayed-payment Session', async () => {
    const f = fixture();
    const event = f.signedEvent({}, 'checkout.session.async_payment_succeeded');
    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: event.rawBody,
        signature: event.signature,
      }),
    ).resolves.toMatchObject({ orderId: 'order-1', verified: true });
  });

  it('accepts a paid Session for the provisioned provider account', async () => {
    const f = fixture();
    const event = f.signedEvent({}, 'checkout.session.completed', 'acct_test');
    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: event.rawBody,
        signature: event.signature,
      }),
    ).resolves.toMatchObject({ orderId: 'order-1', verified: true });
  });

  it('rejects an event without an account binding', async () => {
    const f = fixture();
    const event = f.signedEvent({}, 'checkout.session.completed', null);
    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: event.rawBody,
        signature: event.signature,
      }),
    ).rejects.toMatchObject({ code: 'account_mismatch' });
  });

  it('rejects a paid Session for a different provider account', async () => {
    const f = fixture();
    const event = f.signedEvent({}, 'checkout.session.completed', 'acct_other');
    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: event.rawBody,
        signature: event.signature,
      }),
    ).rejects.toMatchObject({ code: 'account_mismatch' });
  });

  it('rejects a payload with an invalid signature', async () => {
    const f = fixture();
    const event = f.signedEvent();
    const signature = f.stripe.webhooks.generateTestHeaderString({
      payload: event.payload,
      secret: 'whsec_wrong_secret',
    });

    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: event.rawBody,
        signature,
      }),
    ).rejects.toMatchObject({ code: 'invalid_signature' });
  });

  it('rejects a signed payload that is not valid JSON', async () => {
    const f = fixture();
    const payload = '{"id":';
    const signature = f.stripe.webhooks.generateTestHeaderString({
      payload,
      secret: webhookSecret,
    });

    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: Buffer.from(payload),
        signature,
      }),
    ).rejects.toMatchObject({ code: 'invalid_payload' });
  });

  it('ignores an unpaid Checkout Session', async () => {
    const f = fixture();
    const event = f.signedEvent({ payment_status: 'unpaid' });
    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: event.rawBody,
        signature: event.signature,
      }),
    ).resolves.toBeNull();
  });

  it('ignores unrelated event types', async () => {
    const f = fixture();
    const event = f.signedEvent({}, 'payment_intent.succeeded');
    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: event.rawBody,
        signature: event.signature,
      }),
    ).resolves.toBeNull();
  });

  it('rejects a paid Session without order metadata', async () => {
    const f = fixture();
    const event = f.signedEvent({ metadata: {} });
    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: event.rawBody,
        signature: event.signature,
      }),
    ).rejects.toMatchObject({ code: 'invalid_payload' });
  });

  it('provides a provider reader that preserves provider names', () => {
    const f = fixture();
    const reader = createPaymentProviderReader([f.provider]);
    expect(reader.forProvider('stripe')).toBe(f.provider);
    expect(() => reader.forProvider('paddle')).toThrow(PaymentProviderError);
  });

  it('creates a forever coupon on the connected account with an idempotency key', async () => {
    const f = fixture();
    const create = vi
      .spyOn(f.stripe.coupons, 'create')
      .mockResolvedValue({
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
