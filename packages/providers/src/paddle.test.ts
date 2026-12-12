import { describe, expect, it, vi } from 'vitest';
import type { PaddleConnectionReader } from './commerce.js';
import { createPaddlePaymentProvider } from './paddle.js';

const apiKey = 'pdl_test_key';
const now = new Date('2026-11-04T12:00:00Z');

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function fixture(
  overrides: {
    apiBase?: string;
    apiKey?: string;
    sellerOwned?: boolean;
    checkoutUrl?: string | null;
  } = {},
) {
  const fetchMock = vi.fn();
  const forPaddleConnection = vi.fn<
    PaddleConnectionReader['forPaddleConnection']
  >(async (connectionId) =>
    connectionId === 'conn-1'
      ? {
          providerAccountId: 'seller_test',
          sellerOwned: overrides.sellerOwned ?? false,
          apiKey: overrides.apiKey ?? apiKey,
          checkoutUrl: overrides.checkoutUrl ?? null,
        }
      : null,
  );
  const provider = createPaddlePaymentProvider({
    connections: { forPaddleConnection },
    successUrl: 'https://shop.example/purchase',
    ...(overrides.apiBase ? { apiBase: overrides.apiBase } : {}),
    fetch: fetchMock as unknown as typeof fetch,
    now: () => now,
  });

  return { fetchMock, forPaddleConnection, provider };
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

  it('hands a seller-owned checkout to the creator page with the price', async () => {
    const f = fixture({
      sellerOwned: true,
      checkoutUrl: 'https://shop.example/checkout',
    });
    const checkout = await f.provider.createCheckout({
      connectionId: 'conn-1',
      orderId: 'order-1',
      amountMinor: 500,
      currency: 'USD',
      idempotencyKey: 'key-1',
      providerPriceId: 'pri_1',
      checkoutNonce: 'nonce-1',
      creatorId: 'creator-1',
    });
    const url = new URL(checkout.checkoutUrl);
    expect(url.origin + url.pathname).toBe('https://shop.example/checkout');
    expect(url.searchParams.get('price_id')).toBe('pri_1');
    expect(url.searchParams.get('custom_data[order_id]')).toBe('order-1');
    expect(url.searchParams.get('custom_data[checkout_nonce]')).toBe('nonce-1');
    expect(f.fetchMock.mock.calls).toHaveLength(0);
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
