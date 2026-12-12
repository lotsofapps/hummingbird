import type { ProviderConnectionView } from '@hummingbird/contracts';

export type OwnedProviderConnectionInput = {
  creatorId: string;
  provider: ProviderConnectionView['provider'];
  providerAccountId?: string | undefined;
  checkoutUrl?: string | undefined;
  notificationSecret?: string | undefined;
  transactionReadKey?: string | undefined;
  actorId: string;
};

export type ProviderConnectionStore = {
  attachOwnedConnection(input: OwnedProviderConnectionInput): Promise<string>;
  retireOwnedConnection(input: {
    creatorId: string;
    connectionId: string;
    actorId: string;
  }): Promise<
    | { outcome: 'retired' }
    | { outcome: 'not_found' }
    | { outcome: 'referenced'; itemSlugs: string[] }
  >;
  rotateOwnedConnection(input: {
    creatorId: string;
    connectionId: string;
    providerAccountId?: string | undefined;
    checkoutUrl?: string | undefined;
    notificationSecret?: string | undefined;
    transactionReadKey?: string | undefined;
    actorId: string;
  }): Promise<{ outcome: 'rotated'; id: string } | { outcome: 'not_found' }>;
};

/** An item still names the connection, so retiring it would break that item. */
export class ProviderConnectionInUseError extends Error {
  constructor(readonly itemSlugs: readonly string[]) {
    super(`an item still names this connection: ${itemSlugs.join(', ')}`);
    this.name = 'ProviderConnectionInUseError';
  }
}

export class ProviderConnectionNotFoundError extends Error {
  constructor(message = 'provider connection not found') {
    super(message);
    this.name = 'ProviderConnectionNotFoundError';
  }
}

export class ProviderConnectionInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProviderConnectionInputError';
  }
}

function httpsUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ProviderConnectionInputError('checkout page must be a URL');
  }
  if (url.protocol !== 'https:')
    throw new ProviderConnectionInputError(
      'checkout page must be HTTPS without credentials',
    );
  if (url.username || url.password)
    throw new ProviderConnectionInputError(
      'checkout page must be HTTPS without credentials',
    );
  return url.toString();
}

/** Only a supplied page is checked; leaving it out is a valid empty connection. */
function optionalHttpsUrl(value: string | undefined): string | undefined {
  return value === undefined ? undefined : httpsUrl(value);
}

export function createProviderConnectionUseCases({
  store,
}: {
  store: ProviderConnectionStore;
}) {
  return {
    async attach(input: OwnedProviderConnectionInput): Promise<{ id: string }> {
      const id = await store.attachOwnedConnection({
        ...input,
        checkoutUrl: optionalHttpsUrl(input.checkoutUrl),
      });
      return { id };
    },

    async retire(input: {
      creatorId: string;
      connectionId: string;
      actorId: string;
    }): Promise<{ id: string }> {
      const result = await store.retireOwnedConnection(input);
      if (result.outcome === 'not_found')
        throw new ProviderConnectionNotFoundError();
      if (result.outcome === 'referenced')
        throw new ProviderConnectionInUseError(result.itemSlugs);
      return { id: input.connectionId };
    },

    /**
     * Replace the connection's identity fields. The store does it as one
     * transaction: insert the replacement, repoint items, retire the old row.
     */
    async rotate(input: {
      creatorId: string;
      connectionId: string;
      providerAccountId?: string | undefined;
      checkoutUrl?: string | undefined;
      notificationSecret?: string | undefined;
      transactionReadKey?: string | undefined;
      actorId: string;
    }): Promise<{ id: string }> {
      const result = await store.rotateOwnedConnection({
        ...input,
        checkoutUrl: optionalHttpsUrl(input.checkoutUrl),
      });
      if (result.outcome === 'not_found')
        throw new ProviderConnectionNotFoundError();
      return { id: result.id };
    },
  };
}

export type ProviderConnectionUseCases = ReturnType<
  typeof createProviderConnectionUseCases
>;
