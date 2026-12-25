import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Pool, PoolClient } from 'pg';
import type {
  ItemRecord,
  OfferAudit,
  OfferOptionRecord,
  OfferStore,
  PlanRecord,
  ProjectRecord,
  ProjectServiceRecord,
} from '@hummingbird/application/offers';
import { PlanInUseError } from '@hummingbird/application/offers';
import type {
  CouponView,
  CoverStyle,
  GalleryLayout,
  ItemView,
  OfferListLayout,
  PlanDeletedView,
} from '@hummingbird/contracts';
import {
  marketplaceAccentView,
  marketplaceThemeView,
} from '@hummingbird/contracts';
import {
  availableLiveServices,
  effectivePlanStatus,
  liveServiceLimit,
  liveServices,
  normalizeProjectConfig,
  planIsActive,
  resolveServiceUrl,
  sandboxLimit,
  type ServicePlanProject,
  type ServicePlanService,
  type ServicePlanState,
} from '@hummingbird/domain';
import { CommerceError } from '@hummingbird/domain/errors';
import { parseCreatorEndpoint } from './endpoint-url.js';
import {
  offerWithinLiveServicesSql,
  planActiveSql,
  planPaidSql,
  projectWithinLiveServicesSql,
} from './service-plan-sql.js';
import { oneRow } from './rows.js';

async function transaction<T>(
  pool: Pool,
  run: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original transaction error.
    }
    throw error;
  } finally {
    client.release();
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

async function appendAudit(
  client: PoolClient,
  creatorId: string,
  audit: OfferAudit,
): Promise<void> {
  await client.query(
    `INSERT INTO audit_log
      (creator_id, project_id, entitlement_id, actor_type, actor_id, entity_type, entity_id,
       action, before_state, after_state, payload_hash, idempotency_key_hash, occurred_at)
     VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      creatorId,
      audit.projectId ?? null,
      audit.actorType,
      audit.actorId,
      audit.entityType,
      audit.entityId,
      audit.action,
      audit.before,
      audit.after,
      sha256(JSON.stringify({ before: audit.before, after: audit.after })),
      sha256(
        `${audit.action}:${audit.entityId}:${audit.occurredAt.toISOString()}`,
      ),
      audit.occurredAt,
    ],
  );
}

/**
 * Move every offer on one plan, across every version of its name, to the
 * plan's new current version in the same transaction. Returns the offers that
 * changed and the plan's total offer count.
 */
async function movePlanOffersToVersion(
  client: PoolClient,
  creatorId: string,
  projectId: string,
  name: string,
  targetVersionId: string,
): Promise<{ movedOfferIds: string[]; offerCount: number }> {
  const moved = await client.query<{ id: string }>(
    `UPDATE sellable_item
     SET plan_version_id = $4
     WHERE creator_id = $1 AND project_id = $2
       AND plan_version_id IN (
         SELECT id FROM plan_version
         WHERE creator_id = $1 AND project_id = $2 AND name = $3
       )
       AND plan_version_id <> $4
     RETURNING id`,
    [creatorId, projectId, name, targetVersionId],
  );
  const movedOfferIds = moved.rows.map((row) => row.id).sort();
  const total = await client.query<{ count: string }>(
    `SELECT COUNT(*) AS count FROM sellable_item
     WHERE creator_id = $1 AND project_id = $2 AND plan_version_id = $3`,
    [creatorId, projectId, targetVersionId],
  );
  return { movedOfferIds, offerCount: Number(oneRow(total.rows).count) };
}

function constraintError(error: unknown): CommerceError | null {
  const code = (error as { code?: string }).code;
  if (code === '23505') return new CommerceError('conflict', 'already exists');
  if (code === '23503')
    return new CommerceError('invalid_request', 'unknown creator reference');
  return null;
}

/**
 * A duplicate item name is scoped to the item's project. The constraint names
 * the scope, so the message says where the name is taken rather than repeating
 * a database identifier.
 */
function itemSlugError(error: unknown): CommerceError | null {
  const pgError = error as { code?: string; constraint?: string };
  if (
    pgError.code === '23505' &&
    pgError.constraint === 'sellable_item_project_slug_key'
  )
    return new CommerceError(
      'conflict',
      'an item with this name already exists in this project',
    );
  return null;
}

/** A plan rename collision names the plan scope, not the database index. */
function planNameError(error: unknown, name: string): CommerceError | null {
  const pgError = error as { code?: string; constraint?: string };
  if (
    pgError.code === '23505' &&
    (pgError.constraint === 'plan_version_project_name_version_key' ||
      pgError.constraint === 'plan_current_pkey')
  )
    return new CommerceError(
      'conflict',
      `a plan named "${name}" already exists in this project`,
    );
  return null;
}

function serviceNameError(error: unknown): CommerceError | null {
  const pgError = error as { code?: string; constraint?: string };
  if (pgError.code !== '23505') return null;
  if (pgError.constraint === 'project_service_project_name_key')
    return new CommerceError(
      'conflict',
      'a service with this name already exists in this project',
    );
  if (pgError.constraint === 'project_service_project_normalized_path_key')
    return new CommerceError(
      'conflict',
      'a service with this path already exists in this project',
    );
  return null;
}

type ProjectServiceRow = {
  id: string;
  project_id: string;
  name: string;
  path: string;
  normalized_path: string;
  linked_offers: number;
  created_at: Date;
  updated_at: Date;
};

const projectServiceColumns = `service.id, service.project_id, service.name,
  service.path, service.normalized_path,
  (SELECT count(*)::int FROM sellable_item AS linked_item
   WHERE linked_item.creator_id = service.creator_id
     AND linked_item.project_id = service.project_id
     AND linked_item.service_id = service.id
     AND linked_item.stage <> 'archived') AS linked_offers,
  service.created_at, service.updated_at`;

function trimmedOrSlug(value: string | undefined, slug: string): string {
  const trimmed = value?.trim();
  if (!trimmed) return slug;
  return trimmed;
}

function projectServiceRecord(row: ProjectServiceRow): ProjectServiceRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    path: row.path,
    normalizedPath: row.normalized_path,
    linkedOffers: row.linked_offers,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

type PlanRow = {
  id: string;
  project_id: string;
  name: string;
  version: number;
  price_minor: string;
  currency: string;
  quota: string;
  quota_unit: string;
  validity_seconds: string;
  operation_costs: Record<string, number>;
  created_at: Date;
};

function planRecord(row: PlanRow, current: boolean, items: number): PlanRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    version: row.version,
    priceMinor: Number(row.price_minor),
    currency: row.currency,
    quota: Number(row.quota),
    quotaUnit: row.quota_unit,
    validitySeconds: Number(row.validity_seconds),
    operations: row.operation_costs,
    createdAt: row.created_at,
    current,
    items,
  };
}

const planColumns = `id, project_id, name, version, price_minor, currency, quota,
  quota_unit, validity_seconds, operation_costs, created_at`;

const qualifiedPlanColumns = `plan.id, plan.project_id, plan.name, plan.version,
  plan.price_minor, plan.currency, plan.quota, plan.quota_unit,
  plan.validity_seconds, plan.operation_costs,
  plan.created_at`;

type ProjectRow = {
  id: string;
  name: string;
  public_id: string;
  status: ProjectRecord['status'];
  config: unknown;
  theme: unknown;
  accent: unknown;
  mark_url: string | null;
  cover_url: string | null;
  intro_video_url: string | null;
  list_layout: unknown;
  cover_style: unknown;
  plan_paid: boolean;
  within_live_slots: boolean;
  restricted: boolean;
  endpoint_count: number;
  plan_count: number;
  item_count: number;
  created_at: Date;
  updated_at: Date;
};
type LockedCreatorPlan = {
  active: boolean;
  state: ServicePlanState;
  sandboxLimit: number;
  liveLimit: number;
};

async function lockCreatorPlan(
  client: PoolClient,
  creatorId: string,
  now: Date,
): Promise<LockedCreatorPlan> {
  await client.query(
    `INSERT INTO creator_service_plan (creator_id)
     VALUES ($1) ON CONFLICT (creator_id) DO NOTHING`,
    [creatorId],
  );
  const plan = await client.query<{
    status: ServicePlanState['status'];
    tier: ServicePlanState['tier'];
    studio_extra_blocks: number;
    grace_ends_at: Date | null;
    launch_grace_ends_at: Date | null;
  }>(
    `SELECT status, tier, studio_extra_blocks, grace_ends_at,
            launch_grace_ends_at
     FROM creator_service_plan
     WHERE creator_id = $1 FOR UPDATE`,
    [creatorId],
  );
  const row = oneRow(plan.rows);
  const state: ServicePlanState = {
    status: effectivePlanStatus(
      { status: row.status, graceEndsAt: row.grace_ends_at },
      now,
    ),
    tier: row.tier,
    studioExtraBlocks: row.studio_extra_blocks,
    graceEndsAt: row.grace_ends_at,
    launchGraceEndsAt: row.launch_grace_ends_at,
  };
  return {
    active: planIsActive(state, now),
    state,
    sandboxLimit: sandboxLimit(state, now),
    liveLimit: liveServiceLimit(state, now),
  };
}

async function loadPlanProjectsAndServices(
  client: Pick<PoolClient, 'query'>,
  creatorId: string,
): Promise<{
  projects: ServicePlanProject[];
  services: ServicePlanService[];
}> {
  const projects = await client.query<{
    id: string;
    name: string;
    status: 'sandbox' | 'live' | 'archived';
    made_live_at: Date | null;
    created_at: Date;
  }>(
    `SELECT id, name, status, made_live_at, created_at
     FROM project WHERE creator_id = $1`,
    [creatorId],
  );
  const services = await client.query<{
    id: string;
    project_id: string;
    name: string;
    created_at: Date;
  }>(
    `SELECT id, project_id, name, created_at
     FROM project_service WHERE creator_id = $1`,
    [creatorId],
  );
  return {
    projects: projects.rows.map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status,
      madeLiveAt: row.made_live_at,
      createdAt: row.created_at,
    })),
    services: services.rows.map((row) => ({
      id: row.id,
      projectId: row.project_id,
      name: row.name,
      createdAt: row.created_at,
    })),
  };
}

function projectRecord(row: ProjectRow): ProjectRecord {
  const theme = marketplaceThemeView(row.theme);
  return {
    id: row.id,
    name: row.name,
    publicId: row.public_id,
    status: row.status,
    config: normalizeProjectConfig(row.config),
    theme,
    accent: marketplaceAccentView(theme, row.accent),
    markUrl: row.mark_url,
    coverUrl: row.cover_url,
    introVideoUrl: row.intro_video_url,
    listLayout: offerListLayoutValue(row.list_layout),
    coverStyle: coverStyleValue(row.cover_style),
    plan: { paid: row.plan_paid, withinLiveSlots: row.within_live_slots },
    endpointCount: row.endpoint_count,
    planCount: row.plan_count,
    itemCount: row.item_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const projectPlanPaidSql = planPaidSql('service_plan');

const projectWithinSlotsSql = projectWithinLiveServicesSql(
  'project',
  'service_plan',
);

const projectRestrictedSql = `(
  project.status = 'live'
  AND (NOT ${projectPlanPaidSql} OR NOT ${projectWithinSlotsSql})
)`;

const projectSandboxLockedSql = `(
  project.status = 'sandbox'
  AND NOT ${planActiveSql('service_plan')}
  AND (SELECT count(*) FROM project AS older
    WHERE older.creator_id = project.creator_id
      AND older.status = 'sandbox'
      AND (older.created_at, older.id) < (project.created_at, project.id)) >= 1
)`;

const projectFrom = `FROM project
  LEFT JOIN creator_service_plan AS service_plan
    ON service_plan.creator_id = project.creator_id`;

const projectColumns = `project.id, project.name, project.public_id,
  project.status, project.config,
  project.theme, project.accent, project.mark_url, project.cover_url,
  project.intro_video_url, project.list_layout, project.cover_style,
  ${projectPlanPaidSql} AS plan_paid,
  ${projectWithinSlotsSql} AS within_live_slots,
  ${projectRestrictedSql} AS restricted,
  (SELECT count(*)::int FROM creator_connection
    WHERE creator_connection.project_id = project.id) AS endpoint_count,
  (SELECT count(DISTINCT plan_version.name)::int FROM plan_version
    WHERE plan_version.project_id = project.id) AS plan_count,
  (SELECT count(*)::int FROM sellable_item
    WHERE sellable_item.project_id = project.id) AS item_count,
  project.created_at, project.updated_at`;

async function requireEditableProject(
  client: PoolClient,
  creatorId: string,
  projectId: string,
): Promise<void> {
  const result = await client.query<{
    status: string;
    restricted: boolean;
    sandbox_locked: boolean;
  }>(
    `SELECT project.status, ${projectRestrictedSql} AS restricted,
            ${projectSandboxLockedSql} AS sandbox_locked
     ${projectFrom}
     WHERE project.creator_id = $1 AND project.id = $2 FOR SHARE OF project`,
    [creatorId, projectId],
  );
  const row = result.rows[0];
  if (row?.status === 'archived')
    throw new CommerceError('project_archived', 'The project is archived.');
  if (row?.sandbox_locked)
    throw new CommerceError(
      'service_plan_restricted',
      'The extra sandbox project is read-only while the service plan is restricted.',
    );
  if (row?.restricted)
    throw new CommerceError('project_restricted', 'The project is restricted.');
}

async function countedProject(
  client: PoolClient,
  creatorId: string,
  projectId: string,
): Promise<ProjectRecord> {
  const result = await client.query<ProjectRow>(
    `SELECT ${projectColumns} ${projectFrom}
     WHERE project.creator_id = $1 AND project.id = $2`,
    [creatorId, projectId],
  );
  const row = result.rows[0];
  if (!row) throw new CommerceError('not_found', 'project not found');
  return projectRecord(row);
}

type ItemRow = {
  id: string;
  project_id: string;
  slug: string;
  link_id: string;
  plan_version_id: string;
  product_ref: string;
  endpoint_url: string;
  service_id: string | null;
  service_name: string | null;
  service_path: string | null;
  service_endpoint_url: string | null;
  within_live_slots: boolean;
  creator_connection_id: string | null;
  display_metadata: ItemView['display_metadata'];
  cover_url: string | null;
  video_url: string | null;
  gallery_urls: unknown;
  gallery_layout: unknown;
  stage: ItemRecord['stage'];
  published_at: Date | null;
  created_at: Date;
};

function galleryUrlsView(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .slice(0, 6);
}

function offerListLayoutValue(value: unknown): OfferListLayout | null {
  if (value === 'cards' || value === 'rows') return value;
  return null;
}

function coverStyleValue(value: unknown): CoverStyle | null {
  if (value === 'image' || value === 'art' || value === 'type') return value;
  return null;
}

function galleryLayoutValue(value: unknown): GalleryLayout | null {
  if (value === 'grid' || value === 'large') return value;
  return null;
}

function itemRecord(row: ItemRow): ItemRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    slug: row.slug,
    linkId: row.link_id,
    planVersionId: row.plan_version_id,
    productRef: row.product_ref,
    endpointUrl: row.endpoint_url,
    serviceId: row.service_id,
    serviceName: row.service_name,
    serviceUrl: resolveServiceUrl(row.service_endpoint_url, row.service_path),
    withinLiveSlots: row.within_live_slots,
    creatorConnectionId: row.creator_connection_id,
    displayMetadata: row.display_metadata,
    coverUrl: row.cover_url,
    videoUrl: row.video_url,
    galleryUrls: galleryUrlsView(row.gallery_urls),
    galleryLayout: galleryLayoutValue(row.gallery_layout),
    stage: row.stage,
    publishedAt: row.published_at,
    createdAt: row.created_at,
  };
}

type CouponRow = {
  id: string;
  sellable_item_id: string;
  code: string;
  normalized_code: string;
  discount_type: 'percent' | 'fixed';
  percent: number | null;
  amount_minor: string | null;
  currency: string | null;
  starts_at: Date | null;
  ends_at: Date | null;
  max_redemptions: number | null;
  reserved_count: number;
  redeemed_count: number;
  active: boolean;
};

const couponColumns = `id, sellable_item_id, code, normalized_code,
  discount_type, percent, amount_minor, currency, starts_at, ends_at,
  max_redemptions, reserved_count, redeemed_count, active`;

function couponView(row: CouponRow): CouponView {
  return {
    id: row.id,
    sellable_item_id: row.sellable_item_id,
    code: row.code,
    discount_type: row.discount_type,
    percent: row.percent,
    amount_minor: row.amount_minor === null ? null : Number(row.amount_minor),
    currency: row.currency,
    starts_at: row.starts_at?.toISOString() ?? null,
    ends_at: row.ends_at?.toISOString() ?? null,
    max_redemptions: row.max_redemptions,
    reserved_count: row.reserved_count,
    redeemed_count: row.redeemed_count,
    active: row.active,
  };
}

function couponError(error: unknown): never {
  const pgError = error as { code?: string };
  if (pgError.code === '23505')
    throw new CommerceError('conflict', 'coupon code already exists');
  if (pgError.code === '23514' || pgError.code === '23503')
    throw new CommerceError('invalid_request', 'coupon is not valid');
  throw error;
}

const itemColumns = `item.id, item.project_id, item.slug, item.link_id,
  item.plan_version_id, item.product_ref,
  item.endpoint_url, item.service_id, item_service.name AS service_name,
  item_service.normalized_path AS service_path,
  endpoint.endpoint_url AS service_endpoint_url,
  ${offerWithinLiveServicesSql(
    'item.service_id',
    'item_service',
    'project',
    'service_plan',
  )} AS within_live_slots,
  item.creator_connection_id,
  item.display_metadata, item.cover_url, item.video_url, item.gallery_urls,
  item.gallery_layout, item.stage, item.published_at,
  item.created_at`;

const itemFrom = `FROM sellable_item AS item
  JOIN project
    ON project.creator_id = item.creator_id
   AND project.id = item.project_id
  LEFT JOIN creator_service_plan AS service_plan
    ON service_plan.creator_id = item.creator_id
  LEFT JOIN project_service AS item_service
    ON item_service.creator_id = item.creator_id
   AND item_service.project_id = item.project_id
   AND item_service.id = item.service_id
  LEFT JOIN LATERAL (
    SELECT connection.endpoint_url
    FROM creator_connection AS connection
    WHERE connection.creator_id = item.creator_id
      AND connection.project_id = item.project_id
    ORDER BY connection.created_at DESC, connection.id DESC
    LIMIT 1
  ) AS endpoint ON true`;

async function findItemRow(
  client: Pick<PoolClient, 'query'>,
  creatorId: string,
  projectId: string | null,
  itemId: string,
  forUpdate = false,
): Promise<ItemRow | null> {
  const result = projectId
    ? await client.query<ItemRow>(
        `SELECT ${itemColumns} ${itemFrom}
         WHERE item.creator_id = $1 AND item.project_id = $2 AND item.id = $3${
           forUpdate ? ' FOR UPDATE OF item' : ''
         }`,
        [creatorId, projectId, itemId],
      )
    : await client.query<ItemRow>(
        `SELECT ${itemColumns} ${itemFrom}
         WHERE item.creator_id = $1 AND item.id = $2`,
        [creatorId, itemId],
      );
  return result.rows[0] ?? null;
}

function itemColumnValue(
  row: ItemRow,
  requestKey: string,
): string | string[] | null | ItemView['display_metadata'] {
  switch (requestKey) {
    case 'plan_version_id':
      return row.plan_version_id;
    case 'slug':
      return row.slug;
    case 'product_ref':
      return row.product_ref;
    case 'endpoint_url':
      return row.endpoint_url;
    case 'service_id':
      return row.service_id;
    case 'creator_connection_id':
      return row.creator_connection_id;
    case 'display_metadata':
      return row.display_metadata;
    case 'cover_url':
      return row.cover_url;
    case 'video_url':
      return row.video_url;
    case 'gallery_urls':
      return galleryUrlsView(row.gallery_urls);
    case 'gallery_layout':
      return galleryLayoutValue(row.gallery_layout);
    default:
      return null;
  }
}

async function requireProjectService(
  client: PoolClient,
  creatorId: string,
  projectId: string,
  serviceId: string,
): Promise<void> {
  const own = await client.query(
    `SELECT 1 FROM project_service
     WHERE creator_id = $1 AND project_id = $2 AND id = $3`,
    [creatorId, projectId, serviceId],
  );
  if (own.rowCount) return;
  const foreign = await client.query(
    `SELECT 1 FROM project_service WHERE creator_id = $1 AND id = $2`,
    [creatorId, serviceId],
  );
  throw new CommerceError(
    'invalid_request',
    foreign.rowCount
      ? 'service belongs to another project'
      : "service is not the creator's",
  );
}

async function projectCreatorEndpoint(
  client: Pick<PoolClient, 'query'>,
  creatorId: string,
  projectId: string,
): Promise<{ id: string; endpointUrl: string } | null> {
  const result = await client.query<{ id: string; endpoint_url: string }>(
    `SELECT id, endpoint_url FROM creator_connection
     WHERE creator_id = $1 AND project_id = $2
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [creatorId, projectId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    endpointUrl: parseCreatorEndpoint(row.endpoint_url) ?? row.endpoint_url,
  };
}

async function insertFirstPlanVersion(
  client: PoolClient,
  input: {
    creatorId: string;
    projectId: string;
    name: string;
    plan: Parameters<OfferStore['createPlan']>[0]['plan'];
    now: Date;
  },
): Promise<PlanRecord> {
  const { creatorId, projectId, name, plan, now } = input;
  const existing = await client.query(
    `SELECT 1 FROM plan_version
     WHERE creator_id = $1 AND project_id = $2 AND name = $3`,
    [creatorId, projectId, name],
  );
  if (existing.rowCount) throw new CommerceError('conflict', 'plan exists');
  const inserted = await client.query<PlanRow>(
    `INSERT INTO plan_version
      (creator_id, project_id, version, name, price_minor, currency, quota,
       quota_unit, validity_seconds, operation_costs, created_at)
     VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING ${planColumns}`,
    [
      creatorId,
      projectId,
      name,
      plan.priceMinor,
      plan.currency,
      plan.quota,
      plan.quotaUnit,
      plan.validitySeconds,
      plan.operations,
      now,
    ],
  );
  const record = planRecord(oneRow(inserted.rows), true, 0);
  await client.query(
    `INSERT INTO plan_current
      (creator_id, project_id, name, plan_version_id, updated_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [creatorId, projectId, name, record.id, now],
  );
  return record;
}

async function insertItemRow(
  client: PoolClient,
  input: {
    creatorId: string;
    projectId: string;
    item: Parameters<OfferStore['createItem']>[0]['item'];
    linkId: string;
    now: Date;
  },
): Promise<ItemRecord> {
  const { creatorId, projectId, item, linkId, now } = input;
  const plan = await client.query(
    `SELECT 1 FROM plan_version
     WHERE creator_id = $1 AND project_id = $2 AND id = $3`,
    [creatorId, projectId, item.plan_version_id],
  );
  if (!plan.rowCount)
    throw new CommerceError(
      'invalid_request',
      'plan version does not belong to the project',
    );
  await requireProjectService(client, creatorId, projectId, item.service_id);
  const endpoint = await projectCreatorEndpoint(client, creatorId, projectId);
  if (!endpoint)
    throw new CommerceError(
      'invalid_request',
      'Set the Creator endpoint URL first.',
    );
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO sellable_item
      (creator_id, project_id, slug, link_id, plan_version_id,
       product_ref, endpoint_url, service_id, creator_connection_id,
       display_metadata, cover_url, video_url, gallery_urls, gallery_layout,
       created_at, stage)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
       'draft')
     RETURNING id`,
    [
      creatorId,
      projectId,
      item.slug,
      linkId,
      item.plan_version_id,
      trimmedOrSlug(item.product_ref, item.slug),
      endpoint.endpointUrl,
      item.service_id,
      endpoint.id,
      item.display_metadata,
      item.cover_url ?? null,
      item.video_url ?? null,
      JSON.stringify(item.gallery_urls ?? []),
      item.gallery_layout ?? null,
      now,
    ],
  );
  const row = await findItemRow(
    client,
    creatorId,
    projectId,
    oneRow(inserted.rows).id,
  );
  if (!row) throw new Error('item row was not created');
  return itemRecord(row);
}

export class PostgresOfferStore implements OfferStore {
  constructor(private readonly pool: Pool) {}

  async findActiveApiToken(tokenHash: string): Promise<string | null> {
    const result = await this.pool.query<{ creator_id: string }>(
      `SELECT creator_id FROM creator_key WHERE key_hash = $1 AND revoked_at IS NULL`,
      [tokenHash],
    );
    return result.rows[0]?.creator_id ?? null;
  }

  async listApiTokens(
    creatorId: string,
  ): Promise<{ id: string; createdAt: Date; revokedAt: Date | null }[]> {
    const result = await this.pool.query<{
      id: string;
      created_at: Date;
      revoked_at: Date | null;
    }>(
      `SELECT id, created_at, revoked_at FROM creator_key
       WHERE creator_id = $1
       ORDER BY created_at DESC, id`,
      [creatorId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      revokedAt: row.revoked_at,
    }));
  }

  async listProjects(creatorId: string): Promise<ProjectRecord[]> {
    const result = await this.pool.query<ProjectRow>(
      `SELECT ${projectColumns} ${projectFrom}
       WHERE project.creator_id = $1 ORDER BY project.created_at, project.id`,
      [creatorId],
    );
    return result.rows.map(projectRecord);
  }

  async findProject(
    creatorId: string,
    projectId: string,
  ): Promise<ProjectRecord | null> {
    const result = await this.pool.query<ProjectRow>(
      `SELECT ${projectColumns} ${projectFrom}
       WHERE project.creator_id = $1 AND project.id = $2`,
      [creatorId, projectId],
    );
    const row = result.rows[0];
    return row ? projectRecord(row) : null;
  }

  async createProject(input: Parameters<OfferStore['createProject']>[0]) {
    const { creatorId, name, now, audit } = input;
    try {
      return await transaction(this.pool, async (client) => {
        const plan = await lockCreatorPlan(client, creatorId, now);
        const sandboxCount = await client.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM project
           WHERE creator_id = $1 AND status = 'sandbox'`,
          [creatorId],
        );
        if (oneRow(sandboxCount.rows).count >= plan.sandboxLimit)
          throw new CommerceError(
            'sandbox_limit',
            `The sandbox project limit (${plan.sandboxLimit}) is reached. Choose a larger plan for another sandbox project.`,
            '/setup',
          );
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO project
             (creator_id, name, status, created_at, updated_at)
           VALUES ($1, $2, 'sandbox', $3, $3)
           RETURNING id`,
          [creatorId, name, now],
        );
        const record = await countedProject(
          client,
          creatorId,
          oneRow(inserted.rows).id,
        );
        // A new project starts with the platform template, so the plan editor
        // never opens on an empty pick list.
        await client.query(
          `INSERT INTO offer_option
            (creator_id, project_id, currencies, quota_units,
             validity_presets, operation_names, updated_at)
           VALUES ($1, $2,
             ARRAY['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'CNY', 'INR', 'BRL'],
             ARRAY['credits', 'requests', 'tokens', 'minutes'],
             ARRAY[2592000, 7776000, 31536000],
             ARRAY['generate', 'analyze', 'render'], $3)
           ON CONFLICT (project_id) DO NOTHING`,
          [creatorId, record.id, now],
        );
        await appendAudit(client, creatorId, {
          ...audit,
          entityId: record.id,
          projectId: record.id,
        });
        return record;
      });
    } catch (error) {
      throw constraintError(error) ?? error;
    }
  }

  async renameProject(input: Parameters<OfferStore['renameProject']>[0]) {
    const { creatorId, projectId, name, now, audit } = input;
    try {
      return await transaction(this.pool, async (client) => {
        const updated = await client.query<{ id: string }>(
          `UPDATE project SET name = $3, updated_at = $4
           WHERE creator_id = $1 AND id = $2
           RETURNING id`,
          [creatorId, projectId, name, now],
        );
        const row = updated.rows[0];
        if (!row) throw new CommerceError('not_found', 'project not found');
        const record = await countedProject(client, creatorId, row.id);
        await appendAudit(client, creatorId, {
          ...audit,
          projectId: record.id,
        });
        return record;
      });
    } catch (error) {
      throw constraintError(error) ?? error;
    }
  }

  async saveProjectConfig(
    input: Parameters<OfferStore['saveProjectConfig']>[0],
  ) {
    const { creatorId, projectId, mode, config, now, audit } = input;
    if (
      config.payment_paths.includes('provider_checkout') &&
      (config.checkout_url === null ||
        !config.checkout_url.startsWith('https://') ||
        /^https:\/\/[^/?#]*@/.test(config.checkout_url))
    )
      throw new CommerceError(
        'invalid_request',
        'checkout page must be HTTPS without credentials',
      );
    if (
      !config.payment_paths.includes('provider_checkout') &&
      config.checkout_url !== null
    )
      throw new CommerceError(
        'invalid_request',
        'Only Provider checkout takes a checkout URL.',
      );
    return transaction(this.pool, async (client) => {
      await requireEditableProject(client, creatorId, projectId);
      const current = await client.query<{ config: unknown }>(
        `SELECT config FROM project
         WHERE creator_id = $1 AND id = $2 FOR UPDATE`,
        [creatorId, projectId],
      );
      const previous = current.rows[0];
      if (!previous) throw new CommerceError('not_found', 'project not found');
      const nextConfig = normalizeProjectConfig(previous.config);
      nextConfig[mode] = config;
      await client.query(
        `UPDATE project SET config = $3, updated_at = $4
         WHERE creator_id = $1 AND id = $2`,
        [creatorId, projectId, JSON.stringify(nextConfig), now],
      );
      const record = await countedProject(client, creatorId, projectId);
      await appendAudit(client, creatorId, {
        ...audit,
        projectId,
        before: { mode, config: previous.config },
        after: { mode, config },
      });
      return record;
    });
  }

  async saveProjectMarketplace(
    input: Parameters<OfferStore['saveProjectMarketplace']>[0],
  ) {
    const { creatorId, projectId, marketplace, now, audit } = input;
    try {
      return await transaction(this.pool, async (client) => {
        await requireEditableProject(client, creatorId, projectId);
        const updated = await client.query<{ id: string }>(
          `UPDATE project
           SET theme = $3, accent = $4, mark_url = $5, cover_url = $6,
             intro_video_url = $7, list_layout = $8, cover_style = $9,
             updated_at = $10
           WHERE creator_id = $1 AND id = $2
           RETURNING id`,
          [
            creatorId,
            projectId,
            marketplace.theme,
            marketplace.accent,
            marketplace.mark_url,
            marketplace.cover_url,
            marketplace.intro_video_url,
            marketplace.list_layout,
            marketplace.cover_style,
            now,
          ],
        );
        const row = updated.rows[0];
        if (!row) throw new CommerceError('not_found', 'project not found');
        const record = await countedProject(client, creatorId, row.id);
        await appendAudit(client, creatorId, {
          ...audit,
          projectId: record.id,
        });
        return record;
      });
    } catch (error) {
      throw constraintError(error) ?? error;
    }
  }

  async archiveProject(input: Parameters<OfferStore['archiveProject']>[0]) {
    const { creatorId, projectId, now, audit } = input;
    return transaction(this.pool, async (client) => {
      const updated = await client.query<{ id: string }>(
        `UPDATE project SET status = 'archived', updated_at = $3
         WHERE creator_id = $1 AND id = $2 AND status <> 'archived'
         RETURNING id`,
        [creatorId, projectId, now],
      );
      const row = updated.rows[0];
      if (!row) return countedProject(client, creatorId, projectId);
      const record = await countedProject(client, creatorId, row.id);
      await appendAudit(client, creatorId, {
        ...audit,
        projectId: record.id,
      });
      return record;
    });
  }

  async unarchiveProject(input: Parameters<OfferStore['unarchiveProject']>[0]) {
    const { creatorId, projectId, now, audit } = input;
    return transaction(this.pool, async (client) => {
      const plan = await lockCreatorPlan(client, creatorId, now);
      const current = await client.query<{ status: string }>(
        `SELECT status FROM project
         WHERE creator_id = $1 AND id = $2 FOR UPDATE`,
        [creatorId, projectId],
      );
      const project = current.rows[0];
      if (!project) throw new CommerceError('not_found', 'project not found');
      if (project.status !== 'archived')
        return countedProject(client, creatorId, projectId);
      const sandboxCount = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM project
         WHERE creator_id = $1 AND status = 'sandbox'`,
        [creatorId],
      );
      if (oneRow(sandboxCount.rows).count >= plan.sandboxLimit)
        throw new CommerceError(
          'sandbox_limit',
          `The sandbox project limit (${plan.sandboxLimit}) is reached. Choose a larger plan for another sandbox project.`,
          '/setup',
        );
      const updated = await client.query<{ id: string }>(
        `UPDATE project SET status = 'sandbox', made_live_at = NULL,
           updated_at = $3
         WHERE creator_id = $1 AND id = $2 AND status = 'archived'
         RETURNING id`,
        [creatorId, projectId, now],
      );
      const row = updated.rows[0];
      if (!row) return countedProject(client, creatorId, projectId);
      const record = await countedProject(client, creatorId, row.id);
      await appendAudit(client, creatorId, {
        ...audit,
        projectId: record.id,
      });
      return record;
    });
  }

  async createPlan(input: Parameters<OfferStore['createPlan']>[0]) {
    const { creatorId, projectId, name, plan, now, audit } = input;
    try {
      return await transaction(this.pool, async (client) => {
        await requireEditableProject(client, creatorId, projectId);
        const record = await insertFirstPlanVersion(client, {
          creatorId,
          projectId,
          name,
          plan,
          now,
        });
        await appendAudit(client, creatorId, { ...audit, entityId: record.id });
        return record;
      });
    } catch (error) {
      throw constraintError(error) ?? error;
    }
  }

  async createOffer(
    input: Parameters<NonNullable<OfferStore['createOffer']>>[0],
  ) {
    const {
      creatorId,
      projectId,
      name,
      plan,
      item,
      now,
      planAudit,
      itemAudit,
      linkId,
    } = input;
    try {
      return await transaction(this.pool, async (client) => {
        await requireEditableProject(client, creatorId, projectId);
        const planRecord = await insertFirstPlanVersion(client, {
          creatorId,
          projectId,
          name,
          plan,
          now,
        });
        await appendAudit(client, creatorId, {
          ...planAudit,
          entityId: planRecord.id,
        });
        const itemRecord = await insertItemRow(client, {
          creatorId,
          projectId,
          item: {
            ...item,
            project_id: projectId,
            plan_version_id: planRecord.id,
          },
          linkId,
          now,
        });
        await appendAudit(client, creatorId, {
          ...itemAudit,
          entityId: itemRecord.id,
        });
        return { plan: planRecord, item: itemRecord };
      });
    } catch (error) {
      throw itemSlugError(error) ?? constraintError(error) ?? error;
    }
  }

  async addPlanVersion(input: Parameters<OfferStore['addPlanVersion']>[0]) {
    const { creatorId, projectId, name, plan, now, audit } = input;
    try {
      return await transaction(this.pool, async (client) => {
        await requireEditableProject(client, creatorId, projectId);
        const next = await client.query<{ version: number | null }>(
          `SELECT MAX(version) AS version FROM plan_version
           WHERE creator_id = $1 AND project_id = $2 AND name = $3`,
          [creatorId, projectId, name],
        );
        const latest = next.rows[0]?.version;
        if (!latest) throw new CommerceError('not_found', 'plan not found');
        const previous = await client.query<{
          plan_version_id: string;
          version: number;
        }>(
          `SELECT pointer.plan_version_id, plan.version
           FROM plan_current AS pointer
           JOIN plan_version AS plan
             ON plan.creator_id = pointer.creator_id
            AND plan.project_id = pointer.project_id
            AND plan.id = pointer.plan_version_id
           WHERE pointer.creator_id = $1 AND pointer.project_id = $2
             AND pointer.name = $3
           FOR UPDATE OF pointer`,
          [creatorId, projectId, name],
        );
        const inserted = await client.query<PlanRow>(
          `INSERT INTO plan_version
            (creator_id, project_id, version, name, price_minor, currency, quota,
             quota_unit, validity_seconds, operation_costs, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING ${planColumns}`,
          [
            creatorId,
            projectId,
            latest + 1,
            name,
            plan.priceMinor,
            plan.currency,
            plan.quota,
            plan.quotaUnit,
            plan.validitySeconds,
            plan.operations,
            now,
          ],
        );
        const replaced = previous.rows[0];
        await client.query(
          `INSERT INTO plan_current
            (creator_id, project_id, name, plan_version_id, updated_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (creator_id, project_id, name) DO UPDATE
             SET plan_version_id = EXCLUDED.plan_version_id,
                 updated_at = EXCLUDED.updated_at`,
          [creatorId, projectId, name, oneRow(inserted.rows).id, now],
        );
        const { movedOfferIds, offerCount } = await movePlanOffersToVersion(
          client,
          creatorId,
          projectId,
          name,
          oneRow(inserted.rows).id,
        );
        const record = planRecord(oneRow(inserted.rows), true, offerCount);
        await appendAudit(client, creatorId, {
          ...audit,
          entityId: record.id,
          before: {
            version: replaced?.version,
            plan_version_id: replaced?.plan_version_id,
          },
          after: {
            ...audit.after,
            name,
            version: record.version,
            superseded_version: replaced?.version,
            superseded_plan_version_id: replaced?.plan_version_id,
            moved_offer_ids: movedOfferIds,
            moved_offer_count: movedOfferIds.length,
          },
        });
        return record;
      });
    } catch (error) {
      throw constraintError(error) ?? error;
    }
  }

  async rollbackPlan(input: Parameters<OfferStore['rollbackPlan']>[0]) {
    const { creatorId, projectId, name, version, now, audit } = input;
    return transaction(this.pool, async (client) => {
      await requireEditableProject(client, creatorId, projectId);
      const current = await client.query<{
        plan_version_id: string;
        version: number;
      }>(
        `SELECT pointer.plan_version_id, plan.version
         FROM plan_current AS pointer
         JOIN plan_version AS plan
           ON plan.creator_id = pointer.creator_id
          AND plan.project_id = pointer.project_id
          AND plan.id = pointer.plan_version_id
         WHERE pointer.creator_id = $1 AND pointer.project_id = $2
           AND pointer.name = $3
         FOR UPDATE OF pointer`,
        [creatorId, projectId, name],
      );
      const replaced = current.rows[0];
      if (!replaced) throw new CommerceError('not_found', 'plan not found');
      const target = await client.query<PlanRow>(
        `SELECT ${planColumns} FROM plan_version
         WHERE creator_id = $1 AND project_id = $2 AND name = $3 AND version = $4`,
        [creatorId, projectId, name, version],
      );
      const row = target.rows[0];
      if (!row) throw new CommerceError('not_found', 'plan version not found');
      if (row.id === replaced.plan_version_id)
        throw new CommerceError(
          'invalid_request',
          'version is already current',
        );
      await client.query(
        `UPDATE plan_current SET plan_version_id = $4, updated_at = $5
         WHERE creator_id = $1 AND project_id = $2 AND name = $3`,
        [creatorId, projectId, name, row.id, now],
      );
      const { movedOfferIds, offerCount } = await movePlanOffersToVersion(
        client,
        creatorId,
        projectId,
        name,
        row.id,
      );
      const record = planRecord(row, true, offerCount);
      await appendAudit(client, creatorId, {
        ...audit,
        entityId: record.id,
        before: {
          version: replaced.version,
          plan_version_id: replaced.plan_version_id,
        },
        after: {
          ...audit.after,
          name,
          version: record.version,
          plan_version_id: record.id,
          replaced_version: replaced.version,
          replaced_plan_version_id: replaced.plan_version_id,
          moved_offer_ids: movedOfferIds,
          moved_offer_count: movedOfferIds.length,
        },
      });
      return record;
    });
  }

  async renamePlan(input: Parameters<OfferStore['renamePlan']>[0]) {
    const { creatorId, projectId, name, newName, now, audit } = input;
    try {
      return await transaction(this.pool, async (client) => {
        await requireEditableProject(client, creatorId, projectId);
        const pointer = await client.query<{ plan_version_id: string }>(
          `SELECT plan_version_id FROM plan_current
           WHERE creator_id = $1 AND project_id = $2 AND name = $3
           FOR UPDATE`,
          [creatorId, projectId, name],
        );
        const versions = await client.query<PlanRow>(
          `SELECT ${planColumns} FROM plan_version
           WHERE creator_id = $1 AND project_id = $2 AND name = $3
           ORDER BY version DESC FOR UPDATE`,
          [creatorId, projectId, name],
        );
        const rows = versions.rows;
        if (!rows.length)
          throw new CommerceError('not_found', 'plan not found');
        if (newName !== name) {
          const collision = await client.query(
            `SELECT 1 FROM plan_version
             WHERE creator_id = $1 AND project_id = $2 AND name = $3
             LIMIT 1`,
            [creatorId, projectId, newName],
          );
          if (collision.rowCount)
            throw new CommerceError(
              'conflict',
              `a plan named "${newName}" already exists in this project`,
            );
          await client.query(
            `UPDATE plan_version SET name = $4
             WHERE creator_id = $1 AND project_id = $2 AND name = $3`,
            [creatorId, projectId, name, newName],
          );
          await client.query(
            `UPDATE plan_current SET name = $4, updated_at = $5
             WHERE creator_id = $1 AND project_id = $2 AND name = $3`,
            [creatorId, projectId, name, newName, now],
          );
        }
        const firstRow = oneRow(rows);
        const currentId = pointer.rows[0]?.plan_version_id ?? firstRow.id;
        const currentRow = rows.find((row) => row.id === currentId) ?? firstRow;
        const held = await client.query<{ items: string }>(
          `SELECT COUNT(*) AS items FROM sellable_item
           WHERE creator_id = $1 AND project_id = $2 AND plan_version_id = $3`,
          [creatorId, projectId, currentRow.id],
        );
        const record = planRecord(
          { ...currentRow, name: newName },
          true,
          Number(oneRow(held.rows).items),
        );
        await appendAudit(client, creatorId, {
          ...audit,
          entityId: record.id,
          projectId,
          before: { name },
          after: { name: newName },
        });
        return record;
      });
    } catch (error) {
      throw planNameError(error, newName) ?? constraintError(error) ?? error;
    }
  }

  async deletePlan(
    input: Parameters<OfferStore['deletePlan']>[0],
  ): Promise<PlanDeletedView | null> {
    const { creatorId, projectId, name, audit } = input;
    try {
      return await transaction(this.pool, async (client) => {
        await requireEditableProject(client, creatorId, projectId);
        const pointer = await client.query<{ plan_version_id: string }>(
          `SELECT plan_version_id FROM plan_current
           WHERE creator_id = $1 AND project_id = $2 AND name = $3
           FOR UPDATE`,
          [creatorId, projectId, name],
        );
        const versions = await client.query<{ id: string; version: number }>(
          `SELECT id, version FROM plan_version
           WHERE creator_id = $1 AND project_id = $2 AND name = $3
           ORDER BY version DESC FOR UPDATE`,
          [creatorId, projectId, name],
        );
        if (!versions.rows.length) return null;
        const ids = versions.rows.map((row) => row.id);
        const held = await client.query<{ slug: string }>(
          `SELECT slug FROM sellable_item
           WHERE creator_id = $1 AND project_id = $2
             AND plan_version_id = ANY($3::uuid[])
           ORDER BY slug`,
          [creatorId, projectId, ids],
        );
        if (held.rows.length)
          throw new PlanInUseError(held.rows.map((row) => row.slug));
        const refs = await client.query<{
          orders: number;
          entitlements: number;
          price_links: number;
        }>(
          `SELECT
             (SELECT count(*)::int FROM commerce_order
              WHERE creator_id = $1
                AND plan_version_id = ANY($2::uuid[])) AS orders,
             (SELECT count(*)::int FROM entitlement
              WHERE creator_id = $1
                AND plan_version_id = ANY($2::uuid[])) AS entitlements`,
          [creatorId, ids],
        );
        const counts = oneRow(refs.rows);
        const reasons: string[] = [];
        if (counts.orders > 0)
          reasons.push(
            `${counts.orders} ${counts.orders === 1 ? 'order' : 'orders'}`,
          );
        if (counts.entitlements > 0)
          reasons.push(
            `${counts.entitlements} ${
              counts.entitlements === 1 ? 'entitlement' : 'entitlements'
            }`,
          );
        if (reasons.length)
          throw new CommerceError(
            'conflict',
            `This plan cannot be deleted because stored records still reference its versions: ${reasons.join(
              ', ',
            )}.`,
          );
        await client.query(
          `DELETE FROM plan_current
           WHERE creator_id = $1 AND project_id = $2 AND name = $3`,
          [creatorId, projectId, name],
        );
        await client.query(
          `DELETE FROM plan_version
           WHERE creator_id = $1 AND project_id = $2 AND name = $3`,
          [creatorId, projectId, name],
        );
        const currentId =
          pointer.rows[0]?.plan_version_id ?? oneRow(versions.rows).id;
        await appendAudit(client, creatorId, {
          ...audit,
          entityId: currentId,
          projectId,
          before: {
            name,
            versions: versions.rows
              .map((row) => row.version)
              .sort((a, b) => a - b),
          },
          after: {},
        });
        return { name, versions: versions.rows.length };
      });
    } catch (error) {
      if (error instanceof PlanInUseError) throw error;
      const pgError = error as { code?: string };
      if (pgError.code === '23503')
        throw new CommerceError(
          'conflict',
          'This plan cannot be deleted because stored records still reference its versions.',
        );
      throw error;
    }
  }

  async listPlans(creatorId: string, projectId: string): Promise<PlanRecord[]> {
    const result = await this.pool.query<
      PlanRow & { current: boolean; items: string }
    >(
      `SELECT ${qualifiedPlanColumns},
         COALESCE(pointer.plan_version_id = plan.id, false) AS current,
         (SELECT COUNT(*) FROM sellable_item AS item
          WHERE item.creator_id = plan.creator_id
            AND item.project_id = plan.project_id
            AND item.plan_version_id = plan.id) AS items
       FROM plan_version AS plan
       LEFT JOIN plan_current AS pointer
         ON pointer.creator_id = plan.creator_id
        AND pointer.project_id = plan.project_id
        AND pointer.name = plan.name
       WHERE plan.creator_id = $1 AND plan.project_id = $2
       ORDER BY plan.name, plan.version DESC`,
      [creatorId, projectId],
    );
    return result.rows.map((row) =>
      planRecord(row, row.current, Number(row.items)),
    );
  }

  async getOfferOptions(
    creatorId: string,
    projectId: string,
  ): Promise<OfferOptionRecord | null> {
    const result = await this.pool.query<{
      currencies: string[];
      quota_units: string[];
      validity_presets: string[];
      operation_names: string[];
      updated_at: Date;
    }>(
      `SELECT currencies, quota_units, validity_presets, operation_names,
              updated_at
       FROM offer_option
       WHERE creator_id = $1 AND project_id = $2`,
      [creatorId, projectId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      currencies: row.currencies,
      quotaUnits: row.quota_units,
      validityPresets: row.validity_presets.map(Number),
      operationNames: row.operation_names,
      updatedAt: row.updated_at,
    };
  }

  async saveOfferOptions(
    input: Parameters<NonNullable<OfferStore['saveOfferOptions']>>[0],
  ): Promise<OfferOptionRecord> {
    const { creatorId, projectId, options, now, audit } = input;
    return transaction(this.pool, async (client) => {
      await requireEditableProject(client, creatorId, projectId);
      const saved = await client.query<{ updated_at: Date }>(
        `INSERT INTO offer_option
          (creator_id, project_id, currencies, quota_units,
           validity_presets, operation_names, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (project_id) DO UPDATE
           SET currencies = EXCLUDED.currencies,
               quota_units = EXCLUDED.quota_units,
               validity_presets = EXCLUDED.validity_presets,
               operation_names = EXCLUDED.operation_names,
               updated_at = EXCLUDED.updated_at
           WHERE offer_option.creator_id = EXCLUDED.creator_id
         RETURNING updated_at`,
        [
          creatorId,
          projectId,
          options.currencies,
          options.quota_units,
          options.validity_presets,
          options.operation_names,
          now,
        ],
      );
      if (!saved.rows[0])
        throw new CommerceError('not_found', 'project not found');
      await appendAudit(client, creatorId, {
        ...audit,
        projectId,
        entityId: projectId,
      });
      return {
        currencies: options.currencies,
        quotaUnits: options.quota_units,
        validityPresets: options.validity_presets,
        operationNames: options.operation_names,
        updatedAt: saved.rows[0].updated_at,
      };
    });
  }

  async findCreatorEndpoint(
    creatorId: string,
    projectId: string,
  ): Promise<string | null> {
    const result = await this.pool.query<{ endpoint_url: string }>(
      `SELECT endpoint_url FROM creator_connection
       WHERE creator_id = $1 AND project_id = $2
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [creatorId, projectId],
    );
    return result.rows[0]?.endpoint_url ?? null;
  }

  async listProjectServices(
    creatorId: string,
    projectId: string,
  ): Promise<ProjectServiceRecord[]> {
    const result = await this.pool.query<ProjectServiceRow>(
      `SELECT ${projectServiceColumns}
       FROM project_service AS service
       WHERE service.creator_id = $1 AND service.project_id = $2
       ORDER BY service.name, service.id`,
      [creatorId, projectId],
    );
    return result.rows.map(projectServiceRecord);
  }

  async createProjectService(
    input: Parameters<NonNullable<OfferStore['createProjectService']>>[0],
  ): Promise<ProjectServiceRecord> {
    const { creatorId, projectId, id, name, path, normalizedPath, now, audit } =
      input;
    try {
      return await transaction(this.pool, async (client) => {
        const plan = await lockCreatorPlan(client, creatorId, now);
        const projectResult = await client.query<{
          status: string;
          created_at: Date;
          id: string;
        }>(
          `SELECT id, status, created_at FROM project
           WHERE creator_id = $1 AND id = $2 FOR UPDATE`,
          [creatorId, projectId],
        );
        const project = projectResult.rows[0];
        if (!project) throw new CommerceError('not_found', 'project not found');
        if (project.status === 'archived')
          throw new CommerceError(
            'project_archived',
            'The project is archived.',
          );
        if (project.status === 'live') {
          if (!plan.active)
            throw new CommerceError(
              'service_plan_restricted',
              'The service plan is restricted. Choose a plan to add live services.',
              '/setup',
            );
          const { projects, services } = await loadPlanProjectsAndServices(
            client,
            creatorId,
          );
          const available = availableLiveServices(
            plan.state,
            projects,
            services,
            now,
          );
          if (available < 1) {
            const used = liveServices(projects, services).length;
            throw new CommerceError(
              'over_live_slots',
              `Live-service capacity is full: your plan covers ${plan.liveLimit} live service(s) and ${used} are in use. Choose a larger plan or add Studio blocks.`,
              '/setup',
            );
          }
        } else if (!plan.active) {
          const { projects } = await loadPlanProjectsAndServices(
            client,
            creatorId,
          );
          const olderSandbox = projects.some(
            (candidate) =>
              candidate.status === 'sandbox' &&
              candidate.id !== project.id &&
              (candidate.createdAt.getTime() < project.created_at.getTime() ||
                (candidate.createdAt.getTime() ===
                  project.created_at.getTime() &&
                  candidate.id < project.id)),
          );
          if (olderSandbox)
            throw new CommerceError(
              'service_plan_restricted',
              'The extra sandbox project is read-only while the service plan is restricted.',
            );
        }
        const inserted = await client.query<{
          id: string;
          project_id: string;
          name: string;
          path: string;
          normalized_path: string;
          created_at: Date;
          updated_at: Date;
        }>(
          `INSERT INTO project_service
            (id, creator_id, project_id, name, path, normalized_path,
             created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
           RETURNING id, project_id, name, path, normalized_path,
             created_at, updated_at`,
          [id, creatorId, projectId, name, path, normalizedPath, now],
        );
        const row = oneRow(inserted.rows);
        const record = projectServiceRecord({ ...row, linked_offers: 0 });
        await appendAudit(client, creatorId, { ...audit, projectId });
        return record;
      });
    } catch (error) {
      throw serviceNameError(error) ?? constraintError(error) ?? error;
    }
  }

  async updateProjectService(
    input: Parameters<NonNullable<OfferStore['updateProjectService']>>[0],
  ): Promise<ProjectServiceRecord | null> {
    const {
      creatorId,
      projectId,
      serviceId,
      name,
      path,
      normalizedPath,
      now,
      audit,
    } = input;
    try {
      return await transaction(this.pool, async (client) => {
        await requireEditableProject(client, creatorId, projectId);
        const updated = await client.query<{
          id: string;
          project_id: string;
          name: string;
          path: string;
          normalized_path: string;
          created_at: Date;
          updated_at: Date;
        }>(
          `UPDATE project_service
           SET name = $4, path = $5, normalized_path = $6, updated_at = $7
           WHERE creator_id = $1 AND project_id = $2 AND id = $3
           RETURNING id, project_id, name, path, normalized_path,
             created_at, updated_at`,
          [creatorId, projectId, serviceId, name, path, normalizedPath, now],
        );
        const row = updated.rows[0];
        if (!row) return null;
        const linked = await client.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM sellable_item
           WHERE creator_id = $1 AND project_id = $2 AND service_id = $3
             AND stage <> 'archived'`,
          [creatorId, projectId, serviceId],
        );
        await appendAudit(client, creatorId, { ...audit, projectId });
        return projectServiceRecord({
          ...row,
          linked_offers: oneRow(linked.rows).count,
        });
      });
    } catch (error) {
      throw serviceNameError(error) ?? constraintError(error) ?? error;
    }
  }

  async removeProjectService(
    input: Parameters<NonNullable<OfferStore['removeProjectService']>>[0],
  ): Promise<ProjectServiceRecord | null> {
    const { creatorId, projectId, serviceId, audit } = input;
    return transaction(this.pool, async (client) => {
      await requireEditableProject(client, creatorId, projectId);
      const current = await client.query<ProjectServiceRow>(
        `SELECT ${projectServiceColumns}
         FROM project_service AS service
         WHERE service.creator_id = $1 AND service.project_id = $2
           AND service.id = $3
         FOR UPDATE OF service`,
        [creatorId, projectId, serviceId],
      );
      const row = current.rows[0];
      if (!row) return null;
      if (row.linked_offers > 0)
        throw new CommerceError(
          'conflict',
          row.linked_offers === 1
            ? '1 offer uses this service. Archive that offer first.'
            : `${row.linked_offers} offers use this service. Archive those offers first.`,
        );
      await client.query(
        `DELETE FROM project_service
         WHERE creator_id = $1 AND project_id = $2 AND id = $3`,
        [creatorId, projectId, serviceId],
      );
      await appendAudit(client, creatorId, { ...audit, projectId });
      return projectServiceRecord({ ...row, linked_offers: 0 });
    });
  }

  async createItem(input: Parameters<OfferStore['createItem']>[0]) {
    const { creatorId, projectId, item, linkId, now, audit } = input;
    try {
      return await transaction(this.pool, async (client) => {
        await requireEditableProject(client, creatorId, projectId);
        const record = await insertItemRow(client, {
          creatorId,
          projectId,
          item,
          linkId,
          now,
        });
        await appendAudit(client, creatorId, { ...audit, entityId: record.id });
        return record;
      });
    } catch (error) {
      throw itemSlugError(error) ?? constraintError(error) ?? error;
    }
  }

  async findItem(
    creatorId: string,
    projectId: string | null,
    itemId: string,
  ): Promise<ItemRecord | null> {
    const row = await findItemRow(this.pool, creatorId, projectId, itemId);
    return row ? itemRecord(row) : null;
  }

  async updateItem(input: Parameters<OfferStore['updateItem']>[0]) {
    const { creatorId, projectId, itemId, changes, audit } = input;
    try {
      return await transaction(this.pool, async (client) => {
        await requireEditableProject(client, creatorId, projectId);
        const row = await findItemRow(
          client,
          creatorId,
          projectId,
          itemId,
          true,
        );
        if (!row) throw new CommerceError('not_found', 'item not found');
        if (
          changes.plan_version_id !== undefined &&
          changes.plan_version_id !== row.plan_version_id
        ) {
          const target = await client.query(
            `SELECT 1 FROM plan_version
             WHERE creator_id = $1 AND project_id = $2 AND id = $3`,
            [creatorId, projectId, changes.plan_version_id],
          );
          if (!target.rows[0]) {
            const foreign = await client.query(
              `SELECT 1 FROM plan_version
               WHERE creator_id = $1 AND id = $2`,
              [creatorId, changes.plan_version_id],
            );
            throw new CommerceError(
              'invalid_request',
              foreign.rowCount
                ? 'plan version belongs to another project'
                : "plan version is not the creator's",
            );
          }
        }
        let derived: {
          endpoint_url: string;
          creator_connection_id: string;
        } | null = null;
        if (changes.service_id !== undefined) {
          await requireProjectService(
            client,
            creatorId,
            projectId,
            changes.service_id,
          );
          const endpoint = await projectCreatorEndpoint(
            client,
            creatorId,
            projectId,
          );
          if (!endpoint)
            throw new CommerceError(
              'invalid_request',
              'Set the Creator endpoint URL first.',
            );
          derived = {
            endpoint_url: endpoint.endpointUrl,
            creator_connection_id: endpoint.id,
          };
        }
        const effectiveSlug = changes.slug ?? row.slug;
        const effective: Record<string, unknown> = {
          ...changes,
          ...(changes.product_ref !== undefined
            ? { product_ref: changes.product_ref.trim() || effectiveSlug }
            : {}),
          ...(derived ?? {}),
        };
        const columns: [string, string][] = [
          ['slug', 'slug'],
          ['plan_version_id', 'plan_version_id'],
          ['product_ref', 'product_ref'],
          ['endpoint_url', 'endpoint_url'],
          ['service_id', 'service_id'],
          ['creator_connection_id', 'creator_connection_id'],
          ['display_metadata', 'display_metadata'],
          ['cover_url', 'cover_url'],
          ['video_url', 'video_url'],
          ['gallery_urls', 'gallery_urls'],
          ['gallery_layout', 'gallery_layout'],
        ];
        const values: unknown[] = [creatorId, projectId, itemId];
        const assignments: string[] = [];
        const previous: Record<string, unknown> = {};
        for (const [requestKey, column] of columns) {
          const value = effective[requestKey];
          if (value === undefined) continue;
          values.push(
            column === 'gallery_urls' ? JSON.stringify(value) : value,
          );
          assignments.push(`${column} = $${values.length}`);
          const before = itemColumnValue(row, requestKey);
          if (!isDeepStrictEqual(value, before)) previous[requestKey] = before;
        }
        if (!assignments.length) return itemRecord(row);
        await client.query(
          `UPDATE sellable_item SET ${assignments.join(', ')}
           WHERE creator_id = $1 AND project_id = $2 AND id = $3`,
          values,
        );
        await appendAudit(client, creatorId, { ...audit, before: previous });
        const updated = await findItemRow(client, creatorId, projectId, itemId);
        if (!updated) throw new CommerceError('not_found', 'item not found');
        return itemRecord(updated);
      });
    } catch (error) {
      throw itemSlugError(error) ?? constraintError(error) ?? error;
    }
  }

  async publishItem(input: Parameters<OfferStore['publishItem']>[0]) {
    const { creatorId, projectId, itemId, displayMetadata, now, audit } = input;
    return transaction(this.pool, async (client) => {
      await requireEditableProject(client, creatorId, projectId);
      const updated = await client.query<{ id: string }>(
        `UPDATE sellable_item
         SET display_metadata = $4, published_at = COALESCE(published_at, $5),
           stage = 'published'
         WHERE creator_id = $1 AND project_id = $2 AND id = $3
         RETURNING id`,
        [creatorId, projectId, itemId, displayMetadata, now],
      );
      if (!updated.rows[0])
        throw new CommerceError('not_found', 'item not found');
      await appendAudit(client, creatorId, audit);
      const row = await findItemRow(client, creatorId, projectId, itemId);
      if (!row) throw new CommerceError('not_found', 'item not found');
      return itemRecord(row);
    });
  }

  async archiveItem(input: Parameters<OfferStore['archiveItem']>[0]) {
    const { creatorId, projectId, itemId, audit } = input;
    return transaction(this.pool, async (client) => {
      await requireEditableProject(client, creatorId, projectId);
      const row = await findItemRow(client, creatorId, projectId, itemId, true);
      if (!row) throw new CommerceError('not_found', 'item not found');
      if (row.stage === 'archived') return itemRecord(row);
      await client.query(
        `UPDATE sellable_item SET stage = 'archived'
         WHERE creator_id = $1 AND project_id = $2 AND id = $3`,
        [creatorId, projectId, itemId],
      );
      await appendAudit(client, creatorId, {
        ...audit,
        before: { stage: row.stage },
        after: { stage: 'archived' },
      });
      const updated = await findItemRow(client, creatorId, projectId, itemId);
      if (!updated) throw new CommerceError('not_found', 'item not found');
      return itemRecord(updated);
    });
  }

  async unarchiveItem(input: Parameters<OfferStore['unarchiveItem']>[0]) {
    const { creatorId, projectId, itemId, audit } = input;
    return transaction(this.pool, async (client) => {
      await requireEditableProject(client, creatorId, projectId);
      const row = await findItemRow(client, creatorId, projectId, itemId, true);
      if (!row) throw new CommerceError('not_found', 'item not found');
      if (row.stage !== 'archived') return itemRecord(row);
      const nextStage = row.published_at ? 'published' : 'draft';
      await client.query(
        `UPDATE sellable_item SET stage = $4
         WHERE creator_id = $1 AND project_id = $2 AND id = $3`,
        [creatorId, projectId, itemId, nextStage],
      );
      await appendAudit(client, creatorId, {
        ...audit,
        before: { stage: 'archived' },
        after: { stage: nextStage },
      });
      const updated = await findItemRow(client, creatorId, projectId, itemId);
      if (!updated) throw new CommerceError('not_found', 'item not found');
      return itemRecord(updated);
    });
  }

  async listItems(creatorId: string, projectId: string): Promise<ItemRecord[]> {
    const result = await this.pool.query<ItemRow>(
      `SELECT ${itemColumns} ${itemFrom}
       WHERE item.creator_id = $1 AND item.project_id = $2
       ORDER BY item.created_at, item.id`,
      [creatorId, projectId],
    );
    return result.rows.map(itemRecord);
  }
  async findCoupon(
    creatorId: string,
    couponId: string,
  ): Promise<CouponView | null> {
    const result = await this.pool.query<CouponRow>(
      `SELECT ${couponColumns} FROM coupon
       WHERE creator_id = $1 AND id = $2`,
      [creatorId, couponId],
    );
    const row = result.rows[0];
    return row ? couponView(row) : null;
  }

  async listCoupons(creatorId: string): Promise<CouponView[]> {
    const result = await this.pool.query<CouponRow>(
      `SELECT ${couponColumns} FROM coupon
       WHERE creator_id = $1 ORDER BY created_at, id`,
      [creatorId],
    );
    return result.rows.map(couponView);
  }

  async createCoupon(
    input: Parameters<NonNullable<OfferStore['createCoupon']>>[0],
  ): Promise<CouponView> {
    try {
      return await transaction(this.pool, async (client) => {
        const item = await client.query<{
          currency: string;
        }>(
          `SELECT plan.currency
           FROM sellable_item AS item
           JOIN plan_version AS plan
             ON plan.creator_id = item.creator_id
            AND plan.id = item.plan_version_id
           WHERE item.creator_id = $1 AND item.id = $2 FOR SHARE OF item`,
          [input.creatorId, input.request.sellable_item_id],
        );
        const plan = item.rows[0];
        if (!plan) throw new CommerceError('not_found', 'item not found');
        const normalized = input.request.code.trim().toUpperCase();
        const result = await client.query<CouponRow>(
          `INSERT INTO coupon
            (creator_id, sellable_item_id, code, normalized_code,
             discount_type, percent, amount_minor, currency, starts_at,
             ends_at, max_redemptions, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12)
           RETURNING ${couponColumns}`,
          [
            input.creatorId,
            input.request.sellable_item_id,
            input.request.code,
            normalized,
            input.request.discount_type,
            input.request.percent ?? null,
            input.request.amount_minor ?? null,
            input.request.discount_type === 'fixed' ? plan.currency : null,
            input.request.starts_at ?? null,
            input.request.ends_at ?? null,
            input.request.max_redemptions ?? null,
            input.now,
          ],
        );
        await appendAudit(client, input.creatorId, input.audit);
        return couponView(oneRow(result.rows));
      });
    } catch (error) {
      couponError(error);
    }
  }

  async updateCoupon(
    input: Parameters<NonNullable<OfferStore['updateCoupon']>>[0],
  ): Promise<CouponView> {
    try {
      return await transaction(this.pool, async (client) => {
        const current = await client.query<CouponRow>(
          `SELECT ${couponColumns} FROM coupon
           WHERE creator_id = $1 AND id = $2 FOR UPDATE`,
          [input.creatorId, input.couponId],
        );
        const coupon = current.rows[0];
        if (!coupon) throw new CommerceError('not_found', 'coupon not found');
        const item = await client.query<{ currency: string }>(
          `SELECT plan.currency FROM sellable_item AS item
           JOIN plan_version AS plan
             ON plan.creator_id = item.creator_id
            AND plan.id = item.plan_version_id
           WHERE item.creator_id = $1 AND item.id = $2`,
          [input.creatorId, coupon.sellable_item_id],
        );
        const currency = item.rows[0]?.currency;
        const discountType =
          input.request.discount_type ?? coupon.discount_type;
        const percent =
          input.request.percent ??
          (discountType === coupon.discount_type ? coupon.percent : null);
        const amountMinor =
          input.request.amount_minor ??
          (discountType === coupon.discount_type
            ? coupon.amount_minor === null
              ? null
              : Number(coupon.amount_minor)
            : null);
        const result = await client.query<CouponRow>(
          `UPDATE coupon SET code = $3, normalized_code = $4,
             discount_type = $5, percent = $6, amount_minor = $7,
             currency = $8, starts_at = $9, ends_at = $10,
             max_redemptions = $11, updated_at = $12
           WHERE creator_id = $1 AND id = $2
           RETURNING ${couponColumns}`,
          [
            input.creatorId,
            input.couponId,
            input.request.code ?? coupon.code,
            (input.request.code ?? coupon.code).trim().toUpperCase(),
            discountType,
            discountType === 'percent' ? percent : null,
            discountType === 'fixed' ? amountMinor : null,
            discountType === 'fixed' ? currency : null,
            input.request.starts_at ?? coupon.starts_at,
            input.request.ends_at ?? coupon.ends_at,
            input.request.max_redemptions ?? coupon.max_redemptions,
            input.now,
          ],
        );
        await appendAudit(client, input.creatorId, input.audit);
        return couponView(oneRow(result.rows));
      });
    } catch (error) {
      couponError(error);
    }
  }

  async deactivateCoupon(
    input: Parameters<NonNullable<OfferStore['deactivateCoupon']>>[0],
  ): Promise<CouponView> {
    return transaction(this.pool, async (client) => {
      const result = await client.query<CouponRow>(
        `UPDATE coupon SET active = false, updated_at = $3
         WHERE creator_id = $1 AND id = $2 RETURNING ${couponColumns}`,
        [input.creatorId, input.couponId, input.now],
      );
      if (!result.rows[0])
        throw new CommerceError('not_found', 'coupon not found');
      await appendAudit(client, input.creatorId, input.audit);
      return couponView(result.rows[0]);
    });
  }

  async provisionCreator(input: Parameters<OfferStore['provisionCreator']>[0]) {
    const { issuer, subject, emailKey, tokenHash, actorId, now } = input;
    try {
      return await transaction(this.pool, async (client) => {
        const user = await client.query<{ id: string }>(
          `INSERT INTO platform_user (issuer, subject, created_at)
           VALUES ($1, $2, $3) RETURNING id`,
          [issuer, subject, now],
        );
        const userId = oneRow(user.rows).id;
        const creator = await client.query<{ id: string }>(
          `INSERT INTO creator (email_key, email_verified_at)
           VALUES ($1, $2) RETURNING id`,
          [emailKey ?? null, emailKey ? now : null],
        );
        const creatorId = oneRow(creator.rows).id;
        await client.query(
          `INSERT INTO creator_user (creator_id, user_id, created_at)
           VALUES ($1, $2, $3)`,
          [creatorId, userId, now],
        );
        const key = await client.query<{ id: string }>(
          `INSERT INTO creator_key (creator_id, key_hash, created_at)
           VALUES ($1, $2, $3) RETURNING id`,
          [creatorId, tokenHash, now],
        );
        await client.query(
          `INSERT INTO operator_provisioning_audit (creator_id, user_id, actor_id, occurred_at)
           VALUES ($1, $2, $3, $4)`,
          [creatorId, userId, actorId, now],
        );
        return { creatorId, userId, tokenId: oneRow(key.rows).id };
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw new CommerceError(
          'conflict',
          'creator is already provisioned or the verified email is in use',
        );
      throw error;
    }
  }

  async setCreatorVerifiedEmail(
    input: Parameters<OfferStore['setCreatorVerifiedEmail']>[0],
  ) {
    const { creatorId, emailKey, actorId, now } = input;
    try {
      await transaction(this.pool, async (client) => {
        const creator = await client.query<{ email_key: string | null }>(
          'SELECT email_key FROM creator WHERE id = $1 FOR UPDATE',
          [creatorId],
        );
        const row = creator.rows[0];
        if (!row) throw new CommerceError('not_found', 'creator not found');
        if (row.email_key === emailKey) return;
        await client.query(
          `UPDATE creator SET email_key = $2, email_verified_at = $3
           WHERE id = $1`,
          [creatorId, emailKey, now],
        );
        await appendAudit(client, creatorId, {
          actorType: 'operator',
          actorId,
          entityType: 'creator',
          entityId: creatorId,
          action:
            row.email_key === null
              ? 'creator_verified_email_set'
              : 'creator_verified_email_changed',
          before: { email_key: row.email_key },
          after: { email_key: emailKey },
          occurredAt: now,
        });
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw new CommerceError('conflict', 'verified email is already in use');
      throw error;
    }
  }

  async issueApiToken(input: Parameters<OfferStore['issueApiToken']>[0]) {
    const { creatorId, tokenHash, now, audit } = input;
    try {
      return await transaction(this.pool, async (client) => {
        const key = await client.query<{ id: string }>(
          `INSERT INTO creator_key (creator_id, key_hash, created_at)
           VALUES ($1, $2, $3) RETURNING id`,
          [creatorId, tokenHash, now],
        );
        await appendAudit(client, creatorId, audit);
        return { tokenId: oneRow(key.rows).id };
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23503')
        throw new CommerceError('not_found', 'creator not found');
      throw constraintError(error) ?? error;
    }
  }

  async revokeApiToken(input: Parameters<OfferStore['revokeApiToken']>[0]) {
    const { creatorId, tokenId, now, audit } = input;
    return transaction(this.pool, async (client) => {
      const revoked = await client.query(
        `UPDATE creator_key SET revoked_at = $3
         WHERE creator_id = $1 AND id = $2 AND revoked_at IS NULL`,
        [creatorId, tokenId, now],
      );
      if (!revoked.rowCount) return false;
      await appendAudit(client, creatorId, audit);
      return true;
    });
  }
}
