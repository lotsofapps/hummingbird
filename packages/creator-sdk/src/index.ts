import { createHmac, randomUUID } from 'node:crypto';

export const platformOrigins = {
  development: 'http://127.0.0.1:8080',
  staging: 'https://flea-market-creator-api-sg.onrender.com',
} as const;

export type PlatformTarget = keyof typeof platformOrigins;

export type PaddlePaidNoticeOptions = {
  /**
   * The platform that receives the notice. Unset, development and test (and an
   * unset NODE_ENV) mean the local platform. Production has no default: a
   * production caller must name its target, so a notice cannot reach staging by
   * accident.
   */
  target?: PlatformTarget;
  connectionId: string;
  notificationSecret: string;
  orderId: string;
  checkoutKey: string;
  amountMinor: string;
  currency: string;
  sellerId?: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  now?: () => number;
};

function resolveTarget(target: PlatformTarget | undefined): PlatformTarget {
  if (target) return target;
  if (process.env.NODE_ENV === 'production')
    throw new Error(
      'creator-sdk: NODE_ENV=production needs an explicit platform target',
    );
  return 'development';
}

export async function postPaddlePaidNotice({
  target,
  connectionId,
  notificationSecret,
  orderId,
  checkoutKey,
  amountMinor,
  currency,
  sellerId,
  fetch: send = globalThis.fetch,
  signal,
  now = Date.now,
}: PaddlePaidNoticeOptions): Promise<Response> {
  const origin = platformOrigins[resolveTarget(target)];
  const trimmedConnectionId = connectionId.trim();
  if (!trimmedConnectionId)
    throw new Error('provider_connection_id is required');
  if (!notificationSecret) throw new Error('notification_secret is required');

  const event = JSON.stringify({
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
  const signature = `ts=${timestamp};h1=${createHmac(
    'sha256',
    notificationSecret,
  )
    .update(`${timestamp}:${event}`)
    .digest('hex')}`;
  const url = `${origin}/v1/public/provider-callbacks/paddle/${encodeURIComponent(
    trimmedConnectionId,
  )}`;

  return send(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'paddle-signature': signature,
    },
    body: event,
    ...(signal ? { signal } : {}),
  });
}
