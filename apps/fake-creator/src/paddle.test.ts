import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { paddleCallbackPath, signedPaddlePaidNotice } from './paddle.js';

const notice = {
  notificationSecret: 'whsec_test',
  orderId: 'order-1',
  checkoutKey: 'checkout-key-1',
  amountMinor: '500',
  currency: 'USD',
  sellerId: 'biz_test',
  now: () => 1_700_000_000_000,
};

describe('fake Paddle notice', () => {
  it('builds a transaction.completed body with the order fields', () => {
    const { body } = signedPaddlePaidNotice(notice);

    expect(JSON.parse(body)).toMatchObject({
      event_id: expect.stringMatching(/^evt_/),
      event_type: 'transaction.completed',
      data: {
        id: expect.stringMatching(/^txn_fake_/),
        business_id: 'biz_test',
        custom_data: {
          order_id: 'order-1',
          checkout_nonce: 'checkout-key-1',
        },
        details: { totals: { subtotal: '500' } },
        currency_code: 'USD',
      },
    });
  });

  it('omits business_id when no seller is set', () => {
    const { body } = signedPaddlePaidNotice({ ...notice, sellerId: '' });

    expect(JSON.parse(body).data).not.toHaveProperty('business_id');
  });

  it('signs timestamp and body with the notification secret', () => {
    const { body, signature } = signedPaddlePaidNotice(notice);

    const match = /^ts=(\d+);h1=([0-9a-f]{64})$/.exec(signature);
    expect(match?.[1]).toBe('1700000000');
    expect(match?.[2]).toBe(
      createHmac('sha256', 'whsec_test')
        .update(`1700000000:${body}`)
        .digest('hex'),
    );
  });
});

describe('paddleCallbackPath', () => {
  it('names the platform callback for a connection, encoded', () => {
    expect(paddleCallbackPath('connection 1')).toBe(
      '/v1/public/provider-callbacks/paddle/connection%201',
    );
  });
});
