import { createHmac, timingSafeEqual } from 'node:crypto';

export type PaddleServicePlanBillingOptions = {
  apiKey: string;
  webhookSecret: string;
  priceId: string;
  apiBase?: string;
  fetchImpl?: typeof fetch;
  toleranceSeconds?: number;
};

type PaddleSubscriptionStatus =
  'active' | 'past_due' | 'restricted' | 'canceled';

export type PaddleServicePlanWebhookEvent = {
  eventId: string;
  subscriptionId: string;
  customerId: string | null;
  creatorId: string | null;
  status: PaddleSubscriptionStatus;
  paidLiveSlots: number;
  occurredAt: Date;
  currentPeriodEnd: Date | null;
  graceEndsAt: Date | null;
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function date(value: unknown, field: string): Date | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' && !(value instanceof Date))
    throw new Error(`paddle: ${field} must be a date`);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime()))
    throw new Error(`paddle: ${field} must be a date`);
  return parsed;
}

function nonNegativeInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error(`paddle: ${field} must be a non-negative integer`);
  return value;
}

export function verifyPaddleSignature(input: {
  rawBody: string | Uint8Array;
  signature: string | undefined;
  secret: string;
  now: Date;
  toleranceSeconds?: number;
}): void {
  const { rawBody, signature, secret, now } = input;
  if (!signature || !secret) throw new Error('paddle: missing signature');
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
    throw new Error('paddle: invalid signature header');
  if (
    Math.abs(now.getTime() / 1000 - timestamp) > (input.toleranceSeconds ?? 5)
  )
    throw new Error('paddle: stale signature');
  const body =
    typeof rawBody === 'string' ? Buffer.from(rawBody) : Buffer.from(rawBody);
  const expected = createHmac('sha256', secret)
    .update(`${timestamp}:`)
    .update(body)
    .digest();
  const valid = digests.some((digest) => {
    const given = Buffer.from(digest, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!valid) throw new Error('paddle: signature mismatch');
}

export function parsePaddleServicePlanWebhook(
  payload: unknown,
  now: Date,
): PaddleServicePlanWebhookEvent {
  const root = record(payload);
  const data = record(root?.data);
  if (!root || !data) throw new Error('paddle: missing event data');
  const eventId = text(root.event_id) ?? text(root.id);
  const eventType =
    text(root.event_type) ?? text(root.event_type_name) ?? text(root.type);
  if (!eventId || !eventType)
    throw new Error('paddle: missing event id or type');
  if (!eventType.startsWith('subscription.'))
    throw new Error('paddle: not a subscription event');
  const subscriptionId = text(data.id) ?? text(data.subscription_id);
  if (!subscriptionId) throw new Error('paddle: missing subscription id');
  const custom = record(data.custom_data);
  const customerId = text(data.customer_id);
  const creatorId = text(custom?.creator_id) ?? text(data.creator_id);
  const rawStatus =
    text(data.status) ?? eventType.slice('subscription.'.length);
  const status: PaddleSubscriptionStatus =
    rawStatus === 'active' || rawStatus === 'trialing'
      ? 'active'
      : rawStatus === 'past_due'
        ? 'past_due'
        : rawStatus === 'canceled'
          ? 'canceled'
          : rawStatus === 'paused' || rawStatus === 'restricted'
            ? 'restricted'
            : (() => {
                throw new Error('paddle: unsupported subscription status');
              })();
  const items = Array.isArray(data.items) ? data.items : [];
  const firstItem = record(items[0]);
  const quantity =
    data.quantity !== undefined
      ? nonNegativeInt(data.quantity, 'quantity')
      : firstItem?.quantity !== undefined
        ? nonNegativeInt(firstItem.quantity, 'quantity')
        : (() => {
            throw new Error('paddle: missing subscription quantity');
          })();
  const period = record(data.current_billing_period);
  const currentPeriodEnd =
    date(period?.ends_at, 'current_billing_period.ends_at') ??
    date(data.current_period_end, 'current_period_end');
  const graceEndsAt = date(data.grace_ends_at, 'grace_ends_at');
  const occurredAt =
    date(root.occurred_at, 'occurred_at') ??
    date(root.occurredAt, 'occurredAt') ??
    now;
  return {
    eventId,
    subscriptionId,
    customerId,
    creatorId,
    status,
    paidLiveSlots: quantity,
    occurredAt,
    currentPeriodEnd,
    graceEndsAt,
  };
}

export function createPaddleServicePlanBilling(
  options: PaddleServicePlanBillingOptions,
) {
  const apiBase = (options.apiBase ?? 'https://api.paddle.com').replace(
    /\/$/,
    '',
  );
  const fetchImpl = options.fetchImpl ?? fetch;
  return {
    async startCheckout(input: {
      creatorId: string;
      liveSlots: number;
      subscriptionId: string | null;
    }): Promise<{ checkoutUrl: string }> {
      const response = await fetchImpl(`${apiBase}/transactions`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${options.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          items: [{ price_id: options.priceId, quantity: input.liveSlots }],
          custom_data: {
            creator_id: input.creatorId,
            ...(input.subscriptionId
              ? { subscription_id: input.subscriptionId }
              : {}),
          },
        }),
      });
      if (!response.ok)
        throw new Error(`paddle checkout failed (${response.status})`);
      const payload = record(await response.json());
      const data = record(payload?.data);
      const checkout = record(data?.checkout);
      const url = text(checkout?.url) ?? text(data?.checkout_url);
      if (!url) throw new Error('paddle checkout returned no URL');
      return { checkoutUrl: url };
    },
    verifyWebhookSignature(input: {
      rawBody: string | Uint8Array;
      signature: string | undefined;
      now: Date;
    }): void {
      verifyPaddleSignature({
        ...input,
        secret: options.webhookSecret,
        ...(options.toleranceSeconds === undefined
          ? {}
          : { toleranceSeconds: options.toleranceSeconds }),
      });
    },
    parseWebhookEvent(payload: unknown, now: Date) {
      return parsePaddleServicePlanWebhook(payload, now);
    },
  };
}
