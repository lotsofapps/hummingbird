import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBuyerServer } from './server.js';

type Received = {
  method?: string | undefined;
  url?: string | undefined;
  headers: IncomingMessage['headers'];
  body: string;
};

async function upstream(
  handler: (received: Received, response: ServerResponse) => void,
): Promise<{
  close(): Promise<void>;
  url: string;
  received: Received[];
}> {
  const received: Received[] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on('end', () => {
      const entry: Received = {
        method: request.method,
        url: request.url,
        headers: request.headers,
        body,
      };
      received.push(entry);
      handler(entry, response);
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address !== 'object') throw new Error('no address');
  return {
    url: `http://127.0.0.1:${address.port}`,
    received,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

function rawRequest(
  base: string,
  path: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
  const payload = options.body ?? '';
  const headers: Record<string, string> = {
    ...options.headers,
    ...(options.body !== undefined
      ? { 'content-length': String(Buffer.byteLength(payload)) }
      : {}),
  };
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      new URL(base),
      { method: options.method ?? 'GET', path, headers },
      (response) => {
        let body = '';
        response.on('data', (chunk: Buffer) => {
          body += chunk.toString();
        });
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body,
          }),
        );
      },
    );
    request.on('error', reject);
    request.end(payload);
  });
}

function clientDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'buyer-client-'));
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(
    join(dir, 'index.html'),
    '<!doctype html><div id="root">buyer</div>',
  );
  writeFileSync(join(dir, 'assets', 'app.js'), 'console.log("buyer")');
  return dir;
}

const servers: { close(): Promise<void> }[] = [];
const dirs: string[] = [];
afterEach(async () => {
  while (servers.length > 0) await servers.pop()!.close();
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function setup(
  options: {
    version?: string;
    commit?: string;
    creatorApiUpstream?: string;
    upstreamTimeoutMs?: number;
  } = {},
): ReturnType<typeof createBuyerServer> {
  const dir = clientDir();
  dirs.push(dir);
  const buyer = createBuyerServer({ clientDir: dir, ...options });
  servers.push(buyer);
  return buyer;
}

describe('buyer static server', () => {
  it('serves the SPA shell and cache headers for hashed assets', async () => {
    const { url } = await setup().listen(0, '127.0.0.1');
    for (const path of [
      '/',
      '/p/project',
      '/buy/item',
      '/buy',
      '/purchase',
      '/purchases',
      '/recover',
      '/redeem',
      '/ticket/token',
    ]) {
      const response = await fetch(`${url}${path}`);
      expect(response.status, path).toBe(200);
      expect(await response.text()).toContain('buyer');
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
    const asset = await fetch(`${url}/assets/app.js`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    );
    expect(asset.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await asset.text()).toContain('buyer');
    expect((await fetch(`${url}/missing.js`)).status).toBe(404);
    expect((await fetch(`${url}/v1/other`)).status).toBe(404);
    expect((await fetch(`${url}/buy/x`, { method: 'POST' })).status).toBe(405);
  });

  it('serves bundled theme art under /media/defaults', async () => {
    const dir = clientDir();
    dirs.push(dir);
    mkdirSync(join(dir, 'media', 'defaults'), { recursive: true });
    writeFileSync(join(dir, 'media', 'defaults', 'slip-cover.svg'), '<svg/>');
    const buyer = createBuyerServer({ clientDir: dir });
    servers.push(buyer);
    const { url } = await buyer.listen(0, '127.0.0.1');
    const art = await fetch(`${url}/media/defaults/slip-cover.svg`);
    expect(art.status).toBe(200);
    expect(art.headers.get('content-type')).toBe('image/svg+xml');
    expect(art.headers.get('cache-control')).toBe('no-store');
    expect(art.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await art.text()).toBe('<svg/>');
    expect(
      (await fetch(`${url}/media/defaults/missing-cover.svg`)).status,
    ).toBe(404);
  });

  it('answers health and version without caching', async () => {
    const { url } = await setup({
      version: '1.2.3',
      commit: 'abc123',
    }).listen(0, '127.0.0.1');
    for (const path of ['/healthz', '/readyz']) {
      const response = await fetch(`${url}${path}`);
      expect(response.status, path).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual({ status: 'ok' });
    }
    const version = await fetch(`${url}/version`);
    expect(version.status).toBe(200);
    expect(version.headers.get('cache-control')).toBe('no-store');
    expect(await version.json()).toEqual({
      version: '1.2.3',
      commit: 'abc123',
    });
    const refused = await fetch(`${url}/healthz`, { method: 'POST' });
    expect(refused.status).toBe(405);
  });
});

describe('buyer server proxy', () => {
  it('proxies public routes and paid notices with headers and cookies intact', async () => {
    const creator = await upstream((_received, response) => {
      response.writeHead(200, {
        'content-type': 'application/json',
        'set-cookie': [
          'hb_purchase=one; Path=/v1/public; HttpOnly',
          'hb_purchase=two; Path=/v1/public; HttpOnly',
        ],
      });
      response.end('{"ok":true}');
    });
    servers.push(creator);
    const buyer = setup({ creatorApiUpstream: creator.url });
    const { url } = await buyer.listen(0, '127.0.0.1');

    const checkout = await rawRequest(url, '/v1/public/checkouts?x=1', {
      method: 'POST',
      headers: {
        host: 'buyer.example',
        origin: 'https://buyer.example',
        cookie: 'hb_purchase=old',
        'content-type': 'application/json',
        'x-forwarded-proto': 'https',
        'x-forwarded-for': '198.51.100.1',
        'cf-connecting-ip': '203.0.113.5',
      },
      body: '{"x":1}',
    });
    expect(checkout.status).toBe(200);
    expect(JSON.parse(checkout.body)).toEqual({ ok: true });
    expect(checkout.headers['set-cookie']).toEqual([
      'hb_purchase=one; Path=/v1/public; HttpOnly',
      'hb_purchase=two; Path=/v1/public; HttpOnly',
    ]);
    expect(creator.received[0]).toMatchObject({
      method: 'POST',
      url: '/v1/public/checkouts?x=1',
      body: '{"x":1}',
    });
    expect(creator.received[0]?.headers.host).toBe(new URL(creator.url).host);
    expect(creator.received[0]?.headers.origin).toBe('https://buyer.example');
    expect(creator.received[0]?.headers.cookie).toBe('hb_purchase=old');
    expect(creator.received[0]?.headers['x-forwarded-host']).toBe(
      'buyer.example',
    );
    expect(creator.received[0]?.headers['x-forwarded-proto']).toBe('https');
    expect(creator.received[0]?.headers['x-forwarded-for']).toBe(
      '198.51.100.1, 203.0.113.5',
    );

    const notice = await fetch(`${url}/v1/orders/order_1/paid-notice`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"paid":true}',
    });
    expect(notice.status).toBe(200);
    expect(creator.received[1]?.method).toBe('POST');
    expect(creator.received[1]?.url).toBe('/v1/orders/order_1/paid-notice');
    expect(creator.received[1]?.body).toBe('{"paid":true}');

    expect((await fetch(`${url}/v1/orders/order_1/paid-notice`)).status).toBe(
      404,
    );
    expect(
      (await fetch(`${url}/v1/orders/order_1/refund`, { method: 'POST' }))
        .status,
    ).toBe(404);
    expect((await fetch(`${url}/v1/other`)).status).toBe(404);
    expect(creator.received).toHaveLength(2);
  });

  it('answers 502 JSON when the upstream is missing or unreachable', async () => {
    const { url: missing } = await setup().listen(0, '127.0.0.1');
    for (const path of ['/v1/public/items/x', '/v1/orders/o/paid-notice']) {
      const response = await fetch(`${missing}${path}`, {
        method: path.includes('paid-notice') ? 'POST' : 'GET',
      });
      expect(response.status, path).toBe(502);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual({
        code: 'upstream_unavailable',
        message: 'The service is not reachable.',
      });
    }

    const { url: invalid } = await setup({
      creatorApiUpstream: 'ftp://creator.example',
    }).listen(0, '127.0.0.1');
    expect((await fetch(`${invalid}/v1/public/items/x`)).status).toBe(502);

    const { url: unreachable } = await setup({
      creatorApiUpstream: 'http://127.0.0.1:1',
    }).listen(0, '127.0.0.1');
    const response = await fetch(`${unreachable}/v1/public/items/x`);
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      code: 'upstream_unavailable',
    });
  });

  it('answers 504 JSON when the upstream times out', async () => {
    const creator = await upstream((_received, response) => {
      const timer = setTimeout(() => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end('{}');
      }, 1000);
      response.on('close', () => clearTimeout(timer));
    });
    servers.push(creator);
    const buyer = setup({
      creatorApiUpstream: creator.url,
      upstreamTimeoutMs: 30,
    });
    const { url } = await buyer.listen(0, '127.0.0.1');
    const response = await fetch(`${url}/v1/public/items/x`);
    expect(response.status).toBe(504);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      code: 'upstream_timeout',
      message: 'The service did not answer in time.',
    });
  });
});
