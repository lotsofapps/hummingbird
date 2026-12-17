import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  createPaddleServicePlanBilling,
  parsePaddleServicePlanWebhook,
  verifyPaddleSignature,
  type PaddleServicePlanPriceIds,
} from './paddle.js';

const priceIds: PaddleServicePlanPriceIds = {
  starter: 'pri_starter',
  builder: 'pri_builder',
  studio: 'pri_studio',
  studioExtraBlock: 'pri_block',
};

const now = new Date('2026-02-01T12:00:00Z');

function signed(
  rawBody: string,
  secret: string,
  timestamp = Math.floor(now.getTime() / 1000),
): string {
  const digest = createHmac('sha256', secret)
    .update(`${timestamp}:`)
    .update(rawBody)
    .digest('hex');
  return `ts=${timestamp};h1=${digest}`;
}

function payload(
  data: Record<string, unknown> = {},
  root: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    event_id: 'evt_1',
    event_type: 'subscription.updated',
    occurred_at: '2026-02-01T11:00:00Z',
    data: {
      id: 'sub_1',
      customer_id: 'ctm_1',
      status: 'active',
      custom_data: { creator_id: 'creator-1' },
      items: [{ price_id: priceIds.starter, quantity: 1 }],
      current_billing_period: {
        starts_at: '2026-02-01T00:00:00Z',
        ends_at: '2026-03-01T00:00:00Z',
      },
      ...data,
    },
    ...root,
  };
}

describe('Paddle signature verification', () => {
  it('accepts a matching HMAC within tolerance', () => {
    const rawBody = '{"event_id":"evt_1"}';
    expect(() =>
      verifyPaddleSignature({
        rawBody,
        signature: signed(rawBody, 'secret'),
        secret: 'secret',
        now,
      }),
    ).not.toThrow();
  });

  it('rejects missing, stale and mismatched signatures', () => {
    const rawBody = '{"event_id":"evt_1"}';
    expect(() =>
      verifyPaddleSignature({
        rawBody,
        signature: undefined,
        secret: 'secret',
        now,
      }),
    ).toThrow('missing signature');
    expect(() =>
      verifyPaddleSignature({
        rawBody,
        signature: signed(
          rawBody,
          'secret',
          Math.floor(now.getTime() / 1000) - 10,
        ),
        secret: 'secret',
        now,
      }),
    ).toThrow('stale signature');
    expect(() =>
      verifyPaddleSignature({
        rawBody,
        signature: signed(rawBody, 'other'),
        secret: 'secret',
        now,
      }),
    ).toThrow('signature mismatch');
  });
});

describe('Paddle service plan webhook parsing', () => {
  it('maps a base subscription event to tier, period and creator', () => {
    expect(parsePaddleServicePlanWebhook(payload(), now, priceIds)).toEqual({
      eventId: 'evt_1',
      subscriptionId: 'sub_1',
      customerId: 'ctm_1',
      creatorId: 'creator-1',
      status: 'active',
      tier: 'starter',
      studioExtraBlocks: 0,
      occurredAt: new Date('2026-02-01T11:00:00Z'),
      currentPeriodStart: new Date('2026-02-01T00:00:00Z'),
      currentPeriodEnd: new Date('2026-03-01T00:00:00Z'),
      graceEndsAt: null,
    });
  });

  it('sums Studio extra blocks and maps statuses', () => {
    const studio = parsePaddleServicePlanWebhook(
      payload(
        {
          status: 'trialing',
          items: [
            { price: { id: priceIds.studio }, quantity: 1 },
            { price_id: priceIds.studioExtraBlock, quantity: 2 },
            { price_id: priceIds.studioExtraBlock, quantity: 3 },
          ],
          grace_ends_at: '2026-02-05T00:00:00Z',
          current_period_end: '2026-03-01T00:00:00Z',
          current_billing_period: null,
        },
        { event_type: 'subscription.trialing', occurred_at: undefined },
      ),
      now,
      priceIds,
    );
    expect(studio).toMatchObject({
      status: 'active',
      tier: 'studio',
      studioExtraBlocks: 5,
      currentPeriodStart: null,
      currentPeriodEnd: new Date('2026-03-01T00:00:00Z'),
      graceEndsAt: new Date('2026-02-05T00:00:00Z'),
      occurredAt: now,
    });

    for (const [raw, expected] of [
      ['past_due', 'past_due'],
      ['paused', 'restricted'],
      ['restricted', 'restricted'],
      ['canceled', 'canceled'],
    ] as const) {
      expect(
        parsePaddleServicePlanWebhook(payload({ status: raw }), now, priceIds)
          .status,
      ).toBe(expected);
    }
    expect(
      parsePaddleServicePlanWebhook(
        payload({ status: undefined }, { event_type: 'subscription.canceled' }),
        now,
        priceIds,
      ).status,
    ).toBe('canceled');
  });

  it('reads the creator id from data when custom_data is absent', () => {
    const parsed = parsePaddleServicePlanWebhook(
      payload({
        custom_data: null,
        creator_id: 'creator-2',
        customer_id: null,
      }),
      now,
      priceIds,
    );
    expect(parsed.creatorId).toBe('creator-2');
    expect(parsed.customerId).toBeNull();
  });

  it('rejects malformed or unsupported subscription events', () => {
    const bad: Record<string, unknown>[] = [
      payload({}, { event_type: 'transaction.completed' }),
      payload({}, { event_id: undefined }),
      payload({}, { event_type: undefined }),
      payload({}, { data: undefined }),
      payload({ id: undefined }),
      payload({ status: 'unknown' }),
      payload({ items: undefined }),
      payload({ items: [{ price_id: priceIds.starter }] }),
      payload({ items: [{ price_id: priceIds.starter, quantity: 2 }] }),
      payload({ items: [{ price_id: 'pri_unknown', quantity: 1 }] }),
      payload({
        items: [{ price_id: priceIds.studioExtraBlock, quantity: 1 }],
      }),
      payload({
        items: [
          { price_id: priceIds.starter, quantity: 1 },
          { price_id: priceIds.builder, quantity: 1 },
        ],
      }),
      payload({
        items: [
          { price_id: priceIds.starter, quantity: 1 },
          { price_id: priceIds.studioExtraBlock, quantity: 1 },
        ],
      }),
      payload({ current_billing_period: { starts_at: 'not a date' } }),
      payload({}, { occurred_at: 'not a date' }),
    ];
    for (const event of bad) {
      expect(() =>
        parsePaddleServicePlanWebhook(event, now, priceIds),
      ).toThrow();
    }
  });
});

describe('Paddle service plan billing client', () => {
  function fetchStub(response: Response) {
    const fetchImpl = vi.fn<typeof fetch>(async () => response);
    return { fetchImpl };
  }

  function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }

  function billing(fetchImpl: typeof fetch, toleranceSeconds?: number) {
    return createPaddleServicePlanBilling({
      apiKey: 'api-key',
      webhookSecret: 'webhook-secret',
      priceIds,
      apiBase: 'https://paddle.test/',
      fetchImpl,
      ...(toleranceSeconds === undefined ? {} : { toleranceSeconds }),
    });
  }

  it('creates checkout transactions with base and Studio block items', async () => {
    const { fetchImpl } = fetchStub(
      jsonResponse({ data: { checkout: { url: 'https://pay.test/1' } } }),
    );
    const client = billing(fetchImpl);
    await expect(
      client.startCheckout({
        creatorId: 'creator-1',
        tier: 'studio',
        studioExtraBlocks: 2,
        subscriptionId: 'sub_1',
      }),
    ).resolves.toEqual({ checkoutUrl: 'https://pay.test/1' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://paddle.test/transactions');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      authorization: 'Bearer api-key',
      'content-type': 'application/json',
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      items: [
        { price_id: priceIds.studio, quantity: 1 },
        { price_id: priceIds.studioExtraBlock, quantity: 2 },
      ],
      custom_data: { creator_id: 'creator-1', subscription_id: 'sub_1' },
    });
  });

  it('omits block items and subscription id when unused', async () => {
    const { fetchImpl } = fetchStub(
      jsonResponse({ data: { checkout_url: 'https://pay.test/2' } }),
    );
    const client = billing(fetchImpl);
    await expect(
      client.startCheckout({
        creatorId: 'creator-1',
        tier: 'starter',
        studioExtraBlocks: 0,
        subscriptionId: null,
      }),
    ).resolves.toEqual({ checkoutUrl: 'https://pay.test/2' });
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).toEqual({
      items: [{ price_id: priceIds.starter, quantity: 1 }],
      custom_data: { creator_id: 'creator-1' },
    });
  });

  it('fails checkout on HTTP errors, missing URLs and invalid blocks', async () => {
    const failed = billing(fetchStub(jsonResponse({}, 500)).fetchImpl);
    await expect(
      failed.startCheckout({
        creatorId: 'creator-1',
        tier: 'starter',
        studioExtraBlocks: 0,
        subscriptionId: null,
      }),
    ).rejects.toThrow('paddle checkout failed (500)');

    const noUrl = billing(fetchStub(jsonResponse({ data: {} })).fetchImpl);
    await expect(
      noUrl.startCheckout({
        creatorId: 'creator-1',
        tier: 'starter',
        studioExtraBlocks: 0,
        subscriptionId: null,
      }),
    ).rejects.toThrow('paddle checkout returned no URL');

    const { fetchImpl } = fetchStub(jsonResponse({}));
    await expect(
      billing(fetchImpl).startCheckout({
        creatorId: 'creator-1',
        tier: 'starter',
        studioExtraBlocks: 1,
        subscriptionId: null,
      }),
    ).rejects.toThrow('extra blocks require the studio tier');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('patches upgrades with the chosen proration mode', async () => {
    const { fetchImpl } = fetchStub(jsonResponse({}));
    const client = billing(fetchImpl);
    await client.changeSubscription({
      subscriptionId: 'sub/1',
      tier: 'builder',
      studioExtraBlocks: 0,
      mode: 'upgrade',
    });
    await client.changeSubscription({
      subscriptionId: 'sub/1',
      tier: 'studio',
      studioExtraBlocks: 1,
      mode: 'upgrade',
      prorationBillingMode: 'prorated_next_billing_period',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0]![0]).toBe(
      'https://paddle.test/subscriptions/sub%2F1',
    );
    expect(fetchImpl.mock.calls[0]![1]?.method).toBe('PATCH');
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).toEqual({
      items: [{ price_id: priceIds.builder, quantity: 1 }],
      proration_billing_mode: 'prorated_immediately',
    });
    expect(JSON.parse(String(fetchImpl.mock.calls[1]![1]?.body))).toEqual({
      items: [
        { price_id: priceIds.studio, quantity: 1 },
        { price_id: priceIds.studioExtraBlock, quantity: 1 },
      ],
      proration_billing_mode: 'prorated_next_billing_period',
    });
  });

  it('schedules downgrades for the next billing period without billing', async () => {
    const { fetchImpl } = fetchStub(jsonResponse({}));
    await billing(fetchImpl).changeSubscription({
      subscriptionId: 'sub_1',
      tier: 'starter',
      studioExtraBlocks: 0,
      mode: 'downgrade',
    });
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).toEqual({
      items: [{ price_id: priceIds.starter, quantity: 1 }],
      effective_from: 'next_billing_period',
      proration_billing_mode: 'do_not_bill',
    });
  });

  it('reports subscription update failures', async () => {
    const client = billing(fetchStub(jsonResponse({}, 422)).fetchImpl);
    await expect(
      client.changeSubscription({
        subscriptionId: 'sub_1',
        tier: 'starter',
        studioExtraBlocks: 0,
        mode: 'upgrade',
      }),
    ).rejects.toThrow('paddle subscription update failed (422)');
  });

  it('verifies signatures and parses webhooks with the configured prices', () => {
    const client = billing(fetchStub(jsonResponse({})).fetchImpl, 30);
    const rawBody = JSON.stringify(payload());
    expect(() =>
      client.verifyWebhookSignature({
        rawBody,
        signature: signed(rawBody, 'webhook-secret'),
        now,
      }),
    ).not.toThrow();
    expect(() =>
      client.verifyWebhookSignature({
        rawBody,
        signature: signed(rawBody, 'wrong-secret'),
        now,
      }),
    ).toThrow('signature mismatch');
    expect(client.parseWebhookEvent(JSON.parse(rawBody), now)).toMatchObject({
      tier: 'starter',
      creatorId: 'creator-1',
    });
  });
});
