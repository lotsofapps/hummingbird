import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * Checks the `Paddle-Signature` header the creator received with the webhook.
 * Paddle signs `<ts>:<raw body>` with HMAC-SHA256 and sends `ts=...;h1=...`.
 * The raw body bytes are required, so parse the body after this check, never
 * before. A stale timestamp is refused, so a captured call cannot be replayed.
 */
export function verifyPaddleWebhook({
  rawBody,
  signature,
  secret,
  now = new Date(),
  toleranceSeconds = 5,
}: {
  rawBody: string | Uint8Array;
  signature: string | undefined;
  secret: string;
  now?: Date;
  toleranceSeconds?: number;
}): boolean {
  if (!signature || !secret) return false;
  let timestamp: number | undefined;
  const digests: string[] = [];
  for (const part of signature.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name === 'ts') timestamp = Number(value);
    else if (name === 'h1') digests.push(value);
  }
  if (
    timestamp === undefined ||
    !Number.isFinite(timestamp) ||
    digests.length === 0
  )
    return false;
  if (Math.abs(now.getTime() / 1000 - timestamp) > toleranceSeconds)
    return false;
  const body = typeof rawBody === 'string' ? Buffer.from(rawBody) : rawBody;
  const expected = createHmac('sha256', secret)
    .update(`${timestamp}:`)
    .update(body)
    .digest();
  return digests.some((digest) => {
    const given = Buffer.from(digest, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** The order, checkout key and expected amount carried in a Paddle webhook. */
export type PaddleWebhookOrder = {
  orderId: string;
  checkoutKey: string;
  amountMinor: number;
  currency: string;
};

/**
 * Reads the order id, checkout key, amount and currency Paddle carries in a
 * completed transaction. The creator must verify the signature first with
 * `verifyPaddleWebhook`; the platform trusts this notice because the creator's
 * API token proves the tenant.
 */
export function convertPaddleWebhook(payload: unknown): PaddleWebhookOrder {
  const data = record(record(payload)?.data);
  const custom = record(data?.custom_data);
  const orderId = custom?.order_id;
  const checkoutKey = custom?.checkout_nonce;
  if (typeof orderId !== 'string' || orderId.length === 0)
    throw new Error('Paddle custom_data.order_id is missing');
  if (typeof checkoutKey !== 'string' || checkoutKey.length === 0)
    throw new Error('Paddle custom_data.checkout_nonce is missing');
  const subtotal = record(record(data?.details)?.totals)?.subtotal;
  if (typeof subtotal !== 'string')
    throw new Error('Paddle transaction subtotal is invalid');
  const amountMinor = Number(subtotal);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0)
    throw new Error('Paddle transaction subtotal is invalid');
  const currency = data?.currency_code;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency))
    throw new Error('Paddle transaction currency is invalid');
  return { orderId, checkoutKey, amountMinor, currency };
}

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
