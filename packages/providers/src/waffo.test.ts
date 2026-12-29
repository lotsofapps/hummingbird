import {
  createHash,
  createSign,
  createVerify,
  generateKeyPairSync,
} from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createWaffoServicePlanBilling,
  parseWaffoServicePlanWebhook,
  verifyWaffoSignature,
  type WaffoServicePlanProductIds,
} from './waffo.js';

const productIds: WaffoServicePlanProductIds = {
  starter: 'PROD_starter',
  builder: 'PROD_builder',
  studio: 'PROD_studio',
  studioExtraBlock: 'PROD_block',
};
const storeSlug = 'hummingbird-test';
const now = new Date('2026-02-01T12:00:00Z');

const merchantKeys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const webhookKeys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

type FakeRequest = {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
  json: Record<string, unknown>;
  merchantSignatureValid: boolean;
};

type FakeReply = { status?: number; body?: unknown; rawBody?: string };

async function startFakeWaffo() {
  const requests: FakeRequest[] = [];
  let reply: ((request: FakeRequest) => FakeReply) | null = null;
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const parsed: unknown = body ? JSON.parse(body) : {};
      const json =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {};
      const method = request.method ?? '';
      const path = request.url ?? '';
      const timestamp = String(request.headers['x-timestamp'] ?? '');
      const bodyHash = createHash('sha256').update(body).digest('base64');
      const canonical = `${method}\n${path}\n${timestamp}\n${bodyHash}`;
      const verifier = createVerify('RSA-SHA256');
      verifier.update(canonical);
      verifier.end();
      const signature = String(request.headers['x-signature'] ?? '');
      const merchantSignatureValid =
        request.headers['x-merchant-id'] === 'MER_test' &&
        /^\d+$/.test(timestamp) &&
        signature.length > 0 &&
        verifier.verify(merchantKeys.publicKey, signature, 'base64');
      const recorded: FakeRequest = {
        method,
        path,
        headers: request.headers,
        body,
        json,
        merchantSignatureValid,
      };
      requests.push(recorded);
      const custom = reply?.(recorded);
      let status = custom?.status ?? 200;
      let responseBody = custom?.body;
      if (!reply) {
        if (path === '/v1/actions/checkout/create-session') {
          const mode = path.includes('change') ? 'change' : 'checkout';
          const change = typeof json.originOrderId === 'string';
          responseBody = {
            data: {
              sessionId: 'cs_test',
              checkoutUrl: `https://pancake.waffo.ai/store/${storeSlug}/${
                change ? 'change' : mode
              }/cs_test`,
              expiresAt: '2026-02-02T12:00:00.000Z',
            },
          };
        } else if (path === '/v1/actions/subscription-order/cancel-order') {
          responseBody = {
            data: { orderId: json.orderId, status: 'canceling' },
          };
        } else {
          status = 404;
          responseBody = { data: null, errors: [{ message: 'not found' }] };
        }
      }
      response.statusCode = status;
      response.setHeader('content-type', 'application/json');
      if (custom?.rawBody !== undefined) response.end(custom.rawBody);
      else response.end(JSON.stringify(responseBody ?? {}));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    apiBase: `http://127.0.0.1:${address.port}`,
    requests,
    setReply(next: ((request: FakeRequest) => FakeReply) | null) {
      reply = next;
    },
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}

const servers: Awaited<ReturnType<typeof startFakeWaffo>>[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

async function fakeWaffo() {
  const server = await startFakeWaffo();
  servers.push(server);
  return server;
}

function signedWebhook(
  rawBody: string,
  timestampMs = now.getTime(),
  privateKey = webhookKeys.privateKey,
): string {
  const signer = createSign('RSA-SHA256');
  signer.update(`${timestampMs}.${rawBody}`);
  signer.end();
  const signature = signer.sign(privateKey, 'base64');
  return `t=${timestampMs},v1=${signature}`;
}

function payload(
  overrides: {
    root?: Record<string, unknown>;
    data?: Record<string, unknown>;
  } = {},
): Record<string, unknown> {
  return {
    id: 'ORD_1',
    timestamp: '2026-02-01T11:00:00.000Z',
    eventType: 'subscription.activated',
    eventId: 'ORD_1',
    storeId: 'STO_test',
    storeName: 'Hummingbird Test',
    mode: 'test',
    data: {
      orderId: 'ORD_1',
      orderStatus: 'active',
      buyerEmail: 'buyer@example.com',
      currency: 'USD',
      orderMetadata: {
        creator_id: 'creator-1',
        tier: 'starter',
        studio_extra_blocks: 0,
      },
      productMetadata: {},
      orderMerchantExternalId: 'creator-1',
      currentPeriodStart: '2026-02-01',
      currentPeriodEnd: '2026-03-01',
      ...overrides.data,
    },
    ...overrides.root,
  };
}

describe('Waffo webhook signature verification', () => {
  it('accepts a matching RSA signature within tolerance', () => {
    const rawBody = '{"eventType":"subscription.activated"}';
    expect(() =>
      verifyWaffoSignature({
        rawBody,
        signature: signedWebhook(rawBody),
        publicKey: webhookKeys.publicKey,
        now,
      }),
    ).not.toThrow();
    expect(() =>
      verifyWaffoSignature({
        rawBody: new TextEncoder().encode(rawBody),
        signature: signedWebhook(rawBody),
        publicKey: webhookKeys.publicKey,
        now,
      }),
    ).not.toThrow();
  });

  it('rejects missing, malformed, stale and mismatched signatures', () => {
    const rawBody = '{"eventType":"subscription.activated"}';
    expect(() =>
      verifyWaffoSignature({
        rawBody,
        signature: undefined,
        publicKey: webhookKeys.publicKey,
        now,
      }),
    ).toThrow('missing signature');
    expect(() =>
      verifyWaffoSignature({
        rawBody,
        signature: 'v1=abc',
        publicKey: webhookKeys.publicKey,
        now,
      }),
    ).toThrow('invalid signature header');
    expect(() =>
      verifyWaffoSignature({
        rawBody,
        signature: 't=123,v1=',
        publicKey: webhookKeys.publicKey,
        now,
      }),
    ).toThrow('invalid signature header');
    expect(() =>
      verifyWaffoSignature({
        rawBody,
        signature: signedWebhook(rawBody, now.getTime() - 46 * 60 * 1000),
        publicKey: webhookKeys.publicKey,
        now,
      }),
    ).toThrow('stale signature');
    expect(() =>
      verifyWaffoSignature({
        rawBody,
        signature: signedWebhook(
          rawBody,
          now.getTime(),
          merchantKeys.privateKey,
        ),
        publicKey: webhookKeys.publicKey,
        now,
      }),
    ).toThrow('signature mismatch');
    expect(() =>
      verifyWaffoSignature({
        rawBody,
        signature: signedWebhook(rawBody),
        publicKey: 'not a public key',
        now,
      }),
    ).toThrow('signature mismatch');
  });

  it('honours the configured tolerance', () => {
    const rawBody = '{}';
    expect(() =>
      verifyWaffoSignature({
        rawBody,
        signature: signedWebhook(rawBody, now.getTime() - 10 * 60 * 1000),
        publicKey: webhookKeys.publicKey,
        now,
        toleranceMinutes: 5,
      }),
    ).toThrow('stale signature');
  });
});

describe('Waffo service plan webhook parsing', () => {
  it('maps an activation to creator, tier, period and order ids', () => {
    expect(parseWaffoServicePlanWebhook(payload(), now, 'test')).toEqual({
      eventId: 'ORD_1',
      eventType: 'subscription.activated',
      kind: 'activate',
      scope: 'plan',
      subscriptionId: 'ORD_1',
      creatorId: 'creator-1',
      status: 'active',
      tier: 'starter',
      studioExtraBlocks: 0,
      occurredAt: new Date('2026-02-01T11:00:00.000Z'),
      currentPeriodStart: new Date('2026-02-01T00:00:00.000Z'),
      currentPeriodEnd: new Date('2026-03-01T00:00:00.000Z'),
      graceEndsAt: null,
      effectiveAt: null,
    });
  });

  it('maps every subscription event kind and ignores unrelated events', () => {
    const kinds: [string, string, string][] = [
      ['subscription.renewed', 'renew', 'active'],
      ['subscription.recovered', 'recover', 'active'],
      ['subscription.canceling', 'canceling', 'active'],
      ['subscription.uncanceled', 'uncancel', 'active'],
      ['subscription.plan_changed', 'plan_changed', 'active'],
      ['subscription.plan_change_failed', 'plan_change_failed', 'active'],
      ['subscription.canceled', 'canceled', 'canceled'],
      ['subscription.past_due', 'past_due', 'past_due'],
    ];
    for (const [eventType, kind, status] of kinds) {
      expect(
        parseWaffoServicePlanWebhook(
          payload({ root: { eventType } }),
          now,
          'test',
        ),
      ).toMatchObject({ kind, status });
    }
    expect(
      parseWaffoServicePlanWebhook(
        payload({ root: { eventType: 'subscription.payment_succeeded' } }),
        now,
        'test',
      ),
    ).toBeNull();
    expect(
      parseWaffoServicePlanWebhook(
        payload({ root: { eventType: 'order.completed' } }),
        now,
        'test',
      ),
    ).toBeNull();
  });

  it('parses plan change effective dates and metadata fallback creator', () => {
    expect(
      parseWaffoServicePlanWebhook(
        payload({
          data: {
            orderMetadata: {
              tier: 'builder',
              studio_extra_blocks: 0,
            },
          },
        }),
        now,
        'test',
      ),
    ).toMatchObject({
      kind: 'activate',
      tier: 'builder',
      creatorId: 'creator-1',
    });
    expect(
      parseWaffoServicePlanWebhook(
        payload({
          root: { eventType: 'subscription.plan_change_scheduled' },
          data: {
            planChange: { effectiveDate: '2026-03-01T00:00:00.000Z' },
          },
        }),
        now,
        'test',
      ),
    ).toMatchObject({
      kind: 'plan_change_scheduled',
      effectiveAt: new Date('2026-03-01T00:00:00.000Z'),
    });
    expect(
      parseWaffoServicePlanWebhook(
        payload({
          root: { eventType: 'subscription.plan_changed' },
          data: {
            planChange: { effectiveDate: null },
            currentPeriodStart: null,
            currentPeriodEnd: null,
          },
        }),
        now,
        'test',
      ),
    ).toMatchObject({ effectiveAt: null, currentPeriodStart: null });
  });

  it('marks extra block subscriptions and rejects combined or invalid metadata', () => {
    const extra = payload({
      data: {
        orderMetadata: {
          creator_id: 'creator-1',
          kind: 'extra_block',
          tier: 'studio',
          studio_extra_blocks: 1,
        },
      },
    });
    expect(parseWaffoServicePlanWebhook(extra, now, 'test')).toMatchObject({
      scope: 'extra_block',
      tier: 'studio',
      studioExtraBlocks: 1,
    });
    expect(() =>
      parseWaffoServicePlanWebhook(
        payload({
          data: {
            orderMetadata: {
              creator_id: 'creator-1',
              kind: 'extra_block',
              tier: 'builder',
              studio_extra_blocks: 1,
            },
          },
        }),
        now,
        'test',
      ),
    ).toThrow('extra blocks require the studio tier');
    expect(() =>
      parseWaffoServicePlanWebhook(
        payload({
          data: {
            orderMetadata: {
              creator_id: 'creator-1',
              kind: 'extra_block',
              tier: 'studio',
              studio_extra_blocks: 2,
            },
          },
        }),
        now,
        'test',
      ),
    ).toThrow('extra block quantity must be 1');
    expect(() =>
      parseWaffoServicePlanWebhook(
        payload({
          data: {
            orderMetadata: {
              creator_id: 'creator-1',
              tier: 'studio',
              studio_extra_blocks: 1,
            },
          },
        }),
        now,
        'test',
      ),
    ).toThrow('extra blocks require a separate subscription');
    expect(() =>
      parseWaffoServicePlanWebhook(
        payload({
          data: {
            orderMetadata: { creator_id: 'creator-1', kind: 3, tier: 'studio' },
          },
        }),
        now,
        'test',
      ),
    ).toThrow('invalid order metadata');
  });

  it('rejects malformed, missing metadata and wrong-environment events', () => {
    expect(() => parseWaffoServicePlanWebhook(null, now, 'test')).toThrow(
      'missing event data',
    );
    expect(() =>
      parseWaffoServicePlanWebhook(payload({ root: { eventId: '' } }), now),
    ).toThrow('missing event id or type');
    expect(() =>
      parseWaffoServicePlanWebhook(
        payload({ root: { mode: 'prod' } }),
        now,
        'test',
      ),
    ).toThrow('unexpected webhook environment');
    expect(() =>
      parseWaffoServicePlanWebhook(payload({ root: { mode: null } }), now),
    ).toThrow('missing event mode');
    expect(() => parseWaffoServicePlanWebhook({}, now)).toThrow(
      'missing event id or type',
    );
    expect(() =>
      parseWaffoServicePlanWebhook(
        payload({ data: { orderId: '' } }),
        now,
        'test',
      ),
    ).toThrow('missing order id');
    expect(() =>
      parseWaffoServicePlanWebhook(
        payload({
          data: {
            orderMetadata: { tier: 'starter' },
            orderMerchantExternalId: '',
          },
        }),
        now,
        'test',
      ),
    ).toThrow('missing creator id');
    expect(() =>
      parseWaffoServicePlanWebhook(
        payload({ data: { orderMetadata: { creator_id: 'creator-1' } } }),
        now,
        'test',
      ),
    ).toThrow('missing or invalid tier metadata');
    expect(() =>
      parseWaffoServicePlanWebhook(
        payload({ root: { timestamp: 'not-a-date' } }),
        now,
        'test',
      ),
    ).toThrow('timestamp must be a date');
    expect(() =>
      parseWaffoServicePlanWebhook(
        payload({
          root: { eventType: 'subscription.plan_change_scheduled' },
          data: { planChange: { effectiveDate: null } },
        }),
        now,
        'test',
      ),
    ).toThrow('missing plan change effective date');
    expect(() =>
      parseWaffoServicePlanWebhook(
        payload({ data: { planChange: { effectiveDate: 'bad' } } }),
        now,
        'test',
      ),
    ).toThrow('planChange.effectiveDate must be a date');
    expect(() =>
      parseWaffoServicePlanWebhook(
        payload({ data: { currentPeriodEnd: 'bad' } }),
        now,
        'test',
      ),
    ).toThrow('currentPeriodEnd must be a date');
  });
});

describe('Waffo service plan billing client', () => {
  function billing(apiBase: string, environment: 'test' | 'prod' = 'test') {
    return createWaffoServicePlanBilling({
      merchantId: 'MER_test',
      privateKey: merchantKeys.privateKey,
      webhookPublicKey: webhookKeys.publicKey,
      storeSlug,
      productIds,
      environment,
      apiBase,
    });
  }

  it('creates a signed checkout session and appends the test flag', async () => {
    const fake = await fakeWaffo();
    await expect(
      billing(fake.apiBase).startCheckout({
        creatorId: 'creator-1',
        tier: 'builder',
        studioExtraBlocks: 0,
      }),
    ).resolves.toEqual({
      checkoutUrl: `https://pancake.waffo.ai/store/${storeSlug}/checkout/cs_test?test=true`,
    });
    expect(fake.requests).toHaveLength(1);
    const request = fake.requests[0]!;
    expect(request.method).toBe('POST');
    expect(request.path).toBe('/v1/actions/checkout/create-session');
    expect(request.merchantSignatureValid).toBe(true);
    expect(request.json).toEqual({
      productId: 'PROD_builder',
      currency: 'USD',
      metadata: {
        creator_id: 'creator-1',
        tier: 'builder',
        studio_extra_blocks: 0,
      },
      orderMerchantExternalId: 'creator-1',
    });
  });

  it('creates plan change, extra block and cancel requests', async () => {
    const fake = await fakeWaffo();
    const client = billing(fake.apiBase, 'prod');
    await expect(
      client.changeSubscription({
        creatorId: 'creator-1',
        subscriptionId: 'ORD_old',
        tier: 'studio',
        studioExtraBlocks: 0,
        changeTiming: 'next_period',
      }),
    ).resolves.toEqual({
      checkoutUrl: `https://pancake.waffo.ai/store/${storeSlug}/change/cs_test`,
    });
    expect(fake.requests[0]!.json).toEqual({
      productId: 'PROD_studio',
      currency: 'USD',
      originOrderId: 'ORD_old',
      changeTiming: 'next_period',
      metadata: {
        creator_id: 'creator-1',
        tier: 'studio',
        studio_extra_blocks: 0,
      },
      orderMerchantExternalId: 'creator-1',
    });
    await expect(
      client.startExtraBlockCheckout({ creatorId: 'creator-1' }),
    ).resolves.toEqual({
      checkoutUrl: `https://pancake.waffo.ai/store/${storeSlug}/checkout/cs_test`,
    });
    expect(fake.requests[1]!.json).toEqual({
      productId: 'PROD_block',
      currency: 'USD',
      metadata: {
        creator_id: 'creator-1',
        kind: 'extra_block',
        tier: 'studio',
        studio_extra_blocks: 1,
      },
      orderMerchantExternalId: 'creator-1',
    });
    await client.cancelExtraBlock({ orderId: 'ORD_block' });
    expect(fake.requests[2]!.path).toBe(
      '/v1/actions/subscription-order/cancel-order',
    );
    expect(fake.requests[2]!.json).toEqual({ orderId: 'ORD_block' });
    expect(
      fake.requests.every((request) => request.merchantSignatureValid),
    ).toBe(true);
  });

  it('rejects extra blocks on plan checkout and change without a request', async () => {
    const fake = await fakeWaffo();
    const client = billing(fake.apiBase);
    await expect(
      client.startCheckout({
        creatorId: 'creator-1',
        tier: 'studio',
        studioExtraBlocks: 1,
      }),
    ).rejects.toThrow('extra blocks require a separate subscription');
    await expect(
      client.changeSubscription({
        creatorId: 'creator-1',
        subscriptionId: 'ORD_1',
        tier: 'studio',
        studioExtraBlocks: 1,
        changeTiming: 'immediate',
      }),
    ).rejects.toThrow('extra blocks require a separate subscription');
    expect(fake.requests).toHaveLength(0);
  });

  it('surfaces Waffo errors from create-session and cancel-order', async () => {
    const fake = await fakeWaffo();
    fake.setReply(() => ({
      status: 400,
      body: {
        data: null,
        errors: [
          {
            message: 'Immediate plan change requires at least 24 hours',
          },
        ],
      },
    }));
    const client = billing(fake.apiBase);
    await expect(
      client.changeSubscription({
        creatorId: 'creator-1',
        subscriptionId: 'ORD_1',
        tier: 'builder',
        studioExtraBlocks: 0,
        changeTiming: 'immediate',
      }),
    ).rejects.toThrow(
      'waffo /v1/actions/checkout/create-session failed (400): Immediate plan change requires at least 24 hours',
    );
    fake.setReply(() => ({ status: 500, rawBody: '' }));
    await expect(
      client.startExtraBlockCheckout({ creatorId: 'creator-1' }),
    ).rejects.toThrow('failed (500)');
    fake.setReply(() => ({
      status: 200,
      body: { data: null, errors: [{ message: 'bad' }] },
    }));
    await expect(
      client.cancelExtraBlock({ orderId: 'ORD_block' }),
    ).rejects.toThrow(
      'waffo /v1/actions/subscription-order/cancel-order failed: bad',
    );
  });

  it('fails closed on invalid checkout URLs and response envelopes', async () => {
    const fake = await fakeWaffo();
    const client = billing(fake.apiBase);
    const cases: { reply: FakeReply; error: string }[] = [
      {
        reply: { body: { data: {} } },
        error: 'waffo checkout returned no URL',
      },
      {
        reply: { body: { data: { checkoutUrl: 'not a url' } } },
        error: 'waffo checkout returned an invalid URL',
      },
      {
        reply: {
          body: { data: { checkoutUrl: 'http://pancake.waffo.ai/x' } },
        },
        error: 'waffo checkout returned an invalid URL',
      },
      {
        reply: {
          body: {
            data: {
              checkoutUrl:
                'https://pancake.waffo.ai/store/another-store/checkout/cs_1',
            },
          },
        },
        error: 'waffo checkout URL does not match the store',
      },
      {
        reply: { rawBody: 'not json' },
        error: 'returned an invalid response',
      },
      {
        reply: { body: { data: 'wrong' } },
        error: 'returned no data',
      },
    ];
    for (const entry of cases) {
      fake.setReply(() => entry.reply);
      await expect(
        client.startCheckout({
          creatorId: 'creator-1',
          tier: 'starter',
          studioExtraBlocks: 0,
        }),
      ).rejects.toThrow(entry.error);
    }
  });

  it('verifies webhook signatures and parses events with its environment', async () => {
    const fake = await fakeWaffo();
    const client = createWaffoServicePlanBilling({
      merchantId: 'MER_test',
      privateKey: merchantKeys.privateKey,
      webhookPublicKey: webhookKeys.publicKey,
      storeSlug,
      productIds,
      environment: 'test',
      apiBase: fake.apiBase,
      toleranceMinutes: 30,
    });
    const rawBody = JSON.stringify(payload());
    expect(() =>
      client.verifyWebhookSignature({
        rawBody,
        signature: signedWebhook(rawBody),
        now,
      }),
    ).not.toThrow();
    expect(() =>
      client.verifyWebhookSignature({
        rawBody,
        signature: signedWebhook(rawBody, now.getTime() - 31 * 60 * 1000),
        now,
      }),
    ).toThrow('stale signature');
    expect(() =>
      client.verifyWebhookSignature({
        rawBody,
        signature: signedWebhook(
          rawBody,
          now.getTime(),
          merchantKeys.privateKey,
        ),
        now,
      }),
    ).toThrow('signature mismatch');
    expect(client.parseWebhookEvent(JSON.parse(rawBody), now)).toMatchObject({
      kind: 'activate',
      tier: 'starter',
      creatorId: 'creator-1',
    });
    expect(() =>
      client.parseWebhookEvent(payload({ root: { mode: 'prod' } }), now),
    ).toThrow('unexpected webhook environment');
  });
});
