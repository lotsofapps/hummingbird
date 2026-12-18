import { randomBytes, randomUUID } from 'node:crypto';
import type {
  CreateCouponRequest,
  CreateItemRequest,
  CreateOfferRequest,
  CreateOfferView,
  CreatePlanRequest,
  CreatePlanVersionRequest,
  CouponView,
  ItemDetailView,
  ItemPresentation,
  ItemView,
  ModeConfigView,
  OfferStage,
  OfferOptionsView,
  OnSaleView,
  PlanDeletedView,
  PlanDetailView,
  PlanView,
  ProjectConfigView,
  ProjectMode,
  ProjectServiceView,
  ProjectStatus,
  ProjectView,
  ProviderCatalogItem,
  ProviderPriceLinkView,
  PublicItem,
  RenamePlanRequest,
  SaveOfferOptionsRequest,
  SaveProjectConfigRequest,
  UpdateCouponRequest,
  UpdateItemRequest,
} from '@hummingbird/contracts';
import {
  deriveOnSale,
  emptyProjectConfig,
  normalizeServicePath,
  resolveServiceUrl,
} from '@hummingbird/domain';
import { CommerceError } from '@hummingbird/domain/errors';
import { normalizeVerifiedEmail } from './session.js';

export type OfferAudit = {
  actorType: 'operator' | 'creator_service';
  actorId: string;
  entityType:
    | 'creator'
    | 'creator_key'
    | 'plan_version'
    | 'sellable_item'
    | 'coupon'
    | 'provider_price_link'
    | 'offer_option'
    | 'project_service'
    | 'project';
  entityId: string;
  action: string;
  before: object;
  after: object;
  occurredAt: Date;
  /** The project an audit row belongs to, when the row is project-owned. */
  projectId?: string | null;
};

/** An offer still names a plan version, so deleting the plan would break it. */
export class PlanInUseError extends Error {
  constructor(readonly itemSlugs: readonly string[]) {
    super(`an offer still names this plan: ${itemSlugs.join(', ')}`);
    this.name = 'PlanInUseError';
  }
}

export type PlanAccessRecord = {
  /** The account plan is active, in payment grace, or in launch grace. */
  paid: boolean;
  /** The project has at least one unrestricted live service (or none). */
  withinLiveSlots: boolean;
};

export type ProjectRecord = {
  id: string;
  name: string;
  status: ProjectStatus;
  config: ProjectConfigView;
  plan?: PlanAccessRecord;
  endpointCount: number;
  planCount: number;
  itemCount: number;
  createdAt: Date;
  updatedAt: Date;
};

export type PlanRecord = {
  id: string;
  projectId: string;
  name: string;
  version: number;
  priceMinor: number;
  currency: string;
  quota: number;
  quotaUnit: string;
  validitySeconds: number;
  operations: Record<string, number>;
  createdAt: Date;
  current: boolean;
  items: number;
};

export type ItemRecord = {
  id: string;
  projectId: string;
  slug: string;
  linkId: string;
  planVersionId: string;
  provider: ItemView['provider'];
  productRef: string;
  endpointUrl: string;
  serviceId: string | null;
  serviceName: string | null;
  serviceUrl: string | null;
  withinLiveSlots: boolean;
  creatorConnectionId: string | null;
  displayMetadata: ItemView['display_metadata'];
  presentation: ItemPresentation;
  stage: OfferStage;
  publishedAt: Date | null;
  createdAt: Date;
};

export type PlanInput = {
  priceMinor: number;
  currency: string;
  quota: number;
  quotaUnit: string;
  validitySeconds: number;
  operations: Record<string, number>;
};

export type OfferOptionRecord = {
  currencies: string[];
  quotaUnits: string[];
  validityPresets: number[];
  operationNames: string[];
  updatedAt: Date;
};

export type ProjectServiceRecord = {
  id: string;
  projectId: string;
  name: string;
  path: string;
  normalizedPath: string;
  linkedOffers: number;
  createdAt: Date;
  updatedAt: Date;
};

/**
 * The platform template only seeds a project. The project owns the lists once
 * it exists, and a stored plan or item never follows a later change.
 */
export const defaultOfferOptions = {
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
  quotaUnits: ['credits', 'requests', 'tokens', 'minutes'],
  validityPresets: [2_592_000, 7_776_000, 31_536_000],
  operationNames: ['generate', 'analyze', 'render'],
} as const;

function projectServiceView(
  service: ProjectServiceRecord,
  endpointUrl: string | null,
): ProjectServiceView {
  return {
    id: service.id,
    project_id: service.projectId,
    name: service.name,
    path: service.path,
    normalized_path: service.normalizedPath,
    service_url: resolveServiceUrl(endpointUrl, service.normalizedPath),
    linked_offers: service.linkedOffers,
    created_at: service.createdAt.toISOString(),
    updated_at: service.updatedAt.toISOString(),
  };
}

function offerOptionsView(record: OfferOptionRecord | null): OfferOptionsView {
  if (!record) {
    return {
      currencies: [...defaultOfferOptions.currencies],
      quota_units: [...defaultOfferOptions.quotaUnits],
      validity_presets: [...defaultOfferOptions.validityPresets],
      operation_names: [...defaultOfferOptions.operationNames],
      updated_at: null,
    };
  }
  return {
    currencies: record.currencies,
    quota_units: record.quotaUnits,
    validity_presets: record.validityPresets,
    operation_names: record.operationNames,
    updated_at: record.updatedAt.toISOString(),
  };
}

export type ItemChanges = Omit<UpdateItemRequest, 'project_id'>;

/** One creator key, without the hash the row stores. */
export type CreatorKeyRecord = {
  id: string;
  createdAt: Date;
  revokedAt: Date | null;
};

export type OfferStore = {
  findActiveCreatorKey(keyHash: string): Promise<string | null>;
  listProjects(creatorId: string): Promise<ProjectRecord[]>;
  findProject(
    creatorId: string,
    projectId: string,
  ): Promise<ProjectRecord | null>;
  createProject(input: {
    creatorId: string;
    name: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<ProjectRecord>;
  renameProject(input: {
    creatorId: string;
    projectId: string;
    name: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<ProjectRecord>;
  saveProjectConfig(input: {
    creatorId: string;
    projectId: string;
    mode: ProjectMode;
    config: ModeConfigView;
    now: Date;
    audit: OfferAudit;
  }): Promise<ProjectRecord>;
  archiveProject(input: {
    creatorId: string;
    projectId: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<ProjectRecord>;
  unarchiveProject(input: {
    creatorId: string;
    projectId: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<ProjectRecord>;
  createPlan(input: {
    creatorId: string;
    projectId: string;
    name: string;
    plan: PlanInput;
    now: Date;
    audit: OfferAudit;
  }): Promise<PlanRecord>;
  addPlanVersion(input: {
    creatorId: string;
    projectId: string;
    name: string;
    plan: PlanInput;
    now: Date;
    audit: OfferAudit;
  }): Promise<PlanRecord>;
  rollbackPlan(input: {
    creatorId: string;
    projectId: string;
    name: string;
    version: number;
    now: Date;
    audit: OfferAudit;
  }): Promise<PlanRecord>;
  renamePlan(input: {
    creatorId: string;
    projectId: string;
    name: string;
    newName: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<PlanRecord>;
  deletePlan(input: {
    creatorId: string;
    projectId: string;
    name: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<PlanDeletedView | null>;
  listPlans(creatorId: string, projectId: string): Promise<PlanRecord[]>;
  getOfferOptions?(
    creatorId: string,
    projectId: string,
  ): Promise<OfferOptionRecord | null>;
  saveOfferOptions?(input: {
    creatorId: string;
    projectId: string;
    options: SaveOfferOptionsRequest;
    now: Date;
    audit: OfferAudit;
  }): Promise<OfferOptionRecord>;
  findCreatorEndpoint?(
    creatorId: string,
    projectId: string,
  ): Promise<string | null>;
  listProjectServices?(
    creatorId: string,
    projectId: string,
  ): Promise<ProjectServiceRecord[]>;
  createProjectService?(input: {
    creatorId: string;
    projectId: string;
    id: string;
    name: string;
    path: string;
    normalizedPath: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<ProjectServiceRecord>;
  updateProjectService?(input: {
    creatorId: string;
    projectId: string;
    serviceId: string;
    name: string;
    path: string;
    normalizedPath: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<ProjectServiceRecord | null>;
  removeProjectService?(input: {
    creatorId: string;
    projectId: string;
    serviceId: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<ProjectServiceRecord | null>;
  createItem(input: {
    creatorId: string;
    projectId: string;
    item: CreateItemRequest;
    linkId: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<ItemRecord>;
  createOffer?(input: {
    creatorId: string;
    projectId: string;
    name: string;
    plan: PlanInput;
    item: Omit<CreateItemRequest, 'project_id' | 'plan_version_id'>;
    linkId: string;
    now: Date;
    planAudit: OfferAudit;
    itemAudit: OfferAudit;
  }): Promise<{ plan: PlanRecord; item: ItemRecord }>;
  /** A null project resolves the item within the creator's tenant only. */
  findItem(
    creatorId: string,
    projectId: string | null,
    itemId: string,
  ): Promise<ItemRecord | null>;
  updateItem(input: {
    creatorId: string;
    projectId: string;
    itemId: string;
    changes: ItemChanges;
    now: Date;
    audit: OfferAudit;
  }): Promise<ItemRecord>;
  publishItem(input: {
    creatorId: string;
    projectId: string;
    itemId: string;
    displayMetadata: ItemView['display_metadata'];
    now: Date;
    audit: OfferAudit;
  }): Promise<ItemRecord>;
  archiveItem(input: {
    creatorId: string;
    projectId: string;
    itemId: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<ItemRecord>;
  unarchiveItem(input: {
    creatorId: string;
    projectId: string;
    itemId: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<ItemRecord>;
  listItems(creatorId: string, projectId: string): Promise<ItemRecord[]>;
  findProviderPriceLink?(input: {
    creatorId: string;
    itemId: string;
    planVersionId: string;
    provider: ItemView['provider'];
  }): Promise<string | null>;
  providerCatalog?(creatorId: string): Promise<ProviderCatalogItem[]>;
  acknowledgeProviderPrice?(input: {
    creatorId: string;
    itemId: string;
    planVersionId: string;
    providerPriceId: string;
    actorId: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<ProviderPriceLinkView>;
  listCoupons?(creatorId: string): Promise<CouponView[]>;
  findCoupon?(creatorId: string, couponId: string): Promise<CouponView | null>;
  createCoupon?(input: {
    creatorId: string;
    request: CreateCouponRequest;
    now: Date;
    audit: OfferAudit;
  }): Promise<CouponView>;
  updateCoupon?(input: {
    creatorId: string;
    couponId: string;
    request: UpdateCouponRequest;
    now: Date;
    audit: OfferAudit;
  }): Promise<CouponView>;
  deactivateCoupon?(input: {
    creatorId: string;
    couponId: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<CouponView>;
  provisionCreator(input: {
    issuer: string;
    subject: string;
    emailKey?: string | undefined;
    keyHash: string;
    actorId: string;
    now: Date;
  }): Promise<{ creatorId: string; userId: string; keyId: string }>;
  setCreatorVerifiedEmail(input: {
    creatorId: string;
    emailKey: string;
    actorId: string;
    now: Date;
  }): Promise<void>;
  issueCreatorKey(input: {
    creatorId: string;
    keyHash: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<{ keyId: string }>;
  listCreatorKeys(creatorId: string): Promise<CreatorKeyRecord[]>;
  revokeCreatorKey(input: {
    creatorId: string;
    keyId: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<boolean>;
};

export type OfferDependencies = {
  store: OfferStore;
  hashKey: (rawKey: string) => string;
  now?: (() => Date) | undefined;
  newKey?: (() => string) | undefined;
  newLinkId?: (() => string) | undefined;
  newServiceId?: (() => string) | undefined;
};

function onSaleFor(
  project: Pick<ProjectRecord, 'status' | 'config' | 'plan'>,
  offer?: { stage: OfferStage } | null,
  withinLiveSlots?: boolean,
): OnSaleView {
  return deriveOnSale({
    project: {
      status: project.status,
      config: project.config ?? emptyProjectConfig(),
    },
    plan: project.plan
      ? {
          paid: project.plan.paid,
          within_live_slots:
            withinLiveSlots === undefined
              ? project.plan.withinLiveSlots
              : withinLiveSlots,
        }
      : {
          paid: true,
          within_live_slots: withinLiveSlots ?? true,
        },
    ...(offer ? { offer: { stage: offer.stage } } : {}),
  });
}

function projectView(project: ProjectRecord): ProjectView {
  return {
    id: project.id,
    name: project.name,
    status: project.status,
    config: project.config,
    on_sale: onSaleFor(project),
    endpoint_count: project.endpointCount,
    plan_count: project.planCount,
    item_count: project.itemCount,
    created_at: project.createdAt.toISOString(),
    updated_at: project.updatedAt.toISOString(),
  };
}

function planView(plan: PlanRecord): PlanView {
  return {
    id: plan.id,
    project_id: plan.projectId,
    name: plan.name,
    version: plan.version,
    price_minor: plan.priceMinor,
    currency: plan.currency,
    quota: plan.quota,
    quota_unit: plan.quotaUnit,
    validity_seconds: plan.validitySeconds,
    operations: plan.operations,
    created_at: plan.createdAt.toISOString(),
    current: plan.current,
    items: plan.items,
  };
}

function itemView(
  item: ItemRecord,
  onSale: OnSaleView = { on_sale: true },
): ItemView {
  return {
    id: item.id,
    project_id: item.projectId,
    slug: item.slug,
    link_id: item.linkId,
    plan_version_id: item.planVersionId,
    provider: item.provider,
    product_ref: item.productRef,
    endpoint_url: item.endpointUrl,
    service_id: item.serviceId,
    service_name: item.serviceName,
    service_url: item.serviceUrl,
    creator_connection_id: item.creatorConnectionId,
    display_metadata: item.displayMetadata,
    presentation: item.presentation,
    stage: item.stage,
    on_sale: onSale,
    published_at: item.publishedAt?.toISOString() ?? null,
    created_at: item.createdAt.toISOString(),
  };
}

/** A checkout page must be HTTPS without credentials. */
function checkoutUrlValue(value: string | null): string | null {
  if (value === null) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new CommerceError('invalid_request', 'checkout page must be a URL');
  }
  if (url.protocol !== 'https:' || url.username || url.password)
    throw new CommerceError(
      'invalid_request',
      'checkout page must be HTTPS without credentials',
    );
  return url.toString();
}

function serviceUrlValue(value: string | null): string | null {
  if (value === null || value.trim() === '') return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new CommerceError('invalid_request', 'service URL must be a URL');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    value.includes('#')
  )
    throw new CommerceError(
      'invalid_request',
      'service URL must be HTTPS without credentials or fragment',
    );
  return url.toString();
}

/**
 * Validate one mode config. Each mode chooses its own payment paths:
 * Provider checkout needs an HTTPS checkout URL; Direct sale needs none;
 * both may be enabled together. Paths are kept in canonical order.
 */
function modeConfigValue(request: SaveProjectConfigRequest): ModeConfigView {
  const requested = request.payment_paths ?? [];
  for (const path of requested)
    if (path !== 'provider_checkout' && path !== 'direct_sale')
      throw new CommerceError('invalid_request', 'payment path is invalid');
  const paymentPaths = (['provider_checkout', 'direct_sale'] as const).filter(
    (path) => requested.includes(path),
  );
  const providerCheckout = paymentPaths.includes('provider_checkout');
  const checkoutUrl = checkoutUrlValue(request.checkout_url);
  if (providerCheckout && checkoutUrl === null)
    throw new CommerceError(
      'invalid_request',
      'Provider checkout needs an HTTPS checkout URL.',
    );
  if (!providerCheckout && checkoutUrl !== null)
    throw new CommerceError(
      'invalid_request',
      'Only Provider checkout takes a checkout URL.',
    );
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(request.params ?? {})) {
    const trimmed = key.trim();
    if (!trimmed) continue;
    params[trimmed] = value;
  }
  return {
    service_url: serviceUrlValue(request.service_url),
    payment_paths: paymentPaths,
    checkout_url: providerCheckout ? checkoutUrl : null,
    params,
  };
}

function planInput(request: {
  price_minor: number;
  currency: string;
  quota: number;
  quota_unit: string;
  validity_seconds: number;
  operations: Record<string, number>;
}): PlanInput {
  return {
    priceMinor: request.price_minor,
    currency: request.currency,
    quota: request.quota,
    quotaUnit: request.quota_unit,
    validitySeconds: request.validity_seconds,
    operations: request.operations,
  };
}

function validateCoupon(request: CreateCouponRequest): void {
  if (request.discount_type === 'percent') {
    if (request.percent === undefined || request.amount_minor !== undefined)
      throw new CommerceError('invalid_request', 'coupon percent is invalid');
  } else if (
    request.amount_minor === undefined ||
    request.percent !== undefined
  ) {
    throw new CommerceError('invalid_request', 'coupon amount is invalid');
  }
  if (
    request.starts_at &&
    request.ends_at &&
    request.ends_at <= request.starts_at
  )
    throw new CommerceError('invalid_request', 'coupon dates are invalid');
}

export function createOfferUseCases({
  store,
  hashKey,
  now = () => new Date(),
  newKey = () => randomBytes(32).toString('base64url'),
  newLinkId = () => randomBytes(9).toString('base64url'),
  newServiceId = () => randomUUID(),
}: OfferDependencies) {
  async function requireEditableProject(
    creatorId: string,
    projectId: string,
  ): Promise<void> {
    const project = await store.findProject(creatorId, projectId);
    if (project?.status === 'archived')
      throw new CommerceError('project_archived', 'The project is archived.');
    if (project?.plan && !project.plan.paid)
      throw new CommerceError(
        'project_restricted',
        'The project is restricted.',
      );
    if (project?.plan && !project.plan.withinLiveSlots)
      throw new CommerceError(
        'project_restricted',
        'The project is restricted.',
      );
  }

  async function itemOnSale(
    creatorId: string,
    item: Pick<ItemRecord, 'projectId' | 'stage' | 'withinLiveSlots'>,
  ): Promise<OnSaleView> {
    const project = await store.findProject(creatorId, item.projectId);
    return project
      ? onSaleFor(project, { stage: item.stage }, item.withinLiveSlots)
      : { on_sale: true };
  }

  function audit(
    actorType: OfferAudit['actorType'],
    actorId: string,
    entityType: OfferAudit['entityType'],
    entityId: string,
    action: string,
    before: object,
    after: object,
    at: Date,
  ): OfferAudit {
    return {
      actorType,
      actorId,
      entityType,
      entityId,
      action,
      before,
      after,
      occurredAt: at,
    };
  }

  return {
    async authenticate(keyHash: string): Promise<string | null> {
      return store.findActiveCreatorKey(keyHash);
    },

    async listProjects(creatorId: string): Promise<ProjectView[]> {
      return (await store.listProjects(creatorId)).map(projectView);
    },

    async getProject(
      creatorId: string,
      projectId: string,
    ): Promise<ProjectView | null> {
      const project = await store.findProject(creatorId, projectId);
      return project ? projectView(project) : null;
    },

    async createProject(
      creatorId: string,
      request: { name: string },
    ): Promise<ProjectView> {
      const at = now();
      const name = request.name.trim();
      const project = await store.createProject({
        creatorId,
        name,
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'project',
          name,
          'project_created',
          {},
          { name, status: 'sandbox' },
          at,
        ),
      });
      return projectView(project);
    },

    async renameProject(
      creatorId: string,
      projectId: string,
      request: { name: string },
    ): Promise<ProjectView> {
      const at = now();
      const name = request.name.trim();
      const project = await store.renameProject({
        creatorId,
        projectId,
        name,
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'project',
          projectId,
          'project_renamed',
          {},
          { name },
          at,
        ),
      });
      return projectView(project);
    },

    async saveProjectConfig(
      creatorId: string,
      projectId: string,
      mode: ProjectMode,
      request: SaveProjectConfigRequest,
    ): Promise<ProjectView> {
      if (mode !== 'sandbox' && mode !== 'live')
        throw new CommerceError('invalid_request', 'mode is invalid');
      await requireEditableProject(creatorId, projectId);
      const config = modeConfigValue(request);
      const at = now();
      const project = await store.saveProjectConfig({
        creatorId,
        projectId,
        mode,
        config,
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'project',
          projectId,
          'project_config_saved',
          {},
          { mode, config },
          at,
        ),
      });
      return projectView(project);
    },

    async archiveProject(
      creatorId: string,
      projectId: string,
    ): Promise<ProjectView> {
      const current = await store.findProject(creatorId, projectId);
      if (!current) throw new CommerceError('not_found', 'project not found');
      const at = now();
      const project = await store.archiveProject({
        creatorId,
        projectId,
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'project',
          projectId,
          'project_archived',
          { status: current.status },
          { status: 'archived' },
          at,
        ),
      });
      return projectView(project);
    },

    async unarchiveProject(
      creatorId: string,
      projectId: string,
    ): Promise<ProjectView> {
      const at = now();
      const project = await store.unarchiveProject({
        creatorId,
        projectId,
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'project',
          projectId,
          'project_unarchived',
          { status: 'archived' },
          { status: 'sandbox' },
          at,
        ),
      });
      return projectView(project);
    },

    async getOfferOptions(
      creatorId: string,
      projectId: string,
    ): Promise<OfferOptionsView> {
      const options = store.getOfferOptions
        ? await store.getOfferOptions(creatorId, projectId)
        : null;
      return offerOptionsView(options);
    },

    /** The save replaces each list whole: a pick list is a short set, not a diff. */
    async saveOfferOptions(
      creatorId: string,
      projectId: string,
      request: SaveOfferOptionsRequest,
    ): Promise<OfferOptionsView> {
      if (!store.saveOfferOptions)
        throw new CommerceError('unavailable', 'offer options are unavailable');
      await requireEditableProject(creatorId, projectId);
      const at = now();
      const options = await store.saveOfferOptions({
        creatorId,
        projectId,
        options: {
          ...request,
          currencies: [...new Set(request.currencies)],
          quota_units: [...new Set(request.quota_units)],
          validity_presets: [...new Set(request.validity_presets)].sort(
            (a, b) => a - b,
          ),
          operation_names: [...new Set(request.operation_names)],
        },
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'offer_option',
          projectId,
          'offer_options_saved',
          {},
          { ...request },
          at,
        ),
      });
      return offerOptionsView(options);
    },

    async listProjectServices(
      creatorId: string,
      projectId: string,
    ): Promise<ProjectServiceView[]> {
      const services = store.listProjectServices
        ? await store.listProjectServices(creatorId, projectId)
        : [];
      const endpointUrl = store.findCreatorEndpoint
        ? await store.findCreatorEndpoint(creatorId, projectId)
        : null;
      return services.map((service) =>
        projectServiceView(service, endpointUrl),
      );
    },

    async createProjectService(
      creatorId: string,
      projectId: string,
      request: { name: string; path: string },
    ): Promise<ProjectServiceView> {
      if (!store.createProjectService)
        throw new CommerceError(
          'unavailable',
          'project services are unavailable',
        );
      const project = await store.findProject(creatorId, projectId);
      if (project?.status === 'archived')
        throw new CommerceError('project_archived', 'The project is archived.');
      let normalized: { path: string; normalizedPath: string };
      try {
        normalized = normalizeServicePath(request.path);
      } catch (error) {
        throw new CommerceError(
          'invalid_request',
          error instanceof Error ? error.message : 'service path is invalid',
        );
      }
      const endpointUrl = store.findCreatorEndpoint
        ? await store.findCreatorEndpoint(creatorId, projectId)
        : null;
      if (!endpointUrl)
        throw new CommerceError(
          'invalid_request',
          'Set the Creator endpoint URL first.',
        );
      const at = now();
      const id = newServiceId();
      const name = request.name.trim();
      const service = await store.createProjectService({
        creatorId,
        projectId,
        id,
        name,
        path: normalized.path,
        normalizedPath: normalized.normalizedPath,
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'project_service',
          id,
          'project_service_created',
          {},
          {
            name,
            path: normalized.path,
            normalized_path: normalized.normalizedPath,
          },
          at,
        ),
      });
      return projectServiceView(service, endpointUrl);
    },

    async updateProjectService(
      creatorId: string,
      projectId: string,
      serviceId: string,
      request: { name: string; path: string },
    ): Promise<ProjectServiceView> {
      if (!store.updateProjectService)
        throw new CommerceError(
          'unavailable',
          'project services are unavailable',
        );
      await requireEditableProject(creatorId, projectId);
      let normalized: { path: string; normalizedPath: string };
      try {
        normalized = normalizeServicePath(request.path);
      } catch (error) {
        throw new CommerceError(
          'invalid_request',
          error instanceof Error ? error.message : 'service path is invalid',
        );
      }
      const endpointUrl = store.findCreatorEndpoint
        ? await store.findCreatorEndpoint(creatorId, projectId)
        : null;
      if (!endpointUrl)
        throw new CommerceError(
          'invalid_request',
          'Set the Creator endpoint URL first.',
        );
      const at = now();
      const name = request.name.trim();
      const service = await store.updateProjectService({
        creatorId,
        projectId,
        serviceId,
        name,
        path: normalized.path,
        normalizedPath: normalized.normalizedPath,
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'project_service',
          serviceId,
          'project_service_updated',
          {},
          {
            name,
            path: normalized.path,
            normalized_path: normalized.normalizedPath,
          },
          at,
        ),
      });
      if (!service) throw new CommerceError('not_found', 'service not found');
      return projectServiceView(service, endpointUrl);
    },

    async removeProjectService(
      creatorId: string,
      projectId: string,
      serviceId: string,
    ): Promise<{ id: string }> {
      if (!store.removeProjectService)
        throw new CommerceError(
          'unavailable',
          'project services are unavailable',
        );
      await requireEditableProject(creatorId, projectId);
      const at = now();
      const service = await store.removeProjectService({
        creatorId,
        projectId,
        serviceId,
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'project_service',
          serviceId,
          'project_service_removed',
          {},
          {},
          at,
        ),
      });
      if (!service) throw new CommerceError('not_found', 'service not found');
      return { id: service.id };
    },

    async createPlan(
      creatorId: string,
      projectId: string,
      request: CreatePlanRequest,
    ): Promise<PlanView> {
      await requireEditableProject(creatorId, projectId);
      const at = now();
      const plan = await store.createPlan({
        creatorId,
        projectId,
        name: request.name,
        plan: planInput(request),
        now: at,
        audit: {
          ...audit(
            'creator_service',
            creatorId,
            'plan_version',
            request.name,
            'plan_created',
            {},
            { name: request.name, version: 1 },
            at,
          ),
          projectId,
        },
      });
      return planView(plan);
    },

    async addPlanVersion(
      creatorId: string,
      projectId: string,
      name: string,
      request: CreatePlanVersionRequest,
    ): Promise<PlanView> {
      await requireEditableProject(creatorId, projectId);
      const at = now();
      const versions = (await store.listPlans(creatorId, projectId)).filter(
        (version) => version.name === name,
      );
      const current = versions.find((version) => version.current);
      const nextVersion =
        versions.reduce(
          (latest, version) => Math.max(latest, version.version),
          0,
        ) + 1;
      const plan = await store.addPlanVersion({
        creatorId,
        projectId,
        name,
        plan: planInput(request),
        now: at,
        audit: {
          ...audit(
            'creator_service',
            creatorId,
            'plan_version',
            name,
            'plan_version_created',
            { version: current?.version, plan_version_id: current?.id },
            {
              name,
              version: nextVersion,
              superseded_version: current?.version,
              superseded_plan_version_id: current?.id,
            },
            at,
          ),
          projectId,
        },
      });
      return planView(plan);
    },

    async rollbackPlan(
      creatorId: string,
      projectId: string,
      name: string,
      version: number,
    ): Promise<PlanView> {
      await requireEditableProject(creatorId, projectId);
      const at = now();
      const versions = (await store.listPlans(creatorId, projectId)).filter(
        (candidate) => candidate.name === name,
      );
      if (!versions.length)
        throw new CommerceError('not_found', 'plan not found');
      const target = versions.find(
        (candidate) => candidate.version === version,
      );
      if (!target)
        throw new CommerceError('not_found', 'plan version not found');
      const current = versions.find((candidate) => candidate.current);
      if (current?.id === target.id)
        throw new CommerceError(
          'invalid_request',
          'version is already current',
        );
      const plan = await store.rollbackPlan({
        creatorId,
        projectId,
        name,
        version,
        now: at,
        audit: {
          ...audit(
            'creator_service',
            creatorId,
            'plan_version',
            target.id,
            'plan_rolled_back',
            { version: current?.version, plan_version_id: current?.id },
            {
              name,
              version: target.version,
              plan_version_id: target.id,
              replaced_version: current?.version,
              replaced_plan_version_id: current?.id,
            },
            at,
          ),
          projectId,
        },
      });
      return planView(plan);
    },

    async renamePlan(
      creatorId: string,
      projectId: string,
      name: string,
      request: RenamePlanRequest,
    ): Promise<PlanView> {
      await requireEditableProject(creatorId, projectId);
      const newName = request.name.trim();
      if (!newName)
        throw new CommerceError('invalid_request', 'Plan name is required.');
      if (newName.length > 200)
        throw new CommerceError(
          'invalid_request',
          'Plan name must be 200 characters or fewer.',
        );
      const plans = await store.listPlans(creatorId, projectId);
      const versions = plans.filter((version) => version.name === name);
      if (!versions.length)
        throw new CommerceError('not_found', 'plan not found');
      if (newName !== name && plans.some((version) => version.name === newName))
        throw new CommerceError(
          'conflict',
          `a plan named "${newName}" already exists in this project`,
        );
      const current =
        versions.find((version) => version.current) ?? versions[0]!;
      const at = now();
      const plan = await store.renamePlan({
        creatorId,
        projectId,
        name,
        newName,
        now: at,
        audit: {
          ...audit(
            'creator_service',
            creatorId,
            'plan_version',
            current.id,
            'plan_renamed',
            { name },
            { name: newName },
            at,
          ),
          projectId,
        },
      });
      return planView(plan);
    },

    async deletePlan(
      creatorId: string,
      projectId: string,
      name: string,
    ): Promise<PlanDeletedView> {
      await requireEditableProject(creatorId, projectId);
      const at = now();
      const deleted = await store.deletePlan({
        creatorId,
        projectId,
        name,
        now: at,
        audit: {
          ...audit(
            'creator_service',
            creatorId,
            'plan_version',
            name,
            'plan_deleted',
            { name },
            {},
            at,
          ),
          projectId,
        },
      });
      if (!deleted) throw new CommerceError('not_found', 'plan not found');
      return deleted;
    },

    async listPlans(creatorId: string, projectId: string): Promise<PlanView[]> {
      return (await store.listPlans(creatorId, projectId)).map(planView);
    },

    async getPlan(
      creatorId: string,
      projectId: string,
      planId: string,
    ): Promise<PlanDetailView> {
      const records = await store.listPlans(creatorId, projectId);
      const target = records.find((record) => record.id === planId);
      if (!target) throw new CommerceError('not_found', 'plan not found');
      const versions = records.filter((record) => record.name === target.name);
      const current = versions.find((version) => version.current) ?? target;
      return {
        plan: planView(current),
        versions: versions.map(planView),
      };
    },

    async createItem(
      creatorId: string,
      projectId: string,
      request: CreateItemRequest,
    ): Promise<ItemView> {
      await requireEditableProject(creatorId, projectId);
      const at = now();
      const created = await store.createItem({
        creatorId,
        projectId,
        item: request,
        linkId: newLinkId(),
        now: at,
        audit: {
          ...audit(
            'creator_service',
            creatorId,
            'sellable_item',
            request.slug,
            'item_created',
            {},
            { slug: request.slug },
            at,
          ),
          projectId,
        },
      });
      return itemView(created, await itemOnSale(creatorId, created));
    },

    async createOffer(
      creatorId: string,
      projectId: string,
      request: CreateOfferRequest,
    ): Promise<CreateOfferView> {
      if (!store.createOffer)
        throw new CommerceError('unavailable', 'offer creation is unavailable');
      await requireEditableProject(creatorId, projectId);
      const at = now();
      const created = await store.createOffer({
        creatorId,
        projectId,
        name: request.plan.name,
        plan: planInput(request.plan),
        item: request.item,
        linkId: newLinkId(),
        now: at,
        planAudit: {
          ...audit(
            'creator_service',
            creatorId,
            'plan_version',
            request.plan.name,
            'plan_created',
            {},
            { name: request.plan.name, version: 1 },
            at,
          ),
          projectId,
        },
        itemAudit: {
          ...audit(
            'creator_service',
            creatorId,
            'sellable_item',
            request.item.slug,
            'item_created',
            {},
            { slug: request.item.slug },
            at,
          ),
          projectId,
        },
      });
      return {
        plan: planView(created.plan),
        item: itemView(created.item, await itemOnSale(creatorId, created.item)),
      };
    },

    async updateItem(
      creatorId: string,
      projectId: string,
      itemId: string,
      request: UpdateItemRequest,
    ): Promise<ItemView> {
      await requireEditableProject(creatorId, projectId);
      const existing = await store.findItem(creatorId, projectId, itemId);
      const { project_id: _projectId, ...rawChanges } = request;
      void _projectId;
      if (existing?.stage === 'archived') {
        const otherChanges = Object.keys(rawChanges).filter(
          (key) =>
            key !== 'service_id' &&
            rawChanges[key as keyof typeof rawChanges] !== undefined,
        );
        if (otherChanges.length > 0 || rawChanges.service_id === undefined)
          throw new CommerceError('conflict', 'The offer is archived.');
      }
      const at = now();
      const changes = rawChanges;
      const updated = await store.updateItem({
        creatorId,
        projectId,
        itemId,
        changes,
        now: at,
        audit: {
          ...audit(
            'creator_service',
            creatorId,
            'sellable_item',
            itemId,
            'item_updated',
            {},
            changes,
            at,
          ),
          projectId,
        },
      });
      return itemView(updated, await itemOnSale(creatorId, updated));
    },

    async publishItem(
      creatorId: string,
      projectId: string,
      itemId: string,
    ): Promise<ItemView> {
      await requireEditableProject(creatorId, projectId);
      const item = await store.findItem(creatorId, projectId, itemId);
      if (!item) throw new CommerceError('not_found', 'item not found');
      if (item.stage === 'archived')
        throw new CommerceError('conflict', 'The offer is archived.');
      if (!item.serviceId)
        throw new CommerceError(
          'invalid_request',
          'item needs a service before publishing',
        );
      if (!item.serviceUrl)
        throw new CommerceError(
          'invalid_request',
          'service URL is unavailable. Set the Creator endpoint URL first.',
        );
      if (!item.creatorConnectionId)
        throw new CommerceError(
          'invalid_request',
          'item needs a creator connection before publishing',
        );
      const metadata = item.displayMetadata;
      const at = now();
      const published = await store.publishItem({
        creatorId,
        projectId,
        itemId,
        displayMetadata: metadata,
        now: at,
        audit: {
          ...audit(
            'creator_service',
            creatorId,
            'sellable_item',
            itemId,
            'item_published',
            { publishedAt: item.publishedAt, stage: item.stage },
            { publishedAt: at, stage: 'published' },
            at,
          ),
          projectId,
        },
      });
      return itemView(published, await itemOnSale(creatorId, published));
    },

    async archiveItem(
      creatorId: string,
      projectId: string,
      itemId: string,
    ): Promise<ItemView> {
      await requireEditableProject(creatorId, projectId);
      const at = now();
      const archived = await store.archiveItem({
        creatorId,
        projectId,
        itemId,
        now: at,
        audit: {
          ...audit(
            'creator_service',
            creatorId,
            'sellable_item',
            itemId,
            'item_archived',
            { stage: 'published' },
            { stage: 'archived' },
            at,
          ),
          projectId,
        },
      });
      return itemView(archived, await itemOnSale(creatorId, archived));
    },

    async unarchiveItem(
      creatorId: string,
      projectId: string,
      itemId: string,
    ): Promise<ItemView> {
      await requireEditableProject(creatorId, projectId);
      const at = now();
      const item = await store.findItem(creatorId, projectId, itemId);
      if (!item) throw new CommerceError('not_found', 'item not found');
      if (!item.serviceId)
        throw new CommerceError(
          'invalid_request',
          'Choose a service before restoring this offer.',
        );
      const restored = await store.unarchiveItem({
        creatorId,
        projectId,
        itemId,
        now: at,
        audit: {
          ...audit(
            'creator_service',
            creatorId,
            'sellable_item',
            itemId,
            'item_unarchived',
            { stage: 'archived' },
            { stage: item.publishedAt ? 'published' : 'draft' },
            at,
          ),
          projectId,
        },
      });
      return itemView(restored, await itemOnSale(creatorId, restored));
    },

    async listItems(creatorId: string, projectId: string): Promise<ItemView[]> {
      const project = await store.findProject(creatorId, projectId);
      return (await store.listItems(creatorId, projectId)).map((item) =>
        itemView(
          item,
          project
            ? onSaleFor(project, { stage: item.stage }, item.withinLiveSlots)
            : { on_sale: true },
        ),
      );
    },

    async getItem(
      creatorId: string,
      projectId: string | null,
      itemId: string,
    ): Promise<ItemDetailView> {
      const item = await store.findItem(creatorId, projectId, itemId);
      if (!item) throw new CommerceError('not_found', 'item not found');
      const version = (await store.listPlans(creatorId, item.projectId)).find(
        (record) => record.id === item.planVersionId,
      );
      if (!version)
        throw new CommerceError('not_found', 'plan version not found');
      const providerPriceId =
        (await store.findProviderPriceLink?.({
          creatorId,
          itemId: item.id,
          planVersionId: item.planVersionId,
          provider: item.provider,
        })) ?? null;
      return {
        item: itemView(item, await itemOnSale(creatorId, item)),
        plan_version: planView(version),
        provider_price_id: providerPriceId,
      };
    },

    /**
     * The buyer's view of one of the creator's own items. Reads only: it does
     * not refresh the metadata cache, so opening a preview writes nothing.
     */
    async previewItem(
      creatorId: string,
      projectId: string,
      itemId: string,
    ): Promise<PublicItem> {
      const item = await store.findItem(creatorId, projectId, itemId);
      if (!item) throw new CommerceError('not_found', 'item not found');
      const version = (await store.listPlans(creatorId, projectId)).find(
        (record) => record.id === item.planVersionId,
      );
      if (!version)
        throw new CommerceError('not_found', 'plan version not found');
      const project = await store.findProject(creatorId, projectId);
      const onSale = project
        ? onSaleFor(project, { stage: item.stage }, item.withinLiveSlots)
        : { on_sale: true as const };
      return {
        slug: item.slug,
        name: item.displayMetadata.name,
        description: item.displayMetadata.description,
        image_url: item.displayMetadata.image_url,
        presentation: item.presentation,
        price_minor: version.priceMinor,
        currency: version.currency,
        quota: version.quota,
        quota_unit: version.quotaUnit,
        validity_seconds: version.validitySeconds,
        provider: item.provider,
        endpoint_url: item.endpointUrl,
        seller_name: project?.name ?? 'the seller',
        operations: version.operations,
        available: true,
        unavailable_reason: null,
        purchasable:
          onSale.on_sale &&
          (project?.config?.live.payment_paths.includes('provider_checkout') ??
            false),
        on_sale: onSale,
      };
    },
    async providerCatalog(creatorId: string): Promise<ProviderCatalogItem[]> {
      return (await store.providerCatalog?.(creatorId)) ?? [];
    },

    async acknowledgeProviderPrice(
      creatorId: string,
      itemId: string,
      actorId: string,
      request: { plan_version_id: string; provider_price_id: string },
    ): Promise<ProviderPriceLinkView> {
      const at = now();
      return store.acknowledgeProviderPrice!({
        creatorId,
        itemId,
        planVersionId: request.plan_version_id,
        providerPriceId: request.provider_price_id,
        actorId,
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'provider_price_link',
          itemId,
          'provider_price_acknowledged',
          {},
          {
            planVersionId: request.plan_version_id,
            providerPriceId: request.provider_price_id,
          },
          at,
        ),
      });
    },

    async listCoupons(creatorId: string): Promise<CouponView[]> {
      return (await store.listCoupons?.(creatorId)) ?? [];
    },

    async createCoupon(
      creatorId: string,
      request: CreateCouponRequest,
    ): Promise<CouponView> {
      validateCoupon(request);
      const at = now();
      return store.createCoupon!({
        creatorId,
        request,
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'coupon',
          request.code,
          'coupon_created',
          {},
          { code: request.code, itemId: request.sellable_item_id },
          at,
        ),
      });
    },

    async updateCoupon(
      creatorId: string,
      couponId: string,
      request: UpdateCouponRequest,
    ): Promise<CouponView> {
      if (request.percent !== undefined && request.amount_minor !== undefined)
        throw new CommerceError(
          'invalid_request',
          'coupon must be percent or fixed, not both',
        );
      if (
        request.starts_at &&
        request.ends_at &&
        request.ends_at <= request.starts_at
      )
        throw new CommerceError('invalid_request', 'coupon dates are invalid');
      const resolved = request;
      const at = now();
      return store.updateCoupon!({
        creatorId,
        couponId,
        request: resolved,
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'coupon',
          couponId,
          'coupon_updated',
          {},
          {},
          at,
        ),
      });
    },

    async deactivateCoupon(
      creatorId: string,
      couponId: string,
    ): Promise<CouponView> {
      const at = now();
      return store.deactivateCoupon!({
        creatorId,
        couponId,
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'coupon',
          couponId,
          'coupon_deactivated',
          { active: true },
          { active: false },
          at,
        ),
      });
    },

    async provisionCreator(
      issuer: string,
      subject: string,
      actorId: string,
      email?: string,
    ): Promise<{ creatorId: string; userId: string; apiKey: string }> {
      const at = now();
      const apiKey = newKey();
      const created = await store.provisionCreator({
        issuer,
        subject,
        emailKey: email ? normalizeVerifiedEmail(email) : undefined,
        keyHash: hashKey(apiKey),
        actorId,
        now: at,
      });
      return {
        creatorId: created.creatorId,
        userId: created.userId,
        apiKey,
      };
    },

    async setCreatorVerifiedEmail(
      creatorId: string,
      email: string,
      actorId: string,
    ): Promise<void> {
      await store.setCreatorVerifiedEmail({
        creatorId,
        emailKey: normalizeVerifiedEmail(email),
        actorId,
        now: now(),
      });
    },

    async issueCreatorKey(
      creatorId: string,
      actorId: string,
      actorType: OfferAudit['actorType'] = 'operator',
    ): Promise<{ keyId: string; apiKey: string }> {
      const at = now();
      const apiKey = newKey();
      const issued = await store.issueCreatorKey({
        creatorId,
        keyHash: hashKey(apiKey),
        now: at,
        audit: audit(
          actorType,
          actorId,
          'creator_key',
          creatorId,
          'creator_key_issued',
          {},
          {},
          at,
        ),
      });
      return { keyId: issued.keyId, apiKey };
    },

    async listCreatorKeys(creatorId: string): Promise<
      {
        id: string;
        created_at: string;
        revoked_at: string | null;
      }[]
    > {
      return (await store.listCreatorKeys(creatorId)).map((key) => ({
        id: key.id,
        created_at: key.createdAt.toISOString(),
        revoked_at: key.revokedAt?.toISOString() ?? null,
      }));
    },

    async revokeCreatorKey(
      creatorId: string,
      keyId: string,
      actorId: string,
      actorType: OfferAudit['actorType'] = 'operator',
    ): Promise<boolean> {
      const at = now();
      return store.revokeCreatorKey({
        creatorId,
        keyId,
        now: at,
        audit: audit(
          actorType,
          actorId,
          'creator_key',
          keyId,
          'creator_key_revoked',
          {},
          {},
          at,
        ),
      });
    },
  };
}
