import { randomBytes } from 'node:crypto';
import {
  availabilityResponse,
  type EndpointTestCheck,
  type EndpointTestView,
  type ProjectMode,
} from '@hummingbird/contracts';
import {
  CreatorRequestError,
  bodyServiceMessage,
  sanitizeServiceMessage,
  type CreatorRequestContext,
  type CreatorService,
  type EndpointAvailabilityOutcome,
  type EndpointFailureCause,
  type EndpointUrlOutcome,
} from '@hummingbird/providers/commerce';

/** The tenant's own endpoint, as a save needs to see it before replacing it. */
export type StoredCreatorEndpoint = {
  endpointUrl: string;
  serviceSecret: string;
};

export type CreatorEndpointRemoval =
  | { outcome: 'removed' }
  | { outcome: 'not_found' }
  | { outcome: 'referenced'; itemSlugs: string[] };

export type CreatorEndpointCheckoutTarget = {
  mode: ProjectMode;
  url: string;
  params?: Record<string, string> | undefined;
};

export type CreatorEndpointProjectContext = CreatorRequestContext & {
  /** Provider checkout URLs enabled in the project's mode configs. */
  checkoutUrls?: readonly CreatorEndpointCheckoutTarget[] | undefined;
};

export type CreatorEndpointStore = {
  forCreatorEndpoint(
    creatorId: string,
    projectId: string,
    connectionId: string,
  ): Promise<StoredCreatorEndpoint | null>;
  saveCreatorEndpoint(input: {
    creatorId: string;
    projectId: string;
    actorId: string;
    connectionId?: string | undefined;
    endpointUrl: string;
    /** Present only when attaching a new endpoint; a replace keeps the stored one. */
    serviceSecret?: string | undefined;
  }): Promise<string | null>;
  regenerateCreatorServiceSecret(input: {
    creatorId: string;
    projectId: string;
    connectionId: string;
    actorId: string;
    serviceSecret: string;
  }): Promise<string | null>;
  removeCreatorEndpoint(input: {
    creatorId: string;
    projectId: string;
    connectionId: string;
    actorId: string;
  }): Promise<CreatorEndpointRemoval>;
  setDisplayName(input: {
    creatorId: string;
    displayName: string | null;
  }): Promise<void>;
  projectContext?(
    creatorId: string,
    projectId: string,
  ): Promise<CreatorEndpointProjectContext>;
};

export type CreatorEndpointDependencies = {
  store: CreatorEndpointStore;
  creator: Pick<CreatorService, 'probeEndpoint' | 'testEndpoint'>;
  newSecret?: () => string;
  /** The platform origin the checkout handoff names, as the buyer sees it. */
  platformBaseUrl?: string | undefined;
};

/** The row does not exist for this tenant, or the id names nothing. */
export class CreatorEndpointNotFoundError extends Error {
  constructor(message = 'creator endpoint not found') {
    super(message);
    this.name = 'CreatorEndpointNotFoundError';
  }
}

/** The candidate gave no answer inside the creator client's deadline. */
export class CreatorEndpointUnreachableError extends Error {
  constructor(message = 'creator endpoint did not answer') {
    super(message);
    this.name = 'CreatorEndpointUnreachableError';
  }
}

/** The candidate answered 401 or 403, rejecting the service secret. */
export class CreatorServiceSecretRejectedError extends Error {
  constructor(message = 'service secret rejected') {
    super(message);
    this.name = 'CreatorServiceSecretRejectedError';
  }
}

/** An item still names the endpoint, so removing it would break that item. */
export class CreatorEndpointInUseError extends Error {
  constructor(readonly itemSlugs: readonly string[]) {
    super(`an item still names this endpoint: ${itemSlugs.join(', ')}`);
    this.name = 'CreatorEndpointInUseError';
  }
}

function requestContext(
  context: CreatorEndpointProjectContext,
): CreatorRequestContext {
  const { mode, params, serviceUrl } = context;
  return {
    ...(mode !== undefined ? { mode } : {}),
    ...(params !== undefined ? { params } : {}),
    ...(serviceUrl !== undefined ? { serviceUrl } : {}),
  };
}

function serviceMessageField(value: string | undefined): {
  serviceMessage?: string;
} {
  const serviceMessage = value ? sanitizeServiceMessage(value) : undefined;
  return serviceMessage ? { serviceMessage } : {};
}

function causeField(cause: EndpointFailureCause | undefined): {
  cause?: EndpointFailureCause;
} {
  return cause ? { cause } : {};
}

function availabilityNotAnswering(cause: EndpointFailureCause | undefined): {
  message: string;
  diagnosis: string;
} {
  switch (cause) {
    case 'timeout':
      return {
        message: 'The service did not answer in time.',
        diagnosis:
          'The request timed out. Check that the service is running and can accept requests.',
      };
    case 'dns':
      return {
        message: 'The service host could not be found.',
        diagnosis:
          'DNS lookup failed for the endpoint host. Check the endpoint URL host name.',
      };
    case 'connection':
      return {
        message: 'The service could not be reached.',
        diagnosis:
          'The connection failed. Check that the service is running and the port is open.',
      };
    case 'tls':
      return {
        message: 'The service HTTPS connection failed.',
        diagnosis:
          'TLS certificate check failed. Check that the service has a valid HTTPS certificate.',
      };
    case 'unsafe_host':
      return {
        message: 'The endpoint host is blocked.',
        diagnosis:
          'The endpoint URL points to a private or unsafe address. Use a public HTTPS URL, or allow this host for local testing.',
      };
    default:
      return {
        message: 'The service is not answering.',
        diagnosis:
          'The service did not answer. Check that it is running and the endpoint URL is correct.',
      };
  }
}

/** Turn the availability test answer into one plain console check. */
export function classifyAvailability(
  mode: ProjectMode | undefined,
  outcome: EndpointAvailabilityOutcome,
): EndpointTestCheck {
  const modeField = mode ? { mode } : {};
  if (outcome.outcome === 'not_answering') {
    const wording = availabilityNotAnswering(outcome.cause);
    return {
      kind: 'availability',
      ...modeField,
      passed: false,
      outcome: 'not_answering',
      message: wording.message,
      diagnosis: wording.diagnosis,
      ...causeField(outcome.cause),
    };
  }
  if (outcome.outcome === 'invalid_response') {
    return {
      kind: 'availability',
      ...modeField,
      passed: false,
      outcome: 'invalid_response',
      message: 'Invalid availability response.',
      diagnosis:
        'The service answered 200, but the body is not an availability answer. Check that POST /v1/availability returns JSON with available (and reason when unavailable).',
      ...serviceMessageField(outcome.serviceMessage),
    };
  }
  if (outcome.outcome === 'status') {
    const status = outcome.status;
    const service = serviceMessageField(outcome.serviceMessage);
    if (status === 401 || status === 403) {
      return {
        kind: 'availability',
        ...modeField,
        passed: false,
        outcome: 'service_secret_rejected',
        status,
        message: `Service secret rejected (${status}).`,
        diagnosis:
          "The creator service rejected the service secret. Its HUMMINGBIRD_SERVICE_SECRET is unset or different from the secret saved on this connection. Make them match: set the service's env var to the saved secret, or regenerate the service secret in the console and update the service.",
        ...service,
      };
    }
    if (status === 404) {
      return {
        kind: 'availability',
        ...modeField,
        passed: false,
        outcome: 'wrong_status',
        status,
        message: 'Wrong status 404 — no availability route.',
        diagnosis:
          'The service answered 404, so there is no availability route at that URL. Check the endpoint URL path; POST /v1/availability is added to it.',
        ...service,
      };
    }
    if (status >= 500) {
      return {
        kind: 'availability',
        ...modeField,
        passed: false,
        outcome: 'wrong_status',
        status,
        message: `Wrong status ${status} — service error.`,
        diagnosis: `The service answered with a server error (${status}). Check the creator service logs and try again.`,
        ...service,
      };
    }
    return {
      kind: 'availability',
      ...modeField,
      passed: false,
      outcome: 'wrong_status',
      status,
      message: `Wrong status ${status}.`,
      diagnosis: `The service answered with status ${status}. Check that the endpoint URL path serves POST /v1/availability and accepts the service secret.`,
      ...service,
    };
  }
  const parsed = availabilityResponse.safeParse(outcome.body);
  if (!parsed.success) {
    const service = serviceMessageField(
      outcome.serviceMessage ?? bodyServiceMessage(outcome.body),
    );
    return {
      kind: 'availability',
      ...modeField,
      passed: false,
      outcome: 'invalid_response',
      message: 'Invalid availability response.',
      diagnosis:
        'The service answered 200, but the body is not an availability answer. Check that POST /v1/availability returns JSON with available (and reason when unavailable).',
      ...service,
    };
  }
  if (parsed.data.available) {
    return {
      kind: 'availability',
      ...modeField,
      passed: true,
      outcome: 'available',
      message: 'The service answered available.',
    };
  }
  const reason = sanitizeServiceMessage(parsed.data.reason?.trim() ?? '') ?? '';
  return {
    kind: 'availability',
    ...modeField,
    passed: false,
    outcome: 'unavailable',
    message: reason
      ? `The service answered unavailable: ${reason}`
      : 'The service answered unavailable.',
    diagnosis: reason
      ? `The endpoint is reachable. The offer is not on sale: ${reason}`
      : 'The endpoint is reachable. The offer is not on sale.',
    ...(reason ? { reason } : {}),
  };
}

function checkoutNotAnswering(
  label: string,
  cause: EndpointFailureCause | undefined,
): { message: string; diagnosis: string } {
  switch (cause) {
    case 'timeout':
      return {
        message: `The ${label} checkout URL did not answer in time.`,
        diagnosis:
          'The request timed out. Check that the checkout page is running and can accept requests.',
      };
    case 'dns':
      return {
        message: `The ${label} checkout host could not be found.`,
        diagnosis:
          'DNS lookup failed for the checkout host. Check the checkout URL host name.',
      };
    case 'connection':
      return {
        message: `The ${label} checkout URL could not be reached.`,
        diagnosis:
          'The connection failed. Check that the checkout page is running and the port is open.',
      };
    case 'tls':
      return {
        message: `The ${label} checkout URL HTTPS connection failed.`,
        diagnosis:
          'TLS certificate check failed. Check that the checkout page has a valid HTTPS certificate.',
      };
    case 'unsafe_host':
      return {
        message: `The ${label} checkout URL is blocked.`,
        diagnosis:
          'The checkout URL points to a private or unsafe address. Use a public HTTPS URL, or allow this host for local testing.',
      };
    default:
      return {
        message: `The ${label} checkout URL is not answering.`,
        diagnosis:
          'The checkout URL did not answer. Check that it is a public URL and the page is running.',
      };
  }
}

function needsOrderDetails(serviceMessage: string | undefined): boolean {
  if (!serviceMessage) return false;
  const text = serviceMessage.toLowerCase();
  if (!/\border(?:\s+|['’]s\s+)(?:details?|information)\b/.test(text))
    return false;
  return /\b(?:missing|required|require|requires|needs?|incomplete|must|provide|include)\b/.test(
    text,
  );
}

/** The page complained that the handoff fields or params are absent or bad. */
function mentionsHandoffProblem(serviceMessage: string | undefined): boolean {
  if (!serviceMessage) return false;
  if (needsOrderDetails(serviceMessage)) return true;
  const text = serviceMessage.toLowerCase();
  const field =
    /\b(?:order_id|creator_id|checkout_key|amount_minor|currency|mode|offer_id|offer_slug|offer_name|plan_version_id|quota|quota_unit|validity_seconds|params|platform_base_url|handoff|query|parameters?)\b/;
  const problem =
    /\b(?:missing|required|require|requires|invalid|unknown|unexpected|unrecognized|unsupported|not\s+(?:provided|received|supplied|sent|present|valid)|must\s+(?:be\s+)?(?:provided|included|supplied|present)|could\s+not\s+be\s+read|cannot\s+be\s+read|failed\s+to\s+read)\b/;
  if (field.test(text) && problem.test(text)) return true;
  return /\b(?:missing|required)\s+(?:order|checkout)\b/.test(text);
}

/** The page read the handoff but its own order lookup found no test order. */
function rejectsProbeOrder(serviceMessage: string | undefined): boolean {
  if (!serviceMessage) return false;
  if (mentionsHandoffProblem(serviceMessage)) return false;
  const text = serviceMessage.toLowerCase();
  if (
    !/\b(?:order(?:\s+(?:id|number))?|checkout\s+session|purchase)\b/.test(text)
  )
    return false;
  return (
    /\b(?:not\s+found|does\s+not\s+exist|doesn['’]t\s+exist|was\s+not\s+found|is\s+not\s+recognized|is\s+unrecognized|is\s+unknown|is\s+invalid)\b/.test(
      text,
    ) ||
    /\b(?:no\s+such|unknown|could\s+not\s+find|couldn['’]t\s+find|cannot\s+find|can['’]t\s+find|invalid)\b/.test(
      text,
    )
  );
}

/** Turn one checkout URL status answer into one plain console check. */
export function classifyCheckout(
  mode: ProjectMode,
  outcome: EndpointUrlOutcome,
): EndpointTestCheck {
  const label = mode === 'sandbox' ? 'sandbox' : 'live';
  if (outcome.outcome === 'not_answering' || outcome.status < 100) {
    const cause =
      outcome.outcome === 'not_answering' ? outcome.cause : undefined;
    const wording = checkoutNotAnswering(label, cause);
    return {
      kind: 'checkout',
      mode,
      passed: false,
      outcome: 'not_answering',
      message: wording.message,
      diagnosis: wording.diagnosis,
      ...causeField(cause),
    };
  }
  const service = serviceMessageField(outcome.serviceMessage);
  if (outcome.status >= 200 && outcome.status < 400) {
    return {
      kind: 'checkout',
      mode,
      passed: true,
      outcome: 'answered',
      status: outcome.status,
      message: `The ${label} checkout page accepted the handoff parameters and opened checkout for a test order.`,
    };
  }
  if (outcome.status === 401 || outcome.status === 403) {
    return {
      kind: 'checkout',
      mode,
      passed: false,
      outcome: 'wrong_status',
      status: outcome.status,
      message: `The ${label} checkout page requires a login (status ${outcome.status}).`,
      diagnosis: `The checkout page refused the request (${outcome.status}) and may need a sign-in. Buyers cannot open it: check that the checkout URL is public and does not require a login.`,
      ...service,
    };
  }
  if (
    outcome.status >= 400 &&
    outcome.status < 500 &&
    rejectsProbeOrder(outcome.serviceMessage)
  ) {
    return {
      kind: 'checkout',
      mode,
      passed: true,
      outcome: 'answered',
      status: outcome.status,
      message: `The ${label} checkout page read the handoff parameters and rejected only the fake test order.`,
      diagnosis: `The page answered status ${outcome.status} because the fixed test order does not exist. That is expected: the page received and read the handoff parameters, and a real buyer checkout uses a real order.`,
      ...service,
    };
  }
  if (
    outcome.status >= 400 &&
    outcome.status < 500 &&
    mentionsHandoffProblem(outcome.serviceMessage)
  ) {
    return {
      kind: 'checkout',
      mode,
      passed: false,
      outcome: 'wrong_status',
      status: outcome.status,
      message: `The ${label} checkout page did not accept the handoff parameters (status ${outcome.status}).`,
      diagnosis: `The page asked for order details or complained about parameters. It did not receive or does not read the handoff parameters Hummingbird sends. Check how the checkout page reads the query parameters (order_id, checkout_key, params and the other handoff fields).`,
      ...service,
    };
  }
  if (outcome.status === 404) {
    return {
      kind: 'checkout',
      mode,
      passed: false,
      outcome: 'wrong_status',
      status: outcome.status,
      message: `The ${label} checkout URL returned status 404.`,
      diagnosis:
        "No checkout page exists at this URL. Check the checkout URL in the project's mode settings.",
      ...service,
    };
  }
  if (outcome.status >= 500) {
    return {
      kind: 'checkout',
      mode,
      passed: false,
      outcome: 'wrong_status',
      status: outcome.status,
      message: `The ${label} checkout URL returned status ${outcome.status}.`,
      diagnosis: `The checkout service answered with a server error (${outcome.status}). Check the checkout page or creator service logs, then try again.`,
      ...service,
    };
  }
  return {
    kind: 'checkout',
    mode,
    passed: false,
    outcome: 'wrong_status',
    status: outcome.status,
    message: `The ${label} checkout URL refused the request (status ${outcome.status}).`,
    diagnosis: `The checkout page refused the request (${outcome.status}) and did not open checkout for the test order. Check the checkout URL and how the page reads the handoff parameters.`,
    ...service,
  };
}

export function createCreatorEndpointUseCases({
  store,
  creator,
  newSecret = () => randomBytes(32).toString('base64url'),
  platformBaseUrl,
}: CreatorEndpointDependencies) {
  return {
    /**
     * Save the creator's own endpoint. The candidate is asked before anything
     * is written. A new endpoint gets a generated service secret that is
     * returned once; a replace probes with the stored secret and keeps it.
     */
    async save(input: {
      creatorId: string;
      projectId: string;
      actorId: string;
      connectionId?: string | undefined;
      endpointUrl: string;
      runId?: string | undefined;
    }): Promise<{ id: string; serviceSecret?: string }> {
      let serviceSecret: string;
      let generated = false;
      if (input.connectionId) {
        const stored = await store.forCreatorEndpoint(
          input.creatorId,
          input.projectId,
          input.connectionId,
        );
        if (!stored) throw new CreatorEndpointNotFoundError();
        serviceSecret = stored.serviceSecret;
      } else {
        serviceSecret = newSecret();
        generated = true;
      }
      const context =
        (await store.projectContext?.(input.creatorId, input.projectId)) ?? {};
      try {
        await creator.probeEndpoint({
          endpointUrl: input.endpointUrl,
          bearerToken: serviceSecret,
          ...requestContext(context),
          runId: input.runId,
        });
      } catch (error) {
        // The reason is the caller's to name, never the secret, and the store
        // is untouched: nothing is written when the candidate does not answer
        // or rejects the service secret.
        if (
          error instanceof CreatorRequestError &&
          error.kind === 'http_status' &&
          (error.status === 401 || error.status === 403)
        )
          throw new CreatorServiceSecretRejectedError();
        throw new CreatorEndpointUnreachableError();
      }
      const id = await store.saveCreatorEndpoint({
        creatorId: input.creatorId,
        projectId: input.projectId,
        actorId: input.actorId,
        ...(input.connectionId ? { connectionId: input.connectionId } : {}),
        endpointUrl: input.endpointUrl,
        ...(generated ? { serviceSecret } : {}),
      });
      if (!id) throw new CreatorEndpointNotFoundError();
      return generated ? { id, serviceSecret } : { id };
    },

    /**
     * Generate a new service secret for a stored endpoint and keep the stored
     * URL. The old secret stops being sent at once; the new one is returned
     * once. No probe runs because the stored endpoint is already reachable.
     */
    async regenerateSecret(input: {
      creatorId: string;
      projectId: string;
      connectionId: string;
      actorId: string;
    }): Promise<{ id: string; serviceSecret: string }> {
      const serviceSecret = newSecret();
      const id = await store.regenerateCreatorServiceSecret({
        creatorId: input.creatorId,
        projectId: input.projectId,
        connectionId: input.connectionId,
        actorId: input.actorId,
        serviceSecret,
      });
      if (!id) throw new CreatorEndpointNotFoundError();
      return { id, serviceSecret };
    },

    /**
     * Save the one display name. A blank name is stored as null: the dashboard
     * shows the tenant id rather than a name the creator did not choose.
     */
    async setDisplayName(input: {
      creatorId: string;
      displayName: string | null;
    }): Promise<{ display_name: string | null }> {
      const trimmed = input.displayName?.trim() ?? '';
      await store.setDisplayName({
        creatorId: input.creatorId,
        displayName: trimmed === '' ? null : trimmed,
      });
      return { display_name: trimmed === '' ? null : trimmed };
    },

    /**
     * Test every platform call this project makes: availability with the
     * stored service secret and active mode context, plus each configured
     * Provider checkout URL called as a buyer handoff with probe values.
     * Every answer is reported as a plain check.
     */
    async test(input: {
      creatorId: string;
      projectId: string;
      connectionId: string;
      runId?: string | undefined;
    }): Promise<EndpointTestView> {
      const stored = await store.forCreatorEndpoint(
        input.creatorId,
        input.projectId,
        input.connectionId,
      );
      if (!stored) throw new CreatorEndpointNotFoundError();
      const context =
        (await store.projectContext?.(input.creatorId, input.projectId)) ?? {};
      const checkoutTargets = context.checkoutUrls ?? [];
      const outcome = await creator.testEndpoint({
        endpointUrl: stored.endpointUrl,
        bearerToken: stored.serviceSecret,
        creatorId: input.creatorId,
        ...requestContext(context),
        checkoutUrls: checkoutTargets.map((target) => ({
          mode: target.mode,
          url: target.url,
          params: target.params ?? {},
        })),
        ...(platformBaseUrl !== undefined ? { platformBaseUrl } : {}),
        runId: input.runId,
      });
      return {
        checks: [
          classifyAvailability(context.mode, outcome.availability),
          ...checkoutTargets.map((target, index) =>
            classifyCheckout(
              target.mode,
              outcome.checkoutUrls[index] ?? { outcome: 'not_answering' },
            ),
          ),
        ],
      };
    },

    async remove(input: {
      creatorId: string;
      projectId: string;
      connectionId: string;
      actorId: string;
    }): Promise<{ id: string }> {
      const result = await store.removeCreatorEndpoint(input);
      if (result.outcome === 'not_found')
        throw new CreatorEndpointNotFoundError();
      if (result.outcome === 'referenced')
        throw new CreatorEndpointInUseError(result.itemSlugs);
      return { id: input.connectionId };
    },
  };
}

export type CreatorEndpointUseCases = ReturnType<
  typeof createCreatorEndpointUseCases
>;
