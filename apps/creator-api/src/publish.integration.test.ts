import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Ledger } from '@flea-market/application';
import type { PurchaseHandleSigner } from '@flea-market/application/commerce';
import { createAesGcmEncryption } from '@flea-market/application/commerce';
import type { OfferAudit } from '@flea-market/application/offers';
import type { CreatorReadStore } from '@flea-market/application/reads';
import type {
  CreatorEndpointAllowlist,
  CreatorService,
  PaymentProviderReader,
} from '@flea-market/providers';
import {
  createCreatorService,
  parseCreatorEndpointAllowlist,
} from '@flea-market/providers';
import {
  createPool,
  hashCreatorKey,
  PostgresCommerceStore,
  PostgresConnectionStore,
  PostgresOfferStore,
} from '@flea-market/db';
import { applyMigrations } from '@flea-market/db/migrate';
import type { FakeCreatorServer } from '@flea-market/fake-creator';
import { createFakeCreator } from '@flea-market/fake-creator';
import { createServer } from './server.js';

// Drives the real creator client over loopback against apps/fake-creator and
// the real Creator API publish path, over the temp PostgreSQL database. This is
// the failure map the publish catch has to keep: a success, and one warn line
// per failure naming the connection and the underlying cause.

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = createPool();
const offers = new PostgresOfferStore(pool);
const encryption = createAesGcmEncryption('11'.repeat(32));
const now = new Date('2026-02-01T00:00:00Z');
const rawKey = 'raw-creator-key';

let creatorId = '';
let creatorConnectionId = '';
let providerConnectionId = '';
let itemId = '';
let allowlist: CreatorEndpointAllowlist;
let connections: PostgresConnectionStore;
let fake: FakeCreatorServer | undefined;
let fakeUrl = '';
let server: FastifyInstance | undefined;
let lines: string[] = [];

function audit(
  action: string,
  entityType: OfferAudit['entityType'],
  entityId: string,
): OfferAudit {
  return {
    actorType: 'creator_service',
    actorId: creatorId,
    entityType,
    entityId,
    action,
    before: {},
    after: {},
    occurredAt: now,
  };
}

async function armFault(mode: string, count = 1): Promise<void> {
  const response = await fetch(`${fakeUrl}/fake/fault`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode, count }),
  });
  expect(response.status).toBe(200);
}

function warnings(): Record<string, unknown>[] {
  return lines
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter(
      (entry) => entry.msg === 'creator metadata fetch failed during publish',
    );
}

function refreshWarnings(): Record<string, unknown>[] {
  return lines
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter(
      (entry) =>
        entry.msg ===
        'creator metadata refresh failed; serving cached metadata',
    );
}

function publish() {
  return server!.inject({
    method: 'POST',
    url: `/v1/items/${itemId}/publish`,
    headers: { authorization: `Bearer ${rawKey}` },
  });
}

function publicItem() {
  return server!.inject({ method: 'GET', url: '/v1/public/items/item-one' });
}

const lastGood = {
  name: 'Last good name',
  description: 'Cached before the creator went quiet.',
  image_url: 'https://img.example/last-good.png',
};

async function primeCacheWithLastGoodMetadata(): Promise<void> {
  const published = await publish();
  expect(published.statusCode).toBe(200);
  const primed = await publicItem();
  expect(primed.statusCode).toBe(200);
  await pool.query(
    `UPDATE metadata_cache
        SET name = $1, description = $2, image_url = $3,
            fetched_at = now() - interval '6 minutes',
            expires_at = now() - interval '1 minute'
      WHERE creator_id = $4 AND sellable_item_id = $5`,
    [
      lastGood.name,
      lastGood.description,
      lastGood.image_url,
      creatorId,
      itemId,
    ],
  );
  lines = [];
}

suite('publish against the fake creator', () => {
  beforeAll(async () => {
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE creator CASCADE');
    await pool.query('DELETE FROM platform_user');

    fake = createFakeCreator({
      creatorToken: 'fake-token',
      capacity: 10,
      faults: true,
    });
    const { url } = await fake.listen();
    fakeUrl = url;
    allowlist = parseCreatorEndpointAllowlist(url);
    connections = new PostgresConnectionStore(pool, encryption, allowlist);

    const provisioned = await offers.provisionCreator({
      issuer: 'https://issuer.example',
      subject: `publish-${Date.now()}`,
      keyHash: hashCreatorKey(rawKey),
      actorId: 'operator-test',
      now,
    });
    creatorId = provisioned.creatorId;
    creatorConnectionId = await connections.provisionCreator({
      creatorId,
      endpointUrl: `${url}/creator`,
      bearerToken: 'fake-token',
      actorId: 'operator-test',
    });
    providerConnectionId = await connections.provisionPaddle({
      creatorId,
      providerAccountId: 'seller_test',
      apiKey: 'pdl_test_fixture',
      webhookSecret: 'pdl_ntfset_fixture',
      actorId: 'operator-test',
    });

    const plan = await offers.createPlan({
      creatorId,
      name: 'starter',
      plan: {
        priceMinor: 500,
        currency: 'USD',
        quota: 100,
        quotaUnit: 'credits',
        validitySeconds: 86_400,
        operations: { call: 3 },
      },
      now,
      audit: audit('plan_created', 'plan_version', 'starter'),
    });
    const item = await offers.createItem({
      creatorId,
      item: {
        slug: 'item-one',
        plan_version_id: plan.id,
        provider: 'paddle',
        product_ref: 'product-1',
        endpoint_url: `${url}/creator`,
        creator_connection_id: creatorConnectionId,
        provider_connection_id: providerConnectionId,
        display_metadata: {
          name: 'Placeholder',
          description: 'Replaced on publish.',
          image_url: 'https://img.example/placeholder.png',
        },
      },
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });
    itemId = item.id;

    const creator = createCreatorService(connections, { allowlist });
    lines = [];
    server = createServer({
      store: new PostgresCommerceStore(pool),
      offers,
      reads: {} as CreatorReadStore,
      ledger: { balance: async () => null } as unknown as Ledger,
      fees: { listFeeModels: async () => [] },
      notifications: { set: async () => ({ email: null }) },
      creator,
      connections,
      providers: {} as PaymentProviderReader,
      handles: {} as PurchaseHandleSigner,
      encryption,
      hashKey: hashCreatorKey,
      creatorEndpoints: allowlist,
      logger: {
        level: 'warn',
        stream: {
          write: (line: string) => {
            lines.push(line);
          },
        },
      },
    });
    await server.ready();
  });

  afterEach(async () => {
    await server?.close();
    server = undefined;
    await fake?.close();
    fake = undefined;
  });

  afterAll(async () => {
    await pool.end();
  });

  it('publishes when the creator answers the metadata contract', async () => {
    const response = await publish();
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.published_at).not.toBeNull();
    expect(body.display_metadata).toEqual({
      name: 'Local fake item',
      description: 'Served by apps/fake-creator on the loopback interface.',
      image_url: 'https://img.example/fake-creator.png',
    });
    expect(fake!.report().calls['POST /creator/v1/metadata']).toBe(1);
    expect(warnings()).toHaveLength(0);
  });

  it('fails 503 and warns once when metadata is invalid', async () => {
    await armFault('bad-metadata');
    const response = await publish();
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      code: 'unavailable',
      message: 'item metadata unavailable',
    });
    const logged = warnings();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      creator_connection_id: creatorConnectionId,
      cause: 'invalid creator metadata response',
    });
  });

  it('fails 503 with a different cause when the creator returns 500', async () => {
    await armFault('500');
    const response = await publish();
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      code: 'unavailable',
      message: 'item metadata unavailable',
    });
    const logged = warnings();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      creator_connection_id: creatorConnectionId,
      cause: 'creator request failed',
    });
  });

  it('fails 503 and the log names the timeout when the creator is slow', async () => {
    await armFault('slow');
    const response = await publish();
    expect(response.statusCode).toBe(503);
    const logged = warnings();
    expect(logged).toHaveLength(1);
    expect(logged[0]!.cause).toContain('timed out');
    expect(logged[0]!.creator_connection_id).toBe(creatorConnectionId);
  });

  it('serves the last good metadata and warns once when a stale refresh gets a 500', async () => {
    await primeCacheWithLastGoodMetadata();
    await armFault('500');

    const response = await publicItem();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      slug: 'item-one',
      ...lastGood,
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
    });
    const logged = refreshWarnings();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      slug: 'item-one',
      product_ref: 'product-1',
      cause: 'creator request failed',
    });
  });

  it('serves the last good metadata and warns once when a stale refresh times out', async () => {
    await primeCacheWithLastGoodMetadata();
    await armFault('slow');

    const response = await publicItem();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ slug: 'item-one', ...lastGood });
    const logged = refreshWarnings();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      slug: 'item-one',
      product_ref: 'product-1',
    });
    expect(logged[0]!.cause).toContain('timed out');
  });

  it('refuses when the creator never produced metadata', async () => {
    await pool.query(
      `UPDATE sellable_item
          SET published_at = now(), display_metadata = '{}'::jsonb
        WHERE id = $1`,
      [itemId],
    );
    await armFault('500');

    const response = await publicItem();

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      code: 'unavailable',
      message: 'item metadata unavailable',
    });
    expect(refreshWarnings()).toHaveLength(0);
    const cached = await pool.query(
      'SELECT 1 FROM metadata_cache WHERE sellable_item_id = $1',
      [itemId],
    );
    expect(cached.rowCount).toBe(0);
  });

  it('reserves idempotently and confirms against the fake', async () => {
    const client: CreatorService = createCreatorService(connections, {
      allowlist,
    });
    const first = await client.reserve({
      connectionId: creatorConnectionId,
      productRef: 'product-1',
      attemptKey: 'attempt-1',
    });
    expect(first.status).toBe('reserved');
    if (first.status !== 'reserved') throw new Error('unreachable');
    const repeat = await client.reserve({
      connectionId: creatorConnectionId,
      productRef: 'product-1',
      attemptKey: 'attempt-1',
    });
    expect(repeat).toEqual(first);
    expect(
      await client.confirm({
        connectionId: creatorConnectionId,
        reservationId: first.reservationId,
        confirmationKey: 'confirmation-1',
      }),
    ).toBe('consumed');
  });

  it('surfaces a 429 and a broken duplicate through the real client', async () => {
    const client: CreatorService = createCreatorService(connections, {
      allowlist,
    });
    await armFault('429');
    await expect(
      client.reserve({
        connectionId: creatorConnectionId,
        productRef: 'product-1',
        attemptKey: 'attempt-rate-limited',
      }),
    ).rejects.toThrow('creator request failed');

    await armFault('dup-reservation', 2);
    const first = await client.reserve({
      connectionId: creatorConnectionId,
      productRef: 'product-1',
      attemptKey: 'attempt-dup',
    });
    const second = await client.reserve({
      connectionId: creatorConnectionId,
      productRef: 'product-1',
      attemptKey: 'attempt-dup',
    });
    if (first.status !== 'reserved' || second.status !== 'reserved')
      throw new Error('expected two reservations');
    expect(second.reservationId).not.toBe(first.reservationId);
  });
});
