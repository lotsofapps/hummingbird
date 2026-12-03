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

function captureEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: 'WH-1',
    event_type: 'PAYMENT.CAPTURE.COMPLETED',
    resource_type: 'capture',
    resource: {
      id: 'capture-1',
      status: 'COMPLETED',
      custom_id: 'order-1',
      amount: { value: '5.00', currency_code: 'USD' },
      payee: { merchant_id: 'merchant-1' },
      supplementary_data: { related_ids: { order_id: 'paypal-order-1' } },
      ...overrides,
    },
  };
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
          webhookId: 'webhook-1',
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

  function verificationHeaders() {
    return {
      'paypal-transmission-id': 'transmission-1',
      'paypal-transmission-time': '2026-11-04T12:00:00Z',
      'paypal-transmission-sig': 'signature-1',
      'paypal-cert-url': 'https://api.paypal.com/cert.pem',
      'paypal-auth-algo': 'SHA256withRSA',
    };
  }

  return {
    fetchMock,
    forPaypalConnection,
    provider,
    tokenResponse,
    verificationHeaders,
  };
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

  it('verifies the webhook with the raw event and parses the capture', async () => {
    const f = fixture();
    const rawBody = Buffer.from(JSON.stringify(captureEvent()));
    f.fetchMock
      .mockResolvedValueOnce(f.tokenResponse())
      .mockResolvedValueOnce(json(200, { verification_status: 'SUCCESS' }));
    const verified = await f.provider.verifyPayment({
      connectionId: 'conn-1',
      rawBody,
      signature: '',
      headers: f.verificationHeaders(),
    });
    expect(verified).toEqual({
      provider: 'paypal',
      connectionId: 'conn-1',
      eventId: 'WH-1',
      orderId: 'order-1',
      providerSessionId: 'paypal-order-1',
      providerTransactionId: 'capture-1',
      amountMinor: 500,
      currency: 'USD',
      payloadHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      verified: true,
    });
    const [verifyUrl, verifyInit] = f.fetchMock.mock.calls[1] as [
      string,
      RequestInit,
    ];
    expect(verifyUrl).toBe(
      'https://api-m.paypal.com/v1/notifications/verify-webhook-signature',
    );
    const body = String(verifyInit.body);
    expect(body).toContain(`"webhook_event":${rawBody.toString('utf8')}`);
    expect(JSON.parse(body)).toMatchObject({
      transmission_id: 'transmission-1',
      webhook_id: 'webhook-1',
    });
  });

  it('rejects a failed verification or a different merchant', async () => {
    const f = fixture();
    const rawBody = Buffer.from(JSON.stringify(captureEvent()));
    f.fetchMock
      .mockResolvedValueOnce(f.tokenResponse())
      .mockResolvedValueOnce(json(200, { verification_status: 'FAILURE' }));
    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody,
        signature: '',
        headers: f.verificationHeaders(),
      }),
    ).rejects.toMatchObject({ code: 'invalid_signature' });

    f.fetchMock.mockResolvedValueOnce(
      json(200, { verification_status: 'SUCCESS' }),
    );
    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: Buffer.from(
          JSON.stringify(
            captureEvent({ payee: { merchant_id: 'other-merchant' } }),
          ),
        ),
        signature: '',
        headers: f.verificationHeaders(),
      }),
    ).rejects.toMatchObject({ code: 'account_mismatch' });

    f.fetchMock.mockResolvedValueOnce(
      json(200, { verification_status: 'SUCCESS' }),
    );
    await expect(
      f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: Buffer.from(
          JSON.stringify(captureEvent({ payee: undefined })),
        ),
        signature: '',
        headers: f.verificationHeaders(),
      }),
    ).rejects.toMatchObject({ code: 'account_mismatch' });
  });

  it('captures an approved order and waits for the capture event', async () => {
    const f = fixture();
    const approval = {
      id: 'WH-3',
      event_type: 'CHECKOUT.ORDER.APPROVED',
      resource: { id: 'paypal-order-1', status: 'APPROVED' },
    };
    f.fetchMock
      .mockResolvedValueOnce(f.tokenResponse())
      .mockResolvedValueOnce(json(200, { verification_status: 'SUCCESS' }))
      .mockResolvedValueOnce(json(201, { id: 'paypal-order-1' }));
    expect(
      await f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: Buffer.from(JSON.stringify(approval)),
        signature: '',
        headers: f.verificationHeaders(),
      }),
    ).toBeNull();
    const [captureUrl, captureInit] = f.fetchMock.mock.calls[2] as [
      string,
      RequestInit,
    ];
    expect(captureUrl).toBe(
      'https://api-m.paypal.com/v2/checkout/orders/paypal-order-1/capture',
    );
    expect(captureInit.headers).toMatchObject({
      authorization: 'Bearer token-1',
      'paypal-request-id': 'capture-paypal-order-1',
    });

    f.fetchMock
      .mockResolvedValueOnce(json(200, { verification_status: 'SUCCESS' }))
      .mockResolvedValueOnce(
        json(422, {
          name: 'UNPROCESSABLE_ENTITY',
          details: [{ issue: 'ORDER_ALREADY_CAPTURED' }],
        }),
      );
    expect(
      await f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: Buffer.from(JSON.stringify(approval)),
        signature: '',
        headers: f.verificationHeaders(),
      }),
    ).toBeNull();
  });

  it('ignores events that are not completed captures', async () => {
    const f = fixture();
    const event = {
      id: 'WH-2',
      event_type: 'PAYMENT.CAPTURE.DENIED',
      resource: {},
    };
    f.fetchMock
      .mockResolvedValueOnce(f.tokenResponse())
      .mockResolvedValueOnce(json(200, { verification_status: 'SUCCESS' }));
    expect(
      await f.provider.verifyPayment({
        connectionId: 'conn-1',
        rawBody: Buffer.from(JSON.stringify(event)),
        signature: '',
        headers: f.verificationHeaders(),
      }),
    ).toBeNull();
  });
});
