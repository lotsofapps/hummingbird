import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  convertPaddleWebhook,
  platformOrigins,
  postPaidNotice,
  postToPlatform,
  verifyPaddleWebhook,
} from './index.js';

describe('creator SDK platform target', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses the configured environment origins', () => {
    expect(platformOrigins.development).toBe('http://127.0.0.1:8080');
    expect(platformOrigins.staging).toBe(
      'https://flea-market-creator-api-sg.onrender.com',
    );
    expect(platformOrigins.production).toBe(
      'https://flea-market-dashboard.onrender.com',
    );
  });

  it('posts to the local platform outside production when no target is named', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    let posted: string | undefined;
    await postToPlatform({
      path: '/v1/ping',
      body: '{}',
      headers: {},
      fetch: async (input) => {
        posted = String(input);
        return new Response('{}', { status: 200 });
      },
    });

    expect(posted).toBe(`${platformOrigins.development}/v1/ping`);
  });

  it('refuses to choose a platform in production without a named target', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const send = vi.fn(async () => new Response('{}', { status: 200 }));

    await expect(
      postToPlatform({
        path: '/v1/ping',
        body: '{}',
        headers: {},
        fetch: send,
      }),
    ).rejects.toThrow('explicit platform target');
    expect(send).not.toHaveBeenCalled();
  });

  it('posts to the named target in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    let posted: string | undefined;
    await postToPlatform({
      target: 'staging',
      path: '/v1/ping',
      body: '{}',
      headers: {},
      fetch: async (input) => {
        posted = String(input);
        return new Response('{}', { status: 200 });
      },
    });

    expect(posted).toBe(`${platformOrigins.staging}/v1/ping`);
  });

  it('posts to the production dashboard in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    let posted: string | undefined;
    await postToPlatform({
      target: 'production',
      path: '/v1/ping',
      body: '{}',
      headers: {},
      fetch: async (input) => {
        posted = String(input);
        return new Response('{}', { status: 200 });
      },
    });

    expect(posted).toBe(`${platformOrigins.production}/v1/ping`);
  });

  it('posts to an exact origin the caller already checked', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    let posted: string | undefined;
    await postToPlatform({
      origin: 'https://other.example/some/path',
      path: '/v1/ping',
      body: '{}',
      headers: {},
      fetch: async (input) => {
        posted = String(input);
        return new Response('{}', { status: 200 });
      },
    });

    expect(posted).toBe('https://other.example/v1/ping');
  });
});

describe('creator SDK Paddle webhook verification', () => {
  const secret = 'pdl_ntfset_test_secret';
  const rawBody = '{"event_type":"transaction.completed"}';
  const now = new Date('2026-12-12T12:00:00Z');
  const timestamp = Math.floor(now.getTime() / 1000);

  function signed(at = timestamp) {
    const digest = createHmac('sha256', secret)
      .update(`${at}:${rawBody}`)
      .digest('hex');
    return `ts=${at};h1=${digest}`;
  }

  it('accepts a current signature over the raw body', () => {
    expect(
      verifyPaddleWebhook({ rawBody, signature: signed(), secret, now }),
    ).toBe(true);
  });

  it('accepts the raw body as bytes', () => {
    expect(
      verifyPaddleWebhook({
        rawBody: Buffer.from(rawBody),
        signature: signed(),
        secret,
        now,
      }),
    ).toBe(true);
  });

  it('refuses a body that changed after signing', () => {
    expect(
      verifyPaddleWebhook({
        rawBody: '{"event_type":"transaction.created"}',
        signature: signed(),
        secret,
        now,
      }),
    ).toBe(false);
  });

  it('refuses a signature signed with a different secret', () => {
    const digest = createHmac('sha256', 'other-secret')
      .update(`${timestamp}:${rawBody}`)
      .digest('hex');
    expect(
      verifyPaddleWebhook({
        rawBody,
        signature: `ts=${timestamp};h1=${digest}`,
        secret,
        now,
      }),
    ).toBe(false);
  });

  it('refuses a stale signature', () => {
    expect(
      verifyPaddleWebhook({
        rawBody,
        signature: signed(timestamp - 10),
        secret,
        now,
      }),
    ).toBe(false);
  });

  it('refuses a missing or malformed signature header', () => {
    expect(verifyPaddleWebhook({ rawBody, signature: undefined, secret })).toBe(
      false,
    );
    expect(
      verifyPaddleWebhook({ rawBody, signature: 'h1=abc', secret, now }),
    ).toBe(false);
    expect(
      verifyPaddleWebhook({ rawBody, signature: 'ts=abc;h1=def', secret, now }),
    ).toBe(false);
  });

  it('accepts any matching h1 when Paddle sends more than one', () => {
    expect(
      verifyPaddleWebhook({
        rawBody,
        signature: `ts=${timestamp};h1=deadbeef;${signed()}`,
        secret,
        now,
      }),
    ).toBe(true);
  });
});

describe('creator SDK Paddle webhook conversion', () => {
  it('reads the order id, checkout key, amount and currency', () => {
    expect(
      convertPaddleWebhook({
        event_type: 'transaction.completed',
        data: {
          custom_data: {
            order_id: 'order-1',
            checkout_nonce: 'checkout-key-0123456789',
          },
          details: { totals: { subtotal: '1200' } },
          currency_code: 'USD',
        },
      }),
    ).toEqual({
      orderId: 'order-1',
      checkoutKey: 'checkout-key-0123456789',
      amountMinor: 1200,
      currency: 'USD',
    });
  });

  it('throws when the order id is missing', () => {
    expect(() =>
      convertPaddleWebhook({
        data: {
          custom_data: { checkout_nonce: 'checkout-key-0123456789' },
          details: { totals: { subtotal: '1200' } },
          currency_code: 'USD',
        },
      }),
    ).toThrow('custom_data.order_id is missing');
  });

  it('throws when the checkout key is missing', () => {
    expect(() =>
      convertPaddleWebhook({
        data: {
          custom_data: { order_id: 'order-1' },
          details: { totals: { subtotal: '1200' } },
          currency_code: 'USD',
        },
      }),
    ).toThrow('custom_data.checkout_nonce is missing');
  });

  it('throws when the amount is missing', () => {
    expect(() =>
      convertPaddleWebhook({
        data: {
          custom_data: {
            order_id: 'order-1',
            checkout_nonce: 'checkout-key-0123456789',
          },
          currency_code: 'USD',
        },
      }),
    ).toThrow('transaction subtotal is invalid');
  });

  it.each(['0', '-1', '1.5', 'abc', '9007199254740992'])(
    'throws when the amount is invalid: %s',
    (subtotal) => {
      expect(() =>
        convertPaddleWebhook({
          data: {
            custom_data: {
              order_id: 'order-1',
              checkout_nonce: 'checkout-key-0123456789',
            },
            details: { totals: { subtotal } },
            currency_code: 'USD',
          },
        }),
      ).toThrow('transaction subtotal is invalid');
    },
  );

  it('throws when the amount is not a string', () => {
    expect(() =>
      convertPaddleWebhook({
        data: {
          custom_data: {
            order_id: 'order-1',
            checkout_nonce: 'checkout-key-0123456789',
          },
          details: { totals: { subtotal: true } },
          currency_code: 'USD',
        },
      }),
    ).toThrow('transaction subtotal is invalid');
  });

  it('throws when the currency is missing', () => {
    expect(() =>
      convertPaddleWebhook({
        data: {
          custom_data: {
            order_id: 'order-1',
            checkout_nonce: 'checkout-key-0123456789',
          },
          details: { totals: { subtotal: '1200' } },
        },
      }),
    ).toThrow('transaction currency is invalid');
  });

  it.each(['usd', 'US', 'USDX', 840])(
    'throws when the currency is invalid: %s',
    (currency) => {
      expect(() =>
        convertPaddleWebhook({
          data: {
            custom_data: {
              order_id: 'order-1',
              checkout_nonce: 'checkout-key-0123456789',
            },
            details: { totals: { subtotal: '1200' } },
            currency_code: currency,
          },
        }),
      ).toThrow('transaction currency is invalid');
    },
  );
});

describe('creator SDK paid notice', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('posts the checkout key with the bearer key and returns the response', async () => {
    const answer = new Response('{"outcome":"paid"}', { status: 200 });
    let url: string | undefined;
    let init: RequestInit | undefined;

    const result = await postPaidNotice({
      target: 'development',
      apiKey: 'fm_creator_key',
      orderId: 'order 1',
      checkoutKey: 'checkout-key-0123456789',
      amountMinor: 1200,
      currency: 'USD',
      fetch: async (input, requestInit) => {
        url = String(input);
        init = requestInit;
        return answer;
      },
    });

    expect(result).toBe(answer);
    expect(url).toBe(
      `${platformOrigins.development}/v1/orders/order%201/paid-notice`,
    );
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      'content-type': 'application/json',
      authorization: 'Bearer fm_creator_key',
    });
    expect(init?.body).toBe(
      '{"checkout_key":"checkout-key-0123456789","amount_minor":1200,"currency":"USD"}',
    );
  });

  it('uses the local platform when no target is named outside production', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    let posted: string | undefined;

    await postPaidNotice({
      apiKey: 'fm_creator_key',
      orderId: 'order-1',
      checkoutKey: 'checkout-key-0123456789',
      amountMinor: 1200,
      currency: 'USD',
      fetch: async (input) => {
        posted = String(input);
        return new Response('{}', { status: 200 });
      },
    });

    expect(posted).toBe(
      `${platformOrigins.development}/v1/orders/order-1/paid-notice`,
    );
  });

  it('refuses to choose a platform in production without a named target', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const send = vi.fn(async () => new Response('{}', { status: 200 }));

    await expect(
      postPaidNotice({
        apiKey: 'fm_creator_key',
        orderId: 'order-1',
        checkoutKey: 'checkout-key-0123456789',
        amountMinor: 1200,
        currency: 'USD',
        fetch: send,
      }),
    ).rejects.toThrow('explicit platform target');
    expect(send).not.toHaveBeenCalled();
  });

  it('posts to the named target', async () => {
    let posted: string | undefined;

    await postPaidNotice({
      target: 'staging',
      apiKey: 'fm_creator_key',
      orderId: 'order-1',
      checkoutKey: 'checkout-key-0123456789',
      amountMinor: 1200,
      currency: 'USD',
      fetch: async (input) => {
        posted = String(input);
        return new Response('{}', { status: 200 });
      },
    });

    expect(posted).toBe(
      `${platformOrigins.staging}/v1/orders/order-1/paid-notice`,
    );
  });
});

describe('creator SDK generic send', () => {
  it('posts the body and headers to origin plus path and returns the response', async () => {
    const answer = new Response('{"ok":true}', { status: 202 });
    const controller = new AbortController();
    let url: string | undefined;
    let init: RequestInit | undefined;

    const result = await postToPlatform({
      target: 'development',
      path: '/v1/public/things/a%20b',
      body: '{"a":1}',
      headers: { 'content-type': 'application/json', 'x-test': 'yes' },
      signal: controller.signal,
      fetch: async (input, requestInit) => {
        url = String(input);
        init = requestInit;
        return answer;
      },
    });

    expect(result).toBe(answer);
    expect(url).toBe(`${platformOrigins.development}/v1/public/things/a%20b`);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"a":1}');
    expect(init?.headers).toEqual({
      'content-type': 'application/json',
      'x-test': 'yes',
    });
    expect(init?.signal).toBe(controller.signal);
  });

  it('refuses a path that does not start with a slash and sends nothing', async () => {
    const send = vi.fn(async () => new Response('{}', { status: 200 }));

    await expect(
      postToPlatform({
        target: 'development',
        path: 'v1/ping',
        body: '{}',
        headers: {},
        fetch: send,
      }),
    ).rejects.toThrow('path must start with');
    expect(send).not.toHaveBeenCalled();
  });
});
