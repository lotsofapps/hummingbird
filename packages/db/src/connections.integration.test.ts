import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAesGcmEncryption } from '@hummingbird/application/commerce';
import { parseCreatorEndpointAllowlist } from '@hummingbird/providers';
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

suite('Postgres connections', () => {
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
      endpointSecret: 'creator-secret-fixture',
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

    // The endpoint secret is write-only: a creator moving the host does not
    // retype a secret, and the coalesce must not write null over the stored one.
    expect(
      await ownStore.forCreatorEndpoint(
        creatorId,
        projectId,
        creatorConnectionId,
      ),
    ).toEqual({
      endpointUrl: 'https://moved.example/api',
      endpointSecret: 'creator-secret-fixture',
    });
  });

  it('stores one creator endpoint value with or without a trailing slash', async () => {
    const plainId = await ownStore.provisionCreator({
      creatorId,
      projectId,
      endpointUrl: 'https://plain.example/',
      bearerToken: 'creator-secret-fixture',
      actorId: 'operator-test',
    });
    const stored = await ownPool.query<{ endpoint_url: string }>(
      'SELECT endpoint_url FROM creator_connection WHERE id = $1',
      [plainId],
    );
    expect(stored.rows[0]?.endpoint_url).toBe('https://plain.example');

    await expect(
      ownStore.provisionCreator({
        creatorId,
        projectId,
        endpointUrl: 'https://plain.example',
        bearerToken: 'creator-secret-fixture',
        actorId: 'operator-test',
      }),
    ).rejects.toThrow('already exists');

    await ownStore.saveCreatorEndpoint({
      creatorId,
      projectId,
      connectionId: creatorConnectionId,
      endpointUrl: 'https://moved.example/api/',
      actorId: creatorId,
    });
    expect(
      await ownStore.forCreatorEndpoint(
        creatorId,
        projectId,
        creatorConnectionId,
      ),
    ).toEqual({
      endpointUrl: 'https://moved.example/api',
      endpointSecret: 'creator-secret-fixture',
    });
  });

  it('refuses a second row for a url the creator already saved', async () => {
    await expect(
      ownStore.saveCreatorEndpoint({
        creatorId,
        projectId,
        endpointUrl: 'https://creator.example/api',
        endpointSecret: 'creator-token-2',
        actorId: creatorId,
      }),
    ).rejects.toThrow('already exists');
  });

  it('refuses to remove an endpoint an item still names', async () => {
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
          endpoint_url, creator_connection_id, display_metadata)
       VALUES ($1, $2, 'stg-held-500', $3, 'stripe', 'product-1',
         'https://creator.example/api', $4, '{"name":"Item"}')`,
      [creatorId, projectId, planVersionId, creatorConnectionId],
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

  it('creates an endpoint only with a generated endpoint secret', async () => {
    await expect(
      ownStore.saveCreatorEndpoint({
        creatorId,
        projectId,
        endpointUrl: 'https://new.example/api',
        actorId: creatorId,
      }),
    ).rejects.toThrow('creator endpoint needs an endpoint secret');

    const id = await ownStore.saveCreatorEndpoint({
      creatorId,
      projectId,
      endpointUrl: 'https://new.example/api',
      endpointSecret: 'generated-secret-1',
      actorId: creatorId,
    });
    expect(id).not.toBeNull();
    expect(
      await ownStore.forCreatorEndpoint(creatorId, projectId, id!),
    ).toEqual({
      endpointUrl: 'https://new.example/api',
      endpointSecret: 'generated-secret-1',
    });
  });

  it('regenerates the stored endpoint secret in place and audits it', async () => {
    const updatedId = await ownStore.regenerateCreatorEndpointSecret({
      creatorId,
      projectId,
      connectionId: creatorConnectionId,
      endpointSecret: 'generated-secret-2',
      actorId: creatorId,
    });
    expect(updatedId).toBe(creatorConnectionId);

    // The old secret is no longer stored or returned; one row remains.
    expect(
      await ownStore.forCreatorEndpoint(
        creatorId,
        projectId,
        creatorConnectionId,
      ),
    ).toEqual({
      endpointUrl: 'https://creator.example/api',
      endpointSecret: 'generated-secret-2',
    });
    const rows = await ownPool.query<{ count: string }>(
      'SELECT count(*) FROM creator_connection WHERE creator_id = $1 AND project_id = $2',
      [creatorId, projectId],
    );
    expect(rows.rows[0]?.count).toBe('1');

    const audit = await ownPool.query<{ actor_id: string; actor_kind: string }>(
      `SELECT actor_id, actor_kind
       FROM operator_connection_audit
       WHERE connection_id = $1 AND connection_type = 'creator'
       ORDER BY id DESC LIMIT 1`,
      [creatorConnectionId],
    );
    expect(audit.rows[0]).toEqual({
      actor_id: creatorId,
      actor_kind: 'creator',
    });
  });

  it('answers null when regenerating an unknown or foreign endpoint', async () => {
    const otherCreator = await ownPool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const otherId = otherCreator.rows[0]!.id;
    const otherProject = await ownPool.query<{ id: string }>(
      `INSERT INTO project (creator_id, name) VALUES ($1, 'Other')
       RETURNING id`,
      [otherId],
    );
    const foreignId = await ownStore.provisionCreator({
      creatorId: otherId,
      projectId: otherProject.rows[0]!.id,
      endpointUrl: 'https://other.example/api',
      bearerToken: 'other-secret',
      actorId: 'operator-test',
    });

    expect(
      await ownStore.regenerateCreatorEndpointSecret({
        creatorId,
        projectId,
        connectionId: foreignId,
        endpointSecret: 'must-not-store',
        actorId: creatorId,
      }),
    ).toBeNull();
    expect(
      await ownStore.forCreatorEndpoint(
        otherId,
        otherProject.rows[0]!.id,
        foreignId,
      ),
    ).toEqual({
      endpointUrl: 'https://other.example/api',
      endpointSecret: 'other-secret',
    });
    expect(
      await ownStore.regenerateCreatorEndpointSecret({
        creatorId,
        projectId,
        connectionId: '00000000-0000-4000-8000-000000000000',
        endpointSecret: 'must-not-store',
        actorId: creatorId,
      }),
    ).toBeNull();
    const audit = await ownPool.query(
      `SELECT 1 FROM operator_connection_audit
       WHERE connection_id = $1 AND connection_type = 'creator'
         AND actor_id = $2`,
      [foreignId, creatorId],
    );
    expect(audit.rowCount).toBe(0);
  });
});
