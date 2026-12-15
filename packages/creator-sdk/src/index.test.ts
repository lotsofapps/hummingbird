import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  convertPaddleWebhook,
  issueClaimCode,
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
    expect(platformOrigins.development).toBe('http://buyer.localhost:8080');
    expect(platformOrigins.staging).toBe(
      'https://hummingbird-buyer-sg.onrender.com',
    );
    expect(platformOrigins.production).toBe(
      'https://hummingbird-buyer-sg.onrender.com',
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

  it('posts to the production buyer host in production', async () => {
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

describe('creator SDK usage helpers', () => {
  it('authorizes with the access secret alone and returns the decision', async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const result = await (
      await import('./index.js')
    ).authorizeUsage({
      origin: 'https://usage.example',
      apiKey: 'fm_key',
      accessSecret: 'secret-1',
      operation: 'answer',
      idempotencyKey: 'key-1',
      fetch: async (input, init) => {
        calls.push({ url: String(input), init });
        return new Response(
          JSON.stringify({
            decision: 'allowed',
            hold_id: 'hold-1',
            units_held: 1,
            remaining: 9,
            expires_at: '2026-12-15T12:05:00.000Z',
          }),
          { status: 200 },
        );
      },
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://usage.example/v1/usage/authorize');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.headers).toEqual({
      'content-type': 'application/json',
      authorization: 'Bearer fm_key',
    });
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      access_secret: 'secret-1',
      operation: 'answer',
      idempotency_key: 'key-1',
    });
    expect(result).toEqual({
      decision: 'allowed',
      hold_id: 'hold-1',
      units_held: 1,
      remaining: 9,
      expires_at: '2026-12-15T12:05:00.000Z',
    });
  });

  it('passes an explicit entitlement id and settles or releases a hold', async () => {
    const { authorizeUsage, settleUsage, releaseUsage } =
      await import('./index.js');
    const bodies: { path: string; body: Record<string, unknown> }[] = [];
    const send = async (input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push({
        path: new URL(String(input)).pathname,
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      const path = new URL(String(input)).pathname;
      return new Response(
        JSON.stringify(
          path.endsWith('/authorize')
            ? {
                decision: 'allowed',
                hold_id: 'h',
                units_held: 1,
                remaining: 9,
                expires_at: null,
              }
            : path.endsWith('/settle')
              ? { settled: 1, units_returned: 0, remaining: 9 }
              : { released: true, remaining: 10 },
        ),
        { status: 200 },
      );
    };
    await authorizeUsage({
      origin: 'https://usage.example',
      apiKey: 'fm_key',
      entitlementId: 'ent-1',
      accessSecret: 'secret-1',
      operation: 'answer',
      idempotencyKey: 'key-1',
      fetch: send,
    });
    await settleUsage({
      origin: 'https://usage.example',
      apiKey: 'fm_key',
      holdId: 'h',
      actualUnits: 1,
      idempotencyKey: 'key-2',
      fetch: send,
    });
    expect(
      await releaseUsage({
        origin: 'https://usage.example',
        apiKey: 'fm_key',
        holdId: 'h',
        idempotencyKey: 'key-3',
        fetch: send,
      }),
    ).toEqual({ released: true, remaining: 10 });
    expect(bodies).toEqual([
      {
        path: '/v1/usage/authorize',
        body: {
          entitlement_id: 'ent-1',
          access_secret: 'secret-1',
          operation: 'answer',
          idempotency_key: 'key-1',
        },
      },
      {
        path: '/v1/usage/settle',
        body: { hold_id: 'h', actual_units: 1, idempotency_key: 'key-2' },
      },
      {
        path: '/v1/usage/release',
        body: { hold_id: 'h', idempotency_key: 'key-3' },
      },
    ]);
  });

  it('surfaces a refused call as an error without the secret in the message', async () => {
    const { authorizeUsage } = await import('./index.js');
    await expect(
      authorizeUsage({
        origin: 'https://usage.example',
        apiKey: 'fm_key',
        accessSecret: 'secret-value',
        operation: 'answer',
        idempotencyKey: 'key-1',
        fetch: async () =>
          new Response(
            JSON.stringify({
              code: 'forbidden',
              message: 'invalid access secret',
            }),
            { status: 403 },
          ),
      }),
    ).rejects.toThrow('usage API answered 403: invalid access secret');
  });
});

describe('creator SDK claim code', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('posts the claimed sale with the bearer key and returns the response', async () => {
    const answer = new Response('{"claim_code":"HB-9F2C-4471"}', {
      status: 200,
    });
    let url: string | undefined;
    let init: RequestInit | undefined;

    const result = await issueClaimCode({
      target: 'development',
      apiKey: 'fm_creator_key',
      itemId: 'item 1',
      projectId: 'project-1',
      idempotencyKey: 'SHOP-2026-000123',
      fetch: async (input, requestInit) => {
        url = String(input);
        init = requestInit;
        return answer;
      },
    });

    expect(result).toBe(answer);
    expect(url).toBe(
      `${platformOrigins.development}/v1/items/item%201/claim-code`,
    );
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      'content-type': 'application/json',
      authorization: 'Bearer fm_creator_key',
    });
    expect(init?.body).toBe(
      '{"project_id":"project-1","idempotency_key":"SHOP-2026-000123"}',
    );
  });

  it('includes the optional payment code, channel and amount when given', async () => {
    let init: RequestInit | undefined;

    await issueClaimCode({
      target: 'staging',
      apiKey: 'fm_creator_key',
      itemId: 'item-1',
      projectId: 'project-1',
      idempotencyKey: 'SHOP-2026-000124',
      paymentCode: 'WX-2026-000123',
      channel: 'wechat',
      amountMinor: 1999,
      fetch: async (_input, requestInit) => {
        init = requestInit;
        return new Response('{"claim_code":"HB-1111-2222"}', { status: 200 });
      },
    });

    expect(init?.body).toBe(
      '{"project_id":"project-1","idempotency_key":"SHOP-2026-000124","payment_code":"WX-2026-000123","channel":"wechat","amount_minor":1999}',
    );
  });

  it('refuses to choose a platform in production without a named target', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const send = vi.fn(async () => new Response('{}', { status: 200 }));

    await expect(
      issueClaimCode({
        apiKey: 'fm_creator_key',
        itemId: 'item-1',
        projectId: 'project-1',
        idempotencyKey: 'SHOP-2026-000125',
        fetch: send,
      }),
    ).rejects.toThrow('explicit platform target');
    expect(send).not.toHaveBeenCalled();
  });

  it('posts to an exact origin and forwards the cancellation signal', async () => {
    const controller = new AbortController();
    let url: string | undefined;
    let init: RequestInit | undefined;

    await issueClaimCode({
      origin: 'https://other.example/some/path',
      apiKey: 'fm_creator_key',
      itemId: 'item-1',
      projectId: 'project-1',
      idempotencyKey: 'SHOP-2026-000126',
      signal: controller.signal,
      fetch: async (input, requestInit) => {
        url = String(input);
        init = requestInit;
        return new Response('{}', { status: 200 });
      },
    });

    expect(url).toBe('https://other.example/v1/items/item-1/claim-code');
    expect(init?.signal).toBe(controller.signal);
  });
});
