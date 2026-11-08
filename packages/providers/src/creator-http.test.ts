import { describe, expect, it, vi } from 'vitest';
import { createCreatorService } from './creator-http.js';
import type { RequestOptions } from 'node:https';

function makeRequester() {
  const request = vi.fn(async (url: URL, options: RequestOptions) => ({
    status: 'unavailable',
    url,
    options,
  }));
  const options = () => {
    const [url, requestOptions] = request.mock.calls[0] ?? [];
    return { hostname: url?.hostname, ...requestOptions };
  };
  return { request, options };
}

describe('Creator HTTP adapter', () => {
  it('pins the connection to the validated public address and keeps TLS verification enabled', async () => {
    const { request, options } = makeRequester();
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      async () => [{ address: '93.184.216.34', family: 4 }],
      request,
    );
    await expect(
      service.reserve({
        connectionId: 'connection-1',
        productRef: 'product-1',
        attemptKey: 'attempt-1',
      }),
    ).resolves.toEqual({ status: 'unavailable' });
    expect(options()).toMatchObject({
      hostname: 'creator.example',
      rejectUnauthorized: true,
      agent: false,
      method: 'POST',
    });
  });

  it('aborts a Creator request when the shared deadline expires', async () => {
    vi.useFakeTimers();
    try {
      const request = vi.fn(
        async (_url: URL, options: RequestOptions): Promise<unknown> =>
          new Promise((_resolve, reject) => {
            options.signal?.addEventListener(
              'abort',
              () => reject(new Error('creator request timed out')),
              { once: true },
            );
          }),
      );
      const service = createCreatorService(
        {
          forCreatorConnection: vi.fn(async () => ({
            endpointUrl: 'https://creator.example/api',
            bearerToken: 'secret-token',
          })),
        },
        async () => [{ address: '93.184.216.34', family: 4 }],
        request,
      );
      const pending = service.reserve({
        connectionId: 'connection-1',
        productRef: 'product-1',
        attemptKey: 'attempt-1',
      });
      const assertion = expect(pending).rejects.toThrow(
        'creator request timed out',
      );
      await vi.advanceTimersByTimeAsync(5_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects a mixed public/private DNS answer set before connecting', async () => {
    const { request } = makeRequester();
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      async () => [
        { address: '93.184.216.34', family: 4 },
        { address: '10.0.0.1', family: 4 },
      ],
      request,
    );
    await expect(
      service.reserve({
        connectionId: 'connection-1',
        productRef: 'product-1',
        attemptKey: 'attempt-1',
      }),
    ).rejects.toThrow('unsafe creator host');
    expect(request).not.toHaveBeenCalled();
  });

  it('posts confirmation to the versioned route with the persisted key', async () => {
    const request = vi.fn(
      async (url: URL, _options: RequestOptions, body: object) => {
        expect(url.pathname).toBe('/api/v1/reservations/confirm');
        expect(body).toEqual({
          reservation_id: 'reservation-1',
          confirmation_key: 'confirmation-1',
        });
        return { status: 'consumed' };
      },
    );
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      async () => [{ address: '93.184.216.34', family: 4 }],
      request,
    );

    await expect(
      service.confirm({
        connectionId: 'connection-1',
        reservationId: 'reservation-1',
        confirmationKey: 'confirmation-1',
      }),
    ).resolves.toBe('consumed');
    expect(request).toHaveBeenCalledOnce();
  });

  it('rejects malformed confirmation responses', async () => {
    const request = vi.fn(async () => ({ status: 'pending' }));
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      async () => [{ address: '93.184.216.34', family: 4 }],
      request,
    );

    await expect(
      service.confirm({
        connectionId: 'connection-1',
        reservationId: 'reservation-1',
        confirmationKey: 'confirmation-1',
      }),
    ).rejects.toThrow('invalid creator confirmation response');
  });

  it.each([
    ['an unknown status', { status: 'unknown' }],
    ['a pending status', { status: 'pending' }],
    ['an empty body', {}],
  ])('rejects a reservation response with %s', async (_case, body) => {
    const request = vi.fn(async () => body);
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      async () => [{ address: '93.184.216.34', family: 4 }],
      request,
    );

    await expect(
      service.reserve({
        connectionId: 'connection-1',
        productRef: 'product-1',
        attemptKey: 'attempt-1',
      }),
    ).rejects.toThrow('invalid creator reservation response');
  });

  it('fetches display metadata for the configured product reference', async () => {
    const request = vi.fn(
      async (url: URL, _options: RequestOptions, body: object) => {
        expect(url.pathname).toBe('/api/v1/metadata');
        expect(body).toEqual({ product_ref: 'product-1' });
        return {
          product_ref: 'product-1',
          name: 'Starter',
          description: 'A starter plan',
          image_url: 'https://img.example/starter.png',
        };
      },
    );
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      async () => [{ address: '93.184.216.34', family: 4 }],
      request,
    );

    await expect(
      service.fetchMetadata({
        connectionId: 'connection-1',
        productRef: 'product-1',
      }),
    ).resolves.toEqual({
      product_ref: 'product-1',
      name: 'Starter',
      description: 'A starter plan',
      image_url: 'https://img.example/starter.png',
    });
    expect(request).toHaveBeenCalledOnce();
  });

  it('rejects metadata for a different product reference', async () => {
    const request = vi.fn(async () => ({
      product_ref: 'product-2',
      name: 'Starter',
      description: 'A starter plan',
      image_url: 'https://img.example/starter.png',
    }));
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      async () => [{ address: '93.184.216.34', family: 4 }],
      request,
    );

    await expect(
      service.fetchMetadata({
        connectionId: 'connection-1',
        productRef: 'product-1',
      }),
    ).rejects.toThrow('invalid creator metadata response');
  });

  it('rejects malformed metadata', async () => {
    const request = vi.fn(async () => ({
      product_ref: 'product-1',
      name: '',
    }));
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      async () => [{ address: '93.184.216.34', family: 4 }],
      request,
    );

    await expect(
      service.fetchMetadata({
        connectionId: 'connection-1',
        productRef: 'product-1',
      }),
    ).rejects.toThrow('invalid creator metadata response');
  });

  it.each(['64:ff9b::1', '2001::1', '2002::1', '3fff::1'])(
    'rejects special-use IPv6 %s',
    async (address) => {
      const { request } = makeRequester();
      const service = createCreatorService(
        {
          forCreatorConnection: vi.fn(async () => ({
            endpointUrl: 'https://creator.example/api',
            bearerToken: 'secret-token',
          })),
        },
        async () => [{ address, family: 6 }],
        request,
      );

      await expect(
        service.reserve({
          connectionId: 'connection-1',
          productRef: 'product-1',
          attemptKey: 'attempt-1',
        }),
      ).rejects.toThrow('unsafe creator host');
      expect(request).not.toHaveBeenCalled();
    },
  );

  it('rejects an unsafe endpoint before DNS resolution', async () => {
    const { request } = makeRequester();
    const resolveHost = vi.fn();
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'http://127.0.0.1/api',
          bearerToken: 'secret-token',
        })),
      },
      resolveHost,
      request,
    );
    await expect(
      service.reserve({
        connectionId: 'connection-1',
        productRef: 'product-1',
        attemptKey: 'attempt-1',
      }),
    ).rejects.toThrow('unsafe creator endpoint');
    expect(resolveHost).not.toHaveBeenCalled();
  });
});
