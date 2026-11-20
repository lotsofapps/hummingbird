import { randomBytes } from 'node:crypto';
import type {
  CreateItemRequest,
  CreatePlanRequest,
  CreatePlanVersionRequest,
  ItemView,
  PlanView,
  UpdateItemRequest,
} from '@flea-market/contracts';
import type { CreatorService } from '@flea-market/providers/commerce';
import { CommerceError } from '@flea-market/domain/errors';
import type { LogWrite } from '@flea-market/observability';

export type OfferAudit = {
  actorType: 'operator' | 'creator_service';
  actorId: string;
  entityType: 'creator_key' | 'plan_version' | 'sellable_item';
  entityId: string;
  action: string;
  before: object;
  after: object;
  occurredAt: Date;
};

export type PlanRecord = {
  id: string;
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

export type ItemChanges = UpdateItemRequest;

export type OfferStore = {
  findActiveCreatorKey(keyHash: string): Promise<string | null>;
  createPlan(input: {
    creatorId: string;
    name: string;
    plan: PlanInput;
    now: Date;
    audit: OfferAudit;
  }): Promise<PlanRecord>;
  addPlanVersion(input: {
    creatorId: string;
    name: string;
    plan: PlanInput;
    now: Date;
    audit: OfferAudit;
  }): Promise<PlanRecord>;
  rollbackPlan(input: {
    creatorId: string;
    name: string;
    version: number;
    now: Date;
    audit: OfferAudit;
  }): Promise<PlanRecord>;
  listPlans(creatorId: string): Promise<PlanRecord[]>;
  createItem(input: {
    creatorId: string;
    item: CreateItemRequest;
    now: Date;
    audit: OfferAudit;
  }): Promise<ItemRecord>;
  findItem(creatorId: string, itemId: string): Promise<ItemRecord | null>;
  updateItem(input: {
    creatorId: string;
    itemId: string;
    changes: ItemChanges;
    now: Date;
    audit: OfferAudit;
  }): Promise<ItemRecord>;
  publishItem(input: {
    creatorId: string;
    itemId: string;
    displayMetadata: ItemView['display_metadata'];
    now: Date;
    audit: OfferAudit;
  }): Promise<ItemRecord>;
  listItems(creatorId: string): Promise<ItemRecord[]>;
  provisionCreator(input: {
    issuer: string;
    subject: string;
    keyHash: string;
    actorId: string;
    now: Date;
  }): Promise<{ creatorId: string; userId: string; keyId: string }>;
  issueCreatorKey(input: {
    creatorId: string;
    keyHash: string;
    now: Date;
    audit: OfferAudit;
  }): Promise<{ keyId: string }>;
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
  now?: (() => Date) | undefined;
  newKey?: (() => string) | undefined;
  log?: OfferLog | undefined;
};

function planView(plan: PlanRecord): PlanView {
  return {
    id: plan.id,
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

export function createOfferUseCases({
  store,
  creator,
  hashKey,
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

  return {
    async authenticate(keyHash: string): Promise<string | null> {
      return store.findActiveCreatorKey(keyHash);
    },

    async createPlan(
      creatorId: string,
      request: CreatePlanRequest,
    ): Promise<PlanView> {
      const at = now();
      const plan = await store.createPlan({
        creatorId,
        name: request.name,
        plan: planInput(request),
        now: at,
        audit: audit(
          'creator_service',
          creatorId,
          'plan_version',
          request.name,
          'plan_created',
          {},
          { name: request.name, version: 1 },
          at,
        ),
      });
      return planView(plan);
    },

    async addPlanVersion(
      creatorId: string,
      name: string,
      request: CreatePlanVersionRequest,
    ): Promise<PlanView> {
      const at = now();
      const versions = (await store.listPlans(creatorId)).filter(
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
        name,
        plan: planInput(request),
        now: at,
        audit: audit(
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
      });
      return planView(plan);
    },

    async rollbackPlan(
      creatorId: string,
      name: string,
      version: number,
    ): Promise<PlanView> {
      const at = now();
      const versions = (await store.listPlans(creatorId)).filter(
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
        name,
        version,
        now: at,
        audit: audit(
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
      });
      return planView(plan);
    },

    async listPlans(creatorId: string): Promise<PlanView[]> {
      return (await store.listPlans(creatorId)).map(planView);
    },

    async createItem(
      creatorId: string,
      request: CreateItemRequest,
    ): Promise<ItemView> {
      const at = now();
      return itemView(
        await store.createItem({
          creatorId,
          item: request,
          now: at,
          audit: audit(
            'creator_service',
            creatorId,
            'sellable_item',
            request.slug,
            'item_created',
            {},
            { slug: request.slug },
            at,
          ),
        }),
      );
    },

    async updateItem(
      creatorId: string,
      itemId: string,
      changes: UpdateItemRequest,
    ): Promise<ItemView> {
      const at = now();
      return itemView(
        await store.updateItem({
          creatorId,
          itemId,
          changes,
          now: at,
          audit: audit(
            'creator_service',
            creatorId,
            'sellable_item',
            itemId,
            'item_updated',
            {},
            changes,
            at,
          ),
        }),
      );
    },

    async publishItem(creatorId: string, itemId: string): Promise<ItemView> {
      const item = await store.findItem(creatorId, itemId);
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
          itemId,
          displayMetadata: metadata,
          now: at,
          audit: audit(
            'creator_service',
            creatorId,
            'sellable_item',
            itemId,
            'item_published',
            { publishedAt: item.publishedAt },
            { publishedAt: at },
            at,
          ),
        }),
      );
    },

    async listItems(creatorId: string): Promise<ItemView[]> {
      return (await store.listItems(creatorId)).map(itemView);
    },

    async provisionCreator(
      issuer: string,
      subject: string,
      actorId: string,
    ): Promise<{ creatorId: string; userId: string; apiKey: string }> {
      const at = now();
      const apiKey = newKey();
      const created = await store.provisionCreator({
        issuer,
        subject,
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

    async issueCreatorKey(
      creatorId: string,
      actorId: string,
    ): Promise<{ keyId: string; apiKey: string }> {
      const at = now();
      const apiKey = newKey();
      const issued = await store.issueCreatorKey({
        creatorId,
        keyHash: hashKey(apiKey),
        now: at,
        audit: audit(
          'operator',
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

    async revokeCreatorKey(
      creatorId: string,
      keyId: string,
      actorId: string,
    ): Promise<boolean> {
      const at = now();
      return store.revokeCreatorKey({
        creatorId,
        keyId,
        now: at,
        audit: audit(
          'operator',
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
