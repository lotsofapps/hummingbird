import { createHash, randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createAesGcmEncryption,
  createCommerceUseCases,
  createPurchaseHandleSigner,
} from '@hummingbird/application/commerce';
import { createReadUseCases } from '@hummingbird/application/reads';
import { ticketLifetimeMs } from '@hummingbird/domain';
import type { ConfirmInput, CreatorService } from '@hummingbird/providers';
import { PostgresCommerceStore } from './commerce.js';
import { applyMigrations } from './migrate.js';
import { PostgresCreatorReadStore } from './reads.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const store = new PostgresCommerceStore(pool);
const reads = new PostgresCreatorReadStore(pool);
const encryption = createAesGcmEncryption('11'.repeat(32));
const ticketBaseUrl = 'https://dash.example';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

type Seed = {
  creatorId: string;
  projectId: string;
  itemId: string;
  planVersionId: string;
  connectionId: string;
};

type SeedOptions = {
  state?: 'live' | 'archived';
  metadata?: Record<string, string>;
  published?: boolean;
  currentPlan?: boolean;
  connection?: boolean;
};

async function seed(options: SeedOptions = {}): Promise<Seed> {
  const creator = await pool.query<{ id: string }>(
    'INSERT INTO creator DEFAULT VALUES RETURNING id',
  );
  const creatorId = creator.rows[0]!.id;
  await pool.query(
    `INSERT INTO creator_service_plan (creator_id, status, tier, studio_extra_blocks)
     VALUES ($1, 'active', 'studio', 0)`,
    [creatorId],
  );
  const project = await pool.query<{ id: string }>(
    `INSERT INTO project
       (creator_id, name, stage, environment, made_live_at, config)
     VALUES ($1, 'Default', $2, 'live', now(),
       '{"sandbox":{"service_url":null,"payment_path":null,"checkout_url":null,"params":{}},"live":{"service_url":"https://creator.example/api","payment_path":"direct_sale","checkout_url":null,"params":{}}}'::jsonb)
     RETURNING id`,
    [creatorId, options.state === 'archived' ? 'archived' : 'published'],
  );
  const projectId = project.rows[0]!.id;
  const connection =
    options.connection === false
      ? null
      : await pool.query<{ id: string }>(
          `INSERT INTO creator_connection
             (creator_id, project_id, endpoint_url, bearer_token_ciphertext)
           VALUES ($1, $2, 'https://creator.example/api', 'ciphertext')
           RETURNING id`,
          [creatorId, projectId],
        );
  const connectionId = connection?.rows[0]!.id ?? null;
  const plan = await pool.query<{ id: string }>(
    `INSERT INTO plan_version
       (creator_id, project_id, version, name, price_minor, currency, quota,
        quota_unit, validity_seconds, operation_costs)
     VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400,
       '{"call":3}')
     RETURNING id`,
    [creatorId, projectId],
  );
  const planVersionId = plan.rows[0]!.id;
  if (options.currentPlan === false) {
    await pool.query(
      `INSERT INTO plan_version
         (creator_id, project_id, version, name, price_minor, currency, quota,
          quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 2, 'starter', 600, 'USD', 200, 'credits', 86400, '{}')`,
      [creatorId, projectId],
    );
  } else {
    await pool.query(
      `INSERT INTO plan_current (creator_id, project_id, name, plan_version_id)
       VALUES ($1, $2, 'starter', $3)`,
      [creatorId, projectId, planVersionId],
    );
  }
  const item = await pool.query<{ id: string }>(
    `INSERT INTO sellable_item
       (creator_id, project_id, slug, plan_version_id, provider, product_ref,
        endpoint_url, creator_connection_id, display_metadata, published_at,
        stage)
     VALUES ($1, $2, $7, $3, 'stripe', 'product-1',
       'https://creator.example/api', $4, $5::jsonb, $6, $8)
     RETURNING id`,
    [
      creatorId,
      projectId,
      planVersionId,
      connectionId,
      JSON.stringify(
        options.metadata ?? {
          name: 'Starter',
          description: 'A starter item',
          image_url: 'https://creator.example/image.png',
        },
      ),
      options.published === false ? null : new Date(),
      `item-${randomBytes(6).toString('hex')}`,
      options.published === false ? 'draft' : 'published',
    ],
  );
  return {
    creatorId,
    projectId,
    itemId: item.rows[0]!.id,
    planVersionId,
    connectionId: connectionId ?? '',
  };
}

type Reservation = { expiresAt: Date; consumed: boolean };

/**
 * A creator service with one unit of capacity by default. A reservation holds
 * capacity while it is unexpired and unconsumed; capacity comes back when it
 * expires, exactly as the reservation contract says.
 */
function fakeCreator(input: {
  capacity?: number;
  lifetimeMs?: number;
  unavailable?: boolean;
  clock?: { now: Date };
  /** Hold every reserve until this many have arrived, to force them to overlap. */
  reserveBarrier?: number;
}) {
  const capacity = input.capacity ?? 1;
  const lifetimeMs = input.lifetimeMs ?? ticketLifetimeMs;
  const reservations = new Map<string, Reservation>();
  const clock = input.clock ?? { now: new Date('2026-01-01T00:00:00Z') };
  const state = {
    unavailable: input.unavailable ?? false,
    lifetimeMs,
    reserveCalls: 0,
    confirmCalls: 0,
  };
  const barrierAt = input.reserveBarrier ?? 0;
  let barrierArrived = 0;
  let openBarrier: (() => void) | null = null;
  const barrier = new Promise<void>((resolve) => {
    openBarrier = resolve;
  });

  function used(): number {
    let count = 0;
    for (const reservation of reservations.values()) {
      if (
        reservation.consumed ||
        reservation.expiresAt.getTime() > clock.now.getTime()
      )
        count += 1;
    }
    return count;
  }

  const service: CreatorService = {
    async reserve() {
      state.reserveCalls += 1;
      if (barrierAt > 0) {
        barrierArrived += 1;
        if (barrierArrived >= barrierAt) openBarrier?.();
        else await barrier;
      }
      if (state.unavailable) return { status: 'unavailable' };
      if (used() >= capacity) return { status: 'unavailable' };
      const reservationId = `reservation-${randomBytes(8).toString('hex')}`;
      reservations.set(reservationId, {
        expiresAt: new Date(clock.now.getTime() + state.lifetimeMs),
        consumed: false,
      });
      return {
        status: 'reserved' as const,
        reservationId,
        expiresAt: new Date(clock.now.getTime() + state.lifetimeMs),
      };
    },
    async confirm(input: ConfirmInput) {
      state.confirmCalls += 1;
      const reservation = reservations.get(input.reservationId);
      if (!reservation) return 'unknown';
      if (reservation.expiresAt.getTime() <= clock.now.getTime())
        return 'expired';
      reservation.consumed = true;
      return 'consumed';
    },
    async checkAvailability() {
      throw new Error('availability is not part of the ticket path');
    },
    async probeEndpoint() {
      throw new Error('probe is not part of the ticket path');
    },
  };
  return { service, state, reservations, capacity, clock };
}

function useCases(
  creator: CreatorService,
  clock: { now: Date },
  ticketBase = ticketBaseUrl,
) {
  return createCommerceUseCases({
    store,
    creator,
    handles: createPurchaseHandleSigner('v1', '22'.repeat(32)),
    encryption,
    email: { send: async () => undefined },
    now: () => clock.now,
    ticketBaseUrl: ticketBase,
  });
}

async function counts(seedValue: Seed) {
  const orders = await pool.query<{ count: string }>(
    'SELECT count(*) FROM commerce_order WHERE creator_id = $1',
    [seedValue.creatorId],
  );
  const tickets = await pool.query<{ count: string }>(
    'SELECT count(*) FROM ticket WHERE creator_id = $1',
    [seedValue.creatorId],
  );
  const reservations = await pool.query<{ count: string }>(
    'SELECT count(*) FROM reservation_attempt WHERE creator_id = $1',
    [seedValue.creatorId],
  );
  return {
    orders: Number(orders.rows[0]!.count),
    tickets: Number(tickets.rows[0]!.count),
    reservations: Number(reservations.rows[0]!.count),
  };
}

function request(seedValue: Seed, key = randomBytes(16).toString('hex')) {
  return {
    project_id: seedValue.projectId,
    sellable_item_id: seedValue.itemId,
    idempotency_key: key,
  };
}

function tokenOf(link: string): string {
  return decodeURIComponent(link.slice(link.lastIndexOf('/') + 1));
}

suite('Off-platform tickets', () => {
  beforeAll(async () => {
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE creator CASCADE');
  });

  afterAll(async () => {
    await pool.end();
  });

  it('mints one direct sale, one reservation and one link; a repeated key returns the same ticket', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({});
    const commerce = useCases(fake.service, clock);

    const minted = await commerce.mintTicket(
      {
        ...request(seeded, '11111111-1111-4111-8111-111111111111'),
        payment_code: 'WX-2026-000123',
        channel: 'wechat',
        amount_minor: 450,
      },
      seeded.creatorId,
    );

    const token = tokenOf(minted.link);
    expect(minted.link).toBe(`${ticketBaseUrl}/ticket/${token}`);
    expect(minted.state).toBe('active');
    expect(minted.amount_minor).toBe(450);
    expect(minted.currency).toBe('USD');
    expect(minted.payment_code).toBe('WX-2026-000123');
    expect(minted.channel).toBe('wechat');
    expect(minted.expires_at).toBe(
      new Date(clock.now.getTime() + ticketLifetimeMs).toISOString(),
    );

    const order = await pool.query<{
      id: string;
      source: string;
      attestor_id: string;
      attested_at: Date;
      channel: string;
      payment_status: string;
      payment_code: string | null;
      fulfillment_status: string;
      reservation_id: string;
      reservation_expires_at: Date;
      project_id: string;
      plan_version_id: string;
      snapshot: {
        priceMinor: number;
        currency: string;
        quota: number;
        validitySeconds: number;
      };
    }>('SELECT * FROM commerce_order WHERE creator_id = $1', [
      seeded.creatorId,
    ]);
    expect(order.rowCount).toBe(1);
    expect(order.rows[0]).toMatchObject({
      source: 'direct_sale',
      attestor_id: seeded.creatorId,
      channel: 'wechat',
      payment_code: 'WX-2026-000123',
      payment_status: 'paid',
      fulfillment_status: 'awaiting_reservation',
      project_id: seeded.projectId,
      plan_version_id: seeded.planVersionId,
    });
    expect(order.rows[0]!.snapshot).toMatchObject({
      priceMinor: 450,
      currency: 'USD',
      quota: 100,
      validitySeconds: 86_400,
    });
    expect(
      order.rows[0]!.reservation_expires_at.getTime(),
    ).toBeGreaterThanOrEqual(new Date(minted.expires_at).getTime());

    const ticket = await pool.query<{
      token_hash: string;
      token_nonce: string;
      state: string;
      attestor_id: string;
      amount_minor: string;
      payment_code: string | null;
      channel: string;
      reservation_id: string;
      expires_at: Date;
      created_at: Date;
    }>('SELECT * FROM ticket WHERE creator_id = $1', [seeded.creatorId]);
    expect(ticket.rowCount).toBe(1);
    expect(ticket.rows[0]!.token_hash).toBe(sha256(token));
    // The token is derived from the persisted nonce, never stored itself.
    expect(ticket.rows[0]!.token_nonce).not.toBe(token);
    expect(
      sha256(encryption.deriveTicketToken(ticket.rows[0]!.token_nonce)),
    ).toBe(ticket.rows[0]!.token_hash);
    expect(ticket.rows[0]).toMatchObject({
      state: 'active',
      attestor_id: seeded.creatorId,
      amount_minor: '450',
      payment_code: 'WX-2026-000123',
      channel: 'wechat',
      reservation_id: order.rows[0]!.reservation_id,
    });
    expect(ticket.rows[0]!.expires_at.getTime()).toBe(
      ticket.rows[0]!.created_at.getTime() + ticketLifetimeMs,
    );

    const repeated = await commerce.mintTicket(
      request(seeded, '11111111-1111-4111-8111-111111111111'),
      seeded.creatorId,
    );
    expect(repeated.ticket_id).toBe(minted.ticket_id);
    expect(repeated.order_id).toBe(minted.order_id);
    expect(repeated.link).toBe(minted.link);
    expect(await counts(seeded)).toEqual({
      orders: 1,
      tickets: 1,
      reservations: 0,
    });
    expect(fake.state.reserveCalls).toBe(1);

    // The sale appears in the creator's reads with its source and ticket state,
    // and no read returns the link or its token.
    const list = await reads.listOrders(seeded.creatorId, seeded.projectId, 10);
    expect(list[0]).toMatchObject({
      id: minted.order_id,
      source: 'direct_sale',
      channel: 'wechat',
      paymentCode: 'WX-2026-000123',
      ticketState: 'active',
      planVersionId: seeded.planVersionId,
      priceMinor: 450,
      currency: 'USD',
      quota: 100,
    });
    expect(JSON.stringify(list)).not.toContain(token);
    const audit = await pool.query<{ row: unknown }>(
      'SELECT to_jsonb(audit_log) AS row FROM audit_log',
    );
    expect(JSON.stringify(audit.rows)).not.toContain(token);
  });

  it('serializes a concurrent repeat mint to one reservation and one ticket', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    // One unit of capacity: a second reserve would be refused, not just counted.
    const fake = fakeCreator({ capacity: 1 });
    const commerce = useCases(fake.service, clock);
    const key = 'abababab-abab-4bab-8bab-abababababab';

    const [first, second] = await Promise.all([
      commerce.mintTicket(request(seeded, key), seeded.creatorId),
      commerce.mintTicket(request(seeded, key), seeded.creatorId),
    ]);

    expect(second.ticket_id).toBe(first.ticket_id);
    expect(second.order_id).toBe(first.order_id);
    expect(second.link).toBe(first.link);
    expect(fake.state.reserveCalls).toBe(1);
    expect(await counts(seeded)).toEqual({
      orders: 1,
      tickets: 1,
      reservations: 0,
    });
  });

  it('completes ten concurrent mints on distinct keys without starving the pool', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    // Every reserve waits for the other nine, so ten mints are in flight at
    // once: a mint that held a pool connection across the creator call would
    // deadlock the pool of ten here.
    const fake = fakeCreator({ capacity: 10, reserveBarrier: 10 });
    const commerce = useCases(fake.service, clock);

    const minted = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        commerce.mintTicket(
          request(seeded, `ten-${index}-${randomBytes(8).toString('hex')}`),
          seeded.creatorId,
        ),
      ),
    );

    expect(new Set(minted.map((ticket) => ticket.ticket_id)).size).toBe(10);
    expect(fake.state.reserveCalls).toBe(10);
    expect(await counts(seeded)).toEqual({
      orders: 10,
      tickets: 10,
      reservations: 0,
    });
  });

  it('refuses a mint before any write when the ticket link base is missing', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({});
    const commerce = useCases(fake.service, clock, '');

    await expect(
      commerce.mintTicket(request(seeded), seeded.creatorId),
    ).rejects.toMatchObject({
      code: 'misconfigured',
      message: 'ticket link base is missing',
    });
    expect(await counts(seeded)).toEqual({
      orders: 0,
      tickets: 0,
      reservations: 0,
    });
    expect(fake.state.reserveCalls).toBe(0);
  });

  it("refuses another tenant's or project's item and an archived project, and writes nothing", async () => {
    const owner = await seed();
    const other = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({});
    const commerce = useCases(fake.service, clock);

    await expect(
      commerce.mintTicket(
        {
          project_id: other.projectId,
          sellable_item_id: other.itemId,
          idempotency_key: '22222222-2222-4222-8222-222222222222',
        },
        owner.creatorId,
      ),
    ).rejects.toMatchObject({ code: 'not_found', message: 'item not found' });

    await expect(
      commerce.mintTicket(
        {
          project_id: other.projectId,
          sellable_item_id: owner.itemId,
          idempotency_key: '33333333-3333-4333-8333-333333333333',
        },
        owner.creatorId,
      ),
    ).rejects.toMatchObject({ code: 'not_found' });

    await expect(
      commerce.mintTicket(
        {
          project_id: owner.projectId,
          sellable_item_id: other.itemId,
          idempotency_key: '44444444-4444-4444-8444-444444444444',
        },
        owner.creatorId,
      ),
    ).rejects.toMatchObject({ code: 'not_found' });

    await pool.query(
      `UPDATE project SET stage = 'archived'
       WHERE creator_id = $1 AND id = $2`,
      [owner.creatorId, owner.projectId],
    );
    await expect(
      commerce.mintTicket(
        { ...request(owner, '55555555-5555-4555-8555-555555555555') },
        owner.creatorId,
      ),
    ).rejects.toMatchObject({ code: 'project_archived' });

    expect(await counts(owner)).toEqual({
      orders: 0,
      tickets: 0,
      reservations: 0,
    });
    expect(await counts(other)).toEqual({
      orders: 0,
      tickets: 0,
      reservations: 0,
    });
    expect(fake.state.reserveCalls).toBe(0);
  });

  it('keeps a minted ticket spendable after its project is archived', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({});
    const commerce = useCases(fake.service, clock);
    const minted = await commerce.mintTicket(request(seeded), seeded.creatorId);

    await pool.query(
      `UPDATE project SET stage = 'archived'
       WHERE creator_id = $1 AND id = $2`,
      [seeded.creatorId, seeded.projectId],
    );

    const redeemed = await commerce.redeemTicket(
      tokenOf(minted.link),
      'client-a',
    );
    expect(redeemed.entitlement_id).toBeTruthy();
  });

  it('refuses a mint with no known display metadata, a missing current plan or endpoint, and writes nothing', async () => {
    const noMetadata = await seed({
      metadata: { name: '', description: '', image_url: '' },
    });
    const unpublished = await seed({ published: false });
    const stalePlan = await seed({ currentPlan: false });
    const noEndpoint = await seed({ connection: false });
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({});
    const commerce = useCases(fake.service, clock);

    await expect(
      commerce.mintTicket(request(noMetadata), noMetadata.creatorId),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'item has no known display metadata',
    });
    await expect(
      commerce.mintTicket(request(unpublished), unpublished.creatorId),
    ).rejects.toMatchObject({ code: 'offer_draft' });
    await expect(
      commerce.mintTicket(request(stalePlan), stalePlan.creatorId),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'plan version is not current',
    });
    await expect(
      commerce.mintTicket(request(noEndpoint), noEndpoint.creatorId),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'creator endpoint is missing',
    });

    for (const seeded of [noMetadata, unpublished, stalePlan, noEndpoint])
      expect(await counts(seeded)).toEqual({
        orders: 0,
        tickets: 0,
        reservations: 0,
      });
    expect(fake.state.reserveCalls).toBe(0);
  });

  it('refuses an unavailable, invalid or short reservation, and a retry with the same key creates nothing', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };

    const unavailable = fakeCreator({ unavailable: true });
    const unavailableCommerce = useCases(unavailable.service, clock);
    const key = '66666666-6666-4666-8666-666666666666';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(
        unavailableCommerce.mintTicket(
          { ...request(seeded, key) },
          seeded.creatorId,
        ),
      ).rejects.toMatchObject({
        code: 'unavailable',
        message: 'creator reservation is unavailable',
      });
    }

    const throwing = fakeCreator({});
    throwing.service.reserve = async () => {
      throw new Error('timeout');
    };
    await expect(
      useCases(throwing.service, clock).mintTicket(
        request(seeded, '77777777-7777-4777-8777-777777777777'),
        seeded.creatorId,
      ),
    ).rejects.toMatchObject({ code: 'unavailable' });

    const short = fakeCreator({ lifetimeMs: ticketLifetimeMs - 1 });
    await expect(
      useCases(short.service, clock).mintTicket(
        request(seeded, '88888888-8888-4888-8888-888888888888'),
        seeded.creatorId,
      ),
    ).rejects.toMatchObject({
      code: 'unavailable',
      message: 'creator reservation is shorter than the ticket lifetime',
    });

    expect(await counts(seeded)).toEqual({
      orders: 0,
      tickets: 0,
      reservations: 0,
    });
  });

  it('races direct redeem and code generation to one winner and never creates both', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({ capacity: 5 });
    const commerce = useCases(fake.service, clock);

    const tickets = [];
    for (let index = 0; index < 5; index += 1)
      tickets.push(
        await commerce.mintTicket(request(seeded), seeded.creatorId),
      );

    const results = await Promise.all(
      tickets.flatMap((minted) => [
        commerce
          .redeemTicket(tokenOf(minted.link), `redeem-${minted.ticket_id}`)
          .then((value) => ({ kind: 'redeem' as const, minted, value }))
          .catch(() => null),
        commerce
          .claimTicketCode(tokenOf(minted.link), `claim-${minted.ticket_id}`)
          .then((value) => ({ kind: 'claim' as const, minted, value }))
          .catch(() => null),
      ]),
    );
    const winners = results.filter(
      (result): result is NonNullable<typeof result> => result !== null,
    );
    expect(winners).toHaveLength(5);

    let redeemWins = 0;
    let claimWins = 0;
    for (const winner of winners) {
      if (winner.kind === 'redeem') {
        redeemWins += 1;
        expect(winner.value).toMatchObject({
          entitlement_id: expect.any(String),
        });
      } else {
        claimWins += 1;
        expect(winner.value).toMatchObject({ claim_code: expect.any(String) });
      }
      if (winner.kind === 'redeem')
        expect(winner.value).toHaveProperty('access_secret');
      else expect(winner.value).not.toHaveProperty('entitlement_id');
    }
    expect(redeemWins + claimWins).toBe(5);

    const entitlements = await pool.query<{ order_id: string }>(
      'SELECT order_id FROM entitlement WHERE creator_id = $1',
      [seeded.creatorId],
    );
    const claims = await pool.query<{ order_id: string }>(
      'SELECT order_id FROM claim_code WHERE creator_id = $1',
      [seeded.creatorId],
    );
    expect(entitlements.rowCount! + claims.rowCount!).toBe(5);
    expect(
      claims.rows.filter((claim) =>
        entitlements.rows.some((row) => row.order_id === claim.order_id),
      ),
    ).toEqual([]);

    // Every link is dead after its one spend.
    for (const minted of tickets)
      await expect(
        commerce.getPublicTicket(tokenOf(minted.link)),
      ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('spends a ticket by direct redeem, returns the secret once, and leaves no code', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({});
    const commerce = useCases(fake.service, clock);
    const minted = await commerce.mintTicket(request(seeded), seeded.creatorId);
    const token = tokenOf(minted.link);

    const redeemed = await commerce.redeemTicket(token, 'client-a');
    expect(redeemed.access_secret.length).toBeGreaterThanOrEqual(32);
    expect(redeemed.purchase_handle).toEqual(expect.any(String));
    expect(new Date(redeemed.expires_at).getTime()).toBe(
      clock.now.getTime() + 86_400_000,
    );
    const handle = await pool.query<{
      handle_hash: string;
      key_version: string;
      expires_at: Date;
    }>(
      'SELECT handle_hash, key_version, expires_at FROM purchase_handle WHERE creator_id = $1 AND order_id = $2',
      [seeded.creatorId, minted.order_id],
    );
    expect(handle.rows[0]).toMatchObject({
      handle_hash: sha256(redeemed.purchase_handle!),
      key_version: 'v1',
      expires_at: new Date(clock.now.getTime() + 30 * 24 * 60 * 60 * 1000),
    });
    await expect(
      commerce.purchaseStatus(redeemed.purchase_handle!),
    ).resolves.toMatchObject({
      order_id: minted.order_id,
      payment_status: 'paid',
      fulfillment_status: 'fulfilled',
    });

    const entitlement = await pool.query<{
      quota: string;
      access_secret_hash: string;
      order_id: string;
    }>('SELECT * FROM entitlement WHERE creator_id = $1', [seeded.creatorId]);
    expect(entitlement.rowCount).toBe(1);
    expect(entitlement.rows[0]!.quota).toBe('100');
    expect(entitlement.rows[0]!.access_secret_hash).toBe(
      sha256(redeemed.access_secret),
    );
    expect(entitlement.rows[0]!.order_id).toBe(minted.order_id);
    const claim = await pool.query(
      'SELECT 1 FROM claim_code WHERE creator_id = $1',
      [seeded.creatorId],
    );
    expect(claim.rowCount).toBe(0);

    const ticket = await pool.query<{
      state: string;
      spend_kind: string;
      token_hash: string | null;
      token_nonce: string | null;
    }>('SELECT * FROM ticket WHERE creator_id = $1', [seeded.creatorId]);
    expect(ticket.rows[0]).toMatchObject({
      state: 'spent',
      spend_kind: 'redeem',
      token_hash: null,
      token_nonce: null,
    });

    await expect(commerce.getPublicTicket(token)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(
      commerce.redeemTicket(token, 'client-b'),
    ).rejects.toMatchObject({ code: 'not_found' });

    const list = await reads.listOrders(seeded.creatorId, seeded.projectId, 10);
    expect(list[0]).toMatchObject({
      source: 'direct_sale',
      ticketState: 'spent',
      fulfillmentStatus: 'fulfilled',
    });
  });

  it('keeps an unexpired purchase handle, extends its expiry, and replaces an expired one', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({});
    const commerce = useCases(fake.service, clock);
    const minted = await commerce.mintTicket(request(seeded), seeded.creatorId);
    const signer = createPurchaseHandleSigner('v1', '22'.repeat(32));
    const first = signer.sign('first-handle-nonce');
    const second = signer.sign('second-handle-nonce');
    const third = signer.sign('third-handle-nonce');
    const expiresAt = (days: number) =>
      new Date(clock.now.getTime() + days * 24 * 60 * 60 * 1000);

    await expect(
      store.ensurePurchaseHandle({
        orderId: '00000000-0000-4000-8000-000000000000',
        handleHash: first.hash,
        nonceCiphertext: encryption.encrypt('first-handle-nonce'),
        keyVersion: 'v1',
        expiresAt: expiresAt(30),
        now: clock.now,
      }),
    ).resolves.toBeNull();

    const inserted = await store.ensurePurchaseHandle({
      orderId: minted.order_id,
      handleHash: first.hash,
      nonceCiphertext: encryption.encrypt('first-handle-nonce'),
      keyVersion: 'v1',
      expiresAt: expiresAt(10),
      now: clock.now,
    });
    expect(inserted).toEqual({
      handleHash: first.hash,
      nonceCiphertext: expect.any(String),
      keyVersion: 'v1',
    });
    expect(encryption.decrypt(inserted!.nonceCiphertext)).toBe(
      'first-handle-nonce',
    );

    const kept = await store.ensurePurchaseHandle({
      orderId: minted.order_id,
      handleHash: second.hash,
      nonceCiphertext: encryption.encrypt('second-handle-nonce'),
      keyVersion: 'v2',
      expiresAt: expiresAt(30),
      now: new Date('2026-01-05T00:00:00Z'),
    });
    expect(kept?.handleHash).toBe(first.hash);
    expect(kept?.keyVersion).toBe('v1');
    const extended = await pool.query<{ expires_at: Date }>(
      'SELECT expires_at FROM purchase_handle WHERE order_id = $1',
      [minted.order_id],
    );
    expect(extended.rows[0]?.expires_at).toEqual(expiresAt(30));

    const replaced = await store.ensurePurchaseHandle({
      orderId: minted.order_id,
      handleHash: third.hash,
      nonceCiphertext: encryption.encrypt('third-handle-nonce'),
      keyVersion: 'v2',
      expiresAt: expiresAt(60),
      now: expiresAt(31),
    });
    expect(replaced?.handleHash).toBe(third.hash);
    expect(replaced?.keyVersion).toBe('v2');
    expect(encryption.decrypt(replaced!.nonceCiphertext)).toBe(
      'third-handle-nonce',
    );
    const row = await pool.query<{ handle_hash: string; expires_at: Date }>(
      'SELECT handle_hash, expires_at FROM purchase_handle WHERE order_id = $1',
      [minted.order_id],
    );
    expect(row.rows[0]).toEqual({
      handle_hash: third.hash,
      expires_at: expiresAt(60),
    });
  });

  it('spends a ticket by code generation and creates the entitlement only when the code is redeemed', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({});
    const commerce = useCases(fake.service, clock);
    const minted = await commerce.mintTicket(request(seeded), seeded.creatorId);
    const token = tokenOf(minted.link);

    const generated = await commerce.claimTicketCode(token, 'client-a');
    expect(generated.claim_code.length).toBeGreaterThanOrEqual(32);
    expect(generated.purchase_handle).toEqual(expect.any(String));
    const before = await pool.query(
      'SELECT 1 FROM entitlement WHERE creator_id = $1',
      [seeded.creatorId],
    );
    expect(before.rowCount).toBe(0);
    const claim = await pool.query<{
      code_hash: string;
      redeemed_at: Date | null;
    }>('SELECT * FROM claim_code WHERE creator_id = $1', [seeded.creatorId]);
    expect(claim.rowCount).toBe(1);
    expect(claim.rows[0]!.code_hash).toBe(sha256(generated.claim_code));
    expect(claim.rows[0]!.redeemed_at).toBeNull();

    await expect(commerce.getPublicTicket(token)).rejects.toMatchObject({
      code: 'not_found',
    });

    const redeemed = await commerce.redeemClaim(
      { claim_code: generated.claim_code },
      'client-b',
    );
    expect(redeemed).toMatchObject({
      entitlement_id: expect.any(String),
      access_secret: expect.any(String),
      purchase_handle: generated.purchase_handle,
    });
    const handles = await pool.query(
      'SELECT 1 FROM purchase_handle WHERE creator_id = $1',
      [seeded.creatorId],
    );
    expect(handles.rowCount).toBe(1);
    const entitlement = await pool.query<{ quota: string }>(
      'SELECT quota FROM entitlement WHERE creator_id = $1',
      [seeded.creatorId],
    );
    expect(entitlement.rowCount).toBe(1);
    expect(entitlement.rows[0]!.quota).toBe('100');
  });

  it('issues a claim code, returns the same code for a repeated key, and redeems it once', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({});
    const commerce = useCases(fake.service, clock);
    const key = 'efefefef-efef-4fef-8fef-efefefefefef';

    const issued = await commerce.issueClaimCode(
      {
        ...request(seeded, key),
        channel: 'wechat',
        amount_minor: 450,
      },
      seeded.creatorId,
    );
    expect(issued.claim_code.length).toBeGreaterThanOrEqual(32);
    expect(Object.keys(issued)).toEqual(['claim_code']);

    // The sale is one direct sale order, fulfilled by the immediate spend.
    const order = await pool.query<{
      id: string;
      source: string;
      attestor_id: string;
      channel: string;
      payment_status: string;
      fulfillment_status: string;
      reservation_id: string;
      claim_id: string;
      plan_version_id: string;
      snapshot: {
        priceMinor: number;
        currency: string;
        quota: number;
        validitySeconds: number;
      };
    }>('SELECT * FROM commerce_order WHERE creator_id = $1', [
      seeded.creatorId,
    ]);
    expect(order.rowCount).toBe(1);
    expect(order.rows[0]).toMatchObject({
      source: 'direct_sale',
      attestor_id: seeded.creatorId,
      channel: 'wechat',
      payment_status: 'paid',
      fulfillment_status: 'fulfilled',
      plan_version_id: seeded.planVersionId,
    });
    expect(order.rows[0]!.claim_id).toBeTruthy();
    expect(order.rows[0]!.snapshot).toMatchObject({
      priceMinor: 450,
      currency: 'USD',
      quota: 100,
      validitySeconds: 86_400,
    });

    // The reservation was consumed at issue, and the token never survives.
    expect(fake.state.reserveCalls).toBe(1);
    expect(fake.state.confirmCalls).toBe(1);
    expect([...fake.reservations.values()]).toEqual([
      expect.objectContaining({ consumed: true }),
    ]);
    const ticket = await pool.query<{
      state: string;
      spend_kind: string;
      token_hash: string | null;
      token_nonce: string | null;
      spent_at: Date | null;
    }>(
      `SELECT state, spend_kind, token_hash, token_nonce, spent_at
       FROM ticket WHERE creator_id = $1`,
      [seeded.creatorId],
    );
    expect(ticket.rowCount).toBe(1);
    expect(ticket.rows[0]).toMatchObject({
      state: 'spent',
      spend_kind: 'claim_code',
      token_hash: null,
      token_nonce: null,
    });
    expect(ticket.rows[0]!.spent_at).toBeTruthy();

    // No provider price link or coupon took part in the sale.
    for (const table of ['provider_price_link', 'coupon_redemption']) {
      expect(
        await pool.query(`SELECT 1 FROM ${table} WHERE creator_id = $1`, [
          seeded.creatorId,
        ]),
      ).toMatchObject({ rowCount: 0 });
    }

    const claim = await pool.query<{
      code_hash: string;
      redeemed_at: Date | null;
    }>('SELECT * FROM claim_code WHERE creator_id = $1', [seeded.creatorId]);
    expect(claim.rowCount).toBe(1);
    expect(claim.rows[0]!.code_hash).toBe(sha256(issued.claim_code));
    expect(claim.rows[0]!.redeemed_at).toBeNull();
    expect(
      await pool.query('SELECT 1 FROM entitlement WHERE creator_id = $1', [
        seeded.creatorId,
      ]),
    ).toMatchObject({ rowCount: 0 });

    // A repeated key returns the stored code, not a second sale or spend.
    const repeated = await commerce.issueClaimCode(
      { ...request(seeded, key), channel: 'wechat', amount_minor: 450 },
      seeded.creatorId,
    );
    expect(repeated).toEqual(issued);
    expect(fake.state.reserveCalls).toBe(1);
    expect(fake.state.confirmCalls).toBe(1);
    expect(await counts(seeded)).toEqual({
      orders: 1,
      tickets: 1,
      reservations: 0,
    });
    expect(
      await pool.query('SELECT 1 FROM claim_code WHERE creator_id = $1', [
        seeded.creatorId,
      ]),
    ).toMatchObject({ rowCount: 1 });

    // The existing claim route creates the same capped entitlement once.
    const redeemed = await commerce.redeemClaim(
      { claim_code: issued.claim_code },
      'client-b',
    );
    expect(redeemed).toMatchObject({
      entitlement_id: expect.any(String),
      access_secret: expect.any(String),
    });
    const entitlement = await pool.query<{ quota: string }>(
      'SELECT quota FROM entitlement WHERE creator_id = $1',
      [seeded.creatorId],
    );
    expect(entitlement.rowCount).toBe(1);
    expect(entitlement.rows[0]!.quota).toBe('100');
    await expect(
      commerce.redeemClaim({ claim_code: issued.claim_code }, 'client-c'),
    ).rejects.toMatchObject({
      code: 'conflict',
      message: 'claim already redeemed',
    });

    const list = await reads.listOrders(seeded.creatorId, seeded.projectId, 10);
    expect(list[0]).toMatchObject({
      id: order.rows[0]!.id,
      source: 'direct_sale',
      channel: 'wechat',
      ticketState: 'spent',
      fulfillmentStatus: 'fulfilled',
      priceMinor: 450,
      currency: 'USD',
      quota: 100,
    });
  });

  it('serializes a concurrent claim-code repeat to one code, one reservation and one spend', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    // One unit of capacity: a second reserve would be refused, not just counted.
    const fake = fakeCreator({ capacity: 1 });
    const commerce = useCases(fake.service, clock);
    const key = 'abababab-abab-4bab-8bab-ababababab01';

    const [first, second] = await Promise.all([
      commerce.issueClaimCode(request(seeded, key), seeded.creatorId),
      commerce.issueClaimCode(request(seeded, key), seeded.creatorId),
    ]);

    expect(second).toEqual(first);
    expect(fake.state.reserveCalls).toBe(1);
    // Both callers may confirm the one reservation; confirmation is idempotent.
    expect(fake.state.confirmCalls).toBeGreaterThanOrEqual(1);
    expect(await counts(seeded)).toEqual({
      orders: 1,
      tickets: 1,
      reservations: 0,
    });
    expect(
      await pool.query('SELECT 1 FROM claim_code WHERE creator_id = $1', [
        seeded.creatorId,
      ]),
    ).toMatchObject({ rowCount: 1 });
  });

  it('accepts a non-UUID transaction number as the idempotency key', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({ capacity: 1 });
    const commerce = useCases(fake.service, clock);
    const key = 'SHOP-2026-000123';

    const first = await commerce.issueClaimCode(
      request(seeded, key),
      seeded.creatorId,
    );
    const second = await commerce.issueClaimCode(
      request(seeded, key),
      seeded.creatorId,
    );

    expect(second).toEqual(first);
    expect(fake.state.reserveCalls).toBe(1);
    expect(await counts(seeded)).toEqual({
      orders: 1,
      tickets: 1,
      reservations: 0,
    });
    expect(
      await pool.query('SELECT 1 FROM claim_code WHERE creator_id = $1', [
        seeded.creatorId,
      ]),
    ).toMatchObject({ rowCount: 1 });
  });

  it('refuses an archived item and writes nothing', async () => {
    const seeded = await seed();
    await pool.query(
      `UPDATE sellable_item SET stage = 'archived' WHERE id = $1`,
      [seeded.itemId],
    );
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({});
    const commerce = useCases(fake.service, clock);

    await expect(
      commerce.issueClaimCode(request(seeded), seeded.creatorId),
    ).rejects.toMatchObject({ code: 'offer_archived' });
    expect(fake.state.reserveCalls).toBe(0);
    expect(await counts(seeded)).toEqual({
      orders: 0,
      tickets: 0,
      reservations: 0,
    });
    expect(
      await pool.query('SELECT 1 FROM claim_code WHERE creator_id = $1', [
        seeded.creatorId,
      ]),
    ).toMatchObject({ rowCount: 0 });
  });

  it('refuses an unavailable reservation, writes nothing, and allows a retry with the same key', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({ unavailable: true });
    const commerce = useCases(fake.service, clock);
    const key = 'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcd01';

    await expect(
      commerce.issueClaimCode(request(seeded, key), seeded.creatorId),
    ).rejects.toMatchObject({
      code: 'unavailable',
      message: 'creator reservation is unavailable',
    });
    expect(await counts(seeded)).toEqual({
      orders: 0,
      tickets: 0,
      reservations: 0,
    });

    // The failed mint released its key, so the same key can try again.
    fake.state.unavailable = false;
    const issued = await commerce.issueClaimCode(
      request(seeded, key),
      seeded.creatorId,
    );
    expect(issued.claim_code.length).toBeGreaterThanOrEqual(32);
    expect(await counts(seeded)).toEqual({
      orders: 1,
      tickets: 1,
      reservations: 0,
    });
  });

  it('refuses a spend when the reservation is gone, keeps the ticket unspent, and allows a later retry', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({});
    const commerce = useCases(fake.service, clock);
    const minted = await commerce.mintTicket(request(seeded), seeded.creatorId);
    const token = tokenOf(minted.link);

    // The creator lost the reservation and cannot grant a replacement.
    fake.reservations.clear();
    fake.state.unavailable = true;
    await expect(
      commerce.redeemTicket(token, 'client-a'),
    ).rejects.toMatchObject({ code: 'not_found' });

    const ticket = await pool.query<{
      state: string;
      token_hash: string | null;
    }>('SELECT * FROM ticket WHERE creator_id = $1', [seeded.creatorId]);
    expect(ticket.rows[0]!.state).toBe('active');
    expect(ticket.rows[0]!.token_hash).toBe(sha256(token));
    expect(
      await pool.query('SELECT 1 FROM entitlement WHERE creator_id = $1', [
        seeded.creatorId,
      ]),
    ).toMatchObject({ rowCount: 0 });
    expect(
      await pool.query('SELECT 1 FROM claim_code WHERE creator_id = $1', [
        seeded.creatorId,
      ]),
    ).toMatchObject({ rowCount: 0 });

    // Capacity is back, so the buyer can retry and spend the same link.
    fake.state.unavailable = false;
    const redeemed = await commerce.redeemTicket(token, 'client-a');
    expect(redeemed.entitlement_id).toBeTruthy();
  });

  it('refuses the link at exactly 30 days, creates nothing, and returns the reservation capacity', async () => {
    const seeded = await seed();
    const mintedAt = new Date('2026-01-01T00:00:00Z');
    const clock = { now: mintedAt };
    const fake = fakeCreator({ capacity: 2, clock });
    const commerce = useCases(fake.service, clock);

    const early = await commerce.mintTicket(
      request(seeded, '99999999-9999-4999-8999-999999999999'),
      seeded.creatorId,
    );
    const expiring = await commerce.mintTicket(
      request(seeded),
      seeded.creatorId,
    );

    // One millisecond before the boundary the unspent link still spends.
    clock.now = new Date(mintedAt.getTime() + ticketLifetimeMs - 1);
    await expect(
      commerce.getPublicTicket(tokenOf(early.link)),
    ).resolves.toMatchObject({ name: 'Starter' });
    await expect(
      commerce.redeemTicket(tokenOf(early.link), 'client-a'),
    ).resolves.toMatchObject({ entitlement_id: expect.any(String) });

    // At exactly 30 days the link is dead and answers the same refusal.
    clock.now = new Date(mintedAt.getTime() + ticketLifetimeMs);
    await expect(
      commerce.getPublicTicket(tokenOf(expiring.link)),
    ).rejects.toMatchObject({ code: 'not_found', message: 'ticket not found' });
    await expect(
      commerce.redeemTicket(tokenOf(expiring.link), 'client-b'),
    ).rejects.toMatchObject({ code: 'not_found' });

    const ticket = await pool.query<{
      state: string;
      token_hash: string | null;
      spend_kind: string | null;
      spent_at: Date | null;
    }>('SELECT * FROM ticket WHERE id = $1', [expiring.ticket_id]);
    expect(ticket.rows[0]).toMatchObject({
      state: 'expired',
      token_hash: null,
      spend_kind: null,
      spent_at: null,
    });
    expect(
      await pool.query('SELECT 1 FROM entitlement WHERE order_id = $1', [
        expiring.order_id,
      ]),
    ).toMatchObject({ rowCount: 0 });
    expect(
      await pool.query('SELECT 1 FROM claim_code WHERE order_id = $1', [
        expiring.order_id,
      ]),
    ).toMatchObject({ rowCount: 0 });

    // The reservation expired with the link, so capacity is available again.
    const fresh = await commerce.mintTicket(request(seeded), seeded.creatorId);
    expect(fresh.ticket_id).not.toBe(expiring.ticket_id);
  });

  it('expires an unopened ticket in the sweep and stops showing it active', async () => {
    const seeded = await seed();
    const mintedAt = new Date('2026-01-01T00:00:00Z');
    const clock = { now: mintedAt };
    const fake = fakeCreator({ capacity: 1, clock });
    const commerce = useCases(fake.service, clock);
    const key = 'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd';
    const minted = await commerce.mintTicket(
      request(seeded, key),
      seeded.creatorId,
    );

    // Nobody opens the link, so only the sweep can end it.
    const before = await pool.query<{ state: string }>(
      'SELECT state FROM ticket WHERE id = $1',
      [minted.ticket_id],
    );
    expect(before.rows[0]!.state).toBe('active');

    clock.now = new Date(mintedAt.getTime() + ticketLifetimeMs);
    expect(await commerce.expireTickets()).toBe(1);

    const row = await pool.query<{
      state: string;
      token_hash: string | null;
      token_nonce: string | null;
    }>('SELECT state, token_hash, token_nonce FROM ticket WHERE id = $1', [
      minted.ticket_id,
    ]);
    expect(row.rows[0]).toEqual({
      state: 'expired',
      token_hash: null,
      token_nonce: null,
    });

    const list = await reads.listOrders(seeded.creatorId, seeded.projectId, 10);
    expect(list[0]).toMatchObject({
      id: minted.order_id,
      source: 'direct_sale',
      ticketState: 'expired',
    });

    // The old key is spent, so a repeat is a defined conflict, not a new sale.
    await expect(
      commerce.mintTicket(request(seeded, key), seeded.creatorId),
    ).rejects.toMatchObject({
      code: 'conflict',
      message: 'ticket link is no longer available',
    });

    // Capacity returned under the reservation rule, so a fresh mint succeeds.
    const fresh = await commerce.mintTicket(request(seeded), seeded.creatorId);
    expect(fresh.ticket_id).not.toBe(minted.ticket_id);
  });

  it('maps a direct sale order to a view with its source', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({ capacity: 2, clock });
    const commerce = useCases(fake.service, clock);
    const minted = await commerce.mintTicket(
      { ...request(seeded), channel: 'alipay' },
      seeded.creatorId,
    );

    const view = createReadUseCases(reads, encryption);
    const views = await view.listOrders(seeded.creatorId, seeded.projectId, 10);
    const off = views.find((row) => row.id === minted.order_id);
    expect(off).toMatchObject({
      source: 'direct_sale',
      channel: 'alipay',
      ticket_state: 'active',
      plan_version_id: seeded.planVersionId,
      price_minor: 500,
      currency: 'USD',
      quota: 100,
    });
  });

  it('creates a revocable integration link for one item, stores only its hash, and issues one bound claim code', async () => {
    const seeded = await seed();
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({ capacity: 3, clock });
    const commerce = useCases(fake.service, clock);

    const created = await commerce.createIntegrationLink(
      { project_id: seeded.projectId, sellable_item_id: seeded.itemId },
      seeded.creatorId,
    );
    expect(created.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    const match =
      /^https:\/\/dash\.example\/v1\/public\/integrations\/([A-Za-z0-9_-]{20,128})\/claim-code$/.exec(
        created.link,
      );
    expect(match).not.toBeNull();
    const token = match![1]!;

    const row = await pool.query<{
      token_hash: string;
      revoked_at: Date | null;
    }>(
      `SELECT token_hash, revoked_at FROM item_integration_link WHERE id = $1`,
      [created.id],
    );
    expect(row.rowCount).toBe(1);
    expect(row.rows[0]!.token_hash).toBe(sha256(token));
    expect(row.rows[0]!.revoked_at).toBeNull();
    const stored = await pool.query(
      'SELECT row_to_json(link) AS row FROM item_integration_link link',
    );
    expect(JSON.stringify(stored.rows)).not.toContain(token);
    const audit = await pool.query(
      'SELECT to_jsonb(audit_log) AS row FROM audit_log',
    );
    expect(JSON.stringify(audit.rows)).not.toContain(token);

    const listed = await commerce.listIntegrationLinks(
      { project_id: seeded.projectId, sellable_item_id: seeded.itemId },
      seeded.creatorId,
    );
    expect(listed).toEqual({
      integration_links: [
        {
          id: created.id,
          created_at: created.created_at,
          revoked_at: null,
        },
      ],
    });
    expect(JSON.stringify(listed)).not.toContain(token);

    const requestBody = {
      idempotency_key: 'SHOP-2026-000123',
      payment_code: 'WX-2026-000123',
      channel: 'wechat',
      amount_minor: 450,
    } as const;
    const issued = await commerce.claimCodeWithIntegrationLink(
      token,
      requestBody,
    );
    expect(issued.claim_code.length).toBeGreaterThanOrEqual(32);
    expect(Object.keys(issued)).toEqual(['claim_code']);
    expect(fake.state.reserveCalls).toBe(1);
    expect(fake.state.confirmCalls).toBe(1);

    const order = await pool.query<{ id: string; payment_code: string }>(
      'SELECT id, payment_code FROM commerce_order WHERE creator_id = $1',
      [seeded.creatorId],
    );
    expect(order.rowCount).toBe(1);
    expect(order.rows[0]!.payment_code).toBe('WX-2026-000123');
    const ticket = await pool.query<{
      payment_code: string;
      state: string;
      spend_kind: string;
    }>(
      'SELECT payment_code, state, spend_kind FROM ticket WHERE creator_id = $1',
      [seeded.creatorId],
    );
    expect(ticket.rowCount).toBe(1);
    expect(ticket.rows[0]).toMatchObject({
      payment_code: 'WX-2026-000123',
      state: 'spent',
      spend_kind: 'claim_code',
    });

    const repeated = await commerce.claimCodeWithIntegrationLink(
      token,
      requestBody,
    );
    expect(repeated).toEqual(issued);
    expect(fake.state.reserveCalls).toBe(1);
    expect(await counts(seeded)).toEqual({
      orders: 1,
      tickets: 1,
      reservations: 0,
    });

    const readsViews = createReadUseCases(reads, encryption);
    const orders = await readsViews.listOrders(
      seeded.creatorId,
      seeded.projectId,
      10,
    );
    expect(orders[0]).toMatchObject({
      id: order.rows[0]!.id,
      source: 'direct_sale',
      payment_code: 'WX-2026-000123',
    });
    const claims = await readsViews.listClaims(
      seeded.creatorId,
      seeded.projectId,
      10,
    );
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({
      state: 'issued',
      payment_code: 'WX-2026-000123',
    });

    // The same caller key through the creator API is a different namespace.
    const direct = await commerce.issueClaimCode(
      {
        project_id: seeded.projectId,
        sellable_item_id: seeded.itemId,
        idempotency_key: 'SHOP-2026-000123',
        payment_code: 'CARD-0001',
      },
      seeded.creatorId,
    );
    expect(direct.claim_code).not.toBe(issued.claim_code);
    expect(await counts(seeded)).toEqual({
      orders: 2,
      tickets: 2,
      reservations: 0,
    });

    await commerce.revokeIntegrationLink(
      { project_id: seeded.projectId, link_id: created.id },
      seeded.creatorId,
    );
    const afterRevoke = await commerce.listIntegrationLinks(
      { project_id: seeded.projectId, sellable_item_id: seeded.itemId },
      seeded.creatorId,
    );
    expect(afterRevoke.integration_links[0]!.revoked_at).not.toBeNull();
    await expect(
      commerce.claimCodeWithIntegrationLink(token, {
        idempotency_key: 'SHOP-2026-000124',
      }),
    ).rejects.toMatchObject({
      code: 'not_found',
      message: 'integration link not found',
    });
    await expect(
      commerce.revokeIntegrationLink(
        { project_id: seeded.projectId, link_id: created.id },
        seeded.creatorId,
      ),
    ).rejects.toMatchObject({
      code: 'not_found',
      message: 'integration link not found',
    });
    expect(await counts(seeded)).toEqual({
      orders: 2,
      tickets: 2,
      reservations: 0,
    });
  });

  it('scopes integration links to one live, ready item and refuses another tenant', async () => {
    const owner = await seed();
    const other = await seed();
    const archived = await seed({ state: 'archived' });
    const unpublished = await seed({ published: false });
    const clock = { now: new Date('2026-01-01T00:00:00Z') };
    const fake = fakeCreator({});
    const commerce = useCases(fake.service, clock);

    await expect(
      commerce.createIntegrationLink(
        { project_id: other.projectId, sellable_item_id: other.itemId },
        owner.creatorId,
      ),
    ).rejects.toMatchObject({ code: 'not_found', message: 'item not found' });
    await expect(
      commerce.createIntegrationLink(
        { project_id: archived.projectId, sellable_item_id: archived.itemId },
        archived.creatorId,
      ),
    ).rejects.toMatchObject({ code: 'project_archived' });
    await expect(
      commerce.createIntegrationLink(
        {
          project_id: unpublished.projectId,
          sellable_item_id: unpublished.itemId,
        },
        unpublished.creatorId,
      ),
    ).rejects.toMatchObject({ code: 'offer_draft' });

    const created = await commerce.createIntegrationLink(
      { project_id: owner.projectId, sellable_item_id: owner.itemId },
      owner.creatorId,
    );
    await expect(
      commerce.revokeIntegrationLink(
        { project_id: other.projectId, link_id: created.id },
        other.creatorId,
      ),
    ).rejects.toMatchObject({
      code: 'not_found',
      message: 'integration link not found',
    });
    await expect(
      commerce.claimCodeWithIntegrationLink('not-a-real-link-token-1234', {
        idempotency_key: 'SHOP-2026-000125',
      }),
    ).rejects.toMatchObject({
      code: 'not_found',
      message: 'integration link not found',
    });
    expect(await counts(owner)).toEqual({
      orders: 0,
      tickets: 0,
      reservations: 0,
    });
    expect(fake.state.reserveCalls).toBe(0);
    for (const seeded of [archived, unpublished]) {
      expect(
        await pool.query(
          'SELECT 1 FROM item_integration_link WHERE creator_id = $1',
          [seeded.creatorId],
        ),
      ).toMatchObject({ rowCount: 0 });
    }
  });
});
