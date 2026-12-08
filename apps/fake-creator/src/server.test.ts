import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { FakeCreatorOptions, FakeCreatorServer } from './server.js';
import {
  createFakeCreator,
  paddleNoticeUrl,
  platformOrigin,
} from './server.js';

const token = 'fake-token';

let fake: FakeCreatorServer | undefined;

afterEach(async () => {
  await fake?.close();
  fake = undefined;
});

async function start(options: FakeCreatorOptions = {}): Promise<string> {
  fake = createFakeCreator({
    creatorToken: token,
    capacity: 2,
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
        : { authorization: `Bearer ${token}` }),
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
    last_transaction: { id: string } | null;
    reservations: { granted: number; capacity: number; open: number };
    fault: { mode: string; remaining: number } | null;
  };
}

describe('fake-creator server', () => {
  it('serves each fault face and logs it under one run id', async () => {
    const lines: Record<string, unknown>[] = [];
    const url = await start({ log: (line) => lines.push(line) });

    for (const mode of ['500', '429'] as const) {
      await post(url, '/fake/fault', { mode, count: 1 });
      const response = await fetch(`${url}/creator/v1/reservations`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'x-run-id': 'run-faults',
        },
        body: JSON.stringify({ product_ref: 'product-1', attempt_key: mode }),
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
        route: 'POST /creator/v1/reservations',
        outcome: 'refused',
      });
  });
  it('logs the run id with the answer it gives', async () => {
    const lines: Record<string, unknown>[] = [];
    const url = await start({ log: (line) => lines.push(line) });

    const response = await fetch(`${url}/creator/v1/reservations`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'x-run-id': 'run-41',
      },
      body: JSON.stringify({ product_ref: 'product-1', attempt_key: 'a-1' }),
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
      route: 'POST /creator/v1/reservations',
      outcome: 'reserved',
    });
  });

  it('enforces the bearer token and serves the creator contract', async () => {
    const url = await start();

    const unauthorized = await post(
      url,
      '/creator/v1/metadata',
      { product_ref: 'product-1' },
      { authorization: false },
    );
    expect(unauthorized.status).toBe(401);

    const metadata = await post(url, '/creator/v1/metadata', {
      product_ref: 'product-1',
    });
    expect(metadata.status).toBe(200);
    expect(metadata.body).toMatchObject({
      product_ref: 'product-1',
      image_url: 'https://img.example/fake-creator.png',
    });

    const first = await post(url, '/creator/v1/reservations', {
      product_ref: 'product-1',
      attempt_key: 'attempt-1',
    });
    const repeat = await post(url, '/creator/v1/reservations', {
      product_ref: 'product-1',
      attempt_key: 'attempt-1',
    });
    expect(first.status).toBe(200);
    expect(repeat.body).toEqual(first.body);
    const reservation = first.body as {
      status: string;
      reservation_id: string;
      expires_at: string;
    };
    expect(reservation.status).toBe('reserved');
    expect(Number.isNaN(Date.parse(reservation.expires_at))).toBe(false);

    const second = await post(url, '/creator/v1/reservations', {
      product_ref: 'product-1',
      attempt_key: 'attempt-2',
    });
    expect((second.body as { status: string }).status).toBe('reserved');
    const over = await post(url, '/creator/v1/reservations', {
      product_ref: 'product-1',
      attempt_key: 'attempt-3',
    });
    expect(over.body).toEqual({ status: 'unavailable' });

    const consumed = await post(url, '/creator/v1/reservations/confirm', {
      reservation_id: reservation.reservation_id,
      confirmation_key: 'confirmation-1',
    });
    const repeated = await post(url, '/creator/v1/reservations/confirm', {
      reservation_id: reservation.reservation_id,
      confirmation_key: 'confirmation-1',
    });
    const unknown = await post(url, '/creator/v1/reservations/confirm', {
      reservation_id: 'reservation-missing',
      confirmation_key: 'confirmation-2',
    });
    expect(consumed.body).toEqual({ status: 'consumed' });
    expect(repeated.body).toEqual({ status: 'consumed' });
    expect(unknown.body).toEqual({ status: 'unknown' });
  });

  it('serves the Paddle transaction face and reports what it saw', async () => {
    const url = await start();
    const transaction = await post(url, '/paddle/transactions', {
      custom_data: { order_id: 'order-1' },
    });
    expect(transaction.status).toBe(200);
    expect(transaction.body).toEqual({
      data: {
        id: 'txn_fake_1',
        checkout: { url: 'https://sandbox-checkout.invalid/txn_fake_1' },
      },
    });

    const seen = await report(url);
    expect(seen.calls).toEqual({ 'POST /paddle/transactions': 1 });
    expect(seen.last_request).toMatchObject({
      method: 'POST',
      path: '/paddle/transactions',
    });
    expect(seen.last_transaction).toMatchObject({
      id: 'txn_fake_1',
      custom_data: { order_id: 'order-1' },
    });
  });

  it('applies a 500 fault to exactly the next creator calls', async () => {
    const url = await start();
    const armed = await post(url, '/fake/fault', { mode: '500', count: 2 });
    expect(armed.body).toEqual({ mode: '500', count: 2 });

    const paths = [
      '/creator/v1/metadata',
      '/creator/v1/metadata',
      '/creator/v1/metadata',
    ];
    const responses = [];
    for (const path of paths)
      responses.push(await post(url, path, { product_ref: 'product-1' }));
    expect(responses.map((response) => response.status)).toEqual([
      500, 500, 200,
    ]);
    expect((await report(url)).fault).toBeNull();
  });

  it('applies bad-metadata only to metadata and leaves other calls alone', async () => {
    const url = await start();
    await post(url, '/fake/fault', { mode: 'bad-metadata', count: 1 });

    await post(url, '/paddle/transactions', {});
    const metadata = await post(url, '/creator/v1/metadata', {
      product_ref: 'product-1',
    });
    expect(metadata.status).toBe(200);
    expect((metadata.body as { name: string }).name).toBe('');
    expect((await report(url)).fault).toBeNull();

    const healthy = await post(url, '/creator/v1/metadata', {
      product_ref: 'product-1',
    });
    expect((healthy.body as { name: string }).name).toBe('Local fake item');
  });

  it('applies a 429 fault to the next creator call', async () => {
    const url = await start();
    await post(url, '/fake/fault', { mode: '429', count: 1 });
    const refused = await post(url, '/creator/v1/reservations', {
      product_ref: 'product-1',
      attempt_key: 'attempt-1',
    });
    expect(refused.status).toBe(429);
    const accepted = await post(url, '/creator/v1/reservations', {
      product_ref: 'product-1',
      attempt_key: 'attempt-1',
    });
    expect(accepted.status).toBe(200);
  });

  it('delays a slow creator call past the client timeout', async () => {
    const url = await start({ slowDelayMs: 80 });
    await post(url, '/fake/fault', { mode: 'slow', count: 1 });
    const started = Date.now();
    const response = await post(url, '/creator/v1/metadata', {
      product_ref: 'product-1',
    });
    expect(response.status).toBe(200);
    expect(Date.now() - started).toBeGreaterThanOrEqual(80);
  });

  it('breaks idempotency for a repeated reservation under dup-reservation', async () => {
    const url = await start();
    await post(url, '/fake/fault', {
      mode: 'dup-reservation',
      count: 2,
    });
    const first = await post(url, '/creator/v1/reservations', {
      product_ref: 'product-1',
      attempt_key: 'attempt-dup',
    });
    const second = await post(url, '/creator/v1/reservations', {
      product_ref: 'product-1',
      attempt_key: 'attempt-dup',
    });
    const firstId = (first.body as { reservation_id: string }).reservation_id;
    const secondId = (second.body as { reservation_id: string }).reservation_id;
    expect(secondId).not.toBe(firstId);
    expect(secondId).toBe(`${firstId}-dup`);
    expect((await report(url)).reservations.granted).toBe(1);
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
    const metadata = await post(url, '/creator/v1/metadata', {
      product_ref: 'product-1',
    });
    expect(metadata.status).toBe(200);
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

    const metadata = await post(url, '/creator/v1/metadata', {
      product_ref: 'product-1',
    });
    expect(metadata.status).toBe(200);
    expect((metadata.body as { name: string }).name).toBe('Local fake item');
    const transaction = await post(url, '/paddle/transactions', {
      custom_data: { order_id: 'order-1' },
    });
    expect(transaction.status).toBe(200);
  });

  it('keeps the fault face off and /health on by default', async () => {
    fake = createFakeCreator({ creatorToken: token });
    const { url } = await fake.listen();

    expect((await post(url, '/fake/fault', { mode: '500' })).status).toBe(404);
    expect(
      (await post(url, '/fake/report', undefined, { method: 'GET' })).status,
    ).toBe(404);
    const health = await post(url, '/health', undefined, { method: 'GET' });
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });
  });

  it('answers /health without touching the report counters', async () => {
    const url = await start({ faults: true });
    const health = await post(url, '/health', undefined, { method: 'GET' });
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });
    expect((await report(url)).calls).toEqual({});
  });
});

type Notice = { url: string; signature: string; body: string };

// The platform origin and connection id arrive in each handoff link.
const handoffQuery =
  'platform_base_url=https%3A%2F%2Fplatform.test%2F&provider_connection_id=connection-1';

function checkoutSetup() {
  const notices: Notice[] = [];
  const checkout = {
    webhookSecret: 'whsec_test',
    sellerId: 'biz_test',
    // A trailing slash is accepted and stored as the origin.
    allowedPlatformOrigins: ['https://platform.test/', 'https://other.test'],
    fetch: async (
      input: string | URL | Request,
      init?: RequestInit,
    ): Promise<Response> => {
      notices.push({
        url: String(input),
        signature: new Headers(init?.headers).get('paddle-signature') ?? '',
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

async function getCheckout(url: string): Promise<Response> {
  return fetch(
    `${url}/checkout?order_id=order-1&checkout_key=checkout-key-1&amount_minor=500&currency=usd&${handoffQuery}`,
  );
}

async function pay(
  url: string,
  fields: Record<string, string> = {
    order_id: 'order-1',
    checkout_key: 'checkout-key-1',
    amount_minor: '500',
    currency: 'USD',
    platform_base_url: 'https://platform.test/',
    provider_connection_id: 'connection-1',
  },
): Promise<Response> {
  return fetch(`${url}/checkout/pay`, {
    method: 'POST',
    headers: form,
    body: new URLSearchParams(fields).toString(),
    redirect: 'manual',
  });
}

describe('paddle notice URL', () => {
  it('is the callback route of the connection on the platform origin', () => {
    expect(paddleNoticeUrl('https://platform.test/', 'connection-1')).toBe(
      'https://platform.test/v1/public/provider-callbacks/paddle/connection-1',
    );
    expect(paddleNoticeUrl('http://127.0.0.1:8080', 'conn 1')).toBe(
      'http://127.0.0.1:8080/v1/public/provider-callbacks/paddle/conn%201',
    );
  });

  it('refuses a base that is not an http or https origin', () => {
    expect(platformOrigin('ftp://platform.test')).toBeNull();
    expect(platformOrigin('not a url')).toBeNull();
    expect(platformOrigin('')).toBeNull();
    expect(() => paddleNoticeUrl('javascript:alert(1)', 'c')).toThrow(
      'platform_base_url',
    );
    expect(() => paddleNoticeUrl('https://platform.test', ' ')).toThrow(
      'provider_connection_id',
    );
  });
});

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
    const html = await response.text();
    expect(html).toContain('name="order_id" value="order-1"');
    expect(html).toContain('name="checkout_key" value="checkout-key-1"');
    expect(html).toContain('name="amount_minor" value="500"');
    expect(html).toContain('name="currency" value="USD"');
    expect(html).toContain(
      'name="platform_base_url" value="https://platform.test/"',
    );
    expect(html).toContain(
      'name="provider_connection_id" value="connection-1"',
    );
    expect(html).toContain('USD 5.00');
    expect(html).toContain('>Pay</button>');
    expect(html).not.toContain('whsec_test');
  });

  it('escapes handoff values and refuses a page without them', async () => {
    const { checkout } = checkoutSetup();
    const url = await start({ checkout });

    const escaped = await fetch(
      `${url}/checkout?order_id=%3Cscript%3E&checkout_key=k&amount_minor=500&currency=USD&${handoffQuery}`,
    );
    const html = await escaped.text();
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');

    const missing = await fetch(`${url}/checkout`);
    expect(missing.status).toBe(400);

    const noPlatform = await fetch(
      `${url}/checkout?order_id=order-1&checkout_key=k&amount_minor=500&currency=USD&provider_connection_id=connection-1`,
    );
    expect(noPlatform.status).toBe(400);
  });

  it('refuses a handoff whose platform origin is not http or https', async () => {
    const { checkout, notices } = checkoutSetup();
    const url = await start({ checkout });
    const badBase = 'platform_base_url=ftp%3A%2F%2Fplatform.test';

    const page = await fetch(
      `${url}/checkout?order_id=order-1&checkout_key=k&amount_minor=500&currency=USD&provider_connection_id=connection-1&${badBase}`,
    );
    expect(page.status).toBe(400);

    const paid = await pay(url, {
      order_id: 'order-1',
      checkout_key: 'checkout-key-1',
      amount_minor: '500',
      currency: 'USD',
      platform_base_url: 'ftp://platform.test',
      provider_connection_id: 'connection-1',
    });
    expect(paid.status).toBe(400);
    expect(notices).toHaveLength(0);
  });

  it('derives the notice URL and the buyer return from each handoff', async () => {
    const { checkout, notices } = checkoutSetup();
    const url = await start({ checkout });

    const response = await pay(url, {
      order_id: 'order-2',
      checkout_key: 'checkout-key-2',
      amount_minor: '900',
      currency: 'USD',
      platform_base_url: 'https://other.test/',
      provider_connection_id: 'conn 2',
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      'https://other.test/purchase',
    );
    expect(notices[0]?.url).toBe(
      'https://other.test/v1/public/provider-callbacks/paddle/conn%202',
    );
  });

  it('sends the buyer to CHECKOUT_RETURN_URL when one is configured', async () => {
    const { checkout } = checkoutSetup();
    const url = await start({
      checkout: { ...checkout, returnUrl: 'https://buyer.test/done' },
    });

    const response = await pay(url);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('https://buyer.test/done');
  });

  it('signs the paid notice on Pay and sends the buyer back', async () => {
    const { checkout, notices } = checkoutSetup();
    const url = await start({ checkout });

    const response = await pay(url);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      'https://platform.test/purchase',
    );
    expect(notices).toHaveLength(1);

    const notice = notices[0];
    if (!notice) throw new Error('the pay form sent no notice');
    expect(notice.url).toBe(
      'https://platform.test/v1/public/provider-callbacks/paddle/connection-1',
    );
    const event = JSON.parse(notice.body) as {
      event_id: string;
      event_type: string;
      data: {
        id: string;
        business_id: string;
        custom_data: { order_id: string; checkout_nonce: string };
        details: { totals: { subtotal: string } };
        currency_code: string;
      };
    };
    expect(event.event_id).toMatch(/^evt_/);
    expect(event.event_type).toBe('transaction.completed');
    expect(event.data.id).toMatch(/^txn_fake_/);
    expect(event.data.business_id).toBe('biz_test');
    expect(event.data.custom_data).toEqual({
      order_id: 'order-1',
      checkout_nonce: 'checkout-key-1',
    });
    expect(event.data.details.totals.subtotal).toBe('500');
    expect(event.data.currency_code).toBe('USD');

    const signature = /^ts=(\d+);h1=([0-9a-f]+)$/.exec(notice.signature);
    expect(signature).not.toBeNull();
    const seconds = signature?.[1] ?? '';
    const digest = signature?.[2] ?? '';
    const expected = createHmac('sha256', 'whsec_test')
      .update(`${seconds}:${notice.body}`)
      .digest('hex');
    expect(digest).toBe(expected);
  });

  it('refuses an incomplete form without sending a notice', async () => {
    const { checkout, notices } = checkoutSetup();
    const url = await start({ checkout });

    const response = await pay(url, { order_id: 'order-1' });
    expect(response.status).toBe(400);
    expect(notices).toHaveLength(0);
  });

  it('refuses an origin that is not on the allowlist without signing or posting', async () => {
    const { checkout, notices } = checkoutSetup();
    const url = await start({ checkout });

    for (const platformBaseUrl of [
      'https://elsewhere.test',
      // The allowlist holds https://platform.test; another scheme is another origin.
      'http://platform.test',
    ]) {
      const response = await pay(url, {
        order_id: 'order-1',
        checkout_key: 'checkout-key-1',
        amount_minor: '500',
        currency: 'USD',
        platform_base_url: platformBaseUrl,
        provider_connection_id: 'connection-1',
      });
      expect(response.status).toBe(403);
      expect(response.headers.get('location')).toBeNull();
    }
    expect(notices).toHaveLength(0);
  });

  it('refuses every Pay when the allowlist is empty', async () => {
    const { checkout, notices } = checkoutSetup();
    const url = await start({
      checkout: { ...checkout, allowedPlatformOrigins: [] },
    });

    const response = await pay(url);
    expect(response.status).toBe(403);
    expect(notices).toHaveLength(0);
  });

  it('refuses an allowlist entry that is not an http or https origin', () => {
    const { checkout } = checkoutSetup();
    expect(() =>
      createFakeCreator({
        checkout: {
          ...checkout,
          allowedPlatformOrigins: ['ftp://platform.test'],
        },
      }),
    ).toThrow('allowedPlatformOrigins');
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
            signature: new Headers(init?.headers).get('paddle-signature') ?? '',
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
});
