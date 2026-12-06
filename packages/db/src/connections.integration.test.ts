import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAesGcmEncryption } from '@flea-market/application/commerce';
import { parseCreatorEndpointAllowlist } from '@flea-market/providers';
import { PostgresConnectionStore } from './connections.js';
import { applyMigrations } from './migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const store = new PostgresConnectionStore(
  pool,
  createAesGcmEncryption('33'.repeat(32)),
);
let creatorId = '';
let projectId = '';
let planVersionId = '';
let creatorConnectionId = '';

async function linkItem(
  providerConnectionId: string,
  provider: 'paddle' | 'paypal' | 'stripe',
  slug: string,
) {
  await pool.query(
    `INSERT INTO sellable_item
       (creator_id, project_id, slug, plan_version_id, provider, product_ref,
        endpoint_url, creator_connection_id, provider_connection_id,
        display_metadata)
     VALUES ($1, $2, $3, $4, $5, 'product-1', 'https://creator.example/api',
       $6, $7, '{"name":"Item"}')`,
    [
      creatorId,
      projectId,
      slug,
      planVersionId,
      provider,
      creatorConnectionId,
      providerConnectionId,
    ],
  );
}

suite('Postgres provider connections', () => {
  beforeAll(async () => {
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE creator CASCADE');
    const creator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    creatorId = creator.rows[0]!.id;
    const project = await pool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name) VALUES ($1, 'Default')
       RETURNING id`,
      [creatorId],
    );
    projectId = project.rows[0]!.id;
    creatorConnectionId = await store.provisionCreator({
      creatorId,
      projectId,
      endpointUrl: 'https://creator.example/api',
      bearerToken: 'creator-secret-fixture',
      actorId: 'operator-test',
    });
    const plan = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
         (creator_id, project_id, version, name, price_minor, currency, quota,
          quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400, '{}')
       RETURNING id`,
      [creatorId, projectId],
    );
    planVersionId = plan.rows[0]!.id;
  });

  afterAll(async () => {
    await pool.end();
  });

  it('provisions Paddle credentials encrypted and reads them for linked items', async () => {
    const connectionId = await store.provisionPaddle({
      creatorId,
      providerAccountId: 'seller-1',
      apiKey: 'pdl_live_api_key',
      webhookSecret: 'pdl_ntfset_secret',
      actorId: 'operator-1',
    });
    const raw = await pool.query<{ credentials_ciphertext: string }>(
      'SELECT credentials_ciphertext FROM provider_connection WHERE id = $1',
      [connectionId],
    );
    expect(raw.rows[0]!.credentials_ciphertext).not.toContain('pdl_live');

    expect(await store.forPaddleConnection(connectionId)).toBeNull();
    await linkItem(connectionId, 'paddle', 'item-paddle');
    expect(await store.forPaddleConnection(connectionId)).toEqual({
      creatorId,
      providerAccountId: 'seller-1',
      sellerOwned: false,
      apiKey: 'pdl_live_api_key',
      webhookSecret: 'pdl_ntfset_secret',
      checkoutUrl: null,
      verificationState: 'pending',
    });
    expect(await store.forPaypalConnection(connectionId)).toBeNull();

    const audit = await pool.query(
      `SELECT 1 FROM operator_connection_audit
       WHERE connection_id = $1 AND connection_type = 'paddle'`,
      [connectionId],
    );
    expect(audit.rowCount).toBe(1);
  });

  it('starts an operator-provisioned Paddle checkout connection pending', async () => {
    const connectionId = await store.provisionPaddle({
      creatorId,
      providerAccountId: 'seller-1',
      checkoutUrl: 'https://checkout.example/one',
      actorId: 'operator-1',
    });
    const row = await pool.query<{
      checkout_url: string;
      verification_state: string;
      verified_at: Date | null;
      credentials_ciphertext: string | null;
    }>(
      `SELECT checkout_url, verification_state, verified_at,
              credentials_ciphertext
       FROM provider_connection WHERE id = $1`,
      [connectionId],
    );
    expect(row.rows[0]).toMatchObject({
      checkout_url: 'https://checkout.example/one',
      verification_state: 'pending',
      verified_at: null,
      credentials_ciphertext: null,
    });
  });

  it('provisions PayPal credentials and keeps the Stripe columns separate', async () => {
    const paypalId = await store.provisionPaypal({
      creatorId,
      providerAccountId: 'merchant-1',
      clientId: 'client-1',
      clientSecret: 'client-secret',
      webhookId: 'webhook-1',
      actorId: 'operator-1',
    });
    await linkItem(paypalId, 'paypal', 'item-paypal');
    expect(await store.forPaypalConnection(paypalId)).toEqual({
      creatorId,
      providerAccountId: 'merchant-1',
      clientId: 'client-1',
      clientSecret: 'client-secret',
      webhookId: 'webhook-1',
    });

    const stripeId = await store.provisionStripe({
      creatorId,
      providerAccountId: 'acct-1',
      apiKey: 'sk_test_fixture',
      webhookSecret: 'whsec_fixture',
      actorId: 'operator-1',
    });
    await linkItem(stripeId, 'stripe', 'item-stripe');
    expect(await store.forStripeConnection(stripeId)).toEqual({
      creatorId,
      providerAccountId: 'acct-1',
      apiKey: 'sk_test_fixture',
      webhookSecret: 'whsec_fixture',
    });
    expect(await store.forPaddleConnection(stripeId)).toBeNull();
  });

  it('refuses a duplicate provider connection and names the existing one', async () => {
    const stripeId = await store.provisionStripe({
      creatorId,
      providerAccountId: 'acct-1',
      apiKey: 'sk_test_fixture',
      webhookSecret: 'whsec_fixture',
      actorId: 'operator-1',
    });
    await expect(
      store.provisionStripe({
        creatorId,
        providerAccountId: 'acct-1',
        apiKey: 'sk_test_fixture',
        webhookSecret: 'whsec_fixture',
        actorId: 'operator-2',
      }),
    ).rejects.toThrow(
      `stripe connection ${stripeId} already exists for creator ${creatorId}`,
    );

    const paddleId = await store.provisionPaddle({
      creatorId,
      providerAccountId: 'seller-1',
      apiKey: 'pdl_live_api_key',
      webhookSecret: 'pdl_ntfset_secret',
      actorId: 'operator-1',
    });
    await expect(
      store.provisionPaddle({
        creatorId,
        providerAccountId: 'seller-1',
        apiKey: 'pdl_live_api_key',
        webhookSecret: 'pdl_ntfset_secret',
        actorId: 'operator-2',
      }),
    ).rejects.toThrow(
      `paddle connection ${paddleId} already exists for creator ${creatorId}`,
    );

    const connections = await pool.query(
      `SELECT provider, count(*)::int AS total FROM provider_connection
       WHERE creator_id = $1 GROUP BY provider ORDER BY provider`,
      [creatorId],
    );
    expect(connections.rows).toEqual([
      { provider: 'paddle', total: 1 },
      { provider: 'stripe', total: 1 },
    ]);
  });

  it('refuses a duplicate creator connection and names the existing one', async () => {
    await expect(
      store.provisionCreator({
        creatorId,
        projectId,
        endpointUrl: 'https://creator.example/api',
        bearerToken: 'creator-secret-fixture',
        actorId: 'operator-2',
      }),
    ).rejects.toThrow(
      `creator connection ${creatorConnectionId} already exists for creator ${creatorId}`,
    );

    const connections = await pool.query(
      'SELECT 1 FROM creator_connection WHERE creator_id = $1',
      [creatorId],
    );
    expect(connections.rowCount).toBe(1);
  });

  it('stores a loopback endpoint only for an allowlisted origin', async () => {
    const loopback = 'http://127.0.0.1:4100/creator';
    await expect(
      store.provisionCreator({
        creatorId,
        projectId,
        endpointUrl: loopback,
        bearerToken: 'creator-secret-fixture',
        actorId: 'operator-1',
      }),
    ).rejects.toThrow('creator endpoint must be HTTPS without credentials');

    const allowing = new PostgresConnectionStore(
      pool,
      createAesGcmEncryption('33'.repeat(32)),
      parseCreatorEndpointAllowlist('http://127.0.0.1:4100'),
    );
    const connectionId = await allowing.provisionCreator({
      creatorId,
      projectId,
      endpointUrl: loopback,
      bearerToken: 'creator-secret-fixture',
      actorId: 'operator-1',
    });
    await pool.query(
      `INSERT INTO sellable_item
         (creator_id, project_id, slug, plan_version_id, provider, product_ref,
          endpoint_url, creator_connection_id, display_metadata)
       VALUES ($1, $2, 'item-loopback', $3, 'paddle', 'product-1', $4, $5,
         '{"name":"Item"}')`,
      [creatorId, projectId, planVersionId, loopback, connectionId],
    );
    expect(await allowing.forCreatorConnection(connectionId)).toEqual({
      endpointUrl: loopback,
      bearerToken: 'creator-secret-fixture',
    });

    // The database still refuses any other plain-HTTP host, even for a writer
    // that bypasses the store.
    await expect(
      pool.query(
        `INSERT INTO creator_connection
           (creator_id, project_id, endpoint_url, bearer_token_ciphertext)
         VALUES ($1, $2, 'http://creator.example/api', 'ciphertext')`,
        [creatorId, projectId],
      ),
    ).rejects.toThrow('creator_connection_endpoint_url_check');
  });
});

/**
 * The creator's own endpoint is the one connection row a creator may change, so
 * the audit row has to say which kind of actor did it: the KPI counts creator
 * rows and the table is named for the operator.
 */
suite('db connection store', () => {
  // Its own pool: the first suite ends the shared one in afterAll, and a suite
  // that reuses it sees "Cannot use a pool after calling end on the pool".
  const ownPool = new Pool({ connectionString: databaseUrl });
  const ownStore = new PostgresConnectionStore(
    ownPool,
    createAesGcmEncryption('33'.repeat(32)),
  );

  beforeAll(async () => {
    await applyMigrations(ownPool);
  });

  beforeEach(async () => {
    await ownPool.query('TRUNCATE creator CASCADE');
    const creator = await ownPool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    creatorId = creator.rows[0]!.id;
    const project = await ownPool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name) VALUES ($1, 'Default')
       RETURNING id`,
      [creatorId],
    );
    projectId = project.rows[0]!.id;
    creatorConnectionId = await ownStore.provisionCreator({
      creatorId,
      projectId,
      endpointUrl: 'https://creator.example/api',
      bearerToken: 'creator-secret-fixture',
      actorId: 'operator-test',
    });
  });

  afterAll(async () => {
    await ownPool.end();
  });

  it('records the creator as the actor of a creator-initiated change', async () => {
    await ownStore.saveCreatorEndpoint({
      creatorId,
      connectionId: creatorConnectionId,
      projectId,
      endpointUrl: 'https://moved.example/api',
      bearerToken: 'creator-token-2',
      actorId: creatorId,
    });

    // The audit table names the actor and the kind; it does not keep the row's
    // before and after state - the change itself is the record.
    const audit = await ownPool.query<{ actor_id: string; actor_kind: string }>(
      `SELECT actor_id, actor_kind
       FROM operator_connection_audit
       WHERE connection_id = $1 AND connection_type = 'creator'
       ORDER BY id DESC LIMIT 1`,
      [creatorConnectionId],
    );
    expect(audit.rows[0]?.actor_kind).toBe('creator');
    expect(audit.rows[0]?.actor_id).toBe(creatorId);

    const row = await ownPool.query<{ same: boolean }>(
      'SELECT updated_at >= created_at AS same FROM creator_connection WHERE id = $1',
      [creatorConnectionId],
    );
    expect(row.rows[0]?.same).toBe(true);
    expect(
      await ownStore.forCreatorEndpoint(
        creatorId,
        projectId,
        creatorConnectionId,
      ),
    ).toEqual({
      endpointUrl: 'https://moved.example/api',
      bearerToken: 'creator-token-2',
    });
  });

  it('keeps the stored token when a save leaves the token out', async () => {
    await ownStore.saveCreatorEndpoint({
      creatorId,
      connectionId: creatorConnectionId,
      projectId,
      endpointUrl: 'https://moved.example/api',
      actorId: creatorId,
    });

    // The token is write-only: a creator moving the host does not retype a
    // secret, and the coalesce must not write null over the stored one.
    expect(
      await ownStore.forCreatorEndpoint(
        creatorId,
        projectId,
        creatorConnectionId,
      ),
    ).toEqual({
      endpointUrl: 'https://moved.example/api',
      bearerToken: 'creator-secret-fixture',
    });
  });

  it('refuses a second row for a url the creator already saved', async () => {
    await expect(
      ownStore.saveCreatorEndpoint({
        creatorId,
        projectId,
        endpointUrl: 'https://creator.example/api',
        bearerToken: 'creator-token-2',
        actorId: creatorId,
      }),
    ).rejects.toThrow('already exists');
  });

  it('refuses to remove an endpoint an item still names', async () => {
    const providerConnection = await ownStore.provisionStripe({
      creatorId,
      providerAccountId: 'acct_1',
      apiKey: 'sk_test_1',
      webhookSecret: 'whsec_1',
      actorId: 'operator-test',
    });
    const plan = await ownPool.query<{ id: string }>(
      `INSERT INTO plan_version
         (creator_id, project_id, version, name, price_minor, currency, quota,
          quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400, '{}')
       RETURNING id`,
      [creatorId, projectId],
    );
    planVersionId = plan.rows[0]!.id;
    await ownPool.query(
      `INSERT INTO sellable_item
         (creator_id, project_id, slug, plan_version_id, provider, product_ref,
          endpoint_url, creator_connection_id, provider_connection_id,
          display_metadata)
       VALUES ($1, $2, 'stg-held-500', $3, 'stripe', 'product-1',
         'https://creator.example/api', $4, $5, '{"name":"Item"}')`,
      [
        creatorId,
        projectId,
        planVersionId,
        creatorConnectionId,
        providerConnection,
      ],
    );

    // A row that names it is not deleted out from under the item: the store
    // answers with the slugs so the page can say which items stop resolving.
    await expect(
      ownStore.removeCreatorEndpoint({
        creatorId,
        connectionId: creatorConnectionId,
        projectId,
        actorId: creatorId,
      }),
    ).resolves.toEqual({
      outcome: 'referenced',
      itemSlugs: ['stg-held-500'],
    });
    expect(
      await ownStore.forCreatorEndpoint(
        creatorId,
        projectId,
        creatorConnectionId,
      ),
    ).not.toBeNull();

    await ownPool.query('DELETE FROM sellable_item WHERE slug = $1', [
      'stg-held-500',
    ]);
    await expect(
      ownStore.removeCreatorEndpoint({
        creatorId,
        connectionId: creatorConnectionId,
        projectId,
        actorId: creatorId,
      }),
    ).resolves.toEqual({ outcome: 'removed' });
  });

  it('stores an empty creator-owned connection and keeps it empty on rotation', async () => {
    const typedStore = ownStore as typeof ownStore & {
      attachOwnedConnection: NonNullable<typeof ownStore.attachOwnedConnection>;
      rotateOwnedConnection: NonNullable<typeof ownStore.rotateOwnedConnection>;
    };
    const connectionId = await typedStore.attachOwnedConnection({
      creatorId,
      provider: 'paddle',
      actorId: creatorId,
    });
    const attached = await ownPool.query<{
      provider_account_id: string | null;
      checkout_url: string | null;
      verification_state: string;
    }>(
      `SELECT provider_account_id, checkout_url, verification_state
       FROM provider_connection WHERE id = $1`,
      [connectionId],
    );
    expect(attached.rows[0]).toEqual({
      provider_account_id: null,
      checkout_url: null,
      verification_state: 'pending',
    });

    const plan = await ownPool.query<{ id: string }>(
      `INSERT INTO plan_version
         (creator_id, project_id, version, name, price_minor, currency, quota,
          quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400, '{}')
       RETURNING id`,
      [creatorId, projectId],
    );
    await ownPool.query(
      `INSERT INTO sellable_item
         (creator_id, project_id, slug, plan_version_id, provider, product_ref,
          endpoint_url, creator_connection_id, provider_connection_id,
          display_metadata)
       VALUES ($1, $2, 'empty-item', $3, 'paddle', 'product-1',
         'https://creator.example/api', $4, $5, '{"name":"Item"}')`,
      [
        creatorId,
        projectId,
        plan.rows[0]!.id,
        creatorConnectionId,
        connectionId,
      ],
    );

    expect(await ownStore.forPaddleConnection(connectionId)).toMatchObject({
      providerAccountId: null,
      sellerOwned: true,
      checkoutUrl: null,
    });

    const rotated = await typedStore.rotateOwnedConnection({
      creatorId,
      connectionId,
      notificationSecret: 'notify-1',
      actorId: creatorId,
    });
    if (rotated.outcome !== 'rotated') throw new Error('rotation refused');
    const replacement = await ownPool.query<{
      provider_account_id: string | null;
      checkout_url: string | null;
    }>(
      `SELECT provider_account_id, checkout_url
       FROM provider_connection WHERE id = $1`,
      [rotated.id],
    );
    expect(replacement.rows[0]).toEqual({
      provider_account_id: null,
      checkout_url: null,
    });
  });

  it('records the creator as the actor of a provider connection change', async () => {
    const connectionId = await ownStore.attachOwnedConnection!({
      creatorId,
      provider: 'paddle',
      providerAccountId: 'seller-1',
      checkoutUrl: 'https://checkout.example/one',
      notificationSecret: 'notify-1',
      actorId: creatorId,
    });
    const plan = await ownPool.query<{ id: string }>(
      `INSERT INTO plan_version
         (creator_id, project_id, version, name, price_minor, currency, quota,
          quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400, '{}')
       RETURNING id`,
      [creatorId, projectId],
    );
    await ownPool.query(
      `INSERT INTO sellable_item
         (creator_id, project_id, slug, plan_version_id, provider, product_ref,
          endpoint_url, creator_connection_id, provider_connection_id,
          display_metadata)
       VALUES ($1, $2, 'rotated-item', $3, 'paddle', 'product-1',
         'https://creator.example/api', $4, $5, '{"name":"Item"}')`,
      [
        creatorId,
        projectId,
        plan.rows[0]!.id,
        creatorConnectionId,
        connectionId,
      ],
    );

    const rotated = await ownStore.rotateOwnedConnection!({
      creatorId,
      connectionId,
      checkoutUrl: 'https://checkout.example/two',
      notificationSecret: 'notify-2',
      actorId: creatorId,
    });
    if (rotated.outcome !== 'rotated') throw new Error('rotation refused');
    expect(rotated.id).not.toBe(connectionId);

    const rows = await ownPool.query<{
      id: string;
      provider_account_id: string;
      verification_state: string;
      retired_at: Date | null;
    }>(
      `SELECT id, provider_account_id, verification_state, retired_at
       FROM provider_connection WHERE creator_id = $1 ORDER BY created_at`,
      [creatorId],
    );
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows[0]?.id).toBe(connectionId);
    expect(rows.rows[0]?.retired_at).not.toBeNull();
    expect(rows.rows[1]).toMatchObject({
      id: rotated.id,
      provider_account_id: 'seller-1',
      verification_state: 'pending',
      retired_at: null,
    });

    const item = await ownPool.query<{ provider_connection_id: string }>(
      'SELECT provider_connection_id FROM sellable_item WHERE slug = $1',
      ['rotated-item'],
    );
    expect(item.rows[0]?.provider_connection_id).toBe(rotated.id);
    const secrets = await ownPool.query<{ purpose: string }>(
      `SELECT purpose FROM provider_secret
       WHERE provider_connection_id = $1 ORDER BY purpose`,
      [rotated.id],
    );
    // The replacement gets the secret the request carries, not the old row's.
    expect(secrets.rows).toEqual([{ purpose: 'notification' }]);
    const auditRow = await ownPool.query<{
      actor_id: string;
      actor_kind: string;
      connection_type: string;
    }>(
      `SELECT actor_id, actor_kind, connection_type
       FROM operator_connection_audit
       WHERE connection_id = $1 ORDER BY id DESC LIMIT 1`,
      [rotated.id],
    );
    expect(auditRow.rows[0]).toEqual({
      actor_id: creatorId,
      actor_kind: 'creator',
      connection_type: 'paddle',
    });
  });

  it('never stores a provider write key', async () => {
    const connectionId = await ownStore.attachOwnedConnection!({
      creatorId,
      provider: 'paddle',
      providerAccountId: 'seller-1',
      checkoutUrl: 'https://checkout.example/one',
      notificationSecret: 'notify-1',
      transactionReadKey: 'read-key',
      actorId: creatorId,
    });
    const row = await ownPool.query<{
      credentials_ciphertext: string | null;
      api_key_ciphertext: string | null;
      webhook_secret_ciphertext: string | null;
    }>(
      `SELECT credentials_ciphertext, api_key_ciphertext,
              webhook_secret_ciphertext
       FROM provider_connection WHERE id = $1`,
      [connectionId],
    );
    expect(row.rows[0]).toEqual({
      credentials_ciphertext: null,
      api_key_ciphertext: null,
      webhook_secret_ciphertext: null,
    });
    const secrets = await ownPool.query<{ purpose: string }>(
      `SELECT purpose FROM provider_secret
       WHERE provider_connection_id = $1 ORDER BY purpose`,
      [connectionId],
    );
    expect(secrets.rows).toEqual([
      { purpose: 'notification' },
      { purpose: 'transaction_read' },
    ]);
  });

  it("refuses a secret write on another creator's connection", async () => {
    const connectionId = await ownStore.attachOwnedConnection!({
      creatorId,
      provider: 'paddle',
      providerAccountId: 'seller-1',
      checkoutUrl: 'https://checkout.example/one',
      actorId: creatorId,
    });
    const other = await ownPool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const otherCreatorId = other.rows[0]!.id;

    await expect(
      ownStore.saveProviderSecret({
        connectionId,
        creatorId: otherCreatorId,
        purpose: 'notification',
        value: 'notify-foreign',
        actorId: otherCreatorId,
      }),
    ).rejects.toThrow('creator-owned provider connection not found');
    const untouched = await ownPool.query(
      'SELECT 1 FROM provider_secret WHERE provider_connection_id = $1',
      [connectionId],
    );
    expect(untouched.rowCount).toBe(0);

    await ownStore.saveProviderSecret({
      connectionId,
      creatorId,
      purpose: 'notification',
      value: 'notify-mine',
      actorId: creatorId,
    });
    const written = await ownPool.query<{ purpose: string }>(
      'SELECT purpose FROM provider_secret WHERE provider_connection_id = $1',
      [connectionId],
    );
    expect(written.rows).toEqual([{ purpose: 'notification' }]);
  });
});
