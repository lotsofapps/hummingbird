import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import type {
  CheckoutRequest,
  CheckoutResponse,
  ClaimPreview,
  ClaimRedemptionRequest,
  ClaimRedemptionResponse,
  CreatedIntegrationLink,
  IntegrationLinksView,
  IssueClaimCodeRequest,
  ItemPresentation,
  MintedTicket,
  MintTicketRequest,
  PublicItem,
  PurchaseStatus,
  RecoveryOrders,
  RecoveryRequest,
  RecoveryVerified,
  RecoveryVerify,
  TicketClaimCodeResponse,
  TicketRedeemResponse,
  TicketView,
} from '@hummingbird/contracts';
import { presentationView } from '@hummingbird/contracts';
import type {
  CreatorService,
  ReservationService,
} from '@hummingbird/providers/commerce';
import {
  canIssueClaim,
  recoveryCodeTtlMs,
  recoveryEmailRetentionMs,
  recoveryRequestLimitPerClient,
  recoveryRequestLimitPerEmail,
  recoverySessionTtlMs,
  recoveryVerifyLimitPerClient,
  recoveryVerifyLimitPerEmail,
  recoveryWindowMs,
  ticketExpired,
  ticketLifetimeMs,
  deriveOnSale,
  validatePurchaseSnapshot,
  type FulfillmentStatus,
  type OnSalePlan,
  type PaymentPath,
  type PaymentStatus,
  type ProjectConfig,
  type ProjectMode,
  type ProjectStage,
} from '@hummingbird/domain';
import { CommerceError } from '@hummingbird/domain/errors';
import type { LogWrite, RunLog } from '@hummingbird/observability';
import { noRunLog } from '@hummingbird/observability';

type CheckoutResult = CheckoutResponse & { purchase_handle: string };
type IssuedPurchaseHandle = { purchase_handle: string };
type PurchaseHandleRecord = {
  handleHash: string;
  nonceCiphertext: string;
  keyVersion: string;
};
type ClaimRedemptionWithHandle = ClaimRedemptionResponse & {
  purchase_handle?: string;
};
type TicketRedeemWithHandle = TicketRedeemResponse & {
  purchase_handle?: string;
};
type TicketClaimCodeWithHandle = TicketClaimCodeResponse & {
  purchase_handle?: string;
};

export type CommerceAudit = {
  actorType: 'buyer' | 'provider' | 'system' | 'operator' | 'creator_service';
  actorId: string;
  entityType:
    | 'order'
    | 'claim'
    | 'entitlement'
    | 'checkout_session'
    | 'reservation_attempt'
    | 'provider_event'
    | 'coupon'
    | 'coupon_redemption'
    | 'payment_proof'
    | 'ticket'
    | 'integration_link';
  entityId: string;
  action: string;
  before: object;
  after: object;
  payloadHash: string;
  idempotencyKeyHash: string;
  occurredAt: Date;
  /** The project a project-owned audit row belongs to. */
  projectId?: string | null;
  /** The buyer run this step belongs to; null when no run is known. */
  correlationId?: string | null;
};

export type PurchaseSnapshot = {
  sellableItemId: string;
  creatorId: string;
  projectId: string;
  slug: string;
  productRef: string;
  planVersionId: string;
  provider: 'stripe' | 'paddle' | 'paypal';
  creatorConnectionId: string;
  endpointUrl: string;
  priceMinor: number;
  currency: string;
  quota: number;
  quotaUnit: string;
  validitySeconds: number;
  metadata: object;
  providerPriceId?: string | null;
  checkoutNonceHash?: string;
  /** The creator's own checkout page; the handoff for every provider. */
  checkoutUrl?: string | null;
  /** Project mode copied at creation. */
  mode?: ProjectMode;
  paymentPath?: PaymentPath | null;
  /** Resolved live config handoff URL and params at creation. */
  handoffUrl?: string | null;
  handoffParams?: Record<string, string>;
  /** The built checkout handoff URL once the reservation is held. */
  handoffResult?: string | null;
  /** Per-mode service URL override at creation, if any. */
  serviceUrl?: string | null;
  /** The offer's service URL captured at sale time for buyer access. */
  offerServiceUrl?: string | null;
  originalPriceMinor?: number;
  discountMinor?: number;
  providerDiscountRef?: string | null;
  couponId?: string | null;
  couponCode?: string | null;
};

export type CheckoutRecord = {
  payloadHash: string;
  orderId: string;
  checkoutSessionId: string;
  snapshot: PurchaseSnapshot;
  purchaseHandleHash: string;
  purchaseHandleNonceCiphertext: string;
  purchaseHandleKeyVersion: string;
  providerIdempotencyKey: string;
  reservationAttemptKey: string;
  reservationId: string | null;
  reservationExpiresAt: Date | null;
  providerSessionId: string | null;
  providerCheckoutUrlCiphertext: string | null;
  providerCheckoutExpiresAt: Date | null;
  checkoutNonceCiphertext?: string | null;
  checkoutNonceHash?: string | null;
};

export type ReplacementReservation = {
  attemptKey: string;
  confirmationKey: string;
  state: 'pending' | 'reserved' | 'unavailable';
  reservationId: string | null;
  expiresAt: Date | null;
};

export type ConfirmationWork = {
  creatorId: string;
  orderId: string;
  creatorConnectionId: string;
  productRef: string;
  reservationId: string | null;
  confirmationKey: string | null;
  replacement: ReplacementReservation | null;
  /** The run id that opened the order, so the sweep joins the buyer's run. */
  runId?: string | null;
  mode?: ProjectMode;
  params?: Record<string, string>;
  serviceUrl?: string | null;
};

export type PublishedItem = {
  snapshot: PurchaseSnapshot;
  metadataExpiresAt: Date | null;
  providerPriceId?: string | null;
  checkoutUrl?: string | null;
  /** Display name for the buyer page; the project name is the fallback. */
  sellerName?: string;
  /** Operation names the plan meters, for the sample request block. */
  operations?: Record<string, number>;
  /** The creator's buyer-page layout and image slots. */
  presentation?: ItemPresentation;
  projectStage: ProjectStage;
  projectMode: ProjectMode;
  projectConfig: ProjectConfig;
  plan: OnSalePlan;
  offerStage: ProjectStage;
  offerServiceUrl: string | null;
};

export type ClaimRedemptionResult =
  | {
      status: 'redeemed';
      claimId?: string;
      orderId?: string;
      entitlementId: string;
      expiresAt: Date;
      serviceUrl?: string | null;
    }
  | { status: 'not_found' | 'already_redeemed' | 'locked' | 'rate_limited' };

export type RedemptionAudit = {
  actorId: string;
  payloadHash: string;
  idempotencyKeyHash: string;
  correlationId?: string | null;
};

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
};

export type EmailSender = {
  send(message: EmailMessage): Promise<void>;
};

export type RecoveryOrder = {
  orderId: string;
  itemSlug: string;
  purchasedAt: Date;
};

export type RecoveryChallengeResult =
  'ok' | 'missing' | 'invalid' | 'expired' | 'attempts_exceeded';

export type PaymentOrder = {
  orderId: string;
  creatorId: string;
  projectId: string;
  provider: PurchaseSnapshot['provider'];
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  amountMinor: number;
  currency: string;
  reservationId: string | null;
  creatorConnectionId: string;
  confirmationKey: string | null;
  providerSessionId: string | null;
  productRef: string;
  createdAt: Date;
  checkoutNonceHash?: string | null;
  mode?: ProjectMode;
};

/** The item facts a ticket mint resolves inside the creator's project. */
export type TicketItemRecord = {
  creatorId: string;
  projectId: string;
  projectStage: ProjectStage;
  projectMode: ProjectMode;
  projectConfig: ProjectConfig;
  plan: OnSalePlan;
  offerStage: ProjectStage;
  offerServiceUrl: string | null;
  sellableItemId: string;
  slug: string;
  productRef: string;
  planVersionId: string;
  planCurrent: boolean;
  provider: PurchaseSnapshot['provider'];
  creatorConnectionId: string | null;
  endpointUrl: string;
  priceMinor: number;
  currency: string;
  quota: number;
  quotaUnit: string;
  validitySeconds: number;
  displayMetadata: {
    name: string;
    description: string;
    image_url: string;
  } | null;
  publishedAt: Date | null;
};

/** The item facts an unredeemed claim code names, read from its order. */
export type ClaimPreviewRecord = {
  itemName: string;
  itemDescription: string;
  itemImageUrl: string;
  priceMinor: number;
  currency: string;
  quota: number;
  quotaUnit: string;
  validitySeconds: number;
  sellerName: string;
  endpointUrl: string;
  createdAt: Date;
};

export type TicketRecord = {
  id: string;
  creatorId: string;
  projectId: string;
  sellableItemId: string;
  orderId: string;
  tokenHash: string | null;
  tokenNonce: string | null;
  state: 'active' | 'spent' | 'expired';
  spendKind: 'redeem' | 'claim_code' | null;
  attestorId: string;
  amountMinor: number;
  currency: string;
  paymentCode: string | null;
  channel: string | null;
  reservationId: string;
  reservationExpiresAt: Date;
  createdAt: Date;
  expiresAt: Date;
  spentAt: Date | null;
  creatorConnectionId: string;
  productRef: string;
  confirmationKey: string | null;
  quota: number;
  quotaUnit: string;
  validitySeconds: number;
  itemName: string;
  itemDescription: string;
  itemImageUrl: string;
  sellerName: string;
  mode: ProjectMode;
  params: Record<string, string>;
  serviceUrl: string | null;
};

export type IntegrationLinkRecord = {
  id: string;
  creatorId: string;
  projectId: string;
  sellableItemId: string;
  createdAt: Date;
  revokedAt: Date | null;
};

export type TicketMintClaim =
  | { status: 'prior'; ticket: TicketRecord }
  | { status: 'claimed' }
  | { status: 'busy' };

export type TicketSpendResult =
  | {
      status: 'spent';
      entitlementId?: string;
      claimId?: string;
      expiresAt?: Date;
    }
  | { status: 'spent_elsewhere' | 'expired' };

export type CommerceStore = {
  findPublishedItem(linkId: string): Promise<PublishedItem | null>;
  saveItemMetadata(input: {
    creatorId: string;
    sellableItemId: string;
    productRef: string;
    metadata: { name: string; description: string; image_url: string };
    now: Date;
    expiresAt: Date;
  }): Promise<void>;
  findCheckout(input: {
    creatorId: string;
    sellableItemId: string;
    idempotencyKeyHash: string;
  }): Promise<CheckoutRecord | null>;
  beginCheckout(input: {
    snapshot: PurchaseSnapshot;
    idempotencyKeyHash: string;
    payloadHash: string;
    purchaseHandleHash: string;
    purchaseHandleNonceCiphertext: string;
    purchaseHandleKeyVersion: string;
    providerIdempotencyKey: string;
    reservationAttemptKey: string;
    recoveryEmail: { ciphertext: string; hash: string; deleteAt: Date } | null;
    couponCode?: string | null;
    checkoutNonceHash?: string;
    checkoutNonceCiphertext?: string;
    now: Date;
    audit: CommerceAudit;
  }): Promise<CheckoutRecord>;
  saveReservation(input: {
    record: CheckoutRecord;
    result:
      | { status: 'reserved'; reservationId: string; expiresAt: Date }
      | { status: 'unavailable' };
    now: Date;
    audit: CommerceAudit;
  }): Promise<void>;
  saveProviderCheckout(input: {
    record: CheckoutRecord;
    providerSessionId: string;
    checkoutUrlCiphertext: string;
    handoffResult?: string | null;
    expiresAt: Date;
    now: Date;
    audit: CommerceAudit;
  }): Promise<void>;
  getOrderForPayment(orderId: string): Promise<PaymentOrder | null>;
  /**
   * The creator's own paid notice. The store checks the key hash, tenant,
   * state, and time window, and writes the paid transition with the actual
   * amount and currency the notice reports.
   */
  recordPaidNotice?(input: {
    /** The tenant taken from the caller's credential, never the payload. */
    creatorId: string;
    order: PaymentOrder;
    actorId: string;
    source: 'service' | 'dashboard';
    checkoutKey?: string | undefined;
    amountMinor: number;
    currency: string;
    now: Date;
    audit: CommerceAudit;
  }): Promise<
    | { outcome: 'paid' | 'duplicate'; confirmationKey: string }
    | {
        outcome: 'refused';
        reason: 'key' | 'late' | 'state' | 'tenant';
      }
  >;
  quoteCoupon?(input: {
    creatorId: string;
    sellableItemId: string;
    planVersionId: string;
    currency: string;
    priceMinor: number;
    code: string;
    now: Date;
  }): Promise<{ discountMinor: number; finalPriceMinor: number } | null>;
  releaseExpiredCoupons?(now: Date): Promise<number>;
  releaseCoupon?(orderId: string, now: Date): Promise<void>;
  startReplacementReservation(input: {
    creatorId: string;
    orderId: string;
    now: Date;
    attemptKey: string;
    confirmationKey: string;
    audit: CommerceAudit;
  }): Promise<ReplacementReservation>;
  saveReplacementReservation(input: {
    creatorId: string;
    orderId: string;
    now: Date;
    attemptKey: string;
    confirmationKey: string;
    result: { status: 'reserved'; reservationId: string; expiresAt: Date };
    audit: CommerceAudit;
  }): Promise<ReplacementReservation>;
  markReplacementUnavailable(input: {
    creatorId: string;
    orderId: string;
    now: Date;
    attemptKey: string;
    confirmationKey: string;
    audit: CommerceAudit;
  }): Promise<void>;
  setResolutionRequired(input: {
    creatorId: string;
    orderId: string;
    now: Date;
    reason: string;
    audit: CommerceAudit;
  }): Promise<void>;
  completeFulfillment(input: {
    creatorId: string;
    orderId: string;
    reservationId: string;
    confirmationKey: string;
    codeHash: string;
    codeCiphertext: string;
    now: Date;
    audit: CommerceAudit;
  }): Promise<{ claimId: string }>;
  claimDueConfirmations(now: Date, limit: number): Promise<ConfirmationWork[]>;
  recordConfirmationFailure(input: {
    creatorId: string;
    orderId: string;
    now: Date;
    error: string;
  }): Promise<{ alert: boolean; creatorId: string }>;
  claimDueAlerts(now: Date, limit: number): Promise<CommerceAlert[]>;
  markAlertDelivered(alert: CommerceAlert & { now: Date }): Promise<void>;
  recordAlertFailure(alert: CommerceAlert & { error: string }): Promise<void>;
  redeemClaim(input: {
    codeHash: string;
    clientHash: string;
    accessSecretHash: string;
    accessSecretCiphertext: string;
    now: Date;
    audit: RedemptionAudit;
  }): Promise<ClaimRedemptionResult>;
  findClaimPreview?(input: {
    codeHash: string;
  }): Promise<ClaimPreviewRecord | null>;
  findRecoverableOrders(input: {
    emailHash: string;
    since: Date;
    now: Date;
  }): Promise<RecoveryOrder[]>;
  countRecoveryAttempts(input: {
    clientHash: string;
    emailHash: string;
    kind: 'request' | 'verify';
    since: Date;
  }): Promise<{ byClient: number; byEmail: number }>;
  recordRecoveryAttempt(input: {
    clientHash: string;
    emailHash: string;
    kind: 'request' | 'verify';
    outcome: string;
    now: Date;
  }): Promise<void>;
  createRecoveryChallenge(input: {
    emailHash: string;
    codeHash: string;
    clientHash: string;
    expiresAt: Date;
    now: Date;
  }): Promise<void>;
  consumeRecoveryChallenge(input: {
    emailHash: string;
    codeHash: string;
    clientHash: string;
    now: Date;
    session: {
      tokenHash: string;
      orderIds: string[];
      expiresAt: Date;
    };
  }): Promise<RecoveryChallengeResult>;
  findRecoverySession(input: {
    tokenHash: string;
    now: Date;
  }): Promise<{ emailHash: string; orderIds: string[] } | null>;
  getRecoveryOrders(input: {
    orderIds: string[];
    now: Date;
  }): Promise<RecoveryOrder[]>;
  issueReplacementHandle(input: {
    orderId: string;
    handleHash: string;
    nonceCiphertext: string;
    keyVersion: string;
    expiresAt: Date;
    now: Date;
    audit: CommerceAudit;
  }): Promise<'ok' | 'not_found' | 'claim_not_redeemable'>;
  /**
   * Ensure an order has a usable handle for the browser reminder. An unexpired
   * handle is kept and extended; a missing or expired one is created or
   * replaced. Returns the handle that is now stored.
   */
  ensurePurchaseHandle?(input: {
    orderId: string;
    handleHash: string;
    nonceCiphertext: string;
    keyVersion: string;
    expiresAt: Date;
    now: Date;
  }): Promise<PurchaseHandleRecord | null>;
  issueSupportHandle(input: {
    orderId: string;
    actorId: string;
    reason: string;
    handleHash: string;
    nonceCiphertext: string;
    keyVersion: string;
    expiresAt: Date;
    now: Date;
  }): Promise<
    'ok' | 'not_found' | 'payment_not_confirmed' | 'claim_not_redeemable'
  >;
  purgeRecoveryData(now: Date): Promise<void>;
  getRecoveryEmail(creatorId: string, orderId: string): Promise<string | null>;
  markClaimDelivered(
    creatorId: string,
    orderId: string,
    now: Date,
  ): Promise<void>;
  getPurchaseStatus(
    handleHash: string,
    now: Date,
  ): Promise<{
    orderId: string;
    paymentStatus: PaymentStatus;
    fulfillmentStatus: FulfillmentStatus;
    claimCodeCiphertext: string | null;
    snapshot: PurchaseSnapshot;
    createdAt: Date;
    redeemedAt: Date | null;
    serviceUrl: string | null;
    entitlement: {
      expiresAt: Date;
      revokedAt: Date | null;
      accessSecretCiphertext: string | null;
    } | null;
  } | null>;
  findTicketItem?(input: {
    creatorId: string;
    projectId: string;
    sellableItemId: string;
  }): Promise<TicketItemRecord | null>;
  createTicket?(input: {
    item: TicketItemRecord;
    idempotencyKeyHash: string;
    tokenHash: string;
    tokenNonce: string;
    amountMinor: number;
    paymentCode: string | null;
    channel: string | null;
    attestorId: string;
    reservationId: string;
    reservationExpiresAt: Date;
    confirmationKey: string;
    now: Date;
    expiresAt: Date;
    audit: CommerceAudit;
  }): Promise<TicketRecord>;
  findTicketByMintKey?(input: {
    creatorId: string;
    idempotencyKeyHash: string;
  }): Promise<TicketRecord | null>;
  /**
   * Claim a mint's idempotency key in a short transaction. Returns the ticket
   * when one already exists for it, `busy` when another mint holds the claim,
   * and `claimed` when this caller now owns the mint. A claim whose lease has
   * expired can be taken over.
   */
  claimTicketMint?(input: {
    creatorId: string;
    idempotencyKeyHash: string;
    now: Date;
    leaseUntil: Date;
  }): Promise<TicketMintClaim>;
  /** Drop a claim this caller owns, so a failed mint can be retried at once. */
  releaseTicketMint?(input: {
    creatorId: string;
    idempotencyKeyHash: string;
    leaseUntil: Date;
  }): Promise<void>;
  /** Expire due unspent tickets; returns how many were expired. */
  expireTickets?(input: { now: Date; limit: number }): Promise<number>;
  findTicketByTokenHash?(tokenHash: string): Promise<TicketRecord | null>;
  expireTicket?(input: {
    ticketId: string;
    creatorId: string;
    projectId: string;
    now: Date;
  }): Promise<void>;
  spendTicket?(input: {
    ticketId: string;
    kind: 'redeem' | 'claim_code';
    now: Date;
    reservationId: string;
    reservationExpiresAt: Date;
    confirmationKey: string;
    accessSecretHash?: string;
    accessSecretCiphertext?: string;
    codeHash?: string;
    codeCiphertext?: string;
    audit: CommerceAudit;
  }): Promise<TicketSpendResult>;
  /** The stored ciphertext of a claim issued for one order. */
  findClaimCodeByOrder?(
    creatorId: string,
    orderId: string,
  ): Promise<{ id: string; ciphertext: string } | null>;
  createIntegrationLink?(input: {
    id: string;
    creatorId: string;
    projectId: string;
    sellableItemId: string;
    tokenHash: string;
    now: Date;
    audit: CommerceAudit;
  }): Promise<IntegrationLinkRecord>;
  listIntegrationLinks?(input: {
    creatorId: string;
    projectId: string;
    sellableItemId: string;
  }): Promise<IntegrationLinkRecord[]>;
  revokeIntegrationLink?(input: {
    creatorId: string;
    projectId: string;
    linkId: string;
    now: Date;
    audit: CommerceAudit;
  }): Promise<IntegrationLinkRecord | null>;
  findIntegrationLinkByTokenHash?(
    tokenHash: string,
  ): Promise<IntegrationLinkRecord | null>;
};

export type PurchaseHandleSigner = {
  keyVersion: string;
  sign(nonce: string, keyVersion?: string): { raw: string; hash: string };
};

export type CommerceEncryption = {
  encrypt(value: string): string;
  decrypt(value: string): string;
  keyedHash(value: string): string;
  /** Derive the one-time ticket token from its persisted nonce. */
  deriveTicketToken(nonce: string): string;
};

export function createAesGcmEncryption(keyHex: string): CommerceEncryption {
  const key = Buffer.from(keyHex, 'hex');
  if (key.length !== 32)
    throw new Error('COMMERCE_ENCRYPTION_KEY must be 32-byte hex');
  const emailHashKey = Buffer.from(
    hkdfSync('sha256', key, new Uint8Array(0), 'flea-market/email-hash', 32),
  );
  const ticketTokenKey = Buffer.from(
    hkdfSync('sha256', key, new Uint8Array(0), 'flea-market/ticket-token', 32),
  );
  return {
    encrypt(value) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const ciphertext = Buffer.concat([
        cipher.update(value, 'utf8'),
        cipher.final(),
      ]);
      return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString(
        'base64url',
      );
    },
    decrypt(value) {
      const bytes = Buffer.from(value, 'base64url');
      if (bytes.length < 28) throw new Error('invalid ciphertext');
      const decipher = createDecipheriv(
        'aes-256-gcm',
        key,
        bytes.subarray(0, 12),
      );
      decipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([
        decipher.update(bytes.subarray(28)),
        decipher.final(),
      ]).toString('utf8');
    },
    keyedHash(value) {
      return createHmac('sha256', emailHashKey).update(value).digest('hex');
    },
    deriveTicketToken(nonce) {
      return createHmac('sha256', ticketTokenKey)
        .update(nonce)
        .digest('base64url');
    },
  };
}

export function createPurchaseHandleSigner(
  keyVersion: string,
  keyHex: string,
  previousKeys: Record<string, string> = {},
): PurchaseHandleSigner {
  const keys = new Map<string, Buffer>();
  for (const [version, hex] of Object.entries({
    ...previousKeys,
    [keyVersion]: keyHex,
  })) {
    const key = Buffer.from(hex, 'hex');
    if (key.length < 32)
      throw new Error(
        `purchase handle key ${version} must be at least 32-byte hex`,
      );
    keys.set(version, key);
  }
  return {
    keyVersion,
    sign(nonce, version = keyVersion) {
      const key = keys.get(version);
      if (!key)
        throw new Error(`purchase handle key ${version} is unavailable`);
      const raw = `${version}.${nonce}.${createHmac('sha256', key)
        .update(`${version}.${nonce}`)
        .digest('base64url')}`;
      return { raw, hash: createHash('sha256').update(raw).digest('hex') };
    },
  };
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

// The use code is a query parameter on the creator's service URL, so the
// creator's server receives it on the buyer request and can validate it.
function useLink(serviceUrl: string, secret: string): string {
  const url = new URL(serviceUrl);
  url.searchParams.set('hb_use', secret);
  return url.toString();
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function sixDigitCode(random: () => string): string {
  const digest = sha256(random());
  return (Number.parseInt(digest.slice(0, 12), 16) % 1_000_000)
    .toString()
    .padStart(6, '0');
}

const purchaseHandleTtlMs = 30 * 24 * 60 * 60_000;

/**
 * A mint claims its idempotency key for at most this long. The creator call
 * times out after five seconds, so a live owner always finishes inside it; a
 * claim left by a crashed owner can be taken over after it.
 */
const ticketMintLeaseMs = 30_000;
/** How long a concurrent repeat waits for the mint that owns its key. */
const ticketMintWaitMs = 15_000;
const ticketMintPollMs = 20;

function audit(
  actorType: CommerceAudit['actorType'],
  actorId: string,
  entityType: CommerceAudit['entityType'],
  entityId: string,
  action: string,
  before: object,
  after: object,
  payloadHash: string,
  idempotencyKeyHash: string,
  occurredAt: Date,
): CommerceAudit {
  return {
    actorType,
    actorId,
    entityType,
    entityId,
    action,
    before,
    after,
    payloadHash,
    idempotencyKeyHash,
    occurredAt,
  };
}

function withRun(row: CommerceAudit, run: RunLog): CommerceAudit {
  return run.runId ? { ...row, correlationId: run.runId } : row;
}

/** Only a real run id is sent to the creator service. */
function runField(run: RunLog): { runId?: string } {
  return run.runId ? { runId: run.runId } : {};
}

export type CommerceAlert = {
  type:
    | 'confirmation_pending'
    | 'replacement_unavailable'
    | 'resolution_required'
    | 'payment_amount_mismatch';
  creatorId: string;
  orderId: string;
};

export type CommerceLog = {
  warn(context: LogWrite, message: string): void;
};

export type CommerceDependencies = {
  store: CommerceStore;
  creator: CreatorService;
  handles: PurchaseHandleSigner;
  encryption: CommerceEncryption;
  email: EmailSender;
  alert?: ((event: CommerceAlert) => Promise<void>) | undefined;
  log?: CommerceLog | undefined;
  /** A run log for work that has no inbound request, such as the retry sweep. */
  runFor?: ((runId: string) => RunLog) | undefined;
  now?: (() => Date) | undefined;
  random?: (() => string) | undefined;
  /** The public page a minted ticket link points at. */
  ticketBaseUrl?: string | undefined;
  /** The platform origin the creator's checkout page posts its paid notice to. */
  platformBaseUrl?: string | undefined;
};

export function createCommerceUseCases({
  store,
  creator,
  handles,
  encryption,
  email,
  alert = async () => {},
  log = { warn: () => undefined },
  runFor = () => noRunLog,
  now = () => new Date(),
  random = () => randomBytes(32).toString('base64url'),
  ticketBaseUrl,
  platformBaseUrl,
}: CommerceDependencies) {
  function saleResult(input: {
    projectStage: ProjectStage;
    projectMode: ProjectMode;
    projectConfig: ProjectConfig;
    plan?: OnSalePlan;
    offerStage?: ProjectStage;
  }) {
    return deriveOnSale({
      project: {
        stage: input.projectStage,
        mode: input.projectMode,
        config: input.projectConfig,
      },
      ...(input.plan ? { plan: input.plan } : {}),
      ...(input.offerStage ? { offer: { stage: input.offerStage } } : {}),
    });
  }

  function refuseOnSale(result: ReturnType<typeof deriveOnSale>): void {
    if (!result.on_sale)
      throw new CommerceError(
        result.reason_code,
        result.reason,
        result.fix_url,
      );
  }

  function modeContext(
    config: ProjectConfig,
    mode: ProjectMode,
  ): {
    mode: ProjectMode;
    params: Record<string, string>;
    serviceUrl: string | null;
  } {
    const active = config[mode];
    return {
      mode,
      params: active.params,
      serviceUrl: active.service_url,
    };
  }

  function snapshotContext(snapshot: PurchaseSnapshot): {
    mode: ProjectMode;
    params: Record<string, string>;
    serviceUrl: string | null;
  } {
    return {
      mode: snapshot.mode ?? 'live',
      params: snapshot.handoffParams ?? {},
      serviceUrl: snapshot.serviceUrl ?? null,
    };
  }

  function workContext(work: ConfirmationWork): {
    mode: ProjectMode;
    params: Record<string, string>;
    serviceUrl: string | null;
  } {
    return {
      mode: work.mode ?? 'live',
      params: work.params ?? {},
      serviceUrl: work.serviceUrl ?? null,
    };
  }

  async function deliverClaim(work: ConfirmationWork, code: string) {
    try {
      const ciphertext = await store.getRecoveryEmail(
        work.creatorId,
        work.orderId,
      );
      if (!ciphertext) return;
      const address = encryption.decrypt(ciphertext);
      let delivered = false;
      for (let attempt = 0; attempt < 3 && !delivered; attempt += 1) {
        try {
          await email.send({
            to: address,
            subject: 'Your claim code',
            text: `Your claim code is ${code}. Keep it safe; the platform cannot show it again after it is redeemed.\n`,
          });
          delivered = true;
        } catch {
          // The claim stays available on the purchase status page.
        }
      }
      if (delivered)
        await store.markClaimDelivered(work.creatorId, work.orderId, now());
    } catch {
      // Delivery is best-effort and never changes fulfillment state.
    }
  }

  async function recordConfirmationFailure(
    work: ConfirmationWork,
    error: string,
  ) {
    await store.recordConfirmationFailure({
      creatorId: work.creatorId,
      orderId: work.orderId,
      now: now(),
      error,
    });
  }

  async function startReplacement(work: ConfirmationWork, run: RunLog) {
    if (work.replacement) return work.replacement;
    const at = now();
    return store.startReplacementReservation({
      creatorId: work.creatorId,
      orderId: work.orderId,
      now: at,
      attemptKey: random(),
      confirmationKey: `confirm:${work.orderId}:replacement:${random()}`,
      audit: withRun(
        audit(
          'system',
          'creator-reservation',
          'reservation_attempt',
          work.orderId,
          'replacement_reservation_started',
          { reservationId: work.reservationId },
          { state: 'pending' },
          sha256(work.orderId),
          sha256(`replacement:${work.orderId}`),
          at,
        ),
        run,
      ),
    });
  }

  async function requireResolution(
    work: ConfirmationWork,
    reason: string,
    run: RunLog,
  ) {
    await store.setResolutionRequired({
      creatorId: work.creatorId,
      orderId: work.orderId,
      now: now(),
      reason,
      audit: withRun(
        audit(
          'system',
          'creator-confirmation',
          'order',
          work.orderId,
          'resolution_required',
          { fulfillmentStatus: 'pending_confirmation' },
          { fulfillmentStatus: 'resolution_required', reason },
          sha256(work.orderId),
          sha256(`resolution:${work.orderId}`),
          now(),
        ),
        run,
      ),
    });
  }

  async function markUnavailable(
    work: ConfirmationWork,
    replacement: ReplacementReservation,
    at: Date,
    run: RunLog,
  ) {
    await store.markReplacementUnavailable({
      creatorId: work.creatorId,
      orderId: work.orderId,
      now: at,
      attemptKey: replacement.attemptKey,
      confirmationKey: replacement.confirmationKey,
      audit: withRun(
        audit(
          'system',
          'creator-confirmation',
          'order',
          work.orderId,
          'resolution_required',
          { fulfillmentStatus: 'pending_confirmation' },
          {
            fulfillmentStatus: 'resolution_required',
            reason: 'replacement reservation unavailable',
          },
          sha256(work.orderId),
          sha256(replacement.attemptKey),
          at,
        ),
        run,
      ),
    });
  }

  async function reserveReplacement(
    work: ConfirmationWork,
    replacement: ReplacementReservation,
    run: RunLog,
  ) {
    if (replacement.state === 'unavailable') {
      await markUnavailable(work, replacement, now(), run);
      return false;
    }
    if (replacement.state === 'pending') {
      let result: Awaited<ReturnType<ReservationService['reserve']>>;
      try {
        result = await creator.reserve({
          connectionId: work.creatorConnectionId,
          productRef: work.productRef,
          attemptKey: replacement.attemptKey,
          ...workContext(work),
          ...runField(run),
        });
      } catch (error) {
        await recordConfirmationFailure(
          work,
          error instanceof Error
            ? error.message
            : 'replacement reservation failed',
        );
        return false;
      }
      const at = now();
      if (result.status === 'unavailable') {
        await markUnavailable(work, replacement, at, run);
        return false;
      }
      replacement = await store.saveReplacementReservation({
        creatorId: work.creatorId,
        orderId: work.orderId,
        now: at,
        attemptKey: replacement.attemptKey,
        confirmationKey: replacement.confirmationKey,
        result,
        audit: withRun(
          audit(
            'system',
            'creator-reservation',
            'reservation_attempt',
            work.orderId,
            'replacement_reservation_created',
            { state: 'pending' },
            { state: 'reserved', reservationId: result.reservationId },
            sha256(work.orderId),
            sha256(replacement.attemptKey),
            at,
          ),
          run,
        ),
      });
    }
    if (!replacement.reservationId) {
      await recordConfirmationFailure(
        work,
        'replacement reservation data missing',
      );
      return false;
    }
    return tryConfirm(
      {
        ...work,
        reservationId: replacement.reservationId,
        confirmationKey: replacement.confirmationKey,
        replacement,
      },
      sha256(work.orderId),
      sha256(replacement.attemptKey),
      run,
    );
  }

  async function tryConfirm(
    work: ConfirmationWork,
    payloadHash: string,
    keyHash: string,
    run: RunLog,
  ): Promise<boolean> {
    if (!work.replacement && (!work.reservationId || !work.confirmationKey)) {
      await recordConfirmationFailure(
        work,
        'reservation confirmation data missing',
      );
      return false;
    }
    if (
      work.replacement?.state === 'pending' ||
      work.replacement?.state === 'unavailable'
    )
      return reserveReplacement(work, work.replacement, run);

    const reservationId = work.replacement?.reservationId ?? work.reservationId;
    const confirmationKey =
      work.replacement?.confirmationKey ?? work.confirmationKey;
    if (!reservationId || !confirmationKey) {
      await recordConfirmationFailure(
        work,
        'reservation confirmation data missing',
      );
      return false;
    }
    let result: Awaited<ReturnType<ReservationService['confirm']>>;
    try {
      result = await creator.confirm({
        connectionId: work.creatorConnectionId,
        reservationId,
        confirmationKey,
        ...workContext(work),
        ...runField(run),
      });
    } catch (error) {
      await recordConfirmationFailure(
        work,
        error instanceof Error ? error.message : 'confirmation failed',
      );
      return false;
    }
    if (result === 'expired' || result === 'unknown') {
      if (work.replacement) {
        await requireResolution(
          work,
          `replacement confirmation ${result}`,
          run,
        );
        return false;
      }
      const replacement = await startReplacement(work, run);
      return reserveReplacement(work, replacement, run);
    }
    const code = random();
    const fulfilled = await store.completeFulfillment({
      creatorId: work.creatorId,
      orderId: work.orderId,
      reservationId,
      confirmationKey,
      codeHash: sha256(code),
      codeCiphertext: encryption.encrypt(code),
      now: now(),
      audit: withRun(
        audit(
          'system',
          'creator-confirmation',
          'order',
          work.orderId,
          'reservation_consumed',
          { fulfillmentStatus: 'pending_confirmation' },
          { fulfillmentStatus: 'fulfilled' },
          payloadHash,
          keyHash,
          now(),
        ),
        run,
      ),
    });
    run.event('claim.issued', {
      order_id: work.orderId,
      claim_id: fulfilled.claimId,
    });
    await deliverClaim(work, code);
    return true;
  }

  async function quoteCoupon(
    request: { sellable_item_link_id: string; code: string },
    run: RunLog = noRunLog,
  ) {
    const published = await store.findPublishedItem(
      request.sellable_item_link_id,
    );
    if (!published || !store.quoteCoupon) return { valid: false as const };
    const quoted = await store.quoteCoupon({
      creatorId: published.snapshot.creatorId,
      sellableItemId: published.snapshot.sellableItemId,
      planVersionId: published.snapshot.planVersionId,
      currency: published.snapshot.currency,
      priceMinor: published.snapshot.priceMinor,
      code: request.code,
      now: now(),
    });
    if (!quoted) {
      run.event('checkout.coupon', { outcome: 'invalid' });
      return { valid: false as const };
    }
    return {
      valid: true as const,
      discount_minor: quoted.discountMinor,
      final_price_minor: quoted.finalPriceMinor,
    };
  }

  async function retryConfirmations(limit = 50): Promise<number> {
    const work = await store.claimDueConfirmations(now(), limit);
    let completed = 0;
    for (const item of work) {
      if (
        await tryConfirm(
          item,
          sha256(item.orderId),
          sha256(`confirm:${item.orderId}`),
          runFor(item.runId ?? `sweep-${item.orderId}-${now().getTime()}`),
        )
      )
        completed += 1;
    }
    return completed;
  }

  async function deliverAlerts(limit = 50): Promise<number> {
    const due = await store.claimDueAlerts(now(), limit);
    let delivered = 0;
    for (const item of due) {
      try {
        await alert(item);
        await store.markAlertDelivered({ ...item, now: now() });
        delivered += 1;
      } catch (error) {
        await store.recordAlertFailure({
          ...item,
          error: error instanceof Error ? error.message : 'alert failed',
        });
      }
    }
    return delivered;
  }

  const metadataTtlMs = 5 * 60_000;

  type DisplayMetadata = {
    name: string;
    description: string;
    image_url: string;
  };

  // A published item always carries display metadata from publish (the publish
  // path refuses to store an item without a fetched name), so this check only
  // rejects a row that somehow has none. It keeps the 503 for the case where
  // nothing at all is known, which the findPublishedItem query makes
  // practically unreachable.
  function knownMetadata(value: object): DisplayMetadata | null {
    const candidate = value as Partial<DisplayMetadata>;
    if (typeof candidate.name !== 'string' || candidate.name.length === 0)
      return null;
    return {
      name: candidate.name,
      description:
        typeof candidate.description === 'string' ? candidate.description : '',
      image_url:
        typeof candidate.image_url === 'string' ? candidate.image_url : '',
    };
  }

  async function itemMetadata(
    item: PublishedItem,
    run: RunLog,
  ): Promise<DisplayMetadata> {
    if (
      item.metadataExpiresAt !== null &&
      item.metadataExpiresAt.getTime() > now().getTime()
    )
      return item.snapshot.metadata as DisplayMetadata;
    let metadata: DisplayMetadata;
    try {
      const fetched = await creator.fetchMetadata({
        connectionId: item.snapshot.creatorConnectionId,
        productRef: item.snapshot.productRef,
        ...snapshotContext(item.snapshot),
        ...runField(run),
      });
      metadata = {
        name: fetched.name,
        description: fetched.description,
        image_url: fetched.image_url,
      };
    } catch (error) {
      const known = knownMetadata(item.snapshot.metadata);
      if (known) {
        // A failed refresh must not hide a published item: the buyer keeps the
        // metadata already loaded from metadata_cache or display_metadata.
        log.warn(
          {
            event: 'metadata.refresh.failed',
            slug: item.snapshot.slug,
            product_ref: item.snapshot.productRef,
            cause: error instanceof Error ? error.message : 'unknown error',
          },
          'creator metadata refresh failed; serving cached metadata',
        );
        return known;
      }
      throw new CommerceError('unavailable', 'item metadata unavailable');
    }
    const at = now();
    await store.saveItemMetadata({
      creatorId: item.snapshot.creatorId,
      sellableItemId: item.snapshot.sellableItemId,
      productRef: item.snapshot.productRef,
      metadata,
      now: at,
      expiresAt: new Date(at.getTime() + metadataTtlMs),
    });
    return metadata;
  }

  async function freshSnapshot(
    item: PublishedItem,
    run: RunLog,
  ): Promise<PurchaseSnapshot> {
    return { ...item.snapshot, metadata: await itemMetadata(item, run) };
  }

  async function getPublicItem(
    linkId: string,
    run: RunLog = noRunLog,
  ): Promise<PublicItem | null> {
    const published = await store.findPublishedItem(linkId);
    if (!published) return null;
    const snapshot = await freshSnapshot(published, run);
    const metadata = snapshot.metadata as {
      name: string;
      description: string;
      image_url: string;
    };
    const onSale = saleResult(published);
    return {
      slug: snapshot.slug,
      name: metadata.name,
      description: metadata.description,
      image_url: metadata.image_url,
      presentation: published.presentation ?? presentationView({}),
      price_minor: snapshot.priceMinor,
      currency: snapshot.currency,
      quota: snapshot.quota,
      quota_unit: snapshot.quotaUnit,
      validity_seconds: snapshot.validitySeconds,
      provider: snapshot.provider,
      endpoint_url: snapshot.endpointUrl,
      seller_name: published.sellerName ?? 'the seller',
      operations: published.operations ?? {},
      purchasable:
        onSale.on_sale &&
        published.projectConfig.live.payment_path === 'provider_checkout' &&
        published.providerPriceId !== null,
      on_sale: onSale,
    };
  }

  function ticketStore(): Required<
    Pick<
      CommerceStore,
      | 'findTicketItem'
      | 'createTicket'
      | 'findTicketByMintKey'
      | 'claimTicketMint'
      | 'releaseTicketMint'
      | 'findTicketByTokenHash'
      | 'expireTicket'
      | 'spendTicket'
      | 'findClaimCodeByOrder'
    >
  > {
    if (
      !store.findTicketItem ||
      !store.createTicket ||
      !store.findTicketByMintKey ||
      !store.claimTicketMint ||
      !store.releaseTicketMint ||
      !store.findTicketByTokenHash ||
      !store.expireTicket ||
      !store.spendTicket ||
      !store.findClaimCodeByOrder
    )
      throw new CommerceError('misconfigured', 'ticket store is unavailable');
    return store as Required<
      Pick<
        CommerceStore,
        | 'findTicketItem'
        | 'createTicket'
        | 'findTicketByMintKey'
        | 'claimTicketMint'
        | 'releaseTicketMint'
        | 'findTicketByTokenHash'
        | 'expireTicket'
        | 'spendTicket'
        | 'findClaimCodeByOrder'
      >
    >;
  }

  function ticketBase(): string {
    const base = ticketBaseUrl?.replace(/\/+$/, '');
    if (!base)
      throw new CommerceError('misconfigured', 'ticket link base is missing');
    return base;
  }

  function ticketLink(token: string): string {
    return `${ticketBase()}/ticket/${encodeURIComponent(token)}`;
  }

  function integrationStore(): Required<
    Pick<
      CommerceStore,
      | 'findTicketItem'
      | 'createIntegrationLink'
      | 'listIntegrationLinks'
      | 'revokeIntegrationLink'
      | 'findIntegrationLinkByTokenHash'
    >
  > {
    if (
      !store.findTicketItem ||
      !store.createIntegrationLink ||
      !store.listIntegrationLinks ||
      !store.revokeIntegrationLink ||
      !store.findIntegrationLinkByTokenHash
    )
      throw new CommerceError(
        'misconfigured',
        'integration store is unavailable',
      );
    return store as Required<
      Pick<
        CommerceStore,
        | 'findTicketItem'
        | 'createIntegrationLink'
        | 'listIntegrationLinks'
        | 'revokeIntegrationLink'
        | 'findIntegrationLinkByTokenHash'
      >
    >;
  }

  function integrationBase(): string {
    const base = (platformBaseUrl ?? ticketBaseUrl)?.replace(/\/+$/, '');
    if (!base)
      throw new CommerceError(
        'misconfigured',
        'integration link base is missing',
      );
    return base;
  }

  function integrationLink(token: string): string {
    return `${integrationBase()}/v1/public/integrations/${encodeURIComponent(token)}/claim-code`;
  }

  function mintedTicket(ticket: TicketRecord): MintedTicket {
    if (ticket.state !== 'active' || !ticket.tokenNonce)
      throw new CommerceError('conflict', 'ticket link is no longer available');
    return {
      ticket_id: ticket.id,
      order_id: ticket.orderId,
      link: ticketLink(encryption.deriveTicketToken(ticket.tokenNonce)),
      state: 'active',
      amount_minor: ticket.amountMinor,
      currency: ticket.currency,
      payment_code: ticket.paymentCode,
      channel: ticket.channel,
      expires_at: ticket.expiresAt.toISOString(),
    };
  }

  function knownDisplayMetadata(
    metadata: TicketItemRecord['displayMetadata'],
  ): metadata is NonNullable<TicketItemRecord['displayMetadata']> {
    return (
      metadata !== null &&
      typeof metadata.name === 'string' &&
      metadata.name.length > 0 &&
      typeof metadata.image_url === 'string' &&
      metadata.image_url.length > 0
    );
  }

  /** Every spend refusal is the same answer, whatever the reason was. */
  function ticketRefused(): CommerceError {
    return new CommerceError('not_found', 'ticket not found');
  }

  async function confirmTicketReservation(
    ticket: TicketRecord,
    run: RunLog,
  ): Promise<{
    reservationId: string;
    reservationExpiresAt: Date;
    confirmationKey: string;
  } | null> {
    const confirmationKey =
      ticket.confirmationKey ?? `confirm:${ticket.orderId}`;
    let consumed = false;
    try {
      const answer = await creator.confirm({
        connectionId: ticket.creatorConnectionId,
        reservationId: ticket.reservationId,
        confirmationKey,
        mode: ticket.mode,
        params: ticket.params,
        serviceUrl: ticket.serviceUrl,
        ...runField(run),
      });
      consumed = answer === 'consumed';
    } catch {
      consumed = false;
    }
    if (consumed)
      return {
        reservationId: ticket.reservationId,
        reservationExpiresAt: ticket.reservationExpiresAt,
        confirmationKey,
      };

    // The original reservation is gone. One replacement is allowed, and the
    // ticket stays unspent if it fails.
    try {
      const replacement = await creator.reserve({
        connectionId: ticket.creatorConnectionId,
        productRef: ticket.productRef,
        attemptKey: random(),
        mode: ticket.mode,
        params: ticket.params,
        serviceUrl: ticket.serviceUrl,
        ...runField(run),
      });
      if (replacement.status !== 'reserved') return null;
      const replacementKey = `confirm:${ticket.orderId}:replacement:${random()}`;
      const answer = await creator.confirm({
        connectionId: ticket.creatorConnectionId,
        reservationId: replacement.reservationId,
        confirmationKey: replacementKey,
        mode: ticket.mode,
        params: ticket.params,
        serviceUrl: ticket.serviceUrl,
        ...runField(run),
      });
      if (answer !== 'consumed') return null;
      return {
        reservationId: replacement.reservationId,
        reservationExpiresAt: replacement.expiresAt,
        confirmationKey: replacementKey,
      };
    } catch {
      return null;
    }
  }

  async function ensurePurchaseHandleForOrder(
    orderId: string | undefined,
  ): Promise<string | null> {
    if (!orderId || !store.ensurePurchaseHandle) return null;
    try {
      const at = now();
      const nonce = random();
      const candidate = handles.sign(nonce);
      const effective = await store.ensurePurchaseHandle({
        orderId,
        handleHash: candidate.hash,
        nonceCiphertext: encryption.encrypt(nonce),
        keyVersion: handles.keyVersion,
        expiresAt: new Date(at.getTime() + purchaseHandleTtlMs),
        now: at,
      });
      if (!effective) return null;
      const effectiveNonce = encryption.decrypt(effective.nonceCiphertext);
      const signed = handles.sign(effectiveNonce, effective.keyVersion);
      if (signed.hash !== effective.handleHash) {
        log.warn(
          {
            event: 'purchase_handle.ensure.mismatch',
            order_id: orderId,
            msg: 'stored purchase handle did not match its digest',
          },
          'purchase handle was not added for this order',
        );
        return null;
      }
      return signed.raw;
    } catch (error) {
      log.warn(
        {
          event: 'purchase_handle.ensure.failed',
          order_id: orderId,
          cause: error instanceof Error ? error.message : 'unknown error',
        },
        'purchase handle was not added for this order',
      );
      return null;
    }
  }

  async function spendTicketLink(
    token: string,
    kind: 'redeem' | 'claim_code',
    clientId: string,
    run: RunLog,
    withPurchaseHandle = false,
  ): Promise<
    (TicketRedeemResponse | TicketClaimCodeResponse) & {
      purchase_handle?: string;
    }
  > {
    const tickets = ticketStore();
    const tokenHash = sha256(token);
    const found = await tickets.findTicketByTokenHash(tokenHash);
    if (!found || found.state !== 'active') throw ticketRefused();
    if (ticketExpired(found.expiresAt, now())) {
      await tickets.expireTicket({
        ticketId: found.id,
        creatorId: found.creatorId,
        projectId: found.projectId,
        now: now(),
      });
      throw ticketRefused();
    }

    const reservation = await confirmTicketReservation(found, run);
    if (!reservation) throw ticketRefused();

    const accessSecret = kind === 'redeem' ? random() : null;
    const claimCode = kind === 'claim_code' ? random() : null;
    const at = now();
    const spent = await tickets.spendTicket({
      ticketId: found.id,
      kind,
      now: at,
      reservationId: reservation.reservationId,
      reservationExpiresAt: reservation.reservationExpiresAt,
      confirmationKey: reservation.confirmationKey,
      ...(accessSecret
        ? {
            accessSecretHash: sha256(accessSecret),
            accessSecretCiphertext: encryption.encrypt(accessSecret),
          }
        : {}),
      ...(claimCode
        ? {
            codeHash: sha256(claimCode),
            codeCiphertext: encryption.encrypt(claimCode),
          }
        : {}),
      audit: withRun(
        audit(
          'buyer',
          sha256(clientId),
          'ticket',
          found.id,
          kind === 'redeem' ? 'ticket_redeemed' : 'ticket_claim_generated',
          { state: 'active' },
          { state: 'spent', spendKind: kind },
          sha256(found.id),
          sha256(tokenHash),
          at,
        ),
        run,
      ),
    });
    if (spent.status !== 'spent') throw ticketRefused();
    if (kind === 'redeem') {
      if (!spent.entitlementId || !spent.expiresAt)
        throw new CommerceError(
          'misconfigured',
          'ticket redemption did not create an entitlement',
        );
      return {
        entitlement_id: spent.entitlementId,
        access_secret: accessSecret!,
        expires_at: spent.expiresAt.toISOString(),
        ...(withPurchaseHandle
          ? await ticketPurchaseHandle(found.orderId)
          : {}),
      };
    }
    if (!claimCode)
      throw new CommerceError(
        'misconfigured',
        'ticket claim code was not generated',
      );
    return {
      claim_code: claimCode,
      ...(withPurchaseHandle ? await ticketPurchaseHandle(found.orderId) : {}),
    };
  }

  async function ticketPurchaseHandle(orderId: string) {
    const purchaseHandle = await ensurePurchaseHandleForOrder(orderId);
    return purchaseHandle ? { purchase_handle: purchaseHandle } : {};
  }

  /**
   * The stored code of a spend that already happened. The ciphertext is the
   * only copy that survives the response, so a repeated issue reads it back
   * without a second spend.
   */
  async function storedClaimCode(
    ticket: TicketRecord,
  ): Promise<TicketClaimCodeResponse> {
    const claim = await ticketStore().findClaimCodeByOrder(
      ticket.creatorId,
      ticket.orderId,
    );
    if (!claim)
      throw new CommerceError('misconfigured', 'claim code is unavailable');
    return { claim_code: encryption.decrypt(claim.ciphertext) };
  }

  /**
   * Mint, then spend with the claim-code kind in the same call. A repeat finds
   * the spent ticket and returns its code; a repeat that arrives while the
   * first spend is in flight waits on the ticket row lock and reads the winner.
   * A spend that cannot confirm its reservation leaves the ticket active for a
   * retry under the same idempotency key.
   */
  async function claimCodeForTicket(
    ticket: TicketRecord,
    key: { creatorId: string; idempotencyKeyHash: string },
    run: RunLog,
  ): Promise<TicketClaimCodeResponse> {
    if (ticket.state === 'spent' && ticket.spendKind === 'claim_code')
      return storedClaimCode(ticket);
    if (ticket.state !== 'active')
      throw new CommerceError('conflict', 'ticket is no longer available');
    if (!ticket.tokenNonce)
      throw new CommerceError('misconfigured', 'ticket token is missing');
    try {
      const spent = await spendTicketLink(
        encryption.deriveTicketToken(ticket.tokenNonce),
        'claim_code',
        ticket.creatorId,
        run,
      );
      if (!('claim_code' in spent))
        throw new CommerceError(
          'misconfigured',
          'ticket claim code was not generated',
        );
      return { claim_code: spent.claim_code };
    } catch (error) {
      const latest = await ticketStore().findTicketByMintKey(key);
      if (latest?.state === 'spent' && latest.spendKind === 'claim_code')
        return storedClaimCode(latest);
      if (error instanceof CommerceError && error.code === 'not_found')
        throw new CommerceError(
          'unavailable',
          'claim code could not be issued',
        );
      throw error;
    }
  }

  /**
   * The mint shared by the link route and the creator-issued code route. It
   * reserves before any write and holds no connection across the creator call.
   * The caller decides whether a link is required and what a prior ticket means.
   */
  async function mintTicketRecord(
    request: MintTicketRequest,
    creatorId: string,
    run: RunLog,
  ): Promise<TicketRecord> {
    const tickets = ticketStore();
    const idempotencyKeyHash = sha256(request.idempotency_key);
    const key = { creatorId, idempotencyKeyHash };

    const prior = await tickets.findTicketByMintKey(key);
    if (prior) return prior;

    const item = await tickets.findTicketItem({
      creatorId,
      projectId: request.project_id,
      sellableItemId: request.sellable_item_id,
    });
    if (!item) throw new CommerceError('not_found', 'item not found');
    refuseOnSale(saleResult(item));
    if (!knownDisplayMetadata(item.displayMetadata) || !item.publishedAt)
      throw new CommerceError(
        'invalid_request',
        'item has no known display metadata',
      );
    if (!item.planCurrent)
      throw new CommerceError('invalid_request', 'plan version is not current');
    if (!item.creatorConnectionId)
      throw new CommerceError('invalid_request', 'creator endpoint is missing');
    const connectionId = item.creatorConnectionId;

    const at = now();
    const expiresAt = new Date(at.getTime() + ticketLifetimeMs);
    const amountMinor = request.amount_minor ?? item.priceMinor;
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0)
      throw new CommerceError('invalid_request', 'invalid ticket amount');
    const sellableItem = item;

    // Reserve, then write the order and ticket. Only the owner of the claim
    // runs this; the claim is deleted in the same transaction as the ticket.
    async function mintOwned(): Promise<TicketRecord> {
      const reservation = await creator
        .reserve({
          connectionId,
          productRef: sellableItem.productRef,
          attemptKey: random(),
          ...modeContext(sellableItem.projectConfig, 'live'),
          ...runField(run),
        })
        .catch(() => null);
      if (!reservation || reservation.status !== 'reserved')
        throw new CommerceError(
          'unavailable',
          'creator reservation is unavailable',
        );
      if (reservation.expiresAt.getTime() < expiresAt.getTime())
        throw new CommerceError(
          'unavailable',
          'creator reservation is shorter than the ticket lifetime',
        );

      const tokenNonce = random();
      return tickets.createTicket({
        item: sellableItem,
        idempotencyKeyHash,
        tokenHash: sha256(encryption.deriveTicketToken(tokenNonce)),
        tokenNonce,
        amountMinor,
        paymentCode: request.payment_code ?? null,
        channel: request.channel ?? null,
        attestorId: creatorId,
        reservationId: reservation.reservationId,
        reservationExpiresAt: reservation.expiresAt,
        confirmationKey: `confirm:${random()}`,
        now: at,
        expiresAt,
        audit: withRun(
          audit(
            'creator_service',
            creatorId,
            'ticket',
            sellableItem.sellableItemId,
            'ticket_minted',
            {},
            {
              state: 'active',
              source: 'direct_sale',
              amountMinor,
              paymentCode: request.payment_code ?? null,
              channel: request.channel ?? null,
              reservationId: reservation.reservationId,
              expiresAt,
            },
            sha256(idempotencyKeyHash),
            idempotencyKeyHash,
            at,
          ),
          run,
        ),
      });
    }

    const deadline = Date.now() + ticketMintWaitMs;
    for (;;) {
      const leaseUntil = new Date(now().getTime() + ticketMintLeaseMs);
      const claim = await tickets.claimTicketMint({
        ...key,
        now: now(),
        leaseUntil,
      });
      if (claim.status === 'prior') return claim.ticket;
      if (claim.status === 'claimed') {
        try {
          return await mintOwned();
        } catch (error) {
          await tickets.releaseTicketMint({ ...key, leaseUntil });
          throw error;
        }
      }

      // Another mint owns the key. Wait for its ticket; a claim that was
      // released or taken over lets this caller claim on the next pass.
      const minted = await tickets.findTicketByMintKey(key);
      if (minted) return minted;
      if (Date.now() >= deadline)
        throw new CommerceError(
          'unavailable',
          'ticket mint is still in progress',
        );
      await new Promise((resolve) => setTimeout(resolve, ticketMintPollMs));
    }
  }

  return {
    async checkout(
      request: CheckoutRequest,
      run: RunLog = noRunLog,
    ): Promise<CheckoutResult> {
      const published = await store.findPublishedItem(
        request.sellable_item_link_id,
      );
      if (!published) throw new CommerceError('not_found', 'item not found');
      const onSale = saleResult(published);
      const at = now();
      const idempotencyKeyHash = sha256(request.idempotency_key);
      const recoveryEmail = request.recovery_email
        ? normalizeEmail(request.recovery_email)
        : null;
      const couponCode = request.coupon_code?.trim().toUpperCase() ?? null;
      const payloadHash = sha256(
        JSON.stringify({
          link_id: request.sellable_item_link_id,
          recovery_email: recoveryEmail,
          coupon_code: couponCode,
        }),
      );
      let created = await store.findCheckout({
        creatorId: published.snapshot.creatorId,
        sellableItemId: published.snapshot.sellableItemId,
        idempotencyKeyHash,
      });
      if (!created) {
        refuseOnSale(onSale);
        const liveConfig = published.projectConfig.live;
        if (liveConfig.payment_path === 'direct_sale')
          throw new CommerceError(
            'invalid_request',
            'Direct sale does not start an on-site checkout.',
          );
        if (!published.providerPriceId)
          throw new CommerceError(
            'invalid_request',
            'provider price link is missing',
          );
        const snapshot = await freshSnapshot(published, run);
        validatePurchaseSnapshot(snapshot);
        const purchaseNonce = random();
        const checkoutNonce = random();
        created = await store.beginCheckout({
          snapshot: {
            ...snapshot,
            providerPriceId: published.providerPriceId ?? null,
            mode: published.projectMode,
            paymentPath: liveConfig.payment_path,
            checkoutUrl: liveConfig.checkout_url,
            handoffUrl: liveConfig.checkout_url,
            handoffParams: liveConfig.params,
            handoffResult: null,
            serviceUrl: liveConfig.service_url,
            offerServiceUrl: published.offerServiceUrl,
          },
          idempotencyKeyHash,
          payloadHash,
          purchaseHandleHash: handles.sign(purchaseNonce).hash,
          purchaseHandleNonceCiphertext: encryption.encrypt(purchaseNonce),
          purchaseHandleKeyVersion: handles.keyVersion,
          providerIdempotencyKey: random(),
          reservationAttemptKey: random(),
          recoveryEmail: recoveryEmail
            ? {
                ciphertext: encryption.encrypt(recoveryEmail),
                hash: encryption.keyedHash(recoveryEmail),
                deleteAt: new Date(at.getTime() + recoveryEmailRetentionMs),
              }
            : null,
          couponCode,
          checkoutNonceHash: sha256(checkoutNonce),
          checkoutNonceCiphertext: encryption.encrypt(checkoutNonce),
          now: at,
          audit: withRun(
            {
              ...audit(
                'buyer',
                'public-checkout',
                'order',
                snapshot.sellableItemId,
                'checkout_started',
                {},
                {
                  paymentStatus: 'pending',
                  fulfillmentStatus: 'awaiting_reservation',
                },
                payloadHash,
                idempotencyKeyHash,
                at,
              ),
              projectId: snapshot.projectId,
            },
            run,
          ),
        });
        run.event('checkout.started', {
          order_id: created.orderId,
          item_id: created.snapshot.sellableItemId,
          connection_id: created.snapshot.creatorConnectionId,
        });
      }
      if (created.payloadHash !== payloadHash)
        throw new CommerceError(
          'conflict',
          'idempotency key reused with different input',
        );
      const checkoutNonce = created.checkoutNonceCiphertext
        ? encryption.decrypt(created.checkoutNonceCiphertext)
        : random();

      let reservationId = created.reservationId;
      let reservationExpiresAt = created.reservationExpiresAt;
      if (!reservationId || !reservationExpiresAt) {
        let reservation: Awaited<ReturnType<ReservationService['reserve']>>;
        try {
          const reserveForConnection = (
            creator as CreatorService & {
              reserveForConnection?: (input: {
                connectionId: string;
                productRef: string;
                attemptKey: string;
                mode?: ProjectMode;
                params?: Record<string, string>;
                serviceUrl?: string | null;
                runId?: string | undefined;
              }) => Promise<Awaited<ReturnType<ReservationService['reserve']>>>;
            }
          ).reserveForConnection;
          reservation = reserveForConnection
            ? await reserveForConnection({
                connectionId: created.snapshot.creatorConnectionId,
                productRef: created.snapshot.productRef,
                attemptKey: created.reservationAttemptKey,
                ...snapshotContext(created.snapshot),
                ...runField(run),
              })
            : await creator.reserve({
                connectionId: created.snapshot.creatorConnectionId,
                productRef: created.snapshot.productRef,
                attemptKey: created.reservationAttemptKey,
                ...snapshotContext(created.snapshot),
                ...runField(run),
              });
        } catch {
          await store.releaseCoupon?.(created.orderId, now());
          run.event('run.failed', {
            cause: 'fulfillment reservation unavailable',
            order_id: created.orderId,
          });
          throw new CommerceError(
            'unavailable',
            'fulfillment reservation unavailable',
          );
        }
        if (reservation.status !== 'reserved') {
          await store.saveReservation({
            record: created,
            result: reservation,
            now: now(),
            audit: withRun(
              audit(
                'system',
                'creator-reservation',
                'reservation_attempt',
                created.orderId,
                'reservation_unavailable',
                { state: 'pending' },
                { state: 'unavailable' },
                payloadHash,
                idempotencyKeyHash,
                now(),
              ),
              run,
            ),
          });
          run.event('run.failed', {
            cause: 'fulfillment unavailable',
            order_id: created.orderId,
          });
          throw new CommerceError('unavailable', 'fulfillment unavailable');
        }
        if (reservation.expiresAt.getTime() <= now().getTime() + 30_000) {
          run.event('run.failed', {
            cause: 'reservation expires too soon',
            order_id: created.orderId,
          });
          throw new CommerceError(
            'unavailable',
            'reservation expires too soon',
          );
        }
        await store.saveReservation({
          record: created,
          result: reservation,
          now: now(),
          audit: withRun(
            audit(
              'system',
              'creator-reservation',
              'reservation_attempt',
              created.orderId,
              'reservation_created',
              { state: 'pending' },
              { state: 'reserved', reservationId: reservation.reservationId },
              payloadHash,
              idempotencyKeyHash,
              now(),
            ),
            run,
          ),
        });
        run.event('reservation.created', {
          order_id: created.orderId,
          reservation_id: reservation.reservationId,
        });
        reservationId = reservation.reservationId;
        reservationExpiresAt = reservation.expiresAt;
      }

      let checkoutUrl: string;
      if (created.snapshot.checkoutUrl) {
        // Every provider uses the creator's own checkout page. The page reads
        // the amount, price and order, and carries the checkout key back in the
        // paid notice; the platform never calls the provider to start a sale.
        let handoff: URL;
        try {
          handoff = new URL(created.snapshot.checkoutUrl);
        } catch {
          throw new CommerceError('unavailable', 'checkout page is invalid');
        }
        if (handoff.protocol !== 'https:')
          throw new CommerceError('unavailable', 'checkout page is not HTTPS');
        handoff.searchParams.set('order_id', created.orderId);
        handoff.searchParams.set('creator_id', created.snapshot.creatorId);
        handoff.searchParams.set('checkout_key', checkoutNonce);
        handoff.searchParams.set(
          'amount_minor',
          String(created.snapshot.priceMinor),
        );
        handoff.searchParams.set('currency', created.snapshot.currency);
        handoff.searchParams.set('provider', created.snapshot.provider);
        if (created.snapshot.providerPriceId)
          handoff.searchParams.set(
            'price_id',
            created.snapshot.providerPriceId,
          );
        if (created.snapshot.providerDiscountRef)
          handoff.searchParams.set(
            'discount_id',
            created.snapshot.providerDiscountRef,
          );
        // Paddle-compatible names are kept so a creator page built for the
        // Paddle handoff does not need a second shape.
        handoff.searchParams.set('custom_data[order_id]', created.orderId);
        handoff.searchParams.set('custom_data[checkout_nonce]', checkoutNonce);
        handoff.searchParams.set(
          'custom_data[creator_id]',
          created.snapshot.creatorId,
        );
        const handoffParams = created.snapshot.handoffParams ?? {};
        handoff.searchParams.set('mode', created.snapshot.mode ?? 'live');
        handoff.searchParams.set('offer_id', created.snapshot.sellableItemId);
        handoff.searchParams.set('offer_slug', created.snapshot.slug);
        const offerName = (
          created.snapshot.metadata as { name?: unknown } | undefined
        )?.name;
        if (typeof offerName === 'string' && offerName.length > 0)
          handoff.searchParams.set('offer_name', offerName);
        handoff.searchParams.set(
          'plan_version_id',
          created.snapshot.planVersionId,
        );
        handoff.searchParams.set('quota', String(created.snapshot.quota));
        handoff.searchParams.set('quota_unit', created.snapshot.quotaUnit);
        handoff.searchParams.set(
          'validity_seconds',
          String(created.snapshot.validitySeconds),
        );
        handoff.searchParams.set('params', JSON.stringify(handoffParams));
        if (platformBaseUrl)
          handoff.searchParams.set(
            'platform_base_url',
            platformBaseUrl.replace(/\/+$/, ''),
          );
        checkoutUrl = handoff.toString();
        if (!created.providerCheckoutUrlCiphertext)
          await store.saveProviderCheckout({
            record: created,
            providerSessionId: `handoff:${sha256(
              `${created.orderId}:${checkoutNonce}`,
            )}`,
            checkoutUrlCiphertext: encryption.encrypt(checkoutUrl),
            handoffResult: checkoutUrl,
            expiresAt: reservationExpiresAt!,
            now: now(),
            audit: withRun(
              audit(
                'system',
                'creator-checkout',
                'checkout_session',
                created.checkoutSessionId,
                'creator_checkout_handoff',
                {},
                { orderId: created.orderId },
                payloadHash,
                idempotencyKeyHash,
                now(),
              ),
              run,
            ),
          });
        run.event('checkout.handed_off', {
          order_id: created.orderId,
        });
      } else if (created.providerCheckoutUrlCiphertext) {
        checkoutUrl = encryption.decrypt(created.providerCheckoutUrlCiphertext);
      } else {
        throw new CommerceError(
          'invalid_request',
          'The live config has no Provider checkout URL.',
        );
      }

      const signedHandle = handles.sign(
        encryption.decrypt(created.purchaseHandleNonceCiphertext),
        created.purchaseHandleKeyVersion,
      );
      return {
        order_id: created.orderId,
        checkout_url: checkoutUrl,
        purchase_handle: signedHandle.raw,
      };
    },

    /**
     * A creator-authenticated notice that checkout finished. The order must be
     * theirs and pending, the notice must be inside the seven-day key window,
     * and it records the actual amount and currency the provider reported,
     * even when they differ from the order snapshot. A refused notice writes
     * nothing but its audit row.
     */
    async markPaidNotice(input: {
      creatorId: string;
      orderId: string;
      actorId: string;
      source: 'service' | 'dashboard';
      checkoutKey?: string | undefined;
      amountMinor: number;
      currency: string;
      mode?: ProjectMode | undefined;
    }): Promise<{ outcome: 'paid' | 'duplicate' }> {
      if (!store.recordPaidNotice)
        throw new CommerceError('unavailable', 'paid notices are unavailable');
      const order = await store.getOrderForPayment(input.orderId);
      if (!order || order.creatorId !== input.creatorId)
        throw new CommerceError('not_found', 'order not found');
      if (
        input.mode !== undefined &&
        order.mode !== undefined &&
        input.mode !== order.mode
      )
        throw new CommerceError(
          'conflict',
          'the paid notice mode does not match the order',
        );
      const at = now();
      const recorded = await store.recordPaidNotice({
        creatorId: input.creatorId,
        order,
        actorId: input.actorId,
        source: input.source,
        checkoutKey: input.checkoutKey,
        amountMinor: input.amountMinor,
        currency: input.currency,
        now: at,
        audit: audit(
          'creator_service',
          input.actorId,
          'order',
          input.orderId,
          'paid_notice',
          { paymentStatus: order.paymentStatus },
          { paymentStatus: 'pending' },
          sha256(`${input.orderId}:${input.source}`),
          sha256(`${input.orderId}:paid-notice`),
          at,
        ),
      });
      if (recorded.outcome === 'refused') {
        if (recorded.reason === 'tenant')
          throw new CommerceError('not_found', 'order not found');
        if (recorded.reason === 'key')
          throw new CommerceError('forbidden', 'checkout key does not match');
        if (recorded.reason === 'late')
          throw new CommerceError(
            'conflict',
            'the checkout key is older than seven days',
          );
        throw new CommerceError('conflict', 'the order is not pending payment');
      }
      return { outcome: recorded.outcome };
    },

    quoteCoupon,
    releaseExpiredCoupons: async (limit = 50) => {
      let released = 0;
      while (released < limit) {
        const count = (await store.releaseExpiredCoupons?.(now())) ?? 0;
        if (count === 0) break;
        released += count;
      }
      return released;
    },
    expireTickets: async (limit = 100) => {
      let expired = 0;
      while (expired < limit) {
        const count =
          (await store.expireTickets?.({
            now: now(),
            limit: limit - expired,
          })) ?? 0;
        if (count === 0) break;
        expired += count;
      }
      return expired;
    },
    retryConfirmations,
    deliverAlerts,
    getPublicItem,

    /**
     * Mint one off-platform ticket. The reservation is asked for before any
     * row is written, so a refusal leaves no order, ticket or reservation. The
     * mint claims its idempotency key in a short transaction and holds no
     * database connection across the creator call; a concurrent repeat waits
     * for the first mint and returns its ticket without a second reserve.
     */
    async mintTicket(
      request: MintTicketRequest,
      creatorId: string,
      run: RunLog = noRunLog,
    ): Promise<MintedTicket> {
      // The link base is required before any write or creator call: a mint
      // that cannot return a link must refuse, not strand a paid reservation.
      ticketBase();
      return mintedTicket(await mintTicketRecord(request, creatorId, run));
    },

    /**
     * Record an off-platform sale and return one claim code, with no link and
     * no token in the response. The call is a mint plus an immediate spend
     * with kind `claim_code`; a repeat under the same key returns the stored
     * code without a second order, reservation or spend.
     */
    async issueClaimCode(
      request: IssueClaimCodeRequest,
      creatorId: string,
      run: RunLog = noRunLog,
    ): Promise<TicketClaimCodeResponse> {
      const key = {
        creatorId,
        idempotencyKeyHash: sha256(request.idempotency_key),
      };
      const ticket = await mintTicketRecord(request, creatorId, run);
      return claimCodeForTicket(ticket, key, run);
    },

    /**
     * Mint one integration link for one item. The link is a bearer secret for
     * that item alone; only its hash is stored and the token is shown once.
     */
    async createIntegrationLink(
      request: { project_id: string; sellable_item_id: string },
      creatorId: string,
      run: RunLog = noRunLog,
    ): Promise<CreatedIntegrationLink> {
      const links = integrationStore();
      const item = await links.findTicketItem({
        creatorId,
        projectId: request.project_id,
        sellableItemId: request.sellable_item_id,
      });
      if (!item) throw new CommerceError('not_found', 'item not found');
      refuseOnSale(saleResult(item));
      if (
        !knownDisplayMetadata(item.displayMetadata) ||
        !item.publishedAt ||
        !item.planCurrent ||
        !item.creatorConnectionId
      )
        throw new CommerceError(
          'invalid_request',
          'item is not ready for claim codes',
        );
      integrationBase();
      const token = random();
      const id = randomUUID();
      const at = now();
      const created = await links.createIntegrationLink({
        id,
        creatorId,
        projectId: request.project_id,
        sellableItemId: request.sellable_item_id,
        tokenHash: sha256(token),
        now: at,
        audit: withRun(
          audit(
            'creator_service',
            creatorId,
            'integration_link',
            id,
            'integration_link_created',
            {},
            {
              sellableItemId: request.sellable_item_id,
              projectId: request.project_id,
            },
            sha256(token),
            sha256(id),
            at,
          ),
          run,
        ),
      });
      return {
        id: created.id,
        link: integrationLink(token),
        created_at: created.createdAt.toISOString(),
      };
    },

    async listIntegrationLinks(
      request: { project_id: string; sellable_item_id: string },
      creatorId: string,
    ): Promise<IntegrationLinksView> {
      const links = integrationStore();
      return {
        integration_links: (
          await links.listIntegrationLinks({
            creatorId,
            projectId: request.project_id,
            sellableItemId: request.sellable_item_id,
          })
        ).map((link) => ({
          id: link.id,
          created_at: link.createdAt.toISOString(),
          revoked_at: link.revokedAt?.toISOString() ?? null,
        })),
      };
    },

    async revokeIntegrationLink(
      request: { project_id: string; link_id: string },
      creatorId: string,
      run: RunLog = noRunLog,
    ): Promise<void> {
      const links = integrationStore();
      const at = now();
      const revoked = await links.revokeIntegrationLink({
        creatorId,
        projectId: request.project_id,
        linkId: request.link_id,
        now: at,
        audit: withRun(
          audit(
            'creator_service',
            creatorId,
            'integration_link',
            request.link_id,
            'integration_link_revoked',
            { revokedAt: null },
            { revokedAt: at },
            sha256(request.link_id),
            sha256(request.link_id),
            at,
          ),
          run,
        ),
      });
      if (!revoked)
        throw new CommerceError('not_found', 'integration link not found');
    },

    /**
     * A public caller presents an item-scoped integration link. The token
     * names the tenant, project and item, so the body cannot choose them.
     */
    async claimCodeWithIntegrationLink(
      token: string,
      request: Omit<IssueClaimCodeRequest, 'sellable_item_id' | 'project_id'>,
      run: RunLog = noRunLog,
    ): Promise<TicketClaimCodeResponse> {
      const links = integrationStore();
      const found = await links.findIntegrationLinkByTokenHash(sha256(token));
      if (!found || found.revokedAt !== null)
        throw new CommerceError('not_found', 'integration link not found');
      // Namespace the retry key by link so one item's link cannot collide
      // with another item's sale or with the creator API's own key.
      const namespacedKey = `${found.id}:${request.idempotency_key}`;
      const key = {
        creatorId: found.creatorId,
        idempotencyKeyHash: sha256(namespacedKey),
      };
      const ticket = await mintTicketRecord(
        {
          ...request,
          idempotency_key: namespacedKey,
          project_id: found.projectId,
          sellable_item_id: found.sellableItemId,
        },
        found.creatorId,
        run,
      );
      return claimCodeForTicket(ticket, key, run);
    },

    async getPublicTicket(token: string): Promise<TicketView> {
      const tickets = ticketStore();
      const found = await tickets.findTicketByTokenHash(sha256(token));
      if (!found || found.state !== 'active') throw ticketRefused();
      if (ticketExpired(found.expiresAt, now())) {
        await tickets.expireTicket({
          ticketId: found.id,
          creatorId: found.creatorId,
          projectId: found.projectId,
          now: now(),
        });
        throw ticketRefused();
      }
      return {
        name: found.itemName,
        description: found.itemDescription,
        image_url: found.itemImageUrl,
        price_minor: found.amountMinor,
        currency: found.currency,
        quota: found.quota,
        quota_unit: found.quotaUnit,
        validity_seconds: found.validitySeconds,
        seller_name: found.sellerName,
        channel: found.channel,
        expires_at: found.expiresAt.toISOString(),
      };
    },

    redeemTicket(
      token: string,
      client: string,
      run: RunLog = noRunLog,
    ): Promise<TicketRedeemWithHandle> {
      return spendTicketLink(
        token,
        'redeem',
        client,
        run,
        true,
      ) as Promise<TicketRedeemWithHandle>;
    },

    claimTicketCode(
      token: string,
      client: string,
      run: RunLog = noRunLog,
    ): Promise<TicketClaimCodeWithHandle> {
      return spendTicketLink(
        token,
        'claim_code',
        client,
        run,
        true,
      ) as Promise<TicketClaimCodeWithHandle>;
    },

    async previewClaim(claimCode: string): Promise<ClaimPreview> {
      if (!store.findClaimPreview)
        throw new CommerceError(
          'misconfigured',
          'claim preview is unavailable',
        );
      const found = await store.findClaimPreview({
        codeHash: sha256(claimCode),
      });
      if (!found) throw new CommerceError('not_found', 'claim not found');
      return {
        name: found.itemName,
        description: found.itemDescription,
        image_url: found.itemImageUrl,
        price_minor: found.priceMinor,
        currency: found.currency,
        quota: found.quota,
        quota_unit: found.quotaUnit,
        validity_seconds: found.validitySeconds,
        seller_name: found.sellerName,
        endpoint_url: found.endpointUrl,
        created_at: found.createdAt.toISOString(),
      };
    },

    async redeemClaim(
      request: ClaimRedemptionRequest,
      client: string,
      run: RunLog = noRunLog,
    ): Promise<ClaimRedemptionWithHandle> {
      const at = now();
      const codeHash = sha256(request.claim_code);
      const clientHash = sha256(client);
      const secret = random();
      const result = await store.redeemClaim({
        codeHash,
        clientHash,
        accessSecretHash: sha256(secret),
        accessSecretCiphertext: encryption.encrypt(secret),
        now: at,
        audit: {
          actorId: 'buyer',
          payloadHash: codeHash,
          idempotencyKeyHash: codeHash,
          ...(run.runId ? { correlationId: run.runId } : {}),
        },
      });
      if (result.status === 'redeemed') {
        run.event('claim.redeemed', {
          claim_id: result.claimId ?? null,
          order_id: result.orderId ?? null,
        });
        run.event('entitlement.created', {
          entitlement_id: result.entitlementId,
          claim_id: result.claimId ?? null,
        });
        const purchaseHandle = await ensurePurchaseHandleForOrder(
          result.orderId,
        );
        return {
          entitlement_id: result.entitlementId,
          access_secret: secret,
          expires_at: result.expiresAt.toISOString(),
          use_link: result.serviceUrl
            ? useLink(result.serviceUrl, secret)
            : null,
          ...(purchaseHandle ? { purchase_handle: purchaseHandle } : {}),
        };
      }
      const refused: Record<string, CommerceError> = {
        not_found: new CommerceError('not_found', 'claim not found'),
        already_redeemed: new CommerceError(
          'conflict',
          'claim already redeemed',
        ),
        locked: new CommerceError(
          'locked',
          'claim locked after failed attempts',
        ),
        rate_limited: new CommerceError(
          'rate_limited',
          'too many claim attempts',
        ),
      };
      const error = refused[result.status]!;
      // A refusal the caller caused is not a failed run: it logs the step it
      // belongs to, with the cause, and leaves `run.failed` to a step that
      // makes the run impossible. A successful run has no failure line.
      run.event('claim.redeemed', {
        outcome: 'refused',
        cause: error.message,
      });
      throw error;
    },

    async requestRecovery(
      request: RecoveryRequest,
      client: string,
    ): Promise<void> {
      const at = now();
      const address = normalizeEmail(request.email);
      const emailHash = encryption.keyedHash(address);
      const clientHash = sha256(client);
      const since = new Date(at.getTime() - recoveryWindowMs);
      const counts = await store.countRecoveryAttempts({
        clientHash,
        emailHash,
        kind: 'request',
        since,
      });
      if (
        counts.byClient >= recoveryRequestLimitPerClient ||
        counts.byEmail >= recoveryRequestLimitPerEmail
      ) {
        await store.recordRecoveryAttempt({
          clientHash,
          emailHash,
          kind: 'request',
          outcome: 'rate_limited',
          now: at,
        });
        return;
      }
      await store.recordRecoveryAttempt({
        clientHash,
        emailHash,
        kind: 'request',
        outcome: 'accepted',
        now: at,
      });
      const code = sixDigitCode(random);
      await store.createRecoveryChallenge({
        emailHash,
        codeHash: sha256(code),
        clientHash,
        expiresAt: new Date(at.getTime() + recoveryCodeTtlMs),
        now: at,
      });
      const orders = await store.findRecoverableOrders({
        emailHash,
        since: new Date(at.getTime() - recoveryEmailRetentionMs),
        now: at,
      });
      if (!orders.length) return;
      void email
        .send({
          to: address,
          subject: 'Your purchase recovery code',
          text: `Your purchase recovery code is ${code}. It expires in 15 minutes.\n`,
        })
        .catch(() => {
          // Delivery is best-effort; the response never changes.
        });
    },

    async verifyRecovery(
      request: RecoveryVerify,
      client: string,
    ): Promise<RecoveryVerified> {
      const at = now();
      const address = normalizeEmail(request.email);
      const emailHash = encryption.keyedHash(address);
      const clientHash = sha256(client);
      const since = new Date(at.getTime() - recoveryWindowMs);
      const counts = await store.countRecoveryAttempts({
        clientHash,
        emailHash,
        kind: 'verify',
        since,
      });
      if (
        counts.byClient >= recoveryVerifyLimitPerClient ||
        counts.byEmail >= recoveryVerifyLimitPerEmail
      )
        throw new CommerceError('rate_limited', 'too many recovery attempts');
      await store.recordRecoveryAttempt({
        clientHash,
        emailHash,
        kind: 'verify',
        outcome: 'submitted',
        now: at,
      });
      const orders = await store.findRecoverableOrders({
        emailHash,
        since: new Date(at.getTime() - recoveryEmailRetentionMs),
        now: at,
      });
      if (!orders.length)
        throw new CommerceError('invalid_request', 'invalid recovery code');
      const token = random();
      const result = await store.consumeRecoveryChallenge({
        emailHash,
        codeHash: sha256(request.code),
        clientHash,
        now: at,
        session: {
          tokenHash: sha256(token),
          orderIds: orders.map((order) => order.orderId),
          expiresAt: new Date(at.getTime() + recoverySessionTtlMs),
        },
      });
      if (result !== 'ok')
        throw new CommerceError('invalid_request', 'invalid recovery code');
      return { recovery_session: token };
    },

    async recoveryOrders(token: string): Promise<RecoveryOrders> {
      const at = now();
      const session = await store.findRecoverySession({
        tokenHash: sha256(token),
        now: at,
      });
      if (!session)
        throw new CommerceError('not_found', 'recovery session not found');
      const orders = await store.getRecoveryOrders({
        orderIds: session.orderIds,
        now: at,
      });
      return {
        orders: orders.map((order) => ({
          order_id: order.orderId,
          item_slug: order.itemSlug,
          purchased_at: order.purchasedAt.toISOString(),
        })),
      };
    },

    async recoveryHandle(
      token: string,
      orderId: string,
    ): Promise<IssuedPurchaseHandle> {
      const at = now();
      const session = await store.findRecoverySession({
        tokenHash: sha256(token),
        now: at,
      });
      if (!session || !session.orderIds.includes(orderId))
        throw new CommerceError('not_found', 'recovery session not found');
      const nonce = sha256(`recovery:${token}:${orderId}`);
      const signed = handles.sign(nonce);
      const outcome = await store.issueReplacementHandle({
        orderId,
        handleHash: signed.hash,
        nonceCiphertext: encryption.encrypt(nonce),
        keyVersion: handles.keyVersion,
        expiresAt: new Date(at.getTime() + purchaseHandleTtlMs),
        now: at,
        audit: audit(
          'buyer',
          'email-recovery',
          'order',
          orderId,
          'purchase_handle_issued',
          {},
          { keyVersion: handles.keyVersion },
          sha256(`recovery:${orderId}`),
          sha256(`recovery:${orderId}`),
          at,
        ),
      });
      if (outcome === 'not_found')
        throw new CommerceError('not_found', 'order not found');
      if (outcome === 'claim_not_redeemable')
        throw new CommerceError('conflict', 'claim is not redeemable');
      return { purchase_handle: signed.raw };
    },

    async issueSupportHandle(input: {
      orderId: string;
      actorId: string;
      reason: string;
    }): Promise<IssuedPurchaseHandle> {
      const at = now();
      const nonce = sha256(`support:${input.orderId}`);
      const signed = handles.sign(nonce);
      const outcome = await store.issueSupportHandle({
        orderId: input.orderId,
        actorId: input.actorId,
        reason: input.reason,
        handleHash: signed.hash,
        nonceCiphertext: encryption.encrypt(nonce),
        keyVersion: handles.keyVersion,
        expiresAt: new Date(at.getTime() + purchaseHandleTtlMs),
        now: at,
      });
      if (outcome === 'not_found')
        throw new CommerceError('not_found', 'order not found');
      if (outcome === 'payment_not_confirmed')
        throw new CommerceError('conflict', 'payment is not confirmed');
      if (outcome === 'claim_not_redeemable')
        throw new CommerceError('conflict', 'claim is not redeemable');
      return { purchase_handle: signed.raw };
    },

    purgeRecoveryData(): Promise<void> {
      return store.purgeRecoveryData(now());
    },

    async purchaseStatus(handle: string): Promise<PurchaseStatus | null> {
      const at = now();
      const status = await store.getPurchaseStatus(sha256(handle), at);
      if (!status) return null;
      const ready = canIssueClaim(
        status.paymentStatus,
        status.fulfillmentStatus,
      );
      const metadata = status.snapshot.metadata as { name?: string };
      const entitlement = status.entitlement;
      const accessActive =
        entitlement !== null &&
        entitlement.revokedAt === null &&
        at < entitlement.expiresAt;
      const activeUseLink =
        status.serviceUrl && accessActive && entitlement?.accessSecretCiphertext
          ? useLink(
              status.serviceUrl,
              encryption.decrypt(entitlement.accessSecretCiphertext),
            )
          : null;
      return {
        payment_status: status.paymentStatus,
        fulfillment_status: status.fulfillmentStatus,
        claim_code:
          ready && status.claimCodeCiphertext
            ? encryption.decrypt(status.claimCodeCiphertext)
            : null,
        order_id: status.orderId,
        offer_name: metadata.name ?? status.snapshot.slug,
        provider: status.snapshot.provider,
        endpoint_url: status.snapshot.endpointUrl,
        price_minor: status.snapshot.priceMinor,
        currency: status.snapshot.currency,
        quota: status.snapshot.quota,
        quota_unit: status.snapshot.quotaUnit,
        validity_seconds: status.snapshot.validitySeconds,
        created_at: status.createdAt.toISOString(),
        claimed_at: status.redeemedAt?.toISOString() ?? null,
        service_url: status.serviceUrl,
        access_active: accessActive,
        use_link: activeUseLink,
      };
    },
  };
}
