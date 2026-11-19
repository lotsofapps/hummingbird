import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import type {
  CheckoutRequest,
  CheckoutResponse,
  ClaimRedemptionRequest,
  ClaimRedemptionResponse,
  PublicItem,
  PurchaseStatus,
  RecoveryOrders,
  RecoveryRequest,
  RecoveryVerified,
  RecoveryVerify,
} from '@flea-market/contracts';
import type {
  CreatorService,
  PaymentProviderReader,
  ReservationService,
  VerifiedPayment,
} from '@flea-market/providers/commerce';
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
  validatePurchaseSnapshot,
  type FulfillmentStatus,
  type PaymentStatus,
} from '@flea-market/domain';
import { CommerceError } from '@flea-market/domain/errors';

type CheckoutResult = CheckoutResponse & { purchase_handle: string };
type IssuedPurchaseHandle = { purchase_handle: string };

export type CommerceAudit = {
  actorType: 'buyer' | 'provider' | 'system' | 'operator';
  actorId: string;
  entityType:
    | 'order'
    | 'claim'
    | 'entitlement'
    | 'checkout_session'
    | 'reservation_attempt'
    | 'provider_event';
  entityId: string;
  action: string;
  before: object;
  after: object;
  payloadHash: string;
  idempotencyKeyHash: string;
  occurredAt: Date;
};

export type PurchaseSnapshot = {
  sellableItemId: string;
  creatorId: string;
  slug: string;
  productRef: string;
  planVersionId: string;
  provider: 'stripe' | 'paddle' | 'paypal';
  creatorConnectionId: string;
  providerConnectionId: string;
  endpointUrl: string;
  priceMinor: number;
  currency: string;
  quota: number;
  quotaUnit: string;
  validitySeconds: number;
  metadata: object;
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
};

export type PublishedItem = {
  snapshot: PurchaseSnapshot;
  metadataExpiresAt: Date | null;
};

export type ClaimRedemptionResult =
  | { status: 'redeemed'; entitlementId: string; expiresAt: Date }
  | { status: 'not_found' | 'already_redeemed' | 'locked' | 'rate_limited' };

export type RedemptionAudit = {
  actorId: string;
  payloadHash: string;
  idempotencyKeyHash: string;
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

export type CommerceStore = {
  findPublishedItem(slug: string): Promise<PublishedItem | null>;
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
    expiresAt: Date;
    now: Date;
    audit: CommerceAudit;
  }): Promise<void>;
  getOrderForPayment(orderId: string): Promise<{
    creatorId: string;
    provider: PurchaseSnapshot['provider'];
    paymentStatus: PaymentStatus;
    fulfillmentStatus: FulfillmentStatus;
    amountMinor: number;
    currency: string;
    reservationId: string | null;
    creatorConnectionId: string;
    providerConnectionId: string;
    confirmationKey: string | null;
    providerSessionId: string | null;
    productRef: string;
  } | null>;
  recordPayment(input: {
    event: VerifiedPayment;
    order: NonNullable<
      Awaited<ReturnType<CommerceStore['getOrderForPayment']>>
    >;
    now: Date;
    audit: CommerceAudit;
  }): Promise<{ duplicate: boolean; confirmationKey: string }>;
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
  }): Promise<void>;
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
    now: Date;
    audit: RedemptionAudit;
  }): Promise<ClaimRedemptionResult>;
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
    paymentStatus: PaymentStatus;
    fulfillmentStatus: FulfillmentStatus;
    claimCodeCiphertext: string | null;
  } | null>;
};

export type PurchaseHandleSigner = {
  keyVersion: string;
  sign(nonce: string, keyVersion?: string): { raw: string; hash: string };
};

export type CommerceEncryption = {
  encrypt(value: string): string;
  decrypt(value: string): string;
  keyedHash(value: string): string;
};

export function createAesGcmEncryption(keyHex: string): CommerceEncryption {
  const key = Buffer.from(keyHex, 'hex');
  if (key.length !== 32)
    throw new Error('COMMERCE_ENCRYPTION_KEY must be 32-byte hex');
  const emailHashKey = Buffer.from(
    hkdfSync('sha256', key, new Uint8Array(0), 'flea-market/email-hash', 32),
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

export type CommerceAlert = {
  type:
    'confirmation_pending' | 'replacement_unavailable' | 'resolution_required';
  creatorId: string;
  orderId: string;
};

export type CommerceLog = {
  warn(context: Record<string, unknown>, message: string): void;
};

export type CommerceDependencies = {
  store: CommerceStore;
  creator: CreatorService;
  providers: PaymentProviderReader;
  handles: PurchaseHandleSigner;
  encryption: CommerceEncryption;
  email: EmailSender;
  alert?: ((event: CommerceAlert) => Promise<void>) | undefined;
  log?: CommerceLog | undefined;
  now?: (() => Date) | undefined;
  random?: (() => string) | undefined;
};

export function createCommerceUseCases({
  store,
  creator,
  providers,
  handles,
  encryption,
  email,
  alert = async () => {},
  log = { warn: () => undefined },
  now = () => new Date(),
  random = () => randomBytes(32).toString('base64url'),
}: CommerceDependencies) {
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

  async function startReplacement(work: ConfirmationWork) {
    if (work.replacement) return work.replacement;
    const at = now();
    return store.startReplacementReservation({
      creatorId: work.creatorId,
      orderId: work.orderId,
      now: at,
      attemptKey: random(),
      confirmationKey: `confirm:${work.orderId}:replacement:${random()}`,
      audit: audit(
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
    });
  }

  async function requireResolution(work: ConfirmationWork, reason: string) {
    await store.setResolutionRequired({
      creatorId: work.creatorId,
      orderId: work.orderId,
      now: now(),
      reason,
      audit: audit(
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
    });
  }

  async function markUnavailable(
    work: ConfirmationWork,
    replacement: ReplacementReservation,
    at: Date,
  ) {
    await store.markReplacementUnavailable({
      creatorId: work.creatorId,
      orderId: work.orderId,
      now: at,
      attemptKey: replacement.attemptKey,
      confirmationKey: replacement.confirmationKey,
      audit: audit(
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
    });
  }

  async function reserveReplacement(
    work: ConfirmationWork,
    replacement: ReplacementReservation,
  ) {
    if (replacement.state === 'unavailable') {
      await markUnavailable(work, replacement, now());
      return false;
    }
    if (replacement.state === 'pending') {
      let result: Awaited<ReturnType<ReservationService['reserve']>>;
      try {
        result = await creator.reserve({
          connectionId: work.creatorConnectionId,
          productRef: work.productRef,
          attemptKey: replacement.attemptKey,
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
        await markUnavailable(work, replacement, at);
        return false;
      }
      replacement = await store.saveReplacementReservation({
        creatorId: work.creatorId,
        orderId: work.orderId,
        now: at,
        attemptKey: replacement.attemptKey,
        confirmationKey: replacement.confirmationKey,
        result,
        audit: audit(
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
    );
  }

  async function tryConfirm(
    work: ConfirmationWork,
    payloadHash: string,
    keyHash: string,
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
      return reserveReplacement(work, work.replacement);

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
        await requireResolution(work, `replacement confirmation ${result}`);
        return false;
      }
      const replacement = await startReplacement(work);
      return reserveReplacement(work, replacement);
    }
    const code = random();
    await store.completeFulfillment({
      creatorId: work.creatorId,
      orderId: work.orderId,
      reservationId,
      confirmationKey,
      codeHash: sha256(code),
      codeCiphertext: encryption.encrypt(code),
      now: now(),
      audit: audit(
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
    });
    await deliverClaim(work, code);
    return true;
  }

  async function recordVerifiedPayment(
    event: VerifiedPayment,
  ): Promise<{ duplicate: boolean }> {
    const order = await store.getOrderForPayment(event.orderId);
    if (!order) throw new CommerceError('not_found', 'order not found');
    if (
      event.provider !== order.provider ||
      event.connectionId !== order.providerConnectionId ||
      event.providerSessionId !== order.providerSessionId ||
      event.amountMinor !== order.amountMinor ||
      event.currency !== order.currency
    )
      throw new CommerceError('forbidden', 'payment verification failed');
    const at = now();
    const recorded = await store.recordPayment({
      event,
      order,
      now: at,
      audit: audit(
        'provider',
        event.provider,
        'provider_event',
        event.eventId,
        'payment_recorded',
        { paymentStatus: order.paymentStatus },
        { paymentStatus: 'paid' },
        event.payloadHash,
        sha256(event.eventId),
        at,
      ),
    });
    if (
      order.fulfillmentStatus === 'fulfilled' ||
      order.fulfillmentStatus === 'resolution_required'
    )
      return { duplicate: recorded.duplicate };
    await tryConfirm(
      {
        creatorId: order.creatorId,
        orderId: event.orderId,
        creatorConnectionId: order.creatorConnectionId,
        productRef: order.productRef,
        reservationId: order.reservationId,
        confirmationKey: recorded.confirmationKey,
        replacement: null,
      },
      event.payloadHash,
      sha256(event.eventId),
    );
    return { duplicate: recorded.duplicate };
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

  async function itemMetadata(item: PublishedItem): Promise<DisplayMetadata> {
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

  async function freshSnapshot(item: PublishedItem): Promise<PurchaseSnapshot> {
    return { ...item.snapshot, metadata: await itemMetadata(item) };
  }

  async function getPublicItem(slug: string): Promise<PublicItem | null> {
    const published = await store.findPublishedItem(slug);
    if (!published) return null;
    const snapshot = await freshSnapshot(published);
    const metadata = snapshot.metadata as {
      name: string;
      description: string;
      image_url: string;
    };
    return {
      slug: snapshot.slug,
      name: metadata.name,
      description: metadata.description,
      image_url: metadata.image_url,
      price_minor: snapshot.priceMinor,
      currency: snapshot.currency,
      quota: snapshot.quota,
      quota_unit: snapshot.quotaUnit,
      validity_seconds: snapshot.validitySeconds,
    };
  }

  return {
    async checkout(request: CheckoutRequest): Promise<CheckoutResult> {
      const published = await store.findPublishedItem(
        request.sellable_item_slug,
      );
      if (!published) throw new CommerceError('not_found', 'item not found');
      const at = now();
      const idempotencyKeyHash = sha256(request.idempotency_key);
      const recoveryEmail = request.recovery_email
        ? normalizeEmail(request.recovery_email)
        : null;
      const payloadHash = sha256(
        JSON.stringify({
          slug: request.sellable_item_slug,
          recovery_email: recoveryEmail,
        }),
      );
      let created = await store.findCheckout({
        creatorId: published.snapshot.creatorId,
        sellableItemId: published.snapshot.sellableItemId,
        idempotencyKeyHash,
      });
      if (!created) {
        const snapshot = await freshSnapshot(published);
        validatePurchaseSnapshot(snapshot);
        const nonce = random();
        created = await store.beginCheckout({
          snapshot,
          idempotencyKeyHash,
          payloadHash,
          purchaseHandleHash: handles.sign(nonce).hash,
          purchaseHandleNonceCiphertext: encryption.encrypt(nonce),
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
          now: at,
          audit: audit(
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
        });
      }
      if (created.payloadHash !== payloadHash)
        throw new CommerceError(
          'conflict',
          'idempotency key reused with different input',
        );
      const provider = providers.forProvider(created.snapshot.provider);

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
              }) => Promise<Awaited<ReturnType<ReservationService['reserve']>>>;
            }
          ).reserveForConnection;
          reservation = reserveForConnection
            ? await reserveForConnection({
                connectionId: created.snapshot.creatorConnectionId,
                productRef: created.snapshot.productRef,
                attemptKey: created.reservationAttemptKey,
              })
            : await creator.reserve({
                connectionId: created.snapshot.creatorConnectionId,
                productRef: created.snapshot.productRef,
                attemptKey: created.reservationAttemptKey,
              });
        } catch {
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
            audit: audit(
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
          });
          throw new CommerceError('unavailable', 'fulfillment unavailable');
        }
        if (reservation.expiresAt.getTime() <= now().getTime() + 30_000)
          throw new CommerceError(
            'unavailable',
            'reservation expires too soon',
          );
        await store.saveReservation({
          record: created,
          result: reservation,
          now: now(),
          audit: audit(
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
        });
        reservationId = reservation.reservationId;
        reservationExpiresAt = reservation.expiresAt;
      }

      let checkoutUrl: string;
      if (created.providerCheckoutUrlCiphertext) {
        checkoutUrl = encryption.decrypt(created.providerCheckoutUrlCiphertext);
      } else {
        let checkout: Awaited<ReturnType<typeof provider.createCheckout>>;
        try {
          checkout = await provider.createCheckout({
            connectionId: created.snapshot.providerConnectionId,
            orderId: created.orderId,
            amountMinor: created.snapshot.priceMinor,
            currency: created.snapshot.currency,
            idempotencyKey: created.providerIdempotencyKey,
          });
        } catch {
          throw new CommerceError(
            'unavailable',
            'provider checkout unavailable',
          );
        }
        const parsedUrl = new URL(checkout.checkoutUrl);
        if (parsedUrl.protocol !== 'https:')
          throw new CommerceError(
            'unavailable',
            'provider returned an unsafe checkout URL',
          );
        if (checkout.expiresAt >= reservationExpiresAt!)
          throw new CommerceError(
            'unavailable',
            'provider checkout exceeds reservation lifetime',
          );
        checkoutUrl = parsedUrl.toString();
        await store.saveProviderCheckout({
          record: created,
          providerSessionId: checkout.sessionId,
          checkoutUrlCiphertext: encryption.encrypt(checkoutUrl),
          expiresAt: checkout.expiresAt,
          now: now(),
          audit: audit(
            'system',
            'provider-checkout',
            'checkout_session',
            created.checkoutSessionId,
            'provider_checkout_created',
            {},
            { providerSessionId: checkout.sessionId },
            payloadHash,
            idempotencyKeyHash,
            now(),
          ),
        });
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

    async paymentNotification(
      providerName: string,
      rawEvent: unknown,
    ): Promise<{ duplicate: boolean }> {
      if (!['stripe', 'paddle', 'paypal'].includes(providerName))
        throw new CommerceError('not_found', 'provider not found');
      if (
        typeof rawEvent !== 'object' ||
        rawEvent === null ||
        !('connectionId' in rawEvent) ||
        !('rawBody' in rawEvent) ||
        !('signature' in rawEvent) ||
        typeof rawEvent.connectionId !== 'string' ||
        !Buffer.isBuffer(rawEvent.rawBody) ||
        typeof rawEvent.signature !== 'string'
      )
        throw new CommerceError('invalid_request', 'invalid provider callback');
      const provider = providers.forProvider(
        providerName as VerifiedPayment['provider'],
      );
      const headers: Record<string, string | undefined> = {};
      if ('headers' in rawEvent && rawEvent.headers !== undefined) {
        const supplied = rawEvent.headers;
        if (
          typeof supplied !== 'object' ||
          supplied === null ||
          Array.isArray(supplied)
        )
          throw new CommerceError(
            'invalid_request',
            'invalid provider callback',
          );
        for (const [key, value] of Object.entries(supplied)) {
          if (typeof value === 'string') headers[key] = value;
        }
      }
      const event = await provider.verifyPayment({
        connectionId: rawEvent.connectionId,
        rawBody: rawEvent.rawBody,
        signature: rawEvent.signature,
        headers,
      });
      if (!event) return { duplicate: true };
      if (!event.verified || event.provider !== providerName)
        throw new CommerceError('forbidden', 'payment verification failed');
      return recordVerifiedPayment(event);
    },

    recordVerifiedPayment,
    retryConfirmations,
    deliverAlerts,
    getPublicItem,

    async redeemClaim(
      request: ClaimRedemptionRequest,
      client: string,
    ): Promise<ClaimRedemptionResponse> {
      const at = now();
      const codeHash = sha256(request.claim_code);
      const clientHash = sha256(client);
      const secret = random();
      const result = await store.redeemClaim({
        codeHash,
        clientHash,
        accessSecretHash: sha256(secret),
        now: at,
        audit: {
          actorId: 'buyer',
          payloadHash: codeHash,
          idempotencyKeyHash: codeHash,
        },
      });
      if (result.status === 'redeemed')
        return {
          entitlement_id: result.entitlementId,
          access_secret: secret,
          expires_at: result.expiresAt.toISOString(),
        };
      if (result.status === 'not_found')
        throw new CommerceError('not_found', 'claim not found');
      if (result.status === 'already_redeemed')
        throw new CommerceError('conflict', 'claim already redeemed');
      if (result.status === 'locked')
        throw new CommerceError('locked', 'claim locked after failed attempts');
      throw new CommerceError('rate_limited', 'too many claim attempts');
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
      const status = await store.getPurchaseStatus(sha256(handle), now());
      if (!status) return null;
      const ready = canIssueClaim(
        status.paymentStatus,
        status.fulfillmentStatus,
      );
      return {
        payment_status: status.paymentStatus,
        fulfillment_status: status.fulfillmentStatus,
        claim_code:
          ready && status.claimCodeCiphertext
            ? encryption.decrypt(status.claimCodeCiphertext)
            : null,
      };
    },
  };
}
