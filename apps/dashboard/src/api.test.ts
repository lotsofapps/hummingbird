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

  it('asks the platform to test the stored creator endpoint', async () => {
    const view = {
      checks: [
        {
          kind: 'availability' as const,
          mode: 'live' as const,
          passed: true,
          outcome: 'available' as const,
          message: 'The service answered available.',
        },
      ],
    };
    fetchMock.mockReturnValueOnce(json(200, view));
    expect(await api.testCreatorEndpoint('project-1', 'connection-1')).toEqual(
      view,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/v1/connections/connection-1/test?project_id=project-1',
      { method: 'POST', credentials: 'include', headers: {} },
    );
  });

  it('saves the endpoint URL and regenerates its service secret', async () => {
    fetchMock.mockReturnValueOnce(
      json(201, {
        connection_id: 'connection-1',
        service_secret: 'secret-1',
      }),
    );
    expect(
      await api.saveCreatorEndpoint({
        projectId: 'project-1',
        endpointUrl: 'https://creator.example/api',
      }),
    ).toEqual({ connection_id: 'connection-1', service_secret: 'secret-1' });
    expect(fetchMock).toHaveBeenLastCalledWith('/v1/connections', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        project_id: 'project-1',
        endpoint_url: 'https://creator.example/api',
      }),
    });

    fetchMock.mockReturnValueOnce(json(200, { connection_id: 'connection-1' }));
    expect(
      await api.saveCreatorEndpoint({
        id: 'connection-1',
        projectId: 'project-1',
        endpointUrl: 'https://moved.example/api',
      }),
    ).toEqual({ connection_id: 'connection-1' });
    expect(fetchMock).toHaveBeenLastCalledWith('/v1/connections/connection-1', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        project_id: 'project-1',
        endpoint_url: 'https://moved.example/api',
      }),
    });

    fetchMock.mockReturnValueOnce(
      json(200, {
        connection_id: 'connection-1',
        service_secret: 'secret-2',
      }),
    );
    expect(
      await api.regenerateCreatorServiceSecret('project-1', 'connection-1'),
    ).toEqual({ connection_id: 'connection-1', service_secret: 'secret-2' });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/connections/connection-1/secret?project_id=project-1',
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

  it('renames and deletes a plan by encoded name and project', async () => {
    fetchMock.mockReturnValueOnce(json(200, { name: 'Growth', id: 'plan-1' }));
    await api.renamePlan('Starter Plan', {
      project_id: 'project-1',
      name: 'Growth',
    });
    expect(fetchMock).toHaveBeenLastCalledWith('/v1/plans/Starter%20Plan', {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ project_id: 'project-1', name: 'Growth' }),
    });

    fetchMock.mockReturnValueOnce(json(200, { name: 'Growth', versions: 2 }));
    expect(await api.deletePlan('Starter Plan', 'project-1')).toEqual({
      name: 'Growth',
      versions: 2,
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/plans/Starter%20Plan?project_id=project-1',
      {
        method: 'DELETE',
        credentials: 'include',
        headers: {},
      },
    );
  });

  it('records one off-platform sale and reads the single claim code', async () => {
    const key = '9f2c0000-1111-4222-8333-444444444444';
    fetchMock.mockReturnValueOnce(json(200, { claim_code: 'HB-9F2C-4471' }));
    expect(
      await api.issueClaimCode('item-1', {
        project_id: 'project-1',
        idempotency_key: key,
        payment_code: 'WX-2026-000123',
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
        payment_code: 'WX-2026-000123',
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

  it('creates, lists and revokes an item-scoped integration link', async () => {
    fetchMock.mockReturnValueOnce(
      json(201, {
        id: 'link-1',
        link: 'https://buyer.example/v1/public/integrations/token-12345678901234567890/claim-code',
        created_at: '2026-12-16T10:00:00.000Z',
      }),
    );
    await expect(
      api.createIntegrationLink('project-1', 'item-1'),
    ).resolves.toMatchObject({ id: 'link-1' });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/items/item-1/integration-links',
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ project_id: 'project-1' }),
      },
    );

    fetchMock.mockReturnValueOnce(
      json(200, {
        integration_links: [
          {
            id: 'link-1',
            created_at: '2026-12-16T10:00:00.000Z',
            revoked_at: null,
          },
        ],
      }),
    );
    await expect(
      api.listIntegrationLinks('project-1', 'item-1'),
    ).resolves.toMatchObject({ integration_links: [{ id: 'link-1' }] });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/items/item-1/integration-links?project_id=project-1',
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    );

    fetchMock.mockReturnValueOnce({
      ok: true,
      status: 204,
      json: async () => null,
    } as Response);
    await api.revokeIntegrationLink('project-1', 'link-1');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/integration-links/link-1?project_id=project-1',
      expect.objectContaining({ method: 'DELETE', credentials: 'include' }),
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

    fetchMock.mockReturnValueOnce(json(200, { creator_connections: [] }));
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
    await api.unarchiveProject('project-1');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/projects/project-1/unarchive',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('reads the buyer page base for offer links', async () => {
    fetchMock.mockReturnValueOnce(
      json(200, { buyer_url: 'https://buyer.example' }),
    );
    expect(await api.publicConfig()).toEqual({
      buyer_url: 'https://buyer.example',
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/v1/public/config',
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    );
  });

  it('reads and saves the masked notification email', async () => {
    fetchMock.mockReturnValueOnce(json(200, { email: 'y***@northline.dev' }));
    expect(await api.getNotification()).toEqual({
      email: 'y***@northline.dev',
    });
    expect(fetchMock).toHaveBeenLastCalledWith('/v1/notifications', {
      method: 'GET',
      credentials: 'include',
      headers: {},
    });

    fetchMock.mockReturnValueOnce(json(200, { email: null }));
    expect(await api.setNotification(null)).toEqual({ email: null });
    expect(fetchMock).toHaveBeenLastCalledWith('/v1/notifications', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: null }),
    });
  });

  it('completes a 204 response without parsing a body', async () => {
    fetchMock.mockReturnValueOnce(
      Promise.resolve(new Response(null, { status: 204 })),
    );
    await expect(api.logout()).resolves.toBeUndefined();
  });

  it('appends the request id to an error message', () => {
    const error = new ApiError({
      status: 503,
      code: 'unavailable',
      message: 'Service unavailable',
      requestId: 'req-9',
    });
    expect(errorMessage(error)).toBe('Service unavailable (request req-9)');
    expect(errorMessage(new Error('network'))).toBe('network');
  });
});
