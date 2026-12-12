import { createHmac, randomUUID } from 'node:crypto';

export type PaddlePaidNotice = {
  notificationSecret: string;
  orderId: string;
  checkoutKey: string;
  amountMinor: string;
  currency: string;
  now: () => number;
};

// A Paddle `transaction.completed` body, signed the way Paddle signs it:
// HMAC-SHA256 over `<timestamp>:<raw body>`, sent as `paddle-signature`.
// The fake creator treats this as the provider webhook it received.
export function signedPaddlePaidNotice({
  notificationSecret,
  orderId,
  checkoutKey,
  amountMinor,
  currency,
  now,
}: PaddlePaidNotice): { body: string; signature: string } {
  const body = JSON.stringify({
    event_id: `evt_${randomUUID()}`,
    event_type: 'transaction.completed',
    data: {
      id: `txn_fake_${randomUUID()}`,
      custom_data: {
        order_id: orderId,
        checkout_nonce: checkoutKey,
      },
      details: { totals: { subtotal: amountMinor } },
      currency_code: currency,
    },
  });
  const timestamp = Math.floor(now() / 1000);
  const digest = createHmac('sha256', notificationSecret)
    .update(`${timestamp}:${body}`)
    .digest('hex');
  return { body, signature: `ts=${timestamp};h1=${digest}` };
}
