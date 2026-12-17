import { createHmac, timingSafeEqual } from 'node:crypto';

export type PaddleServicePlanPriceIds = {
  starter: string;
  builder: string;
  studio: string;
  studioExtraBlock: string;
};

export type PaddleServicePlanBillingOptions = {
  apiKey: string;
  webhookSecret: string;
  priceIds: PaddleServicePlanPriceIds;
  apiBase?: string;
  fetchImpl?: typeof fetch;
  toleranceSeconds?: number;
};

type PaddleSubscriptionStatus =
  'active' | 'past_due' | 'restricted' | 'canceled';

export type PaddleServicePlanTier = 'starter' | 'builder' | 'studio';

export type PaddleServicePlanWebhookEvent = {
  eventId: string;
  subscriptionId: string;
  customerId: string | null;
  creatorId: string | null;
  status: PaddleSubscriptionStatus;
  tier: PaddleServicePlanTier;
  studioExtraBlocks: number;
  occurredAt: Date;
  currentPeriodStart: Date | null;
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

function priceIdOf(item: Record<string, unknown>): string | null {
  return text(item.price_id) ?? text(record(item.price)?.id);
}

function buildSubscriptionItems(
  priceIds: PaddleServicePlanPriceIds,
  tier: PaddleServicePlanTier,
  studioExtraBlocks: number,
): { price_id: string; quantity: number }[] {
  if (tier !== 'studio' && studioExtraBlocks > 0)
    throw new Error('paddle: extra blocks require the studio tier');
  const items = [{ price_id: priceIds[tier], quantity: 1 }];
  if (studioExtraBlocks > 0)
    items.push({
      price_id: priceIds.studioExtraBlock,
      quantity: studioExtraBlocks,
    });
  return items;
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
  priceIds: PaddleServicePlanPriceIds,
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
  if (!Array.isArray(data.items))
    throw new Error('paddle: missing subscription items');
  let tier: PaddleServicePlanTier | null = null;
  let studioExtraBlocks = 0;
  for (const rawItem of data.items) {
    const item = record(rawItem);
    if (!item) throw new Error('paddle: invalid subscription item');
    const priceId = priceIdOf(item);
    if (!priceId) throw new Error('paddle: missing subscription item price');
    const quantity =
      item.quantity === undefined
        ? (() => {
            throw new Error('paddle: missing subscription item quantity');
          })()
        : nonNegativeInt(item.quantity, 'quantity');
    if (priceId === priceIds.studioExtraBlock) {
      studioExtraBlocks += quantity;
      continue;
    }
    let itemTier: PaddleServicePlanTier | null = null;
    if (priceId === priceIds.starter) itemTier = 'starter';
    else if (priceId === priceIds.builder) itemTier = 'builder';
    else if (priceId === priceIds.studio) itemTier = 'studio';
    if (!itemTier) throw new Error('paddle: unknown subscription price');
    if (tier !== null) throw new Error('paddle: multiple base prices');
    if (quantity !== 1)
      throw new Error('paddle: base price quantity must be 1');
    tier = itemTier;
  }
  if (tier === null) throw new Error('paddle: missing base subscription price');
  if (tier !== 'studio' && studioExtraBlocks > 0)
    throw new Error('paddle: extra blocks require the studio tier');
  const period = record(data.current_billing_period);
  const currentPeriodStart = date(
    period?.starts_at,
    'current_billing_period.starts_at',
  );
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
    tier,
    studioExtraBlocks,
    occurredAt,
    currentPeriodStart,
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
      tier: PaddleServicePlanTier;
      studioExtraBlocks: number;
      subscriptionId: string | null;
    }): Promise<{ checkoutUrl: string }> {
      const response = await fetchImpl(`${apiBase}/transactions`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${options.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          items: buildSubscriptionItems(
            options.priceIds,
            input.tier,
            input.studioExtraBlocks,
          ),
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
    async changeSubscription(input: {
      subscriptionId: string;
      tier: PaddleServicePlanTier;
      studioExtraBlocks: number;
      mode: 'upgrade' | 'downgrade';
      prorationBillingMode?:
        'prorated_immediately' | 'prorated_next_billing_period' | undefined;
    }): Promise<void> {
      const body =
        input.mode === 'downgrade'
          ? {
              items: buildSubscriptionItems(
                options.priceIds,
                input.tier,
                input.studioExtraBlocks,
              ),
              effective_from: 'next_billing_period',
              proration_billing_mode: 'do_not_bill',
            }
          : {
              items: buildSubscriptionItems(
                options.priceIds,
                input.tier,
                input.studioExtraBlocks,
              ),
              proration_billing_mode:
                input.prorationBillingMode ?? 'prorated_immediately',
            };
      const response = await fetchImpl(
        `${apiBase}/subscriptions/${encodeURIComponent(input.subscriptionId)}`,
        {
          method: 'PATCH',
          headers: {
            authorization: `Bearer ${options.apiKey}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(body),
        },
      );
      if (!response.ok)
        throw new Error(
          `paddle subscription update failed (${response.status})`,
        );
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
      return parsePaddleServicePlanWebhook(payload, now, options.priceIds);
    },
  };
}
