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
  CreateOfferRequest,
  CreateOfferView,
  CreatePlanRequest,
  CreatePlanVersionRequest,
  CouponView,
  CreateProjectRequest,
  CreatorKeysView,
  EntitlementView,
  ItemMetadataPreview,
  ItemMetadataPreviewRequest,
  ItemView,
  MintedTicket,
  MintTicketRequest,
  NotificationView,
  OfferOptionsView,
  OperatorRequestsView,
  OrderView,
  PlanView,
  ProjectView,
  ProviderConnectionsView,
  ProviderFeesView,
  PublicItem,
  PurchaseStatus,
  RecoveryHandleResponse,
  RecoveryOrders,
  RecoveryVerified,
  SaveOfferOptionsRequest,
  UpdateCouponRequest,
  RenameProjectRequest,
  RollbackPlanRequest,
  TicketClaimCodeResponse,
  TicketRedeemResponse,
  TicketView,
  UpdateItemRequest,
} from '@flea-market/contracts';

const baseUrl = (
  (import.meta.env.VITE_CREATOR_API_URL as string | undefined) ?? ''
).replace(/\/$/, '');

/**
 * The absolute base a creator service calls. In the hosted shapes the
 * dashboard is served from the same host as the API, so the page origin is the
 * API base; a split deployment sets VITE_CREATOR_API_URL instead.
 */
export const creatorApiBase =
  baseUrl || (typeof window === 'undefined' ? '' : window.location.origin);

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

  listProjects: () => request<ProjectView[]>('GET', '/v1/projects'),

  /** Creator API keys are creator-wide; a key value is shown only at issue. */
  listCreatorKeys: () => request<CreatorKeysView>('GET', '/v1/keys'),
  issueCreatorKey: () =>
    request<{ key_id: string; api_key: string }>('POST', '/v1/keys'),
  revokeCreatorKey: (keyId: string) =>
    request<void>('DELETE', `/v1/keys/${encodeURIComponent(keyId)}`),
  createProject: (input: CreateProjectRequest) =>
    request<ProjectView>('POST', '/v1/projects', input),
  renameProject: (id: string, input: RenameProjectRequest) =>
    request<ProjectView>(
      'PATCH',
      `/v1/projects/${encodeURIComponent(id)}`,
      input,
    ),
  archiveProject: (id: string) =>
    request<ProjectView>(
      'POST',
      `/v1/projects/${encodeURIComponent(id)}/archive`,
    ),
  offerOptions: (projectId: string) =>
    request<OfferOptionsView>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/offer-options`,
    ),
  saveOfferOptions: (projectId: string, input: SaveOfferOptionsRequest) =>
    request<OfferOptionsView>(
      'PUT',
      `/v1/projects/${encodeURIComponent(projectId)}/offer-options`,
      input,
    ),

  listPlans: (projectId: string) =>
    request<PlanView[]>('GET', `/v1/plans?project_id=${projectId}`),
  createPlan: (input: CreatePlanRequest) =>
    request<PlanView>('POST', '/v1/plans', input),
  addPlanVersion: (name: string, input: CreatePlanVersionRequest) =>
    request<PlanView>(
      'POST',
      `/v1/plans/${encodeURIComponent(name)}/versions`,
      input,
    ),
  rollbackPlan: (name: string, input: RollbackPlanRequest) =>
    request<PlanView>(
      'POST',
      `/v1/plans/${encodeURIComponent(name)}/rollback`,
      input,
    ),

  listItems: (projectId: string) =>
    request<ItemView[]>('GET', `/v1/items?project_id=${projectId}`),
  createOffer: (input: CreateOfferRequest) =>
    request<CreateOfferView>('POST', '/v1/offers', input),
  createItem: (input: CreateItemRequest) =>
    request<ItemView>('POST', '/v1/items', input),
  updateItem: (id: string, input: UpdateItemRequest) =>
    request<ItemView>('PATCH', `/v1/items/${id}`, input),
  itemMetadataPreview: (input: ItemMetadataPreviewRequest) =>
    request<ItemMetadataPreview>('POST', '/v1/items/metadata-preview', input),
  publishItem: (projectId: string, id: string) =>
    request<ItemView>(
      'POST',
      `/v1/items/${id}/publish?project_id=${projectId}`,
    ),
  listCoupons: () => request<{ coupons: CouponView[] }>('GET', '/v1/coupons'),
  createCoupon: (input: CreateCouponRequest) =>
    request<CouponView>('POST', '/v1/coupons', input),
  updateCoupon: (id: string, input: UpdateCouponRequest) =>
    request<CouponView>('PATCH', `/v1/coupons/${id}`, input),
  deactivateCoupon: (id: string) =>
    request<CouponView>('POST', `/v1/coupons/${id}/deactivate`),

  listOrders: (projectId: string, limit = 50) =>
    request<OrderView[]>(
      'GET',
      `/v1/orders?project_id=${projectId}&limit=${limit}`,
    ),
  listClaims: (projectId: string, limit = 50) =>
    request<ClaimView[]>(
      'GET',
      `/v1/claims?project_id=${projectId}&limit=${limit}`,
    ),
  revealClaim: (projectId: string, id: string) =>
    request<ClaimRevealView>(
      'POST',
      `/v1/claims/${id}/reveal?project_id=${projectId}`,
    ),
  listEntitlements: (projectId: string, limit = 50) =>
    request<EntitlementView[]>(
      'GET',
      `/v1/entitlements?project_id=${projectId}&limit=${limit}`,
    ),
  balance: (projectId: string, id: string) =>
    request<BalanceView>(
      'GET',
      `/v1/entitlements/${id}/balance?project_id=${projectId}`,
    ),

  listConnections: (projectId: string) =>
    request<ConnectionsView>('GET', `/v1/connections?project_id=${projectId}`),
  /** A save sends the token only when the creator typed one; it is write-only. */
  saveCreatorEndpoint: (input: {
    id?: string;
    projectId: string;
    url: string;
    bearerToken?: string;
  }) =>
    request<{ connection_id: string }>(
      input.id ? 'PUT' : 'POST',
      input.id
        ? `/v1/connections/${encodeURIComponent(input.id)}`
        : '/v1/connections',
      {
        project_id: input.projectId,
        url: input.url,
        ...(input.bearerToken ? { bearer_token: input.bearerToken } : {}),
      },
    ),
  removeCreatorEndpoint: (projectId: string, id: string) =>
    request<{ id: string }>(
      'DELETE',
      `/v1/connections/${encodeURIComponent(id)}?project_id=${projectId}`,
    ),

  /** Provider accounts are creator-wide, so this read names no project. */
  listProviderConnections: () =>
    request<ProviderConnectionsView>('GET', '/v1/provider-connections'),
  attachProviderConnection: (input: {
    provider: 'stripe' | 'paddle' | 'paypal';
    providerAccountId?: string;
    checkoutUrl?: string;
    notificationSecret?: string;
    transactionReadKey?: string;
  }) =>
    request<{ connection_id: string }>('POST', '/v1/provider-connections', {
      provider: input.provider,
      ...(input.providerAccountId
        ? { provider_account_id: input.providerAccountId }
        : {}),
      ...(input.checkoutUrl ? { checkout_url: input.checkoutUrl } : {}),
      ...(input.notificationSecret
        ? { notification_secret: input.notificationSecret }
        : {}),
      ...(input.transactionReadKey
        ? { transaction_read_key: input.transactionReadKey }
        : {}),
    }),
  retireProviderConnection: (id: string) =>
    request<{ id: string }>(
      'POST',
      `/v1/provider-connections/${encodeURIComponent(id)}/retire`,
    ),
  /** Rotation replaces the identity fields; the old row stays for history. */
  rotateProviderConnection: (
    id: string,
    input: {
      checkoutUrl?: string;
      providerAccountId?: string;
      notificationSecret?: string;
      transactionReadKey?: string;
    },
  ) =>
    request<{ connection_id: string }>(
      'POST',
      `/v1/provider-connections/${encodeURIComponent(id)}/rotate`,
      {
        ...(input.checkoutUrl ? { checkout_url: input.checkoutUrl } : {}),
        ...(input.providerAccountId
          ? { provider_account_id: input.providerAccountId }
          : {}),
        ...(input.notificationSecret
          ? { notification_secret: input.notificationSecret }
          : {}),
        ...(input.transactionReadKey
          ? { transaction_read_key: input.transactionReadKey }
          : {}),
      },
    ),
  setProviderSecret: (
    id: string,
    purpose: 'notification' | 'transaction_read',
    value: string,
  ) =>
    request<{ purpose: string }>(
      'PUT',
      `/v1/provider-connections/${encodeURIComponent(id)}/secrets/${purpose}`,
      { value },
    ),
  paidNotice: (
    orderId: string,
    input: { checkout_key?: string; amount_minor: number; currency: string },
  ) =>
    request<{ outcome: 'paid' | 'duplicate' }>(
      'POST',
      `/v1/orders/${encodeURIComponent(orderId)}/paid-notice`,
      input,
    ),
  /** S10: mint a one-time link for a buyer who paid the creator elsewhere. */
  mintTicket: (input: MintTicketRequest) =>
    request<MintedTicket>('POST', '/v1/tickets', input),
  listAudit: (projectId: string, limit = 50) =>
    request<AuditEntryView[]>(
      'GET',
      `/v1/audit?project_id=${projectId}&limit=${limit}`,
    ),
  listAlerts: (projectId: string, limit = 50) =>
    request<AlertsView>(
      'GET',
      `/v1/alerts?project_id=${projectId}&limit=${limit}`,
    ),
  setNotification: (email: string | null) =>
    request<NotificationView>('PUT', '/v1/notifications', { email }),
  /** The creator-wide name the buyer page shows; blank clears it. */
  saveProfile: (displayName: string | null) =>
    request<{ display_name: string | null }>('PUT', '/v1/profile', {
      display_name: displayName,
    }),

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
    coupon_code?: string | undefined;
  }) => request<CheckoutResponse>('POST', '/v1/public/checkouts', input),

  quoteCoupon: (input: { sellable_item_slug: string; code: string }) =>
    request<{
      valid: boolean;
      discount_minor?: number;
      final_price_minor?: number;
    }>('POST', '/v1/public/coupons/quote', input),

  operatorRequests: (token: string) =>
    request<OperatorRequestsView>('GET', '/v1/operator/requests', undefined, {
      authorization: `Bearer ${token}`,
    }),

  purchaseStatus: () => request<PurchaseStatus>('GET', '/v1/public/purchase'),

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
