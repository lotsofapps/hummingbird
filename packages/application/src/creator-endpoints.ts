import type {
  CreatorRequestContext,
  CreatorService,
} from '@hummingbird/providers/commerce';

/** The tenant's own endpoint, as a save needs to see it before replacing it. */
export type StoredCreatorEndpoint = {
  endpointUrl: string;
  bearerToken: string;
};

export type CreatorEndpointRemoval =
  | { outcome: 'removed' }
  | { outcome: 'not_found' }
  | { outcome: 'referenced'; itemSlugs: string[] };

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
    bearerToken?: string | undefined;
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
  ): Promise<CreatorRequestContext>;
};

export type CreatorEndpointDependencies = {
  store: CreatorEndpointStore;
  creator: Pick<CreatorService, 'probeEndpoint' | 'fetchMetadata'>;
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

/** An item still names the endpoint, so removing it would break that item. */
export class CreatorEndpointInUseError extends Error {
  constructor(readonly itemSlugs: readonly string[]) {
    super(`an item still names this endpoint: ${itemSlugs.join(', ')}`);
    this.name = 'CreatorEndpointInUseError';
  }
}

export function createCreatorEndpointUseCases({
  store,
  creator,
}: CreatorEndpointDependencies) {
  return {
    /**
     * Save the creator's own endpoint. The candidate is asked before anything is
     * written, and a replace reuses the stored token when the creator did not
     * retype one: the token is write-only, so leaving it out is the common case.
     */
    async save(input: {
      creatorId: string;
      projectId: string;
      actorId: string;
      connectionId?: string | undefined;
      endpointUrl: string;
      bearerToken?: string | undefined;
      runId?: string | undefined;
    }): Promise<{ id: string }> {
      const stored = input.connectionId
        ? await store.forCreatorEndpoint(
            input.creatorId,
            input.projectId,
            input.connectionId,
          )
        : null;
      if (input.connectionId && !stored)
        throw new CreatorEndpointNotFoundError();
      const token = input.bearerToken ?? stored?.bearerToken;
      if (!token)
        throw new CreatorEndpointNotFoundError(
          'a bearer token is required to attach an endpoint',
        );
      const context =
        (await store.projectContext?.(input.creatorId, input.projectId)) ?? {};
      try {
        await creator.probeEndpoint({
          endpointUrl: input.endpointUrl,
          bearerToken: token,
          ...context,
          runId: input.runId,
        });
      } catch {
        // The reason is the caller's to name, never the token, and the store is
        // untouched: nothing is written when the candidate does not answer.
        throw new CreatorEndpointUnreachableError();
      }
      const id = await store.saveCreatorEndpoint(input);
      if (!id) throw new CreatorEndpointNotFoundError();
      return { id };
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
     * Ask the stored endpoint the same reachability question a save asks,
     * with the stored bearer. Any HTTP status is an answer; only no answer at
     * all is a failure. Nothing is written.
     */
    async probe(input: {
      creatorId: string;
      projectId: string;
      connectionId: string;
      runId?: string | undefined;
    }): Promise<{ reachable: true }> {
      const stored = await store.forCreatorEndpoint(
        input.creatorId,
        input.projectId,
        input.connectionId,
      );
      if (!stored) throw new CreatorEndpointNotFoundError();
      const context =
        (await store.projectContext?.(input.creatorId, input.projectId)) ?? {};
      try {
        await creator.probeEndpoint({
          endpointUrl: stored.endpointUrl,
          bearerToken: stored.bearerToken,
          ...context,
          runId: input.runId,
        });
      } catch {
        throw new CreatorEndpointUnreachableError(
          'creator endpoint did not answer',
        );
      }
      return { reachable: true };
    },

    /**
     * Read the display metadata the creator endpoint serves for one product
     * reference. The item form pre-fills from it; nothing is written, and the
     * creator still saves the form to change the item.
     */
    async readMetadata(input: {
      creatorId: string;
      projectId: string;
      creatorConnectionId: string;
      productRef: string;
      runId?: string | undefined;
    }): Promise<{ name: string; description: string; image_url: string }> {
      const stored = await store.forCreatorEndpoint(
        input.creatorId,
        input.projectId,
        input.creatorConnectionId,
      );
      if (!stored) throw new CreatorEndpointNotFoundError();
      const context =
        (await store.projectContext?.(input.creatorId, input.projectId)) ?? {};
      try {
        const fetched = await creator.fetchMetadata({
          connectionId: input.creatorConnectionId,
          productRef: input.productRef,
          ...context,
          runId: input.runId,
        });
        return {
          name: fetched.name,
          description: fetched.description,
          image_url: fetched.image_url,
        };
      } catch {
        throw new CreatorEndpointUnreachableError(
          'creator metadata did not answer',
        );
      }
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
