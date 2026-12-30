import type {
  CheckoutResponse,
  ClaimPreview,
  ClaimRedemptionResponse,
  PublicItem,
  PurchaseList,
  PurchaseStatus,
  PublicProject,
  RecoveryHandleResponse,
  RecoveryOrders,
  RecoveryVerified,
  TicketClaimCodeResponse,
  TicketRedeemResponse,
  TicketView,
} from '@hummingbird/contracts';

export type ApiErrorInit = {
  status: number;
  code: string;
  message: string;
  requestId?: string | undefined;
  payload?: unknown;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string | undefined;
  readonly payload: unknown;

  constructor({ status, code, message, requestId, payload }: ApiErrorInit) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.payload = payload;
  }
}

type ErrorPayload = {
  code?: unknown;
  message?: unknown;
  request_id?: unknown;
} | null;

function jsonError(status: number, payload: unknown): ApiError {
  const failure = payload as ErrorPayload;
  return new ApiError({
    status,
    code: typeof failure?.code === 'string' ? failure.code : 'unavailable',
    message:
      typeof failure?.message === 'string' ? failure.message : 'Request failed',
    requestId:
      typeof failure?.request_id === 'string' ? failure.request_id : undefined,
    payload,
  });
}

export type JsonRequest = {
  baseUrl?: string;
  method: string;
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
};

export async function requestJson<T>({
  baseUrl = '',
  method,
  path,
  body,
  headers = {},
}: JsonRequest): Promise<T> {
  const init: RequestInit = {
    method,
    credentials: 'include',
    headers:
      body === undefined
        ? headers
        : { ...headers, 'content-type': 'application/json' },
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  const response = await fetch(`${baseUrl}${path}`, init);
  if (response.status === 204) return undefined as T;
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw jsonError(response.status, payload);
  return payload as T;
}

function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  return requestJson<T>({ method, path, body });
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
  publicProject: (publicId: string) =>
    request<PublicProject>(
      'GET',
      `/v1/public/projects/${encodeURIComponent(publicId)}`,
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
    requestJson<RecoveryOrders>({
      method: 'GET',
      path: '/v1/public/purchase-recovery/orders',
      headers: { authorization: `Bearer ${session}` },
    }),
  recoveryHandle: (session: string, order_id: string) =>
    requestJson<RecoveryHandleResponse>({
      method: 'POST',
      path: '/v1/public/purchase-recovery/handle',
      body: { order_id },
      headers: { authorization: `Bearer ${session}` },
    }),
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.requestId
      ? `${error.message} (request ${error.requestId})`
      : error.message;
  }
  return error instanceof Error ? error.message : 'Request failed';
}
