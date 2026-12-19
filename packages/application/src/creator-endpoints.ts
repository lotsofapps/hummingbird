import { randomBytes } from 'node:crypto';
import type {
  CreatorRequestContext,
  CreatorService,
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
  ): Promise<CreatorRequestContext>;
};

export type CreatorEndpointDependencies = {
  store: CreatorEndpointStore;
  creator: Pick<CreatorService, 'probeEndpoint'>;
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
          ...context,
          runId: input.runId,
        });
      } catch {
        // The reason is the caller's to name, never the secret, and the store
        // is untouched: nothing is written when the candidate does not answer.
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
     * Ask the stored endpoint the same reachability question a save asks,
     * with the stored endpoint secret. Any HTTP status is an answer; only no
     * answer at all is a failure. Nothing is written.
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
          bearerToken: stored.endpointSecret,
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
