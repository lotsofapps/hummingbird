import { z } from 'zod';

const id = z.string().uuid();
const idempotencyKey = z.string().min(1).max(255);

export const authorizeRequest = z.object({
  /** Optional: the access secret alone resolves the entitlement. */
  entitlement_id: id.optional(),
  access_secret: z.string().min(1).max(256),
  operation: z.string().min(1).max(128),
  idempotency_key: idempotencyKey,
});

export const settleRequest = z.object({
  hold_id: id,
  actual_units: z.number().int().positive().safe(),
  idempotency_key: idempotencyKey,
});

export const releaseRequest = z.object({
  hold_id: id,
  idempotency_key: idempotencyKey,
});

export type AuthorizeRequest = z.infer<typeof authorizeRequest>;
export type SettleRequest = z.infer<typeof settleRequest>;
export type ReleaseRequest = z.infer<typeof releaseRequest>;

export type ErrorResponse = {
  code: string;
  message: string;
  request_id: string;
};

export {
  acknowledgeProviderPriceRequest,
  checkoutRequest,
  claimRedemption,
  couponQuoteRequest,
  createCouponRequest,
  creatorMetadata,
  issueClaimCodeRequest,
  mintTicketRequest,
  paidNoticeRequest,
  paymentEvent,
  recoveryHandleRequest,
  recoveryRequest,
  recoveryVerify,
  reservationResult,
  supportHandleRequest,
  updateCouponRequest,
} from './commerce.js';
export type {
  AcknowledgeProviderPriceRequest,
  CheckoutRequest,
  CheckoutResponse,
  ClaimRedemptionRequest,
  ClaimRedemptionResponse,
  CouponQuoteRequest,
  CouponQuoteResponse,
  CreateCouponRequest,
  CreatorMetadata,
  IssueClaimCodeRequest,
  MintedTicket,
  MintTicketRequest,
  PaidNoticeRequest,
  PaymentEvent,
  OperatorRequestKind,
  OperatorRequestView,
  OperatorRequestsView,
  PublicItem,
  PurchaseStatus,
  ProviderName,
  RecoveryHandleRequest,
  RecoveryHandleResponse,
  RecoveryOrder,
  RecoveryOrders,
  RecoveryRequest,
  RecoveryVerified,
  RecoveryVerify,
  ReservationResult,
  SupportHandleRequest,
  TicketClaimCodeResponse,
  TicketRedeemResponse,
  TicketView,
  UpdateCouponRequest,
} from './commerce.js';
export {
  attachCreatorEndpointRequest,
  attachOwnedProviderConnectionRequest,
  rotateProviderConnectionRequest,
  saveCreatorEndpointRequest,
  saveOfferOptionsRequest,
  saveProfileRequest,
  createItemRequest,
  createOfferRequest,
  createPlanRequest,
  createPlanVersionRequest,
  createProjectRequest,
  itemMetadataPreviewRequest,
  itemPresentation,
  presentationLayouts,
  presentationView,
  provisionCreatorRequest,
  renameProjectRequest,
  rollbackPlanRequest,
  setCreatorVerifiedEmailRequest,
  updateItemRequest,
} from './offers.js';
export type {
  AttachCreatorEndpointRequest,
  AttachOwnedProviderConnectionRequest,
  OfferOptionsView,
  RotateProviderConnectionRequest,
  SaveOfferOptionsRequest,
  CreateItemRequest,
  CreateOfferRequest,
  CreateOfferView,
  CreatePlanRequest,
  CreatePlanVersionRequest,
  CreateProjectRequest,
  CreatorKeyView,
  CreatorKeysView,
  IssuedCreatorKey,
  ItemDetailView,
  ItemMetadataPreview,
  ItemMetadataPreviewRequest,
  ItemPresentation,
  ItemPresentationRequest,
  ItemView,
  PlanDetailView,
  PlanView,
  PresentationLayout,
  ProjectState,
  ProjectView,
  ProvisionedCreator,
  ProvisionCreatorRequest,
  RenameProjectRequest,
  RollbackPlanRequest,
  SetCreatorVerifiedEmailRequest,
  UpdateItemRequest,
  CouponView,
  CouponsView,
  ProviderCatalog,
  ProviderCatalogItem,
  ProviderPriceLinkView,
} from './offers.js';
export type {
  AlertView,
  AlertsView,
  AuditEntryView,
  BalanceView,
  ClaimRevealView,
  ClaimState,
  ClaimView,
  ConnectionsView,
  CreatorAlertType,
  CreatorConnectionView,
  EntitlementState,
  EntitlementView,
  NotificationView,
  OrderView,
  ProviderConnectionView,
  ProviderConnectionsView,
  ProviderFeeQuoteView,
  ProviderFeesView,
  UpdateNotificationRequest,
} from './reads.js';
export {
  listQuery,
  projectListQuery,
  projectQuery,
  providerFeeQuery,
  updateNotificationRequest,
} from './reads.js';
