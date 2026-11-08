import { z } from 'zod';

const identifier = z.string().min(1).max(255);

export type ProviderName = 'stripe' | 'paddle' | 'paypal';

export const checkoutRequest = z.object({
  sellable_item_slug: z.string().min(1).max(128),
  idempotency_key: z.string().uuid(),
  recovery_email: z.string().email().max(320).optional(),
});

export const recoveryRequest = z.object({
  email: z.string().email().max(320),
});

export const recoveryVerify = z.object({
  email: z.string().email().max(320),
  code: z.string().regex(/^[0-9]{6}$/),
});

export const recoveryHandleRequest = z.object({
  order_id: z.string().uuid(),
});

export const supportHandleRequest = z.object({
  reason: z.string().min(1).max(500),
});

export const paymentEvent = z.object({
  provider: z.enum(['stripe', 'paddle', 'paypal']),
  event_id: identifier,
  order_id: z.string().uuid(),
  amount_minor: z.number().int().positive().safe(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  payload_hash: z.string().regex(/^[0-9a-f]{64}$/),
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

export const creatorMetadata = z.object({
  product_ref: z.string().min(1).max(255),
  name: z.string().min(1).max(200),
  description: z.string().max(4000),
  image_url: z.string().url().max(2000),
});

export type CheckoutRequest = z.infer<typeof checkoutRequest>;
export type ClaimRedemptionRequest = z.infer<typeof claimRedemption>;
export type PaymentEvent = z.infer<typeof paymentEvent>;
export type ReservationResult = z.infer<typeof reservationResult>;
export type CreatorMetadata = z.infer<typeof creatorMetadata>;
export type RecoveryRequest = z.infer<typeof recoveryRequest>;
export type RecoveryVerify = z.infer<typeof recoveryVerify>;
export type RecoveryHandleRequest = z.infer<typeof recoveryHandleRequest>;
export type SupportHandleRequest = z.infer<typeof supportHandleRequest>;

export type ClaimRedemptionResponse = {
  entitlement_id: string;
  access_secret: string;
  expires_at: string;
};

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

export type PublicItem = {
  slug: string;
  name: string;
  description: string;
  image_url: string;
  price_minor: number;
  currency: string;
  quota: number;
  quota_unit: string;
  validity_seconds: number;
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
  | 'resolution_required';

export type PurchaseStatus = {
  payment_status: PaymentStatus;
  fulfillment_status: FulfillmentStatus;
  claim_code: string | null;
};
