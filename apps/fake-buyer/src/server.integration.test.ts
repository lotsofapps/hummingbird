import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  createAesGcmEncryption,
  createPurchaseHandleSigner,
} from '@hummingbird/application/commerce';
import {
  createServicePlanUseCases,
  createUnavailableServicePlanBilling,
} from '@hummingbird/application/service-plan';
import {
  createPool,
  hashCreatorKey,
  PostgresCommerceStore,
  PostgresConnectionStore,
  PostgresCreatorKeyReader,
  PostgresCreatorReadStore,
  PostgresFeeModelStore,
  PostgresLedger,
  PostgresOfferStore,
  PostgresOperationPolicies,
  PostgresServicePlanStore,
} from '@hummingbird/db';
import { applyMigrations } from '@hummingbird/db/migrate';
import type { CreatorEndpointAllowlist } from '@hummingbird/providers';
import {
  createCreatorService,
  parseCreatorEndpointAllowlist,
} from '@hummingbird/providers';
import type { FakeCreatorServer } from '@hummingbird/fake-creator';
import { createFakeCreator } from '@hummingbird/fake-creator';
import { createServer as createCreatorApi } from '@hummingbird/creator-api/server';
import { createServer as createUsageApi } from '@hummingbird/usage-api/server';
import type { FakeBuyerOptions } from './server.js';
import { runFakeBuyer } from './server.js';

// Drives the fake buyer against the real Creator API, the real Usage API and
// the loopback fake creator, over the temp PostgreSQL database. The stack is
// built in process, the way the Creator API integration suite does it; the
// buyer only speaks HTTP.

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = createPool();
const encryption = createAesGcmEncryption('11'.repeat(32));
const operatorToken = 'fake-buyer-operator';
const creatorToken = 'fake-token';
const usageKey = 'test-usage-key';

const expectedEvents = [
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
  'usage.authorized',
  'usage.released',
];

const moneyEvents = new Set([
  'checkout.started',
  'reservation.created',
  'checkout.handed_off',
  'order.paid',
  'claim.issued',
  'claim.redeemed',
  'entitlement.created',
  'usage.authorized',
  'usage.settled',
  'usage.released',
]);

type CreatorApi = ReturnType<typeof createCreatorApi>;
type UsageApi = ReturnType<typeof createUsageApi>;

let fake: FakeCreatorServer | undefined;
let creatorApi: CreatorApi | undefined;
let usageApi: UsageApi | undefined;
let creatorApiUrl = '';
let usageApiUrl = '';
let fakeUrl = '';
let journalDir = '';
let allowlist: CreatorEndpointAllowlist;
let serviceLines: string[] = [];
let usageLines: string[] = [];
let fakeLines: string[] = [];
let sentEmails: { to: string; subject: string; text: string }[] = [];

function parseLines(lines: string[]): Record<string, unknown>[] {
  const parsed: Record<string, unknown>[] = [];
  for (const line of lines) {
    try {
      const entry = JSON.parse(line) as Record<string, unknown>;
      parsed.push(entry);
    } catch {
      // A non-JSON line is not a run line.
    }
  }
  return parsed;
}

function eventsFor(
  lines: string[],
  runId: string,
  only: Set<string>,
): string[] {
  return parseLines(lines)
    .filter(
      (entry) =>
        entry.run_id === runId &&
        typeof entry.event === 'string' &&
        only.has(entry.event),
    )
    .map((entry) => entry.event as string);
}

async function journalLines(path: string): Promise<Record<string, unknown>[]> {
  const text = await readFile(path, 'utf8');
  return text
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

function buyerOptions(
  overrides: Partial<FakeBuyerOptions> = {},
): FakeBuyerOptions {
  return {
    creatorApiUrl,
    usageApiUrl,
    operatorToken,
    creatorEndpoint: fakeUrl,
    creatorBearerToken: creatorToken,
    journalDir,
    ...overrides,
  };
}

type JsonResponse = {
  status: number;
  body: Record<string, unknown>;
  headers: Headers;
};

async function httpJson(
  base: string,
  method: string,
  path: string,
  input: {
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<JsonResponse> {
  const headers: Record<string, string> = { ...input.headers };
  let body: string | undefined;
  if (input.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(input.body);
  }
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body }),
  });
  const text = await response.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = {};
  }
  const object =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  return { status: response.status, body: object, headers: response.headers };
}

function purchaseCookie(headers: Headers): string | null {
  for (const entry of headers.getSetCookie()) {
    const match = /(?:^|;\s*)fm_purchase=([^;]+)/.exec(entry);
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

async function usePage(base: string, path: string) {
  const response = await fetch(`${base}${path}`);
  const html = await response.text();
  const text = (pattern: RegExp) => pattern.exec(html)?.[1] ?? '';
  return {
    status: response.status,
    html,
    statusText: text(/<p id="status">([^<]*)<\/p>/),
    remaining: text(/<strong id="remaining">([^<]*)<\/strong>/),
    holdId: text(/data-hold-id="([^"]+)"/) || null,
  };
}

suite('fake-buyer server', () => {
  beforeAll(async () => {
    await applyMigrations(pool);
    // Every creator provisioned by a run gets a paid plan so the fake buyer
    // can promote its sandbox project and drive the public sale path.
    await pool.query(`
      CREATE OR REPLACE FUNCTION fake_buyer_paid_plan() RETURNS trigger AS $$
      BEGIN
        INSERT INTO creator_service_plan (creator_id, status, tier, studio_extra_blocks)
        VALUES (NEW.id, 'active', 'studio', 0)
        ON CONFLICT (creator_id) DO NOTHING;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      DROP TRIGGER IF EXISTS fake_buyer_paid_plan ON creator;
      CREATE TRIGGER fake_buyer_paid_plan AFTER INSERT ON creator
      FOR EACH ROW EXECUTE FUNCTION fake_buyer_paid_plan();
    `);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE creator CASCADE');
    await pool.query('DELETE FROM platform_user');
    journalDir = await mkdtemp(join(tmpdir(), 'fake-buyer-'));
    serviceLines = [];
    usageLines = [];
    fakeLines = [];
    sentEmails = [];

    usageApi = createUsageApi(
      new PostgresLedger(pool),
      new PostgresCreatorKeyReader(pool),
      new PostgresOperationPolicies(pool),
      undefined,
      {
        level: 'info',
        stream: { write: (line: string) => usageLines.push(line) },
      },
    );
    await usageApi.ready();
    usageApiUrl = await usageApi.listen({ port: 0, host: '127.0.0.1' });

    fake = createFakeCreator({
      serverKey: creatorToken,
      capacity: 10,
      faults: true,
      usage: { baseUrl: usageApiUrl, serverKey: usageKey },
      log: (line) => fakeLines.push(JSON.stringify(line)),
    });
    const listening = await fake.listen();
    fakeUrl = listening.url;
    allowlist = parseCreatorEndpointAllowlist(fakeUrl);

    const connections = new PostgresConnectionStore(
      pool,
      encryption,
      allowlist,
    );
    const creator = createCreatorService(connections, {
      allowlist,
      log: (line) => serviceLines.push(JSON.stringify(line)),
    });
    const sendEmail = async (message: {
      to: string;
      subject: string;
      text: string;
    }) => {
      sentEmails.push(message);
    };
    const servicePlan = createServicePlanUseCases({
      store: new PostgresServicePlanStore(pool),
      billing: createUnavailableServicePlanBilling(),
      encryption,
      email: { send: sendEmail },
    });
    creatorApi = createCreatorApi({
      store: new PostgresCommerceStore(pool),
      offers: new PostgresOfferStore(pool),
      reads: new PostgresCreatorReadStore(pool),
      ledger: new PostgresLedger(pool),
      fees: new PostgresFeeModelStore(pool),
      notifications: { set: async () => ({ email: null }) },
      servicePlan,
      creator,
      connections,
      handles: createPurchaseHandleSigner('v1', '22'.repeat(32)),
      encryption,
      hashKey: hashCreatorKey,
      creatorEndpoints: allowlist,
      operatorToken,
      email: { send: sendEmail },
      logger: {
        level: 'info',
        stream: { write: (line: string) => serviceLines.push(line) },
      },
    });
    await creatorApi.ready();
    creatorApiUrl = await creatorApi.listen({ port: 0, host: '127.0.0.1' });
  });

  afterEach(async () => {
    await creatorApi?.close();
    creatorApi = undefined;
    await usageApi?.close();
    usageApi = undefined;
    await fake?.close();
    fake = undefined;
    await rm(journalDir, { recursive: true, force: true });
  });

  afterAll(async () => {
    await pool.query('DROP TRIGGER IF EXISTS fake_buyer_paid_plan ON creator');
    await pool.query('DROP FUNCTION IF EXISTS fake_buyer_paid_plan()');
    await pool.end();
  });

  it('drives the whole money path against the fake creator and reports every step', async () => {
    const printed: string[] = [];
    const result = await runFakeBuyer(
      buyerOptions({ write: (line) => printed.push(line) }),
    );

    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.failure).toBeNull();
    expect(result.runId).toMatch(/^fb-[a-z0-9]+-[0-9a-f]{6}$/);
    expect(result.journalPath).toBe(join(journalDir, `${result.runId}.jsonl`));

    const journal = await readFile(result.journalPath, 'utf8');
    expect(printed.join('')).toBe(journal);
    const lines = await journalLines(result.journalPath);
    expect(lines.map((line) => line.event)).toEqual(expectedEvents);
    expect(lines.every((line) => line.run_id === result.runId)).toBe(true);
    // The journal has the same shape as the service log it is greppable beside.
    expect(
      lines.every(
        (line) =>
          typeof line.ts === 'string' &&
          line.level === 'info' &&
          line.service === 'fake-buyer' &&
          typeof line.event === 'string',
      ),
    ).toBe(true);
    expect(result.steps).toBe(expectedEvents.length);

    const byEvent = (name: string) =>
      lines.filter((line) => line.event === name);
    expect(byEvent('creator.paid_notice.sent')[0]).toMatchObject({
      outcome: 'paid',
      order_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(byEvent('creator.paid_notice.duplicate')[0]).toMatchObject({
      outcome: 'duplicate',
    });
    expect(byEvent('claim.redeem.refused')[0]).toMatchObject({
      outcome: 'refused',
    });
    expect(byEvent('claim.redeemed')[0]?.entitlement_id).toEqual(
      expect.any(String),
    );
    expect(byEvent('usage.settled')[0]).toMatchObject({
      operation: 'maximum',
      hold_id: expect.any(String),
    });
    expect(byEvent('usage.released')[0]).toMatchObject({
      operation: 'answer',
      hold_id: expect.any(String),
    });

    // The journal and the printed lines carry ids and outcomes, never a
    // secret-shaped field or a value that looks like an email.
    expect(journal).not.toMatch(
      /claim_code|access_secret|api_key|bearer|authorization|webhook_secret|purchase_handle|fm_purchase|@/i,
    );

    // The services saw the same run id on the same steps, and the creator
    // service received it on its outbound requests.
    expect(eventsFor(serviceLines, result.runId, moneyEvents)).toEqual([
      'checkout.started',
      'reservation.created',
      'checkout.handed_off',
      'claim.issued',
      'claim.redeemed',
      'entitlement.created',
      // The second redemption of the same claim: the step, refused.
      'claim.redeemed',
    ]);
    expect(eventsFor(usageLines, result.runId, moneyEvents)).toEqual([
      'usage.authorized',
      'usage.settled',
      'usage.authorized',
      'usage.released',
    ]);
    // A refusal the buyer caused is not a failed run. The healthy run's slice
    // of the service log carries no run.failed line, and the second redemption
    // appears as a refusal on the step it belongs to.
    const serviceRun = parseLines(serviceLines).filter(
      (entry) => entry.run_id === result.runId,
    );
    expect(serviceRun.filter((entry) => entry.event === 'run.failed')).toEqual(
      [],
    );
    expect(
      serviceRun.filter(
        (entry) =>
          entry.event === 'claim.redeemed' && entry.outcome === 'refused',
      ),
    ).toHaveLength(1);
    const creatorCalls = parseLines(fakeLines).filter(
      (line) => line.event === 'creator.request',
    );
    const onThisRun = creatorCalls.filter(
      (line) => line.run_id === result.runId,
    );
    expect(onThisRun.length).toBeGreaterThanOrEqual(2);
    expect(onThisRun.map((line) => line.route)).toEqual(
      expect.arrayContaining([
        'POST /v1/reservations',
        'POST /v1/reservations/confirm',
      ]),
    );
    // No other run's id reached the creator service. A call with no run id at
    // all is a call outside a buyer's run.
    expect(
      creatorCalls.filter(
        (line) =>
          typeof line.run_id === 'string' && line.run_id !== result.runId,
      ),
    ).toEqual([]);
  });

  it('serves a direct use link through the fake creator and recovers it', async () => {
    const key = usageKey;
    const creatorAuth = { authorization: `Bearer ${key}` };
    const operatorAuth = { authorization: `Bearer ${operatorToken}` };
    const email = 'direct-use@example.com';
    const serviceUrl = new URL('/use', fakeUrl).toString();
    const planName = 'direct-use-plan';
    const slug = 'direct-use-item';

    const offersStore = new PostgresOfferStore(pool);
    const seeded = await offersStore.provisionCreator({
      issuer: 'https://issuer.example',
      subject: `direct-use-${Date.now()}`,
      keyHash: hashCreatorKey(key),
      actorId: 'operator-test',
      now: new Date(),
    });
    const project = await httpJson(creatorApiUrl, 'POST', '/v1/projects', {
      headers: creatorAuth,
      body: { name: 'direct-use' },
    });
    expect(project.status).toBe(201);
    const projectId = String(project.body.id);
    const promoted = await httpJson(
      creatorApiUrl,
      'POST',
      `/v1/projects/${projectId}/promote`,
      { headers: creatorAuth },
    );
    expect(promoted.status).toBe(200);
    expect(promoted.body.mode).toBe('live');
    const config = await httpJson(
      creatorApiUrl,
      'PUT',
      `/v1/projects/${projectId}/config/live`,
      {
        headers: creatorAuth,
        body: {
          service_url: null,
          payment_path: 'provider_checkout',
          checkout_url: 'https://checkout.example/checkout',
          params: {},
        },
      },
    );
    expect(config.status).toBe(200);
    const publishedProject = await httpJson(
      creatorApiUrl,
      'POST',
      `/v1/projects/${projectId}/publish`,
      { headers: creatorAuth },
    );
    expect(publishedProject.status).toBe(200);

    const endpoint = await httpJson(
      creatorApiUrl,
      'POST',
      `/v1/operator/creators/${seeded.creatorId}/endpoint`,
      {
        headers: operatorAuth,
        body: {
          project_id: projectId,
          url: fakeUrl,
          bearer_token: creatorToken,
        },
      },
    );
    expect(endpoint.status).toBe(201);
    const creatorConnectionId = String(endpoint.body.connection_id);

    const service = await httpJson(creatorApiUrl, 'POST', '/v1/services', {
      headers: creatorAuth,
      body: {
        project_id: projectId,
        name: 'Direct use service',
        path: '/use',
      },
    });
    expect(service.status).toBe(201);
    const serviceId = String(service.body.id);

    const plan = await httpJson(creatorApiUrl, 'POST', '/v1/plans', {
      headers: creatorAuth,
      body: {
        project_id: projectId,
        name: planName,
        price_minor: 500,
        currency: 'USD',
        quota: 5,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: { answer: 1 },
      },
    });
    expect(plan.status).toBe(201);
    const planVersion = await httpJson(
      creatorApiUrl,
      'POST',
      `/v1/plans/${encodeURIComponent(planName)}/versions`,
      {
        headers: creatorAuth,
        body: {
          project_id: projectId,
          price_minor: 500,
          currency: 'USD',
          quota: 5,
          quota_unit: 'credits',
          validity_seconds: 86_400,
          operations: { answer: 1 },
        },
      },
    );
    expect(planVersion.status).toBe(201);
    const planVersionId = String(planVersion.body.id);

    const item = await httpJson(creatorApiUrl, 'POST', '/v1/items', {
      headers: creatorAuth,
      body: {
        project_id: projectId,
        slug,
        plan_version_id: planVersionId,
        provider: 'paddle',
        product_ref: 'direct-use-product',
        endpoint_url: fakeUrl,
        service_id: serviceId,
        creator_connection_id: creatorConnectionId,
        display_metadata: {
          name: 'Direct use item',
          description: 'Item with a creator service URL.',
          image_url: 'https://img.example/direct-use.png',
        },
      },
    });
    expect(item.status).toBe(201);
    expect(item.body.service_url).toBe(serviceUrl);
    const itemId = String(item.body.id);
    const linkId = String(item.body.link_id);

    expect(
      (
        await httpJson(
          creatorApiUrl,
          'PUT',
          `/v1/items/${itemId}/provider-price`,
          {
            headers: creatorAuth,
            body: {
              plan_version_id: planVersionId,
              provider_price_id: 'pri_direct_use',
            },
          },
        )
      ).status,
    ).toBe(200);
    const publish = await httpJson(
      creatorApiUrl,
      'POST',
      `/v1/items/${itemId}/publish?project_id=${projectId}`,
      { headers: creatorAuth },
    );
    expect(publish.status).toBe(200);

    const checkout = await httpJson(
      creatorApiUrl,
      'POST',
      '/v1/public/checkouts',
      {
        body: {
          sellable_item_link_id: linkId,
          idempotency_key: randomUUID(),
          recovery_email: email,
        },
      },
    );
    expect(checkout.status).toBe(200);
    const purchaseHandle = purchaseCookie(checkout.headers);
    expect(purchaseHandle).toBeTruthy();
    const orderId = String(checkout.body.order_id);
    const checkoutUrl = new URL(String(checkout.body.checkout_url));
    const checkoutKey = checkoutUrl.searchParams.get('checkout_key');
    expect(checkoutKey).toBeTruthy();

    const paid = await httpJson(
      creatorApiUrl,
      'POST',
      `/v1/orders/${orderId}/paid-notice`,
      {
        headers: creatorAuth,
        body: {
          checkout_key: checkoutKey,
          amount_minor: 500,
          currency: 'USD',
        },
      },
    );
    expect(paid.status).toBe(200);
    expect(paid.body.outcome).toBe('paid');

    let claimCode = '';
    const deadline = Date.now() + 45_000;
    for (;;) {
      const status = await httpJson(
        creatorApiUrl,
        'GET',
        '/v1/public/purchase',
        { headers: { authorization: `Bearer ${purchaseHandle}` } },
      );
      expect(status.status).toBe(200);
      if (
        status.body.payment_status === 'paid' &&
        status.body.fulfillment_status === 'fulfilled' &&
        typeof status.body.claim_code === 'string'
      ) {
        claimCode = status.body.claim_code;
        break;
      }
      if (Date.now() > deadline)
        throw new Error('purchase did not become fulfilled in 45 seconds');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    const redemption = await httpJson(
      creatorApiUrl,
      'POST',
      '/v1/public/claims/redeem',
      { body: { claim_code: claimCode } },
    );
    expect(redemption.status).toBe(200);
    const entitlementId = String(redemption.body.entitlement_id);
    const accessSecret = String(redemption.body.access_secret);
    const useLink = `${serviceUrl}?hb_use=${accessSecret}`;
    expect(redemption.body.use_link).toBe(useLink);

    const active = await httpJson(creatorApiUrl, 'GET', '/v1/public/purchase', {
      headers: { authorization: `Bearer ${purchaseHandle}` },
    });
    expect(active.body.payment_status).toBe('paid');
    expect(active.body.use_link).toBe(useLink);

    const recoveryRequest = await httpJson(
      creatorApiUrl,
      'POST',
      '/v1/public/purchase-recovery',
      { body: { email } },
    );
    expect(recoveryRequest.status).toBe(202);
    const recoveryEmails = () =>
      sentEmails.filter(
        (message) => message.subject === 'Your purchase recovery code',
      );
    for (
      let attempt = 0;
      attempt < 100 && recoveryEmails().length === 0;
      attempt++
    )
      await new Promise((resolve) => setTimeout(resolve, 10));
    expect(recoveryEmails()).toHaveLength(1);
    expect(recoveryEmails()[0]?.to).toBe(email);
    const code = /code is (\d{6})/.exec(recoveryEmails()[0]?.text ?? '')?.[1];
    expect(code).toBeTruthy();

    const verified = await httpJson(
      creatorApiUrl,
      'POST',
      '/v1/public/purchase-recovery/verify',
      { body: { email, code } },
    );
    expect(verified.status).toBe(200);
    const session = String(verified.body.recovery_session);
    const recovered = await httpJson(
      creatorApiUrl,
      'GET',
      '/v1/public/purchase-recovery/orders',
      { headers: { authorization: `Bearer ${session}` } },
    );
    expect(recovered.status).toBe(200);
    expect(recovered.body.orders).toEqual([
      expect.objectContaining({ order_id: orderId, item_slug: slug }),
    ]);
    const recoveredHandle = await httpJson(
      creatorApiUrl,
      'POST',
      '/v1/public/purchase-recovery/handle',
      {
        headers: { authorization: `Bearer ${session}` },
        body: { order_id: orderId },
      },
    );
    expect(recoveredHandle.status).toBe(200);
    const replacement = purchaseCookie(recoveredHandle.headers);
    expect(replacement).toBeTruthy();
    const recoveredStatus = await httpJson(
      creatorApiUrl,
      'GET',
      '/v1/public/purchase',
      { headers: { cookie: `fm_purchase=${replacement}` } },
    );
    expect(recoveredStatus.status).toBe(200);
    expect(recoveredStatus.body.payment_status).toBe('paid');
    expect(recoveredStatus.body.use_link).toBe(useLink);

    const missingCode = await usePage(fakeUrl, '/use');
    expect(missingCode.status).toBe(400);
    expect(missingCode.statusText).toContain(
      'Open this page from the use link in your purchase page.',
    );
    expect(missingCode.holdId).toBeNull();

    const secretQuery = `/use?hb_use=${encodeURIComponent(accessSecret)}`;
    const firstUse = await usePage(fakeUrl, secretQuery);
    expect(firstUse.status).toBe(200);
    expect(firstUse.statusText).toBe('Access allowed. Held 1 unit(s).');
    expect(firstUse.remaining).toBe('4');
    expect(firstUse.holdId).toBeTruthy();
    expect(firstUse.html).not.toContain(accessSecret);
    expect(firstUse.html).not.toContain('hb_use');
    const settled = await httpJson(fakeUrl, 'POST', '/use/settle', {
      body: { hold_id: firstUse.holdId, actual_units: 1 },
    });
    expect(settled.status).toBe(200);
    expect(settled.body.settled).toBe(1);
    const remainingAfterSettle = Number(settled.body.remaining);
    expect(remainingAfterSettle).toBe(4);

    const second = await usePage(fakeUrl, secretQuery);
    expect(second.status).toBe(200);
    expect(second.statusText).toBe('Access allowed. Held 1 unit(s).');
    expect(second.remaining).toBe('3');
    expect(second.holdId).toBeTruthy();
    const released = await httpJson(fakeUrl, 'POST', '/use/release', {
      body: { hold_id: second.holdId },
    });
    expect(released.status).toBe(200);
    expect(released.body.released).toBe(true);
    expect(released.body.remaining).toBe(remainingAfterSettle);

    for (let count = 0; count < remainingAfterSettle; count += 1) {
      const next = await usePage(fakeUrl, secretQuery);
      expect(next.status).toBe(200);
      expect(next.statusText).toBe('Access allowed. Held 1 unit(s).');
      expect(next.holdId).toBeTruthy();
      expect(next.html).not.toContain(accessSecret);
      const nextSettled = await httpJson(fakeUrl, 'POST', '/use/settle', {
        body: { hold_id: next.holdId, actual_units: 1 },
      });
      expect(nextSettled.status).toBe(200);
    }
    const exhausted = await usePage(fakeUrl, secretQuery);
    expect(exhausted.status).toBe(200);
    expect(exhausted.statusText).toBe(
      'Access denied: not enough quota for this operation.',
    );
    expect(exhausted.remaining).toBe('0');
    expect(exhausted.holdId).toBeNull();
    expect(exhausted.html).not.toContain(accessSecret);

    const stored = await pool.query<{
      access_secret_hash: string | null;
      access_secret_ciphertext: string | null;
    }>(
      'SELECT access_secret_hash, access_secret_ciphertext FROM entitlement WHERE id = $1',
      [entitlementId],
    );
    expect(stored.rows[0]?.access_secret_hash).not.toBeNull();
    expect(stored.rows[0]?.access_secret_ciphertext).not.toBeNull();
    expect(stored.rows[0]?.access_secret_ciphertext).not.toBe(accessSecret);

    const revoked = await httpJson(
      creatorApiUrl,
      'POST',
      `/v1/operator/entitlements/${entitlementId}/revoke`,
      { headers: operatorAuth },
    );
    expect(revoked.status).toBe(204);
    const purged = await pool.query<{
      access_secret_hash: string | null;
      access_secret_ciphertext: string | null;
    }>(
      'SELECT access_secret_hash, access_secret_ciphertext FROM entitlement WHERE id = $1',
      [entitlementId],
    );
    expect(purged.rows[0]).toEqual({
      access_secret_hash: null,
      access_secret_ciphertext: null,
    });

    const afterRevoke = await httpJson(
      creatorApiUrl,
      'GET',
      '/v1/public/purchase',
      { headers: { cookie: `fm_purchase=${replacement}` } },
    );
    expect(afterRevoke.status).toBe(200);
    expect(afterRevoke.body.use_link).toBeNull();
    const denied = await usePage(fakeUrl, secretQuery);
    expect(denied.status).toBe(403);
    expect(denied.statusText).toContain('Access denied:');
    expect(denied.holdId).toBeNull();
    expect(denied.html).not.toContain(accessSecret);
    const afterRevokeOrders = await httpJson(
      creatorApiUrl,
      'GET',
      '/v1/public/purchase-recovery/orders',
      { headers: { authorization: `Bearer ${session}` } },
    );
    expect(afterRevokeOrders.status).toBe(200);
    expect(afterRevokeOrders.body.orders).toEqual([]);

    const allLogs = [...serviceLines, ...usageLines, ...fakeLines].join('\n');
    expect(allLogs).not.toContain(accessSecret);
    expect(allLogs).not.toContain('hb_use');
    expect(fakeLines.join('\n')).toContain('"event":"creator.use.held"');
    expect(fakeLines.join('\n')).toContain('"event":"creator.use.settled"');
    expect(fakeLines.join('\n')).toContain('"event":"creator.use.released"');
  });

  it('reports a failing step with its cause and leaves the stack up', async () => {
    // The publish step calls the creator service for metadata. A 500 there
    // refuses the step and must stop the run, not the stack.
    fake!.setFault('500', 1);

    const printed: string[] = [];
    const failed = await runFakeBuyer(
      buyerOptions({ write: (line) => printed.push(line) }),
    );

    expect(failed.ok).toBe(false);
    expect(failed.exitCode).toBe(1);
    expect(failed.failure?.step).toBe('item.published');
    const failedLines = await journalLines(failed.journalPath);
    expect(failedLines.at(-1)).toMatchObject({
      ts: expect.any(String),
      level: 'error',
      service: 'fake-buyer',
      event: 'run.failed',
      outcome: 'failed',
      failed_step: 'item.published',
      run_id: failed.runId,
    });
    expect(String(failedLines.at(-1)?.cause)).toContain('503');
    expect(printed.at(-1)?.trimEnd()).toBe(
      (await readFile(failed.journalPath, 'utf8')).trimEnd().split('\n').at(-1),
    );

    // Nothing took the stack down: both APIs still answer.
    expect((await fetch(`${creatorApiUrl}/readyz`)).status).toBe(200);
    expect((await fetch(`${usageApiUrl}/readyz`)).status).toBe(200);

    // A second run against the same stack works, gets its own run id and
    // leaves the first journal intact.
    const firstJournal = await readFile(failed.journalPath, 'utf8');
    const second = await runFakeBuyer(buyerOptions({ write: () => undefined }));
    expect(second.ok).toBe(true);
    expect(second.exitCode).toBe(0);
    expect(second.runId).not.toBe(failed.runId);
    expect(await readFile(failed.journalPath, 'utf8')).toBe(firstJournal);
    expect((await readdir(journalDir)).sort()).toEqual(
      [`${failed.runId}.jsonl`, `${second.runId}.jsonl`].sort(),
    );
  });
});
