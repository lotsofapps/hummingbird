import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@hummingbird/buyer-ui';

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

function json(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('buyer API client', () => {
  it('reads a public item and starts checkout', async () => {
    fetchMock.mockReturnValueOnce(
      json(200, {
        slug: 'starter-pack',
        name: 'Starter',
        description: '',
        image_url: 'https://example.com/item.png',
        price_minor: 500,
        currency: 'USD',
        quota: 100,
        quota_unit: 'credits',
        validity_seconds: 86_400,
      }),
    );
    await api.publicItem('starter pack');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/items/starter%20pack',
      expect.objectContaining({ method: 'GET' }),
    );

    fetchMock.mockReturnValueOnce(
      json(200, {
        order_id: 'order-1',
        checkout_url: 'https://provider.example/checkout',
      }),
    );
    await api.beginCheckout({
      sellable_item_link_id: 'starter-pack',
      idempotency_key: 'key-1',
      recovery_email: 'buyer@example.com',
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/checkouts',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sellable_item_link_id: 'starter-pack',
          idempotency_key: 'key-1',
          recovery_email: 'buyer@example.com',
        }),
      }),
    );
  });

  it('reads a public project and the remaining public routes', async () => {
    fetchMock.mockReturnValueOnce(json(200, { public_id: 'pub 1' }));
    expect(await api.publicProject('pub 1')).toEqual({ public_id: 'pub 1' });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/projects/pub%201',
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    );

    fetchMock.mockReturnValueOnce(
      json(200, { valid: true, discount_minor: 100 }),
    );
    await api.quoteCoupon({ sellable_item_link_id: 'link-1', code: 'SAVE' });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/coupons/quote',
      expect.objectContaining({ method: 'POST' }),
    );

    fetchMock.mockReturnValueOnce(json(200, { ticket: 'view' }));
    await api.ticket('tok en');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/tickets/tok%20en',
      expect.objectContaining({ method: 'GET' }),
    );

    fetchMock.mockReturnValueOnce(json(200, { entitlement: true }));
    await api.redeemTicket('tok en');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/tickets/tok%20en/redeem',
      expect.objectContaining({ method: 'POST' }),
    );

    fetchMock.mockReturnValueOnce(json(200, { claim_code: 'code-1' }));
    await api.claimTicketCode('tok en');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/tickets/tok%20en/claim-code',
      expect.objectContaining({ method: 'POST' }),
    );

    fetchMock.mockReturnValueOnce(new Response(null, { status: 204 }));
    expect(await api.publicItem('empty')).toBeUndefined();
  });

  it('reports API errors and request ids', async () => {
    fetchMock.mockReturnValueOnce(
      json(500, {
        code: 'unavailable',
        message: 'Try later',
        request_id: 'req-1',
      }),
    );
    await expect(api.publicItem('x')).rejects.toMatchObject({
      status: 500,
      code: 'unavailable',
      message: 'Try later',
      requestId: 'req-1',
    });

    fetchMock.mockReturnValueOnce(
      Promise.resolve(new Response('not json', { status: 502 })),
    );
    await expect(api.publicItem('y')).rejects.toMatchObject({
      status: 502,
      code: 'unavailable',
      message: 'Request failed',
    });

    fetchMock.mockReturnValueOnce(
      Promise.resolve(
        new Response(JSON.stringify({ message: 'Bad' }), { status: 400 }),
      ),
    );
    await expect(api.publicItem('z')).rejects.toMatchObject({
      status: 400,
      message: 'Bad',
    });
  });

  it('omits the recovery email from checkout when the buyer leaves it blank', async () => {
    fetchMock.mockReturnValueOnce(
      json(200, {
        order_id: 'order-1',
        checkout_url: 'https://provider.example/checkout',
      }),
    );
    await api.beginCheckout({
      sellable_item_link_id: 'starter-pack',
      idempotency_key: 'key-1',
      recovery_email: undefined,
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/checkouts',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          sellable_item_link_id: 'starter-pack',
          idempotency_key: 'key-1',
        }),
      }),
    );
  });

  it('reads purchase status with cookies and redeems a claim', async () => {
    fetchMock.mockReturnValueOnce(
      json(200, {
        payment_status: 'paid',
        fulfillment_status: 'fulfilled',
        claim_code: 'code-1',
      }),
    );
    expect(await api.purchaseStatus()).toEqual({
      payment_status: 'paid',
      fulfillment_status: 'fulfilled',
      claim_code: 'code-1',
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/purchase',
      expect.objectContaining({
        method: 'GET',
        credentials: 'include',
        headers: {},
      }),
    );

    fetchMock.mockReturnValueOnce(
      json(200, {
        payment_status: 'paid',
        fulfillment_status: 'fulfilled',
        claim_code: null,
      }),
    );
    await api.purchaseStatus('order 1');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/purchase?order_id=order%201',
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    );

    fetchMock.mockReturnValueOnce(
      json(404, { code: 'not_found', message: 'purchase not found' }),
    );
    fetchMock.mockReturnValueOnce(json(200, { purchases: [] }));
    expect(await api.purchases()).toEqual({ purchases: [] });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/purchases',
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    );

    fetchMock.mockReturnValueOnce(
      json(200, {
        entitlement_id: 'entitlement-1',
        access_secret: 'secret-1',
        expires_at: '2026-12-01T00:00:00.000Z',
      }),
    );
    await api.redeemClaim('code-1');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/claims/redeem',
      expect.objectContaining({
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ claim_code: 'code-1' }),
      }),
    );
  });

  it('reads the purchase list after a status read migrates a legacy cookie', async () => {
    const purchases = [
      {
        order_id: 'order-1',
        offer_name: 'Starter',
        created_at: '2026-12-01T00:00:00.000Z',
        payment_status: 'paid',
        fulfillment_status: 'fulfilled',
        claimed_at: null,
        access_active: false,
        use_link: null,
      },
    ];
    fetchMock
      .mockReturnValueOnce(
        json(200, {
          payment_status: 'paid',
          fulfillment_status: 'fulfilled',
          claim_code: null,
        }),
      )
      .mockReturnValueOnce(json(200, { purchases }));
    expect(await api.purchases()).toEqual({ purchases });
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
      '/v1/public/purchase',
      '/v1/public/purchases',
    ]);
  });

  it('checks a claim code preview without redeeming it', async () => {
    const preview = {
      name: 'Starter',
      description: 'A starter item',
      image_url: 'https://example.com/item.png',
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      seller_name: 'Willow Labs',
      endpoint_url: 'https://creator.example/api',
      created_at: '2026-12-01T00:00:00.000Z',
    };
    fetchMock.mockReturnValueOnce(json(200, preview));
    expect(await api.previewClaim('code-1')).toEqual(preview);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/claims/preview',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ claim_code: 'code-1' }),
      }),
    );
  });

  it('drives the recovery flow with the session bearer token', async () => {
    fetchMock.mockReturnValueOnce(json(202, { received: true }));
    await api.requestRecovery('buyer@example.com');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/purchase-recovery',
      expect.objectContaining({
        body: JSON.stringify({ email: 'buyer@example.com' }),
      }),
    );

    fetchMock.mockReturnValueOnce(json(200, { recovery_session: 'session-1' }));
    expect(await api.verifyRecovery('buyer@example.com', '123456')).toEqual({
      recovery_session: 'session-1',
    });

    fetchMock.mockReturnValueOnce(json(200, { orders: [] }));
    expect(await api.recoveryOrders('session-1')).toEqual({ orders: [] });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/purchase-recovery/orders',
      expect.objectContaining({
        headers: { authorization: 'Bearer session-1' },
      }),
    );

    fetchMock.mockReturnValueOnce(json(200, { received: true }));
    expect(await api.recoveryHandle('session-1', 'order-1')).toEqual({
      received: true,
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/purchase-recovery/handle',
      expect.objectContaining({
        method: 'POST',
        headers: {
          authorization: 'Bearer session-1',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ order_id: 'order-1' }),
      }),
    );
  });
});
