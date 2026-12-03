import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { PaddleConnectionReader } from './commerce.js';
import { PaymentProviderError } from './commerce.js';
import { createPaddlePaymentProvider } from './paddle.js';

const apiKey = 'pdl_test_key';
const webhookSecret = 'pdl_ntfset_test_secret';
const now = new Date('2026-11-04T12:00:00Z');

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function fixture(overrides: { apiBase?: string; apiKey?: string } = {}) {
  const fetchMock = vi.fn();
  const forPaddleConnection = vi.fn<
    PaddleConnectionReader['forPaddleConnection']
  >(async (connectionId) =>
    connectionId === 'conn-1'
      ? {
          providerAccountId: 'seller_test',
          sellerOwned: false,
          apiKey: overrides.apiKey ?? apiKey,
          webhookSecret,
          checkoutUrl: null,
          verificationState: 'verified',
        }
      : null,
  );
  const markNotificationVerified = vi.fn(async () => undefined);
  const provider = createPaddlePaymentProvider({
    connections: { forPaddleConnection, markNotificationVerified },
    successUrl: 'https://shop.example/purchase',
    ...(overrides.apiBase ? { apiBase: overrides.apiBase } : {}),
    fetch: fetchMock as unknown as typeof fetch,
    now: () => now,
  });

  function signedEvent(body: unknown, timestamp = now.getTime() / 1000) {
    const rawBody = Buffer.from(JSON.stringify(body));
    return {
      rawBody,
      signature: '',
      headers: {
        'paddle-signature': `ts=${timestamp};h1=${createHmac(
          'sha256',
          webhookSecret,
        )
          .update(`${timestamp}:${rawBody.toString('utf8')}`)
          .digest('hex')}`,
      },
    };
  }

  function completedEvent(overrides: Record<string, unknown> = {}) {
    return {
      event_id: 'evt_1',
      event_type: 'transaction.completed',
      occurred_at: '2026-11-04T12:00:00Z',
      data: {
        id: 'txn_1',
        status: 'completed',
        business_id: 'seller_test',
        currency_code: 'USD',
        custom_data: { order_id: 'order-1' },
        details: { totals: { subtotal: '500', tax: '50', total: '550' } },
        ...overrides,
      },
    };
  }

  return {
    fetchMock,
    forPaddleConnection,
    provider,
    signedEvent,
    completedEvent,
  };
}

describe('Paddle payment provider', () => {
  it('creates a transaction checkout with the order reference', async () => {
    const f = fixture();
    f.fetchMock.mockResolvedValueOnce(
      json(201, {
        data: {
          id: 'txn_1',
          status: 'ready',
          checkout: { url: 'https://pay.paddle.io/?_ptxn=txn_1' },
        },
      }),
    );
    const checkout = await f.provider.createCheckout({
      connectionId: 'conn-1',
      orderId: 'order-1',
      amountMinor: 500,
      currency: 'USD',
      idempotencyKey: 'key-1',
    });
    expect(checkout).toEqual({
      sessionId: 'txn_1',
      checkoutUrl: 'https://pay.paddle.io/?_ptxn=txn_1',
      expiresAt: new Date(now.getTime() + 1800 * 1000),
    });
    const [url, init] = f.fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.paddle.com/transactions');
    expect(init.headers).toEqual({
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
    });
    expect(JSON.parse(String(init.body))).toEqual({
      items: [
        {
          quantity: 1,
          price: {
            description: 'Order order-1',
            unit_price: { amount: '500', currency_code: 'USD' },
            product: { name: 'Order order-1', tax_category: 'standard' },
          },
        },
      ],
      custom_data: { order_id: 'order-1' },
      checkout: { url: 'https://shop.example/purchase' },
    });
  });

  it('fails closed when Paddle returns no checkout URL', async () => {
    const f = fixture();
    f.fetchMock.mockResolvedValueOnce(
      json(201, { data: { id: 'txn_1', checkout: null } }),
    );
    await expect(
      f.provider.createCheckout({
        connectionId: 'conn-1',
        orderId: 'order-1',
        amountMinor: 500,
        currency: 'USD',
        idempotencyKey: 'key-1',
      }),
    ).rejects.toMatchObject({ code: 'checkout_unavailable' });
  });

  it('verifies a completed transaction webhook', async () => {
    const f = fixture();
    const signed = f.signedEvent(f.completedEvent());
    const verified = await f.provider.verifyPayment({
      connectionId: 'conn-1',
      rawBody: signed.rawBody,
      signature: signed.signature,
      headers: signed.headers,
    });
    expect(verified).toEqual({
      provider: 'paddle',
      connectionId: 'conn-1',
      eventId: 'evt_1',
      orderId: 'order-1',
      providerSessionId: 'txn_1',
      providerTransactionId: 'txn_1',
      amountMinor: 500,
      currency: 'USD',
      payloadHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      verified: true,
    });
  });

  it('accepts a completed transaction from the primary business', async () => {
    // A Paddle account's primary business sends business_id: null. Demanding a
    // string here refused every completed transaction from such an account.
    const f = fixture();
    const signed = f.signedEvent(f.completedEvent({ business_id: null }));
    const verified = await f.provider.verifyPayment({
      connectionId: 'conn-1',
      rawBody: signed.rawBody,
      signature: '',
      headers: signed.headers,
    });
    expect(verified).toMatchObject({
      orderId: 'order-1',
      providerSessionId: 'txn_1',
      amountMinor: 500,
      verified: true,
    });
  });

  it('refuses a sandbox key against the live API', async () => {
    const live = fixture({
      apiBase: 'https://api.paddle.com',
      apiKey: 'pdl_sdbx_apikey_sandbox',
    });
    await expect(
      live.provider.createCheckout({
        connectionId: 'conn-1',
        orderId: 'order-1',
        amountMinor: 500,
        currency: 'USD',
        idempotencyKey: 'key-1',
      }),
    ).rejects.toMatchObject({ code: 'provider_not_configured' });
    expect(live.fetchMock.mock.calls).toHaveLength(0);
  });

  it('refuses a live key against the sandbox API', async () => {
    const sandbox = fixture({
      apiBase: 'https://sandbox-api.paddle.com',
      apiKey: 'pdl_live_apikey_live',
    });
    await expect(
      sandbox.provider.createCheckout({
        connectionId: 'conn-1',
        orderId: 'order-1',
        amountMinor: 500,
        currency: 'USD',
        idempotencyKey: 'key-1',
      }),
    ).rejects.toMatchObject({ code: 'provider_not_configured' });
    expect(sandbox.fetchMock.mock.calls).toHaveLength(0);
  });

  it('rejects a transaction from a different seller', async () => {
    const f = fixture();
    const signed = f.signedEvent(
      f.completedEvent({ business_id: 'seller_other' }),
    );
    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: signed.rawBody,
        signature: '',
        headers: signed.headers,
      }),
    ).rejects.toMatchObject({ code: 'account_mismatch' });
  });

  it('rejects a tampered or stale signature', async () => {
    const f = fixture();
    const signed = f.signedEvent(f.completedEvent());
    const tampered = Buffer.from(
      signed.rawBody.toString('utf8').replace('500', '900'),
    );
    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: tampered,
        signature: '',
        headers: signed.headers,
      }),
    ).rejects.toMatchObject({ code: 'invalid_signature' });

    const stale = f.signedEvent(f.completedEvent(), now.getTime() / 1000 - 10);
    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: stale.rawBody,
        signature: '',
        headers: stale.headers,
      }),
    ).rejects.toMatchObject({ code: 'invalid_signature' });

    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: signed.rawBody,
        signature: '',
      }),
    ).rejects.toBeInstanceOf(PaymentProviderError);
  });

  it('ignores other events and rejects malformed payment events', async () => {
    const f = fixture();
    const other = f.signedEvent({
      event_id: 'evt_2',
      event_type: 'transaction.created',
      data: {},
    });
    expect(
      await f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: other.rawBody,
        signature: '',
        headers: other.headers,
      }),
    ).toBeNull();

    const malformed = f.signedEvent(
      f.completedEvent({ custom_data: undefined }),
    );
    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: malformed.rawBody,
        signature: '',
        headers: malformed.headers,
      }),
    ).rejects.toMatchObject({ code: 'invalid_payload' });
  });

  it('creates a checkout discount from the platform write key', async () => {
    const f = fixture();
    f.fetchMock.mockResolvedValueOnce(json(201, { data: { id: 'dsc_1' } }));
    const discount = await f.provider.createDiscount!({
      connectionId: 'conn-1',
      code: 'SAVE2',
      discountType: 'fixed',
      amountMinor: 200,
      currency: 'USD',
      idempotencyKey: 'coupon-key',
    });
    expect(discount).toEqual({ id: 'dsc_1' });
    const [url, init] = f.fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.paddle.com/discounts');
    expect(JSON.parse(String(init.body))).toEqual({
      description: 'Coupon SAVE2',
      type: 'flat',
      amount: '200',
      enabled_for_checkout: true,
      currency_code: 'USD',
      custom_data: { coupon_code: 'SAVE2' },
    });
  });
});
