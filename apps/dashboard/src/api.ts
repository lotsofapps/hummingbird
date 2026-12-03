import type {
  AlertsView,
  AuditEntryView,
  BalanceView,
  CheckoutResponse,
  ClaimRedemptionResponse,
  ClaimRevealView,
  ClaimView,
  ConnectionsView,
  CreateCouponRequest,
  CreateItemRequest,
  CreatePlanRequest,
  CreatePlanVersionRequest,
  CouponView,
  EntitlementView,
  ItemView,
  NotificationView,
  OrderView,
  PlanView,
  ProviderFeesView,
  PublicItem,
  PurchaseStatus,
  RecoveryHandleResponse,
  RecoveryOrders,
  RecoveryVerified,
  UpdateCouponRequest,
  UpdateItemRequest,
} from '@flea-market/contracts';

const baseUrl = (
  (import.meta.env.VITE_CREATOR_API_URL as string | undefined) ?? ''
).replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    /** The failure body, for a refusal that names data the page must show. */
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
  const response = await fetch(`${baseUrl}${path}`, init);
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

export type SignInProvider = {
  id: string;
  label: string;
  login_path: string;
};

export const api = {
  loginUrl: `${baseUrl}/auth/login`,
  providerLoginUrl: (loginPath: string) => `${baseUrl}${loginPath}`,

  async session(): Promise<string | null> {
    try {
      const body = await request<{ creator_id: string }>('GET', '/auth/me');
      return body.creator_id;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },

  logout: () => request<void>('POST', '/auth/logout'),

  signInProviders: () =>
    request<{ providers: SignInProvider[] }>('GET', '/auth/providers'),

  listPlans: () => request<PlanView[]>('GET', '/v1/plans'),
  createPlan: (input: CreatePlanRequest) =>
    request<PlanView>('POST', '/v1/plans', input),
  addPlanVersion: (name: string, input: CreatePlanVersionRequest) =>
    request<PlanView>(
      'POST',
      `/v1/plans/${encodeURIComponent(name)}/versions`,
      input,
    ),
  rollbackPlan: (name: string, version: number) =>
    request<PlanView>(
      'POST',
      `/v1/plans/${encodeURIComponent(name)}/rollback`,
      { version },
    ),

  listItems: () => request<ItemView[]>('GET', '/v1/items'),
  createItem: (input: CreateItemRequest) =>
    request<ItemView>('POST', '/v1/items', input),
  updateItem: (id: string, input: UpdateItemRequest) =>
    request<ItemView>('PATCH', `/v1/items/${id}`, input),
  publishItem: (id: string) =>
    request<ItemView>('POST', `/v1/items/${id}/publish`),
  listCoupons: () => request<{ coupons: CouponView[] }>('GET', '/v1/coupons'),
  createCoupon: (input: CreateCouponRequest) =>
    request<CouponView>('POST', '/v1/coupons', input),
  updateCoupon: (id: string, input: UpdateCouponRequest) =>
    request<CouponView>('PATCH', `/v1/coupons/${id}`, input),
  deactivateCoupon: (id: string) =>
    request<CouponView>('POST', `/v1/coupons/${id}/deactivate`),

  listOrders: (limit = 50) =>
    request<OrderView[]>('GET', `/v1/orders?limit=${limit}`),
  listClaims: (limit = 50) =>
    request<ClaimView[]>('GET', `/v1/claims?limit=${limit}`),
  revealClaim: (id: string) =>
    request<ClaimRevealView>('POST', `/v1/claims/${id}/reveal`),
  listEntitlements: (limit = 50) =>
    request<EntitlementView[]>('GET', `/v1/entitlements?limit=${limit}`),
  balance: (id: string) =>
    request<BalanceView>('GET', `/v1/entitlements/${id}/balance`),

  listConnections: () => request<ConnectionsView>('GET', '/v1/connections'),
  /** A save sends the token only when the creator typed one; it is write-only. */
  saveCreatorEndpoint: (input: {
    id?: string;
    url: string;
    bearerToken?: string;
  }) =>
    request<{ connection_id: string }>(
      input.id ? 'PUT' : 'POST',
      input.id
        ? `/v1/connections/${encodeURIComponent(input.id)}`
        : '/v1/connections',
      input.bearerToken
        ? { url: input.url, bearer_token: input.bearerToken }
        : { url: input.url },
    ),
  removeCreatorEndpoint: (id: string) =>
    request<{ id: string }>(
      'DELETE',
      `/v1/connections/${encodeURIComponent(id)}`,
    ),
  listAudit: (limit = 50) =>
    request<AuditEntryView[]>('GET', `/v1/audit?limit=${limit}`),
  listAlerts: (limit = 50) =>
    request<AlertsView>('GET', `/v1/alerts?limit=${limit}`),
  setNotification: (email: string | null) =>
    request<NotificationView>('PUT', '/v1/notifications', { email }),

  quoteFees: (input: {
    price_minor: number;
    currency: string;
    country?: string | undefined;
    buyer_region?: string | undefined;
  }) => {
    const query = new URLSearchParams({
      price_minor: String(input.price_minor),
      currency: input.currency,
    });
    if (input.country) query.set('country', input.country);
    if (input.buyer_region) query.set('buyer_region', input.buyer_region);
    return request<ProviderFeesView>('GET', `/v1/provider-fees?${query}`);
  },

  publicItem: (slug: string) =>
    request<PublicItem>('GET', `/v1/public/items/${encodeURIComponent(slug)}`),

  beginCheckout: (input: {
    sellable_item_slug: string;
    idempotency_key: string;
    recovery_email?: string | undefined;
  }) => request<CheckoutResponse>('POST', '/v1/public/checkouts', input),

  purchaseStatus: () => request<PurchaseStatus>('GET', '/v1/public/purchase'),

  redeemClaim: (claim_code: string) =>
    request<ClaimRedemptionResponse>('POST', '/v1/public/claims/redeem', {
      claim_code,
    }),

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
