import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequest, type PagesContext } from '../functions/[[path]]';

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

const env = { CREATOR_API_UPSTREAM: 'https://api.example' };

function context(
  path: string,
  init: RequestInit = {},
  next: () => Promise<Response> = () => Promise.resolve(new Response('next')),
  pagesEnv: PagesContext['env'] = env,
): PagesContext {
  return {
    request: new Request(`https://buyer.example${path}`, init),
    env: pagesEnv,
    next,
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('buyer Pages Function', () => {
  it('serves static routes and unknown v1 routes without calling the API', async () => {
    const next = vi.fn(() => Promise.resolve(new Response('shell')));
    const page = await onRequest(context('/p/project', {}, next));
    expect(await page.text()).toBe('shell');
    expect(next).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();

    const missing = await onRequest(context('/v1/other', {}, next));
    expect(missing.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers health and version without caching', async () => {
    for (const path of ['/healthz', '/readyz']) {
      const response = await onRequest(context(path));
      expect(response.status, path).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual({ status: 'ok' });
    }
    const version = await onRequest(
      context('/version', {}, undefined, {
        ...env,
        HB_VERSION: '1.2.3',
        HB_COMMIT: 'abc123',
      }),
    );
    expect(await version.json()).toEqual({
      version: '1.2.3',
      commit: 'abc123',
    });
    const refused = await onRequest(context('/readyz', { method: 'POST' }));
    expect(refused.status).toBe(405);
  });

  it('proxies public routes with cookies and x-forwarded headers intact', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const response = await onRequest(
      context('/v1/public/items/item-1?x=1', {
        headers: {
          cookie: 'hb_purchase=abc',
          host: 'buyer.example',
          'x-forwarded-proto': 'https',
          'cf-connecting-ip': '203.0.113.5',
        },
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [target, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(target)).toBe(
      'https://api.example/v1/public/items/item-1?x=1',
    );
    expect(init.method).toBe('GET');
    const headers = init.headers as Headers;
    expect(headers.get('cookie')).toBe('hb_purchase=abc');
    expect(headers.get('x-forwarded-proto')).toBe('https');
    expect(headers.get('x-forwarded-host')).toBe('buyer.example');
    expect(headers.get('x-forwarded-for')).toBe('203.0.113.5');
    expect(headers.get('host')).toBeNull();
  });

  it('forwards paid notices with method and body, and refuses other order routes', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const response = await onRequest(
      context('/v1/orders/order_1/paid-notice', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"paid":true}',
      }),
    );
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    const [target, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(target)).toBe(
      'https://api.example/v1/orders/order_1/paid-notice',
    );
    expect(init.method).toBe('POST');
    expect(new TextDecoder().decode(init.body as ArrayBuffer)).toBe(
      '{"paid":true}',
    );

    const getNotice = await onRequest(
      context('/v1/orders/order_1/paid-notice'),
    );
    expect(getNotice.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('preserves multiple Set-Cookie headers from the API', async () => {
    const upstreamHeaders = new Headers({ 'content-type': 'application/json' });
    upstreamHeaders.append('set-cookie', 'hb_purchase=one; Path=/; HttpOnly');
    upstreamHeaders.append('set-cookie', 'hb_purchase=two; Path=/; HttpOnly');
    fetchMock.mockResolvedValueOnce(
      new Response('{}', { status: 200, headers: upstreamHeaders }),
    );
    const response = await onRequest(
      context('/v1/public/checkouts', { method: 'POST' }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toEqual([
      'hb_purchase=one; Path=/; HttpOnly',
      'hb_purchase=two; Path=/; HttpOnly',
    ]);
  });

  it('answers 502 and 504 JSON when the upstream fails or times out', async () => {
    fetchMock.mockRejectedValueOnce(new Error('unreachable'));
    const unavailable = await onRequest(context('/v1/public/items/item-1'));
    expect(unavailable.status).toBe(502);
    expect(await unavailable.json()).toEqual({
      code: 'upstream_unavailable',
      message: 'The service is not reachable.',
    });

    const timeout = new Error('timed out');
    timeout.name = 'TimeoutError';
    fetchMock.mockRejectedValueOnce(timeout);
    const timedOut = await onRequest(context('/v1/public/items/item-1'));
    expect(timedOut.status).toBe(504);
    expect(await timedOut.json()).toEqual({
      code: 'upstream_timeout',
      message: 'The service did not answer in time.',
    });

    const missingEnv = await onRequest(
      context('/v1/public/items/item-1', {}, undefined, {}),
    );
    expect(missingEnv.status).toBe(502);
  });
});
