import { z } from 'zod';

const projectId = z.string().uuid();

const httpsCheckoutUrl = z
  .string()
  .url()
  .max(2000)
  .refine((value) => value.startsWith('https://'), 'https only');

const httpsServiceUrl = z
  .string()
  .url()
  .max(2000)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        url.protocol === 'https:' &&
        url.username === '' &&
        url.password === '' &&
        url.hash === '' &&
        !value.includes('#')
      );
    } catch {
      return false;
    }
  }, 'https without credentials or fragment');

export const createProjectRequest = z.object({
  name: z.string().trim().min(1).max(200),
});

export const renameProjectRequest = createProjectRequest;

export const projectPaidCheckoutUrl = httpsCheckoutUrl;

export const paymentPaths = ['provider_checkout', 'direct_sale'] as const;

export type PaymentPath = (typeof paymentPaths)[number];

/** One mode's config: service URL, payment path, checkout URL and params. */
export const saveProjectConfigRequest = z.object({
  service_url: httpsServiceUrl.nullable(),
  payment_path: z.enum(paymentPaths).nullable(),
  checkout_url: httpsCheckoutUrl.nullable(),
  params: z
    .record(z.string().trim().min(1).max(64), z.string().max(500))
    .default({}),
});

const planFields = {
  price_minor: z.number().int().positive().safe(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  quota: z.number().int().positive().safe(),
  quota_unit: z.string().min(1).max(64),
  validity_seconds: z.number().int().positive().safe(),
  operations: z
    .record(z.string().min(1).max(64), z.number().int().positive().safe())
    .default({}),
};

export const createPlanRequest = z.object({
  project_id: projectId,
  name: z.string().min(1).max(200),
  ...planFields,
});

export const createPlanVersionRequest = z.object({
  project_id: projectId,
  ...planFields,
});

export const rollbackPlanRequest = z.object({
  project_id: projectId,
  version: z.number().int().positive().safe(),
});

const displayMetadata = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(4000),
  image_url: z.string().url().max(2000),
});

const presentationImage = z
  .string()
  .url()
  .max(2000)
  .refine((value) => value.startsWith('https://'), 'https only');

export const presentationLayouts = ['classic', 'split', 'poster'] as const;

export type PresentationLayout = (typeof presentationLayouts)[number];

/**
 * The creator's buyer-page choice. The stored value may be the empty object a
 * new item starts with; `presentationView` fills the defaults a reader sees.
 */
export const itemPresentation = z.object({
  layout: z.enum(presentationLayouts).default('classic'),
  icon_url: presentationImage.nullable().default(null),
  hero_url: presentationImage.nullable().default(null),
  gallery_urls: z.array(presentationImage).max(5).default([]),
});

export type ItemPresentationRequest = z.infer<typeof itemPresentation>;

export type ItemPresentation = {
  layout: PresentationLayout;
  icon_url: string | null;
  hero_url: string | null;
  gallery_urls: string[];
};

const emptyPresentation: ItemPresentation = {
  layout: 'classic',
  icon_url: null,
  hero_url: null,
  gallery_urls: [],
};

/** Read a stored presentation as the view always serves it. */
export function presentationView(value: unknown): ItemPresentation {
  const parsed = itemPresentation.safeParse(value ?? {});
  if (!parsed.success) return { ...emptyPresentation, gallery_urls: [] };
  return {
    layout: parsed.data.layout,
    icon_url: parsed.data.icon_url,
    hero_url: parsed.data.hero_url,
    gallery_urls: parsed.data.gallery_urls,
  };
}

export const createItemRequest = z.object({
  project_id: projectId,
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,127}$/),
  plan_version_id: z.string().uuid(),
  provider: z.enum(['stripe', 'paddle', 'paypal']),
  product_ref: z.string().min(1).max(255),
  endpoint_url: z.string().url().max(2000),
  service_url: httpsServiceUrl,
  creator_connection_id: z.string().uuid(),
  display_metadata: displayMetadata,
});

/**
 * One confirmed step creates the first plan version and the item that sells
 * it. The item takes its plan version from that insert, never from a second
 * read, so a half-made offer cannot exist.
 */
export const createOfferRequest = z.object({
  project_id: projectId,
  plan: z.object({
    name: z.string().trim().min(1).max(200),
    ...planFields,
  }),
  item: createItemRequest.omit({
    project_id: true,
    plan_version_id: true,
  }),
});

/**
 * A read-only metadata preview for the item form. It asks the item's creator
 * endpoint for the display fields this product reference answers with; it
 * writes nothing and the creator still saves the form.
 */
export const itemMetadataPreviewRequest = z.object({
  project_id: projectId,
  creator_connection_id: z.string().uuid(),
  product_ref: z.string().min(1).max(255),
});

export const updateItemRequest = z.object({
  project_id: projectId,
  plan_version_id: z.string().uuid().optional(),
  provider: z.enum(['stripe', 'paddle', 'paypal']).optional(),
  product_ref: z.string().min(1).max(255).optional(),
  endpoint_url: z.string().url().max(2000).optional(),
  service_url: httpsServiceUrl.optional(),
  creator_connection_id: z.string().uuid().optional(),
  display_metadata: displayMetadata.optional(),
  presentation: itemPresentation.optional(),
});

export const provisionCreatorRequest = z.object({
  issuer: z.string().url().max(2000),
  subject: z.string().min(1).max(255),
  email: z.string().trim().email().max(320).optional(),
});

export const setCreatorVerifiedEmailRequest = z.object({
  email: z.string().trim().email().max(320),
});

const providerSecret = z.string().min(1).max(2000);

export const attachCreatorEndpointRequest = z.object({
  project_id: projectId,
  url: z.string().url().max(2000),
  bearer_token: providerSecret,
});

export const saveOfferOptionsRequest = z.object({
  currencies: z
    .array(z.string().regex(/^[A-Z]{3}$/))
    .min(1)
    .max(12),
  quota_units: z.array(z.string().trim().min(1).max(64)).min(1).max(20),
  validity_presets: z.array(z.number().int().positive().safe()).min(1).max(20),
  operation_names: z.array(z.string().trim().min(1).max(64)).max(50),
});

// A project service is a path on the project's Creator endpoint origin. The
// server resolves it against that origin and stores the composed URL.
const servicePath = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine((value) => {
    if (!value.startsWith('/') || value.startsWith('//')) return false;
    if (/[\s#\\]/.test(value)) return false;
    for (const char of value) {
      const code = char.charCodeAt(0);
      if (code < 0x20 || code === 0x7f) return false;
    }
    try {
      const base = new URL('https://creator.example');
      const resolved = new URL(value, base);
      return (
        resolved.origin === base.origin &&
        resolved.username === '' &&
        resolved.password === '' &&
        resolved.hash === ''
      );
    } catch {
      return false;
    }
  }, 'path only');

export const createProjectServiceRequest = z.object({
  project_id: projectId,
  name: z.string().trim().min(1).max(200),
  path: servicePath,
});

export const updateProjectServiceRequest = createProjectServiceRequest;

export type ProjectServiceView = {
  id: string;
  project_id: string;
  name: string;
  service_url: string;
  created_at: string;
  updated_at: string;
};

// One display name per tenant, and blank clears it.
export const saveProfileRequest = z.object({
  display_name: z.string().trim().max(120).nullable(),
});

// The creator's own save may leave the token out: it is write-only, so a
// creator moving the host keeps the stored one rather than retyping a secret.
export const saveCreatorEndpointRequest = z.object({
  project_id: projectId,
  url: z.string().url().max(2000),
  bearer_token: providerSecret.optional(),
});

export type CreateProjectRequest = z.infer<typeof createProjectRequest>;
export type RenameProjectRequest = z.infer<typeof renameProjectRequest>;
export type SaveProjectConfigRequest = z.infer<typeof saveProjectConfigRequest>;
export type CreatePlanRequest = z.infer<typeof createPlanRequest>;
export type CreatePlanVersionRequest = z.infer<typeof createPlanVersionRequest>;
export type CreateOfferRequest = z.infer<typeof createOfferRequest>;
export type RollbackPlanRequest = z.infer<typeof rollbackPlanRequest>;
export type CreateItemRequest = z.infer<typeof createItemRequest>;
export type ItemMetadataPreviewRequest = z.infer<
  typeof itemMetadataPreviewRequest
>;
export type ItemMetadataPreview = {
  name: string;
  description: string;
  image_url: string;
};
export type UpdateItemRequest = z.infer<typeof updateItemRequest>;
export type ProvisionCreatorRequest = z.infer<typeof provisionCreatorRequest>;
export type SetCreatorVerifiedEmailRequest = z.infer<
  typeof setCreatorVerifiedEmailRequest
>;
export type AttachCreatorEndpointRequest = z.infer<
  typeof attachCreatorEndpointRequest
>;
export type SaveOfferOptionsRequest = z.infer<typeof saveOfferOptionsRequest>;
export type CreateProjectServiceRequest = z.infer<
  typeof createProjectServiceRequest
>;
export type UpdateProjectServiceRequest = z.infer<
  typeof updateProjectServiceRequest
>;

/**
 * The short lists the plan and item editors draw. A project starts with the
 * platform template, so every pick list has a value on day one.
 */
export type OfferOptionsView = {
  currencies: string[];
  quota_units: string[];
  validity_presets: number[];
  operation_names: string[];
  updated_at: string | null;
};

export type ProjectStage = 'draft' | 'published' | 'archived';
export type ProjectMode = 'sandbox' | 'live';

export type ModeConfigView = {
  service_url: string | null;
  payment_path: PaymentPath | null;
  checkout_url: string | null;
  params: Record<string, string>;
};

export type ProjectConfigView = {
  sandbox: ModeConfigView;
  live: ModeConfigView;
};

export type OnSaleReasonCode =
  | 'project_draft'
  | 'project_archived'
  | 'test_mode'
  | 'payment_path_missing'
  | 'plan_unpaid'
  | 'over_live_slots'
  | 'offer_draft'
  | 'offer_archived';

export type OnSaleView =
  | { on_sale: true }
  | {
      on_sale: false;
      reason_code: OnSaleReasonCode;
      reason: string;
      fix_url: string;
    };

export type ProjectView = {
  id: string;
  name: string;
  stage: ProjectStage;
  mode: ProjectMode;
  config: ProjectConfigView;
  on_sale: OnSaleView;
  endpoint_count: number;
  plan_count: number;
  item_count: number;
  created_at: string;
  updated_at: string;
};

export type PlanView = {
  id: string;
  project_id: string;
  name: string;
  version: number;
  price_minor: number;
  currency: string;
  quota: number;
  quota_unit: string;
  validity_seconds: number;
  operations: Record<string, number>;
  created_at: string;
  current: boolean;
  items: number;
};

export type ItemView = {
  id: string;
  project_id: string;
  slug: string;
  link_id: string;
  plan_version_id: string;
  provider: 'stripe' | 'paddle' | 'paypal';
  product_ref: string;
  endpoint_url: string;
  service_url: string | null;
  creator_connection_id: string | null;
  display_metadata: {
    name: string;
    description: string;
    image_url: string;
  };
  presentation: ItemPresentation;
  stage: ProjectStage;
  on_sale: OnSaleView;
  published_at: string | null;
  created_at: string;
};

/** A Plan and every stored version of it, newest first. */
export type PlanDetailView = {
  plan: PlanView;
  versions: PlanView[];
};

/** One item with the Plan version it names and its provider price link. */
export type ItemDetailView = {
  item: ItemView;
  plan_version: PlanView;
  provider_price_id: string | null;
};

/** The result of the one-step offer wizard: both objects, fully formed. */
export type CreateOfferView = {
  plan: PlanView;
  item: ItemView;
};

export type ProviderCatalogItem = {
  sellable_item_id: string;
  slug: string;
  plan_version_id: string;
  price_minor: number;
  currency: string;
  quota: number;
  provider: 'stripe' | 'paddle' | 'paypal';
  provider_price_id: string | null;
};

export type ProviderCatalog = {
  items: ProviderCatalogItem[];
};

export type ProviderPriceLinkView = {
  sellable_item_id: string;
  plan_version_id: string;
  provider: 'stripe' | 'paddle' | 'paypal';
  provider_price_id: string;
  acknowledged_at: string;
};

export type CouponView = {
  id: string;
  sellable_item_id: string;
  code: string;
  discount_type: 'percent' | 'fixed';
  percent: number | null;
  amount_minor: number | null;
  currency: string | null;
  starts_at: string | null;
  ends_at: string | null;
  max_redemptions: number | null;
  reserved_count: number;
  redeemed_count: number;
  active: boolean;
  provider_discount_ref: string;
};

export type CouponsView = {
  coupons: CouponView[];
};

export type ProvisionedCreator = {
  creator_id: string;
  user_id: string;
  api_key: string;
};

export type IssuedCreatorKey = {
  key_id: string;
  api_key: string;
};

/** A key as the creator may read it back: an id, never the secret. */
export type CreatorKeyView = {
  id: string;
  created_at: string;
  revoked_at: string | null;
};

export type CreatorKeysView = {
  keys: CreatorKeyView[];
};
