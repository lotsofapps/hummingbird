import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyMigrations } from './migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });

/**
 * The last migration whose shape the seed below knows. Everything it inserts
 * exists here, and nothing added later may be named in it: a fixture that names
 * a newer column passes and proves nothing.
 */
const seededAt = '0003_connections_confirmation.sql';

/**
 * Rows, not emptiness.
 *
 * A migration that aborts on data is invisible to every test that runs against
 * a fresh schema, because a row trigger over zero rows fires zero times. That is
 * how `0011` reached staging: it backfilled `updated_at` with an UPDATE, the
 * database raised `creator_connection is immutable`, the service died before
 * binding a port, and the fleet quietly kept the previous build. CI was green.
 *
 * Ciphertext columns get placeholder text on purpose: no migration reads them,
 * and encrypting here would only hide the shape being tested.
 */
async function seed(
  suffix = '',
  scoped = false,
  legacySecretColumn = false,
  currentCredentials = false,
): Promise<{
  creatorId: string;
  connectionId: string;
  providerConnectionId: string;
  itemId: string;
  orderId: string;
}> {
  const projectColumn = scoped ? ', project_id' : '';
  const projectValue = scoped ? ', $2' : '';
  const creator = await pool.query<{ id: string }>(
    'INSERT INTO creator DEFAULT VALUES RETURNING id',
  );
  const creatorId = creator.rows[0]!.id;
  const projectId = scoped
    ? (
        await pool.query<{ id: string }>(
          `INSERT INTO project (creator_id, name) VALUES ($1, 'Default')
           RETURNING id`,
          [creatorId],
        )
      ).rows[0]!.id
    : undefined;
  const connection = await pool.query<{ id: string }>(
    `INSERT INTO creator_connection
       (creator_id${projectColumn}, endpoint_url, bearer_token_ciphertext)
     VALUES ($1${projectValue}, 'https://seed.example/api', 'seed-ciphertext')
     RETURNING id`,
    projectId ? [creatorId, projectId] : [creatorId],
  );
  const connectionId = connection.rows[0]!.id;
  const provider = await pool.query<{ id: string }>(
    currentCredentials
      ? `INSERT INTO provider_connection
           (creator_id, provider, provider_account_id, checkout_url)
         VALUES ($1, 'stripe', 'acct_seed', 'https://creator.example/checkout')
         RETURNING id`
      : legacySecretColumn
        ? `INSERT INTO provider_connection
             (creator_id, provider, provider_account_id,
              api_key_ciphertext, webhook_secret_ciphertext)
           VALUES ($1, 'stripe', 'acct_seed', 'seed-ciphertext', 'seed-ciphertext')
           RETURNING id`
        : `INSERT INTO provider_connection
             (creator_id, provider, provider_account_id, api_key_ciphertext)
           VALUES ($1, 'stripe', 'acct_seed', 'seed-ciphertext')
           RETURNING id`,
    [creatorId],
  );
  const providerConnectionId = provider.rows[0]!.id;
  const plan = await pool.query<{ id: string }>(
    `INSERT INTO plan_version
       (creator_id${projectColumn}, version, name, price_minor, currency, quota,
        quota_unit, validity_seconds, operation_costs)
     VALUES ($1${projectValue}, 1, 'seed', 500, 'USD', 100, 'credits', 86400,
       '{}')
     RETURNING id`,
    projectId ? [creatorId, projectId] : [creatorId],
  );
  const planVersionId = plan.rows[0]!.id;
  const item = await pool.query<{ id: string }>(
    `INSERT INTO sellable_item
       (creator_id${projectColumn}, slug, plan_version_id, provider, product_ref,
        endpoint_url, display_metadata)
     VALUES ($1, ${projectId ? '$2, $3, $4' : '$2, $3'}, 'stripe', 'seed-product',
       'https://seed.example/api', '{"name":"Seed"}')
     RETURNING id`,
    projectId
      ? [creatorId, projectId, `seed-item${suffix}`, planVersionId]
      : [creatorId, `seed-item${suffix}`, planVersionId],
  );
  const itemId = item.rows[0]!.id;
  const order = await pool.query<{ id: string }>(
    `INSERT INTO commerce_order
       (creator_id${projectColumn}, sellable_item_id, plan_version_id, snapshot,
        payment_status, fulfillment_status)
     VALUES ($1, ${projectId ? '$2, $3, $4' : '$2, $3'}, '{}', 'paid',
       'pending_confirmation')
     RETURNING id`,
    projectId
      ? [creatorId, projectId, itemId, planVersionId]
      : [creatorId, itemId, planVersionId],
  );
  const orderId = order.rows[0]!.id;
  return { creatorId, connectionId, providerConnectionId, itemId, orderId };
}

suite('migrations against rows', () => {
  beforeAll(async () => {
    // A reset, not a truncate: the marker table has to be empty for the earlier
    // migrations to run at all, and the file runs alone (fileParallelism off).
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
  });

  afterAll(async () => {
    await pool.end();
  });

  it('applies the rest of the schema over rows the earlier ones left', async () => {
    await applyMigrations(pool, { until: seededAt });
    const seeded = await seed('', false, true);

    // This is the step that failed on staging: everything after the seed point
    // now runs against tables that already hold rows.
    await applyMigrations(pool);

    const creator = await pool.query<{ display_name: string | null }>(
      'SELECT display_name FROM creator WHERE id = $1',
      [seeded.creatorId],
    );
    expect(creator.rows[0]).toEqual({ display_name: null });

    const connection = await pool.query<{ updated_at: Date }>(
      'SELECT updated_at FROM creator_connection WHERE id = $1',
      [seeded.connectionId],
    );
    expect(connection.rows[0]?.updated_at).toBeInstanceOf(Date);

    // The row is where it was: a migration may add to it, not lose it.
    const counts = await pool.query<{ orders: number }>(
      'SELECT count(*)::int AS orders FROM commerce_order',
    );
    expect(counts.rows[0]?.orders).toBe(1);

    // Keep both the project-service audit type from PR #102 and the integration
    // link type, whichever migration number lands last.
    const constraint = await pool.query<{ definition: string }>(
      `SELECT pg_get_constraintdef(oid) AS definition
       FROM pg_constraint
       WHERE conrelid = 'audit_log'::regclass
         AND conname = 'audit_log_entity_type_check'`,
    );
    expect(constraint.rows[0]?.definition).toContain("'project_service'");
    expect(constraint.rows[0]?.definition).toContain("'integration_link'");
  });

  it('holds provider connections and coupons to tenant and value constraints', async () => {
    const seeded = await seed('-constraints', true, false, true);
    const verification = await pool.query<{
      verification_state: string;
      verified_at: Date | null;
    }>(
      'SELECT verification_state, verified_at FROM provider_connection WHERE id = $1',
      [seeded.providerConnectionId],
    );
    expect(verification.rows[0]).toEqual({
      verification_state: 'pending',
      verified_at: null,
    });
    await pool.query(
      "UPDATE provider_connection SET verification_state = 'pending' WHERE id = $1",
      [seeded.providerConnectionId],
    );
    await expect(
      pool.query(
        "UPDATE provider_connection SET verification_state = 'verified' WHERE id = $1",
        [seeded.providerConnectionId],
      ),
    ).rejects.toThrow();
    await pool.query(
      "UPDATE provider_connection SET verification_state = 'verified', verified_at = now() WHERE id = $1",
      [seeded.providerConnectionId],
    );
    await expect(
      pool.query(
        "UPDATE provider_connection SET provider_account_id = 'acct_changed' WHERE id = $1",
        [seeded.providerConnectionId],
      ),
    ).rejects.toThrow('immutable');

    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const otherCreatorId = other.rows[0]!.id;

    const coupon = await pool.query<{ id: string }>(
      `INSERT INTO coupon
         (creator_id, sellable_item_id, code, normalized_code, discount_type,
          percent, provider_discount_ref)
       VALUES ($1, $2, 'SAVE20', 'SAVE20', 'percent', 20, 'discount_seed')
       RETURNING id`,
      [seeded.creatorId, seeded.itemId],
    );
    const couponId = coupon.rows[0]!.id;
    await pool.query(
      `INSERT INTO coupon_redemption
         (creator_id, coupon_id, order_id, state, discount_minor,
          final_price_minor, expires_at)
       VALUES ($1, $2, $3, 'reserved', 100, 400, now() + interval '1 hour')`,
      [seeded.creatorId, couponId, seeded.orderId],
    );

    const secondCoupon = await pool.query<{ id: string }>(
      `INSERT INTO coupon
         (creator_id, sellable_item_id, code, normalized_code, discount_type,
          percent, provider_discount_ref)
       VALUES ($1, $2, 'SAVE10', 'SAVE10', 'percent', 10, 'discount_second')
       RETURNING id`,
      [seeded.creatorId, seeded.itemId],
    );
    await expect(
      pool.query(
        `INSERT INTO coupon_redemption
           (creator_id, coupon_id, order_id, state, discount_minor,
            final_price_minor, expires_at)
         VALUES ($1, $2, $3, 'reserved', 50, 450, now() + interval '1 hour')`,
        [seeded.creatorId, secondCoupon.rows[0]!.id, seeded.orderId],
      ),
    ).rejects.toThrow();

    await expect(
      pool.query(
        `INSERT INTO coupon
           (creator_id, sellable_item_id, code, normalized_code, discount_type,
            percent, provider_discount_ref)
         VALUES ($1, $2, 'OTHER', 'OTHER', 'percent', 10, 'discount_other')`,
        [otherCreatorId, seeded.itemId],
      ),
    ).rejects.toThrow();

    await pool.query('UPDATE coupon SET reserved_count = 2 WHERE id = $1', [
      couponId,
    ]);
    await expect(
      pool.query('UPDATE coupon SET max_redemptions = 1 WHERE id = $1', [
        couponId,
      ]),
    ).rejects.toThrow();

    await pool.query(
      `INSERT INTO commerce_alert
         (creator_id, order_id, type, created_at, next_attempt_at)
       VALUES ($1, $2, 'payment_amount_mismatch', now(), now())`,
      [seeded.creatorId, seeded.orderId],
    );
  });

  it('refuses a stop point that names no migration', async () => {
    await expect(
      applyMigrations(pool, { until: '9999_never.sql' }),
    ).rejects.toThrow('no migration named 9999_never.sql');
  });

  it('expires an active ticket from 0025 so 0026 can drop its ciphertext', async () => {
    // A fresh schema hides this: 0025's ciphertext check fails the expiry
    // UPDATE before the column is dropped, so the whole migration rolls back
    // and the deploy cannot start. Seed the shape 0025 shipped, then apply the
    // rest of the schema over it.
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
    await applyMigrations(pool, { until: '0025_tickets.sql' });

    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const creatorId = creator.rows[0]!.id;
    const project = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name, state)
       VALUES ($1, 'Default', 'live') RETURNING id`,
      [creatorId],
    );
    const projectId = project.rows[0]!.id;
    const connection = await pool.query<{ id: string }>(
      `INSERT INTO creator_connection
         (creator_id, project_id, endpoint_url, bearer_token_ciphertext)
       VALUES ($1, $2, 'https://creator.example/api', 'ciphertext')
       RETURNING id`,
      [creatorId, projectId],
    );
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
    const item = await pool.query<{ id: string }>(
      `INSERT INTO sellable_item
         (creator_id, project_id, slug, plan_version_id, provider, product_ref,
          endpoint_url, creator_connection_id, display_metadata, published_at)
       VALUES ($1, $2, 'seeded-item', $3, 'stripe', 'product-1',
         'https://creator.example/api', $4, '{"name":"Seed"}'::jsonb, now())
       RETURNING id`,
      [creatorId, projectId, planVersionId, connection.rows[0]!.id],
    );
    const order = await pool.query<{ id: string }>(
      `INSERT INTO commerce_order
         (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
          payment_status, fulfillment_status, reservation_id,
          reservation_expires_at, source, attestor_id, attested_at, created_at,
          updated_at)
       VALUES ($1, $2, $3, $4, '{}', 'paid', 'awaiting_reservation', 'res-1',
         now() + interval '40 days', 'off_platform', $5, now(), now(), now())
       RETURNING id`,
      [creatorId, projectId, item.rows[0]!.id, planVersionId, creatorId],
    );
    const ticket = await pool.query<{ id: string }>(
      `INSERT INTO ticket
         (creator_id, project_id, sellable_item_id, order_id, token_hash,
          token_ciphertext, mint_idempotency_key_hash, state, attestor_id,
          amount_minor, currency, reservation_id, reservation_expires_at,
          created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'ciphertext', $6, 'active', $7, 500, 'USD',
         'res-1', now() + interval '40 days', now(),
         now() + interval '30 days')
       RETURNING id`,
      [
        creatorId,
        projectId,
        item.rows[0]!.id,
        order.rows[0]!.id,
        'a'.repeat(64),
        'b'.repeat(64),
        creatorId,
      ],
    );

    await applyMigrations(pool);

    const migrated = await pool.query<{
      state: string;
      token_hash: string | null;
      token_nonce: string | null;
    }>('SELECT state, token_hash, token_nonce FROM ticket WHERE id = $1', [
      ticket.rows[0]!.id,
    ]);
    expect(migrated.rows[0]).toEqual({
      state: 'expired',
      token_hash: null,
      token_nonce: null,
    });
    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'ticket'`,
    );
    const names = columns.rows.map((row) => row.column_name);
    expect(names).toContain('token_nonce');
    expect(names).not.toContain('token_ciphertext');
  });

  it('adds the checkout URL check to plans that already hold a URL', async () => {
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
    await applyMigrations(pool, { until: '0033_plan_checkout_url.sql' });

    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const creatorId = creator.rows[0]!.id;
    const project = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name, state)
       VALUES ($1, 'Default', 'live') RETURNING id`,
      [creatorId],
    );
    const projectId = project.rows[0]!.id;
    const seeded = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
         (creator_id, project_id, version, name, price_minor, currency, quota,
          quota_unit, validity_seconds, operation_costs, checkout_url)
       VALUES ($1, $2, 1, 'seeded', 500, 'USD', 100, 'credits', 86400, '{}',
         'https://creator.example/plan-pay')
       RETURNING id`,
      [creatorId, projectId],
    );

    // 0034 runs over a table that already holds a Plan with a checkout URL.
    await applyMigrations(pool);

    const kept = await pool.query<{ checkout_url: string }>(
      'SELECT checkout_url FROM plan_version WHERE id = $1',
      [seeded.rows[0]!.id],
    );
    expect(kept.rows[0]?.checkout_url).toBe('https://creator.example/plan-pay');

    const insertPlan = (name: string, checkoutUrl: string) =>
      pool.query(
        `INSERT INTO plan_version
           (creator_id, project_id, version, name, price_minor, currency,
            quota, quota_unit, validity_seconds, operation_costs, checkout_url)
         VALUES ($1, $2, 1, $3, 500, 'USD', 100, 'credits', 86400, '{}', $4)`,
        [creatorId, projectId, name, checkoutUrl],
      );

    await expect(
      insertPlan('credentialed', 'https://user:pass@creator.example/plan-pay'),
    ).rejects.toThrow('plan_version_checkout_url_check');

    await insertPlan('clean', 'https://creator.example/other-plan-pay');
  });

  it('backfills each project from its newest non-null plan checkout URL', async () => {
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
    await applyMigrations(pool, { until: '0041_service_plan.sql' });

    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const creatorId = creator.rows[0]!.id;
    const projects = await pool.query<{ id: string; name: string }>(
      `INSERT INTO project (creator_id, name, state)
       VALUES ($1, 'Latest', 'live'), ($1, 'Tie', 'live'), ($1, 'Empty', 'live')
       RETURNING id, name`,
      [creatorId],
    );
    const latestId = projects.rows.find((row) => row.name === 'Latest')!.id;
    const tieId = projects.rows.find((row) => row.name === 'Tie')!.id;

    const insertVersion = (
      projectId: string,
      name: string,
      version: number,
      checkoutUrl: string | null,
      createdAt: string,
    ) =>
      pool.query(
        `INSERT INTO plan_version
           (creator_id, project_id, version, name, price_minor, currency,
            quota, quota_unit, validity_seconds, operation_costs, checkout_url,
            created_at)
         VALUES ($1, $2, $3, $4, 500, 'USD', 100, 'credits', 86400, '{}',
           $5, $6)`,
        [creatorId, projectId, version, name, checkoutUrl, createdAt],
      );

    await insertVersion(
      latestId,
      'starter',
      1,
      'https://creator.example/old',
      '2026-01-01T00:00:00Z',
    );
    await insertVersion(
      latestId,
      'starter',
      2,
      'https://creator.example/new',
      '2026-01-02T00:00:00Z',
    );
    await insertVersion(latestId, 'starter', 3, null, '2026-01-03T00:00:00Z');
    await insertVersion(
      tieId,
      'same-time',
      1,
      'https://creator.example/v1',
      '2026-01-01T00:00:00Z',
    );
    await insertVersion(
      tieId,
      'same-time',
      2,
      'https://creator.example/v2',
      '2026-01-01T00:00:00Z',
    );

    await applyMigrations(pool, { until: '0042_project_checkout_url.sql' });

    const backfilled = await pool.query<{
      name: string;
      checkout_url: string | null;
    }>(
      `SELECT name, checkout_url FROM project
       WHERE creator_id = $1 ORDER BY name`,
      [creatorId],
    );
    expect(backfilled.rows).toEqual([
      { name: 'Empty', checkout_url: null },
      { name: 'Latest', checkout_url: 'https://creator.example/new' },
      { name: 'Tie', checkout_url: 'https://creator.example/v2' },
    ]);

    for (const bad of [
      'http://creator.example/checkout',
      'https://user:pass@creator.example/checkout',
    ]) {
      await expect(
        pool.query('UPDATE project SET checkout_url = $2 WHERE id = $1', [
          latestId,
          bad,
        ]),
      ).rejects.toThrow('project_checkout_url_check');
    }

    await applyMigrations(pool);

    const configs = await pool.query<{
      name: string;
      live: Record<string, unknown>;
    }>(
      `SELECT name, config->'live' AS live FROM project
       WHERE creator_id = $1 ORDER BY name`,
      [creatorId],
    );
    const empty = {
      service_url: null,
      payment_path: null,
      checkout_url: null,
      params: {},
    };
    expect(configs.rows).toEqual([
      { name: 'Empty', live: empty },
      {
        name: 'Latest',
        live: {
          ...empty,
          payment_path: 'provider_checkout',
          checkout_url: 'https://creator.example/new',
        },
      },
      {
        name: 'Tie',
        live: {
          ...empty,
          payment_path: 'provider_checkout',
          checkout_url: 'https://creator.example/v2',
        },
      },
    ]);

    const legacy = await pool.query<{ checkout_url: string | null }>(
      `SELECT checkout_url FROM plan_version
       WHERE creator_id = $1 AND project_id = $2 ORDER BY version`,
      [creatorId, latestId],
    );
    expect(legacy.rows.map((row) => row.checkout_url)).toEqual([
      'https://creator.example/old',
      'https://creator.example/new',
      null,
    ]);
  });

  it('backfills project status, live config paths, offer stages and order modes', async () => {
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
    await applyMigrations(pool, { until: '0043_paid_order_actuals.sql' });

    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const creatorId = creator.rows[0]!.id;
    const projects = await pool.query<{
      id: string;
      name: string;
    }>(
      `INSERT INTO project
         (creator_id, name, environment, state, made_live_at, checkout_url)
       VALUES
         ($1, 'LiveCheckout', 'live', 'live', now(),
           'https://creator.example/checkout'),
         ($1, 'Archived', 'sandbox', 'archived', null, null),
         ($1, 'LiveNoPath', 'live', 'live', now(), null)
       RETURNING id, name`,
      [creatorId],
    );
    const byName = (name: string) =>
      projects.rows.find((row) => row.name === name)!.id;
    const liveCheckoutId = byName('LiveCheckout');
    const archivedId = byName('Archived');

    const connection = await pool.query<{ id: string }>(
      `INSERT INTO creator_connection
         (creator_id, project_id, endpoint_url, bearer_token_ciphertext)
       VALUES ($1, $2, 'https://creator.example/api', 'ciphertext')
       RETURNING id`,
      [creatorId, liveCheckoutId],
    );
    const plan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
         (creator_id, project_id, version, name, price_minor, currency, quota,
          quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400, '{}')
       RETURNING id`,
      [creatorId, liveCheckoutId],
    );
    const planVersionId = plan.rows[0]!.id;
    const insertItem = (slug: string, publishedAt: string | null) =>
      pool.query<{ id: string }>(
        `INSERT INTO sellable_item
           (creator_id, project_id, slug, plan_version_id, provider,
            product_ref, endpoint_url, creator_connection_id,
            display_metadata, published_at)
         VALUES ($1, $2, $3, $4, 'stripe', 'product-1',
           'https://creator.example/api', $5, '{"name":"Seed"}'::jsonb, $6)
         RETURNING id`,
        [
          creatorId,
          liveCheckoutId,
          slug,
          planVersionId,
          connection.rows[0]!.id,
          publishedAt,
        ],
      );
    const publishedItem = await insertItem('published-item', '2026-01-01Z');
    const draftItem = await insertItem('draft-item', null);

    const insertOrder = (itemId: string, source: string) =>
      pool.query<{ id: string }>(
        `INSERT INTO commerce_order
           (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
            payment_status, fulfillment_status, source)
         VALUES ($1, $2, $3, $4, '{}', 'paid', 'fulfilled', $5)
         RETURNING id`,
        [creatorId, liveCheckoutId, itemId, planVersionId, source],
      );
    const claimOrder = await insertOrder(
      publishedItem.rows[0]!.id,
      'off_platform',
    );
    const ticketOrder = await insertOrder(
      draftItem.rows[0]!.id,
      'platform_checkout',
    );

    const claim = await pool.query<{ id: string }>(
      `INSERT INTO claim_code
         (creator_id, order_id, code_hash, code_ciphertext, created_at)
       VALUES ($1, $2, $3, 'cipher', now()) RETURNING id`,
      [creatorId, claimOrder.rows[0]!.id, 'c'.repeat(64)],
    );
    const ticket = await pool.query<{ id: string }>(
      `INSERT INTO ticket
         (creator_id, project_id, sellable_item_id, order_id, token_hash,
          token_nonce, mint_idempotency_key_hash, state, attestor_id,
          amount_minor, currency, reservation_id, reservation_expires_at,
          created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, 500, 'USD',
         'res-1', now() + interval '40 days', now(),
         now() + interval '30 days')
       RETURNING id`,
      [
        creatorId,
        liveCheckoutId,
        draftItem.rows[0]!.id,
        ticketOrder.rows[0]!.id,
        'a'.repeat(64),
        'n'.repeat(32),
        'b'.repeat(64),
        creatorId,
      ],
    );

    await applyMigrations(pool);

    const migratedProjects = await pool.query<{
      name: string;
      status: string;
      config: {
        sandbox: Record<string, unknown>;
        live: Record<string, unknown>;
      };
    }>(
      `SELECT name, status, config FROM project
       WHERE creator_id = $1 ORDER BY name`,
      [creatorId],
    );
    const empty = {
      service_url: null,
      payment_path: null,
      checkout_url: null,
      params: {},
    };
    expect(migratedProjects.rows).toEqual([
      {
        name: 'Archived',
        status: 'archived',
        config: { sandbox: empty, live: empty },
      },
      {
        name: 'LiveCheckout',
        status: 'live',
        config: {
          sandbox: empty,
          live: {
            ...empty,
            payment_path: 'provider_checkout',
            checkout_url: 'https://creator.example/checkout',
          },
        },
      },
      {
        name: 'LiveNoPath',
        status: 'live',
        config: { sandbox: empty, live: empty },
      },
    ]);

    const migratedItems = await pool.query<{ slug: string; stage: string }>(
      `SELECT slug, stage FROM sellable_item
       WHERE creator_id = $1 ORDER BY slug`,
      [creatorId],
    );
    expect(migratedItems.rows).toEqual([
      { slug: 'draft-item', stage: 'draft' },
      { slug: 'published-item', stage: 'published' },
    ]);

    const migratedOrders = await pool.query<{
      id: string;
      source: string;
      mode: string;
    }>(
      `SELECT id, source, mode FROM commerce_order
       WHERE creator_id = $1 ORDER BY source`,
      [creatorId],
    );
    expect(migratedOrders.rows).toEqual([
      {
        id: claimOrder.rows[0]!.id,
        source: 'direct_sale',
        mode: 'live',
      },
      {
        id: ticketOrder.rows[0]!.id,
        source: 'platform_checkout',
        mode: 'live',
      },
    ]);

    const migratedClaim = await pool.query<{ mode: string }>(
      'SELECT mode FROM claim_code WHERE id = $1',
      [claim.rows[0]!.id],
    );
    expect(migratedClaim.rows[0]?.mode).toBe('live');
    const migratedTicket = await pool.query<{ mode: string }>(
      'SELECT mode FROM ticket WHERE id = $1',
      [ticket.rows[0]!.id],
    );
    expect(migratedTicket.rows[0]?.mode).toBe('live');

    expect(archivedId).toBeTruthy();
  });

  it('collapses project environment and stage into one status', async () => {
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
    await applyMigrations(pool, {
      until: '0047_ticket_drop_reservations.sql',
    });

    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const creatorId = creator.rows[0]!.id;
    const liveAt = '2026-01-01T00:00:00Z';
    await pool.query(
      `INSERT INTO project
         (creator_id, name, environment, stage, made_live_at)
       VALUES
         ($1, 'PublishedSandbox', 'sandbox', 'published', null),
         ($1, 'PublishedLive', 'live', 'published', $2),
         ($1, 'DraftLive', 'live', 'draft', null),
         ($1, 'ArchivedSandbox', 'sandbox', 'archived', null),
         ($1, 'ArchivedLive', 'live', 'archived', $2)`,
      [creatorId, liveAt],
    );

    await applyMigrations(pool);

    const rows = await pool.query<{
      name: string;
      status: string;
      made_live_at: Date | null;
    }>(
      `SELECT name, status, made_live_at FROM project
       WHERE creator_id = $1 ORDER BY name`,
      [creatorId],
    );
    expect(rows.rows).toEqual([
      {
        name: 'ArchivedLive',
        status: 'archived',
        made_live_at: new Date(liveAt),
      },
      { name: 'ArchivedSandbox', status: 'archived', made_live_at: null },
      { name: 'DraftLive', status: 'sandbox', made_live_at: null },
      { name: 'PublishedLive', status: 'live', made_live_at: new Date(liveAt) },
      { name: 'PublishedSandbox', status: 'sandbox', made_live_at: null },
    ]);
    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'project'`,
    );
    expect(columns.rows.map((row) => row.column_name)).not.toContain(
      'environment',
    );
    expect(columns.rows.map((row) => row.column_name)).not.toContain('stage');
  });

  it('migrates service plans, service paths, offer links and buyer snapshots', async () => {
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
    await applyMigrations(pool, { until: '0044_project_stage_and_modes.sql' });

    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const creatorId = creator.rows[0]!.id;
    const launchGraceEndsAt = new Date('2026-03-01T00:00:00Z');
    await pool.query(
      `INSERT INTO creator_service_plan
         (creator_id, paddle_subscription_id, paddle_customer_id, status,
          paid_live_slots, pending_live_slots, current_period_end,
          grace_ends_at, last_event_at, last_event_id, launch_grace_ends_at,
          launch_grace_notified_at, launch_grace_closed_at)
       VALUES ($1, 'sub_old', 'ctm_old', 'past_due', 5, 2,
         '2026-02-15T00:00:00Z', '2026-02-08T00:00:00Z',
         '2026-02-01T00:00:00Z', 'evt_old', $2,
         '2026-01-02T00:00:00Z', '2026-01-03T00:00:00Z')`,
      [creatorId, launchGraceEndsAt],
    );
    const project = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name, environment, stage, made_live_at)
       VALUES ($1, 'Default', 'live', 'published', '2026-01-01T00:00:00Z')
       RETURNING id`,
      [creatorId],
    );
    const projectId = project.rows[0]!.id;
    const plan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
         (creator_id, project_id, version, name, price_minor, currency, quota,
          quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400, '{}')
       RETURNING id`,
      [creatorId, projectId],
    );
    const planVersionId = plan.rows[0]!.id;

    const insertService = (
      name: string,
      serviceUrl: string,
      createdAt: string,
    ) =>
      pool.query<{ id: string }>(
        `INSERT INTO project_service
           (creator_id, project_id, name, service_url, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $5) RETURNING id`,
        [creatorId, projectId, name, serviceUrl, createdAt],
      );
    const oldestChat = await insertService(
      'Chat',
      'https://creator.example/api/chat/',
      '2026-01-01T00:00:00Z',
    );
    const duplicateChat = await insertService(
      'Chat duplicate',
      'https://creator.example/api/chat',
      '2026-01-02T00:00:00Z',
    );
    const root = await insertService(
      'Root',
      'https://creator.example',
      '2026-01-03T00:00:00Z',
    );
    const query = await insertService(
      'Query',
      'https://creator.example/api/query/?x=1',
      '2026-01-04T00:00:00Z',
    );
    const dot = await insertService(
      'Dot',
      'https://creator.example/a/../dot/',
      '2026-01-04T12:00:00Z',
    );
    await insertService(
      'Dot duplicate',
      'https://creator.example/dot',
      '2026-01-04T18:00:00Z',
    );
    const selfDot = await insertService(
      'Self dot',
      'https://creator.example/x/./y?z=1',
      '2026-01-04T20:00:00Z',
    );
    await insertService(
      'Imported service',
      'https://creator.example/existing-import',
      '2026-01-05T00:00:00Z',
    );

    const insertItem = (
      slug: string,
      serviceUrl: string | null,
      stage: string,
      createdAt: string,
    ) =>
      pool.query<{ id: string }>(
        `INSERT INTO sellable_item
           (creator_id, project_id, slug, plan_version_id, provider,
            product_ref, endpoint_url, display_metadata, stage, service_url,
            created_at)
         VALUES ($1, $2, $3, $4, 'stripe', 'product-1',
           'https://creator.example/api', '{"name":"Seed"}'::jsonb, $5, $6,
           $7)
         RETURNING id`,
        [
          creatorId,
          projectId,
          slug,
          planVersionId,
          stage,
          serviceUrl,
          createdAt,
        ],
      );
    const chatItem = await insertItem(
      'chat',
      'https://creator.example/api/chat/',
      'published',
      '2026-01-06T00:00:00Z',
    );
    await insertItem(
      'query',
      'https://creator.example/api/query?x=1',
      'published',
      '2026-01-07T00:00:00Z',
    );
    const importedItem = await insertItem(
      'imported',
      'https://creator.example/new/thing/',
      'draft',
      '2026-01-08T00:00:00Z',
    );
    const importedItemTwo = await insertItem(
      'imported-two',
      'https://creator.example/new/thing',
      'published',
      '2026-01-09T00:00:00Z',
    );
    const nullItem = await insertItem(
      'no-url',
      null,
      'published',
      '2026-01-10T00:00:00Z',
    );
    const archivedItem = await insertItem(
      'archived-only',
      'https://creator.example/archived-only',
      'archived',
      '2026-01-11T00:00:00Z',
    );
    const archivedMatchedItem = await insertItem(
      'archived-chat',
      'https://creator.example/api/chat',
      'archived',
      '2026-01-12T00:00:00Z',
    );
    await insertItem(
      'dot',
      'https://creator.example/a/../dot/',
      'published',
      '2026-01-13T00:00:00Z',
    );
    await insertItem(
      'self-dot',
      'https://creator.example/x/./y?z=1',
      'published',
      '2026-01-14T00:00:00Z',
    );

    const insertOrder = (itemId: string, snapshot: Record<string, unknown>) =>
      pool.query<{ id: string }>(
        `INSERT INTO commerce_order
           (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
            payment_status, fulfillment_status, source)
         VALUES ($1, $2, $3, $4, $5, 'paid', 'fulfilled', 'direct_sale')
         RETURNING id`,
        [creatorId, projectId, itemId, planVersionId, JSON.stringify(snapshot)],
      );
    const chatOrder = await insertOrder(chatItem.rows[0]!.id, {
      serviceUrl: 'https://creator.example/project-mode',
    });
    const nullOrder = await insertOrder(nullItem.rows[0]!.id, {
      serviceUrl: 'https://creator.example/project-mode',
      offerServiceUrl: 'https://existing.example/keep',
    });
    const importedOrder = await insertOrder(importedItem.rows[0]!.id, {});

    await applyMigrations(pool);

    const storedPlan = await pool.query(
      `SELECT status, tier, studio_extra_blocks, pending_tier,
              pending_studio_extra_blocks, pending_effective_at,
              paddle_subscription_id, paddle_customer_id,
              current_period_start, current_period_end, grace_ends_at,
              last_event_at, last_event_id, launch_grace_ends_at,
              launch_grace_notified_at, launch_grace_closed_at
       FROM creator_service_plan WHERE creator_id = $1`,
      [creatorId],
    );
    expect(storedPlan.rows[0]).toEqual({
      status: 'active',
      tier: 'free',
      studio_extra_blocks: 0,
      pending_tier: null,
      pending_studio_extra_blocks: null,
      pending_effective_at: null,
      paddle_subscription_id: null,
      paddle_customer_id: null,
      current_period_start: null,
      current_period_end: null,
      grace_ends_at: null,
      last_event_at: null,
      last_event_id: null,
      launch_grace_ends_at: launchGraceEndsAt,
      launch_grace_notified_at: new Date('2026-01-02T00:00:00Z'),
      launch_grace_closed_at: new Date('2026-01-03T00:00:00Z'),
    });

    const services = await pool.query<{
      id: string;
      name: string;
      path: string;
      normalized_path: string;
    }>(
      `SELECT id, name, path, normalized_path FROM project_service
       WHERE creator_id = $1 ORDER BY created_at, id`,
      [creatorId],
    );
    expect(services.rows).toEqual([
      {
        id: oldestChat.rows[0]!.id,
        name: 'Chat',
        path: '/api/chat/',
        normalized_path: '/api/chat',
      },
      {
        id: root.rows[0]!.id,
        name: 'Root',
        path: '/',
        normalized_path: '/',
      },
      {
        id: query.rows[0]!.id,
        name: 'Query',
        path: '/api/query/?x=1',
        normalized_path: '/api/query?x=1',
      },
      {
        id: dot.rows[0]!.id,
        name: 'Dot',
        path: '/a/../dot/',
        normalized_path: '/dot',
      },
      {
        id: selfDot.rows[0]!.id,
        name: 'Self dot',
        path: '/x/./y?z=1',
        normalized_path: '/x/y?z=1',
      },
      expect.objectContaining({
        name: 'Imported service',
        path: '/existing-import',
        normalized_path: '/existing-import',
      }),
      expect.objectContaining({
        name: 'Imported service 2',
        path: '/new/thing/',
        normalized_path: '/new/thing',
      }),
    ]);
    expect(
      services.rows.some((row) => row.id === duplicateChat.rows[0]!.id),
    ).toBe(false);
    const importedServiceId = services.rows.find(
      (row) => row.name === 'Imported service 2',
    )!.id;

    const items = await pool.query<{
      slug: string;
      service_id: string | null;
    }>(
      `SELECT slug, service_id FROM sellable_item
       WHERE creator_id = $1 ORDER BY slug`,
      [creatorId],
    );
    expect(items.rows).toEqual([
      { slug: 'archived-chat', service_id: oldestChat.rows[0]!.id },
      { slug: 'archived-only', service_id: null },
      { slug: 'chat', service_id: oldestChat.rows[0]!.id },
      { slug: 'dot', service_id: dot.rows[0]!.id },
      { slug: 'imported', service_id: importedServiceId },
      { slug: 'imported-two', service_id: importedServiceId },
      { slug: 'no-url', service_id: null },
      { slug: 'query', service_id: query.rows[0]!.id },
      { slug: 'self-dot', service_id: selfDot.rows[0]!.id },
    ]);

    const orders = await pool.query<{
      id: string;
      snapshot: Record<string, unknown>;
    }>(
      `SELECT id, snapshot FROM commerce_order
       WHERE creator_id = $1 ORDER BY created_at, id`,
      [creatorId],
    );
    const byOrderId = new Map(orders.rows.map((row) => [row.id, row.snapshot]));
    expect(byOrderId.get(chatOrder.rows[0]!.id)).toMatchObject({
      serviceUrl: 'https://creator.example/project-mode',
      offerServiceUrl: 'https://creator.example/api/chat/',
    });
    expect(byOrderId.get(nullOrder.rows[0]!.id)).toEqual({
      serviceUrl: 'https://creator.example/project-mode',
      offerServiceUrl: 'https://existing.example/keep',
    });
    expect(byOrderId.get(importedOrder.rows[0]!.id)).toMatchObject({
      offerServiceUrl: 'https://creator.example/new/thing/',
    });

    const dropped = await pool.query<{
      table_name: string;
      column_name: string;
    }>(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name IN ('sellable_item', 'project_service')
         AND column_name = 'service_url'`,
    );
    expect(dropped.rows).toEqual([]);

    await expect(
      pool.query(
        `INSERT INTO project_service
           (creator_id, project_id, name, path, normalized_path)
         VALUES ($1, $2, 'Duplicate', '/api/chat', '/api/chat')`,
        [creatorId, projectId],
      ),
    ).rejects.toThrow('project_service_project_normalized_path_key');

    expect(archivedItem.rows[0]!.id).toBeTruthy();
    expect(archivedMatchedItem.rows[0]!.id).toBeTruthy();
    expect(importedItemTwo.rows[0]!.id).toBeTruthy();
  });

  it('backfills the 30-minute payment window on existing platform checkouts', async () => {
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
    await applyMigrations(pool, {
      until: '0045_service_plan_tiers_and_service_paths.sql',
    });

    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const creatorId = creator.rows[0]!.id;
    const project = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name, environment)
       VALUES ($1, 'Default', 'live') RETURNING id`,
      [creatorId],
    );
    const projectId = project.rows[0]!.id;
    const plan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
         (creator_id, project_id, version, name, price_minor, currency, quota,
          quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400, '{}')
       RETURNING id`,
      [creatorId, projectId],
    );
    const planVersionId = plan.rows[0]!.id;
    const item = await pool.query<{ id: string }>(
      `INSERT INTO sellable_item
         (creator_id, project_id, slug, plan_version_id, provider, product_ref,
          endpoint_url, display_metadata)
       VALUES ($1, $2, 'seeded-item', $3, 'stripe', 'product-1',
         'https://creator.example/api', '{"name":"Seed"}'::jsonb)
       RETURNING id`,
      [creatorId, projectId, planVersionId],
    );
    const itemId = item.rows[0]!.id;
    const insertOrder = (
      source: string,
      paymentStatus: string,
      fulfillmentStatus: string,
      createdAt: string,
    ) =>
      pool.query<{ id: string }>(
        `INSERT INTO commerce_order
           (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
            payment_status, fulfillment_status, source, created_at, updated_at)
         VALUES ($1, $2, $3, $4, '{}', $5, $6, $7, $8, $8)
         RETURNING id`,
        [
          creatorId,
          projectId,
          itemId,
          planVersionId,
          paymentStatus,
          fulfillmentStatus,
          source,
          createdAt,
        ],
      );
    const unpaidPlatform = await insertOrder(
      'platform_checkout',
      'pending',
      'awaiting_payment',
      '2026-01-01T12:00:00Z',
    );
    const paidPlatform = await insertOrder(
      'platform_checkout',
      'paid',
      'fulfilled',
      '2026-01-02T12:00:00Z',
    );
    const directSale = await insertOrder(
      'direct_sale',
      'paid',
      'fulfilled',
      '2026-01-03T12:00:00Z',
    );

    await applyMigrations(pool);

    const orders = await pool.query<{
      id: string;
      payment_due_at: Date | null;
    }>(
      `SELECT id, payment_due_at FROM commerce_order
       WHERE creator_id = $1`,
      [creatorId],
    );
    const dueAt = new Map(
      orders.rows.map((row) => [row.id, row.payment_due_at]),
    );
    expect(dueAt.get(unpaidPlatform.rows[0]!.id)).toEqual(
      new Date('2026-01-01T12:30:00Z'),
    );
    expect(dueAt.get(paidPlatform.rows[0]!.id)).toEqual(
      new Date('2026-01-02T12:30:00Z'),
    );
    expect(dueAt.get(directSale.rows[0]!.id)).toBeNull();

    await pool.query(
      `UPDATE commerce_order SET fulfillment_status = 'expired' WHERE id = $1`,
      [unpaidPlatform.rows[0]!.id],
    );
    await expect(
      pool.query(
        `UPDATE commerce_order SET fulfillment_status = 'not_a_status'
         WHERE id = $1`,
        [unpaidPlatform.rows[0]!.id],
      ),
    ).rejects.toThrow('commerce_order_fulfillment_status_check');
  });

  it('moves old offer presentation into offer and project marketplace fields', async () => {
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
    await applyMigrations(pool, {
      until: '0050_remove_payment_provider_fields.sql',
    });

    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const creatorId = creator.rows[0]!.id;
    const insertProject = async (name: string) =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO project (creator_id, name, status, made_live_at)
           VALUES ($1, $2, 'live', now()) RETURNING id`,
          [creatorId, name],
        )
      ).rows[0]!.id;
    const projectOne = await insertProject('One');
    const projectTwo = await insertProject('Two');
    const insertPlan = async (projectId: string, name: string) =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO plan_version
             (creator_id, project_id, version, name, price_minor, currency,
              quota, quota_unit, validity_seconds, operation_costs)
           VALUES ($1, $2, 1, $3, 500, 'USD', 100, 'credits', 86400, '{}')
           RETURNING id`,
          [creatorId, projectId, name],
        )
      ).rows[0]!.id;
    const planOne = await insertPlan(projectOne, 'one');
    const planTwo = await insertPlan(projectTwo, 'two');
    const insertItem = (
      projectId: string,
      planVersionId: string,
      slug: string,
      presentation: Record<string, unknown>,
      createdAt: string,
    ) =>
      pool.query(
        `INSERT INTO sellable_item
           (creator_id, project_id, slug, plan_version_id, provider,
            product_ref, endpoint_url, display_metadata, presentation,
            created_at)
         VALUES ($1, $2, $3, $4, 'stripe', 'product-1',
           'https://seed.example/api', '{"name":"Seed"}'::jsonb, $5::jsonb, $6)`,
        [
          creatorId,
          projectId,
          slug,
          planVersionId,
          JSON.stringify(presentation),
          createdAt,
        ],
      );
    const gallery = [
      'https://img.example/one.png',
      'https://img.example/two.png',
      'https://img.example/three.png',
      'https://img.example/four.png',
      'https://img.example/five.png',
    ];
    await insertItem(
      projectOne,
      planOne,
      'hero-and-icon',
      {
        layout: 'poster',
        hero_url: '  https://img.example/hero-one.png ',
        icon_url: ' https://img.example/icon-one.png ',
        gallery_urls: gallery,
      },
      '2026-01-01T00:00:00Z',
    );
    await insertItem(
      projectOne,
      planOne,
      'icon-only',
      {
        layout: 'classic',
        hero_url: '   ',
        icon_url: 'https://img.example/icon-two.png',
        gallery_urls: [],
      },
      '2026-01-02T00:00:00Z',
    );
    await insertItem(
      projectOne,
      planOne,
      'empty',
      { layout: 'split', hero_url: '', icon_url: '  ' },
      '2026-01-03T00:00:00Z',
    );
    await insertItem(
      projectTwo,
      planTwo,
      'hero-only',
      {
        layout: 'classic',
        hero_url: 'https://img.example/hero-b.png',
        icon_url: '',
        gallery_urls: ['https://img.example/gallery-b.png'],
      },
      '2026-01-01T00:00:00Z',
    );

    await applyMigrations(pool);

    const itemColumns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'sellable_item'`,
    );
    const itemColumnNames = itemColumns.rows.map((row) => row.column_name);
    expect(itemColumnNames).toEqual(
      expect.arrayContaining(['cover_url', 'video_url', 'gallery_urls']),
    );
    expect(itemColumnNames).not.toContain('presentation');

    const items = await pool.query<{
      slug: string;
      cover_url: string | null;
      video_url: string | null;
      gallery_urls: string[];
    }>(
      `SELECT slug, cover_url, video_url, gallery_urls FROM sellable_item
       WHERE creator_id = $1 ORDER BY slug`,
      [creatorId],
    );
    expect(
      items.rows.map((row) => ({
        slug: row.slug,
        cover: row.cover_url,
        video: row.video_url,
        gallery: row.gallery_urls,
      })),
    ).toEqual([
      {
        slug: 'empty',
        cover: null,
        video: null,
        gallery: [],
      },
      {
        slug: 'hero-and-icon',
        cover: 'https://img.example/hero-one.png',
        video: null,
        gallery,
      },
      {
        slug: 'hero-only',
        cover: 'https://img.example/hero-b.png',
        video: null,
        gallery: ['https://img.example/gallery-b.png'],
      },
      {
        slug: 'icon-only',
        cover: 'https://img.example/icon-two.png',
        video: null,
        gallery: [],
      },
    ]);

    const projects = await pool.query<{
      id: string;
      public_id: string;
      theme: string;
      accent: string;
      mark_url: string | null;
      cover_url: string | null;
      intro_video_url: string | null;
    }>(
      `SELECT id, public_id, theme, accent, mark_url, cover_url,
              intro_video_url
       FROM project WHERE id = ANY($1::uuid[]) ORDER BY name`,
      [[projectOne, projectTwo]],
    );
    expect(projects.rows).toHaveLength(2);
    for (const row of projects.rows)
      expect(row.public_id).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(projects.rows[0]!.public_id).not.toBe(projects.rows[1]!.public_id);
    expect(
      projects.rows.map((row) => ({
        name: row.id === projectOne ? 'One' : 'Two',
        theme: row.theme,
        accent: row.accent,
        mark: row.mark_url,
        cover: row.cover_url,
        intro: row.intro_video_url,
      })),
    ).toEqual([
      {
        name: 'One',
        theme: 'slip',
        accent: 'rust',
        mark: null,
        cover: 'https://img.example/icon-one.png',
        intro: null,
      },
      {
        name: 'Two',
        theme: 'slip',
        accent: 'rust',
        mark: null,
        cover: null,
        intro: null,
      },
    ]);

    const fresh = await pool.query<{
      public_id: string;
      theme: string;
      accent: string;
    }>(
      `INSERT INTO project (creator_id, name)
       VALUES ($1, 'Fresh') RETURNING public_id, theme, accent`,
      [creatorId],
    );
    expect(fresh.rows[0]!.public_id).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(fresh.rows[0]!.public_id).not.toBe(projects.rows[0]!.public_id);
    expect(fresh.rows[0]!.theme).toBe('slip');
    expect(fresh.rows[0]!.accent).toBe('rust');

    await expect(
      pool.query(`UPDATE project SET theme = 'exhibit' WHERE id = $1`, [
        projectOne,
      ]),
    ).rejects.toThrow();
    await pool.query(
      `UPDATE project SET theme = 'exhibit', accent = 'sky' WHERE id = $1`,
      [projectOne],
    );
    await expect(
      pool.query(`UPDATE project SET accent = 'rust' WHERE id = $1`, [
        projectOne,
      ]),
    ).rejects.toThrow();
    await expect(
      pool.query(`UPDATE project SET theme = 'grid' WHERE id = $1`, [
        projectOne,
      ]),
    ).rejects.toThrow();

    const tooLong = `https://img.example/${'a'.repeat(2000)}`;
    for (const column of ['mark_url', 'cover_url', 'intro_video_url'])
      await expect(
        pool.query(`UPDATE project SET ${column} = $2 WHERE id = $1`, [
          projectOne,
          tooLong,
        ]),
      ).rejects.toThrow();
    const item = await pool.query<{ id: string }>(
      `SELECT id FROM sellable_item WHERE slug = 'hero-only'`,
    );
    const itemId = item.rows[0]!.id;
    for (const column of ['cover_url', 'video_url'])
      await expect(
        pool.query(`UPDATE sellable_item SET ${column} = $2 WHERE id = $1`, [
          itemId,
          tooLong,
        ]),
      ).rejects.toThrow();
    await expect(
      pool.query(
        `UPDATE sellable_item SET gallery_urls = $2::jsonb WHERE id = $1`,
        [itemId, JSON.stringify([tooLong])],
      ),
    ).rejects.toThrow();
  });

  it('accepts six themes, accents and toggle columns in migration 0052', async () => {
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
    await applyMigrations(pool, {
      until: '0051_marketplace_storefront.sql',
    });

    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const creatorId = creator.rows[0]!.id;
    const project = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name, status, made_live_at)
       VALUES ($1, 'Themes', 'live', now()) RETURNING id`,
      [creatorId],
    );
    const projectId = project.rows[0]!.id;
    const plan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
         (creator_id, project_id, version, name, price_minor, currency,
          quota, quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400, '{}')
       RETURNING id`,
      [creatorId, projectId],
    );
    const item = await pool.query<{ id: string }>(
      `INSERT INTO sellable_item
         (creator_id, project_id, slug, plan_version_id, provider,
          product_ref, endpoint_url, display_metadata)
       VALUES ($1, $2, 'starter', $3, 'stripe', 'product-1',
         'https://seed.example/api', '{"name":"Starter"}'::jsonb)
       RETURNING id`,
      [creatorId, projectId, plan.rows[0]!.id],
    );

    await applyMigrations(pool);

    const columns = await pool.query<{
      table_name: string;
      column_name: string;
    }>(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'public'
         AND ((table_name = 'project' AND column_name IN ('list_layout', 'cover_style'))
           OR (table_name = 'sellable_item' AND column_name = 'gallery_layout'))`,
    );
    expect(columns.rows).toHaveLength(3);

    const defaults = await pool.query<{
      theme: string;
      accent: string;
      list_layout: string | null;
      cover_style: string | null;
    }>(
      `SELECT theme, accent, list_layout, cover_style FROM project WHERE id = $1`,
      [projectId],
    );
    expect(defaults.rows[0]).toEqual({
      theme: 'slip',
      accent: 'rust',
      list_layout: null,
      cover_style: null,
    });

    for (const [theme, accent] of [
      ['pillow', 'bubblegum'],
      ['pillow', 'sea'],
      ['prompt', 'phosphor'],
      ['prompt', 'ember'],
      ['stamp', 'tomato'],
      ['stamp', 'bubblegum'],
    ]) {
      await pool.query(
        `UPDATE project SET theme = $2, accent = $3 WHERE id = $1`,
        [projectId, theme, accent],
      );
    }
    await pool.query(
      `UPDATE project SET list_layout = 'cards', cover_style = 'art' WHERE id = $1`,
      [projectId],
    );
    await pool.query(
      `UPDATE sellable_item SET gallery_layout = 'large' WHERE id = $1`,
      [item.rows[0]!.id],
    );

    for (const statement of [
      `UPDATE project SET theme = 'neon' WHERE id = $1`,
      `UPDATE project SET accent = 'amber' WHERE id = $1`,
      `UPDATE project SET list_layout = 'grid' WHERE id = $1`,
      `UPDATE project SET cover_style = 'video' WHERE id = $1`,
      `UPDATE sellable_item SET gallery_layout = 'masonry' WHERE id = $1`,
    ]) {
      await expect(
        pool.query(statement, [
          statement.includes('sellable_item') ? item.rows[0]!.id : projectId,
        ]),
      ).rejects.toThrow();
    }
  });
});
