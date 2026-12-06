import { describe, expect, it, vi } from 'vitest';
import {
  createProviderConnectionUseCases,
  ProviderConnectionInUseError,
  ProviderConnectionInputError,
  ProviderConnectionNotFoundError,
  type ProviderConnectionStore,
} from './provider-connections.js';

const input = {
  creatorId: 'creator-1',
  provider: 'stripe' as const,
  providerAccountId: 'acct_1',
  checkoutUrl: 'https://checkout.example.com/pay',
  notificationSecret: 'notify-secret',
  actorId: 'creator-1',
};

function fixture() {
  const store: ProviderConnectionStore = {
    attachOwnedConnection: vi.fn<
      ProviderConnectionStore['attachOwnedConnection']
    >(async () => 'connection-1'),
    retireOwnedConnection: vi.fn<
      ProviderConnectionStore['retireOwnedConnection']
    >(async () => ({ outcome: 'retired' })),
    rotateOwnedConnection: vi.fn<
      ProviderConnectionStore['rotateOwnedConnection']
    >(async () => ({ outcome: 'rotated', id: 'connection-2' })),
  };
  return { useCases: createProviderConnectionUseCases({ store }), store };
}

describe('provider connection use cases', () => {
  it('attaches the creator account with the checkout page, never a write key', async () => {
    const { useCases, store } = fixture();
    expect(await useCases.attach(input)).toEqual({ id: 'connection-1' });
    expect(store.attachOwnedConnection).toHaveBeenCalledWith({
      ...input,
      checkoutUrl: 'https://checkout.example.com/pay',
    });
  });

  it('attaches with no account id, checkout page or secret', async () => {
    const { useCases, store } = fixture();
    expect(
      await useCases.attach({
        creatorId: 'creator-1',
        provider: 'paddle',
        actorId: 'creator-1',
      }),
    ).toEqual({ id: 'connection-1' });
    expect(store.attachOwnedConnection).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      provider: 'paddle',
      checkoutUrl: undefined,
      actorId: 'creator-1',
    });
  });

  it('rotates without a checkout page and leaves the store to carry identity', async () => {
    const { useCases, store } = fixture();
    await useCases.rotate({
      creatorId: 'creator-1',
      connectionId: 'connection-1',
      notificationSecret: 'notify-2',
      actorId: 'creator-1',
    });
    expect(store.rotateOwnedConnection).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      connectionId: 'connection-1',
      notificationSecret: 'notify-2',
      actorId: 'creator-1',
      checkoutUrl: undefined,
    });
  });

  it('refuses a plain HTTP checkout page before the store is called', async () => {
    const { useCases, store } = fixture();
    await expect(
      useCases.attach({ ...input, checkoutUrl: 'http://checkout.example.com' }),
    ).rejects.toThrow(ProviderConnectionInputError);
    expect(store.attachOwnedConnection).not.toHaveBeenCalled();
  });

  it('refuses a URL carrying credentials', async () => {
    const { useCases, store } = fixture();
    await expect(
      useCases.attach({
        ...input,
        checkoutUrl: 'https://user:pass@checkout.example.com',
      }),
    ).rejects.toThrow(ProviderConnectionInputError);
    expect(store.attachOwnedConnection).not.toHaveBeenCalled();
  });

  it('retires the connection when no item names it', async () => {
    const { useCases } = fixture();
    expect(
      await useCases.retire({
        creatorId: 'creator-1',
        connectionId: 'connection-1',
        actorId: 'creator-1',
      }),
    ).toEqual({ id: 'connection-1' });
  });

  it('answers with the item slugs and removes nothing', async () => {
    const { useCases, store } = fixture();
    vi.mocked(store.retireOwnedConnection).mockResolvedValueOnce({
      outcome: 'referenced',
      itemSlugs: ['starter', 'team'],
    });
    await expect(
      useCases
        .retire({
          creatorId: 'creator-1',
          connectionId: 'connection-1',
          actorId: 'creator-1',
        })
        .catch((error: unknown) => {
          expect(error).toBeInstanceOf(ProviderConnectionInUseError);
          expect(error).toMatchObject({ itemSlugs: ['starter', 'team'] });
          throw error;
        }),
    ).rejects.toBeInstanceOf(ProviderConnectionInUseError);
  });

  it('answers not found for another tenant connection', async () => {
    const { useCases, store } = fixture();
    vi.mocked(store.retireOwnedConnection).mockResolvedValueOnce({
      outcome: 'not_found',
    });
    await expect(
      useCases.retire({
        creatorId: 'creator-1',
        connectionId: 'other',
        actorId: 'creator-1',
      }),
    ).rejects.toThrow(ProviderConnectionNotFoundError);
  });
});
