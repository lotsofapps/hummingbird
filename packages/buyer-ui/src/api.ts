import type {
  CheckoutResponse,
  ClaimPreview,
  ClaimRedemptionResponse,
  PublicItem,
  PurchaseList,
  PurchaseStatus,
  RecoveryHandleResponse,
  RecoveryOrders,
  RecoveryVerified,
  TicketClaimCodeResponse,
  TicketRedeemResponse,
  TicketView,
} from '@hummingbird/contracts';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly payload?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  const init: RequestInit = {
    method,
    credentials: 'include',
    headers:
      body === undefined
        ? headers
        : { ...headers, 'content-type': 'application/json' },
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  const response = await fetch(path, init);
  if (response.status === 204) return undefined as T;
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const failure = payload as {
      code?: unknown;
      message?: unknown;
      request_id?: unknown;
    } | null;
    throw new ApiError(
      response.status,
      typeof failure?.code === 'string' ? failure.code : 'unavailable',
      typeof failure?.message === 'string' ? failure.message : 'Request failed',
      typeof failure?.request_id === 'string' ? failure.request_id : undefined,
      failure,
    );
  }
  return payload as T;
}

async function listPurchases(): Promise<PurchaseList> {
  // A pre-list single-handle purchase cookie (or a legacy fm_purchase
  // cookie) is scoped to /v1/public/purchase, so the browser does not send
  // it to the list route. Reading status first migrates a valid handle to
  // the hb_purchase list cookie.
  try {
    await request<PurchaseStatus>('GET', '/v1/public/purchase');
  } catch (error) {
    // 404 means no remembered purchase; the list below answers empty.
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
  }
  return request<PurchaseList>('GET', '/v1/public/purchases');
}

export const api = {
  publicItem: (linkId: string) =>
    request<PublicItem>(
      'GET',
      `/v1/public/items/${encodeURIComponent(linkId)}`,
    ),
  beginCheckout: (input: {
    sellable_item_link_id: string;
    idempotency_key: string;
    recovery_email?: string | undefined;
    coupon_code?: string | undefined;
  }) => request<CheckoutResponse>('POST', '/v1/public/checkouts', input),
  quoteCoupon: (input: { sellable_item_link_id: string; code: string }) =>
    request<{
      valid: boolean;
      discount_minor?: number;
      final_price_minor?: number;
    }>('POST', '/v1/public/coupons/quote', input),
  purchaseStatus: (orderId?: string) =>
    request<PurchaseStatus>(
      'GET',
      orderId
        ? `/v1/public/purchase?order_id=${encodeURIComponent(orderId)}`
        : '/v1/public/purchase',
    ),
  purchases: listPurchases,
  previewClaim: (claim_code: string) =>
    request<ClaimPreview>('POST', '/v1/public/claims/preview', {
      claim_code,
    }),
  redeemClaim: (claim_code: string) =>
    request<ClaimRedemptionResponse>('POST', '/v1/public/claims/redeem', {
      claim_code,
    }),
  ticket: (token: string) =>
    request<TicketView>(
      'GET',
      `/v1/public/tickets/${encodeURIComponent(token)}`,
    ),
  redeemTicket: (token: string) =>
    request<TicketRedeemResponse>(
      'POST',
      `/v1/public/tickets/${encodeURIComponent(token)}/redeem`,
    ),
  claimTicketCode: (token: string) =>
    request<TicketClaimCodeResponse>(
      'POST',
      `/v1/public/tickets/${encodeURIComponent(token)}/claim-code`,
    ),
  requestRecovery: (email: string) =>
    request<{ received: boolean }>('POST', '/v1/public/purchase-recovery', {
      email,
    }),
  verifyRecovery: (email: string, code: string) =>
    request<RecoveryVerified>('POST', '/v1/public/purchase-recovery/verify', {
      email,
      code,
    }),
  recoveryOrders: (session: string) =>
    request<RecoveryOrders>(
      'GET',
      '/v1/public/purchase-recovery/orders',
      undefined,
      { authorization: `Bearer ${session}` },
    ),
  recoveryHandle: (session: string, order_id: string) =>
    request<RecoveryHandleResponse>(
      'POST',
      '/v1/public/purchase-recovery/handle',
      { order_id },
      { authorization: `Bearer ${session}` },
    ),
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.requestId
      ? `${error.message} (request ${error.requestId})`
      : error.message;
  }
  return error instanceof Error ? error.message : 'Request failed';
}
