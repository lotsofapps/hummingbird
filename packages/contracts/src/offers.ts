import { z } from 'zod';
import { isValidServicePath } from '@hummingbird/domain';

const projectId = z.uuid();

const httpsCheckoutUrl = z
  .url()
  .max(2000)
  .refine((value) => value.startsWith('https://'), 'https only');

const httpsServiceUrl = z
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

export const paymentPaths = ['provider_checkout', 'direct_sale'] as const;

export type PaymentPath = (typeof paymentPaths)[number];

/** One mode's config: service URL, payment paths, checkout URL and params. */
export const saveProjectConfigRequest = z.object({
  service_url: httpsServiceUrl.nullable(),
  payment_paths: z.array(z.enum(paymentPaths)).default([]),
  checkout_url: httpsCheckoutUrl.nullable(),
  params: z
    .record(z.string().trim().min(1).max(64), z.string().max(500))
    .default({}),
});

const planFields = {
  price_minor: z.number().int().positive(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  quota: z.number().int().positive(),
  quota_unit: z.string().min(1).max(64),
  validity_seconds: z.number().int().positive(),
  operations: z
    .record(z.string().min(1).max(64), z.number().int().positive())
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
  version: z.number().int().positive(),
});

export const renamePlanRequest = z.object({
  project_id: projectId,
  name: z.string(),
});

const itemSlug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,127}$/);

const displayMetadata = z.object({
  name: z.string().max(200).optional(),
  description: z.string().max(4000),
  image_url: z.url().max(2000),
});

export const marketplaceThemes = [
  'slip',
  'exhibit',
  'index',
  'pillow',
  'prompt',
  'stamp',
] as const;

export type MarketplaceTheme = (typeof marketplaceThemes)[number];

export const offerListLayouts = ['cards', 'rows'] as const;
export type OfferListLayout = (typeof offerListLayouts)[number];

export const coverStyles = ['image', 'art', 'type'] as const;
export type CoverStyle = (typeof coverStyles)[number];

export const galleryLayouts = ['grid', 'large'] as const;
export type GalleryLayout = (typeof galleryLayouts)[number];

export const themeDefaultListLayout: Record<MarketplaceTheme, OfferListLayout> =
  {
    slip: 'rows',
    exhibit: 'cards',
    index: 'rows',
    pillow: 'cards',
    prompt: 'rows',
    stamp: 'cards',
  };

export function offerListLayoutView(
  theme: MarketplaceTheme,
  value: unknown,
): OfferListLayout {
  const parsed = z.enum(offerListLayouts).safeParse(value);
  return parsed.success ? parsed.data : themeDefaultListLayout[theme];
}

export function coverStyleView(value: unknown): CoverStyle {
  const parsed = z.enum(coverStyles).safeParse(value);
  return parsed.success ? parsed.data : 'image';
}

export function galleryLayoutView(value: unknown): GalleryLayout {
  const parsed = z.enum(galleryLayouts).safeParse(value);
  return parsed.success ? parsed.data : 'grid';
}

export const themeAccents = {
  slip: ['rust', 'pine', 'navy'],
  exhibit: ['amber', 'sky', 'lime'],
  index: ['cobalt', 'green', 'plum'],
  pillow: ['bubblegum', 'grape', 'sea'],
  prompt: ['phosphor', 'ice', 'ember'],
  stamp: ['tomato', 'acid', 'bubblegum'],
} as const satisfies Record<MarketplaceTheme, readonly string[]>;

export const themeAccentOptions = {
  slip: [
    { id: 'rust', label: 'Rust' },
    { id: 'pine', label: 'Pine' },
    { id: 'navy', label: 'Navy' },
  ],
  exhibit: [
    { id: 'amber', label: 'Amber' },
    { id: 'sky', label: 'Sky' },
    { id: 'lime', label: 'Lime' },
  ],
  index: [
    { id: 'cobalt', label: 'Cobalt' },
    { id: 'green', label: 'Green' },
    { id: 'plum', label: 'Plum' },
  ],
  pillow: [
    { id: 'bubblegum', label: 'Bubblegum' },
    { id: 'grape', label: 'Grape' },
    { id: 'sea', label: 'Sea' },
  ],
  prompt: [
    { id: 'phosphor', label: 'Phosphor' },
    { id: 'ice', label: 'Ice' },
    { id: 'ember', label: 'Ember' },
  ],
  stamp: [
    { id: 'tomato', label: 'Tomato' },
    { id: 'acid', label: 'Acid' },
    { id: 'bubblegum', label: 'Bubblegum' },
  ],
} as const satisfies Record<
  MarketplaceTheme,
  readonly { id: MarketplaceAccent; label: string }[]
>;

export type ThemeAccents = typeof themeAccents;
export type MarketplaceAccent = ThemeAccents[MarketplaceTheme][number];

export const marketplaceAccents = [
  'rust',
  'pine',
  'navy',
  'amber',
  'sky',
  'lime',
  'cobalt',
  'green',
  'plum',
  'bubblegum',
  'grape',
  'sea',
  'phosphor',
  'ice',
  'ember',
  'tomato',
  'acid',
] as const satisfies readonly MarketplaceAccent[];

export const themeDefaultAccent: Record<MarketplaceTheme, MarketplaceAccent> = {
  slip: 'rust',
  exhibit: 'amber',
  index: 'cobalt',
  pillow: 'bubblegum',
  prompt: 'phosphor',
  stamp: 'tomato',
};

export function accentsForTheme(
  theme: MarketplaceTheme,
): readonly MarketplaceAccent[] {
  return themeAccents[theme];
}

export function isAccentForTheme(
  theme: MarketplaceTheme,
  accent: string,
): accent is MarketplaceAccent {
  return (themeAccents[theme] as readonly string[]).includes(accent);
}

/** Read a stored theme, falling back to the default for malformed data. */
export function marketplaceThemeView(value: unknown): MarketplaceTheme {
  const parsed = z.enum(marketplaceThemes).safeParse(value);
  return parsed.success ? parsed.data : 'slip';
}

/** Read a stored accent for its theme; unknown or mismatched accents reset. */
export function marketplaceAccentView(
  theme: MarketplaceTheme,
  value: unknown,
): MarketplaceAccent {
  if (typeof value === 'string' && isAccentForTheme(theme, value)) return value;
  return themeDefaultAccent[theme];
}

export function isMarketplaceHttpsUrl(value: string): boolean {
  if (!value.startsWith('https://')) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:';
  } catch {
    return false;
  }
}

const mediaUrl = z
  .string()
  .trim()
  .max(2000)
  .nullable()
  .refine(
    (value) => value === null || value === '' || isMarketplaceHttpsUrl(value),
    'Enter an HTTPS URL.',
  )
  .transform((value) => (value === null || value === '' ? null : value));

const galleryUrlList = z
  .array(mediaUrl)
  .max(6)
  .transform((urls) => urls.filter((url): url is string => url !== null));

export const saveProjectMarketplaceRequest = z.object({
  theme: z.enum(marketplaceThemes),
  accent: z.enum(marketplaceAccents),
  mark_url: mediaUrl.default(null),
  cover_url: mediaUrl.default(null),
  intro_video_url: mediaUrl.default(null),
  list_layout: z.enum(offerListLayouts).nullable().default(null),
  cover_style: z.enum(coverStyles).nullable().default(null),
});

export type SaveProjectMarketplaceRequest = z.infer<
  typeof saveProjectMarketplaceRequest
>;

export type ProjectMarketplaceView = {
  theme: MarketplaceTheme;
  accent: MarketplaceAccent;
  mark_url: string | null;
  cover_url: string | null;
  intro_video_url: string | null;
  list_layout: OfferListLayout | null;
  cover_style: CoverStyle | null;
};

export const createItemRequest = z.object({
  project_id: projectId,
  slug: itemSlug,
  plan_version_id: z.uuid(),
  product_ref: z.string().trim().max(255).optional(),
  service_id: z.uuid(),
  display_metadata: displayMetadata,
  cover_url: mediaUrl.default(null),
  video_url: mediaUrl.default(null),
  gallery_urls: galleryUrlList.default([]),
  gallery_layout: z.enum(galleryLayouts).nullable().default(null),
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

export const updateItemRequest = z.object({
  project_id: projectId,
  slug: itemSlug.optional(),
  plan_version_id: z.uuid().optional(),
  product_ref: z.string().trim().max(255).optional(),
  service_id: z.uuid().optional(),
  display_metadata: displayMetadata.optional(),
  cover_url: mediaUrl.optional(),
  video_url: mediaUrl.optional(),
  gallery_urls: galleryUrlList.optional(),
  gallery_layout: z.enum(galleryLayouts).nullable().optional(),
});

export const provisionCreatorRequest = z.object({
  issuer: z.url().max(2000),
  subject: z.string().min(1).max(255),
  email: z.string().trim().pipe(z.email().max(320)).optional(),
});

export const setCreatorVerifiedEmailRequest = z.object({
  email: z.string().trim().pipe(z.email().max(320)),
});

const providerSecret = z.string().min(1).max(2000);

export const attachCreatorEndpointRequest = z.object({
  project_id: projectId,
  url: z.url().max(2000),
  bearer_token: providerSecret,
});

export const saveOfferOptionsRequest = z.object({
  currencies: z
    .array(z.string().regex(/^[A-Z]{3}$/))
    .min(1)
    .max(12),
  quota_units: z.array(z.string().trim().min(1).max(64)).min(1).max(20),
  validity_presets: z.array(z.number().int().positive()).min(1).max(20),
  operation_names: z.array(z.string().trim().min(1).max(64)).max(50),
});

// A project service is a path on the project's Creator endpoint origin. The
// server resolves it against that origin and stores the composed URL.
const servicePath = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine((value) => isValidServicePath(value), 'path only');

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
  path: string;
  normalized_path: string;
  service_url: string | null;
  linked_offers: number;
  created_at: string;
  updated_at: string;
};

// One display name per tenant, and blank clears it.
export const saveProfileRequest = z.object({
  display_name: z.string().trim().max(120).nullable(),
});

// The platform generates the service secret for a creator endpoint; a save
// carries only the URL. A replace keeps the stored service secret.
export const saveCreatorEndpointRequest = z.object({
  project_id: projectId,
  endpoint_url: z.url().max(2000),
});

export type CreateProjectRequest = z.infer<typeof createProjectRequest>;
export type RenameProjectRequest = z.infer<typeof renameProjectRequest>;
export type SaveProjectConfigRequest = z.infer<typeof saveProjectConfigRequest>;
export type CreatePlanRequest = z.infer<typeof createPlanRequest>;
export type CreatePlanVersionRequest = z.infer<typeof createPlanVersionRequest>;
export type CreateOfferRequest = z.infer<typeof createOfferRequest>;
export type RollbackPlanRequest = z.infer<typeof rollbackPlanRequest>;
export type RenamePlanRequest = z.infer<typeof renamePlanRequest>;
export type CreateItemRequest = z.input<typeof createItemRequest>;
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

export type ProjectStatus = 'sandbox' | 'live' | 'archived';
export type OfferStage = 'draft' | 'published' | 'archived';
export type ProjectMode = 'sandbox' | 'live';

export type ModeConfigView = {
  service_url: string | null;
  payment_paths: PaymentPath[];
  checkout_url: string | null;
  params: Record<string, string>;
};

export type ProjectConfigView = {
  sandbox: ModeConfigView;
  live: ModeConfigView;
};

export type OnSaleReasonCode =
  | 'project_sandbox'
  | 'project_archived'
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
  public_id: string;
  status: ProjectStatus;
  config: ProjectConfigView;
  theme: MarketplaceTheme;
  accent: MarketplaceAccent;
  mark_url: string | null;
  cover_url: string | null;
  intro_video_url: string | null;
  list_layout: OfferListLayout | null;
  cover_style: CoverStyle | null;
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
  product_ref: string;
  endpoint_url: string;
  service_id: string | null;
  service_name: string | null;
  service_url: string | null;
  creator_connection_id: string | null;
  display_metadata: {
    name?: string;
    description: string;
    image_url: string;
  };
  cover_url: string | null;
  video_url: string | null;
  gallery_urls: string[];
  gallery_layout: GalleryLayout | null;
  stage: OfferStage;
  on_sale: OnSaleView;
  published_at: string | null;
  created_at: string;
};

/** A Plan and every stored version of it, newest first. */
export type PlanDetailView = {
  plan: PlanView;
  versions: PlanView[];
};

/** A deleted Plan, with the number of versions that were removed. */
export type PlanDeletedView = {
  name: string;
  versions: number;
};

/** One item with the Plan version it names. */
export type ItemDetailView = {
  item: ItemView;
  plan_version: PlanView;
};

/** The result of the one-step offer wizard: both objects, fully formed. */
export type CreateOfferView = {
  plan: PlanView;
  item: ItemView;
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
};

export type CouponsView = {
  coupons: CouponView[];
};

export type ProvisionedCreator = {
  creator_id: string;
  user_id: string;
  api_token: string;
};

export type IssuedApiToken = {
  token_id: string;
  api_token: string;
};

/** An API token as the creator may read it back: an id, never the secret. */
export type ApiTokenView = {
  id: string;
  created_at: string;
  revoked_at: string | null;
};

export type ApiTokensView = {
  api_tokens: ApiTokenView[];
};
