import { randomBytes } from 'node:crypto';
import {
  availabilityResponse,
  type EndpointTestCheck,
  type EndpointTestView,
  type ProjectMode,
} from '@hummingbird/contracts';
import {
  CreatorRequestError,
  type CreatorRequestContext,
  type CreatorService,
  type EndpointAvailabilityOutcome,
  type EndpointUrlOutcome,
} from '@hummingbird/providers/commerce';

/** The tenant's own endpoint, as a save needs to see it before replacing it. */
export type StoredCreatorEndpoint = {
  endpointUrl: string;
  endpointSecret: string;
};

export type CreatorEndpointRemoval =
  | { outcome: 'removed' }
  | { outcome: 'not_found' }
  | { outcome: 'referenced'; itemSlugs: string[] };

export type CreatorEndpointCheckoutTarget = {
  mode: ProjectMode;
  url: string;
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
    endpointSecret?: string | undefined;
  }): Promise<string | null>;
  regenerateCreatorEndpointSecret(input: {
    creatorId: string;
    projectId: string;
    connectionId: string;
    actorId: string;
    endpointSecret: string;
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

/** The candidate answered 401 or 403, rejecting the endpoint secret. */
export class CreatorEndpointSecretRejectedError extends Error {
  constructor(message = 'endpoint secret rejected') {
    super(message);
    this.name = 'CreatorEndpointSecretRejectedError';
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

/** Turn the availability test answer into one plain console check. */
export function classifyAvailability(
  mode: ProjectMode | undefined,
  outcome: EndpointAvailabilityOutcome,
): EndpointTestCheck {
  const modeField = mode ? { mode } : {};
  if (outcome.outcome === 'not_answering') {
    return {
      kind: 'availability',
      ...modeField,
      passed: false,
      outcome: 'not_answering',
      message: 'The service is not answering.',
    };
  }
  if (outcome.outcome === 'invalid_response') {
    return {
      kind: 'availability',
      ...modeField,
      passed: false,
      outcome: 'invalid_response',
      message: 'Invalid availability response.',
    };
  }
  if (outcome.outcome === 'status') {
    const status = outcome.status;
    if (status === 401 || status === 403) {
      return {
        kind: 'availability',
        ...modeField,
        passed: false,
        outcome: 'endpoint_secret_rejected',
        status,
        message: `Endpoint secret rejected (${status}).`,
      };
    }
    const detail =
      status === 404
        ? ' — no availability route'
        : status >= 500
          ? ' — service error'
          : '';
    return {
      kind: 'availability',
      ...modeField,
      passed: false,
      outcome: 'wrong_status',
      status,
      message: `Wrong status ${status}${detail}.`,
    };
  }
  const parsed = availabilityResponse.safeParse(outcome.body);
  if (!parsed.success) {
    return {
      kind: 'availability',
      ...modeField,
      passed: false,
      outcome: 'invalid_response',
      message: 'Invalid availability response.',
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
  const reason = parsed.data.reason?.trim() ?? '';
  return {
    kind: 'availability',
    ...modeField,
    passed: false,
    outcome: 'unavailable',
    message: reason
      ? `The service answered unavailable: ${reason}`
      : 'The service answered unavailable.',
    ...(reason ? { reason } : {}),
  };
}

/** Turn one checkout URL status answer into one plain console check. */
export function classifyCheckout(
  mode: ProjectMode,
  outcome: EndpointUrlOutcome,
): EndpointTestCheck {
  const label = mode === 'sandbox' ? 'sandbox' : 'live';
  if (outcome.outcome === 'not_answering' || outcome.status < 100) {
    return {
      kind: 'checkout',
      mode,
      passed: false,
      outcome: 'not_answering',
      message: `The ${label} checkout URL is not answering.`,
    };
  }
  if (outcome.status >= 200 && outcome.status < 400) {
    return {
      kind: 'checkout',
      mode,
      passed: true,
      outcome: 'answered',
      status: outcome.status,
      message: `The ${label} checkout URL answered with status ${outcome.status}.`,
    };
  }
  return {
    kind: 'checkout',
    mode,
    passed: false,
    outcome: 'wrong_status',
    status: outcome.status,
    message: `The ${label} checkout URL returned status ${outcome.status}.`,
  };
}

export function createCreatorEndpointUseCases({
  store,
  creator,
  newSecret = () => randomBytes(32).toString('base64url'),
}: CreatorEndpointDependencies) {
  return {
    /**
     * Save the creator's own endpoint. The candidate is asked before anything
     * is written. A new endpoint gets a generated endpoint secret that is
     * returned once; a replace probes with the stored secret and keeps it.
     */
    async save(input: {
      creatorId: string;
      projectId: string;
      actorId: string;
      connectionId?: string | undefined;
      endpointUrl: string;
      runId?: string | undefined;
    }): Promise<{ id: string; endpointSecret?: string }> {
      let endpointSecret: string;
      let generated = false;
      if (input.connectionId) {
        const stored = await store.forCreatorEndpoint(
          input.creatorId,
          input.projectId,
          input.connectionId,
        );
        if (!stored) throw new CreatorEndpointNotFoundError();
        endpointSecret = stored.endpointSecret;
      } else {
        endpointSecret = newSecret();
        generated = true;
      }
      const context =
        (await store.projectContext?.(input.creatorId, input.projectId)) ?? {};
      try {
        await creator.probeEndpoint({
          endpointUrl: input.endpointUrl,
          bearerToken: endpointSecret,
          ...requestContext(context),
          runId: input.runId,
        });
      } catch (error) {
        // The reason is the caller's to name, never the secret, and the store
        // is untouched: nothing is written when the candidate does not answer
        // or rejects the endpoint secret.
        if (
          error instanceof CreatorRequestError &&
          error.kind === 'http_status' &&
          (error.status === 401 || error.status === 403)
        )
          throw new CreatorEndpointSecretRejectedError();
        throw new CreatorEndpointUnreachableError();
      }
      const id = await store.saveCreatorEndpoint({
        creatorId: input.creatorId,
        projectId: input.projectId,
        actorId: input.actorId,
        ...(input.connectionId ? { connectionId: input.connectionId } : {}),
        endpointUrl: input.endpointUrl,
        ...(generated ? { endpointSecret } : {}),
      });
      if (!id) throw new CreatorEndpointNotFoundError();
      return generated ? { id, endpointSecret } : { id };
    },

    /**
     * Generate a new endpoint secret for a stored endpoint and keep the stored
     * URL. The old secret stops being sent at once; the new one is returned
     * once. No probe runs because the stored endpoint is already reachable.
     */
    async regenerateSecret(input: {
      creatorId: string;
      projectId: string;
      connectionId: string;
      actorId: string;
    }): Promise<{ id: string; endpointSecret: string }> {
      const endpointSecret = newSecret();
      const id = await store.regenerateCreatorEndpointSecret({
        creatorId: input.creatorId,
        projectId: input.projectId,
        connectionId: input.connectionId,
        actorId: input.actorId,
        endpointSecret,
      });
      if (!id) throw new CreatorEndpointNotFoundError();
      return { id, endpointSecret };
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
     * stored endpoint secret and active mode context, plus each configured
     * Provider checkout URL. Every answer is reported as a plain check.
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
        bearerToken: stored.endpointSecret,
        ...requestContext(context),
        checkoutUrls: checkoutTargets.map((target) => target.url),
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
