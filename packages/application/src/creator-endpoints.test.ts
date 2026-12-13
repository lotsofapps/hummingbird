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
      bearerToken: 'old-token',
    })),
    saveCreatorEndpoint: vi.fn(async () => 'connection-1'),
    removeCreatorEndpoint: vi.fn(async () => ({ outcome: 'removed' as const })),
    setDisplayName: vi.fn(async () => {}),
    ...overrides,
  };
}

describe('creator endpoint guard', () => {
  it('stores nothing when the candidate is unreachable', async () => {
    const endpointStore = store();
    const probeEndpoint = vi.fn(async () => {
      throw new Error('creator request timed out');
    });
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint, fetchMetadata: vi.fn() },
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

    // The candidate is asked once, with the stored token because the creator did
    // not retype one, and the store is never called: nothing is written.
    expect(probeEndpoint).toHaveBeenCalledTimes(1);
    expect(probeEndpoint).toHaveBeenCalledWith({
      endpointUrl: 'https://new.example/api',
      bearerToken: 'old-token',
      runId: undefined,
    });
    expect(endpointStore.saveCreatorEndpoint).not.toHaveBeenCalled();
    expect(endpointStore.removeCreatorEndpoint).not.toHaveBeenCalled();
  });

  it('probes the stored endpoint with its stored token and writes nothing', async () => {
    const endpointStore = store();
    const probeEndpoint = vi.fn(async () => {});
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: { probeEndpoint, fetchMetadata: vi.fn() },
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
      bearerToken: 'old-token',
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
        fetchMetadata: vi.fn(),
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
      creator: { probeEndpoint, fetchMetadata: vi.fn() },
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
      creator: {
        probeEndpoint: vi.fn(async () => {}),
        fetchMetadata: vi.fn(async () => ({
          product_ref: 'item-1',
          name: 'Item',
          description: '',
          image_url: 'https://img.example/item.png',
        })),
      },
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
      creator: { probeEndpoint: vi.fn(async () => {}), fetchMetadata: vi.fn() },
    });

    await expect(
      useCases.save({
        creatorId: 'creator-1',
        projectId: 'project-1',
        actorId: 'creator-1',
        connectionId: 'connection-of-creator-2',
        endpointUrl: 'https://new.example/api',
        bearerToken: 'token-1',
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
      creator: { probeEndpoint: vi.fn(async () => {}), fetchMetadata: vi.fn() },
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

  it('reads display metadata from the stored endpoint without writing', async () => {
    const endpointStore = store();
    const fetchMetadata = vi.fn(async () => ({
      product_ref: 'cover-1',
      name: 'Album cover',
      description: 'One cover, rendered',
      image_url: 'https://img.example/cover.png',
      extra: 'not part of the preview',
    }));
    const useCases = createCreatorEndpointUseCases({
      store: endpointStore,
      creator: {
        probeEndpoint: vi.fn(async () => {}),
        fetchMetadata,
      },
    });

    await expect(
      useCases.readMetadata({
        creatorId: 'creator-1',
        projectId: 'project-1',
        creatorConnectionId: 'connection-1',
        productRef: 'cover-1',
      }),
    ).resolves.toEqual({
      name: 'Album cover',
      description: 'One cover, rendered',
      image_url: 'https://img.example/cover.png',
    });
    expect(fetchMetadata).toHaveBeenCalledWith({
      connectionId: 'connection-1',
      productRef: 'cover-1',
      runId: undefined,
    });
    expect(endpointStore.saveCreatorEndpoint).not.toHaveBeenCalled();
  });

  it('answers not found when the connection does not belong to the tenant', async () => {
    const fetchMetadata = vi.fn();
    const useCases = createCreatorEndpointUseCases({
      store: store({ forCreatorEndpoint: vi.fn(async () => null) }),
      creator: { probeEndpoint: vi.fn(async () => {}), fetchMetadata },
    });

    await expect(
      useCases.readMetadata({
        creatorId: 'creator-1',
        projectId: 'project-1',
        creatorConnectionId: 'connection-of-creator-2',
        productRef: 'cover-1',
      }),
    ).rejects.toBeInstanceOf(CreatorEndpointNotFoundError);
    expect(fetchMetadata).not.toHaveBeenCalled();
  });

  it('answers unreachable when the endpoint does not serve metadata', async () => {
    const useCases = createCreatorEndpointUseCases({
      store: store(),
      creator: {
        probeEndpoint: vi.fn(async () => {}),
        fetchMetadata: vi.fn(async () => {
          throw new Error('creator request timed out');
        }),
      },
    });

    await expect(
      useCases.readMetadata({
        creatorId: 'creator-1',
        projectId: 'project-1',
        creatorConnectionId: 'connection-1',
        productRef: 'cover-1',
      }),
    ).rejects.toBeInstanceOf(CreatorEndpointUnreachableError);
  });
});
