import { describe, expect, it, vi } from 'vitest';
import type { PaypalConnectionReader } from './commerce.js';
import { createPaypalPaymentProvider } from './paypal.js';

const clientId = 'paypal-client-id';
const clientSecret = 'paypal-client-secret';
const now = new Date('2026-11-04T12:00:00Z');

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function fixture() {
  const fetchMock = vi.fn();
  const forPaypalConnection = vi.fn<
    PaypalConnectionReader['forPaypalConnection']
  >(async (connectionId) =>
    connectionId === 'conn-1'
      ? {
          providerAccountId: 'merchant-1',
          clientId,
          clientSecret,
        }
      : null,
  );
  const provider = createPaypalPaymentProvider({
    connections: { forPaypalConnection },
    successUrl: 'https://shop.example/purchase',
    cancelUrl: 'https://shop.example/buy/item',
    fetch: fetchMock as unknown as typeof fetch,
    now: () => now,
  });

  function tokenResponse() {
    return json(200, { access_token: 'token-1', expires_in: 3600 });
  }

  return { fetchMock, forPaypalConnection, provider, tokenResponse };
}

describe('PayPal payment provider', () => {
  it('creates an order and returns the approval link', async () => {
    const f = fixture();
    f.fetchMock.mockResolvedValueOnce(f.tokenResponse()).mockResolvedValueOnce(
      json(200, {
        id: 'paypal-order-1',
        status: 'PAYER_ACTION_REQUIRED',
        links: [
          { rel: 'self', href: 'https://api.paypal.com/order' },
          {
            rel: 'payer-action',
            href: 'https://www.paypal.com/checkoutnow?token=paypal-order-1',
          },
        ],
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
      sessionId: 'paypal-order-1',
      checkoutUrl: 'https://www.paypal.com/checkoutnow?token=paypal-order-1',
      expiresAt: new Date(now.getTime() + 10_800 * 1000),
    });

    const [tokenUrl, tokenInit] = f.fetchMock.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(tokenUrl).toBe('https://api-m.paypal.com/v1/oauth2/token');
    expect(tokenInit.headers).toEqual({
      authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      'content-type': 'application/x-www-form-urlencoded',
    });
    expect(tokenInit.body).toBe('grant_type=client_credentials');

    const [orderUrl, orderInit] = f.fetchMock.mock.calls[1] as [
      string,
      RequestInit,
    ];
    expect(orderUrl).toBe('https://api-m.paypal.com/v2/checkout/orders');
    expect(orderInit.headers).toMatchObject({
      authorization: 'Bearer token-1',
      'paypal-request-id': 'key-1',
    });
    expect(JSON.parse(String(orderInit.body))).toMatchObject({
      intent: 'CAPTURE',
      purchase_units: [
        {
          custom_id: 'order-1',
          invoice_id: 'order-1',
          amount: { currency_code: 'USD', value: '5.00' },
        },
      ],
    });
  });

  it('fails closed when PayPal returns no approval link', async () => {
    const f = fixture();
    f.fetchMock
      .mockResolvedValueOnce(f.tokenResponse())
      .mockResolvedValueOnce(json(200, { id: 'paypal-order-1', links: [] }));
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
});
