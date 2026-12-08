import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  platformOrigin,
  platformOrigins,
  postPaddlePaidNotice,
} from './index.js';

type PostedNotice = {
  url: string;
  init: RequestInit;
};

describe('Paddle paid notice SDK', () => {
  it('uses the configured environment origins', () => {
    expect(platformOrigins.development).toBe('http://127.0.0.1:8080');
    expect(platformOrigins.staging).toBe(
      'https://flea-market-creator-api-sg.onrender.com',
    );
    expect(platformOrigin).toBe(platformOrigins.development);
  });

  it('posts the Paddle notice to the connection callback with the platform signature', async () => {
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
      `${platformOrigin}/v1/public/provider-callbacks/paddle/connection%201`,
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
