import { randomBytes } from 'node:crypto';
import type {
  CreateItemRequest,
  CreatePlanRequest,
  CreatePlanVersionRequest,
  ItemView,
  PlanView,
  ProjectView,
  UpdateItemRequest,
} from '@flea-market/contracts';
import type { CreatorService } from '@flea-market/providers/commerce';
import { CommerceError } from '@flea-market/domain/errors';
import type { LogWrite } from '@flea-market/observability';

export type OfferAudit = {
  actorType: 'operator' | 'creator_service';
  actorId: string;
  entityType: 'creator_key' | 'plan_version' | 'sellable_item' | 'project';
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

export type ItemChanges = Omit<UpdateItemRequest, 'project_id'>;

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
  createItem(input: {
    creatorId: string;
    projectId: string;
    item: CreateItemRequest;
    now: Date;
    audit: OfferAudit;
  }): Promise<ItemRecord>;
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
