import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { platformOrigins, postPaddlePaidNotice } from './index.js';

type PostedNotice = {
  url: string;
  init: RequestInit;
};

const notice = {
  connectionId: 'connection-1',
  notificationSecret: 'whsec_test',
  orderId: 'order-1',
  checkoutKey: 'checkout-key-1',
  amountMinor: '500',
  currency: 'USD',
};

describe('Paddle paid notice SDK', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses the configured environment origins', () => {
    expect(platformOrigins.development).toBe('http://127.0.0.1:8080');
    expect(platformOrigins.staging).toBe(
      'https://flea-market-creator-api-sg.onrender.com',
    );
  });

  it('posts to the local platform outside production when no target is named', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    let posted: string | undefined;
    await postPaddlePaidNotice({
      ...notice,
      fetch: async (input) => {
        posted = String(input);
        return new Response('{}', { status: 200 });
      },
    });

    expect(posted).toBe(
      `${platformOrigins.development}/v1/public/provider-callbacks/paddle/connection-1`,
    );
  });

  it('refuses to choose a platform in production without a named target', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const send = vi.fn(async () => new Response('{}', { status: 200 }));

    await expect(
      postPaddlePaidNotice({ ...notice, fetch: send }),
    ).rejects.toThrow('explicit platform target');
    expect(send).not.toHaveBeenCalled();
  });

  it('posts to the named target in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    let posted: string | undefined;
    await postPaddlePaidNotice({
      ...notice,
      target: 'staging',
      fetch: async (input) => {
        posted = String(input);
        return new Response('{}', { status: 200 });
      },
    });

    expect(posted).toBe(
      `${platformOrigins.staging}/v1/public/provider-callbacks/paddle/connection-1`,
    );
  });

  it('posts the Paddle notice to the connection callback with the platform signature', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    let posted: PostedNotice | undefined;
    await postPaddlePaidNotice({
      connectionId: 'connection 1',
      notificationSecret: 'whsec_test',
      orderId: 'order-1',
      checkoutKey: 'checkout-key-1',
      amountMinor: '500',
      currency: 'USD',
      sellerId: 'biz_test',
      now: () => 1_700_000_000_000,
      fetch: async (input, init) => {
        posted = { url: String(input), init: init ?? {} };
        return new Response('{}', { status: 200 });
      },
    });

    expect(posted?.url).toBe(
      `${platformOrigins.development}/v1/public/provider-callbacks/paddle/connection%201`,
    );
    expect(posted?.init.method).toBe('POST');
    expect(new Headers(posted?.init.headers).get('content-type')).toBe(
      'application/json',
    );

    const body = String(posted?.init.body);
    expect(JSON.parse(body)).toMatchObject({
      event_type: 'transaction.completed',
      data: {
        business_id: 'biz_test',
        custom_data: {
          order_id: 'order-1',
          checkout_nonce: 'checkout-key-1',
        },
        details: { totals: { subtotal: '500' } },
        currency_code: 'USD',
      },
    });

    const signature = new Headers(posted?.init.headers).get('paddle-signature');
    const match = /^ts=(\d+);h1=([0-9a-f]{64})$/.exec(signature ?? '');
    expect(match?.[1]).toBe('1700000000');
    expect(match?.[2]).toBe(
      createHmac('sha256', 'whsec_test')
        .update(`1700000000:${body}`)
        .digest('hex'),
    );
  });
});
