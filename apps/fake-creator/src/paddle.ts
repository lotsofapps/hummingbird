import { createHmac, randomUUID } from 'node:crypto';

export type PaddlePaidNotice = {
  notificationSecret: string;
  orderId: string;
  checkoutKey: string;
  amountMinor: string;
  currency: string;
  sellerId?: string;
  now: () => number;
};

// The platform path that takes a Paddle connection's callbacks.
export function paddleCallbackPath(connectionId: string): string {
  return `/v1/public/provider-callbacks/paddle/${encodeURIComponent(
    connectionId,
  )}`;
}

// A Paddle `transaction.completed` body, signed the way Paddle signs it:
// HMAC-SHA256 over `<timestamp>:<raw body>`, sent as `paddle-signature`.
export function signedPaddlePaidNotice({
  notificationSecret,
  orderId,
  checkoutKey,
  amountMinor,
  currency,
  sellerId,
  now,
}: PaddlePaidNotice): { body: string; signature: string } {
  const body = JSON.stringify({
    event_id: `evt_${randomUUID()}`,
    event_type: 'transaction.completed',
    data: {
      id: `txn_fake_${randomUUID()}`,
      ...(sellerId ? { business_id: sellerId } : {}),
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
