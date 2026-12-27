import { afterEach, describe, expect, it } from 'vitest';
import { platformOrigins } from './platform.js';
import type { FakeCreatorOptions, FakeCreatorServer } from './server.js';
import { createFakeCreator } from './server.js';

const token = 'fake-token';
const serviceSecret = 'fake-service-secret';

let fake: FakeCreatorServer | undefined;

afterEach(async () => {
  await fake?.close();
  fake = undefined;
});

async function start(options: FakeCreatorOptions = {}): Promise<string> {
  fake = createFakeCreator({
    apiToken: token,
    serviceSecret: serviceSecret,
    faults: true,
    ...options,
  });
  const { url } = await fake.listen();
  return url;
}

async function post(
  url: string,
  path: string,
  body: unknown,
  options: { authorization?: boolean; method?: string } = {},
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${url}${path}`, {
    method: options.method ?? 'POST',
    headers: {
      'content-type': 'application/json',
      ...(options.authorization === false
        ? {}
        : {
            authorization: `Bearer ${
              path.startsWith('/v1/') ? serviceSecret : token
            }`,
          }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function report(url: string) {
  return (await post(url, '/fake/report', undefined, { method: 'GET' }))
    .body as {
    calls: Record<string, number>;
    last_request: { method: string; path: string } | null;
    fault: { mode: string; remaining: number } | null;
  };
}

describe('fake-creator server', () => {
  it('serves each fault face and logs it under one run id', async () => {
    const lines: Record<string, unknown>[] = [];
    const url = await start({ log: (line) => lines.push(line) });

    for (const mode of ['500', '429'] as const) {
      await post(url, '/fake/fault', { mode, count: 1 });
      const response = await fetch(`${url}/v1/availability`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${serviceSecret}`,
          'content-type': 'application/json',
          'x-run-id': 'run-faults',
        },
        body: JSON.stringify({ product_ref: 'product-1' }),
      });
      expect(response.status, `the ${mode} face answers`).toBe(Number(mode));
    }

    // Every creator call writes one line, including the fault branches that
    // answer before the route handler runs. Both lines join the same run.
    expect(lines).toHaveLength(2);
    for (const line of lines)
      expect(line).toMatchObject({
        event: 'creator.request',
        run_id: 'run-faults',
        route: 'POST /v1/availability',
        outcome: 'refused',
      });
  });
  it('logs the run id with the answer it gives', async () => {
    const lines: Record<string, unknown>[] = [];
    const url = await start({ log: (line) => lines.push(line) });

    const response = await fetch(`${url}/v1/availability`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${serviceSecret}`,
        'content-type': 'application/json',
        'x-run-id': 'run-41',
      },
      body: JSON.stringify({ product_ref: 'product-1' }),
    });
    expect(response.status).toBe(200);

    expect(lines).toHaveLength(1);
    // The same shape as every service line: the standard frame, the run that
    // asked and the answer it got.
    expect(lines[0]).toMatchObject({
      ts: expect.any(String),
      level: 'info',
      service: 'fake-creator',
      event: 'creator.request',
      run_id: 'run-41',
      route: 'POST /v1/availability',
      outcome: 'ok',
    });
  });

  it('enforces the bearer token and serves the creator contract', async () => {
    const url = await start();

    const unauthorized = await post(
      url,
      '/v1/availability',
      { product_ref: 'product-1' },
      { authorization: false },
    );
    expect(unauthorized.status).toBe(401);

    const oldPath = await post(url, '/creator/v1/availability', {
      product_ref: 'product-1',
    });
    expect(oldPath.status).toBe(404);

    const availability = await post(url, '/v1/availability', {
      product_ref: 'product-1',
    });
    expect(availability.status).toBe(200);
    expect(availability.body).toEqual({ available: true });

    const probe = await post(url, '/v1/availability', {
      product_ref: 'probe',
    });
    expect(probe.status).toBe(200);
    expect(probe.body).toEqual({ available: true });

    for (const retired of [
      '/v1/metadata',
      '/v1/reservations',
      '/v1/reservations/confirm',
    ]) {
      const gone = await post(url, retired, { product_ref: 'product-1' });
      expect(gone.status, `${retired} is gone`).toBe(404);
    }
  });

  it('applies a 500 fault to exactly the next creator calls', async () => {
    const url = await start();
    const armed = await post(url, '/fake/fault', { mode: '500', count: 2 });
    expect(armed.body).toEqual({ mode: '500', count: 2 });

    const paths = ['/v1/availability', '/v1/availability', '/v1/availability'];
    const responses = [];
    for (const path of paths)
      responses.push(await post(url, path, { product_ref: 'product-1' }));
    expect(responses.map((response) => response.status)).toEqual([
      500, 500, 200,
    ]);
    expect((await report(url)).fault).toBeNull();
  });

  it('applies a 429 fault to the next creator call', async () => {
    const url = await start();
    await post(url, '/fake/fault', { mode: '429', count: 1 });
    const refused = await post(url, '/v1/availability', {
      product_ref: 'product-1',
    });
    expect(refused.status).toBe(429);
    const accepted = await post(url, '/v1/availability', {
      product_ref: 'product-1',
    });
    expect(accepted.status).toBe(200);
  });

  it('delays a slow creator call past the client timeout', async () => {
    const url = await start({ slowDelayMs: 80 });
    await post(url, '/fake/fault', { mode: 'slow', count: 1 });
    const started = Date.now();
    const response = await post(url, '/v1/availability', {
      product_ref: 'product-1',
    });
    expect(response.status).toBe(200);
    expect(Date.now() - started).toBeGreaterThanOrEqual(80);
  });

  it('resets an armed fault on request', async () => {
    const url = await start();
    await post(url, '/fake/fault', { mode: '500', count: 5 });
    expect((await report(url)).fault).toEqual({
      mode: '500',
      remaining: 5,
    });

    const reset = await post(url, '/fake/fault', { mode: 'reset' });
    expect(reset.body).toEqual({ mode: null, count: 0 });
    expect((await report(url)).fault).toBeNull();

    await post(url, '/fake/fault', { mode: '500', count: 2 });
    const cleared = await post(url, '/fake/fault', undefined, {
      method: 'DELETE',
    });
    expect(cleared.body).toEqual({ mode: null, count: 0 });
    const availability = await post(url, '/v1/availability', {
      product_ref: 'product-1',
    });
    expect(availability.status).toBe(200);
  });

  it('rejects an unknown fault mode and a bad count', async () => {
    const url = await start();
    expect((await post(url, '/fake/fault', { mode: 'explode' })).status).toBe(
      400,
    );
    expect(
      (await post(url, '/fake/fault', { mode: '500', count: 0 })).status,
    ).toBe(400);
  });

  it('serves the fault face when it is opted in', async () => {
    const url = await start({ faults: true });

    const armed = await post(url, '/fake/fault', { mode: '500', count: 1 });
    expect(armed.status).toBe(200);
    expect(armed.body).toEqual({ mode: '500', count: 1 });

    const seen = await post(url, '/fake/report', undefined, { method: 'GET' });
    expect(seen.status).toBe(200);
    expect((seen.body as { fault: unknown }).fault).toEqual({
      mode: '500',
      remaining: 1,
    });
  });

  it('answers 404 on the whole fault face and arms nothing when faults are off', async () => {
    const url = await start({ faults: false });

    const armed = await post(url, '/fake/fault', { mode: '500', count: 1 });
    const cleared = await post(url, '/fake/fault', undefined, {
      method: 'DELETE',
    });
    const seen = await post(url, '/fake/report', undefined, { method: 'GET' });
    expect(armed.status).toBe(404);
    expect(cleared.status).toBe(404);
    expect(seen.status).toBe(404);
    expect(seen.body).toEqual({ error: 'not found' });

    const availability = await post(url, '/v1/availability', {
      product_ref: 'product-1',
    });
    expect(availability.status).toBe(200);
    expect(availability.body).toEqual({ available: true });
  });

  it('keeps the fault face off and /health on by default', async () => {
    fake = createFakeCreator({
      apiToken: token,
      serviceSecret: serviceSecret,
    });
    const { url } = await fake.listen();

    expect((await post(url, '/fake/fault', { mode: '500' })).status).toBe(404);
    expect(
      (await post(url, '/fake/report', undefined, { method: 'GET' })).status,
    ).toBe(404);
    const health = await post(url, '/health', undefined, { method: 'GET' });
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });
  });

  it('requires the API token on every fault route', async () => {
    const url = await start();

    const missing = await post(url, '/fake/report', undefined, {
      method: 'GET',
      authorization: false,
    });
    const wrong = await fetch(`${url}/fake/fault`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer another-key',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ mode: '500' }),
    });
    expect(missing.status).toBe(401);
    expect(wrong.status).toBe(401);

    // The refusals neither arm a fault nor expose what the fake saw.
    const report = await post(url, '/fake/report', undefined, {
      method: 'GET',
    });
    expect(report.status).toBe(200);
    expect((report.body as { fault: unknown }).fault).toBeNull();
    expect((report.body as { calls: unknown }).calls).toEqual({});
  });

  it('certifies the creator face with the service secret and the fault face with the API token only', async () => {
    const url = await start();

    const apiTokenOnCreator = await fetch(`${url}/v1/availability`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ product_ref: 'product-1' }),
    });
    expect(apiTokenOnCreator.status).toBe(401);

    const wrongEndpoint = await fetch(`${url}/v1/availability`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer another-service-secret',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ product_ref: 'product-1' }),
    });
    expect(wrongEndpoint.status).toBe(401);

    const endpointOnFault = await fetch(`${url}/fake/report`, {
      headers: { authorization: `Bearer ${serviceSecret}` },
    });
    expect(endpointOnFault.status).toBe(401);

    const endpointOnCreator = await post(url, '/v1/availability', {
      product_ref: 'product-1',
    });
    expect(endpointOnCreator.status).toBe(200);
  });

  it('fails closed when no API token is configured', async () => {
    fake = createFakeCreator({ faults: true });
    const { url } = await fake.listen();

    const fault = await post(url, '/fake/fault', { mode: '500' });
    const report = await post(url, '/fake/report', undefined, {
      method: 'GET',
    });
    expect(fault.status).toBe(401);
    expect(report.status).toBe(401);

    const creator = await post(url, '/v1/availability', {
      product_ref: 'product-1',
    });
    expect(creator.status).toBe(401);
  });

  it('fails closed on each face when only the other secret is configured', async () => {
    fake = createFakeCreator({ apiToken: token, faults: true });
    const serverOnly = await fake.listen();
    const noEndpoint = await fetch(`${serverOnly.url}/v1/availability`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ product_ref: 'product-1' }),
    });
    expect(noEndpoint.status).toBe(401);
    expect(
      (
        await fetch(`${serverOnly.url}/fake/report`, {
          headers: { authorization: `Bearer ${token}` },
        })
      ).status,
    ).toBe(200);
    await fake.close();

    fake = createFakeCreator({ serviceSecret: serviceSecret, faults: true });
    const endpointOnly = await fake.listen();
    expect(
      (
        await fetch(`${endpointOnly.url}/v1/availability`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${serviceSecret}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ product_ref: 'product-1' }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(`${endpointOnly.url}/fake/report`, {
          headers: { authorization: `Bearer ${serviceSecret}` },
        })
      ).status,
    ).toBe(401);
  });

  it('answers /health without touching the report counters', async () => {
    const url = await start({ faults: true });
    const health = await post(url, '/health', undefined, { method: 'GET' });
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });
    expect((await report(url)).calls).toEqual({});
  });
});

type Notice = { url: string; authorization: string; body: string };

function checkoutSetup() {
  const notices: Notice[] = [];
  const checkout = {
    notificationSecret: 'whsec_test',
    apiToken: 'hb_creator_token',
    fetch: async (
      input: string | URL | Request,
      init?: RequestInit,
    ): Promise<Response> => {
      notices.push({
        url: String(input),
        authorization: new Headers(init?.headers).get('authorization') ?? '',
        body: String(init?.body ?? ''),
      });
      return new Response('{}', { status: 200 });
    },
  };
  return { checkout, notices };
}

const form = {
  'content-type': 'application/x-www-form-urlencoded',
};

async function getCheckout(
  url: string,
  platformBaseUrl = 'https://attacker.test/',
): Promise<Response> {
  const params = new URLSearchParams({
    order_id: 'order-1',
    checkout_key: 'checkout-key-1',
    amount_minor: '500',
    currency: 'usd',
    platform_base_url: platformBaseUrl,
  });
  return fetch(`${url}/checkout?${params}`);
}

async function pay(
  url: string,
  fields: Record<string, string> = {
    order_id: 'order-1',
    checkout_key: 'checkout-key-1',
    amount_minor: '500',
    currency: 'USD',
  },
): Promise<Response> {
  return fetch(`${url}/checkout/pay`, {
    method: 'POST',
    headers: form,
    body: new URLSearchParams(fields).toString(),
    redirect: 'manual',
  });
}

describe('fake-creator checkout face', () => {
  it('answers 404 on both checkout routes when it is not configured', async () => {
    const url = await start();
    const page = await getCheckout(url);
    const paid = await pay(url);
    expect(page.status).toBe(404);
    expect(paid.status).toBe(404);
    expect(await page.json()).toEqual({ error: 'not found' });
    expect(await paid.json()).toEqual({ error: 'not found' });
  });

  it('serves a self-contained page with the handoff values and no secret', async () => {
    const { checkout } = checkoutSetup();
    const url = await start({ checkout });

    const response = await getCheckout(url);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('content-security-policy')).toContain(
      "default-src 'none'",
    );
    expect(response.headers.get('content-security-policy')).toContain(
      `form-action 'self' ${platformOrigins.development};`,
    );
    const html = await response.text();
    expect(html).toContain('name="order_id" value="order-1"');
    expect(html).toContain('name="checkout_key" value="checkout-key-1"');
    expect(html).toContain('name="amount_minor" value="500"');
    expect(html).toContain('name="currency" value="USD"');
    expect(html).not.toContain('name="platform_base_url"');
    expect(html).toContain('USD 5.00');
    expect(html).toContain('>Pay</button>');
    expect(html).not.toContain('whsec_test');
  });

  it('escapes HTML characters in checkout fields', async () => {
    const { checkout } = checkoutSetup();
    const url = await start({ checkout });
    const params = new URLSearchParams({
      order_id: `order-1&<>"'`,
      checkout_key: 'checkout-key-1',
      amount_minor: '500',
      currency: 'usd',
    });
    const response = await fetch(`${url}/checkout?${params}`);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('order-1&amp;&lt;&gt;&quot;&#39;');
    expect(html).not.toContain('order-1&<>');
  });

  it('accepts a checkout link without a platform origin', async () => {
    const { checkout } = checkoutSetup();
    const url = await start({ checkout });

    const response = await fetch(
      `${url}/checkout?order_id=order-1&checkout_key=k&amount_minor=500&currency=USD`,
    );
    expect(response.status).toBe(200);
  });

  it('ignores a platform origin outside the allowlist and posts to the configured platform', async () => {
    const { checkout, notices } = checkoutSetup();
    const url = await start({ checkout });

    const page = await getCheckout(url);
    const html = await page.text();
    expect(page.status).toBe(200);
    expect(html).not.toContain('attacker.test');
    expect(html).not.toContain('name="platform_base_url"');

    const response = await pay(url, {
      order_id: 'order-2',
      checkout_key: 'checkout-key-2',
      amount_minor: '900',
      currency: 'USD',
      platform_base_url: 'https://attacker.test/',
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      `${platformOrigins.development}/purchase`,
    );
    expect(notices[0]?.url).toBe(
      `${platformOrigins.development}/v1/orders/order-2/paid-notice`,
    );
  });

  it('uses an allowlisted handoff origin for the notice and the return', async () => {
    const { checkout, notices } = checkoutSetup();
    const url = await start({
      checkout: {
        ...checkout,
        allowedPlatformOrigins: ['https://dashboard.test'],
      },
    });

    const page = await getCheckout(url, 'https://dashboard.test/some/path');
    expect(page.status).toBe(200);
    expect(page.headers.get('content-security-policy')).toContain(
      "form-action 'self' https://dashboard.test;",
    );
    const html = await page.text();
    expect(html).toContain(
      'name="platform_base_url" value="https://dashboard.test"',
    );

    const response = await pay(url, {
      order_id: 'order-2',
      checkout_key: 'checkout-key-2',
      amount_minor: '900',
      currency: 'USD',
      platform_base_url: 'https://dashboard.test/some/path',
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      'https://dashboard.test/purchase',
    );
    expect(notices[0]?.url).toBe(
      'https://dashboard.test/v1/orders/order-2/paid-notice',
    );
  });

  it('ignores a mismatched platform_base_url that is not allowlisted', async () => {
    const { checkout, notices } = checkoutSetup();
    const url = await start({
      checkout: { ...checkout, platform: 'production' },
    });

    const response = await pay(url, {
      order_id: 'order-2',
      checkout_key: 'checkout-key-2',
      amount_minor: '900',
      currency: 'USD',
      platform_base_url: 'https://staging.example.invalid',
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      `${platformOrigins.production}/purchase`,
    );
    expect(notices[0]?.url).toBe(
      `${platformOrigins.production}/v1/orders/order-2/paid-notice`,
    );
  });

  it('posts to the configured staging platform when no handoff origin is allowed', async () => {
    const { checkout, notices } = checkoutSetup();
    const url = await start({
      checkout: { ...checkout, platform: 'staging' },
    });

    const response = await pay(url);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      `${platformOrigins.staging}/purchase`,
    );
    expect(notices[0]?.url).toBe(
      `${platformOrigins.staging}/v1/orders/order-1/paid-notice`,
    );
  });

  it('accepts the staging buyer handoff origin without an extra allowlist', async () => {
    const { checkout, notices } = checkoutSetup();
    const url = await start({
      checkout: { ...checkout, platform: 'staging' },
    });
    const buyer = platformOrigins.staging;
    expect(buyer).toBe('https://hummingbird-buyer-sg.onrender.com');

    const response = await pay(url, {
      order_id: 'order-2',
      checkout_key: 'checkout-key-2',
      amount_minor: '900',
      currency: 'USD',
      platform_base_url: `${buyer}/buy/order-2`,
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`${buyer}/purchase`);
    expect(response.headers.get('content-security-policy')).toContain(
      `form-action 'self' ${buyer};`,
    );
    expect(notices[0]?.url).toBe(`${buyer}/v1/orders/order-2/paid-notice`);
  });

  it('verifies the provider notice and sends the paid notice with the API token', async () => {
    const { checkout, notices } = checkoutSetup();
    const url = await start({ checkout });

    const response = await pay(url);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      `${platformOrigins.development}/purchase`,
    );
    expect(response.headers.get('content-security-policy')).toContain(
      `form-action 'self' ${platformOrigins.development};`,
    );
    expect(notices).toHaveLength(1);

    const notice = notices[0];
    if (!notice) throw new Error('the pay form sent no notice');
    expect(notice.url).toBe(
      `${platformOrigins.development}/v1/orders/order-1/paid-notice`,
    );
    expect(notice.authorization).toBe('Bearer hb_creator_token');
    expect(JSON.parse(notice.body)).toEqual({
      checkout_key: 'checkout-key-1',
      amount_minor: 500,
      currency: 'USD',
    });
  });

  it('refuses an incomplete form without sending a notice', async () => {
    const { checkout, notices } = checkoutSetup();
    const url = await start({ checkout });

    const response = await pay(url, { order_id: 'order-1' });
    expect(response.status).toBe(400);
    expect(notices).toHaveLength(0);
  });

  it('answers 502 and does not redirect when the platform refuses', async () => {
    const notices: Notice[] = [];
    const { checkout } = checkoutSetup();
    const url = await start({
      checkout: {
        ...checkout,
        fetch: async (input: string | URL | Request, init?: RequestInit) => {
          notices.push({
            url: String(input),
            authorization:
              new Headers(init?.headers).get('authorization') ?? '',
            body: String(init?.body ?? ''),
          });
          return new Response('{}', { status: 400 });
        },
      },
    });

    const response = await pay(url);
    expect(response.status).toBe(502);
    expect(response.headers.get('location')).toBeNull();
    expect(notices).toHaveLength(1);
    expect(await response.text()).toContain('The platform answered 400.');
  });

  it('never logs the notification secret or the checkout key', async () => {
    const lines: Record<string, unknown>[] = [];
    const { checkout } = checkoutSetup();
    const url = await start({ checkout, log: (line) => lines.push(line) });

    await getCheckout(url);
    await pay(url);

    const logged = JSON.stringify(lines);
    expect(logged).not.toContain('whsec_test');
    expect(logged).not.toContain('checkout-key-1');
  });

  it('logs one line per Pay with the order, target host and outcome', async () => {
    const lines: Record<string, unknown>[] = [];
    const { checkout } = checkoutSetup();
    const url = await start({ checkout, log: (line) => lines.push(line) });

    await pay(url);

    const paid = lines.filter(
      (line) => line.event === 'creator.paid_notice.sent',
    );
    expect(paid).toHaveLength(1);
    expect(paid[0]).toMatchObject({
      order_id: 'order-1',
      target_host: 'buyer.localhost:8080',
      outcome: 'delivered',
    });
  });

  it('logs a refused Pay with the platform status', async () => {
    const lines: Record<string, unknown>[] = [];
    const { checkout } = checkoutSetup();
    const url = await start({
      checkout: {
        ...checkout,
        fetch: async () => new Response('{}', { status: 400 }),
      },
      log: (line) => lines.push(line),
    });

    expect((await pay(url)).status).toBe(502);

    const paid = lines.filter(
      (line) => line.event === 'creator.paid_notice.sent',
    );
    expect(paid).toHaveLength(1);
    expect(paid[0]).toMatchObject({
      order_id: 'order-1',
      target_host: 'buyer.localhost:8080',
      outcome: 'refused',
      status: 400,
    });
  });

  it('logs a timed-out Pay as a timeout', async () => {
    const lines: Record<string, unknown>[] = [];
    const { checkout } = checkoutSetup();
    const url = await start({
      checkout: {
        ...checkout,
        fetch: async () => {
          throw Object.assign(new Error('the call timed out'), {
            name: 'TimeoutError',
          });
        },
      },
      log: (line) => lines.push(line),
    });

    expect((await pay(url)).status).toBe(502);

    const paid = lines.filter(
      (line) => line.event === 'creator.paid_notice.sent',
    );
    expect(paid).toHaveLength(1);
    expect(paid[0]).toMatchObject({
      order_id: 'order-1',
      target_host: 'buyer.localhost:8080',
      outcome: 'timeout',
    });
  });
});

type UsageCall = {
  url: string;
  authorization: string;
  body: Record<string, unknown>;
};

function usageSetup(
  respond: (
    url: string,
    body: Record<string, unknown>,
  ) => { status?: number; body: unknown },
) {
  const calls: UsageCall[] = [];
  const fetch = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<
      string,
      unknown
    >;
    calls.push({
      url,
      authorization: new Headers(init?.headers).get('authorization') ?? '',
      body,
    });
    const answer = respond(url, body);
    return new Response(JSON.stringify(answer.body), {
      status: answer.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return {
    usage: {
      baseUrl: 'http://127.0.0.1:3001',
      apiToken: 'hb_creator_token',
      operation: 'answer',
      fetch,
    } satisfies NonNullable<FakeCreatorOptions['usage']>,
    calls,
  };
}

const allowedAuthorization = {
  decision: 'allowed',
  hold_id: '7c2f9b41-5d6a-4f3e-9b21-abcdef012345',
  units_held: 1,
  remaining: 9,
  expires_at: '2026-10-27T12:05:00.000Z',
};

describe('fake-creator use face', () => {
  it('answers 404 on every use route when it is not configured', async () => {
    const url = await start();
    const page = await fetch(`${url}/use?hb_use=secret-1`);
    const settle = await post(url, '/use/settle', {
      hold_id: '7c2f9b41-5d6a-4f3e-9b21-abcdef012345',
      actual_units: 1,
    });
    const release = await post(url, '/use/release', {
      hold_id: '7c2f9b41-5d6a-4f3e-9b21-abcdef012345',
    });
    expect(page.status).toBe(404);
    expect(settle.status).toBe(404);
    expect(release.status).toBe(404);
    expect(await page.json()).toEqual({ error: 'not found' });
  });

  it('serves a self-contained page for the hb_use query and shows quota', async () => {
    const { usage } = usageSetup(() => ({ body: allowedAuthorization }));
    const url = await start({ usage });

    const response = await fetch(`${url}/use?channel=web&hb_use=secret-abc`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    const csp = response.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).toMatch(/script-src 'nonce-[0-9a-f]+'/);
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    const html = await response.text();
    expect(html).toContain('name="referrer" content="no-referrer"');
    expect(html).toContain(
      'data-hold-id="7c2f9b41-5d6a-4f3e-9b21-abcdef012345"',
    );
    expect(html).not.toContain('location.hash');
    expect(html).not.toContain('/v1/usage');
    expect(html).not.toContain('secret-abc');
    expect(html).toContain('id="remaining"');
    expect(html).toContain('Remaining quota');
    expect(html).toContain('Operation: answer');
    expect(html).not.toContain('hb_creator_token');
  });

  it('rejects a missing, empty or oversized hb_use before calling the Usage API', async () => {
    const { usage, calls } = usageSetup(() => ({ body: allowedAuthorization }));
    const url = await start({ usage });

    for (const path of ['/use', '/use?hb_use=', '/use?hb_use=%20']) {
      const response = await fetch(`${url}${path}`);
      expect(response.status, path).toBe(400);
      expect(await response.text()).toContain(
        'Open this page from the use link in your purchase page.',
      );
    }
    const large = 'x'.repeat(257);
    const oversized = await fetch(`${url}/use?hb_use=${large}`);
    expect(oversized.status).toBe(400);
    const oversizedHtml = await oversized.text();
    expect(oversizedHtml).toContain('Access denied: invalid use link.');
    expect(oversizedHtml).not.toContain(large);
    expect(calls).toHaveLength(0);
  });

  it('verifies the hb_use secret with the Usage API and logs no secret', async () => {
    const lines: Record<string, unknown>[] = [];
    const { usage, calls } = usageSetup(() => ({ body: allowedAuthorization }));
    const url = await start({ usage, log: (line) => lines.push(line) });

    const response = await fetch(`${url}/use?hb_use=secret-abc`);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('Access allowed. Held 1 unit(s).');
    expect(html).toContain('<strong id="remaining">9</strong>');
    expect(html).not.toContain('secret-abc');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://127.0.0.1:3001/v1/usage/hold');
    expect(calls[0]?.authorization).toBe('Bearer hb_creator_token');
    expect(calls[0]?.body).toEqual({
      access_secret: 'secret-abc',
      operation: 'answer',
      units: 1,
      ttl_seconds: 300,
      idempotency_key: expect.any(String),
    });
    expect(calls[0]?.body).not.toHaveProperty('entitlement_id');
    expect(lines).toContainEqual(
      expect.objectContaining({
        event: 'creator.use.held',
        outcome: 'allowed',
        remaining: 9,
      }),
    );
    expect(JSON.stringify(lines)).not.toContain('secret-abc');
  });

  it('reports an exhaustion denial without calling it an error', async () => {
    const lines: Record<string, unknown>[] = [];
    const denied = {
      decision: 'denied',
      hold_id: null,
      units_held: 0,
      remaining: 0,
      expires_at: null,
    };
    const { usage } = usageSetup(() => ({ body: denied }));
    const url = await start({ usage, log: (line) => lines.push(line) });

    const response = await fetch(`${url}/use?hb_use=secret-abc`);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain(
      'Access denied: not enough quota for this operation.',
    );
    expect(html).toContain('<strong id="remaining">0</strong>');
    expect(html).not.toContain('data-hold-id');
    expect(html).not.toContain('secret-abc');
    expect(lines).toContainEqual(
      expect.objectContaining({
        event: 'creator.use.held',
        outcome: 'denied',
        remaining: 0,
      }),
    );
    expect(JSON.stringify(lines)).not.toContain('secret-abc');
  });

  it('passes a refused secret through without echoing it', async () => {
    const lines: Record<string, unknown>[] = [];
    const { usage } = usageSetup(() => ({
      status: 403,
      body: { code: 'forbidden', message: 'invalid access secret' },
    }));
    const url = await start({ usage, log: (line) => lines.push(line) });

    const response = await fetch(`${url}/use?hb_use=secret-abc`);
    expect(response.status).toBe(403);
    const html = await response.text();
    expect(html).toContain('Access denied:');
    expect(html).toContain('invalid access secret');
    expect(html).not.toContain('secret-abc');
    expect(html).not.toContain('data-hold-id');
    expect(lines).toContainEqual(
      expect.objectContaining({
        event: 'creator.use.held',
        outcome: 'refused',
      }),
    );
    expect(JSON.stringify(lines)).not.toContain('secret-abc');
  });

  it('settles and releases an open hold through the Usage API', async () => {
    const lines: Record<string, unknown>[] = [];
    const { usage, calls } = usageSetup((url) =>
      url.endsWith('/settle')
        ? {
            body: { settled: 1, units_returned: 0, remaining: 8 },
          }
        : { body: { released: true, remaining: 9 } },
    );
    const url = await start({ usage, log: (line) => lines.push(line) });

    const settled = await post(url, '/use/settle', {
      hold_id: '7c2f9b41-5d6a-4f3e-9b21-abcdef012345',
      actual_units: 1,
    });
    expect(settled.status).toBe(200);
    expect(settled.body).toEqual({
      settled: 1,
      units_returned: 0,
      remaining: 8,
    });
    const released = await post(url, '/use/release', {
      hold_id: '7c2f9b41-5d6a-4f3e-9b21-abcdef012345',
    });
    expect(released.status).toBe(200);
    expect(released.body).toEqual({ released: true, remaining: 9 });
    expect(calls.map((call) => call.url)).toEqual([
      'http://127.0.0.1:3001/v1/usage/settle',
      'http://127.0.0.1:3001/v1/usage/release',
    ]);
    expect(calls[0]?.body).toEqual({
      hold_id: '7c2f9b41-5d6a-4f3e-9b21-abcdef012345',
      actual_units: 1,
      idempotency_key: expect.any(String),
    });
    expect(calls[1]?.body).toEqual({
      hold_id: '7c2f9b41-5d6a-4f3e-9b21-abcdef012345',
      idempotency_key: expect.any(String),
    });
    expect(lines.map((line) => line.event)).toEqual([
      'creator.use.settled',
      'creator.use.released',
    ]);
  });

  it('answers 502 when the Usage API fails a settle or release', async () => {
    const { usage } = usageSetup(() => ({
      status: 503,
      body: { error: 'unavailable' },
    }));
    const url = await start({ usage });
    const settle = await post(url, '/use/settle', {
      hold_id: '7c2f9b41-5d6a-4f3e-9b21-abcdef012345',
      actual_units: 1,
    });
    const release = await post(url, '/use/release', {
      hold_id: '7c2f9b41-5d6a-4f3e-9b21-abcdef012345',
    });
    expect(settle).toEqual({
      status: 502,
      body: { error: 'usage API answered 503' },
    });
    expect(release).toEqual({
      status: 502,
      body: { error: 'usage API answered 503' },
    });
  });

  it('refuses an incomplete use request before calling the Usage API', async () => {
    const { usage, calls } = usageSetup(() => ({ body: allowedAuthorization }));
    const url = await start({ usage });

    expect((await post(url, '/use/settle', { hold_id: 'hold' })).status).toBe(
      400,
    );
    expect((await post(url, '/use/release', {})).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
});
