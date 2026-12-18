import { z } from 'zod';

const id = z.string().uuid();
const idempotencyKey = z.string().min(1).max(255);

export const holdRequest = z.object({
  /** Optional: the access secret alone resolves the entitlement. */
  entitlement_id: id.optional(),
  access_secret: z.string().min(1).max(256),
  operation: z.string().min(1).max(128),
  units: z.number().int().positive().safe(),
  ttl_seconds: z.number().int().min(1).max(3600).default(300),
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

export type HoldRequest = z.infer<typeof holdRequest>;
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
  createIntegrationLinkRequest,
  integrationClaimCodeRequest,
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
  ClaimPreview,
  ClaimRedemptionRequest,
  ClaimRedemptionResponse,
  CouponQuoteRequest,
  CouponQuoteResponse,
  CreateCouponRequest,
  CreatedIntegrationLink,
  CreatorMetadata,
  IntegrationClaimCodeRequest,
  IntegrationLinkView,
  IntegrationLinksView,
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
  saveCreatorEndpointRequest,
  saveOfferOptionsRequest,
  saveProfileRequest,
  createItemRequest,
  createOfferRequest,
  createPlanRequest,
  createProjectServiceRequest,
  createPlanVersionRequest,
  createProjectRequest,
  itemMetadataPreviewRequest,
  itemPresentation,
  presentationLayouts,
  presentationView,
  provisionCreatorRequest,
  renameProjectRequest,
  saveProjectConfigRequest,
  rollbackPlanRequest,
  setCreatorVerifiedEmailRequest,
  updateItemRequest,
  updateProjectServiceRequest,
} from './offers.js';
export type {
  AttachCreatorEndpointRequest,
  OfferOptionsView,
  SaveOfferOptionsRequest,
  CreateItemRequest,
  CreateOfferRequest,
  CreateOfferView,
  CreatePlanRequest,
  CreatePlanVersionRequest,
  CreateProjectRequest,
  CreateProjectServiceRequest,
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
  ProjectStage,
  ProjectMode,
  PaymentPath,
  ModeConfigView,
  ProjectConfigView,
  OnSaleView,
  OnSaleReasonCode,
  ProjectView,
  ProjectServiceView,
  ProvisionedCreator,
  ProvisionCreatorRequest,
  RenameProjectRequest,
  SaveProjectConfigRequest,
  RollbackPlanRequest,
  SetCreatorVerifiedEmailRequest,
  UpdateItemRequest,
  UpdateProjectServiceRequest,
  CouponView,
  CouponsView,
  ProviderCatalog,
  ProviderCatalogItem,
  ProviderPriceLinkView,
} from './offers.js';
export {
  paidServicePlanTiers,
  servicePlanChangeRequest,
  servicePlanCheckoutRequest,
} from './service-plan.js';
export type {
  PaidServicePlanTier,
  ServicePlanChangeRequest,
  ServicePlanCheckoutRequest,
  ServicePlanCheckoutView,
  ServicePlanNotice,
  ServicePlanPendingChange,
  ServicePlanRestrictedService,
  ServicePlanStatus,
  ServicePlanTier,
  ServicePlanView,
} from './service-plan.js';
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
