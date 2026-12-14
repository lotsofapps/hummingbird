import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, errorMessage } from './api';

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

describe('dashboard API client', () => {
  it('reads the signed-in creator with credentials', async () => {
    fetchMock.mockReturnValueOnce(json(200, { creator_id: 'creator-1' }));
    expect(await api.session()).toBe('creator-1');
    expect(fetchMock).toHaveBeenCalledWith('/auth/me', {
      method: 'GET',
      credentials: 'include',
      headers: {},
    });
  });

  it('treats 401 as signed out and other failures as errors', async () => {
    fetchMock.mockReturnValueOnce(
      json(401, { code: 'unauthorized', message: 'Not signed in' }),
    );
    expect(await api.session()).toBeNull();

    fetchMock.mockReturnValueOnce(
      json(503, { code: 'unavailable', message: 'Service unavailable' }),
    );
    await expect(api.session()).rejects.toMatchObject({
      status: 503,
      code: 'unavailable',
    });
  });

  it('reads item metadata from the creator endpoint without saving', async () => {
    fetchMock.mockReturnValueOnce(
      json(200, {
        name: 'Cover art',
        description: 'One cover',
        image_url: 'https://creator.example/cover.png',
      }),
    );
    const preview = await api.itemMetadataPreview({
      project_id: 'project-1',
      creator_connection_id: 'connection-1',
      product_ref: 'prod-1',
    });
    expect(preview).toEqual({
      name: 'Cover art',
      description: 'One cover',
      image_url: 'https://creator.example/cover.png',
    });
    expect(fetchMock).toHaveBeenCalledWith('/v1/items/metadata-preview', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        project_id: 'project-1',
        creator_connection_id: 'connection-1',
        product_ref: 'prod-1',
      }),
    });
  });

  it('asks the platform to probe the stored creator endpoint', async () => {
    fetchMock.mockReturnValueOnce(json(200, { reachable: true }));
    expect(await api.testCreatorEndpoint('project-1', 'connection-1')).toEqual({
      reachable: true,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/v1/connections/connection-1/test?project_id=project-1',
      { method: 'POST', credentials: 'include', headers: {} },
    );
  });

  it('sends a JSON body and maps an error envelope', async () => {
    fetchMock.mockReturnValueOnce(
      json(409, {
        code: 'conflict',
        message: 'already exists',
        request_id: 'req-1',
      }),
    );
    await expect(
      api.createPlan({
        project_id: 'project-1',
        name: 'starter',
        price_minor: 500,
        currency: 'USD',
        quota: 100,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: {},
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'conflict',
      message: 'already exists',
      requestId: 'req-1',
    });
    expect(fetchMock).toHaveBeenCalledWith('/v1/plans', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        project_id: 'project-1',
        name: 'starter',
        price_minor: 500,
        currency: 'USD',
        quota: 100,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: {},
      }),
    });
  });

  it('records one off-platform sale and reads the single claim code', async () => {
    const key = '9f2c0000-1111-4222-8333-444444444444';
    fetchMock.mockReturnValueOnce(json(200, { claim_code: 'HB-9F2C-4471' }));
    expect(
      await api.issueClaimCode('item-1', {
        project_id: 'project-1',
        idempotency_key: key,
        channel: 'wechat',
        amount_minor: 450,
      }),
    ).toEqual({ claim_code: 'HB-9F2C-4471' });
    expect(fetchMock).toHaveBeenLastCalledWith('/v1/items/item-1/claim-code', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        project_id: 'project-1',
        idempotency_key: key,
        channel: 'wechat',
        amount_minor: 450,
      }),
    });

    fetchMock.mockReturnValueOnce(json(200, { claim_code: 'HB-9F2C-4472' }));
    await api.issueClaimCode('item-1', {
      project_id: 'project-1',
      idempotency_key: key,
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/items/item-1/claim-code',
      expect.objectContaining({
        body: JSON.stringify({
          project_id: 'project-1',
          idempotency_key: key,
        }),
      }),
    );
  });

  it('posts actions without a body and reads a balance', async () => {
    fetchMock.mockReturnValueOnce(json(200, { id: 'item-1' }));
    await api.publishItem('project-1', 'item-1');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/items/item-1/publish?project_id=project-1',
      {
        method: 'POST',
        credentials: 'include',
        headers: {},
      },
    );

    fetchMock.mockReturnValueOnce(
      json(200, { remaining: 7, held: 5, state: 'active' }),
    );
    expect(await api.balance('project-1', 'entitlement-1')).toEqual({
      remaining: 7,
      held: 5,
      state: 'active',
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/entitlements/entitlement-1/balance?project_id=project-1',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('reads projects and scopes every collection read to one', async () => {
    fetchMock.mockReturnValueOnce(
      json(200, [
        {
          id: 'project-1',
          name: 'Default',
          state: 'live',
          endpoint_count: 1,
          plan_count: 2,
          item_count: 3,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ]),
    );
    expect(await api.listProjects()).toEqual([
      expect.objectContaining({ id: 'project-1', item_count: 3 }),
    ]);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/projects',
      expect.objectContaining({ method: 'GET' }),
    );

    fetchMock.mockReturnValueOnce(json(200, []));
    await api.listPlans('project-1');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/plans?project_id=project-1',
      expect.objectContaining({ method: 'GET' }),
    );

    fetchMock.mockReturnValueOnce(json(200, []));
    await api.listItems('project-1');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/items?project_id=project-1',
      expect.objectContaining({ method: 'GET' }),
    );

    fetchMock.mockReturnValueOnce(json(200, []));
    await api.listOrders('project-1', 25);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/orders?project_id=project-1&limit=25',
      expect.objectContaining({ method: 'GET' }),
    );

    fetchMock.mockReturnValueOnce(json(200, []));
    await api.listClaims('project-1', 25);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/claims?project_id=project-1&limit=25',
      expect.objectContaining({ method: 'GET' }),
    );

    fetchMock.mockReturnValueOnce(json(200, []));
    await api.listEntitlements('project-1', 25);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/entitlements?project_id=project-1&limit=25',
      expect.objectContaining({ method: 'GET' }),
    );

    fetchMock.mockReturnValueOnce(json(200, []));
    await api.listAudit('project-1', 25);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/audit?project_id=project-1&limit=25',
      expect.objectContaining({ method: 'GET' }),
    );

    fetchMock.mockReturnValueOnce(json(200, { alerts: [] }));
    await api.listAlerts('project-1', 25);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/alerts?project_id=project-1&limit=25',
      expect.objectContaining({ method: 'GET' }),
    );

    fetchMock.mockReturnValueOnce(
      json(200, { creator_connections: [], provider_connections: [] }),
    );
    await api.listConnections('project-1');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/connections?project_id=project-1',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('creates, renames and archives a project', async () => {
    fetchMock.mockReturnValueOnce(
      json(201, {
        id: 'project-1',
        name: 'Default',
        state: 'live',
        endpoint_count: 0,
        plan_count: 0,
        item_count: 0,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      }),
    );
    await api.createProject({ name: 'Default' });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/projects',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ name: 'Default' }),
      }),
    );

    fetchMock.mockReturnValueOnce(
      json(200, {
        id: 'project-1',
        name: 'Renamed',
        state: 'live',
        endpoint_count: 0,
        plan_count: 0,
        item_count: 0,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      }),
    );
    await api.renameProject('project-1', { name: 'Renamed' });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/projects/project-1',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ name: 'Renamed' }),
      }),
    );

    fetchMock.mockReturnValueOnce(
      json(200, {
        id: 'project-1',
        name: 'Renamed',
        state: 'archived',
        endpoint_count: 0,
        plan_count: 0,
        item_count: 0,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      }),
    );
    await api.archiveProject('project-1');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/projects/project-1/archive',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('quotes provider fees with the optional region filters', async () => {
    fetchMock.mockReturnValueOnce(
      json(200, { price_minor: 500, currency: 'USD', quotes: [] }),
    );
    expect(
      await api.quoteFees({
        price_minor: 500,
        currency: 'USD',
        country: 'US',
        buyer_region: 'CA',
      }),
    ).toEqual({ price_minor: 500, currency: 'USD', quotes: [] });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/provider-fees?price_minor=500&currency=USD&country=US&buyer_region=CA',
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    );

    fetchMock.mockReturnValueOnce(
      json(200, { price_minor: 500, currency: 'USD', quotes: [] }),
    );
    await api.quoteFees({ price_minor: 500, currency: 'USD' });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/provider-fees?price_minor=500&currency=USD',
      expect.objectContaining({ method: 'GET' }),
    );
  });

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

  it('completes a 204 response without parsing a body', async () => {
    fetchMock.mockReturnValueOnce(
      Promise.resolve(new Response(null, { status: 204 })),
    );
    await expect(api.logout()).resolves.toBeUndefined();
  });

  it('appends the request id to an error message', () => {
    const error = new ApiError(
      503,
      'unavailable',
      'Service unavailable',
      'req-9',
    );
    expect(errorMessage(error)).toBe('Service unavailable (request req-9)');
    expect(errorMessage(new Error('network'))).toBe('network');
  });
});
