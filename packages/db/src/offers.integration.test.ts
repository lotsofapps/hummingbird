import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAesGcmEncryption } from '@hummingbird/application/commerce';
import type { OfferAudit } from '@hummingbird/application/offers';
import {
  PlanInUseError,
  createOfferUseCases,
} from '@hummingbird/application/offers';
import { PostgresApiTokenReader, hashApiToken } from './auth.js';
import { PostgresConnectionStore } from './connections.js';
import { PostgresOfferStore } from './offers.js';
import { applyMigrations } from './migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const store = new PostgresOfferStore(pool);
const keys = new PostgresApiTokenReader(pool);
let creatorId = '';
let projectId = '';
let creatorConnectionId = '';
let defaultServiceId = '';
const now = new Date('2026-02-01T00:00:00Z');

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

function plan() {
  return {
    priceMinor: 500,
    currency: 'USD',
    quota: 100,
    quotaUnit: 'credits',
    validitySeconds: 86_400,
    operations: { call: 3 },
  };
}

async function createPlan(name = 'starter') {
  return store.createPlan({
    creatorId,
    projectId,
    name,
    plan: plan(),
    now,
    audit: audit('plan_created', 'plan_version', name),
  });
}

async function createDefaultProject(creator: string): Promise<string> {
  const project = await store.createProject({
    creatorId: creator,
    name: 'Default',
    now,
    audit: audit('project_created', 'project', creator),
  });
  return project.id;
}

async function provisionEndpoint(
  project: string,
  endpointUrl: string,
): Promise<string> {
  const connections = new PostgresConnectionStore(
    pool,
    createAesGcmEncryption('11'.repeat(32)),
  );
  return connections.provisionCreator({
    creatorId,
    projectId: project,
    endpointUrl,
    bearerToken: 'creator-secret-fixture',
    actorId: 'operator-test',
  });
}

let linkSequence = 0;

function linkId() {
  return `link${String(++linkSequence).padStart(8, '0')}`;
}

async function createServiceForProject(
  project: string,
  owner = creatorId,
  path = '/service',
): Promise<string> {
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO project_service
      (creator_id, project_id, name, path, normalized_path)
     VALUES ($1, $2, $3, $4, $4) RETURNING id`,
    [owner, project, `Service ${path}`, path],
  );
  return inserted.rows[0]!.id;
}

function item(
  planVersionId: string,
  slug = 'item-one',
  serviceId = defaultServiceId,
) {
  return {
    project_id: projectId,
    slug,
    plan_version_id: planVersionId,
    product_ref: 'product-1',
    service_id: serviceId,
    display_metadata: {
      name: 'Starter',
      description: 'A starter item',
      image_url: 'https://creator.example/image.png',
    },
  };
}

beforeAll(async () => {
  await applyMigrations(pool);
});

beforeEach(async () => {
  await pool.query('TRUNCATE creator CASCADE');
  await pool.query('DELETE FROM platform_user');
  const creator = await pool.query<{ id: string }>(
    'INSERT INTO creator DEFAULT VALUES RETURNING id',
  );
  creatorId = creator.rows[0]!.id;
  await pool.query(
    `INSERT INTO creator_service_plan
      (creator_id, status, tier, studio_extra_blocks)
     VALUES ($1, 'active', 'studio', 2)`,
    [creatorId],
  );
  projectId = await createDefaultProject(creatorId);
  defaultServiceId = await createServiceForProject(
    projectId,
    creatorId,
    '/default',
  );
  const connections = new PostgresConnectionStore(
    pool,
    createAesGcmEncryption('11'.repeat(32)),
  );
  creatorConnectionId = await connections.provisionCreator({
    creatorId,
    projectId,
    endpointUrl: 'https://creator.example/api',
    bearerToken: 'creator-secret-fixture',
    actorId: 'operator-test',
  });
});

afterAll(async () => {
  await pool.end();
});

suite('Postgres offer store', () => {
  it('provisions a tenant, user mapping and key in one audited transaction', async () => {
    const provisioned = await store.provisionCreator({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
      tokenHash: hashApiToken('raw-key'),
      actorId: 'operator-1',
      now,
    });
    expect(provisioned.creatorId).not.toBe(creatorId);
    const user = await pool.query<{ issuer: string; subject: string }>(
      `SELECT pu.issuer, pu.subject FROM platform_user AS pu
       JOIN creator_user AS mapping ON mapping.user_id = pu.id
       WHERE mapping.creator_id = $1`,
      [provisioned.creatorId],
    );
    expect(user.rows[0]).toEqual({
      issuer: 'https://issuer.example',
      subject: 'subject-1',
    });
    const provisioningAudit = await pool.query(
      `SELECT 1 FROM operator_provisioning_audit
       WHERE creator_id = $1 AND user_id = $2 AND actor_id = 'operator-1'`,
      [provisioned.creatorId, provisioned.userId],
    );
    expect(provisioningAudit.rowCount).toBe(1);
    expect(await keys.findActiveApiToken(hashApiToken('raw-key'))).toBe(
      provisioned.creatorId,
    );

    await expect(
      store.provisionCreator({
        issuer: 'https://issuer.example',
        subject: 'subject-1',
        tokenHash: hashApiToken('another-key'),
        actorId: 'operator-1',
        now,
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('allows only one of two concurrent provisioning attempts', async () => {
    const attempt = (key: string) =>
      store.provisionCreator({
        issuer: 'https://issuer.example',
        subject: 'concurrent-subject',
        tokenHash: hashApiToken(key),
        actorId: 'operator-1',
        now,
      });
    const results = await Promise.allSettled([
      attempt('concurrent-key-1'),
      attempt('concurrent-key-2'),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({ code: 'conflict' });
    const users = await pool.query(
      `SELECT 1 FROM platform_user
       WHERE issuer = 'https://issuer.example'
         AND subject = 'concurrent-subject'`,
    );
    expect(users.rowCount).toBe(1);
  });

  it('provisions a creator with its verified email in one transaction', async () => {
    const provisioned = await store.provisionCreator({
      issuer: 'https://issuer.example',
      subject: 'subject-with-email',
      emailKey: 'owner@example.com',
      tokenHash: hashApiToken('email-key'),
      actorId: 'operator-1',
      now,
    });
    const creator = await pool.query<{
      email_key: string;
      email_verified_at: Date;
    }>('SELECT email_key, email_verified_at FROM creator WHERE id = $1', [
      provisioned.creatorId,
    ]);
    expect(creator.rows[0]!.email_key).toBe('owner@example.com');
    expect(creator.rows[0]!.email_verified_at).toEqual(now);

    await expect(
      store.provisionCreator({
        issuer: 'https://issuer.example',
        subject: 'subject-with-email-create',
        emailKey: 'owner@example.com',
        tokenHash: hashApiToken('email-key-create'),
        actorId: 'operator-1',
        now,
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('sets and changes a creator verified email with audit', async () => {
    await store.setCreatorVerifiedEmail({
      creatorId,
      emailKey: 'first@example.com',
      actorId: 'operator-1',
      now,
    });
    await store.setCreatorVerifiedEmail({
      creatorId,
      emailKey: 'first@example.com',
      actorId: 'operator-1',
      now,
    });
    await store.setCreatorVerifiedEmail({
      creatorId,
      emailKey: 'second@example.com',
      actorId: 'operator-2',
      now: new Date(now.getTime() + 1000),
    });

    const creator = await pool.query<{ email_key: string }>(
      'SELECT email_key FROM creator WHERE id = $1',
      [creatorId],
    );
    expect(creator.rows[0]!.email_key).toBe('second@example.com');

    const audits = await pool.query<{
      actor_id: string;
      action: string;
      before_state: { email_key: string | null };
      after_state: { email_key: string };
    }>(
      `SELECT actor_id, action, before_state, after_state FROM audit_log
       WHERE creator_id = $1 AND entity_type = 'creator'
       ORDER BY occurred_at, action`,
      [creatorId],
    );
    expect(audits.rows).toEqual([
      {
        actor_id: 'operator-1',
        action: 'creator_verified_email_set',
        before_state: { email_key: null },
        after_state: { email_key: 'first@example.com' },
      },
      {
        actor_id: 'operator-2',
        action: 'creator_verified_email_changed',
        before_state: { email_key: 'first@example.com' },
        after_state: { email_key: 'second@example.com' },
      },
    ]);
  });

  it('refuses a verified email another creator holds and an unknown creator', async () => {
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator (email_key, email_verified_at) VALUES ($1, $2) RETURNING id',
      ['taken@example.com', now],
    );
    await expect(
      store.setCreatorVerifiedEmail({
        creatorId,
        emailKey: 'taken@example.com',
        actorId: 'operator-1',
        now,
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      store.setCreatorVerifiedEmail({
        creatorId: other.rows[0]!.id,
        emailKey: 'free@example.com',
        actorId: 'operator-1',
        now,
      }),
    ).resolves.toBeUndefined();
    await expect(
      store.setCreatorVerifiedEmail({
        creatorId: '00000000-0000-0000-0000-000000000000',
        emailKey: 'free@example.com',
        actorId: 'operator-1',
        now,
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('issues and revokes API tokens', async () => {
    const issued = await store.issueApiToken({
      creatorId,
      tokenHash: hashApiToken('second-key'),
      now,
      audit: {
        ...audit('creator_key_issued', 'creator_key', creatorId),
        actorType: 'operator',
        actorId: 'operator-1',
      },
    });
    expect(await keys.findActiveApiToken(hashApiToken('second-key'))).toBe(
      creatorId,
    );
    await expect(
      store.issueApiToken({
        creatorId: '00000000-0000-0000-0000-000000000000',
        tokenHash: hashApiToken('unknown-key'),
        now,
        audit: audit('creator_key_issued', 'creator_key', 'unknown'),
      }),
    ).rejects.toMatchObject({ code: 'not_found' });

    expect(
      await store.revokeApiToken({
        creatorId,
        tokenId: issued.tokenId,
        now,
        audit: {
          ...audit('creator_key_revoked', 'creator_key', issued.tokenId),
          actorType: 'operator',
          actorId: 'operator-1',
        },
      }),
    ).toBe(true);
    expect(
      await keys.findActiveApiToken(hashApiToken('second-key')),
    ).toBeNull();
    expect(
      await store.revokeApiToken({
        creatorId,
        tokenId: issued.tokenId,
        now,
        audit: audit('creator_key_revoked', 'creator_key', issued.tokenId),
      }),
    ).toBe(false);
  });

  it('lists only the creator’s API tokens, by id and without a secret', async () => {
    const active = await store.issueApiToken({
      creatorId,
      tokenHash: hashApiToken('active-key'),
      now,
      audit: audit('creator_key_issued', 'creator_key', creatorId),
    });
    const revoked = await store.issueApiToken({
      creatorId,
      tokenHash: hashApiToken('revoked-key'),
      now,
      audit: audit('creator_key_issued', 'creator_key', creatorId),
    });
    await store.revokeApiToken({
      creatorId,
      tokenId: revoked.tokenId,
      now,
      audit: audit('creator_key_revoked', 'creator_key', revoked.tokenId),
    });
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    await store.issueApiToken({
      creatorId: other.rows[0]!.id,
      tokenHash: hashApiToken('other-key'),
      now,
      audit: audit('creator_key_issued', 'creator_key', other.rows[0]!.id),
    });

    const listed = await store.listApiTokens(creatorId);
    expect(listed.map((key) => key.id).sort()).toEqual(
      [active.tokenId, revoked.tokenId].sort(),
    );
    expect(
      listed.find((key) => key.id === active.tokenId)?.revokedAt,
    ).toBeNull();
    expect(
      listed.find((key) => key.id === revoked.tokenId)?.revokedAt,
    ).not.toBeNull();
    expect(Object.keys(listed[0]!).sort()).toEqual([
      'createdAt',
      'id',
      'revokedAt',
    ]);
  });

  it('creates an immutable plan and adds later versions', async () => {
    const first = await createPlan();
    expect(first).toMatchObject({
      name: 'starter',
      version: 1,
      priceMinor: 500,
      quota: 100,
      operations: { call: 3 },
    });
    await expect(createPlan()).rejects.toMatchObject({ code: 'conflict' });

    const second = await store.addPlanVersion({
      creatorId,
      projectId,
      name: 'starter',
      plan: { ...plan(), priceMinor: 900 },
      now,
      audit: audit('plan_version_created', 'plan_version', 'starter'),
    });
    expect(second.version).toBe(2);
    expect(second.priceMinor).toBe(900);
    expect(await store.listPlans(creatorId, projectId)).toHaveLength(2);
    await expect(
      store.addPlanVersion({
        creatorId,
        projectId,
        name: 'missing',
        plan: plan(),
        now,
        audit: audit('plan_version_created', 'plan_version', 'missing'),
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('stores per-mode config with payment path and checkout URL', async () => {
    const saved = await store.saveProjectConfig({
      creatorId,
      projectId,
      mode: 'live',
      config: {
        service_url: 'https://creator.example/service',
        payment_paths: ['provider_checkout'],
        checkout_url: 'https://creator.example/checkout',
        params: { tier: 'live' },
      },
      now,
      audit: audit('project_config_saved', 'project', projectId),
    });
    expect(saved.config.live).toEqual({
      service_url: 'https://creator.example/service',
      payment_paths: ['provider_checkout'],
      checkout_url: 'https://creator.example/checkout',
      params: { tier: 'live' },
    });
    expect(saved.config.sandbox).toEqual({
      service_url: null,
      payment_paths: [],
      checkout_url: null,
      params: {},
    });

    const sandbox = await store.saveProjectConfig({
      creatorId,
      projectId,
      mode: 'sandbox',
      config: {
        service_url: null,
        payment_paths: ['direct_sale'],
        checkout_url: null,
        params: { tier: 'test' },
      },
      now,
      audit: audit('project_config_saved', 'project', projectId),
    });
    expect(sandbox.config.sandbox).toEqual({
      service_url: null,
      payment_paths: ['direct_sale'],
      checkout_url: null,
      params: { tier: 'test' },
    });
    expect(sandbox.config.live).toEqual(saved.config.live);
    expect((await store.findProject(creatorId, projectId))?.config).toEqual(
      sandbox.config,
    );

    for (const checkoutUrl of [
      null,
      'http://creator.example/checkout',
      'https://user:secret@creator.example/checkout',
    ]) {
      await expect(
        store.saveProjectConfig({
          creatorId,
          projectId,
          mode: 'live',
          config: {
            service_url: null,
            payment_paths: ['provider_checkout'],
            checkout_url: checkoutUrl,
            params: {},
          },
          now,
          audit: audit('project_config_saved', 'project', projectId),
        }),
      ).rejects.toMatchObject({
        code: 'invalid_request',
        message: 'checkout page must be HTTPS without credentials',
      });
    }
  });

  it('stores one HTTPS checkout page on the project', async () => {
    const saved = await store.saveProjectConfig({
      creatorId,
      projectId,
      mode: 'live',
      config: {
        service_url: null,
        payment_paths: ['provider_checkout'],
        checkout_url: 'https://creator.example/checkout',
        params: {},
      },
      now,
      audit: audit('project_config_saved', 'project', projectId),
    });
    expect(saved.config.live.checkout_url).toBe(
      'https://creator.example/checkout',
    );
    expect(
      (await store.findProject(creatorId, projectId))?.config.live.checkout_url,
    ).toBe('https://creator.example/checkout');

    const cleared = await store.saveProjectConfig({
      creatorId,
      projectId,
      mode: 'live',
      config: {
        service_url: null,
        payment_paths: [],
        checkout_url: null,
        params: {},
      },
      now,
      audit: audit('project_config_saved', 'project', projectId),
    });
    expect(cleared.config.live.checkout_url).toBeNull();

    for (const checkoutUrl of [
      'http://creator.example/checkout',
      'https://user:secret@creator.example/checkout',
    ]) {
      await expect(
        store.saveProjectConfig({
          creatorId,
          projectId,
          mode: 'live',
          config: {
            service_url: null,
            payment_paths: ['provider_checkout'],
            checkout_url: checkoutUrl,
            params: {},
          },
          now,
          audit: audit('project_config_saved', 'project', projectId),
        }),
      ).rejects.toMatchObject({
        code: 'invalid_request',
        message: 'checkout page must be HTTPS without credentials',
      });
    }
  });

  it('creates, updates, publishes and lists tenant-scoped items', async () => {
    const planVersion = await createPlan();
    const created = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(planVersion.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });
    expect(created.publishedAt).toBeNull();

    await expect(
      store.createItem({
        creatorId,
        projectId,
        linkId: linkId(),
        item: item(planVersion.id),
        now,
        audit: audit('item_created', 'sellable_item', 'item-one'),
      }),
    ).rejects.toMatchObject({ code: 'conflict' });

    const updated = await store.updateItem({
      creatorId,
      projectId,
      itemId: created.id,
      changes: { product_ref: 'product-2' },
      now,
      audit: audit('item_updated', 'sellable_item', created.id),
    });
    expect(updated.productRef).toBe('product-2');

    const published = await store.publishItem({
      creatorId,
      projectId,
      itemId: created.id,
      displayMetadata: {
        name: 'Fetched',
        description: 'Fetched description',
        image_url: 'https://creator.example/fetched.png',
      },
      now,
      audit: audit('item_published', 'sellable_item', created.id),
    });
    expect(published.publishedAt).toEqual(now);
    expect(published.displayMetadata.name).toBe('Fetched');

    expect(await store.listItems(creatorId, projectId)).toHaveLength(1);
    expect(
      await store.findItem(
        '00000000-0000-0000-0000-000000000000',
        projectId,
        created.id,
      ),
    ).toBeNull();
    await expect(
      store.updateItem({
        creatorId,
        projectId,
        itemId: '00000000-0000-0000-0000-000000000000',
        changes: { product_ref: 'product-3' },
        now,
        audit: audit('item_updated', 'sellable_item', 'missing'),
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('lets two creators create the same item name', async () => {
    const firstPlan = await createPlan();
    const first = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(firstPlan.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });

    const secondCreator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const secondCreatorId = secondCreator.rows[0]!.id;
    const secondProjectId = await createDefaultProject(secondCreatorId);
    await pool.query<{ id: string }>(
      `INSERT INTO creator_connection
         (creator_id, project_id, endpoint_url, bearer_token_ciphertext)
       VALUES ($1, $2, 'https://creator.example/api', 'ciphertext')
       RETURNING id`,
      [secondCreatorId, secondProjectId],
    );
    const secondVersion = await pool.query<{ id: string }>(
      `INSERT INTO plan_version
         (creator_id, project_id, version, name, price_minor, currency, quota,
          quota_unit, validity_seconds, operation_costs)
       VALUES ($1, $2, 1, 'starter', 500, 'USD', 100, 'credits', 86400,
         '{"call":3}')
       RETURNING id`,
      [secondCreatorId, secondProjectId],
    );

    const secondServiceId = await createServiceForProject(
      secondProjectId,
      secondCreatorId,
      '/use',
    );
    const second = await store.createItem({
      creatorId: secondCreatorId,
      projectId: secondProjectId,
      linkId: linkId(),
      item: {
        ...item(secondVersion.rows[0]!.id, 'item-one', secondServiceId),
        project_id: secondProjectId,
      },
      now,
      audit: {
        ...audit('item_created', 'sellable_item', 'item-one'),
        actorId: secondCreatorId,
      },
    });

    expect(second.slug).toBe(first.slug);
    expect(second.linkId).not.toBe(first.linkId);
    expect(second.linkId).toMatch(/^[A-Za-z0-9_-]{12}$/);
  });

  it('lets one creator use the same item name in two projects', async () => {
    const firstPlan = await createPlan();
    const first = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(firstPlan.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });

    const secondProject = await store.createProject({
      creatorId,
      name: 'Second',
      now,
      audit: audit('project_created', 'project', creatorId),
    });
    await pool.query<{ id: string }>(
      `INSERT INTO creator_connection
         (creator_id, project_id, endpoint_url, bearer_token_ciphertext)
       VALUES ($1, $2, 'https://creator.example/api', 'ciphertext')
       RETURNING id`,
      [creatorId, secondProject.id],
    );
    const secondPlan = await store.createPlan({
      creatorId,
      projectId: secondProject.id,
      name: 'starter',
      plan: plan(),
      now,
      audit: audit('plan_created', 'plan_version', 'starter'),
    });
    const secondServiceId = await createServiceForProject(
      secondProject.id,
      creatorId,
      '/use',
    );
    const second = await store.createItem({
      creatorId,
      projectId: secondProject.id,
      linkId: linkId(),
      item: {
        ...item(secondPlan.id, 'item-one', secondServiceId),
        project_id: secondProject.id,
      },
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });

    expect(second.slug).toBe(first.slug);
    expect(second.projectId).toBe(secondProject.id);
    expect(second.linkId).not.toBe(first.linkId);
  });

  it('finds an item by id without a project inside the creator only', async () => {
    const planVersion = await createPlan();
    const created = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(planVersion.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });
    const otherProject = await store.createProject({
      creatorId,
      name: 'Second',
      now,
      audit: audit('project_created', 'project', creatorId),
    });

    expect((await store.findItem(creatorId, null, created.id))?.id).toBe(
      created.id,
    );
    expect(
      await store.findItem(creatorId, otherProject.id, created.id),
    ).toBeNull();
    expect(
      await store.findItem(
        '00000000-0000-0000-0000-000000000000',
        null,
        created.id,
      ),
    ).toBeNull();
  });

  it('refuses a second item with the same name in one project', async () => {
    const planVersion = await createPlan();
    await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(planVersion.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });

    await expect(
      store.createItem({
        creatorId,
        projectId,
        linkId: linkId(),
        item: item(planVersion.id),
        now,
        audit: audit('item_created', 'sellable_item', 'item-one'),
      }),
    ).rejects.toMatchObject({
      code: 'conflict',
      message: 'an item with this name already exists in this project',
    });
  });

  it('derives the item endpoint, connection and product reference from the project', async () => {
    const planVersion = await createPlan();
    const created = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: {
        ...item(planVersion.id, 'slug-default'),
        product_ref: '   ',
      },
      now,
      audit: audit('item_created', 'sellable_item', 'slug-default'),
    });
    expect(created.endpointUrl).toBe('https://creator.example/api');
    expect(created.creatorConnectionId).toBe(creatorConnectionId);
    expect(created.productRef).toBe('slug-default');

    const explicit = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: {
        ...item(planVersion.id, 'slug-explicit'),
        product_ref: ' product-x ',
      },
      now,
      audit: audit('item_created', 'sellable_item', 'slug-explicit'),
    });
    expect(explicit.productRef).toBe('product-x');

    const reset = await store.updateItem({
      creatorId,
      projectId,
      itemId: explicit.id,
      changes: { product_ref: '   ' },
      now,
      audit: audit('item_updated', 'sellable_item', explicit.id),
    });
    expect(reset.productRef).toBe('slug-explicit');
  });

  it('normalizes the derived endpoint and refuses an item without a project endpoint', async () => {
    const planVersion = await createPlan();
    const second = await store.createProject({
      creatorId,
      name: 'No endpoint',
      now,
      audit: audit('project_created', 'project', 'No endpoint'),
    });
    const barePlan = await store.createPlan({
      creatorId,
      projectId: second.id,
      name: 'bare',
      plan: plan(),
      now,
      audit: audit('plan_created', 'plan_version', 'bare'),
    });
    const bareService = await createServiceForProject(
      second.id,
      creatorId,
      '/bare',
    );
    await expect(
      store.createItem({
        creatorId,
        projectId: second.id,
        linkId: linkId(),
        item: item(barePlan.id, 'bare-item', bareService),
        now,
        audit: audit('item_created', 'sellable_item', 'bare-item'),
      }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'Set the Creator endpoint URL first.',
    });

    const created = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(planVersion.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });
    await pool.query(
      `UPDATE sellable_item SET creator_connection_id = NULL
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, created.id],
    );
    await pool.query(
      'DELETE FROM creator_connection WHERE creator_id = $1 AND project_id = $2',
      [creatorId, projectId],
    );
    await expect(
      store.updateItem({
        creatorId,
        projectId,
        itemId: created.id,
        changes: { service_id: defaultServiceId },
        now,
        audit: audit('item_updated', 'sellable_item', created.id),
      }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'Set the Creator endpoint URL first.',
    });

    await new PostgresConnectionStore(
      pool,
      createAesGcmEncryption('11'.repeat(32)),
    ).provisionCreator({
      creatorId,
      projectId,
      endpointUrl: 'https://host.example/',
      bearerToken: 'creator-secret-fixture',
      actorId: 'operator-test',
    });
    const canonical = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(planVersion.id, 'canonical'),
      now,
      audit: audit('item_created', 'sellable_item', 'canonical'),
    });
    expect(canonical.endpointUrl).toBe('https://host.example');
  });

  it('updates product_ref after the first order', async () => {
    const planVersion = await createPlan();
    const created = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(planVersion.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });
    await pool.query(
      `INSERT INTO commerce_order
        (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
         payment_status, fulfillment_status)
       VALUES ($1, $2, $3, $4, '{}', 'pending', 'awaiting_reservation')`,
      [creatorId, projectId, created.id, planVersion.id],
    );
    const renamed = await store.updateItem({
      creatorId,
      projectId,
      itemId: created.id,
      changes: { product_ref: 'product-2' },
      now,
      audit: audit('item_updated', 'sellable_item', created.id),
    });
    expect(renamed.productRef).toBe('product-2');
  });

  it('rejects a plan version owned by another creator', async () => {
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const foreignProjectId = await createDefaultProject(other.rows[0]!.id);
    const foreignPlan = await store.createPlan({
      creatorId: other.rows[0]!.id,
      projectId: foreignProjectId,
      name: 'foreign',
      plan: plan(),
      now,
      audit: audit('plan_created', 'plan_version', 'foreign'),
    });
    await expect(
      store.createItem({
        creatorId,
        projectId,
        linkId: linkId(),
        item: item(foreignPlan.id),
        now,
        audit: audit('item_created', 'sellable_item', 'item-one'),
      }),
    ).rejects.toMatchObject({ code: 'invalid_request' });
  });

  it('records the previous values of exactly the columns an item update changed', async () => {
    const first = await createPlan();
    const second = await store.addPlanVersion({
      creatorId,
      projectId,
      name: 'starter',
      plan: { ...plan(), priceMinor: 900, quota: 250 },
      now,
      audit: audit('plan_version_created', 'plan_version', 'starter'),
    });
    const created = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(first.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });

    const changes = {
      plan_version_id: second.id,
      product_ref: 'product-2',
    };
    await store.updateItem({
      creatorId,
      projectId,
      itemId: created.id,
      changes,
      now,
      audit: {
        ...audit('item_updated', 'sellable_item', created.id),
        after: changes,
      },
    });

    const rows = await pool.query<{
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
    }>(
      `SELECT before_state, after_state FROM audit_log
       WHERE creator_id = $1 AND action = 'item_updated' ORDER BY id`,
      [creatorId],
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]!.before_state).toEqual({
      plan_version_id: first.id,
      product_ref: 'product-1',
    });
    expect(rows.rows[0]!.after_state).toEqual({
      plan_version_id: second.id,
      product_ref: 'product-2',
    });
  });

  it('repoints an item across the project and refuses a version outside it', async () => {
    const first = await createPlan();
    const second = await store.addPlanVersion({
      creatorId,
      projectId,
      name: 'starter',
      plan: { ...plan(), priceMinor: 900, quota: 250 },
      now,
      audit: audit('plan_version_created', 'plan_version', 'starter'),
    });
    const otherPlan = await createPlan('other');
    const created = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(first.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });

    const repointed = await store.updateItem({
      creatorId,
      projectId,
      itemId: created.id,
      changes: { plan_version_id: second.id },
      now,
      audit: audit('item_updated', 'sellable_item', created.id),
    });
    expect(repointed.planVersionId).toBe(second.id);

    const moved = await store.updateItem({
      creatorId,
      projectId,
      itemId: created.id,
      changes: { plan_version_id: otherPlan.id },
      now,
      audit: audit('item_updated', 'sellable_item', created.id),
    });
    expect(moved.planVersionId).toBe(otherPlan.id);
    expect(
      (await store.findItem(creatorId, projectId, created.id))?.planVersionId,
    ).toBe(otherPlan.id);

    const audits = await pool.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM audit_log
       WHERE creator_id = $1 AND action = 'item_updated'`,
      [creatorId],
    );
    expect(audits.rows[0]!.count).toBe('2');

    const sibling = await store.createProject({
      creatorId,
      name: 'Sibling',
      now,
      audit: audit('project_created', 'project', creatorId),
    });
    const siblingPlan = await store.createPlan({
      creatorId,
      projectId: sibling.id,
      name: 'sibling',
      plan: plan(),
      now,
      audit: audit('plan_created', 'plan_version', 'sibling'),
    });
    await expect(
      store.updateItem({
        creatorId,
        projectId,
        itemId: created.id,
        changes: { plan_version_id: siblingPlan.id },
        now,
        audit: audit('item_updated', 'sellable_item', created.id),
      }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'plan version belongs to another project',
    });

    const otherCreator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const otherProjectId = await createDefaultProject(otherCreator.rows[0]!.id);
    const foreignPlan = await store.createPlan({
      creatorId: otherCreator.rows[0]!.id,
      projectId: otherProjectId,
      name: 'foreign',
      plan: plan(),
      now,
      audit: audit('plan_created', 'plan_version', 'foreign'),
    });
    await expect(
      store.updateItem({
        creatorId,
        projectId,
        itemId: created.id,
        changes: { plan_version_id: foreignPlan.id },
        now,
        audit: audit('item_updated', 'sellable_item', created.id),
      }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: "plan version is not the creator's",
    });
  });

  it('stores offer media links and returns empty defaults', async () => {
    const planVersion = await createPlan();
    const created = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(planVersion.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });
    expect(created.coverUrl).toBeNull();
    expect(created.videoUrl).toBeNull();
    expect(created.galleryUrls).toEqual([]);
    expect(created.galleryLayout).toBeNull();

    const media = {
      cover_url: 'https://img.example/cover.png',
      video_url: 'https://img.example/demo.mp4',
      gallery_urls: ['https://img.example/one.png'],
      gallery_layout: 'large' as const,
    };
    const updated = await store.updateItem({
      creatorId,
      projectId,
      itemId: created.id,
      changes: media,
      now,
      audit: audit('item_updated', 'sellable_item', created.id),
    });
    expect(updated.coverUrl).toBe(media.cover_url);
    expect(updated.videoUrl).toBe(media.video_url);
    expect(updated.galleryUrls).toEqual(media.gallery_urls);
    expect(updated.galleryLayout).toBe('large');
    const found = await store.findItem(creatorId, projectId, created.id);
    expect(found?.coverUrl).toBe(media.cover_url);
    expect(found?.videoUrl).toBe(media.video_url);
    expect(found?.galleryUrls).toEqual(media.gallery_urls);
    expect(found?.galleryLayout).toBe('large');
  });

  it("another creator's item cannot be edited", async () => {
    const planVersion = await createPlan();
    const created = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(planVersion.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });
    const otherCreator = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const otherProjectId = await createDefaultProject(otherCreator.rows[0]!.id);

    await expect(
      store.updateItem({
        creatorId: otherCreator.rows[0]!.id,
        projectId: otherProjectId,
        itemId: created.id,
        changes: { cover_url: 'https://img.example/cover.png' },
        now,
        audit: audit('item_updated', 'sellable_item', created.id),
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
    const found = await store.findItem(creatorId, projectId, created.id);
    expect(found?.coverUrl).toBeNull();
    expect(found?.videoUrl).toBeNull();
    expect(found?.galleryUrls).toEqual([]);
  });

  it('appends audit rows for plan, item and key writes', async () => {
    const planVersion = await createPlan();
    const created = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(planVersion.id),
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });
    await store.publishItem({
      creatorId,
      projectId,
      itemId: created.id,
      displayMetadata: item(planVersion.id).display_metadata,
      now,
      audit: audit('item_published', 'sellable_item', created.id),
    });
    const rows = await pool.query<{ entity_type: string; action: string }>(
      `SELECT entity_type, action FROM audit_log
       WHERE creator_id = $1 ORDER BY id`,
      [creatorId],
    );
    expect(rows.rows).toEqual([
      { entity_type: 'project', action: 'project_created' },
      { entity_type: 'plan_version', action: 'plan_created' },
      { entity_type: 'sellable_item', action: 'item_created' },
      { entity_type: 'sellable_item', action: 'item_published' },
    ]);
  });
});

suite('db offers integration', () => {
  function offersUseCases() {
    return createOfferUseCases({
      store,
      hashToken: (raw: string) => `hashed:${raw}`,
      now: () => now,
    });
  }

  function planBody() {
    return {
      project_id: projectId,
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
    };
  }

  it('makes a new plan version current and supersedes exactly one', async () => {
    const useCases = offersUseCases();
    const first = await useCases.createPlan(creatorId, projectId, {
      name: 'starter',
      ...planBody(),
    });
    const second = await useCases.addPlanVersion(
      creatorId,
      projectId,
      'starter',
      {
        project_id: projectId,
        price_minor: 900,
        currency: 'USD',
        quota: 250,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: { call: 3 },
      },
    );

    const versions = await store.listPlans(creatorId, projectId);
    expect(
      versions.map(({ version, current }) => ({ version, current })),
    ).toEqual([
      { version: 2, current: true },
      { version: 1, current: false },
    ]);
    expect(versions.filter((version) => version.current)).toHaveLength(1);

    // Every version keeps the numbers it was created with.
    const original = versions.find((version) => version.version === 1)!;
    expect(original.priceMinor).toBe(500);
    expect(original.quota).toBe(100);

    const pointer = await pool.query<{ plan_version_id: string }>(
      `SELECT plan_version_id FROM plan_current
       WHERE creator_id = $1 AND name = 'starter'`,
      [creatorId],
    );
    expect(pointer.rows).toEqual([{ plan_version_id: second.id }]);

    const audits = await pool.query<{
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
    }>(
      `SELECT before_state, after_state FROM audit_log
       WHERE creator_id = $1 AND action = 'plan_version_created'`,
      [creatorId],
    );
    expect(audits.rows).toHaveLength(1);
    expect(audits.rows[0]!.before_state).toEqual({
      version: 1,
      plan_version_id: first.id,
    });
    expect(audits.rows[0]!.after_state).toMatchObject({
      name: 'starter',
      version: 2,
      superseded_version: 1,
      superseded_plan_version_id: first.id,
    });
  });

  it('moves every offer on a plan to a new version and records the moved offers', async () => {
    const useCases = offersUseCases();
    const first = await useCases.createPlan(creatorId, projectId, {
      name: 'starter',
      ...planBody(),
    });
    const growth = await useCases.createPlan(creatorId, projectId, {
      name: 'growth',
      ...planBody(),
    });
    const starterOffer = await useCases.createItem(
      creatorId,
      projectId,
      item(first.id, 'starter-one'),
    );
    const growthOffer = await useCases.createItem(
      creatorId,
      projectId,
      item(growth.id, 'growth-one'),
    );

    const otherProject = await store.createProject({
      creatorId,
      name: 'Second',
      now,
      audit: audit('project_created', 'project', 'Second'),
    });
    await provisionEndpoint(otherProject.id, 'https://creator.example/second');
    const otherService = await createServiceForProject(
      otherProject.id,
      creatorId,
      '/second',
    );
    const otherPlan = await useCases.createPlan(creatorId, otherProject.id, {
      name: 'starter',
      ...planBody(),
    });
    const otherOffer = await useCases.createItem(creatorId, otherProject.id, {
      ...item(otherPlan.id, 'other-one', otherService),
      project_id: otherProject.id,
    });

    const second = await useCases.addPlanVersion(
      creatorId,
      projectId,
      'starter',
      {
        project_id: projectId,
        price_minor: 900,
        currency: 'USD',
        quota: 250,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: { call: 3 },
      },
    );
    expect(second).toMatchObject({ version: 2, current: true, items: 1 });
    expect(
      (await store.findItem(creatorId, projectId, starterOffer.id))
        ?.planVersionId,
    ).toBe(second.id);
    expect(
      (await store.findItem(creatorId, projectId, growthOffer.id))
        ?.planVersionId,
    ).toBe(growth.id);
    expect(
      (await store.findItem(creatorId, otherProject.id, otherOffer.id))
        ?.planVersionId,
    ).toBe(otherPlan.id);

    const olderOffer = await useCases.createItem(
      creatorId,
      projectId,
      item(first.id, 'starter-two'),
    );
    const third = await useCases.addPlanVersion(
      creatorId,
      projectId,
      'starter',
      {
        project_id: projectId,
        price_minor: 1200,
        currency: 'USD',
        quota: 300,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: { call: 3 },
      },
    );
    expect(third).toMatchObject({ version: 3, current: true, items: 2 });
    for (const offer of [starterOffer, olderOffer]) {
      expect(
        (await store.findItem(creatorId, projectId, offer.id))?.planVersionId,
      ).toBe(third.id);
    }
    expect(
      (await store.findItem(creatorId, projectId, growthOffer.id))
        ?.planVersionId,
    ).toBe(growth.id);
    expect(
      (await store.findItem(creatorId, otherProject.id, otherOffer.id))
        ?.planVersionId,
    ).toBe(otherPlan.id);

    const audits = await pool.query<{
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
    }>(
      `SELECT before_state, after_state FROM audit_log
       WHERE creator_id = $1 AND action = 'plan_version_created'
         AND entity_id = $2`,
      [creatorId, third.id],
    );
    expect(audits.rows).toHaveLength(1);
    expect(audits.rows[0]!.after_state).toMatchObject({
      name: 'starter',
      version: 3,
      superseded_version: 2,
      superseded_plan_version_id: second.id,
      moved_offer_ids: [starterOffer.id, olderOffer.id].sort(),
      moved_offer_count: 2,
    });
  });

  it('rolls a plan back to an older version and moves the plan offers', async () => {
    const useCases = offersUseCases();
    const first = await useCases.createPlan(creatorId, projectId, {
      name: 'starter',
      ...planBody(),
    });
    const growth = await useCases.createPlan(creatorId, projectId, {
      name: 'growth',
      ...planBody(),
    });
    const second = await useCases.addPlanVersion(
      creatorId,
      projectId,
      'starter',
      {
        project_id: projectId,
        price_minor: 900,
        currency: 'USD',
        quota: 250,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: { call: 3 },
      },
    );
    const created = await useCases.createItem(
      creatorId,
      projectId,
      item(second.id, 'item-one'),
    );
    const growthOffer = await useCases.createItem(
      creatorId,
      projectId,
      item(growth.id, 'growth-one'),
    );
    const versionsBefore = await pool.query(
      `SELECT * FROM plan_version WHERE creator_id = $1 ORDER BY version`,
      [creatorId],
    );
    const order = await pool.query<{ id: string }>(
      `INSERT INTO commerce_order
        (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
         payment_status, fulfillment_status)
       VALUES ($1, $2, $3, $4, $5, 'paid', 'fulfilled')
       RETURNING id`,
      [
        creatorId,
        projectId,
        created.id,
        second.id,
        JSON.stringify({
          plan_version_id: second.id,
          price_minor: 900,
          quota: 250,
        }),
      ],
    );
    await pool.query(
      `INSERT INTO entitlement
        (creator_id, project_id, order_id, plan_version_id, quota, expires_at,
         access_secret_hash)
       VALUES ($1, $2, $3, $4, 250, now() + interval '1 day', repeat('a', 64))`,
      [creatorId, projectId, order.rows[0]!.id, second.id],
    );
    const ordersBefore = await pool.query(
      `SELECT id, sellable_item_id, plan_version_id, snapshot, payment_status,
              fulfillment_status
       FROM commerce_order WHERE creator_id = $1 ORDER BY id`,
      [creatorId],
    );
    const entitlementsBefore = await pool.query(
      `SELECT id, order_id, plan_version_id, quota FROM entitlement
       WHERE creator_id = $1 ORDER BY id`,
      [creatorId],
    );

    const rolled = await useCases.rollbackPlan(
      creatorId,
      projectId,
      'starter',
      1,
    );
    expect(rolled).toMatchObject({
      id: first.id,
      version: 1,
      current: true,
      items: 1,
    });

    const pointer = await pool.query<{ plan_version_id: string }>(
      `SELECT plan_version_id FROM plan_current
       WHERE creator_id = $1 AND name = 'starter'`,
      [creatorId],
    );
    expect(pointer.rows[0]!.plan_version_id).toBe(rolled.id);

    const versionsAfter = await pool.query(
      `SELECT * FROM plan_version WHERE creator_id = $1 ORDER BY version`,
      [creatorId],
    );
    expect(versionsAfter.rows).toEqual(versionsBefore.rows);

    const movedItem = await store.findItem(creatorId, projectId, created.id);
    expect(movedItem?.planVersionId).toBe(first.id);
    const untouchedItem = await store.findItem(
      creatorId,
      projectId,
      growthOffer.id,
    );
    expect(untouchedItem?.planVersionId).toBe(growth.id);
    const ordersAfter = await pool.query(
      `SELECT id, sellable_item_id, plan_version_id, snapshot, payment_status,
              fulfillment_status
       FROM commerce_order WHERE creator_id = $1 ORDER BY id`,
      [creatorId],
    );
    expect(ordersAfter.rows).toEqual(ordersBefore.rows);
    const entitlementsAfter = await pool.query(
      `SELECT id, order_id, plan_version_id, quota FROM entitlement
       WHERE creator_id = $1 ORDER BY id`,
      [creatorId],
    );
    expect(entitlementsAfter.rows).toEqual(entitlementsBefore.rows);

    const audits = await pool.query<{
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
    }>(
      `SELECT before_state, after_state FROM audit_log
       WHERE creator_id = $1 AND action = 'plan_rolled_back'`,
      [creatorId],
    );
    expect(audits.rows).toHaveLength(1);
    expect(audits.rows[0]!.before_state).toEqual({
      version: 2,
      plan_version_id: second.id,
    });
    expect(audits.rows[0]!.after_state).toMatchObject({
      name: 'starter',
      version: 1,
      replaced_version: 2,
      replaced_plan_version_id: second.id,
      moved_offer_ids: [created.id],
      moved_offer_count: 1,
    });
  });

  it("refuses a rollback to the current, an unknown or another creator's version", async () => {
    const useCases = offersUseCases();
    const first = await useCases.createPlan(creatorId, projectId, {
      name: 'starter',
      ...planBody(),
    });
    const second = await useCases.addPlanVersion(
      creatorId,
      projectId,
      'starter',
      {
        project_id: projectId,
        price_minor: 900,
        currency: 'USD',
        quota: 250,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: { call: 3 },
      },
    );
    const offer = await useCases.createItem(
      creatorId,
      projectId,
      item(second.id, 'item-one'),
    );

    await expect(
      useCases.rollbackPlan(creatorId, projectId, 'starter', second.version),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'version is already current',
    });
    await expect(
      useCases.rollbackPlan(creatorId, projectId, 'starter', 99),
    ).rejects.toMatchObject({
      code: 'not_found',
      message: 'plan version not found',
    });

    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const otherProjectId = await createDefaultProject(other.rows[0]!.id);
    await store.createPlan({
      creatorId: other.rows[0]!.id,
      projectId: otherProjectId,
      name: 'starter',
      plan: plan(),
      now,
      audit: audit('plan_created', 'plan_version', 'starter'),
    });
    const foreignVersion = await store.addPlanVersion({
      creatorId: other.rows[0]!.id,
      projectId: otherProjectId,
      name: 'starter',
      plan: { ...plan(), priceMinor: 1500 },
      now,
      audit: audit('plan_version_created', 'plan_version', 'starter'),
    });
    await store.addPlanVersion({
      creatorId: other.rows[0]!.id,
      projectId: otherProjectId,
      name: 'starter',
      plan: { ...plan(), priceMinor: 2000 },
      now,
      audit: audit('plan_version_created', 'plan_version', 'starter'),
    });
    expect(foreignVersion.version).toBe(2);
    await expect(
      useCases.rollbackPlan(creatorId, projectId, 'starter', 3),
    ).rejects.toMatchObject({
      code: 'not_found',
      message: 'plan version not found',
    });

    const pointer = await pool.query<{ plan_version_id: string }>(
      `SELECT plan_version_id FROM plan_current
       WHERE creator_id = $1 AND name = 'starter'`,
      [creatorId],
    );
    expect(pointer.rows[0]!.plan_version_id).toBe(second.id);
    expect(pointer.rows[0]!.plan_version_id).not.toBe(first.id);
    expect(
      (await store.findItem(creatorId, projectId, offer.id))?.planVersionId,
    ).toBe(second.id);
    const audits = await pool.query(
      `SELECT 1 FROM audit_log
       WHERE creator_id = $1 AND action = 'plan_rolled_back'`,
      [creatorId],
    );
    expect(audits.rowCount).toBe(0);
  });

  it('renames every version and the current pointer while keeping version terms immutable', async () => {
    const useCases = offersUseCases();
    const first = await useCases.createPlan(creatorId, projectId, {
      name: 'starter',
      ...planBody(),
    });
    const second = await useCases.addPlanVersion(
      creatorId,
      projectId,
      'starter',
      {
        project_id: projectId,
        price_minor: 900,
        currency: 'USD',
        quota: 250,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: { call: 3 },
      },
    );
    const heldItem = await useCases.createItem(
      creatorId,
      projectId,
      item(first.id, 'item-one'),
    );

    const renamed = await useCases.renamePlan(creatorId, projectId, 'starter', {
      project_id: projectId,
      name: '  Growth  ',
    });
    expect(renamed).toMatchObject({
      id: second.id,
      name: 'Growth',
      version: 2,
      current: true,
    });

    const versions = await pool.query<{ name: string; version: number }>(
      `SELECT name, version FROM plan_version
       WHERE creator_id = $1 AND project_id = $2 ORDER BY version`,
      [creatorId, projectId],
    );
    expect(versions.rows).toEqual([
      { name: 'Growth', version: 1 },
      { name: 'Growth', version: 2 },
    ]);
    const pointers = await pool.query<{
      name: string;
      plan_version_id: string;
    }>(
      `SELECT name, plan_version_id FROM plan_current
       WHERE creator_id = $1 AND project_id = $2`,
      [creatorId, projectId],
    );
    expect(pointers.rows).toEqual([
      { name: 'Growth', plan_version_id: second.id },
    ]);

    // An offer keeps pointing at the same version id after the rename.
    const heldAfter = await useCases.getItem(creatorId, projectId, heldItem.id);
    expect(heldAfter.item.plan_version_id).toBe(first.id);
    expect(heldAfter.plan_version.name).toBe('Growth');

    const audits = await pool.query<{
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
      project_id: string;
    }>(
      `SELECT before_state, after_state, project_id FROM audit_log
       WHERE creator_id = $1 AND action = 'plan_renamed'`,
      [creatorId],
    );
    expect(audits.rows).toEqual([
      {
        before_state: { name: 'starter' },
        after_state: { name: 'Growth' },
        project_id: projectId,
      },
    ]);

    await expect(
      pool.query(
        `UPDATE plan_version SET price_minor = price_minor + 1 WHERE id = $1`,
        [first.id],
      ),
    ).rejects.toThrow('plan_version is immutable');
  });

  it('refuses a rename collision, missing plan or another project or creator', async () => {
    const useCases = offersUseCases();
    await useCases.createPlan(creatorId, projectId, {
      name: 'starter',
      ...planBody(),
    });
    await useCases.createPlan(creatorId, projectId, {
      name: 'growth',
      ...planBody(),
    });
    const second = await store.createProject({
      creatorId,
      name: 'Second',
      now,
      audit: audit('project_created', 'project', 'Second'),
    });
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const otherProjectId = await createDefaultProject(other.rows[0]!.id);
    await store.createPlan({
      creatorId: other.rows[0]!.id,
      projectId: otherProjectId,
      name: 'starter',
      plan: plan(),
      now,
      audit: audit('plan_created', 'plan_version', 'starter'),
    });

    await expect(
      useCases.renamePlan(creatorId, projectId, 'starter', {
        project_id: projectId,
        name: 'growth',
      }),
    ).rejects.toMatchObject({
      code: 'conflict',
      message: 'a plan named "growth" already exists in this project',
    });
    await expect(
      useCases.renamePlan(creatorId, projectId, 'missing', {
        project_id: projectId,
        name: 'other',
      }),
    ).rejects.toMatchObject({
      code: 'not_found',
      message: 'plan not found',
    });
    await expect(
      useCases.renamePlan(creatorId, second.id, 'starter', {
        project_id: second.id,
        name: 'other',
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      useCases.renamePlan(creatorId, otherProjectId, 'starter', {
        project_id: otherProjectId,
        name: 'other',
      }),
    ).rejects.toMatchObject({ code: 'not_found' });

    const plans = await store.listPlans(creatorId, projectId);
    expect(plans.map((plan) => plan.name).sort()).toEqual([
      'growth',
      'starter',
    ]);
    const foreign = await store.listPlans(other.rows[0]!.id, otherProjectId);
    expect(foreign.map((plan) => plan.name)).toEqual(['starter']);
    const audits = await pool.query(
      `SELECT 1 FROM audit_log WHERE action = 'plan_renamed'`,
    );
    expect(audits.rowCount).toBe(0);
  });

  it('deletes an unreferenced plan with every version and its current pointer', async () => {
    const useCases = offersUseCases();
    await useCases.createPlan(creatorId, projectId, {
      name: 'starter',
      ...planBody(),
    });
    const second = await useCases.addPlanVersion(
      creatorId,
      projectId,
      'starter',
      {
        project_id: projectId,
        price_minor: 900,
        currency: 'USD',
        quota: 250,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operations: { call: 3 },
      },
    );
    await useCases.createPlan(creatorId, projectId, {
      name: 'growth',
      ...planBody(),
    });
    const secondProject = await store.createProject({
      creatorId,
      name: 'Second',
      now,
      audit: audit('project_created', 'project', 'Second'),
    });
    await useCases.createPlan(creatorId, secondProject.id, {
      name: 'starter',
      ...planBody(),
    });

    const deleted = await useCases.deletePlan(creatorId, projectId, 'starter');
    expect(deleted).toEqual({ name: 'starter', versions: 2 });

    expect(
      (await store.listPlans(creatorId, projectId)).map((plan) => plan.name),
    ).toEqual(['growth']);
    const remaining = await pool.query<{ name: string }>(
      `SELECT name FROM plan_version
       WHERE creator_id = $1 AND project_id = $2`,
      [creatorId, projectId],
    );
    expect(remaining.rows).toEqual([{ name: 'growth' }]);
    const pointers = await pool.query<{ name: string }>(
      `SELECT name FROM plan_current
       WHERE creator_id = $1 AND project_id = $2`,
      [creatorId, projectId],
    );
    expect(pointers.rows).toEqual([{ name: 'growth' }]);

    // A plan with the same name in another project is not touched.
    expect(
      (await store.listPlans(creatorId, secondProject.id)).map(
        (plan) => plan.name,
      ),
    ).toEqual(['starter']);

    const audits = await pool.query<{
      entity_id: string;
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
      project_id: string;
    }>(
      `SELECT entity_id, before_state, after_state, project_id FROM audit_log
       WHERE creator_id = $1 AND action = 'plan_deleted'`,
      [creatorId],
    );
    expect(audits.rows).toEqual([
      {
        entity_id: second.id,
        before_state: { name: 'starter', versions: [1, 2] },
        after_state: {},
        project_id: projectId,
      },
    ]);

    await expect(
      useCases.deletePlan(creatorId, projectId, 'starter'),
    ).rejects.toMatchObject({ code: 'not_found', message: 'plan not found' });
  });

  it('refuses to delete a plan an offer still names and deletes nothing', async () => {
    const useCases = offersUseCases();
    const version = await useCases.createPlan(creatorId, projectId, {
      name: 'starter',
      ...planBody(),
    });
    await useCases.createItem(creatorId, projectId, item(version.id, 'item-b'));
    await useCases.createItem(creatorId, projectId, item(version.id, 'item-a'));

    const attempt = useCases.deletePlan(creatorId, projectId, 'starter');
    await expect(attempt).rejects.toBeInstanceOf(PlanInUseError);
    await expect(attempt).rejects.toMatchObject({
      itemSlugs: ['item-a', 'item-b'],
      message: 'an offer still names this plan: item-a, item-b',
    });

    expect(
      (await store.listPlans(creatorId, projectId)).map((plan) => plan.name),
    ).toEqual(['starter']);
    const pointers = await pool.query(
      `SELECT 1 FROM plan_current
       WHERE creator_id = $1 AND project_id = $2 AND name = 'starter'`,
      [creatorId, projectId],
    );
    expect(pointers.rowCount).toBe(1);
    const audits = await pool.query(
      `SELECT 1 FROM audit_log WHERE action = 'plan_deleted'`,
    );
    expect(audits.rowCount).toBe(0);
  });

  it('refuses to delete a plan referenced by orders or entitlements', async () => {
    const useCases = offersUseCases();
    const target = await useCases.createPlan(creatorId, projectId, {
      name: 'starter',
      ...planBody(),
    });
    const keep = await useCases.createPlan(creatorId, projectId, {
      name: 'growth',
      ...planBody(),
    });
    // The item belongs to another plan so the offer check does not fire; the
    // stored order and entitlement still reference the target.
    const otherItem = await useCases.createItem(
      creatorId,
      projectId,
      item(keep.id, 'other-item'),
    );
    const order = await pool.query<{ id: string }>(
      `INSERT INTO commerce_order
        (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
         payment_status, fulfillment_status)
       VALUES ($1, $2, $3, $4, '{}', 'paid', 'fulfilled')
       RETURNING id`,
      [creatorId, projectId, otherItem.id, target.id],
    );
    await pool.query(
      `INSERT INTO entitlement
        (creator_id, project_id, order_id, plan_version_id, quota, expires_at,
         access_secret_hash)
       VALUES ($1, $2, $3, $4, 100, now() + interval '1 day', repeat('a', 64))`,
      [creatorId, projectId, order.rows[0]!.id, target.id],
    );
    await expect(
      useCases.deletePlan(creatorId, projectId, 'starter'),
    ).rejects.toMatchObject({
      code: 'conflict',
      message:
        'This plan cannot be deleted because stored records still reference its versions: 1 order, 1 entitlement.',
    });

    expect(
      (await store.listPlans(creatorId, projectId)).map((plan) => plan.name),
    ).toEqual(['growth', 'starter']);
    const pointers = await pool.query(
      `SELECT 1 FROM plan_current
       WHERE creator_id = $1 AND project_id = $2 AND name = 'starter'`,
      [creatorId, projectId],
    );
    expect(pointers.rowCount).toBe(1);
    const audits = await pool.query(
      `SELECT 1 FROM audit_log WHERE action = 'plan_deleted'`,
    );
    expect(audits.rowCount).toBe(0);
  });

  it('scopes endpoints, plans and items to one project and hides another', async () => {
    const useCases = offersUseCases();
    const second = await store.createProject({
      creatorId,
      name: 'Second',
      now,
      audit: audit('project_created', 'project', 'Second'),
    });

    const created = await useCases.createPlan(creatorId, projectId, {
      name: 'project-a-plan',
      ...planBody(),
    });
    const createdItem = await useCases.createItem(
      creatorId,
      projectId,
      item(created.id, 'item-a'),
    );
    const connection = await pool.query<{ project_id: string }>(
      'SELECT project_id FROM creator_connection WHERE id = $1',
      [creatorConnectionId],
    );

    expect(created.project_id).toBe(projectId);
    expect(createdItem.project_id).toBe(projectId);
    expect(connection.rows[0]!.project_id).toBe(projectId);

    // Project B exists, but nothing in it appears in any B read.
    expect(await useCases.listPlans(creatorId, second.id)).toEqual([]);
    expect(await useCases.listItems(creatorId, second.id)).toEqual([]);
    const bConnections = await pool.query(
      `SELECT 1 FROM creator_connection
       WHERE creator_id = $1 AND project_id = $2`,
      [creatorId, second.id],
    );
    expect(bConnections.rowCount).toBe(0);
    expect(
      JSON.stringify(await useCases.listPlans(creatorId, second.id)),
    ).not.toContain(created.id);
    expect(
      JSON.stringify(await useCases.listItems(creatorId, second.id)),
    ).not.toContain(createdItem.id);

    // Another creator's project id is not visible as this creator's project.
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const otherProjectId = await createDefaultProject(other.rows[0]!.id);
    expect(await useCases.getProject(creatorId, otherProjectId)).toBeNull();
  });

  it('creates, renames and archives a project and audits each change', async () => {
    const useCases = offersUseCases();
    const created = await useCases.createProject(creatorId, {
      name: 'Billing',
    });
    expect(created).toMatchObject({ name: 'Billing', status: 'sandbox' });
    await expect(
      useCases.createProject(creatorId, { name: 'Billing' }),
    ).rejects.toMatchObject({ code: 'conflict' });

    const renamed = await useCases.renameProject(creatorId, created.id, {
      name: 'Billing 2',
    });
    expect(renamed.name).toBe('Billing 2');

    const archived = await useCases.archiveProject(creatorId, created.id);
    expect(archived.status).toBe('archived');
    const again = await useCases.archiveProject(creatorId, created.id);
    expect(again.status).toBe('archived');

    const restored = await useCases.unarchiveProject(creatorId, created.id);
    expect(restored.status).toBe('sandbox');
    const restoredAgain = await useCases.unarchiveProject(
      creatorId,
      created.id,
    );
    expect(restoredAgain.status).toBe('sandbox');

    const rows = await pool.query<{ action: string }>(
      `SELECT action FROM audit_log
       WHERE creator_id = $1 AND entity_type = 'project' AND entity_id = $2
       ORDER BY id`,
      [creatorId, created.id],
    );
    expect(rows.rows.map((row) => row.action)).toEqual([
      'project_created',
      'project_renamed',
      'project_archived',
      'project_unarchived',
    ]);
  });

  it('refuses every selling write in an archived project and restores writes on unarchive', async () => {
    const useCases = offersUseCases();
    const planVersion = await useCases.createPlan(creatorId, projectId, {
      name: 'starter',
      ...planBody(),
    });
    await useCases.addPlanVersion(creatorId, projectId, 'starter', {
      project_id: projectId,
      price_minor: 900,
      currency: 'USD',
      quota: 250,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
    });
    const itemBody = item(planVersion.id);
    const created = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: itemBody,
      now,
      audit: audit('item_created', 'sellable_item', 'item-one'),
    });
    await useCases.archiveProject(creatorId, projectId);

    const counts = await pool.query<{
      plans: number;
      items: number;
      option_rows: number;
      audits: number;
    }>(
      `SELECT
         (SELECT count(*)::int FROM plan_version
           WHERE creator_id = $1 AND project_id = $2) AS plans,
         (SELECT count(*)::int FROM sellable_item
           WHERE creator_id = $1 AND project_id = $2) AS items,
         (SELECT count(*)::int FROM offer_option
           WHERE creator_id = $1 AND project_id = $2) AS option_rows,
         (SELECT count(*)::int FROM audit_log
           WHERE creator_id = $1) AS audits`,
      [creatorId, projectId],
    );
    const beforeItem = await pool.query(
      `SELECT product_ref, published_at FROM sellable_item WHERE id = $1`,
      [created.id],
    );
    const refused = {
      code: 'project_archived',
      message: 'The project is archived.',
    };
    const {
      project_id: _projectId,
      plan_version_id: _planVersionId,
      ...offerItem
    } = item(planVersion.id, 'item-two');
    void _projectId;
    void _planVersionId;
    const attempt = (promise: Promise<unknown>) =>
      expect(promise).rejects.toMatchObject(refused);

    await attempt(
      store.saveOfferOptions({
        creatorId,
        projectId,
        options: {
          currencies: ['USD'],
          quota_units: ['credits'],
          validity_presets: [2_592_000],
          operation_names: ['generate'],
        },
        now,
        audit: audit('offer_options_saved', 'offer_option', projectId),
      }),
    );
    await attempt(
      store.createPlan({
        creatorId,
        projectId,
        name: 'growth',
        plan: plan(),
        now,
        audit: audit('plan_created', 'plan_version', 'growth'),
      }),
    );
    await attempt(
      store.addPlanVersion({
        creatorId,
        projectId,
        name: 'starter',
        plan: plan(),
        now,
        audit: audit('plan_version_created', 'plan_version', 'starter'),
      }),
    );
    await attempt(
      store.rollbackPlan({
        creatorId,
        projectId,
        name: 'starter',
        version: 1,
        now,
        audit: audit('plan_rolled_back', 'plan_version', planVersion.id),
      }),
    );
    await attempt(
      store.createOffer({
        creatorId,
        projectId,
        name: 'growth',
        plan: plan(),
        item: offerItem,
        linkId: linkId(),
        now,
        planAudit: audit('plan_created', 'plan_version', 'growth'),
        itemAudit: audit('item_created', 'sellable_item', 'item-two'),
      }),
    );
    await attempt(
      store.createItem({
        creatorId,
        projectId,
        linkId: linkId(),
        item: item(planVersion.id, 'item-three'),
        now,
        audit: audit('item_created', 'sellable_item', 'item-three'),
      }),
    );
    await attempt(
      store.updateItem({
        creatorId,
        projectId,
        itemId: created.id,
        changes: { product_ref: 'product-2' },
        now,
        audit: audit('item_updated', 'sellable_item', created.id),
      }),
    );
    await attempt(
      store.publishItem({
        creatorId,
        projectId,
        itemId: created.id,
        displayMetadata: {
          name: 'Fetched',
          description: 'Fetched description',
          image_url: 'https://creator.example/fetched.png',
        },
        now,
        audit: audit('item_published', 'sellable_item', created.id),
      }),
    );

    const afterCounts = await pool.query<{
      plans: number;
      items: number;
      option_rows: number;
      audits: number;
    }>(
      `SELECT
         (SELECT count(*)::int FROM plan_version
           WHERE creator_id = $1 AND project_id = $2) AS plans,
         (SELECT count(*)::int FROM sellable_item
           WHERE creator_id = $1 AND project_id = $2) AS items,
         (SELECT count(*)::int FROM offer_option
           WHERE creator_id = $1 AND project_id = $2) AS option_rows,
         (SELECT count(*)::int FROM audit_log
           WHERE creator_id = $1) AS audits`,
      [creatorId, projectId],
    );
    expect(afterCounts.rows).toEqual(counts.rows);
    const afterItem = await pool.query(
      `SELECT product_ref, published_at FROM sellable_item WHERE id = $1`,
      [created.id],
    );
    expect(afterItem.rows).toEqual(beforeItem.rows);

    expect(await useCases.listProjects(creatorId)).toEqual([
      expect.objectContaining({ id: projectId, status: 'archived' }),
    ]);
    expect(await useCases.getProject(creatorId, projectId)).toMatchObject({
      id: projectId,
      status: 'archived',
    });
    expect(await useCases.listPlans(creatorId, projectId)).toHaveLength(2);
    const detail = await useCases.getPlan(creatorId, projectId, planVersion.id);
    expect(detail.plan).toMatchObject({ name: 'starter', current: true });
    expect(detail.versions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: planVersion.id, version: 1 }),
      ]),
    );
    expect(await useCases.listItems(creatorId, projectId)).toHaveLength(1);
    expect(
      await useCases.getItem(creatorId, projectId, created.id),
    ).toMatchObject({ item: { id: created.id, product_ref: 'product-1' } });
    expect(
      await useCases.previewItem(creatorId, projectId, created.id),
    ).toMatchObject({ slug: 'item-one' });
    expect(await useCases.listCoupons(creatorId)).toEqual([]);

    const restored = await useCases.unarchiveProject(creatorId, projectId);
    expect(restored.status).toBe('sandbox');
    const auditRows = await pool.query<{
      action: string;
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
    }>(
      `SELECT action, before_state, after_state FROM audit_log
       WHERE creator_id = $1 AND action = 'project_unarchived'
       ORDER BY id`,
      [creatorId],
    );
    expect(auditRows.rows).toEqual([
      {
        action: 'project_unarchived',
        before_state: { status: 'archived' },
        after_state: { status: 'sandbox' },
      },
    ]);

    const createdAfter = await useCases.createItem(
      creatorId,
      projectId,
      item(planVersion.id, 'item-after'),
    );
    expect(createdAfter.slug).toBe('item-after');
    const edited = await useCases.updateItem(creatorId, projectId, created.id, {
      project_id: projectId,
      display_metadata: {
        name: 'Edited',
        description: 'Edited item',
        image_url: 'https://creator.example/edited.png',
      },
    });
    expect(edited.display_metadata.name).toBe('Edited');
    const published = await useCases.publishItem(
      creatorId,
      projectId,
      created.id,
    );
    expect(published.published_at).toBe(now.toISOString());
    const growth = await useCases.createPlan(creatorId, projectId, {
      name: 'growth',
      ...planBody(),
    });
    expect(growth.name).toBe('growth');
  });

  it('seeds a project option set from the template and leaves saved plans unchanged', async () => {
    const useCases = offersUseCases();
    const created = await useCases.createProject(creatorId, {
      name: 'Options',
    });
    expect(await useCases.getOfferOptions(creatorId, created.id)).toMatchObject(
      {
        currencies: [
          'USD',
          'EUR',
          'GBP',
          'JPY',
          'CAD',
          'AUD',
          'CHF',
          'CNY',
          'INR',
          'BRL',
        ],
        quota_units: ['credits', 'requests', 'tokens', 'minutes'],
        validity_presets: [2_592_000, 7_776_000, 31_536_000],
        operation_names: ['generate', 'analyze', 'render'],
        updated_at: expect.any(String),
      },
    );

    const planBefore = await useCases.createPlan(creatorId, created.id, {
      ...planBody(),
      project_id: created.id,
      name: 'starter',
      currency: 'USD',
    });
    await useCases.saveOfferOptions(creatorId, created.id, {
      currencies: ['JPY'],
      quota_units: ['seconds'],
      validity_presets: [60],
      operation_names: ['run'],
    });
    expect(
      (await useCases.getOfferOptions(creatorId, created.id)).currencies,
    ).toEqual(['JPY']);
    const saved = (await useCases.listPlans(creatorId, created.id)).find(
      (plan) => plan.id === planBefore.id,
    );
    expect(saved?.currency).toBe('USD');
  });

  it('stores project services per project with unique paths and audit', async () => {
    const useCases = offersUseCases();
    const first = await useCases.createProject(creatorId, {
      name: 'Services',
    });
    const second = await useCases.createProject(creatorId, {
      name: 'Other services',
    });
    await provisionEndpoint(first.id, 'https://first.example/api');
    await provisionEndpoint(second.id, 'https://second.example/api');
    const created = await useCases.createProjectService(creatorId, first.id, {
      name: 'Credit lookup',
      path: '/use/',
    });
    expect(created).toMatchObject({
      project_id: first.id,
      name: 'Credit lookup',
      path: '/use/',
      normalized_path: '/use',
      service_url: 'https://first.example/use',
      linked_offers: 0,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    });
    expect(await useCases.listProjectServices(creatorId, first.id)).toEqual([
      created,
    ]);

    await expect(
      useCases.createProjectService(creatorId, first.id, {
        name: 'Credit lookup',
        path: '/other',
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      useCases.createProjectService(creatorId, first.id, {
        name: 'Same path',
        path: '/use',
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      useCases.createProjectService(creatorId, second.id, {
        name: 'Credit lookup',
        path: '/other',
      }),
    ).resolves.toMatchObject({
      project_id: second.id,
      path: '/other',
      normalized_path: '/other',
      service_url: 'https://second.example/other',
    });

    const secondService = await useCases.createProjectService(
      creatorId,
      first.id,
      {
        name: 'Other',
        path: '/other',
      },
    );
    await expect(
      useCases.updateProjectService(creatorId, first.id, secondService.id, {
        name: 'Credit lookup',
        path: '/other',
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      useCases.updateProjectService(creatorId, first.id, secondService.id, {
        name: 'Lookup v2',
        path: '/use',
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    const updated = await useCases.updateProjectService(
      creatorId,
      first.id,
      secondService.id,
      {
        name: 'Lookup v2',
        path: '/use?plan=pro',
      },
    );
    expect(updated).toMatchObject({
      id: secondService.id,
      name: 'Lookup v2',
      path: '/use?plan=pro',
      normalized_path: '/use?plan=pro',
      service_url: 'https://first.example/use?plan=pro',
      created_at: secondService.created_at,
    });
    await expect(
      useCases.updateProjectService(
        creatorId,
        first.id,
        '00000000-0000-4000-8000-000000000099',
        {
          name: 'Missing',
          path: '/missing',
        },
      ),
    ).rejects.toMatchObject({ code: 'not_found' });

    await useCases.archiveProject(creatorId, first.id);
    const refused = {
      code: 'project_archived',
      message: 'The project is archived.',
    };
    await expect(
      useCases.createProjectService(creatorId, first.id, {
        name: 'Blocked',
        path: '/blocked',
      }),
    ).rejects.toMatchObject(refused);
    await expect(
      useCases.updateProjectService(creatorId, first.id, secondService.id, {
        name: 'Blocked',
        path: '/blocked',
      }),
    ).rejects.toMatchObject(refused);
    await expect(
      useCases.removeProjectService(creatorId, first.id, secondService.id),
    ).rejects.toMatchObject(refused);
    expect(
      await useCases.listProjectServices(creatorId, first.id),
    ).toHaveLength(2);

    await useCases.unarchiveProject(creatorId, first.id);
    await expect(
      useCases.removeProjectService(creatorId, first.id, secondService.id),
    ).resolves.toEqual({ id: secondService.id });
    expect(await useCases.listProjectServices(creatorId, first.id)).toEqual([
      created,
    ]);
    await expect(
      useCases.removeProjectService(creatorId, first.id, secondService.id),
    ).rejects.toMatchObject({ code: 'not_found' });

    const audits = await pool.query<{ action: string }>(
      `SELECT action FROM audit_log
       WHERE creator_id = $1 AND entity_type = 'project_service'
       ORDER BY id`,
      [creatorId],
    );
    expect(audits.rows.map((row) => row.action)).toEqual([
      'project_service_created',
      'project_service_created',
      'project_service_created',
      'project_service_updated',
      'project_service_removed',
    ]);
  });

  it('blocks removing a service while a non-archived offer uses it', async () => {
    const useCases = offersUseCases();
    const planVersion = await createPlan('starter');
    const service = await useCases.createProjectService(creatorId, projectId, {
      name: 'Used service',
      path: '/used',
    });
    const created = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(planVersion.id, 'uses-service', service.id),
      now,
      audit: audit('item_created', 'sellable_item', 'uses-service'),
    });
    expect(
      (await useCases.listProjectServices(creatorId, projectId)).find(
        (candidate) => candidate.id === service.id,
      ),
    ).toMatchObject({ linked_offers: 1 });
    await expect(
      useCases.removeProjectService(creatorId, projectId, service.id),
    ).rejects.toMatchObject({
      code: 'conflict',
      message: '1 offer uses this service. Archive that offer first.',
    });
    await useCases.archiveItem(creatorId, projectId, created.id);
    await expect(
      useCases.removeProjectService(creatorId, projectId, service.id),
    ).resolves.toEqual({ id: service.id });
  });

  it('resolves service and item URLs against the moved Creator endpoint', async () => {
    const useCases = offersUseCases();
    const planVersion = await createPlan('starter');
    const service = await useCases.createProjectService(creatorId, projectId, {
      name: 'Credit lookup',
      path: '/use?plan=pro',
    });
    expect(service.service_url).toBe('https://creator.example/use?plan=pro');
    const linkedItem = await store.createItem({
      creatorId,
      projectId,
      linkId: linkId(),
      item: item(planVersion.id, 'linked-service', service.id),
      now,
      audit: audit('item_created', 'sellable_item', 'linked-service'),
    });
    expect(linkedItem.serviceUrl).toBe('https://creator.example/use?plan=pro');

    await new PostgresConnectionStore(
      pool,
      createAesGcmEncryption('11'.repeat(32)),
    ).saveCreatorEndpoint({
      creatorId,
      projectId,
      connectionId: creatorConnectionId,
      endpointUrl: 'https://moved.example/v2/api',
      actorId: creatorId,
    });

    expect(await store.findCreatorEndpoint(creatorId, projectId)).toBe(
      'https://moved.example/v2/api',
    );
    expect(
      (await useCases.listProjectServices(creatorId, projectId)).find(
        (candidate) => candidate.id === service.id,
      ),
    ).toMatchObject({ service_url: 'https://moved.example/use?plan=pro' });
    expect(
      (await store.findItem(creatorId, projectId, linkedItem.id))?.serviceUrl,
    ).toBe('https://moved.example/use?plan=pro');

    const added = await useCases.createProjectService(creatorId, projectId, {
      name: 'Other',
      path: '/other',
    });
    expect(added.service_url).toBe('https://moved.example/other');
  });

  it('refuses an item whose plan version or service belongs to another project', async () => {
    const useCases = offersUseCases();
    const first = await useCases.createPlan(creatorId, projectId, {
      name: 'project-a-plan',
      ...planBody(),
    });
    const createdItem = await useCases.createItem(
      creatorId,
      projectId,
      item(first.id, 'item-a'),
    );

    const second = await store.createProject({
      creatorId,
      name: 'Second',
      now,
      audit: audit('project_created', 'project', 'Second'),
    });
    const secondService = await createServiceForProject(
      second.id,
      creatorId,
      '/second',
    );
    const secondPlan = await store.createPlan({
      creatorId,
      projectId: second.id,
      name: 'project-b-plan',
      plan: plan(),
      now,
      audit: audit('plan_created', 'plan_version', 'project-b-plan'),
    });

    // The item is not allowed to name a B plan version or a B service.
    await expect(
      store.updateItem({
        creatorId,
        projectId,
        itemId: createdItem.id,
        changes: { plan_version_id: secondPlan.id },
        now,
        audit: audit('item_updated', 'sellable_item', createdItem.id),
      }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'plan version belongs to another project',
    });
    await expect(
      store.updateItem({
        creatorId,
        projectId,
        itemId: createdItem.id,
        changes: { service_id: secondService },
        now,
        audit: audit('item_updated', 'sellable_item', createdItem.id),
      }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'service belongs to another project',
    });

    // The refused writes changed nothing.
    const unchanged = await store.findItem(
      creatorId,
      projectId,
      createdItem.id,
    );
    expect(unchanged).toMatchObject({
      planVersionId: first.id,
      serviceId: defaultServiceId,
      creatorConnectionId,
      endpointUrl: 'https://creator.example/api',
    });
    const audits = await pool.query(
      `SELECT 1 FROM audit_log
       WHERE creator_id = $1 AND entity_id = $2 AND action = 'item_updated'`,
      [creatorId, createdItem.id],
    );
    expect(audits.rowCount).toBe(0);
  });

  it('backfills existing resources into one default project and leaves an empty creator empty', async () => {
    // A separate schema is the only way to put rows in the pre-project shape
    // and then run the migration over them.
    const schema = `backfill_${randomUUID().replaceAll('-', '')}`;
    await pool.query(`CREATE SCHEMA "${schema}"`);
    const legacyPool = new Pool({
      connectionString: databaseUrl,
      options: `-c search_path=${schema},public`,
    });
    try {
      await applyMigrations(legacyPool, {
        until: '0021_coupons_provider_secrets.sql',
      });
      const rich = await legacyPool.query<{ id: string }>(
        'INSERT INTO creator DEFAULT VALUES RETURNING id',
      );
      const empty = await legacyPool.query<{ id: string }>(
        'INSERT INTO creator DEFAULT VALUES RETURNING id',
      );
      const richId = rich.rows[0]!.id;
      await legacyPool.query(
        `INSERT INTO creator_connection
           (creator_id, endpoint_url, bearer_token_ciphertext)
         VALUES ($1, 'https://creator.example/api', 'ciphertext')`,
        [richId],
      );
      const version = await legacyPool.query<{ id: string }>(
        `INSERT INTO plan_version
           (creator_id, version, name, price_minor, currency, quota,
            quota_unit, validity_seconds, operation_costs)
         VALUES ($1, 1, 'starter', 500, 'USD', 100, 'credits', 86400,
           '{"call":3}')
         RETURNING id`,
        [richId],
      );
      await legacyPool.query(
        `INSERT INTO sellable_item
           (creator_id, slug, plan_version_id, provider, product_ref,
            endpoint_url, display_metadata, published_at)
         VALUES ($1, 'legacy-item', $2, 'stripe', 'product-1',
           'https://creator.example/api', '{"name":"Starter"}', now())`,
        [richId, version.rows[0]!.id],
      );
      const item = await legacyPool.query<{ id: string }>(
        `SELECT id FROM sellable_item WHERE creator_id = $1`,
        [richId],
      );
      const order = await legacyPool.query<{ id: string }>(
        `INSERT INTO commerce_order
           (creator_id, sellable_item_id, plan_version_id, snapshot,
            payment_status, fulfillment_status)
         VALUES ($1, $2, $3, '{}', 'paid', 'fulfilled')
         RETURNING id`,
        [richId, item.rows[0]!.id, version.rows[0]!.id],
      );
      await legacyPool.query(
        `INSERT INTO entitlement
           (creator_id, order_id, plan_version_id, quota, expires_at,
            access_secret_hash)
         VALUES ($1, $2, $3, 100, now() + interval '1 day', repeat('a', 64))`,
        [richId, order.rows[0]!.id, version.rows[0]!.id],
      );
      await legacyPool.query(
        `INSERT INTO plan_current (creator_id, name, plan_version_id)
         VALUES ($1, 'starter', $2)`,
        [richId, version.rows[0]!.id],
      );

      await applyMigrations(legacyPool);

      const projects = await legacyPool.query<{ id: string; name: string }>(
        'SELECT id, name FROM project WHERE creator_id = $1',
        [richId],
      );
      expect(projects.rows).toHaveLength(1);
      expect(projects.rows[0]!.name).toBe('Default');

      const assignments = await legacyPool.query<{
        connection_project: string;
        version_project: string;
        item_project: string;
        current_project: string;
        order_project: string;
        entitlement_project: string;
      }>(
        `SELECT
           (SELECT project_id FROM creator_connection WHERE creator_id = $1)
             AS connection_project,
           (SELECT project_id FROM plan_version WHERE creator_id = $1)
             AS version_project,
           (SELECT project_id FROM sellable_item WHERE creator_id = $1)
             AS item_project,
           (SELECT project_id FROM plan_current WHERE creator_id = $1)
             AS current_project,
           (SELECT project_id FROM commerce_order WHERE creator_id = $1)
             AS order_project,
           (SELECT project_id FROM entitlement WHERE creator_id = $1)
             AS entitlement_project`,
        [richId],
      );
      expect(assignments.rows[0]).toEqual({
        connection_project: projects.rows[0]!.id,
        version_project: projects.rows[0]!.id,
        item_project: projects.rows[0]!.id,
        current_project: projects.rows[0]!.id,
        order_project: projects.rows[0]!.id,
        entitlement_project: projects.rows[0]!.id,
      });

      const missing = await legacyPool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM creator_connection
          WHERE project_id IS NULL
         UNION ALL
         SELECT count(*)::int FROM plan_version WHERE project_id IS NULL
         UNION ALL
         SELECT count(*)::int FROM sellable_item WHERE project_id IS NULL
         UNION ALL
         SELECT count(*)::int FROM plan_current WHERE project_id IS NULL
         UNION ALL
         SELECT count(*)::int FROM commerce_order WHERE project_id IS NULL
         UNION ALL
         SELECT count(*)::int FROM entitlement WHERE project_id IS NULL`,
      );
      expect(missing.rows.map((row) => row.count)).toEqual([0, 0, 0, 0, 0, 0]);

      const emptyProjects = await legacyPool.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM project WHERE creator_id = $1',
        [empty.rows[0]!.id],
      );
      expect(emptyProjects.rows[0]!.count).toBe(0);
    } finally {
      await legacyPool.end();
      await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    }
  });
});
