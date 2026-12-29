import { createHash, createSign, createVerify } from 'node:crypto';

export type WaffoServicePlanProductIds = {
  starter: string;
  builder: string;
  studio: string;
  studioExtraBlock: string;
};

export type WaffoServicePlanEnvironment = 'test' | 'prod';

export type WaffoServicePlanBillingOptions = {
  merchantId: string;
  privateKey: string;
  webhookPublicKey: string;
  storeSlug: string;
  productIds: WaffoServicePlanProductIds;
  environment?: WaffoServicePlanEnvironment;
  apiBase?: string;
  fetchImpl?: typeof fetch;
  toleranceMinutes?: number;
};

export type WaffoServicePlanTier = 'starter' | 'builder' | 'studio';

export type WaffoServicePlanWebhookKind =
  | 'activate'
  | 'renew'
  | 'recover'
  | 'canceling'
  | 'uncancel'
  | 'plan_changed'
  | 'plan_change_scheduled'
  | 'plan_change_failed'
  | 'canceled'
  | 'past_due';

export type WaffoServicePlanWebhookEvent = {
  eventId: string;
  eventType: string;
  kind: WaffoServicePlanWebhookKind;
  scope: 'plan' | 'extra_block';
  subscriptionId: string;
  creatorId: string;
  status: 'active' | 'past_due' | 'canceled';
  tier: WaffoServicePlanTier;
  studioExtraBlocks: number;
  occurredAt: Date;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  graceEndsAt: Date | null;
  effectiveAt: Date | null;
};

const eventKinds: Record<string, WaffoServicePlanWebhookKind> = {
  'subscription.activated': 'activate',
  'subscription.renewed': 'renew',
  'subscription.recovered': 'recover',
  'subscription.canceling': 'canceling',
  'subscription.uncanceled': 'uncancel',
  'subscription.plan_changed': 'plan_changed',
  'subscription.plan_change_scheduled': 'plan_change_scheduled',
  'subscription.plan_change_failed': 'plan_change_failed',
  'subscription.canceled': 'canceled',
  'subscription.past_due': 'past_due',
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
    throw new Error(`waffo: ${field} must be a date`);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime()))
    throw new Error(`waffo: ${field} must be a date`);
  return parsed;
}

function tier(value: unknown): WaffoServicePlanTier {
  if (value === 'starter' || value === 'builder' || value === 'studio')
    return value;
  throw new Error('waffo: missing or invalid tier metadata');
}

function errorMessage(payload: unknown): string | null {
  const root = record(payload);
  if (!root || !Array.isArray(root.errors)) return null;
  const first = record(root.errors[0]);
  return text(first?.message);
}

export function verifyWaffoSignature(input: {
  rawBody: string | Uint8Array;
  signature: string | undefined;
  publicKey: string;
  now: Date;
  toleranceMinutes?: number;
}): void {
  const { rawBody, signature, publicKey, now } = input;
  if (!signature || !publicKey) throw new Error('waffo: missing signature');
  let timestamp: number | undefined;
  let digest: string | undefined;
  for (const part of signature.split(',')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name === 't') timestamp = Number(value);
    else if (name === 'v1') digest = value;
  }
  if (
    timestamp === undefined ||
    !Number.isFinite(timestamp) ||
    !digest ||
    digest.length === 0
  )
    throw new Error('waffo: invalid signature header');
  const toleranceMs = (input.toleranceMinutes ?? 45) * 60 * 1000;
  if (Math.abs(now.getTime() - timestamp) > toleranceMs)
    throw new Error('waffo: stale signature');
  const body =
    typeof rawBody === 'string'
      ? rawBody
      : Buffer.from(rawBody).toString('utf8');
  const verifier = createVerify('RSA-SHA256');
  verifier.update(`${timestamp}.${body}`);
  verifier.end();
  let valid = false;
  try {
    valid = verifier.verify(publicKey, digest, 'base64');
  } catch {
    valid = false;
  }
  if (!valid) throw new Error('waffo: signature mismatch');
}

export function parseWaffoServicePlanWebhook(
  payload: unknown,
  now: Date,
  environment: WaffoServicePlanEnvironment = 'prod',
): WaffoServicePlanWebhookEvent | null {
  const root = record(payload);
  if (!root) throw new Error('waffo: missing event data');
  const eventType = text(root.eventType);
  const eventId = text(root.eventId);
  if (!eventType || !eventId)
    throw new Error('waffo: missing event id or type');
  const kind = eventKinds[eventType];
  if (!kind) return null;
  const mode = text(root.mode);
  if (!mode) throw new Error('waffo: missing event mode');
  if (mode !== environment)
    throw new Error('waffo: unexpected webhook environment');
  const data = record(root.data);
  if (!data) throw new Error('waffo: missing event data');
  const subscriptionId = text(data.orderId);
  if (!subscriptionId) throw new Error('waffo: missing order id');
  const orderMetadata = record(data.orderMetadata) ?? {};
  const kindMetadata = orderMetadata.kind;
  if (kindMetadata !== undefined && typeof kindMetadata !== 'string')
    throw new Error('waffo: invalid order metadata');
  const scope = kindMetadata === 'extra_block' ? 'extra_block' : 'plan';
  const creatorId =
    text(orderMetadata.creator_id) ?? text(data.orderMerchantExternalId);
  if (!creatorId) throw new Error('waffo: missing creator id');
  const eventTier = tier(orderMetadata.tier);
  if (scope === 'extra_block' && eventTier !== 'studio')
    throw new Error('waffo: extra blocks require the studio tier');
  const rawBlocks = orderMetadata.studio_extra_blocks;
  if (scope === 'extra_block') {
    if (rawBlocks !== undefined && rawBlocks !== 1)
      throw new Error('waffo: extra block quantity must be 1');
  } else if (rawBlocks !== undefined && rawBlocks !== 0) {
    throw new Error('waffo: extra blocks require a separate subscription');
  }
  const occurredAt = date(root.timestamp, 'timestamp') ?? now;
  const planChange = record(data.planChange);
  const rawEffectiveDate = planChange?.effectiveDate;
  const effectiveAt = date(rawEffectiveDate, 'planChange.effectiveDate');
  if (kind === 'plan_change_scheduled' && !effectiveAt)
    throw new Error('waffo: missing plan change effective date');
  const status =
    kind === 'past_due'
      ? 'past_due'
      : kind === 'canceled'
        ? 'canceled'
        : 'active';
  return {
    eventId,
    eventType,
    kind,
    scope,
    subscriptionId,
    creatorId,
    status,
    tier: eventTier,
    studioExtraBlocks: scope === 'extra_block' ? 1 : 0,
    occurredAt,
    currentPeriodStart: date(data.currentPeriodStart, 'currentPeriodStart'),
    currentPeriodEnd: date(data.currentPeriodEnd, 'currentPeriodEnd'),
    graceEndsAt: null,
    effectiveAt,
  };
}

function checkoutUrl(
  data: Record<string, unknown>,
  storeSlug: string,
  environment: WaffoServicePlanEnvironment,
): string {
  const raw = text(data.checkoutUrl);
  if (!raw) throw new Error('waffo checkout returned no URL');
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('waffo checkout returned an invalid URL');
  }
  if (parsed.protocol !== 'https:')
    throw new Error('waffo checkout returned an invalid URL');
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (!segments.includes(storeSlug))
    throw new Error('waffo checkout URL does not match the store');
  if (environment === 'test') parsed.searchParams.set('test', 'true');
  return parsed.toString();
}

export function createWaffoServicePlanBilling(
  options: WaffoServicePlanBillingOptions,
) {
  const apiBase = (options.apiBase ?? 'https://api.waffo.ai').replace(
    /\/$/,
    '',
  );
  const fetchImpl = options.fetchImpl ?? fetch;
  const environment = options.environment ?? 'prod';

  function signedHeaders(
    method: string,
    path: string,
    body: string,
  ): Record<string, string> {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const bodyHash = createHash('sha256').update(body).digest('base64');
    const canonical = `${method}\n${path}\n${timestamp}\n${bodyHash}`;
    const signer = createSign('RSA-SHA256');
    signer.update(canonical);
    signer.end();
    const signature = signer.sign(options.privateKey, 'base64');
    return {
      'content-type': 'application/json',
      'X-Merchant-Id': options.merchantId,
      'X-Timestamp': timestamp,
      'X-Signature': signature,
    };
  }

  async function request(
    method: string,
    path: string,
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const bodyText = JSON.stringify(body);
    const response = await fetchImpl(`${apiBase}${path}`, {
      method,
      headers: signedHeaders(method, path, bodyText),
      body: bodyText,
    });
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (!response.ok) {
      const message = errorMessage(payload);
      throw new Error(
        `waffo ${path} failed (${response.status})${message ? `: ${message}` : ''}`,
      );
    }
    const root = record(payload);
    if (!root) throw new Error(`waffo ${path} returned an invalid response`);
    const errors = errorMessage(payload);
    if (errors) throw new Error(`waffo ${path} failed: ${errors}`);
    const data = record(root.data);
    if (!data) throw new Error(`waffo ${path} returned no data`);
    return data;
  }

  return {
    async startCheckout(input: {
      creatorId: string;
      tier: WaffoServicePlanTier;
      studioExtraBlocks: number;
    }): Promise<{ checkoutUrl: string }> {
      if (input.studioExtraBlocks !== 0)
        throw new Error('waffo: extra blocks require a separate subscription');
      const data = await request(
        'POST',
        '/v1/actions/checkout/create-session',
        {
          productId: options.productIds[input.tier],
          currency: 'USD',
          metadata: {
            creator_id: input.creatorId,
            tier: input.tier,
            studio_extra_blocks: 0,
          },
          orderMerchantExternalId: input.creatorId,
        },
      );
      return {
        checkoutUrl: checkoutUrl(data, options.storeSlug, environment),
      };
    },
    async changeSubscription(input: {
      creatorId: string;
      subscriptionId: string;
      tier: WaffoServicePlanTier;
      studioExtraBlocks: number;
      changeTiming: 'immediate' | 'next_period';
    }): Promise<{ checkoutUrl: string }> {
      if (input.studioExtraBlocks !== 0)
        throw new Error('waffo: extra blocks require a separate subscription');
      const data = await request(
        'POST',
        '/v1/actions/checkout/create-session',
        {
          productId: options.productIds[input.tier],
          currency: 'USD',
          originOrderId: input.subscriptionId,
          changeTiming: input.changeTiming,
          metadata: {
            creator_id: input.creatorId,
            tier: input.tier,
            studio_extra_blocks: 0,
          },
          orderMerchantExternalId: input.creatorId,
        },
      );
      return {
        checkoutUrl: checkoutUrl(data, options.storeSlug, environment),
      };
    },
    async startExtraBlockCheckout(input: {
      creatorId: string;
    }): Promise<{ checkoutUrl: string }> {
      const data = await request(
        'POST',
        '/v1/actions/checkout/create-session',
        {
          productId: options.productIds.studioExtraBlock,
          currency: 'USD',
          metadata: {
            creator_id: input.creatorId,
            kind: 'extra_block',
            tier: 'studio',
            studio_extra_blocks: 1,
          },
          orderMerchantExternalId: input.creatorId,
        },
      );
      return {
        checkoutUrl: checkoutUrl(data, options.storeSlug, environment),
      };
    },
    async cancelExtraBlock(input: { orderId: string }): Promise<void> {
      await request('POST', '/v1/actions/subscription-order/cancel-order', {
        orderId: input.orderId,
      });
    },
    verifyWebhookSignature(input: {
      rawBody: string | Uint8Array;
      signature: string | undefined;
      now: Date;
    }): void {
      verifyWaffoSignature({
        ...input,
        publicKey: options.webhookPublicKey,
        ...(options.toleranceMinutes === undefined
          ? {}
          : { toleranceMinutes: options.toleranceMinutes }),
      });
    },
    parseWebhookEvent(payload: unknown, now: Date) {
      return parseWaffoServicePlanWebhook(payload, now, environment);
    },
  };
}
