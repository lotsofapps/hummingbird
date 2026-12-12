import { createHash, randomBytes } from 'node:crypto';
import type {
  CreateCouponRequest,
  CreateItemRequest,
  CreateOfferRequest,
  CreateOfferView,
  CreatePlanRequest,
  CreatePlanVersionRequest,
  CouponView,
  ItemDetailView,
  ItemView,
  OfferOptionsView,
  PlanDetailView,
  PlanView,
  ProjectView,
  ProviderCatalogItem,
  ProviderPriceLinkView,
  PublicItem,
  SaveOfferOptionsRequest,
  UpdateCouponRequest,
  UpdateItemRequest,
} from '@flea-market/contracts';
import type {
  CreatorService,
  PaymentProviderReader,
} from '@flea-market/providers/commerce';
import { CommerceError } from '@flea-market/domain/errors';
import type { LogWrite } from '@flea-market/observability';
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
    | 'project';
  entityId: string;
  action: string;
  before: object;
  after: object;
  occurredAt: Date;
  /** The project an audit row belongs to, when the row is project-owned. */
  projectId?: string | null;
};

export type ProjectRecord = {
  id: string;
  name: string;
  state: 'live' | 'archived';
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
  planVersionId: string;
  provider: ItemView['provider'];
  productRef: string;
  endpointUrl: string;
  creatorConnectionId: string | null;
  providerConnectionId: string | null;
  displayMetadata: ItemView['display_metadata'];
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

export type CouponProviderContext = {
  itemId: string;
  provider: ItemView['provider'];
  connectionId: string;
  sellerOwned: boolean;
  currency: string;
};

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
  archiveProject(input: {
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
  createItem(input: {
    creatorId: string;
    projectId: string;
    item: CreateItemRequest;
    now: Date;
    audit: OfferAudit;
  }): Promise<ItemRecord>;
  createOffer?(input: {
    creatorId: string;
    projectId: string;
    name: string;
    plan: PlanInput;
    item: Omit<CreateItemRequest, 'project_id' | 'plan_version_id'>;
    now: Date;
    planAudit: OfferAudit;
    itemAudit: OfferAudit;
  }): Promise<{ plan: PlanRecord; item: ItemRecord }>;
  findItem(
    creatorId: string,
    projectId: string,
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
  couponProviderContext?(input: {
    creatorId: string;
    itemId?: string | undefined;
    couponId?: string | undefined;
  }): Promise<CouponProviderContext | null>;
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

export type OfferLog = {
  warn(context: LogWrite, message: string): void;
};

export type OfferDependencies = {
  store: OfferStore;
  creator: CreatorService;
  hashKey: (rawKey: string) => string;
  providers?: PaymentProviderReader | undefined;
  now?: (() => Date) | undefined;
  newKey?: (() => string) | undefined;
  log?: OfferLog | undefined;
};

function projectView(project: ProjectRecord): ProjectView {
  return {
    id: project.id,
    name: project.name,
    state: project.state,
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

function itemView(item: ItemRecord): ItemView {
  return {
    id: item.id,
    project_id: item.projectId,
    slug: item.slug,
    plan_version_id: item.planVersionId,
    provider: item.provider,
    product_ref: item.productRef,
    endpoint_url: item.endpointUrl,
    creator_connection_id: item.creatorConnectionId,
    provider_connection_id: item.providerConnectionId,
    display_metadata: item.displayMetadata,
    published_at: item.publishedAt?.toISOString() ?? null,
    created_at: item.createdAt.toISOString(),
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
  creator,
  hashKey,
  providers,
  now = () => new Date(),
  newKey = () => randomBytes(32).toString('base64url'),
  log = { warn: () => undefined },
}: OfferDependencies) {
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

  /** Create the provider's discount object for a platform-managed item. */
  async function platformDiscount(input: {
    context: CouponProviderContext;
    creatorId: string;
    couponId?: string | undefined;
    request: {
      code: string;
      discount_type: 'percent' | 'fixed';
      percent?: number | undefined;
      amount_minor?: number | undefined;
      starts_at?: Date | undefined;
      ends_at?: Date | undefined;
      max_redemptions?: number | undefined;
    };
  }): Promise<string> {
    if (input.context.sellerOwned)
      throw new CommerceError(
        'invalid_request',
        'provider discount reference is required for a seller-owned provider',
      );
    if (!providers)
      throw new CommerceError(
        'invalid_request',
        'no payment provider is configured for coupons',
      );
    const provider = providers.forProvider(input.context.provider);
    if (!provider.createDiscount)
      throw new CommerceError(
        'invalid_request',
        `${input.context.provider} cannot carry a coupon`,
      );
    if (
      input.request.discount_type === 'percent' &&
      (input.request.percent === undefined ||
        !Number.isInteger(input.request.percent) ||
        input.request.percent < 1 ||
        input.request.percent > 99)
    )
      throw new CommerceError('invalid_request', 'coupon percent is invalid');
    if (
      input.request.discount_type === 'fixed' &&
      (input.request.amount_minor === undefined ||
        !Number.isSafeInteger(input.request.amount_minor) ||
        input.request.amount_minor <= 0)
    )
      throw new CommerceError('invalid_request', 'coupon amount is invalid');
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          input.creatorId,
          input.context.itemId,
          input.couponId ?? null,
          input.request.code.trim().toUpperCase(),
          input.request.discount_type,
          input.request.percent ?? null,
          input.request.amount_minor ?? null,
          input.request.starts_at?.toISOString() ?? null,
          input.request.ends_at?.toISOString() ?? null,
          input.request.max_redemptions ?? null,
        ]),
      )
      .digest('hex');
    const discount = await provider.createDiscount({
      connectionId: input.context.connectionId,
      code: input.request.code.trim(),
      discountType: input.request.discount_type,
      percent: input.request.percent,
      amountMinor: input.request.amount_minor,
      currency: input.context.currency,
      startsAt: input.request.starts_at,
      endsAt: input.request.ends_at,
      maxRedemptions: input.request.max_redemptions,
      idempotencyKey: `coupon-${fingerprint}`,
    });
    return discount.id;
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
          { name, state: 'live' },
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

    async archiveProject(
      creatorId: string,
      projectId: string,
    ): Promise<ProjectView> {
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
          { state: 'live' },
          { state: 'archived' },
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

    async createPlan(
      creatorId: string,
      projectId: string,
      request: CreatePlanRequest,
    ): Promise<PlanView> {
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
      const at = now();
      return itemView(
        await store.createItem({
          creatorId,
          projectId,
          item: request,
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
        }),
      );
    },

    async createOffer(
      creatorId: string,
      projectId: string,
      request: CreateOfferRequest,
    ): Promise<CreateOfferView> {
      if (!store.createOffer)
        throw new CommerceError('unavailable', 'offer creation is unavailable');
      const at = now();
      const created = await store.createOffer({
        creatorId,
        projectId,
        name: request.plan.name,
        plan: planInput(request.plan),
        item: request.item,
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
      return { plan: planView(created.plan), item: itemView(created.item) };
    },

    async updateItem(
      creatorId: string,
      projectId: string,
      itemId: string,
      request: UpdateItemRequest,
    ): Promise<ItemView> {
      const at = now();
      const { project_id: _projectId, ...changes } = request;
      void _projectId;
      return itemView(
        await store.updateItem({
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
        }),
      );
    },

    async publishItem(
      creatorId: string,
      projectId: string,
      itemId: string,
    ): Promise<ItemView> {
      const item = await store.findItem(creatorId, projectId, itemId);
      if (!item) throw new CommerceError('not_found', 'item not found');
      if (!item.creatorConnectionId || !item.providerConnectionId)
        throw new CommerceError(
          'invalid_request',
          'item needs creator and provider connections before publishing',
        );
      let metadata: ItemView['display_metadata'];
      try {
        const fetched = await creator.fetchMetadata({
          connectionId: item.creatorConnectionId,
          productRef: item.productRef,
        });
        if (fetched.product_ref !== item.productRef)
          throw new Error('metadata product reference does not match the item');
        metadata = {
          name: fetched.name,
          description: fetched.description,
          image_url: fetched.image_url,
        };
      } catch (error) {
        log.warn(
          {
            event: 'metadata.fetch.failed',
            creator_connection_id: item.creatorConnectionId,
            cause: error instanceof Error ? error.message : 'unknown error',
          },
          'creator metadata fetch failed during publish',
        );
        throw new CommerceError('unavailable', 'item metadata unavailable');
      }
      const at = now();
      return itemView(
        await store.publishItem({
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
              { publishedAt: item.publishedAt },
              { publishedAt: at },
              at,
            ),
            projectId,
          },
        }),
      );
    },

    async listItems(creatorId: string, projectId: string): Promise<ItemView[]> {
      return (await store.listItems(creatorId, projectId)).map(itemView);
    },

    async getItem(
      creatorId: string,
      projectId: string,
      itemId: string,
    ): Promise<ItemDetailView> {
      const item = await store.findItem(creatorId, projectId, itemId);
      if (!item) throw new CommerceError('not_found', 'item not found');
      const version = (await store.listPlans(creatorId, projectId)).find(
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
        item: itemView(item),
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
      return {
        slug: item.slug,
        name: item.displayMetadata.name,
        description: item.displayMetadata.description,
        image_url: item.displayMetadata.image_url,
        price_minor: version.priceMinor,
        currency: version.currency,
        quota: version.quota,
        quota_unit: version.quotaUnit,
        validity_seconds: version.validitySeconds,
        provider: item.provider,
        endpoint_url: item.endpointUrl,
        seller_name: project?.name ?? 'the seller',
        operations: version.operations,
        purchasable: true,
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
      let resolved = request;
      if (!resolved.provider_discount_ref) {
        const context = await store.couponProviderContext?.({
          creatorId,
          itemId: request.sellable_item_id,
        });
        if (!context)
          throw new CommerceError(
            'invalid_request',
            'the item has no provider connection for coupons',
          );
        resolved = {
          ...resolved,
          provider_discount_ref: await platformDiscount({
            context,
            creatorId,
            request,
          }),
        };
      }
      const at = now();
      return store.createCoupon!({
        creatorId,
        request: resolved,
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'coupon',
          resolved.code,
          'coupon_created',
          {},
          { code: resolved.code, itemId: resolved.sellable_item_id },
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
      let resolved = request;
      const context = await store.couponProviderContext?.({
        creatorId,
        couponId,
      });
      if (context && !context.sellerOwned) {
        const current = await store.findCoupon?.(creatorId, couponId);
        if (!current) throw new CommerceError('not_found', 'coupon not found');
        const discountType = request.discount_type ?? current.discount_type;
        const percent =
          request.percent ??
          (discountType === current.discount_type
            ? (current.percent ?? undefined)
            : undefined);
        const amountMinor =
          request.amount_minor ??
          (discountType === current.discount_type
            ? (current.amount_minor ?? undefined)
            : undefined);
        const startsAt =
          request.starts_at ??
          (current.starts_at ? new Date(current.starts_at) : undefined);
        const endsAt =
          request.ends_at ??
          (current.ends_at ? new Date(current.ends_at) : undefined);
        const maxRedemptions =
          request.max_redemptions ?? current.max_redemptions ?? undefined;
        resolved = {
          ...resolved,
          provider_discount_ref: await platformDiscount({
            context,
            creatorId,
            couponId,
            request: {
              code: request.code ?? current.code,
              discount_type: discountType,
              percent,
              amount_minor: amountMinor,
              starts_at: startsAt,
              ends_at: endsAt,
              max_redemptions: maxRedemptions,
            },
          }),
        };
      }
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
