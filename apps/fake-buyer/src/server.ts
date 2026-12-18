import { randomBytes, randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { LogEventName } from '@hummingbird/observability';
import { createServiceLog } from '@hummingbird/observability';

// A fake buyer for one run of the money path. It talks to a running Creator
// API and Usage API over public HTTP only, never SQL, and drives the loopback
// fake creator through them: provisioning, buyer read, checkout, the creator's
// paid notice sent twice, claim redemption twice and the usage hold,
// settle and release calls.
//
// One run is one story. It carries one run id on every request, prints exactly
// one line per step as it happens and appends the same lines to
// <journalDir>/<run-id>.jsonl. The run never tears the stack down; a failing
// step stops the run and leaves the stack up. It is a development and test
// tool and is never imported by a production entrypoint.
//
// The file is named server.ts to stay the same shape as apps/fake-creator,
// even though this process is a client. The step names below are the
// vocabulary the journal and the printed lines use.

export const buyerSteps = [
  'creator.provisioned',
  'project.promoted',
  'project.checkout_url.saved',
  'creator.endpoint.attached',
  'plan.created',
  'plan.version.created',
  'item.created',
  'item.published',
  'buyer.item.read',
  'buyer.checkout.started',
  'creator.paid_notice.sent',
  'buyer.purchase.paid',
  'creator.paid_notice.duplicate',
  'claim.redeemed',
  'claim.redeem.refused',
  'usage.authorized',
  'usage.settled',
  'usage.released',
] as const satisfies readonly LogEventName[];

export type BuyerStep = (typeof buyerSteps)[number] | 'run.failed';

export type FakeBuyerOptions = {
  /** Creator API base URL. */
  creatorApiUrl: string;
  /** Usage API base URL. */
  usageApiUrl: string;
  /** Operator token that authorises provisioning. */
  operatorToken: string;
  /** The fake creator's contract endpoint, attached as the item endpoint. */
  creatorEndpoint: string;
  /** Bearer token the creator service expects. */
  creatorBearerToken: string;
  /** Where the run journal is written. Defaults to var/runs. */
  journalDir?: string;
  now?: (() => Date) | undefined;
  /** Receives every step line exactly as it is written to the journal. */
  write?: ((line: string) => void) | undefined;
  requestTimeoutMs?: number;
};

export type FakeBuyerFailure = { step: string; cause: string };

export type FakeBuyerResult = {
  runId: string;
  journalPath: string;
  ok: boolean;
  /** The public buy link id, when the item was created. */
  linkId: string | null;
  /** 0 when every step passed, 1 when a step refused. For the entrypoint. */
  exitCode: 0 | 1;
  steps: number;
  failure: FakeBuyerFailure | null;
};

const defaultJournalDir = 'var/runs';
const defaultTimeoutMs = 15_000;
// The paid notice issues the claim at once. The wait covers a slow local
// database and any transient retries without blocking the run forever.
const purchaseTimeoutMs = 45_000;
const priceMinor = 500;
const currency = 'USD';
const quota = 100;
const settleUnits = 60;
// `maximum` holds the whole budget in one call, `answer` is the cheap
// operation the release phase uses.
const operations = { answer: 1, maximum: quota, over_budget: quota + 1 };

// Only locating ids, an outcome and a cause may reach a journal line. The
// allowlist and the secret-shaped guard together keep a claim code, an access
// secret, a key, a purchase handle or a buyer email out of the journal even if
// a future caller passes one.
const allowedFields = new Set([
  'outcome',
  'cause',
  'failed_step',
  'creator_id',
  'connection_id',
  'item_id',
  'plan_version_id',
  'order_id',
  'entitlement_id',
  'hold_id',
  'operation',
  'status',
]);

const emailValuePattern = /[\w.+-]+@[\w-]+\.[\w.-]+/;

type BuyerFields = Record<string, string | number | null | undefined>;

type Json = Record<string, unknown>;

type HttpResult = {
  status: number;
  payload: unknown;
  headers: Headers;
};

class BuyerStepError extends Error {
  readonly step: string;
  override readonly cause: string;

  constructor(step: string, cause: string) {
    super(cause);
    this.name = 'BuyerStepError';
    this.step = step;
    this.cause = cause;
  }
}

export function assertFakeBuyerEnvironment(env: {
  NODE_ENV?: string | undefined;
}): void {
  if (env.NODE_ENV === 'production')
    throw new Error(
      'fake-buyer refuses to run with NODE_ENV=production; it is a development and test tool',
    );
}

function newRunId(now: number): string {
  return `fb-${now.toString(36)}-${randomBytes(3).toString('hex')}`;
}

function objectField(payload: unknown): Json {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    throw new Error('the response was not a JSON object');
  return payload as Json;
}

function stringField(payload: unknown, name: string): string {
  const value = objectField(payload)[name];
  if (typeof value !== 'string' || value.length === 0)
    throw new Error(`the response carried no ${name}`);
  return value;
}

function numberField(payload: unknown, name: string): number {
  const value = objectField(payload)[name];
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error(`the response carried no ${name}`);
  return value;
}

function booleanField(payload: unknown, name: string): boolean {
  const value = objectField(payload)[name];
  if (typeof value !== 'boolean')
    throw new Error(`the response carried no ${name}`);
  return value;
}

function expect(condition: boolean, cause: string): void {
  if (!condition) throw new Error(cause);
}

// The platform hands the buyer to the creator's checkout page and carries the
// checkout key in that URL. The fake buyer reads it back from the handoff,
// proving the paid notice uses the same key.
function checkoutKeyFromUrl(checkoutUrl: string, orderId: string): string {
  const url = new URL(checkoutUrl);
  if (url.searchParams.get('order_id') !== orderId)
    throw new Error('the checkout page carried another order');
  const key = url.searchParams.get('checkout_key');
  if (!key) throw new Error('the checkout page carried no checkout key');
  return key;
}

function failureDetail(result: HttpResult): string {
  const payload = result.payload;
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const code = (payload as Json).code;
    if (typeof code === 'string' && code) return `${result.status} ${code}`;
  }
  return String(result.status);
}

function purchaseHandleFrom(headers: Headers): string | null {
  for (const entry of headers.getSetCookie()) {
    const match = /(?:^|;\s*)hb_purchase=([^;]+)/.exec(entry);
    if (!match?.[1]) continue;
    const decoded = decodeURIComponent(match[1]);
    try {
      const parsed: unknown = JSON.parse(decoded);
      if (Array.isArray(parsed))
        return typeof parsed[0] === 'string' ? parsed[0] : null;
    } catch {
      // A single handle is the pre-list cookie format.
    }
    return decoded || null;
  }
  return null;
}

export async function runFakeBuyer(
  options: FakeBuyerOptions,
): Promise<FakeBuyerResult> {
  const now = options.now ?? (() => new Date());
  const write = options.write ?? ((line: string) => process.stdout.write(line));
  const timeoutMs = options.requestTimeoutMs ?? defaultTimeoutMs;
  const journalDir = options.journalDir ?? defaultJournalDir;
  const runId = newRunId(now().getTime());
  mkdirSync(journalDir, { recursive: true });
  const journalPath = join(journalDir, `${runId}.jsonl`);

  let stepCount = 0;
  let failure: FakeBuyerFailure | null = null;
  let itemLinkId: string | null = null;

  // The journal is a service log written to a file: one JSON object per step,
  // in the same shape every service writes, carrying this run's id.
  const journal = createServiceLog({
    service: 'fake-buyer',
    now,
    write: (line) => {
      const text = JSON.stringify(line);
      appendFileSync(journalPath, `${text}\n`);
      write(`${text}\n`);
    },
  });

  function record(event: BuyerStep, fields: BuyerFields): void {
    const allowed: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (!allowedFields.has(key)) continue;
      if (value === null || value === undefined || value === '') continue;
      if (typeof value === 'string' && emailValuePattern.test(value)) continue;
      allowed[key] = value;
    }
    journal.write({
      event,
      level: event === 'run.failed' ? 'error' : 'info',
      run_id: runId,
      ...allowed,
    });
  }

  async function request(
    base: string,
    method: string,
    path: string,
    input: {
      body?: unknown;
      rawBody?: string;
      headers?: Record<string, string>;
    } = {},
  ): Promise<HttpResult> {
    const text =
      input.rawBody ??
      (input.body === undefined ? undefined : JSON.stringify(input.body));
    const headers: Record<string, string> = {
      'x-run-id': runId,
      ...(text === undefined ? {} : { 'content-type': 'application/json' }),
      ...input.headers,
    };
    const init: RequestInit = {
      method,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    };
    if (text !== undefined) init.body = text;
    let response: Response;
    try {
      response = await fetch(`${base}${path}`, init);
    } catch (error) {
      throw new Error(
        `${method} ${path} failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    const responseText = await response.text();
    let payload: unknown = null;
    try {
      payload = responseText ? JSON.parse(responseText) : null;
    } catch {
      payload = null;
    }
    return { status: response.status, payload, headers: response.headers };
  }

  function accepted(
    result: HttpResult,
    method: string,
    path: string,
  ): HttpResult {
    if (result.status >= 400)
      throw new Error(`${method} ${path} answered ${failureDetail(result)}`);
    return result;
  }

  async function step<T>(
    name: BuyerStep,
    action: () => Promise<T>,
    fields: (value: T) => BuyerFields = () => ({}),
  ): Promise<T> {
    try {
      const value = await action();
      record(name, { outcome: 'ok', ...fields(value) });
      stepCount += 1;
      return value;
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      record('run.failed', {
        outcome: 'failed',
        failed_step: name,
        cause,
      });
      throw new BuyerStepError(name, cause);
    }
  }

  try {
    const operatorAuth = { authorization: `Bearer ${options.operatorToken}` };

    const creator = await step(
      'creator.provisioned',
      async () => {
        const result = accepted(
          await request(
            options.creatorApiUrl,
            'POST',
            '/v1/operator/creators',
            {
              body: {
                issuer: 'https://fake-buyer.local',
                subject: `fake-buyer-${runId}`,
              },
              headers: operatorAuth,
            },
          ),
          'POST',
          '/v1/operator/creators',
        );
        const creatorId = stringField(result.payload, 'creator_id');
        const key = stringField(result.payload, 'api_key');
        const project = accepted(
          await request(options.creatorApiUrl, 'POST', '/v1/projects', {
            body: { name: `fake-buyer-${runId}` },
            headers: { authorization: `Bearer ${key}` },
          }),
          'POST',
          '/v1/projects',
        );
        return {
          creatorId,
          key,
          projectId: stringField(project.payload, 'id'),
        };
      },
      (value) => ({ creator_id: value.creatorId }),
    );
    const creatorAuth = { authorization: `Bearer ${creator.key}` };
    await step('project.promoted', async () => {
      accepted(
        await request(
          options.creatorApiUrl,
          'POST',
          `/v1/projects/${creator.projectId}/promote`,
          { headers: creatorAuth },
        ),
        'POST',
        `/v1/projects/${creator.projectId}/promote`,
      );
      return null;
    });
    const fakeCheckoutUrl = new URL('/checkout', options.creatorEndpoint);
    fakeCheckoutUrl.protocol = 'https:';
    await step('project.checkout_url.saved', async () => {
      accepted(
        await request(
          options.creatorApiUrl,
          'PUT',
          `/v1/projects/${creator.projectId}/config/live`,
          {
            body: {
              service_url: null,
              payment_paths: ['provider_checkout'],
              checkout_url: fakeCheckoutUrl.toString(),
              params: {},
            },
            headers: creatorAuth,
          },
        ),
        'PUT',
        `/v1/projects/${creator.projectId}/config/live`,
      );
      accepted(
        await request(
          options.creatorApiUrl,
          'POST',
          `/v1/projects/${creator.projectId}/publish`,
          { headers: creatorAuth },
        ),
        'POST',
        `/v1/projects/${creator.projectId}/publish`,
      );
      return null;
    });

    const creatorConnectionId = await step(
      'creator.endpoint.attached',
      async () => {
        const result = accepted(
          await request(
            options.creatorApiUrl,
            'POST',
            `/v1/operator/creators/${creator.creatorId}/endpoint`,
            {
              body: {
                project_id: creator.projectId,
                url: options.creatorEndpoint,
                bearer_token: options.creatorBearerToken,
              },
              headers: operatorAuth,
            },
          ),
          'POST',
          `/v1/operator/creators/${creator.creatorId}/endpoint`,
        );
        return stringField(result.payload, 'connection_id');
      },
      (value) => ({ connection_id: value }),
    );

    const planName = `fake-buyer-${runId}`;
    await step('plan.created', async () => {
      accepted(
        await request(options.creatorApiUrl, 'POST', '/v1/plans', {
          body: {
            project_id: creator.projectId,
            name: planName,
            price_minor: priceMinor,
            currency,
            quota,
            quota_unit: 'credits',
            validity_seconds: 86_400,
            operations,
          },
          headers: creatorAuth,
        }),
        'POST',
        '/v1/plans',
      );
      return null;
    });

    const planVersion = await step(
      'plan.version.created',
      async () => {
        const result = accepted(
          await request(
            options.creatorApiUrl,
            'POST',
            `/v1/plans/${encodeURIComponent(planName)}/versions`,
            {
              body: {
                project_id: creator.projectId,
                price_minor: priceMinor,
                currency,
                quota,
                quota_unit: 'credits',
                validity_seconds: 86_400,
                operations,
              },
              headers: creatorAuth,
            },
          ),
          'POST',
          `/v1/plans/${encodeURIComponent(planName)}/versions`,
        );
        return stringField(result.payload, 'id');
      },
      (value) => ({ plan_version_id: value }),
    );

    const slug = `fake-buyer-${runId}`;
    const item = await step(
      'item.created',
      async () => {
        const service = accepted(
          await request(options.creatorApiUrl, 'POST', '/v1/services', {
            body: {
              project_id: creator.projectId,
              name: 'Fake buyer use',
              path: '/use',
            },
            headers: creatorAuth,
          }),
          'POST',
          '/v1/services',
        );
        const serviceId = stringField(service.payload, 'id');
        const result = accepted(
          await request(options.creatorApiUrl, 'POST', '/v1/items', {
            body: {
              project_id: creator.projectId,
              slug,
              plan_version_id: planVersion,
              provider: 'paddle',
              product_ref: 'fake-buyer-product',
              endpoint_url: options.creatorEndpoint,
              service_id: serviceId,
              creator_connection_id: creatorConnectionId,
              display_metadata: {
                name: 'Fake buyer item',
                description: 'Sold by the fake buyer smoke run.',
                image_url: 'https://img.example/fake-buyer.png',
              },
            },
            headers: creatorAuth,
          }),
          'POST',
          '/v1/items',
        );
        const created = {
          itemId: stringField(result.payload, 'id'),
          slug: stringField(result.payload, 'slug'),
          linkId: stringField(result.payload, 'link_id'),
        };
        itemLinkId = created.linkId;
        accepted(
          await request(
            options.creatorApiUrl,
            'PUT',
            `/v1/items/${created.itemId}/provider-price`,
            {
              body: {
                plan_version_id: planVersion,
                provider_price_id: 'pri_fake_buyer',
              },
              headers: creatorAuth,
            },
          ),
          'PUT',
          `/v1/items/${created.itemId}/provider-price`,
        );
        return created;
      },
      (value) => ({ item_id: value.itemId }),
    );

    await step(
      'item.published',
      async () => {
        const result = accepted(
          await request(
            options.creatorApiUrl,
            'POST',
            `/v1/items/${item.itemId}/publish?project_id=${creator.projectId}`,
            { headers: creatorAuth },
          ),
          'POST',
          `/v1/items/${item.itemId}/publish`,
        );
        expect(
          typeof objectField(result.payload).published_at === 'string',
          'publish returned no published_at',
        );
        return null;
      },
      () => ({ item_id: item.itemId }),
    );

    const publicItem = await step(
      'buyer.item.read',
      async () => {
        const result = accepted(
          await request(
            options.creatorApiUrl,
            'GET',
            `/v1/public/items/${encodeURIComponent(item.linkId)}`,
          ),
          'GET',
          `/v1/public/items/${encodeURIComponent(item.linkId)}`,
        );
        expect(
          booleanField(result.payload, 'available'),
          'the public item is not available from the seller service',
        );
        return {
          priceMinor: numberField(result.payload, 'price_minor'),
          currency: stringField(result.payload, 'currency'),
        };
      },
      () => ({ item_id: item.itemId }),
    );

    const checkout = await step(
      'buyer.checkout.started',
      async () => {
        const result = accepted(
          await request(options.creatorApiUrl, 'POST', '/v1/public/checkouts', {
            body: {
              sellable_item_link_id: item.linkId,
              idempotency_key: randomUUID(),
            },
          }),
          'POST',
          '/v1/public/checkouts',
        );
        const purchaseHandle = purchaseHandleFrom(result.headers);
        if (!purchaseHandle)
          throw new Error('checkout returned no purchase handle');
        const orderId = stringField(result.payload, 'order_id');
        const checkoutKey = checkoutKeyFromUrl(
          stringField(result.payload, 'checkout_url'),
          orderId,
        );
        return {
          orderId,
          purchaseHandle,
          checkoutKey,
        };
      },
      (value) => ({ order_id: value.orderId }),
    );

    await step(
      'creator.paid_notice.sent',
      async () => {
        const result = accepted(
          await request(
            options.creatorApiUrl,
            'POST',
            `/v1/orders/${encodeURIComponent(checkout.orderId)}/paid-notice`,
            {
              body: {
                checkout_key: checkout.checkoutKey,
                amount_minor: publicItem.priceMinor,
                currency: publicItem.currency,
              },
              headers: creatorAuth,
            },
          ),
          'POST',
          `/v1/orders/${encodeURIComponent(checkout.orderId)}/paid-notice`,
        );
        expect(
          objectField(result.payload).outcome === 'paid',
          'the first paid notice was not reported as paid',
        );
        return null;
      },
      () => ({ order_id: checkout.orderId, outcome: 'paid' }),
    );

    const redemption = await step(
      'buyer.purchase.paid',
      async () => {
        const deadline = Date.now() + purchaseTimeoutMs;
        for (;;) {
          const result = accepted(
            await request(options.creatorApiUrl, 'GET', '/v1/public/purchase', {
              headers: {
                authorization: `Bearer ${checkout.purchaseHandle}`,
              },
            }),
            'GET',
            '/v1/public/purchase',
          );
          const payload = objectField(result.payload);
          const claimCode = payload.claim_code;
          if (
            payload.payment_status === 'paid' &&
            payload.fulfillment_status === 'fulfilled' &&
            typeof claimCode === 'string' &&
            claimCode.length > 0
          )
            return { claimCode };
          if (Date.now() > deadline)
            throw new Error(
              `the purchase did not become paid and fulfilled within ${purchaseTimeoutMs} ms`,
            );
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      },
      () => ({ order_id: checkout.orderId, outcome: 'paid' }),
    );

    await step(
      'creator.paid_notice.duplicate',
      async () => {
        const result = accepted(
          await request(
            options.creatorApiUrl,
            'POST',
            `/v1/orders/${encodeURIComponent(checkout.orderId)}/paid-notice`,
            {
              body: {
                checkout_key: checkout.checkoutKey,
                amount_minor: publicItem.priceMinor,
                currency: publicItem.currency,
              },
              headers: creatorAuth,
            },
          ),
          'POST',
          `/v1/orders/${encodeURIComponent(checkout.orderId)}/paid-notice`,
        );
        expect(
          objectField(result.payload).outcome === 'duplicate',
          'the repeated paid notice was not reported as a duplicate',
        );
        return null;
      },
      () => ({ order_id: checkout.orderId, outcome: 'duplicate' }),
    );

    const entitlement = await step(
      'claim.redeemed',
      async () => {
        const result = accepted(
          await request(
            options.creatorApiUrl,
            'POST',
            '/v1/public/claims/redeem',
            { body: { claim_code: redemption.claimCode } },
          ),
          'POST',
          '/v1/public/claims/redeem',
        );
        return {
          entitlementId: stringField(result.payload, 'entitlement_id'),
          accessSecret: stringField(result.payload, 'access_secret'),
        };
      },
      (value) => ({ entitlement_id: value.entitlementId }),
    );

    await step(
      'claim.redeem.refused',
      async () => {
        const result = await request(
          options.creatorApiUrl,
          'POST',
          '/v1/public/claims/redeem',
          { body: { claim_code: redemption.claimCode } },
        );
        expect(
          result.status === 409,
          `a second redemption answered ${result.status} instead of 409 conflict`,
        );
        return null;
      },
      () => ({
        entitlement_id: entitlement.entitlementId,
        outcome: 'refused',
        status: 409,
      }),
    );

    const usageAuth = creatorAuth;
    const maximum = await step(
      'usage.authorized',
      async () => {
        const result = accepted(
          await request(options.usageApiUrl, 'POST', '/v1/usage/hold', {
            body: {
              entitlement_id: entitlement.entitlementId,
              access_secret: entitlement.accessSecret,
              operation: 'maximum',
              units: quota,
              ttl_seconds: 300,
              idempotency_key: randomUUID(),
            },
            headers: usageAuth,
          }),
          'POST',
          '/v1/usage/hold',
        );
        const payload = objectField(result.payload);
        expect(
          payload.decision === 'allowed',
          'the maximum hold was not allowed',
        );
        expect(
          numberField(result.payload, 'units_held') === quota,
          `the maximum hold did not hold the whole ${quota} unit budget`,
        );
        return {
          holdId: stringField(result.payload, 'hold_id'),
          remaining: numberField(result.payload, 'remaining'),
        };
      },
      (value) => ({
        entitlement_id: entitlement.entitlementId,
        hold_id: value.holdId,
        operation: 'maximum',
      }),
    );

    await step(
      'usage.settled',
      async () => {
        const result = accepted(
          await request(options.usageApiUrl, 'POST', '/v1/usage/settle', {
            body: {
              hold_id: maximum.holdId,
              actual_units: settleUnits,
              idempotency_key: randomUUID(),
            },
            headers: usageAuth,
          }),
          'POST',
          '/v1/usage/settle',
        );
        const expected = quota - settleUnits;
        expect(
          numberField(result.payload, 'settled') === settleUnits,
          `settle did not record ${settleUnits} units`,
        );
        expect(
          numberField(result.payload, 'remaining') === expected,
          `settle left ${String(
            objectField(result.payload).remaining,
          )} units instead of ${expected}`,
        );
        return null;
      },
      () => ({
        entitlement_id: entitlement.entitlementId,
        hold_id: maximum.holdId,
        operation: 'maximum',
      }),
    );

    const answer = await step(
      'usage.authorized',
      async () => {
        const result = accepted(
          await request(options.usageApiUrl, 'POST', '/v1/usage/hold', {
            body: {
              entitlement_id: entitlement.entitlementId,
              access_secret: entitlement.accessSecret,
              operation: 'answer',
              units: 1,
              ttl_seconds: 300,
              idempotency_key: randomUUID(),
            },
            headers: usageAuth,
          }),
          'POST',
          '/v1/usage/hold',
        );
        expect(
          objectField(result.payload).decision === 'allowed',
          'the answer hold was not allowed',
        );
        return {
          holdId: stringField(result.payload, 'hold_id'),
          remaining: numberField(result.payload, 'remaining'),
        };
      },
      (value) => ({
        entitlement_id: entitlement.entitlementId,
        hold_id: value.holdId,
        operation: 'answer',
      }),
    );

    await step(
      'usage.released',
      async () => {
        const result = accepted(
          await request(options.usageApiUrl, 'POST', '/v1/usage/release', {
            body: {
              hold_id: answer.holdId,
              idempotency_key: randomUUID(),
            },
            headers: usageAuth,
          }),
          'POST',
          '/v1/usage/release',
        );
        expect(
          booleanField(result.payload, 'released') === true,
          'release did not return the hold',
        );
        expect(
          numberField(result.payload, 'remaining') === quota - settleUnits,
          `release left ${String(
            objectField(result.payload).remaining,
          )} units instead of ${quota - settleUnits}`,
        );
        return null;
      },
      () => ({
        entitlement_id: entitlement.entitlementId,
        hold_id: answer.holdId,
        operation: 'answer',
      }),
    );
  } catch (error) {
    if (error instanceof BuyerStepError) {
      failure = { step: error.step, cause: error.cause };
    } else {
      const cause = error instanceof Error ? error.message : String(error);
      record('run.failed', {
        outcome: 'failed',
        failed_step: 'run',
        cause,
      });
      failure = { step: 'run', cause };
    }
  }

  return {
    runId,
    journalPath,
    ok: failure === null,
    linkId: itemLinkId,
    exitCode: failure === null ? 0 : 1,
    steps: stepCount,
    failure,
  };
}
