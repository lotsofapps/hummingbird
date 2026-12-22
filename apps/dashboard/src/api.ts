import type {
  AlertsView,
  AuditEntryView,
  BalanceView,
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
  CreatedIntegrationLink,
  CreateProjectServiceRequest,
  CreatorEndpointSavedView,
  CreatorServiceSecretView,
  EndpointTestView,
  ApiTokensView,
  EntitlementView,
  ItemDetailView,
  IntegrationLinksView,
  ItemView,
  MintedTicket,
  MintTicketRequest,
  NotificationView,
  OfferOptionsView,
  OperatorRequestsView,
  OrderView,
  PlanDeletedView,
  PlanView,
  ProjectMode,
  ProjectServiceView,
  ProjectView,
  SaveOfferOptionsRequest,
  SaveProjectConfigRequest,
  ServicePlanChangeRequest,
  ServicePlanCheckoutRequest,
  ServicePlanCheckoutView,
  ServicePlanView,
  UpdateCouponRequest,
  RenamePlanRequest,
  RenameProjectRequest,
  RollbackPlanRequest,
  TicketClaimCodeResponse,
  UpdateItemRequest,
  UpdateProjectServiceRequest,
} from '@hummingbird/contracts';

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

  logout: () => request<undefined>('POST', '/auth/logout'),

  signInProviders: () =>
    request<{ providers: SignInProvider[] }>('GET', '/auth/providers'),

  listProjects: () => request<ProjectView[]>('GET', '/v1/projects'),
  getServicePlan: () => request<ServicePlanView>('GET', '/v1/service-plan'),
  startServicePlanCheckout: (input: ServicePlanCheckoutRequest) =>
    request<ServicePlanCheckoutView>(
      'POST',
      '/v1/service-plan/checkout',
      input,
    ),
  changeServicePlan: (input: ServicePlanChangeRequest) =>
    request<ServicePlanView>('POST', '/v1/service-plan/change', input),
  promoteProject: (id: string) =>
    request<ProjectView>(
      'POST',
      `/v1/projects/${encodeURIComponent(id)}/promote`,
    ),
  demoteProject: (id: string) =>
    request<ProjectView>(
      'POST',
      `/v1/projects/${encodeURIComponent(id)}/demote`,
    ),

  /** API tokens are creator-wide; a token value is shown only at issue. */
  listApiTokens: () => request<ApiTokensView>('GET', '/v1/api-tokens'),
  issueApiToken: () =>
    request<{ token_id: string; api_token: string }>('POST', '/v1/api-tokens'),
  revokeApiToken: (tokenId: string) =>
    request<undefined>('DELETE', `/v1/api-tokens/${encodeURIComponent(tokenId)}`),
  createProject: (input: CreateProjectRequest) =>
    request<ProjectView>('POST', '/v1/projects', input),
  renameProject: (id: string, input: RenameProjectRequest) =>
    request<ProjectView>(
      'PATCH',
      `/v1/projects/${encodeURIComponent(id)}`,
      input,
    ),
  saveProjectConfig: (
    id: string,
    mode: ProjectMode,
    input: SaveProjectConfigRequest,
  ) =>
    request<ProjectView>(
      'PUT',
      `/v1/projects/${encodeURIComponent(id)}/config/${mode}`,
      input,
    ),
  archiveProject: (id: string) =>
    request<ProjectView>(
      'POST',
      `/v1/projects/${encodeURIComponent(id)}/archive`,
    ),
  unarchiveProject: (id: string) =>
    request<ProjectView>(
      'POST',
      `/v1/projects/${encodeURIComponent(id)}/unarchive`,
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
  listServices: (projectId: string) =>
    request<ProjectServiceView[]>(
      'GET',
      `/v1/services?project_id=${encodeURIComponent(projectId)}`,
    ),
  createService: (input: CreateProjectServiceRequest) =>
    request<ProjectServiceView>('POST', '/v1/services', input),
  updateService: (id: string, input: UpdateProjectServiceRequest) =>
    request<ProjectServiceView>(
      'PUT',
      `/v1/services/${encodeURIComponent(id)}`,
      input,
    ),
  removeService: (projectId: string, id: string) =>
    request<{ id: string }>(
      'DELETE',
      `/v1/services/${encodeURIComponent(id)}?project_id=${encodeURIComponent(projectId)}`,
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
  renamePlan: (name: string, input: RenamePlanRequest) =>
    request<PlanView>('PATCH', `/v1/plans/${encodeURIComponent(name)}`, input),
  deletePlan: (name: string, projectId: string) =>
    request<PlanDeletedView>(
      'DELETE',
      `/v1/plans/${encodeURIComponent(name)}?project_id=${encodeURIComponent(projectId)}`,
    ),

  listItems: (projectId: string) =>
    request<ItemView[]>('GET', `/v1/items?project_id=${projectId}`),
  /** Resolves an item id within the creator's tenant, without a project. */
  getItem: (id: string) =>
    request<ItemDetailView>('GET', `/v1/items/${encodeURIComponent(id)}`),
  createOffer: (input: CreateOfferRequest) =>
    request<CreateOfferView>('POST', '/v1/offers', input),
  createItem: (input: CreateItemRequest) =>
    request<ItemView>('POST', '/v1/items', input),
  updateItem: (id: string, input: UpdateItemRequest) =>
    request<ItemView>('PATCH', `/v1/items/${id}`, input),
  publishItem: (projectId: string, id: string) =>
    request<ItemView>(
      'POST',
      `/v1/items/${id}/publish?project_id=${projectId}`,
    ),
  archiveItem: (projectId: string, id: string) =>
    request<ItemView>(
      'POST',
      `/v1/items/${id}/archive?project_id=${projectId}`,
    ),
  unarchiveItem: (projectId: string, id: string) =>
    request<ItemView>(
      'POST',
      `/v1/items/${id}/unarchive?project_id=${projectId}`,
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
  /**
   * A create generates the service secret and returns it once; a replace
   * keeps the stored secret and returns none.
   */
  saveCreatorEndpoint: (input: {
    id?: string;
    projectId: string;
    endpointUrl: string;
  }) =>
    request<CreatorEndpointSavedView | CreatorServiceSecretView>(
      input.id ? 'PUT' : 'POST',
      input.id
        ? `/v1/connections/${encodeURIComponent(input.id)}`
        : '/v1/connections',
      {
        project_id: input.projectId,
        endpoint_url: input.endpointUrl,
      },
    ),
  /** Replace the stored service secret in place and return the new one once. */
  regenerateCreatorServiceSecret: (projectId: string, id: string) =>
    request<CreatorServiceSecretView>(
      'POST',
      `/v1/connections/${encodeURIComponent(id)}/secret?project_id=${encodeURIComponent(projectId)}`,
    ),
  removeCreatorEndpoint: (projectId: string, id: string) =>
    request<{ id: string }>(
      'DELETE',
      `/v1/connections/${encodeURIComponent(id)}?project_id=${projectId}`,
    ),
  /** Ask the platform to test the stored endpoint and its checkout URLs. */
  testCreatorEndpoint: (projectId: string, id: string) =>
    request<EndpointTestView>(
      'POST',
      `/v1/connections/${encodeURIComponent(id)}/test?project_id=${encodeURIComponent(projectId)}`,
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
  /** Record one off-platform sale and return the one claim code it carries. */
  issueClaimCode: (
    itemId: string,
    input: {
      project_id: string;
      idempotency_key: string;
      payment_code?: string;
      channel?: string;
      amount_minor?: number;
    },
  ) =>
    request<TicketClaimCodeResponse>(
      'POST',
      `/v1/items/${encodeURIComponent(itemId)}/claim-code`,
      input,
    ),
  listIntegrationLinks: (projectId: string, itemId: string) =>
    request<IntegrationLinksView>(
      'GET',
      `/v1/items/${encodeURIComponent(itemId)}/integration-links?project_id=${encodeURIComponent(projectId)}`,
    ),
  createIntegrationLink: (projectId: string, itemId: string) =>
    request<CreatedIntegrationLink>(
      'POST',
      `/v1/items/${encodeURIComponent(itemId)}/integration-links`,
      { project_id: projectId },
    ),
  revokeIntegrationLink: (projectId: string, linkId: string) =>
    request<undefined>(
      'DELETE',
      `/v1/integration-links/${encodeURIComponent(linkId)}?project_id=${encodeURIComponent(projectId)}`,
    ),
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
  getNotification: () => request<NotificationView>('GET', '/v1/notifications'),
  setNotification: (email: string | null) =>
    request<NotificationView>('PUT', '/v1/notifications', { email }),
  /** The creator-wide name the buyer page shows; blank clears it. */
  saveProfile: (displayName: string | null) =>
    request<{ display_name: string | null }>('PUT', '/v1/profile', {
      display_name: displayName,
    }),

  publicConfig: () =>
    request<{ buyer_url: string | null }>('GET', '/v1/public/config'),

  operatorRequests: (token: string) =>
    request<OperatorRequestsView>('GET', '/v1/operator/requests', undefined, {
      authorization: `Bearer ${token}`,
    }),
};

export function errorFixUrl(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const payload = error.payload as { fix_url?: unknown } | null;
  return typeof payload?.fix_url === 'string' && payload.fix_url.length > 0
    ? payload.fix_url
    : null;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.requestId
      ? `${error.message} (request ${error.requestId})`
      : error.message;
  }
  return error instanceof Error ? error.message : 'Request failed';
}
