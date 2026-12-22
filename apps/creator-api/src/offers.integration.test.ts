import type { FastifyInstance } from 'fastify';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import type { Ledger } from '@hummingbird/application';
import {
  createAesGcmEncryption,
  createPurchaseHandleSigner,
} from '@hummingbird/application/commerce';
import {
  createServicePlanUseCases,
  createUnavailableServicePlanBilling,
} from '@hummingbird/application/service-plan';
import type { CreatorReadStore } from '@hummingbird/application/reads';
import type { CreateOfferView } from '@hummingbird/contracts';
import {
  createPool,
  hashApiToken,
  PostgresCommerceStore,
  PostgresConnectionStore,
  PostgresOfferStore,
  PostgresServicePlanStore,
} from '@hummingbird/db';
import { applyMigrations } from '@hummingbird/db/migrate';
import { createCreatorService } from '@hummingbird/providers';
import { createServer } from './server.js';

// Drives the combined POST /v1/offers wizard over real HTTP against the real
// Creator API and the temp PostgreSQL database. This is the only place the
// route meets the store: the unit tests replace the store, and the store tests
// call it directly, so only this suite proves the one-step offer actually
// persists a plan and its item and returns the same rows.

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = createPool();
const rawToken = 'raw-creator-token';
const now = new Date('2026-02-01T00:00:00Z');
const endpointUrl = 'https://creator.example/api';

let offers: PostgresOfferStore;
let creatorId = '';
let projectId = '';
let creatorConnectionId = '';
let serviceId = '';
let server: FastifyInstance | undefined;
let baseUrl = '';

function startOffer(slug = 'item-one', planName = 'starter') {
  return {
    project_id: projectId,
    plan: {
      name: planName,
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
    },
    item: {
      slug,
      product_ref: 'product-1',
      service_id: serviceId,
      display_metadata: {
        name: 'Starter',
        description: 'A starter item',
        image_url: 'https://creator.example/image.png',
      },
    },
  };
}

async function request(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${rawToken}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

async function startHarness(): Promise<void> {
  await pool.query('TRUNCATE creator CASCADE');
  await pool.query('DELETE FROM platform_user');

  offers = new PostgresOfferStore(pool);
  const connections = new PostgresConnectionStore(
    pool,
    createAesGcmEncryption('11'.repeat(32)),
  );

  const provisioned = await offers.provisionCreator({
    issuer: 'https://issuer.example',
    subject: `offers-${Date.now()}`,
    tokenHash: hashApiToken(rawToken),
    actorId: 'operator-test',
    now,
  });
  creatorId = provisioned.creatorId;
  projectId = (
    await offers.createProject({
      creatorId,
      name: 'Default',
      now,
      audit: {
        actorType: 'creator_service',
        actorId: 'operator-test',
        entityType: 'project',
        entityId: creatorId,
        action: 'project_created',
        before: {},
        after: {},
        occurredAt: now,
      },
    })
  ).id;
  await pool.query(
    `UPDATE project SET status = 'live', made_live_at = $3
     WHERE creator_id = $1 AND id = $2`,
    [creatorId, projectId, now],
  );
  await pool.query(
    `UPDATE creator_service_plan
     SET status = 'active', tier = 'studio', studio_extra_blocks = 2
     WHERE creator_id = $1`,
    [creatorId],
  );
  creatorConnectionId = await connections.provisionCreator({
    creatorId,
    projectId,
    endpointUrl,
    bearerToken: 'creator-secret-fixture',
    actorId: 'operator-test',
  });
  const service = await offers.createProjectService({
    creatorId,
    projectId,
    id: '33333333-3333-4333-8333-333333333333',
    name: 'Use',
    path: '/use',
    normalizedPath: '/use',
    now,
    audit: {
      actorType: 'creator_service',
      actorId: 'operator-test',
      entityType: 'project_service',
      entityId: '33333333-3333-4333-8333-333333333333',
      action: 'project_service_created',
      before: {},
      after: {},
      occurredAt: now,
    },
  });
  serviceId = service.id;

  const encryption = createAesGcmEncryption('11'.repeat(32));
  server = createServer({
    store: new PostgresCommerceStore(pool),
    offers,
    reads: {} as CreatorReadStore,
    ledger: { balance: async () => null } as unknown as Ledger,
    notifications: {
      get: async () => ({ email: null }),
      set: async () => ({ email: null }),
    },
    servicePlan: createServicePlanUseCases({
      store: new PostgresServicePlanStore(pool),
      billing: createUnavailableServicePlanBilling(),
      encryption,
      now: () => now,
    }),
    creator: {
      ...createCreatorService(connections, {}),
      checkAvailability: async () => ({ available: true }),
    },
    connections,
    handles: createPurchaseHandleSigner('v1', '22'.repeat(32)),
    encryption,
    hashToken: hashApiToken,
    logger: false,
  });
  await server.ready();
  baseUrl = await server.listen({ port: 0, host: '127.0.0.1' });
}

async function stopHarness(): Promise<void> {
  await server?.close();
  server = undefined;
}

suite('creator-api combined offer integration', () => {
  beforeAll(async () => {
    await applyMigrations(pool);
  });
  beforeEach(startHarness);
  afterEach(stopHarness);

  afterAll(async () => {
    await pool.end();
  });

  it('persists the plan and the item and returns those rows', async () => {
    const created = await request('POST', '/v1/offers', startOffer());

    expect(created.status).toBe(201);
    const offer = created.body as CreateOfferView;
    expect(offer.plan).toMatchObject({
      project_id: projectId,
      name: 'starter',
      version: 1,
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
      current: true,
    });
    expect(offer.item).toMatchObject({
      project_id: projectId,
      slug: 'item-one',
      plan_version_id: offer.plan.id,
      product_ref: 'product-1',
      endpoint_url: endpointUrl,
      service_id: serviceId,
      service_url: 'https://creator.example/use',
      creator_connection_id: creatorConnectionId,
      display_metadata: {
        name: 'Starter',
        description: 'A starter item',
        image_url: 'https://creator.example/image.png',
      },
      published_at: null,
    });

    const plan = await pool.query<{
      creator_id: string;
      project_id: string;
      name: string;
      version: number;
      price_minor: number;
      currency: string;
      quota: number;
      quota_unit: string;
      validity_seconds: number;
      operation_costs: Record<string, number>;
    }>(
      `SELECT creator_id, project_id, name, version,
              price_minor::int AS price_minor, currency, quota::int AS quota,
              quota_unit, validity_seconds::int AS validity_seconds,
              operation_costs
         FROM plan_version WHERE id = $1`,
      [offer.plan.id],
    );
    expect(plan.rows).toEqual([
      {
        creator_id: creatorId,
        project_id: projectId,
        name: 'starter',
        version: 1,
        price_minor: 500,
        currency: 'USD',
        quota: 100,
        quota_unit: 'credits',
        validity_seconds: 86_400,
        operation_costs: { call: 3 },
      },
    ]);

    const pointer = await pool.query<{ plan_version_id: string }>(
      `SELECT plan_version_id FROM plan_current
        WHERE creator_id = $1 AND project_id = $2 AND name = $3`,
      [creatorId, projectId, 'starter'],
    );
    expect(pointer.rows).toEqual([{ plan_version_id: offer.plan.id }]);

    const item = await pool.query<{
      creator_id: string;
      project_id: string;
      slug: string;
      plan_version_id: string;
      provider: string | null;
      product_ref: string;
      endpoint_url: string;
      creator_connection_id: string;
      display_metadata: Record<string, string>;
      published_at: Date | null;
    }>(
      `SELECT creator_id, project_id, slug, plan_version_id, provider,
              product_ref, endpoint_url, creator_connection_id,
              display_metadata, published_at
         FROM sellable_item WHERE id = $1`,
      [offer.item.id],
    );
    expect(item.rows).toEqual([
      {
        creator_id: creatorId,
        project_id: projectId,
        slug: 'item-one',
        plan_version_id: offer.plan.id,
        provider: null,
        product_ref: 'product-1',
        endpoint_url: endpointUrl,
        creator_connection_id: creatorConnectionId,
        display_metadata: {
          name: 'Starter',
          description: 'A starter item',
          image_url: 'https://creator.example/image.png',
        },
        published_at: null,
      },
    ]);

    const audit = await pool.query<{
      action: string;
      entity_type: string;
      entity_id: string;
    }>(
      `SELECT action, entity_type, entity_id FROM audit_log
        WHERE creator_id = $1 AND project_id = $2
          AND action IN ('plan_created', 'item_created')
        ORDER BY id`,
      [creatorId, projectId],
    );
    expect(audit.rows).toEqual([
      {
        action: 'plan_created',
        entity_type: 'plan_version',
        entity_id: offer.plan.id,
      },
      {
        action: 'item_created',
        entity_type: 'sellable_item',
        entity_id: offer.item.id,
      },
    ]);

    // The same rows come back through the creator reads, so the offer is
    // readable after the request that made it.
    const plans = await request('GET', `/v1/plans?project_id=${projectId}`);
    expect(plans.status).toBe(200);
    expect(plans.body).toEqual([
      expect.objectContaining({
        id: offer.plan.id,
        name: 'starter',
        version: 1,
        current: true,
        items: 1,
      }),
    ]);

    const items = await request('GET', `/v1/items?project_id=${projectId}`);
    expect(items.status).toBe(200);
    expect(items.body).toEqual([
      expect.objectContaining({
        id: offer.item.id,
        slug: 'item-one',
        plan_version_id: offer.plan.id,
      }),
    ]);
  });

  it('stores per-mode config on the project and returns it on project reads', async () => {
    const live = {
      service_url: 'https://creator.example/use',
      payment_paths: ['provider_checkout'],
      checkout_url: 'https://creator.example/checkout',
      params: { tenant: 'acme' },
    };
    const saved = await request(
      'PUT',
      `/v1/projects/${projectId}/config/live`,
      live,
    );
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({
      id: projectId,
      config: {
        live,
        sandbox: {
          checkout_url: null,
          params: {},
          payment_paths: [],
          service_url: null,
        },
      },
    });

    const sandbox = {
      service_url: 'https://creator.example/sandbox',
      payment_paths: ['direct_sale'],
      checkout_url: null,
      params: { env: 'test' },
    };
    const savedSandbox = await request(
      'PUT',
      `/v1/projects/${projectId}/config/sandbox`,
      sandbox,
    );
    expect(savedSandbox.status).toBe(200);
    expect(savedSandbox.body).toMatchObject({
      config: { live, sandbox },
    });

    const projects = await request('GET', '/v1/projects');
    expect(projects.status).toBe(200);
    expect(projects.body).toEqual([
      expect.objectContaining({
        id: projectId,
        config: { live, sandbox },
      }),
    ]);

    const audit = await pool.query<{ action: string; entity_type: string }>(
      `SELECT action, entity_type FROM audit_log
        WHERE creator_id = $1 AND project_id = $2
          AND action = 'project_config_saved'`,
      [creatorId, projectId],
    );
    expect(audit.rows).toEqual([
      { action: 'project_config_saved', entity_type: 'project' },
      { action: 'project_config_saved', entity_type: 'project' },
    ]);
  });

  it('refuses selling writes in an archived project and restores them on unarchive', async () => {
    const created = await request('POST', '/v1/offers', startOffer());
    expect(created.status).toBe(201);
    const offer = created.body as CreateOfferView;

    const published = await request(
      'POST',
      `/v1/items/${offer.item.id}/publish?project_id=${projectId}`,
    );
    expect(published.status).toBe(200);
    expect(published.body).toMatchObject({
      id: offer.item.id,
      published_at: expect.any(String),
    });
    const publicBefore = await request(
      'GET',
      `/v1/public/items/${offer.item.link_id}`,
    );
    expect(publicBefore.status).toBe(200);

    const archived = await request('POST', `/v1/projects/${projectId}/archive`);
    expect(archived.status).toBe(200);
    expect(archived.body).toMatchObject({ id: projectId, status: 'archived' });

    const publicArchived = await request(
      'GET',
      `/v1/public/items/${offer.item.link_id}`,
    );
    expect(publicArchived.status).toBe(200);
    expect(publicArchived.body).toMatchObject({
      purchasable: false,
      on_sale: {
        on_sale: false,
        reason_code: 'project_archived',
        fix_url: '/setup/project',
      },
    });

    const snapshot = await pool.query<{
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
         (SELECT count(*)::int FROM audit_log WHERE creator_id = $1) AS audits`,
      [creatorId, projectId],
    );
    const itemBefore = await pool.query(
      `SELECT product_ref, published_at, display_metadata
         FROM sellable_item WHERE id = $1`,
      [offer.item.id],
    );
    const planFields = {
      project_id: projectId,
      price_minor: 500,
      currency: 'USD',
      quota: 100,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
    };
    const refusedRequests: Array<{
      method: string;
      path: string;
      body?: unknown;
    }> = [
      {
        method: 'PUT',
        path: `/v1/projects/${projectId}/config/live`,
        body: {
          service_url: 'https://creator.example/use',
          payment_paths: ['provider_checkout'],
          checkout_url: 'https://creator.example/checkout',
          params: {},
        },
      },
      {
        method: 'PUT',
        path: `/v1/projects/${projectId}/offer-options`,
        body: {
          currencies: ['USD'],
          quota_units: ['credits'],
          validity_presets: [2_592_000],
          operation_names: ['generate'],
        },
      },
      {
        method: 'POST',
        path: '/v1/plans',
        body: { name: 'growth', ...planFields },
      },
      {
        method: 'POST',
        path: '/v1/plans/starter/versions',
        body: planFields,
      },
      {
        method: 'POST',
        path: '/v1/plans/starter/rollback',
        body: { project_id: projectId, version: 1 },
      },
      {
        method: 'POST',
        path: '/v1/offers',
        body: startOffer('item-two', 'growth'),
      },
      {
        method: 'POST',
        path: '/v1/items',
        body: {
          ...startOffer('item-three').item,
          project_id: projectId,
          plan_version_id: offer.plan.id,
        },
      },
      {
        method: 'PATCH',
        path: `/v1/items/${offer.item.id}`,
        body: { project_id: projectId, product_ref: 'product-2' },
      },
      {
        method: 'POST',
        path: `/v1/items/${offer.item.id}/publish?project_id=${projectId}`,
      },
    ];
    for (const entry of refusedRequests) {
      const response = await request(entry.method, entry.path, entry.body);
      expect(response.status, `${entry.method} ${entry.path}`).toBe(409);
      expect(response.body, `${entry.method} ${entry.path}`).toMatchObject({
        code: 'project_archived',
        message: 'The project is archived.',
      });
    }

    const after = await pool.query<{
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
         (SELECT count(*)::int FROM audit_log WHERE creator_id = $1) AS audits`,
      [creatorId, projectId],
    );
    expect(after.rows).toEqual(snapshot.rows);
    const itemAfter = await pool.query(
      `SELECT product_ref, published_at, display_metadata
         FROM sellable_item WHERE id = $1`,
      [offer.item.id],
    );
    expect(itemAfter.rows).toEqual(itemBefore.rows);

    const projects = await request('GET', '/v1/projects');
    expect(projects.status).toBe(200);
    expect(projects.body).toEqual([
      expect.objectContaining({ id: projectId, status: 'archived' }),
    ]);
    for (const path of [
      `/v1/projects/${projectId}/offer-options`,
      `/v1/plans?project_id=${projectId}`,
      `/v1/items?project_id=${projectId}`,
      `/v1/items/${offer.item.id}?project_id=${projectId}`,
      `/v1/items/${offer.item.id}/preview?project_id=${projectId}`,
      `/v1/plans/${offer.plan.id}?project_id=${projectId}`,
    ]) {
      const response = await request('GET', path);
      expect(response.status, path).toBe(200);
    }

    const restored = await request(
      'POST',
      `/v1/projects/${projectId}/unarchive`,
    );
    expect(restored.status).toBe(200);
    expect(restored.body).toMatchObject({ id: projectId, status: 'sandbox' });
    const audits = await pool.query<{ action: string }>(
      `SELECT action FROM audit_log
        WHERE creator_id = $1 AND project_id = $2
          AND action = 'project_unarchived'`,
      [creatorId, projectId],
    );
    expect(audits.rows).toEqual([{ action: 'project_unarchived' }]);

    const publicRestored = await request(
      'GET',
      `/v1/public/items/${offer.item.link_id}`,
    );
    expect(publicRestored.status).toBe(200);

    const createdAfter = await request('POST', '/v1/items', {
      ...startOffer('item-after').item,
      project_id: projectId,
      plan_version_id: offer.plan.id,
    });
    expect(createdAfter.status).toBe(201);
    const createdItem = createdAfter.body as { id: string };
    const edited = await request('PATCH', `/v1/items/${offer.item.id}`, {
      project_id: projectId,
      product_ref: 'product-3',
    });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ product_ref: 'product-3' });
    const publishedAfter = await request(
      'POST',
      `/v1/items/${createdItem.id}/publish?project_id=${projectId}`,
    );
    expect(publishedAfter.status).toBe(200);
    expect(publishedAfter.body).toMatchObject({
      id: createdItem.id,
      published_at: expect.any(String),
    });
  });

  it('demotes a live project through the API, stopping sales and keeping configs', async () => {
    const created = await request('POST', '/v1/offers', startOffer());
    expect(created.status).toBe(201);
    const offer = created.body as CreateOfferView;
    const published = await request(
      'POST',
      `/v1/items/${offer.item.id}/publish?project_id=${projectId}`,
    );
    expect(published.status).toBe(200);
    const live = {
      service_url: 'https://creator.example/use',
      payment_paths: ['provider_checkout'],
      checkout_url: 'https://creator.example/checkout',
      params: { tenant: 'acme' },
    };
    const sandbox = {
      service_url: 'https://creator.example/sandbox',
      payment_paths: ['direct_sale'],
      checkout_url: null,
      params: { env: 'test' },
    };
    expect(
      (await request('PUT', `/v1/projects/${projectId}/config/live`, live))
        .status,
    ).toBe(200);
    expect(
      (
        await request(
          'PUT',
          `/v1/projects/${projectId}/config/sandbox`,
          sandbox,
        )
      ).status,
    ).toBe(200);
    const publicBefore = await request(
      'GET',
      `/v1/public/items/${offer.item.link_id}`,
    );
    expect(publicBefore.status).toBe(200);
    expect(publicBefore.body).toMatchObject({
      on_sale: { on_sale: true },
    });
    const planBefore = await request('GET', '/v1/service-plan');
    expect(planBefore.status).toBe(200);
    expect(planBefore.body).toMatchObject({ live_services: 1 });

    const demoted = await request('POST', `/v1/projects/${projectId}/demote`);
    expect(demoted.status).toBe(200);
    expect(demoted.body).toMatchObject({
      id: projectId,
      status: 'sandbox',
      config: { live, sandbox },
    });

    const publicAfter = await request(
      'GET',
      `/v1/public/items/${offer.item.link_id}`,
    );
    expect(publicAfter.status).toBe(200);
    expect(publicAfter.body).toMatchObject({
      purchasable: false,
      on_sale: {
        on_sale: false,
        reason_code: 'project_sandbox',
        fix_url: '/setup/project',
      },
    });
    const checkoutAfter = await request('POST', '/v1/public/checkouts', {
      sellable_item_link_id: offer.item.link_id,
      idempotency_key: '55555555-5555-4555-8555-555555555555',
    });
    expect(checkoutAfter.status).toBe(409);
    expect(checkoutAfter.body).toMatchObject({ code: 'project_sandbox' });

    const items = await request('GET', `/v1/items?project_id=${projectId}`);
    expect(items.status).toBe(200);
    expect(items.body).toEqual([
      expect.objectContaining({
        id: offer.item.id,
        on_sale: expect.objectContaining({
          on_sale: false,
          reason_code: 'project_sandbox',
        }),
      }),
    ]);

    const planAfter = await request('GET', '/v1/service-plan');
    expect(planAfter.status).toBe(200);
    expect(planAfter.body).toMatchObject({
      live_services: 0,
      available_live_services:
        (planBefore.body as { available_live_services: number })
          .available_live_services + 1,
    });

    const repeated = await request('POST', `/v1/projects/${projectId}/demote`);
    expect(repeated.status).toBe(200);
    expect(repeated.body).toMatchObject({ status: 'sandbox' });
    const audits = await pool.query<{ action: string }>(
      `SELECT action FROM audit_log
       WHERE creator_id = $1 AND project_id = $2 AND action = 'project_demoted'`,
      [creatorId, projectId],
    );
    expect(audits.rows).toEqual([{ action: 'project_demoted' }]);
    const storedConfig = await pool.query<{ config: unknown }>(
      'SELECT config FROM project WHERE creator_id = $1 AND id = $2',
      [creatorId, projectId],
    );
    expect(storedConfig.rows[0]!.config).toMatchObject({ live, sandbox });
  });

  it('renames a plan across its versions and keeps items and rollback working', async () => {
    const created = await request('POST', '/v1/offers', startOffer());
    expect(created.status).toBe(201);
    const offer = created.body as CreateOfferView;
    const planFields = {
      project_id: projectId,
      price_minor: 900,
      currency: 'USD',
      quota: 250,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
    };
    const second = await request(
      'POST',
      '/v1/plans/starter/versions',
      planFields,
    );
    expect(second.status).toBe(201);

    const renamed = await request('PATCH', '/v1/plans/starter', {
      project_id: projectId,
      name: '  Growth  ',
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({
      id: (second.body as { id: string }).id,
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
      { name: 'Growth', plan_version_id: (second.body as { id: string }).id },
    ]);
    const items = await request('GET', `/v1/items?project_id=${projectId}`);
    expect(items.body).toEqual([
      expect.objectContaining({
        id: offer.item.id,
        plan_version_id: (second.body as { id: string }).id,
      }),
    ]);
    const audits = await pool.query<{ action: string }>(
      `SELECT action FROM audit_log
        WHERE creator_id = $1 AND project_id = $2 AND action = 'plan_renamed'`,
      [creatorId, projectId],
    );
    expect(audits.rows).toEqual([{ action: 'plan_renamed' }]);

    const rolled = await request('POST', '/v1/plans/Growth/rollback', {
      project_id: projectId,
      version: 1,
    });
    expect(rolled.status).toBe(200);
    expect(rolled.body).toMatchObject({
      id: offer.plan.id,
      name: 'Growth',
      version: 1,
      current: true,
    });
    const itemsAfterRollback = await request(
      'GET',
      `/v1/items?project_id=${projectId}`,
    );
    expect(itemsAfterRollback.body).toEqual([
      expect.objectContaining({
        id: offer.item.id,
        plan_version_id: offer.plan.id,
      }),
    ]);
  });

  it('refuses invalid, colliding, missing or foreign renames', async () => {
    const created = await request('POST', '/v1/offers', startOffer());
    expect(created.status).toBe(201);
    const second = await request(
      'POST',
      '/v1/offers',
      startOffer('item-two', 'growth'),
    );
    expect(second.status).toBe(201);
    const other = await pool.query<{ id: string }>(
      'INSERT INTO creator DEFAULT VALUES RETURNING id',
    );
    const foreign = await offers.createProject({
      creatorId: other.rows[0]!.id,
      name: 'Foreign',
      now,
      audit: {
        actorType: 'creator_service',
        actorId: 'operator-test',
        entityType: 'project',
        entityId: other.rows[0]!.id,
        action: 'project_created',
        before: {},
        after: {},
        occurredAt: now,
      },
    });

    const empty = await request('PATCH', '/v1/plans/starter', {
      project_id: projectId,
      name: '   ',
    });
    expect(empty.status).toBe(400);
    expect(empty.body).toMatchObject({
      code: 'invalid_request',
      message: 'Plan name is required.',
    });
    const long = await request('PATCH', '/v1/plans/starter', {
      project_id: projectId,
      name: 'x'.repeat(201),
    });
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({
      code: 'invalid_request',
      message: 'Plan name must be 200 characters or fewer.',
    });
    const collision = await request('PATCH', '/v1/plans/starter', {
      project_id: projectId,
      name: 'growth',
    });
    expect(collision.status).toBe(409);
    expect(collision.body).toMatchObject({
      code: 'conflict',
      message: 'a plan named "growth" already exists in this project',
    });
    const missing = await request('PATCH', '/v1/plans/missing', {
      project_id: projectId,
      name: 'other',
    });
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({
      code: 'not_found',
      message: 'plan not found',
    });
    const unknownProject = await request('PATCH', '/v1/plans/starter', {
      project_id: '00000000-0000-4000-8000-000000000000',
      name: 'other',
    });
    expect(unknownProject.status).toBe(404);
    expect(unknownProject.body).toMatchObject({
      code: 'not_found',
      message: 'project not found',
    });
    const foreignProject = await request('PATCH', '/v1/plans/starter', {
      project_id: foreign.id,
      name: 'other',
    });
    expect(foreignProject.status).toBe(404);
    expect(foreignProject.body).toMatchObject({
      code: 'not_found',
      message: 'project not found',
    });

    const plans = await request('GET', `/v1/plans?project_id=${projectId}`);
    expect(plans.status).toBe(200);
    expect(
      (plans.body as Array<{ name: string }>).map((plan) => plan.name).sort(),
    ).toEqual(['growth', 'starter']);
  });

  it('deletes an unreferenced plan and refuses a plan an offer still names', async () => {
    const offer = await request('POST', '/v1/offers', startOffer());
    expect(offer.status).toBe(201);
    const planFields = {
      project_id: projectId,
      price_minor: 900,
      currency: 'USD',
      quota: 250,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
    };
    const growth = await request('POST', '/v1/plans', {
      ...planFields,
      name: 'growth',
    });
    expect(growth.status).toBe(201);
    const version = await request(
      'POST',
      '/v1/plans/growth/versions',
      planFields,
    );
    expect(version.status).toBe(201);

    const refused = await request(
      'DELETE',
      `/v1/plans/starter?project_id=${projectId}`,
    );
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({
      code: 'conflict',
      message: 'an offer still names this plan: item-one',
      item_slugs: ['item-one'],
    });

    const deleted = await request(
      'DELETE',
      `/v1/plans/growth?project_id=${projectId}`,
    );
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ name: 'growth', versions: 2 });
    const remaining = await pool.query<{ name: string }>(
      `SELECT name FROM plan_version
        WHERE creator_id = $1 AND project_id = $2`,
      [creatorId, projectId],
    );
    expect(remaining.rows).toEqual([{ name: 'starter' }]);
    const pointers = await pool.query<{ name: string }>(
      `SELECT name FROM plan_current
        WHERE creator_id = $1 AND project_id = $2`,
      [creatorId, projectId],
    );
    expect(pointers.rows).toEqual([{ name: 'starter' }]);
    const audits = await pool.query<{ action: string }>(
      `SELECT action FROM audit_log
        WHERE creator_id = $1 AND project_id = $2 AND action = 'plan_deleted'`,
      [creatorId, projectId],
    );
    expect(audits.rows).toEqual([{ action: 'plan_deleted' }]);

    const missing = await request(
      'DELETE',
      `/v1/plans/growth?project_id=${projectId}`,
    );
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({
      code: 'not_found',
      message: 'plan not found',
    });
  });

  it('refuses to delete a plan referenced by stored orders or entitlements', async () => {
    const offer = await request('POST', '/v1/offers', startOffer());
    expect(offer.status).toBe(201);
    const createdOffer = offer.body as CreateOfferView;
    const growth = await request('POST', '/v1/plans', {
      project_id: projectId,
      name: 'growth',
      price_minor: 900,
      currency: 'USD',
      quota: 250,
      quota_unit: 'credits',
      validity_seconds: 86_400,
      operations: { call: 3 },
    });
    expect(growth.status).toBe(201);
    const growthPlan = growth.body as { id: string };
    // The order and entitlement point at growth while the item stays on
    // starter, so only the stored-reference check can refuse the delete.
    const order = await pool.query<{ id: string }>(
      `INSERT INTO commerce_order
        (creator_id, project_id, sellable_item_id, plan_version_id, snapshot,
         payment_status, fulfillment_status)
       VALUES ($1, $2, $3, $4, '{}', 'paid', 'fulfilled')
       RETURNING id`,
      [creatorId, projectId, createdOffer.item.id, growthPlan.id],
    );
    await pool.query(
      `INSERT INTO entitlement
        (creator_id, project_id, order_id, plan_version_id, quota, expires_at,
         access_secret_hash)
       VALUES ($1, $2, $3, $4, 100, now() + interval '1 day', repeat('a', 64))`,
      [creatorId, projectId, order.rows[0]!.id, growthPlan.id],
    );

    const refused = await request(
      'DELETE',
      `/v1/plans/growth?project_id=${projectId}`,
    );
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({
      code: 'conflict',
      message:
        'This plan cannot be deleted because stored records still reference its versions: 1 order, 1 entitlement.',
    });
    const pointers = await pool.query(
      `SELECT 1 FROM plan_current
        WHERE creator_id = $1 AND project_id = $2 AND name = 'growth'`,
      [creatorId, projectId],
    );
    expect(pointers.rowCount).toBe(1);
  });

  it('leaves no plan behind when the item cannot be persisted', async () => {
    const first = await request('POST', '/v1/offers', startOffer());
    expect(first.status).toBe(201);

    const refused = await request(
      'POST',
      '/v1/offers',
      startOffer('item-one', 'growth'),
    );
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'conflict' });

    const plans = await pool.query<{ name: string }>(
      `SELECT name FROM plan_version
        WHERE creator_id = $1 AND project_id = $2 ORDER BY name`,
      [creatorId, projectId],
    );
    expect(plans.rows.map((row) => row.name)).toEqual(['starter']);

    const pointer = await pool.query(
      `SELECT 1 FROM plan_current
        WHERE creator_id = $1 AND project_id = $2 AND name = 'growth'`,
      [creatorId, projectId],
    );
    expect(pointer.rowCount).toBe(0);

    const items = await pool.query(
      `SELECT 1 FROM sellable_item
        WHERE creator_id = $1 AND project_id = $2`,
      [creatorId, projectId],
    );
    expect(items.rowCount).toBe(1);

    const listed = await request('GET', `/v1/plans?project_id=${projectId}`);
    expect(listed.status).toBe(200);
    expect(listed.body).toHaveLength(1);
  });
});
