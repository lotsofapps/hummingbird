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
} from '@flea-market/application/commerce';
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
} from '@flea-market/db';
import { applyMigrations } from '@flea-market/db/migrate';
import type { CreatorEndpointAllowlist } from '@flea-market/providers';
import {
  createCreatorService,
  createPaddlePaymentProvider,
  createPaymentProviderReader,
  parseCreatorEndpointAllowlist,
} from '@flea-market/providers';
import type { FakeCreatorServer } from '@flea-market/fake-creator';
import { createFakeCreator } from '@flea-market/fake-creator';
import { createServer as createCreatorApi } from '@flea-market/creator-api/server';
import { createServer as createUsageApi } from '@flea-market/usage-api/server';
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
const paddleWebhookSecret = 'pdl_ntfset_fixture';
const operatorToken = 'fake-buyer-operator';
const creatorToken = 'fake-token';

const expectedEvents = [
  'creator.provisioned',
  'provider.connection.created',
  'creator.endpoint.attached',
  'plan.created',
  'plan.version.created',
  'item.created',
  'item.published',
  'buyer.item.read',
  'buyer.checkout.started',
  'provider.callback.paid',
  'buyer.purchase.paid',
  'provider.callback.duplicate',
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
  'provider.checkout.created',
  'provider.callback.received',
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
    creatorEndpoint: `${fakeUrl}/creator`,
    creatorBearerToken: creatorToken,
    paddleApiKey: 'pdl_local_fixture',
    paddleWebhookSecret,
    paddleBusinessId: 'seller_fake_buyer',
    journalDir,
    ...overrides,
  };
}

suite('fake-buyer server', () => {
  beforeAll(async () => {
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE creator CASCADE');
    await pool.query('DELETE FROM platform_user');
    journalDir = await mkdtemp(join(tmpdir(), 'fake-buyer-'));
    serviceLines = [];
    usageLines = [];
    fakeLines = [];

    fake = createFakeCreator({
      creatorToken,
      capacity: 10,
      faults: true,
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
    const paddle = createPaddlePaymentProvider({
      connections,
      successUrl: 'https://dashboard.example/purchase',
      apiBase: `${fakeUrl}/paddle`,
    });

    creatorApi = createCreatorApi({
      store: new PostgresCommerceStore(pool),
      offers: new PostgresOfferStore(pool),
      reads: new PostgresCreatorReadStore(pool),
      ledger: new PostgresLedger(pool),
      fees: new PostgresFeeModelStore(pool),
      notifications: { set: async () => ({ email: null }) },
      creator,
      connections,
      providers: createPaymentProviderReader([paddle]),
      handles: createPurchaseHandleSigner('v1', '22'.repeat(32)),
      encryption,
      hashKey: hashCreatorKey,
      creatorEndpoints: allowlist,
      operatorToken,
      logger: {
        level: 'info',
        stream: { write: (line: string) => serviceLines.push(line) },
      },
    });
    await creatorApi.ready();
    creatorApiUrl = await creatorApi.listen({ port: 0, host: '127.0.0.1' });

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
    expect(byEvent('provider.callback.paid')[0]).toMatchObject({
      outcome: 'paid',
      order_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(byEvent('provider.callback.duplicate')[0]).toMatchObject({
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
      'provider.checkout.created',
      'provider.callback.received',
      'order.paid',
      'claim.issued',
      'provider.callback.received',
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
        'POST /creator/v1/reservations',
        'POST /creator/v1/reservations/confirm',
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
