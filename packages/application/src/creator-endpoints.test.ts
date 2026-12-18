import { describe, expect, it, vi } from 'vitest';
import {
  CreatorEndpointInUseError,
  CreatorEndpointNotFoundError,
  CreatorEndpointUnreachableError,
  createCreatorEndpointUseCases,
} from './creator-endpoints.js';

function store(overrides: Record<string, unknown> = {}) {
  return {
    forCreatorEndpoint: vi.fn(async () => ({
      endpointUrl: 'https://old.example/api',
      endpointSecret: 'old-secret',
    })),
    saveCreatorEndpoint: vi.fn(async () => 'connection-1'),
    regenerateCreatorEndpointSecret: vi.fn(async () => 'connection-1'),
    removeCreatorEndpoint: vi.fn(async () => ({ outcome: 'removed' as const })),
    setDisplayName: vi.fn(async () => {}),
    ...overrides,
  };
}

describe('creator endpoint guard', () => {
  it('generates an endpoint secret, probes with it and stores it once', async () => {
    const endpointStore = store();
    const probeEndpoint = vi.fn(async () => {});
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint },
      newSecret: () => 'generated-secret-1',
    });

    await expect(
      useCases.save({
        creatorId: 'creator-1',
        projectId: 'project-1',
        actorId: 'creator-1',
        endpointUrl: 'https://new.example/api',
      }),
    ).resolves.toEqual({
      id: 'connection-1',
      endpointSecret: 'generated-secret-1',
    });
    expect(probeEndpoint).toHaveBeenCalledWith({
      endpointUrl: 'https://new.example/api',
      bearerToken: 'generated-secret-1',
      runId: undefined,
    });
    expect(endpointStore.saveCreatorEndpoint).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      projectId: 'project-1',
      actorId: 'creator-1',
      endpointUrl: 'https://new.example/api',
      endpointSecret: 'generated-secret-1',
    });
  });

  it('stores nothing when the candidate is unreachable', async () => {
    const endpointStore = store();
    const probeEndpoint = vi.fn(async () => {
      throw new Error('creator request timed out');
    });
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint },
      newSecret: () => 'generated-secret-1',
    });

    await expect(
      useCases.save({
        creatorId: 'creator-1',
        projectId: 'project-1',
        actorId: 'creator-1',
        connectionId: 'connection-1',
        endpointUrl: 'https://new.example/api',
      }),
    ).rejects.toBeInstanceOf(CreatorEndpointUnreachableError);

    // The candidate is asked once, with the stored endpoint secret because
    // the creator does not type one on replace, and nothing is written.
    expect(probeEndpoint).toHaveBeenCalledTimes(1);
    expect(probeEndpoint).toHaveBeenCalledWith({
      endpointUrl: 'https://new.example/api',
      bearerToken: 'old-secret',
      runId: undefined,
    });
    expect(endpointStore.saveCreatorEndpoint).not.toHaveBeenCalled();
    expect(endpointStore.removeCreatorEndpoint).not.toHaveBeenCalled();
  });

  it('replaces the URL with the stored secret and returns no secret', async () => {
    const endpointStore = store();
    const probeEndpoint = vi.fn(async () => {});
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint },
      newSecret: () => 'must-not-be-used',
    });

    await expect(
      useCases.save({
        creatorId: 'creator-1',
        projectId: 'project-1',
        actorId: 'creator-1',
        connectionId: 'connection-1',
        endpointUrl: 'https://new.example/api',
      }),
    ).resolves.toEqual({ id: 'connection-1' });
    expect(probeEndpoint).toHaveBeenCalledWith({
      endpointUrl: 'https://new.example/api',
      bearerToken: 'old-secret',
      runId: undefined,
    });
    expect(endpointStore.saveCreatorEndpoint).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      projectId: 'project-1',
      actorId: 'creator-1',
      connectionId: 'connection-1',
      endpointUrl: 'https://new.example/api',
    });
  });

  it('regenerates the endpoint secret in place without a probe', async () => {
    const endpointStore = store();
    const probeEndpoint = vi.fn(async () => {});
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint },
      newSecret: () => 'generated-secret-2',
    });

    await expect(
      useCases.regenerateSecret({
        creatorId: 'creator-1',
        projectId: 'project-1',
        connectionId: 'connection-1',
        actorId: 'creator-1',
      }),
    ).resolves.toEqual({
      id: 'connection-1',
      endpointSecret: 'generated-secret-2',
    });
    expect(probeEndpoint).not.toHaveBeenCalled();
    expect(endpointStore.regenerateCreatorEndpointSecret).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      projectId: 'project-1',
      connectionId: 'connection-1',
      actorId: 'creator-1',
      endpointSecret: 'generated-secret-2',
    });
  });

  it('answers not found when regenerating another tenant endpoint', async () => {
    const endpointStore = store({
      regenerateCreatorEndpointSecret: vi.fn(async () => null),
    });
    const probeEndpoint = vi.fn(async () => {});
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint },
    });

    await expect(
      useCases.regenerateSecret({
        creatorId: 'creator-1',
        projectId: 'project-1',
        connectionId: 'connection-of-creator-2',
        actorId: 'creator-1',
      }),
    ).rejects.toBeInstanceOf(CreatorEndpointNotFoundError);
    expect(probeEndpoint).not.toHaveBeenCalled();
  });

  it('probes the stored endpoint with its stored secret and writes nothing', async () => {
    const endpointStore = store();
    const probeEndpoint = vi.fn(async () => {});
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint },
    });

    await expect(
      useCases.probe({
        creatorId: 'creator-1',
        projectId: 'project-1',
        connectionId: 'connection-1',
      }),
    ).resolves.toEqual({ reachable: true });
    expect(probeEndpoint).toHaveBeenCalledWith({
      endpointUrl: 'https://old.example/api',
      bearerToken: 'old-secret',
      runId: undefined,
    });
    expect(endpointStore.saveCreatorEndpoint).not.toHaveBeenCalled();
    expect(endpointStore.removeCreatorEndpoint).not.toHaveBeenCalled();
  });

  it('answers unreachable when the stored endpoint does not answer', async () => {
    const useCases = createCreatorEndpointUseCases({
      store: store(),
      creator: {
        probeEndpoint: vi.fn(async () => {
          throw new Error('creator request timed out');
        }),
      },
    });

    await expect(
      useCases.probe({
        creatorId: 'creator-1',
        projectId: 'project-1',
        connectionId: 'connection-1',
      }),
    ).rejects.toBeInstanceOf(CreatorEndpointUnreachableError);
  });

  it('answers not found when the probe names another tenant endpoint', async () => {
    const probeEndpoint = vi.fn();
    const useCases = createCreatorEndpointUseCases({
      store: store({ forCreatorEndpoint: vi.fn(async () => null) }),
      creator: { probeEndpoint },
    });

    await expect(
      useCases.probe({
        creatorId: 'creator-1',
        projectId: 'project-1',
        connectionId: 'connection-of-creator-2',
      }),
    ).rejects.toBeInstanceOf(CreatorEndpointNotFoundError);
    expect(probeEndpoint).not.toHaveBeenCalled();
  });

  it('stores a blank display name as no name', async () => {
    const endpointStore = store();
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint: vi.fn(async () => {}) },
    });

    await expect(
      useCases.setDisplayName({ creatorId: 'creator-1', displayName: '   ' }),
    ).resolves.toEqual({ display_name: null });
    expect(endpointStore.setDisplayName).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      displayName: null,
    });

    await expect(
      useCases.setDisplayName({
        creatorId: 'creator-1',
        displayName: ' Acme ',
      }),
    ).resolves.toEqual({ display_name: 'Acme' });
  });

  it('answers not found for an endpoint another tenant owns', async () => {
    const endpointStore = store({
      forCreatorEndpoint: vi.fn(async () => null),
    });
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint: vi.fn(async () => {}) },
    });

    await expect(
      useCases.save({
        creatorId: 'creator-1',
        projectId: 'project-1',
        actorId: 'creator-1',
        connectionId: 'connection-of-creator-2',
        endpointUrl: 'https://new.example/api',
      }),
    ).rejects.toBeInstanceOf(CreatorEndpointNotFoundError);
    expect(endpointStore.saveCreatorEndpoint).not.toHaveBeenCalled();
  });

  it('names the items that still hold an endpoint instead of removing it', async () => {
    const useCases = createCreatorEndpointUseCases({
      store: store({
        removeCreatorEndpoint: vi.fn(async () => ({
          outcome: 'referenced' as const,
          itemSlugs: ['stg-paid-500'],
        })),
      }),
      creator: { probeEndpoint: vi.fn(async () => {}) },
    });

    await expect(
      useCases.remove({
        creatorId: 'creator-1',
        projectId: 'project-1',
        connectionId: 'connection-1',
        actorId: 'creator-1',
      }),
    ).rejects.toBeInstanceOf(CreatorEndpointInUseError);
  });
});
