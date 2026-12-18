import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type IncomingHttpHeaders,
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
  server: ReturnType<typeof createServer>;
  url: string;
  received: Received[];
}> {
  const received: Received[] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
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
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address !== 'object') throw new Error('no address');
  return { server, url: `http://127.0.0.1:${address.port}`, received };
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
        response.on('data', (chunk) => (body += chunk));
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
afterEach(async () => {
  while (servers.length > 0) await servers.pop()!.close();
});

describe('buyer server', () => {
  it('serves the SPA shell and cache headers for hashed assets', async () => {
    const dir = clientDir();
    const buyer = createBuyerServer({ clientDir: dir });
    servers.push(buyer);
    const { url } = await buyer.listen(0, '127.0.0.1');
    try {
      for (const path of [
        '/',
        '/buy/item',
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
      expect(await asset.text()).toContain('buyer');
      expect((await fetch(`${url}/missing.js`)).status).toBe(404);
      expect((await rawRequest(url, '/../secret')).status).toBe(400);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('answers health and version without caching', async () => {
    const dir = clientDir();
    const buyer = createBuyerServer({
      clientDir: dir,
      version: '1.2.3',
      commit: 'abc123',
    });
    servers.push(buyer);
    const { url } = await buyer.listen(0, '127.0.0.1');
    try {
      for (const path of ['/healthz', '/readyz']) {
        const response = await fetch(`${url}${path}`);
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ status: 'ok' });
        expect(response.headers.get('cache-control')).toBe('no-store');
      }
      const version = await fetch(`${url}/version`);
      expect(await version.json()).toEqual({
        version: '1.2.3',
        commit: 'abc123',
      });
      expect((await fetch(`${url}/readyz`, { method: 'POST' })).status).toBe(
        405,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('proxies public routes and paid notice with headers and cookies intact', async () => {
    const dir = clientDir();
    const creator = await upstream((_received, response) => {
      response.writeHead(200, {
        'content-type': 'application/json',
        'set-cookie': 'fm_purchase=handle; Path=/v1/public; HttpOnly',
      });
      response.end('{"ok":true}');
    });
    servers.push({
      close: () =>
        new Promise((resolve) => creator.server.close(() => resolve())),
    });
    const buyer = createBuyerServer({
      clientDir: dir,
      creatorApiUpstream: creator.url,
    });
    servers.push(buyer);
    const { url } = await buyer.listen(0, '127.0.0.1');
    try {
      const checkout = await rawRequest(url, '/v1/public/checkouts', {
        method: 'POST',
        headers: {
          host: 'buyer.example',
          origin: 'https://buyer.example',
          cookie: 'fm_purchase=old',
          'content-type': 'application/json',
          'x-forwarded-proto': 'https',
        },
        body: '{"x":1}',
      });
      expect(checkout.status).toBe(200);
      expect(String(checkout.headers['set-cookie'])).toContain(
        'Path=/v1/public',
      );
      expect(creator.received[0]).toMatchObject({
        method: 'POST',
        url: '/v1/public/checkouts',
        body: '{"x":1}',
      });
      expect(creator.received[0]?.headers.host).toBe(new URL(creator.url).host);
      expect(creator.received[0]?.headers.origin).toBe('https://buyer.example');
      expect(creator.received[0]?.headers.cookie).toBe('fm_purchase=old');
      expect(creator.received[0]?.headers['x-forwarded-host']).toBe(
        'buyer.example',
      );
      expect(creator.received[0]?.headers['x-forwarded-proto']).toBe('https');
      expect(creator.received[0]?.headers['x-forwarded-for']).toBeTruthy();

      const notice = await fetch(`${url}/v1/orders/order-1/paid-notice`, {
        method: 'POST',
        body: '{}',
      });
      expect(notice.status).toBe(200);
      expect(creator.received[1]?.url).toBe('/v1/orders/order-1/paid-notice');

      const wrongMethod = await fetch(`${url}/v1/orders/order-1/paid-notice`);
      expect(wrongMethod.status).toBe(404);
      const otherOrder = await fetch(`${url}/v1/orders/order-1/refund`, {
        method: 'POST',
      });
      expect(otherOrder.status).toBe(404);
      expect(creator.received).toHaveLength(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('proxies public item lookup with the creator host, not the buyer host', async () => {
    const dir = clientDir();
    let creatorHost = '';
    const creator = await upstream((received, response) => {
      if (received.headers.host !== creatorHost) {
        response.writeHead(508, { 'content-type': 'text/plain' });
        response.end('loop detected');
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{"item":{"name":"Desk"}}');
    });
    creatorHost = new URL(creator.url).host;
    servers.push({
      close: () =>
        new Promise((resolve) => creator.server.close(() => resolve())),
    });
    const buyer = createBuyerServer({
      clientDir: dir,
      creatorApiUpstream: creator.url,
    });
    servers.push(buyer);
    const { url } = await buyer.listen(0, '127.0.0.1');
    try {
      const response = await rawRequest(url, '/v1/public/items/P7JuOMyfEJ8N', {
        headers: { host: 'hummingbird-buyer-sg.onrender.com' },
      });
      expect(response.status).toBe(200);
      expect(JSON.parse(response.body)).toEqual({
        item: { name: 'Desk' },
      });
      expect(creator.received).toHaveLength(1);
      expect(creator.received[0]?.headers.host).toBe(creatorHost);
      expect(creator.received[0]?.headers.host).not.toBe(
        'hummingbird-buyer-sg.onrender.com',
      );
      expect(creator.received[0]?.headers['x-forwarded-host']).toBe(
        'hummingbird-buyer-sg.onrender.com',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns a JSON 502 when the creator API is unreachable', async () => {
    const dir = clientDir();
    const buyer = createBuyerServer({
      clientDir: dir,
      creatorApiUpstream: 'http://127.0.0.1:1',
    });
    servers.push(buyer);
    const { url } = await buyer.listen(0, '127.0.0.1');
    try {
      const response = await fetch(`${url}/v1/public/items/a`);
      expect(response.status).toBe(502);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toMatchObject({
        code: 'upstream_unavailable',
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
