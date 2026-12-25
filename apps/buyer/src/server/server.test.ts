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
import type { PublicItem, PublicProject } from '@hummingbird/contracts';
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

function publicItem(overrides: Partial<PublicItem> = {}): PublicItem {
  return {
    slug: 'pro',
    name: 'Northline Pro',
    description: 'Turn sketches into maps.',
    image_url: '',
    cover_url: 'https://img.example/offer.svg',
    video_url: null,
    gallery_urls: ['https://img.example/g1.svg'],
    price_minor: 2000,
    currency: 'USD',
    quota: 500,
    quota_unit: 'credits',
    validity_seconds: 2_592_000,
    endpoint_url: 'https://api.northline.example/maps',
    seller_name: 'Northline',
    operations: {},
    availability: 'available',
    available: true,
    unavailable_reason: null,
    purchasable: true,
    offer_state: 'published',
    gallery_layout: null,
    offer_position: 1,
    project: {
      public_id: 'pubProject01',
      name: 'Northline Maps',
      status: 'live',
      theme: 'slip',
      accent: 'rust',
      mark_url: null,
      cover_url: null,
      intro_video_url: null,
      list_layout: null,
      cover_style: null,
    },
    ...overrides,
  };
}

function publicProject(overrides: Partial<PublicProject> = {}): PublicProject {
  return {
    public_id: 'pubProject01',
    name: 'Northline Maps',
    seller_name: 'Northline',
    theme: 'slip',
    accent: 'rust',
    mark_url: null,
    cover_url: null,
    intro_video_url: null,
    list_layout: null,
    cover_style: null,
    offers: [],
    ...overrides,
  };
}

function json(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  response.writeHead(status, {
    'content-type': 'application/json',
    ...headers,
  });
  response.end(JSON.stringify(body));
}

describe('buyer server', () => {
  it('serves the SPA shell and cache headers for hashed assets', async () => {
    const dir = clientDir();
    const buyer = createBuyerServer({ clientDir: dir });
    servers.push(buyer);
    const { url } = await buyer.listen(0, '127.0.0.1');
    try {
      for (const path of [
        '/',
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
      expect(await asset.text()).toContain('buyer');
      expect((await fetch(`${url}/missing.js`)).status).toBe(404);
      expect((await rawRequest(url, '/../secret')).status).toBe(400);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves bundled theme art under /media/defaults', async () => {
    const dir = clientDir();
    mkdirSync(join(dir, 'media', 'defaults'), { recursive: true });
    writeFileSync(join(dir, 'media', 'defaults', 'slip-cover.svg'), '<svg/>');
    const buyer = createBuyerServer({ clientDir: dir });
    servers.push(buyer);
    const { url } = await buyer.listen(0, '127.0.0.1');
    try {
      const art = await fetch(`${url}/media/defaults/slip-cover.svg`);
      expect(art.status).toBe(200);
      expect(art.headers.get('content-type')).toBe('image/svg+xml');
      expect(art.headers.get('cache-control')).toBe('no-store');
      expect(art.headers.get('x-content-type-options')).toBe('nosniff');
      expect(await art.text()).toBe('<svg/>');
      expect(
        (await fetch(`${url}/media/defaults/missing-cover.svg`)).status,
      ).toBe(404);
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
        'set-cookie': 'hb_purchase=handle; Path=/v1/public; HttpOnly',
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
          cookie: 'hb_purchase=old',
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
      expect(creator.received[0]?.headers.cookie).toBe('hb_purchase=old');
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

  it('server-renders the project page, HEAD, method refusal and not-available states', async () => {
    const dir = clientDir();
    const creator = await upstream((received, response) => {
      const path = received.url ?? '';
      if (path === '/v1/public/projects/pubProject01') {
        json(
          response,
          200,
          publicProject({
            theme: 'exhibit',
            accent: 'lime',
            mark_url: 'https://img.example/mark.svg',
            cover_url: 'https://img.example/cover.svg',
            intro_video_url: 'https://media.example/intro.mp4',
            offers: [
              {
                link_id: 'offerLink1234',
                slug: 'pro',
                name: 'Northline Pro',
                cover_url: 'https://img.example/offer.svg',
                price_minor: 2000,
                currency: 'USD',
                quota: 500,
                quota_unit: 'credits',
                validity_seconds: 2_592_000,
                availability: 'available',
                purchasable: true,
                gallery_layout: null,
                offer_position: 1,
              },
              {
                link_id: 'pausedLink12',
                slug: 'pass',
                name: 'Starter Pass',
                cover_url: null,
                price_minor: 500,
                currency: 'USD',
                quota: 100,
                quota_unit: 'credits',
                validity_seconds: 2_592_000,
                availability: 'unavailable',
                purchasable: false,
                gallery_layout: null,
                offer_position: 2,
              },
            ],
          }),
        );
        return;
      }
      json(response, 404, { code: 'not_found', message: 'No project' });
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
      const page = await fetch(`${url}/p/pubProject01`);
      expect(page.status).toBe(200);
      const html = await page.text();
      expect(html).toContain('<body class="t-exhibit acc-lime">');
      expect(html).toContain('Northline Maps');
      expect(html).toContain('Intro video');
      expect(html).toContain('2 offers');
      expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(page.headers.get('cache-control')).toBe('no-store');

      const head = await rawRequest(url, '/p/pubProject01', { method: 'HEAD' });
      expect(head.status).toBe(200);
      expect(head.body).toBe('');
      expect(Number(head.headers['content-length'])).toBeGreaterThan(0);

      const wrongMethod = await fetch(`${url}/p/pubProject01`, {
        method: 'POST',
      });
      expect(wrongMethod.status).toBe(405);
      expect(wrongMethod.headers.get('allow')).toBe('GET, HEAD');

      for (const path of ['/p/', '/p/missing', '/p/a/b']) {
        const missing = await fetch(`${url}${path}`);
        expect(missing.status, path).toBe(404);
        expect(await missing.text()).toContain('This page is not available.');
      }
      const upstreamPaths = creator.received.map((entry) => entry.url);
      expect(upstreamPaths.filter((path) => path === '/p/')).toEqual([]);
      expect(upstreamPaths).toContain('/v1/public/projects/missing');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('answers 502 when the project page upstream fails', async () => {
    const dir = clientDir();
    const creator = await upstream((_received, response) => {
      json(response, 500, { code: 'internal', message: 'Boom' });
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
      const response = await fetch(`${url}/p/pubProject01`);
      expect(response.status).toBe(502);
      expect(await response.text()).toBe('The service is not reachable.');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('server-renders the buy page, re-renders email errors and refuses paused or removed offers', async () => {
    const dir = clientDir();
    let liveItem = publicItem();
    const creator = await upstream((_received, response) => {
      const path = _received.url ?? '';
      if (path === '/v1/public/items/liveLink1') {
        json(response, 200, liveItem);
        return;
      }
      if (path === '/v1/public/items/pausedLink12') {
        json(
          response,
          200,
          publicItem({
            availability: 'unavailable',
            available: false,
            unavailable_reason: 'Down for maintenance',
            purchasable: false,
          }),
        );
        return;
      }
      if (path === '/v1/public/items/removedLink1') {
        json(response, 200, publicItem({ offer_state: 'removed' }));
        return;
      }
      if (path === '/v1/public/items/sandboxLink1') {
        json(
          response,
          200,
          publicItem({
            project: { ...publicItem().project, status: 'sandbox' },
          }),
        );
        return;
      }
      json(response, 404, { code: 'not_found', message: 'No item' });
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
      const page = await fetch(`${url}/buy/liveLink1`);
      expect(page.status).toBe(200);
      const html = await page.text();
      expect(html).toContain('<body class="t-slip acc-rust">');
      expect(html).toContain(
        'class="buyform" action="/buy/liveLink1" method="post" novalidate',
      );
      expect(html).toContain('Northline Pro');
      expect(html).toContain('name="idempotency_key"');

      const head = await rawRequest(url, '/buy/liveLink1', { method: 'HEAD' });
      expect(head.status).toBe(200);
      expect(head.body).toBe('');

      const wrongMethod = await fetch(`${url}/buy/liveLink1`, {
        method: 'PUT',
      });
      expect(wrongMethod.status).toBe(405);
      expect(wrongMethod.headers.get('allow')).toBe('GET, HEAD, POST');

      const badEmail = await rawRequest(url, '/buy/liveLink1', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'email=not-an-email',
      });
      expect(badEmail.status).toBe(400);
      expect(badEmail.body).toContain('Check that email address.');
      expect(badEmail.body).toContain('value="not-an-email"');
      expect(badEmail.body).toContain('aria-invalid="true"');
      expect(badEmail.body).toContain('aria-describedby="email-error"');

      const paused = await fetch(`${url}/buy/pausedLink12`);
      expect(paused.status).toBe(200);
      const pausedHtml = await paused.text();
      expect(pausedHtml).toContain('Not available right now');
      expect(pausedHtml).toContain('Down for maintenance');
      expect(pausedHtml).not.toContain('class="buyform"');

      const removed = await fetch(`${url}/buy/removedLink1`);
      expect(removed.status).toBe(404);
      expect(await removed.text()).toContain('This offer is no longer sold.');

      const sandbox = await fetch(`${url}/buy/sandboxLink1`);
      expect(sandbox.status).toBe(404);
      expect(await sandbox.text()).toContain('This page is not available.');

      const unknown = await fetch(`${url}/buy/missingLink12`);
      expect(unknown.status).toBe(404);
      expect(await unknown.text()).toContain('This offer is no longer sold.');

      const pausedPost = await rawRequest(url, '/buy/pausedLink12', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: '',
      });
      expect(pausedPost.status).toBe(200);
      expect(pausedPost.body).toContain('Not available right now');

      const tooLarge = await rawRequest(url, '/buy/liveLink1', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: `email=${'a'.repeat(17_000)}@example.com`,
      });
      expect(tooLarge.status).toBe(400);
      expect(tooLarge.body).toBe('Bad request');
      expect(
        creator.received.some((entry) => entry.url === '/v1/public/checkouts'),
      ).toBe(false);

      liveItem = publicItem({
        offer_state: 'removed',
      });
      const latestRemoved = await rawRequest(url, '/buy/liveLink1', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: '',
      });
      expect(latestRemoved.status).toBe(404);
      expect(latestRemoved.body).toContain('This offer is no longer sold.');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('re-checks availability on Try again without starting checkout', async () => {
    const dir = clientDir();
    let current = publicItem({
      availability: 'unknown',
      available: false,
      unavailable_reason: null,
      purchasable: false,
    });
    const creator = await upstream((received, response) => {
      const path = received.url ?? '';
      if (path === '/v1/public/items/unknownLink1') {
        json(response, 200, current);
        return;
      }
      if (path === '/v1/public/checkouts' && received.method === 'POST') {
        json(response, 200, {
          checkout_url: 'https://pay.example/checkout/1',
        });
        return;
      }
      json(response, 404, { code: 'not_found', message: 'No item' });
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
    const key = '33333333-3333-4333-8333-333333333333';
    const checkoutCalls = () =>
      creator.received.filter((entry) => entry.url === '/v1/public/checkouts')
        .length;
    try {
      const get = await fetch(`${url}/buy/unknownLink1`);
      expect(get.status).toBe(200);
      const getHtml = await get.text();
      expect(getHtml).toContain('<form class="buyform"');
      expect(getHtml).toContain('name="retry" value="1"');
      expect(getHtml).toContain('Try again');
      expect(getHtml).toContain('could not be reached');
      expect(getHtml).not.toContain('Not available right now');

      const retryUnknown = await rawRequest(url, '/buy/unknownLink1', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: `retry=1&email=keep%40example.com&idempotency_key=${key}`,
      });
      expect(retryUnknown.status).toBe(200);
      expect(retryUnknown.body).toContain('Try again');
      expect(retryUnknown.body).toContain('value="keep@example.com"');
      expect(checkoutCalls()).toBe(0);

      current = publicItem();
      const retryAvailable = await rawRequest(url, '/buy/unknownLink1', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: `retry=1&idempotency_key=${key}`,
      });
      expect(retryAvailable.status).toBe(200);
      expect(retryAvailable.body).toContain('Buy now');
      expect(retryAvailable.body).not.toContain('Try again');
      expect(checkoutCalls()).toBe(0);

      const bought = await rawRequest(url, '/buy/unknownLink1', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: `idempotency_key=${key}`,
      });
      expect(bought.status).toBe(303);
      expect(bought.headers.location).toBe('https://pay.example/checkout/1');
      expect(checkoutCalls()).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('posts checkout to the creator API, forwards cookies and redirects to checkout', async () => {
    const dir = clientDir();
    const checkoutReplies: {
      status: number;
      body: unknown;
      headers?: Record<string, string>;
    }[] = [
      {
        status: 200,
        body: { checkout_url: 'https://pay.example/checkout/1' },
        headers: {
          'set-cookie': 'hb_purchase=handle; Path=/v1/public; HttpOnly',
        },
      },
      {
        status: 400,
        body: { message: 'That coupon is not valid.' },
      },
      {
        status: 500,
        body: {},
      },
      {
        status: 200,
        body: {},
      },
    ];
    const creator = await upstream((received, response) => {
      const path = received.url ?? '';
      if (path === '/v1/public/items/liveLink1') {
        json(response, 200, publicItem());
        return;
      }
      if (path === '/v1/public/checkouts' && received.method === 'POST') {
        const reply = checkoutReplies.shift();
        if (!reply) {
          json(response, 500, {});
          return;
        }
        response.writeHead(reply.status, {
          'content-type': 'application/json',
          ...(reply.headers ?? {}),
        });
        response.end(JSON.stringify(reply.body));
        return;
      }
      json(response, 404, { code: 'not_found', message: 'No item' });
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
      const key = '11111111-1111-4111-8111-111111111111';
      const created = await rawRequest(url, '/buy/liveLink1', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          cookie: 'hb_existing=1',
          host: 'buyer.example',
          'x-forwarded-proto': 'https',
        },
        body: `email=buyer%40example.com&idempotency_key=${key}`,
      });
      expect(created.status).toBe(303);
      expect(created.headers.location).toBe('https://pay.example/checkout/1');
      expect(String(created.headers['set-cookie'])).toContain(
        'hb_purchase=handle',
      );
      const checkout = creator.received.find(
        (entry) => entry.url === '/v1/public/checkouts',
      );
      expect(checkout?.method).toBe('POST');
      expect(JSON.parse(checkout?.body ?? '{}')).toEqual({
        sellable_item_link_id: 'liveLink1',
        idempotency_key: key,
        recovery_email: 'buyer@example.com',
      });
      expect(checkout?.headers.cookie).toBe('hb_existing=1');
      expect(checkout?.headers['x-forwarded-proto']).toBe('https');
      expect(checkout?.headers['x-forwarded-host']).toBe('buyer.example');

      const refused = await rawRequest(url, '/buy/liveLink1', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'email=',
      });
      expect(refused.status).toBe(400);
      expect(refused.body).toContain('Checkout did not start');
      expect(refused.body).toContain('That coupon is not valid.');
      const refusedBody = JSON.parse(
        creator.received.filter(
          (entry) => entry.url === '/v1/public/checkouts',
        )[1]?.body ?? '{}',
      ) as { idempotency_key: string };
      expect(refusedBody.idempotency_key).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );

      const failed = await rawRequest(url, '/buy/liveLink1', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: '',
      });
      expect(failed.status).toBe(502);
      expect(failed.body).toContain('Checkout did not start');

      const noRedirect = await rawRequest(url, '/buy/liveLink1', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: '',
      });
      expect(noRedirect.status).toBe(502);
      expect(noRedirect.body).toBe('The service is not reachable.');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns 502 for a buy page when the creator API is unavailable', async () => {
    const dir = clientDir();
    const buyer = createBuyerServer({
      clientDir: dir,
      creatorApiUpstream: 'http://127.0.0.1:1',
    });
    servers.push(buyer);
    const { url } = await buyer.listen(0, '127.0.0.1');
    try {
      const get = await fetch(`${url}/buy/liveLink1`);
      expect(get.status).toBe(502);
      expect(await get.text()).toBe('The service is not reachable.');
      const post = await rawRequest(url, '/buy/liveLink1', {
        method: 'POST',
        body: '',
      });
      expect(post.status).toBe(502);
      expect(post.body).toBe('The service is not reachable.');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
