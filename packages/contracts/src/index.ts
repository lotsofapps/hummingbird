import { z } from 'zod';

const id = z.string().uuid();
const idempotencyKey = z.string().min(1).max(255);

export const authorizeRequest = z.object({
  entitlement_id: id,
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
  checkoutRequest,
  claimRedemption,
  creatorMetadata,
  paymentEvent,
  recoveryHandleRequest,
  recoveryRequest,
  recoveryVerify,
  reservationResult,
  supportHandleRequest,
} from './commerce.js';
export type {
  CheckoutRequest,
  CheckoutResponse,
  ClaimRedemptionRequest,
  ClaimRedemptionResponse,
  CreatorMetadata,
  PaymentEvent,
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
} from './commerce.js';
export {
  attachCreatorEndpointRequest,
  saveCreatorEndpointRequest,
  saveProfileRequest,
  attachProviderConnectionRequest,
  createItemRequest,
  createPlanRequest,
  createPlanVersionRequest,
  createProjectRequest,
  provisionCreatorRequest,
  renameProjectRequest,
  rollbackPlanRequest,
  updateItemRequest,
} from './offers.js';
export type {
  AttachCreatorEndpointRequest,
  AttachProviderConnectionRequest,
  CreateItemRequest,
  CreatePlanRequest,
  CreatePlanVersionRequest,
  CreateProjectRequest,
  IssuedCreatorKey,
  ItemView,
  PlanView,
  ProjectState,
  ProjectView,
  ProvisionedCreator,
  ProvisionCreatorRequest,
  RenameProjectRequest,
  RollbackPlanRequest,
  UpdateItemRequest,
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
