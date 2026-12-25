import { z } from 'zod';
import type {
  CoverStyle,
  GalleryLayout,
  MarketplaceAccent,
  MarketplaceTheme,
  OfferListLayout,
  OnSaleView,
  ProjectMode,
  ProjectStatus,
} from './offers.js';

const identifier = z.string().min(1).max(255);

const couponCode = z.string().trim().min(1).max(64);

export const checkoutRequest = z.object({
  sellable_item_link_id: z.string().min(1).max(128),
  idempotency_key: z.uuid(),
  coupon_code: couponCode.optional(),
  recovery_email: z.email().max(320).optional(),
});

export const couponQuoteRequest = z.object({
  sellable_item_link_id: z.string().min(1).max(128),
  code: couponCode,
});

export const createCouponRequest = z.object({
  sellable_item_id: z.uuid(),
  code: couponCode,
  discount_type: z.enum(['percent', 'fixed']),
  percent: z.number().int().min(1).max(99).optional(),
  amount_minor: z.number().int().positive().optional(),
  starts_at: z.coerce.date().optional(),
  ends_at: z.coerce.date().optional(),
  max_redemptions: z.number().int().positive().optional(),
});

export const updateCouponRequest = createCouponRequest
  .omit({ sellable_item_id: true })
  .partial();

/**
 * The creator's own word that checkout finished. The checkout key is the
 * unguessable value the handoff carried; a dashboard resend leaves it out
 * because the server reads the stored row instead.
 */
export const paidNoticeRequest = z
  .object({
    checkout_key: z.string().min(16).max(512).optional(),
    amount_minor: z.number().int().positive(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    mode: z.enum(['sandbox', 'live']).optional(),
  })
  .strict();

/**
 * A creator attests an off-platform payment. The platform never sees the
 * money and no stored checkout, connection or coupon takes part.
 */
const paymentCode = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[\x20-\x7E]+$/, 'printable ASCII only');

export const mintTicketRequest = z
  .object({
    project_id: z.uuid(),
    sellable_item_id: z.uuid(),
    idempotency_key: z.uuid(),
    payment_code: paymentCode.optional(),
    channel: z.string().trim().min(1).max(100).optional(),
    amount_minor: z.number().int().positive().optional(),
  })
  .strict();

/**
 * Any caller-chosen key, kept opaque so an external transaction number works
 * directly. Printable ASCII, 8 to 128 characters; hashed before storage.
 */
const opaqueIdempotencyKey = z
  .string()
  .min(8)
  .max(128)
  .regex(/^[\x20-\x7E]+$/);

/** The item id travels in the path, so the body is a mint minus its item. */
export const issueClaimCodeRequest = mintTicketRequest
  .omit({ sellable_item_id: true })
  .extend({ idempotency_key: opaqueIdempotencyKey });

/** An item-scoped integration link receives only this body, never a tenant id. */
export const integrationClaimCodeRequest = z
  .object({
    idempotency_key: opaqueIdempotencyKey,
    payment_code: paymentCode.optional(),
    channel: z.string().trim().min(1).max(100).optional(),
    amount_minor: z.number().int().positive().optional(),
  })
  .strict();

export const createIntegrationLinkRequest = z
  .object({ project_id: z.uuid() })
  .strict();

export const recoveryRequest = z.object({
  email: z.email().max(320),
});

export const recoveryVerify = z.object({
  email: z.email().max(320),
  code: z.string().regex(/^[0-9]{6}$/),
});

export const recoveryHandleRequest = z.object({
  order_id: z.uuid(),
});

export const supportHandleRequest = z.object({
  reason: z.string().min(1).max(500),
});

export const reservationResult = z.discriminatedUnion('status', [
  z.object({ status: z.literal('unavailable') }),
  z.object({
    status: z.literal('reserved'),
    reservation_id: identifier,
    expires_at: z.coerce.date(),
  }),
]);

export const claimRedemption = z.object({
  claim_code: z.string().min(1).max(255),
});

export const availabilityResponse = z.object({
  available: z.boolean(),
  reason: z.string().max(200).optional(),
});

export type CheckoutRequest = z.infer<typeof checkoutRequest>;
export type ClaimRedemptionRequest = z.infer<typeof claimRedemption>;
export type PaidNoticeRequest = z.infer<typeof paidNoticeRequest>;
export type MintTicketRequest = z.infer<typeof mintTicketRequest>;
export type IssueClaimCodeRequest = z.infer<typeof issueClaimCodeRequest> & {
  sellable_item_id: string;
};
export type ReservationResult = z.infer<typeof reservationResult>;
export type AvailabilityResponse = z.infer<typeof availabilityResponse>;
export type RecoveryRequest = z.infer<typeof recoveryRequest>;
export type RecoveryVerify = z.infer<typeof recoveryVerify>;
export type RecoveryHandleRequest = z.infer<typeof recoveryHandleRequest>;
export type SupportHandleRequest = z.infer<typeof supportHandleRequest>;
export type CouponQuoteRequest = z.infer<typeof couponQuoteRequest>;
export type CouponQuoteResponse =
  | { valid: true; discount_minor: number; final_price_minor: number }
  | { valid: false };
export type CreateCouponRequest = z.infer<typeof createCouponRequest>;
export type UpdateCouponRequest = z.infer<typeof updateCouponRequest>;

export type ClaimRedemptionResponse = {
  entitlement_id: string;
  access_secret: string;
  expires_at: string;
  /** `<service_url>?hb_use=<secret>` (or `&hb_use=` when the URL has a query) when the item names a service URL. */
  use_link: string | null;
};

/** The item an unredeemed claim code names, shown before the buyer claims it. */
export type ClaimPreview = {
  name: string;
  description: string;
  image_url: string;
  price_minor: number;
  currency: string;
  quota: number;
  quota_unit: string;
  validity_seconds: number;
  seller_name: string;
  endpoint_url: string;
  created_at: string;
};

/** The mint response is the only place the one-time link appears. */
export type MintedTicket = {
  ticket_id: string;
  order_id: string;
  link: string;
  state: 'active';
  amount_minor: number;
  currency: string;
  payment_code: string | null;
  channel: string | null;
  expires_at: string;
};

/** What an active ticket link shows before the buyer spends it. */
export type TicketView = {
  name: string;
  description: string;
  image_url: string;
  price_minor: number;
  currency: string;
  quota: number;
  quota_unit: string;
  validity_seconds: number;
  seller_name: string;
  channel: string | null;
  expires_at: string;
};

export type TicketRedeemResponse = {
  entitlement_id: string;
  access_secret: string;
  expires_at: string;
};

export type TicketClaimCodeResponse = {
  claim_code: string;
};

/** The only response that carries a generated creator service secret. */
export type CreatorServiceSecretView = {
  connection_id: string;
  service_secret: string;
};

/** A replace keeps the stored service secret, so its response omits it. */
export type CreatorEndpointSavedView = {
  connection_id: string;
};

export type EndpointTestCheckKind = 'availability' | 'checkout';

export type EndpointTestCheckOutcome =
  | 'available'
  | 'unavailable'
  | 'not_answering'
  | 'service_secret_rejected'
  | 'wrong_status'
  | 'invalid_response'
  | 'answered';

export type EndpointTestFailureCause =
  'timeout' | 'dns' | 'connection' | 'tls' | 'unsafe_host' | 'unknown';

/** One platform call the endpoint test made, with its plain result. */
export type EndpointTestCheck = {
  kind: EndpointTestCheckKind;
  mode?: ProjectMode;
  passed: boolean;
  outcome: EndpointTestCheckOutcome;
  message: string;
  /** What the answer means and what to check next. */
  diagnosis?: string;
  /** The service's own readable words, cleaned and shortened. */
  serviceMessage?: string;
  /** Why the service did not answer, when known. */
  cause?: EndpointTestFailureCause;
  status?: number;
  reason?: string;
};

/** The endpoint test reports every call it made; failures live in the checks. */
export type EndpointTestView = {
  checks: EndpointTestCheck[];
};

/** An integration link is a bearer credential shown once at creation. */
export type CreatedIntegrationLink = {
  id: string;
  link: string;
  created_at: string;
};

/** A listed integration link never carries its token or URL. */
export type IntegrationLinkView = {
  id: string;
  created_at: string;
  revoked_at: string | null;
};

export type IntegrationLinksView = {
  integration_links: IntegrationLinkView[];
};

export type IntegrationClaimCodeRequest = z.infer<
  typeof integrationClaimCodeRequest
>;

export type RecoveryVerified = {
  recovery_session: string;
};

export type RecoveryOrder = {
  order_id: string;
  item_slug: string;
  purchased_at: string;
};

export type RecoveryOrders = {
  orders: RecoveryOrder[];
};

export type RecoveryHandleResponse = {
  received: boolean;
};

export type PublicProjectMeta = {
  public_id: string;
  name: string;
  status: ProjectStatus;
  theme: MarketplaceTheme;
  accent: MarketplaceAccent;
  mark_url: string | null;
  cover_url: string | null;
  intro_video_url: string | null;
  list_layout: OfferListLayout | null;
  cover_style: CoverStyle | null;
};

export type AvailabilityState = 'available' | 'unavailable' | 'unknown';

export type PublicItem = {
  slug: string;
  name: string;
  description: string;
  image_url: string;
  cover_url: string | null;
  video_url: string | null;
  gallery_urls: string[];
  gallery_layout: GalleryLayout | null;
  /** 1-based position among the project's published offers. */
  offer_position: number;
  price_minor: number;
  currency: string;
  quota: number;
  quota_unit: string;
  validity_seconds: number;
  /** The creator's own host, never a platform domain. */
  endpoint_url: string;
  seller_name: string;
  operations: Record<string, number>;
  /** Creator check result: available, explicitly unavailable, or no usable answer. */
  availability: AvailabilityState;
  /** True only when the creator answered available for this product. */
  available: boolean;
  /** The creator's reason, or the service-not-answering fallback. */
  unavailable_reason: string | null;
  /**
   * False when the derived on-sale check refuses, the live payment path is
   * Direct sale, or the creator availability is not available: no on-site
   * checkout can start.
   */
  purchasable: boolean;
  /** The derived on-sale result used by the buyer page and console. */
  on_sale?: OnSaleView;
  /** Published offers can be bought; archived or draft offers are removed. */
  offer_state: 'published' | 'removed';
  project: PublicProjectMeta;
};

export type PublicProjectOffer = {
  link_id: string;
  slug: string;
  name: string;
  cover_url: string | null;
  gallery_layout: GalleryLayout | null;
  /** 1-based position among the project's published offers. */
  offer_position: number;
  price_minor: number;
  currency: string;
  quota: number;
  quota_unit: string;
  validity_seconds: number;
  /** Creator check result: available, explicitly unavailable, or no usable answer. */
  availability: AvailabilityState;
  purchasable: boolean;
};

export type PublicProject = {
  public_id: string;
  name: string;
  seller_name: string;
  theme: MarketplaceTheme;
  accent: MarketplaceAccent;
  mark_url: string | null;
  cover_url: string | null;
  intro_video_url: string | null;
  list_layout: OfferListLayout | null;
  cover_style: CoverStyle | null;
  offers: PublicProjectOffer[];
};

export type CheckoutResponse = {
  order_id: string;
  checkout_url: string;
};

export type PaymentStatus = 'pending' | 'paid' | 'failed';
export type FulfillmentStatus =
  | 'awaiting_reservation'
  | 'awaiting_payment'
  | 'pending_confirmation'
  | 'fulfilled'
  | 'resolution_required'
  | 'expired';

export type PurchaseStatus = {
  payment_status: PaymentStatus;
  fulfillment_status: FulfillmentStatus;
  claim_code: string | null;
  /** The receipt's own facts, read from the order snapshot. */
  order_id: string;
  offer_name: string;
  endpoint_url: string;
  price_minor: number;
  currency: string;
  quota: number;
  quota_unit: string;
  validity_seconds: number;
  created_at: string;
  /** When the payment window closes; null for orders without a window. */
  payment_due_at: string | null;
  /** The public buy link id, so a closed order can link back to the offer. */
  offer_link_id: string | null;
  claimed_at: string | null;
  /** The item's service URL, or null on a legacy access-key-only item. */
  service_url: string | null;
  /** True while the entitlement exists, is unrevoked and is unexpired. */
  access_active: boolean;
  /** Present only while the entitlement is active and the item has a URL. */
  use_link: string | null;
};

/**
 * A purchase remembered by this browser's `hb_purchase` cookie. Each entry is
 * derived by the server from the stored order; the cookie holds only handles.
 */
export type PurchaseListEntry = {
  order_id: string;
  offer_name: string;
  created_at: string;
  payment_status: PaymentStatus;
  fulfillment_status: FulfillmentStatus;
  claimed_at: string | null;
  /** True while the entitlement exists, is unrevoked and is unexpired. */
  access_active: boolean;
  /** Present only while the entitlement is active and the item has a URL. */
  use_link: string | null;
};

export type PurchaseList = {
  purchases: PurchaseListEntry[];
};

/**
 * Operator request types. The operator side is a separate surface: it reads
 * across creators and never stores a buyer email or a payment secret.
 */
export type OperatorRequestKind = 'support';

export type OperatorRequestView = {
  id: string;
  kind: OperatorRequestKind;
  creator_id: string;
  creator_name: string | null;
  subject: string;
  state: string;
  next_step: string;
  occurred_at: string;
};

export type OperatorRequestsView = {
  requests: OperatorRequestView[];
};
