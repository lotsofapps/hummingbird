import { z } from 'zod';
import type {
  FulfillmentStatus,
  PaymentStatus,
  ProviderName,
} from './commerce.js';
import type { ProjectMode } from './offers.js';

export const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Every project-owned read names one project; the server resolves it. */
export const projectQuery = z.object({
  project_id: z.string().uuid(),
});

export const projectListQuery = listQuery.extend({
  project_id: z.string().uuid(),
});

export const updateNotificationRequest = z.object({
  email: z.string().trim().email().max(320).nullable(),
});

export type UpdateNotificationRequest = z.infer<
  typeof updateNotificationRequest
>;

export type NotificationView = {
  email: string | null;
};

export type CreatorAlertType =
  | 'confirmation_pending'
  | 'replacement_unavailable'
  | 'resolution_required'
  | 'payment_amount_mismatch';

export type AlertView = {
  type: CreatorAlertType;
  order_id: string;
  created_at: string;
  attempts: number;
  delivered_at: string | null;
  last_error: string | null;
};

export type AlertsView = {
  alerts: AlertView[];
};

export const providerFeeQuery = z.object({
  price_minor: z.coerce.number().int().positive().safe(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  buyer_region: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
});

export type ProviderFeeQuoteView = {
  provider: ProviderName;
  variant: string;
  fee_minor: number;
  net_minor: number;
  effective_bps: number;
  suggested: boolean;
  requires_approval: boolean;
  minimum_for_under_10_percent_minor: number | null;
  source_url: string;
  confirmed_at: string;
};

export type ProviderFeesView = {
  price_minor: number;
  currency: string;
  quotes: ProviderFeeQuoteView[];
};

export type OrderView = {
  id: string;
  project_id: string;
  sellable_item_id: string;
  slug: string;
  plan_version_id: string;
  provider: ProviderName;
  payment_status: PaymentStatus;
  fulfillment_status: FulfillmentStatus;
  price_minor: number;
  currency: string;
  /** Actual amount the provider reported when the order became paid; null while pending. */
  paid_amount_minor: number | null;
  /** Actual currency the provider reported when the order became paid; null while pending. */
  paid_currency: string | null;
  quota: number;
  quota_unit: string;
  validity_seconds: number;
  product_ref: string;
  display_metadata: {
    name: string;
    description: string;
    image_url: string;
  };
  /** The sales mode stored when the order was created. */
  mode: ProjectMode;
  /** Present only on a Direct sale; a card sale's row is unchanged. */
  source?: 'direct_sale';
  payment_code?: string | null;
  channel?: string | null;
  ticket_state?: 'active' | 'spent' | 'expired' | null;
  created_at: string;
};

export type CreatorConnectionView = {
  id: string;
  project_id: string;
  endpoint_url: string;
  created_at: string;
  /** The last time the creator moved the endpoint or replaced its endpoint secret. */
  updated_at: string;
};

export type ConnectionsView = {
  /**
   * The tenant's own name for itself, or null when it never set one. The page
   * shows the tenant id in that case rather than inventing a name.
   */
  display_name: string | null;
  creator_connections: CreatorConnectionView[];
};

/**
 * The four words a claim can read. `void` means the order never completed;
 * `expired` means the access the claim bought has ended, never that the code
 * itself was invalidated (V1 does not expire codes).
 */
export type ClaimState = 'issued' | 'redeemed' | 'expired' | 'void';

/**
 * One claim code, without the code. Budget is `null` until a buyer redeems:
 * the entitlement, and its window, start at redemption.
 */
export type ClaimView = {
  id: string;
  project_id: string;
  order_id: string;
  slug: string;
  issued_at: string;
  redeemed_at: string | null;
  valid_until: string | null;
  remaining: number | null;
  total: number | null;
  state: ClaimState;
  /** The sales mode stored when the claim was created. */
  mode: ProjectMode;
  /** The external payment reference, only on a Direct sale claim. */
  payment_code?: string | null;
};

/** The one response that carries a code. It is never written to a cache. */
export type ClaimRevealView = {
  id: string;
  claim_code: string;
};

export type AuditEntryView = {
  id: string;
  project_id: string | null;
  actor_type: string;
  actor_id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  before_state: Record<string, unknown>;
  after_state: Record<string, unknown>;
  occurred_at: string;
};

export type BalanceView = {
  remaining: number;
  held: number;
  state: 'active' | 'exhausted' | 'expired' | 'revoked';
};

/**
 * The six words the entitlements screen prints. `issued` means the buyer
 * redeemed nothing and no hold is open; `nearly spent` means at most 20
 * percent remains; `spent` means none remains. `revoked` wins over expiry.
 */
export type EntitlementState =
  'active' | 'nearly_spent' | 'spent' | 'issued' | 'expired' | 'revoked';

/**
 * A masked buyer reference, not an email. The platform never keeps a buyer
 * email in the clear, so the reference comes from the purchase-handle hash
 * (`buyer ••••` plus eight characters). It is null when the order has no
 * checkout session.
 */
export type EntitlementView = {
  id: string;
  project_id: string;
  order_id: string | null;
  plan_version_id: string | null;
  quota: number;
  expires_at: string;
  revoked_at: string | null;
  created_at: string | null;
  slug: string | null;
  buyer_ref: string | null;
  used: number;
  held: number;
  remaining: number;
  state: EntitlementState;
};
