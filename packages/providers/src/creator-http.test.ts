import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { createCreatorService } from './creator-http.js';
import { CreatorRequestError } from './commerce.js';
import { parseCreatorEndpointAllowlist } from './creator-endpoint-allowlist.js';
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

describe('providers creator http', () => {
  it('pins the connection to the validated public address and keeps TLS verification enabled', async () => {
    const { request, options } = makeRequester();
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
      },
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
        {
          resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
          request,
        },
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
      {
        resolveHost: async () => [
          { address: '93.184.216.34', family: 4 },
          { address: '10.0.0.1', family: 4 },
        ],
        request,
      },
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
          mode: 'live',
          params: {},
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
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
      },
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
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
      },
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
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
      },
    );

    await expect(
      service.reserve({
        connectionId: 'connection-1',
        productRef: 'product-1',
        attemptKey: 'attempt-1',
      }),
    ).rejects.toThrow('invalid creator reservation response');
  });

  it('asks availability for the configured product reference', async () => {
    const request = vi.fn(
      async (url: URL, _options: RequestOptions, body: object) => {
        expect(url.pathname).toBe('/api/v1/availability');
        expect(body).toEqual({
          product_ref: 'product-1',
          mode: 'live',
          params: {},
        });
        return { available: true };
      },
    );
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
      },
    );

    await expect(
      service.checkAvailability({
        connectionId: 'connection-1',
        productRef: 'product-1',
      }),
    ).resolves.toEqual({ available: true });
    expect(request).toHaveBeenCalledOnce();
  });

  it('returns an unavailable answer with its reason', async () => {
    const request = vi.fn(async () => ({
      available: false,
      reason: '  sold out for today  ',
    }));
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
      },
    );

    await expect(
      service.checkAvailability({
        connectionId: 'connection-1',
        productRef: 'product-1',
      }),
    ).resolves.toEqual({ available: false, reason: 'sold out for today' });
  });

  it('joins every request path to an endpoint saved with a trailing slash', async () => {
    const paths: string[] = [];
    const request = vi.fn(async (url: URL): Promise<unknown> => {
      paths.push(url.pathname);
      if (url.pathname === '/api/v1/availability') return { available: true };
      if (url.pathname === '/api/v1/reservations')
        return { status: 'unavailable' };
      return { status: 'consumed' };
    });
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api/',
          bearerToken: 'secret-token',
        })),
      },
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
      },
    );

    await service.checkAvailability({
      connectionId: 'connection-1',
      productRef: 'product-1',
    });
    await service.reserve({
      connectionId: 'connection-1',
      productRef: 'product-1',
      attemptKey: 'attempt-1',
    });
    await service.confirm({
      connectionId: 'connection-1',
      reservationId: 'reservation-1',
      confirmationKey: 'confirmation-1',
    });
    expect(paths).toEqual([
      '/api/v1/availability',
      '/api/v1/reservations',
      '/api/v1/reservations/confirm',
    ]);
  });

  it('rejects malformed availability', async () => {
    const request = vi.fn(async () => ({
      available: 'yes',
    }));
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
      },
    );

    await expect(
      service.checkAvailability({
        connectionId: 'connection-1',
        productRef: 'product-1',
      }),
    ).rejects.toMatchObject({
      name: 'CreatorRequestError',
      kind: 'invalid_response',
      message: 'invalid creator availability response',
    });
  });

  it.each([404, 401, 500])(
    'carries the creator HTTP status %i out of the provider',
    async (status) => {
      const server = createServer((request, response) => {
        request.resume();
        request.on('end', () => {
          response.writeHead(status, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ error: 'no' }));
        });
      });
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      );
      const { port } = server.address() as AddressInfo;
      try {
        const service = createCreatorService(
          {
            forCreatorConnection: vi.fn(async () => ({
              endpointUrl: `http://127.0.0.1:${port}/creator`,
              bearerToken: 'secret-token',
            })),
          },
          {
            allowlist: parseCreatorEndpointAllowlist(
              `http://127.0.0.1:${port}`,
            ),
          },
        );
        const error = await service
          .checkAvailability({
            connectionId: 'connection-1',
            productRef: 'product-1',
          })
          .catch((failure: unknown) => failure);
        expect(error).toBeInstanceOf(CreatorRequestError);
        expect(error).toMatchObject({
          kind: 'http_status',
          status,
          message: `creator request failed with status ${status}`,
        });
        expect(JSON.stringify(error)).not.toContain('secret-token');
      } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  );

  it('classifies a network failure as unreachable', async () => {
    const request = vi.fn(async () => {
      const error = new Error('connect ECONNREFUSED 93.184.216.34:443');
      Object.assign(error, { code: 'ECONNREFUSED' });
      throw error;
    });
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
      },
    );

    await expect(
      service.checkAvailability({
        connectionId: 'connection-1',
        productRef: 'product-1',
      }),
    ).rejects.toMatchObject({
      name: 'CreatorRequestError',
      kind: 'unreachable',
      message: 'could not reach creator service (ECONNREFUSED)',
    });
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
        {
          resolveHost: async () => [{ address, family: 6 }],
          request,
        },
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
      { resolveHost, request },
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

  it('refuses loopback for an origin the allowlist does not name', async () => {
    const { request } = makeRequester();
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'http://127.0.0.1:4100/creator',
          bearerToken: 'secret-token',
        })),
      },
      {
        allowlist: parseCreatorEndpointAllowlist('http://127.0.0.1:4101'),
        request,
      },
    );
    await expect(
      service.reserve({
        connectionId: 'connection-1',
        productRef: 'product-1',
        attemptKey: 'attempt-1',
      }),
    ).rejects.toThrow('unsafe creator endpoint');
    expect(request).not.toHaveBeenCalled();
  });

  it('refuses endpoint credentials even when the origin is allowlisted', async () => {
    const { request } = makeRequester();
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'http://user:pass@127.0.0.1:4100/creator',
          bearerToken: 'secret-token',
        })),
      },
      {
        allowlist: parseCreatorEndpointAllowlist('http://127.0.0.1:4100'),
        request,
      },
    );
    await expect(
      service.reserve({
        connectionId: 'connection-1',
        productRef: 'product-1',
        attemptKey: 'attempt-1',
      }),
    ).rejects.toThrow('unsafe creator endpoint');
    expect(request).not.toHaveBeenCalled();
  });

  it('calls an allowlisted loopback endpoint over HTTP with a pinned address', async () => {
    const { request, options } = makeRequester();
    const resolveHost = vi.fn(async () => [
      { address: '93.184.216.34', family: 4 },
    ]);
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'http://127.0.0.1:4100/creator',
          bearerToken: 'secret-token',
        })),
      },
      {
        allowlist: parseCreatorEndpointAllowlist('http://127.0.0.1:4100'),
        resolveHost,
        request,
      },
    );

    await expect(
      service.reserve({
        connectionId: 'connection-1',
        productRef: 'product-1',
        attemptKey: 'attempt-1',
      }),
    ).resolves.toEqual({ status: 'unavailable' });
    // The allowlisted origin resolves without the public-address check.
    expect(resolveHost).not.toHaveBeenCalled();
    expect(options()).toMatchObject({
      hostname: '127.0.0.1',
      agent: false,
      method: 'POST',
    });
  });

  it('sends the run id to the creator service and logs it with the answer', async () => {
    let received: string | undefined;
    const server = createServer((request, response) => {
      received = request.headers['x-run-id'] as string | undefined;
      request.resume();
      request.on('end', () => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            status: 'reserved',
            reservation_id: 'reservation-1',
            expires_at: '2026-02-01T00:10:00Z',
          }),
        );
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = server.address() as AddressInfo;
    const lines: Record<string, unknown>[] = [];
    try {
      const service = createCreatorService(
        {
          forCreatorConnection: vi.fn(async () => ({
            endpointUrl: `http://127.0.0.1:${port}/creator`,
            bearerToken: 'secret-token',
          })),
        },
        {
          allowlist: parseCreatorEndpointAllowlist(`http://127.0.0.1:${port}`),
          log: (line) => lines.push(line),
        },
      );

      await expect(
        service.reserve({
          connectionId: 'connection-1',
          productRef: 'product-1',
          attemptKey: 'attempt-1',
          runId: 'run-52',
        }),
      ).resolves.toEqual({
        status: 'reserved',
        reservationId: 'reservation-1',
        expiresAt: new Date('2026-02-01T00:10:00Z'),
      });
      expect(received).toBe('run-52');
      expect(lines).toEqual([
        {
          event: 'creator.request',
          run_id: 'run-52',
          operation: 'reserve',
          outcome: 'reserved',
        },
      ]);
      expect(JSON.stringify(lines)).not.toContain('secret-token');
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('refuses a forbidden IP literal through the default resolver', async () => {
    const service = createCreatorService({
      forCreatorConnection: vi.fn(async () => ({
        endpointUrl: 'https://127.0.0.1:4100/creator',
        bearerToken: 'secret-token',
      })),
    });
    await expect(
      service.reserve({
        connectionId: 'connection-1',
        productRef: 'product-1',
        attemptKey: 'attempt-1',
      }),
    ).rejects.toThrow('unsafe creator host');
  });

  it('classifies a refused connection from the default requester as unreachable', async () => {
    const server = createServer();
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = server.address() as AddressInfo;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: `http://127.0.0.1:${port}/creator`,
          bearerToken: 'secret-token',
        })),
      },
      {
        allowlist: parseCreatorEndpointAllowlist(`http://127.0.0.1:${port}`),
      },
    );
    const error = await service
      .checkAvailability({ connectionId: 'connection-1', productRef: 'p' })
      .catch((failure: unknown) => failure);
    expect(error).toMatchObject({
      name: 'CreatorRequestError',
      kind: 'unreachable',
    });
  });

  it('reaches a live allowlisted stub over HTTP', async () => {
    const server = createServer((request, response) => {
      request.resume();
      request.on('end', () => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ available: true }));
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = server.address() as AddressInfo;
    try {
      const service = createCreatorService(
        {
          forCreatorConnection: vi.fn(async () => ({
            endpointUrl: `http://127.0.0.1:${port}/creator`,
            bearerToken: 'secret-token',
          })),
        },
        {
          allowlist: parseCreatorEndpointAllowlist(`http://127.0.0.1:${port}`),
        },
      );
      await expect(
        service.checkAvailability({
          connectionId: 'connection-1',
          productRef: 'product-1',
        }),
      ).resolves.toEqual({ available: true });
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('creator HTTP client', () => {
  it('sends mode and active mode params on every request', async () => {
    const calls: {
      options: RequestOptions;
      body: Record<string, unknown>;
    }[] = [];
    const request = vi.fn(
      async (url: URL, options: RequestOptions, body: object) => {
        calls.push({ options, body: body as Record<string, unknown> });
        if (url.pathname.endsWith('/availability')) return { available: true };
        if (url.pathname.endsWith('/reservations'))
          return { status: 'unavailable' };
        return { status: 'consumed' };
      },
    );
    const reachableRequest = vi.fn(
      async (_url: URL, _options: RequestOptions, body: object) => {
        calls.push({
          options: _options,
          body: body as Record<string, unknown>,
        });
        return {};
      },
    );
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
        reachableRequest,
      },
    );
    const context = {
      connectionId: 'connection-1',
      mode: 'sandbox' as const,
      params: { tier: 'test', region: 'eu' },
    };
    await service.probeEndpoint({
      ...context,
      endpointUrl: 'https://creator.example/api',
      bearerToken: 'secret-token',
    });
    await service.reserve({
      ...context,
      productRef: 'product-1',
      attemptKey: 'a',
    });
    await service.confirm({
      ...context,
      reservationId: 'r-1',
      confirmationKey: 'c-1',
    });
    await service.checkAvailability({ ...context, productRef: 'product-1' });
    await service.testEndpoint({
      ...context,
      endpointUrl: 'https://creator.example/api',
      bearerToken: 'secret-token',
      creatorId: 'creator-1',
    });
    expect(calls).toHaveLength(5);
    for (const call of calls) {
      expect(call.options.headers).toMatchObject({
        'x-hummingbird-mode': 'sandbox',
        'x-hummingbird-params': JSON.stringify({
          tier: 'test',
          region: 'eu',
        }),
      });
      expect(call.body).toMatchObject({
        mode: 'sandbox',
        params: { tier: 'test', region: 'eu' },
      });
    }
  });

  it('tests availability with the stored secret and mode context, then checks checkout URLs with GET', async () => {
    const calls: {
      url: URL;
      options: RequestOptions;
      body?: object;
    }[] = [];
    const request = vi.fn(
      async (url: URL, options: RequestOptions, body: object) => {
        calls.push({ url, options, body });
        return { available: false, reason: 'sold out' };
      },
    );
    const urlRequest = vi.fn(
      async (url: URL, options: RequestOptions): Promise<number> => {
        calls.push({ url, options });
        return url.pathname === '/live' ? 404 : 200;
      },
    );
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
        urlRequest,
      },
    );

    await expect(
      service.testEndpoint({
        endpointUrl: 'https://creator.example/api',
        serviceUrl: 'https://override.example/api',
        bearerToken: 'secret-token',
        creatorId: 'creator-1',
        mode: 'sandbox',
        params: { tier: 'test' },
        platformBaseUrl: 'https://hub.example/',
        checkoutUrls: [
          {
            mode: 'sandbox',
            url: 'https://pay.example/sandbox',
            params: { tier: 'test' },
          },
          { mode: 'live', url: 'https://pay.example/live' },
        ],
        runId: 'run-1',
      }),
    ).resolves.toEqual({
      availability: {
        outcome: 'answered',
        body: { available: false, reason: 'sold out' },
        serviceMessage: 'sold out',
      },
      checkoutUrls: [
        { outcome: 'answered', status: 200 },
        { outcome: 'answered', status: 404 },
      ],
    });
    expect(calls[0]).toMatchObject({
      url: expect.objectContaining({
        hostname: 'override.example',
        pathname: '/api/v1/availability',
      }),
      options: {
        method: 'POST',
        rejectUnauthorized: true,
        headers: {
          authorization: 'Bearer secret-token',
          'x-hummingbird-mode': 'sandbox',
          'x-hummingbird-params': JSON.stringify({ tier: 'test' }),
          'x-run-id': 'run-1',
        },
      },
      body: {
        product_ref: 'probe',
        mode: 'sandbox',
        params: { tier: 'test' },
      },
    });
    expect(calls[1]).toMatchObject({
      url: expect.objectContaining({
        hostname: 'pay.example',
        pathname: '/sandbox',
      }),
      options: {
        method: 'GET',
        rejectUnauthorized: true,
        agent: false,
      },
    });
    expect(calls[1]?.options.headers).not.toHaveProperty('authorization');
    expect(calls[1]?.url.searchParams.get('order_id')).toBe(
      '00000000-0000-4000-8000-000000000001',
    );
    expect(calls[1]?.url.searchParams.get('creator_id')).toBe('creator-1');
    expect(calls[1]?.url.searchParams.get('checkout_key')).toBe(
      'probe-checkout-key-000000000000000000000000',
    );
    expect(calls[1]?.url.searchParams.get('amount_minor')).toBe('1');
    expect(calls[1]?.url.searchParams.get('currency')).toBe('USD');
    expect(calls[1]?.url.searchParams.get('custom_data[order_id]')).toBe(
      '00000000-0000-4000-8000-000000000001',
    );
    expect(calls[1]?.url.searchParams.get('custom_data[checkout_nonce]')).toBe(
      'probe-checkout-key-000000000000000000000000',
    );
    expect(calls[1]?.url.searchParams.get('custom_data[creator_id]')).toBe(
      'creator-1',
    );
    expect(calls[1]?.url.searchParams.get('mode')).toBe('sandbox');
    expect(calls[1]?.url.searchParams.get('offer_id')).toBe(
      '00000000-0000-4000-8000-000000000002',
    );
    expect(calls[1]?.url.searchParams.get('offer_slug')).toBe('probe-offer');
    expect(calls[1]?.url.searchParams.get('offer_name')).toBe('Probe offer');
    expect(calls[1]?.url.searchParams.get('plan_version_id')).toBe(
      '00000000-0000-4000-8000-000000000003',
    );
    expect(calls[1]?.url.searchParams.get('quota')).toBe('1');
    expect(calls[1]?.url.searchParams.get('quota_unit')).toBe('probe');
    expect(calls[1]?.url.searchParams.get('validity_seconds')).toBe('60');
    expect(calls[1]?.url.searchParams.get('params')).toBe('{"tier":"test"}');
    expect(calls[1]?.url.searchParams.get('platform_base_url')).toBe(
      'https://hub.example',
    );
    expect(calls[2]).toMatchObject({
      url: expect.objectContaining({
        hostname: 'pay.example',
        pathname: '/live',
      }),
      options: { method: 'GET' },
    });
    expect(calls[2]?.url.searchParams.get('mode')).toBe('live');
    expect(calls[2]?.url.searchParams.get('params')).toBe('{}');
    expect(calls[2]?.url.searchParams.get('platform_base_url')).toBe(
      'https://hub.example',
    );
  });

  it('does not call a checkout URL that is unsafe', async () => {
    const urlRequest = vi.fn(async () => 200);
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request: vi.fn(async () => ({ available: true })),
        urlRequest,
      },
    );

    await expect(
      service.testEndpoint({
        endpointUrl: 'https://creator.example/api',
        bearerToken: 'secret-token',
        creatorId: 'creator-1',
        checkoutUrls: [
          { mode: 'live', url: 'http://pay.example/checkout' },
          { mode: 'live', url: 'https://user:pass@pay.example/checkout' },
        ],
      }),
    ).resolves.toEqual({
      availability: { outcome: 'answered', body: { available: true } },
      checkoutUrls: [
        { outcome: 'not_answering', cause: 'unsafe_host' },
        { outcome: 'not_answering', cause: 'unsafe_host' },
      ],
    });
    expect(urlRequest).not.toHaveBeenCalled();
  });

  it.each([401, 403, 404, 500])(
    'reports availability HTTP status %i from the test call',
    async (status) => {
      const server = createServer((request, response) => {
        request.resume();
        request.on('end', () => {
          response.writeHead(status, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ error: 'no' }));
        });
      });
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      );
      const { port } = server.address() as AddressInfo;
      try {
        const service = createCreatorService(
          {
            forCreatorConnection: vi.fn(async () => ({
              endpointUrl: `http://127.0.0.1:${port}/creator`,
              bearerToken: 'secret-token',
            })),
          },
          {
            allowlist: parseCreatorEndpointAllowlist(
              `http://127.0.0.1:${port}`,
            ),
          },
        );
        await expect(
          service.testEndpoint({
            endpointUrl: `http://127.0.0.1:${port}/creator`,
            bearerToken: 'secret-token',
            creatorId: 'creator-1',
          }),
        ).resolves.toEqual({
          availability: { outcome: 'status', status, serviceMessage: 'no' },
          checkoutUrls: [],
        });
      } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  );

  it('reports a 2xx availability body that is not JSON as invalid_response', async () => {
    const server = createServer((request, response) => {
      request.resume();
      request.on('end', () => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end('not json');
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = server.address() as AddressInfo;
    try {
      const service = createCreatorService(
        {
          forCreatorConnection: vi.fn(async () => ({
            endpointUrl: `http://127.0.0.1:${port}/creator`,
            bearerToken: 'secret-token',
          })),
        },
        {
          allowlist: parseCreatorEndpointAllowlist(`http://127.0.0.1:${port}`),
        },
      );
      await expect(
        service.testEndpoint({
          endpointUrl: `http://127.0.0.1:${port}/creator`,
          bearerToken: 'secret-token',
          creatorId: 'creator-1',
        }),
      ).resolves.toEqual({
        availability: {
          outcome: 'invalid_response',
          serviceMessage: 'not json',
        },
        checkoutUrls: [],
      });
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it.each(['chunked', 'content-length'] as const)(
    'reports a 2xx availability body over the response cap as invalid_response (%s)',
    async (framing) => {
      const oversized = JSON.stringify({
        available: true,
        padding: 'x'.repeat(20 * 1024),
      });
      const server = createServer((request, response) => {
        request.resume();
        request.on('end', () => {
          if (framing === 'content-length') {
            response.writeHead(200, {
              'content-type': 'application/json',
              'content-length': String(Buffer.byteLength(oversized)),
            });
            response.end(oversized);
            return;
          }
          response.writeHead(200, { 'content-type': 'application/json' });
          response.write(oversized);
          response.end();
        });
      });
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      );
      const { port } = server.address() as AddressInfo;
      try {
        const service = createCreatorService(
          {
            forCreatorConnection: vi.fn(async () => ({
              endpointUrl: `http://127.0.0.1:${port}/creator`,
              bearerToken: 'secret-token',
            })),
          },
          {
            allowlist: parseCreatorEndpointAllowlist(
              `http://127.0.0.1:${port}`,
            ),
          },
        );
        await expect(
          service.testEndpoint({
            endpointUrl: `http://127.0.0.1:${port}/creator`,
            bearerToken: 'secret-token',
            creatorId: 'creator-1',
          }),
        ).resolves.toEqual({
          availability: { outcome: 'invalid_response' },
          checkoutUrls: [],
        });
      } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  );

  it('reports an unreachable test call and checkout URL as not_answering', async () => {
    const request = vi.fn(async () => {
      const error = new Error('connect ECONNREFUSED 93.184.216.34:443');
      Object.assign(error, { code: 'ECONNREFUSED' });
      throw error;
    });
    const urlRequest = vi.fn(async () => {
      throw new Error('socket hang up');
    });
    const service = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
        })),
      },
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
        urlRequest,
      },
    );

    await expect(
      service.testEndpoint({
        endpointUrl: 'https://creator.example/api',
        bearerToken: 'secret-token',
        creatorId: 'creator-1',
        checkoutUrls: [{ mode: 'live', url: 'https://pay.example/checkout' }],
      }),
    ).resolves.toEqual({
      availability: { outcome: 'not_answering', cause: 'connection' },
      checkoutUrls: [{ outcome: 'not_answering', cause: 'connection' }],
    });
  });

  it('reads bounded, cleaned service messages and hides secrets and query values', async () => {
    const server = createServer((request, response) => {
      request.resume();
      request.on('end', () => {
        if (request.url?.startsWith('/checkout')) {
          response.writeHead(400, { 'content-type': 'text/html' });
          response.end(
            '<!doctype html><html><head><style>body{}</style></head><body><h1>Open this page from the store</h1><p>The link was missing the order details.</p><script>alert(1)</script></body></html>',
          );
          return;
        }
        if (request.url?.startsWith('/missing')) {
          response.writeHead(404, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ error: 'checkout page missing' }));
          return;
        }
        response.writeHead(401, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            error: `Authorization: Bearer secret-token https://pay.example/checkout?order_id=123&token=abc secret=topsecret ${'x'.repeat(20 * 1024)}`,
          }),
        );
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = server.address() as AddressInfo;
    try {
      const service = createCreatorService(
        {
          forCreatorConnection: vi.fn(async () => ({
            endpointUrl: `http://127.0.0.1:${port}/creator`,
            bearerToken: 'secret-token',
          })),
        },
        {
          allowlist: parseCreatorEndpointAllowlist(`http://127.0.0.1:${port}`),
        },
      );
      const result = await service.testEndpoint({
        endpointUrl: `http://127.0.0.1:${port}/creator`,
        bearerToken: 'secret-token',
        creatorId: 'creator-1',
        checkoutUrls: [
          {
            mode: 'sandbox',
            url: `http://127.0.0.1:${port}/checkout?order_id=123`,
          },
          { mode: 'live', url: `http://127.0.0.1:${port}/missing` },
        ],
      });
      expect(result.availability).toMatchObject({
        outcome: 'status',
        status: 401,
      });
      const availabilityMessage =
        result.availability.outcome === 'status'
          ? result.availability.serviceMessage
          : undefined;
      expect(availabilityMessage).toBeDefined();
      expect(availabilityMessage!.length).toBeLessThanOrEqual(240);
      expect(availabilityMessage).toContain('[redacted]');
      expect(availabilityMessage).not.toContain('secret-token');
      expect(availabilityMessage).not.toContain('order_id');
      expect(availabilityMessage).not.toContain('topsecret');
      expect(result.checkoutUrls[0]).toMatchObject({
        outcome: 'answered',
        status: 400,
      });
      const checkoutMessage =
        result.checkoutUrls[0]?.outcome === 'answered'
          ? result.checkoutUrls[0].serviceMessage
          : undefined;
      expect(checkoutMessage).toContain('Open this page from the store');
      expect(checkoutMessage).toContain('missing the order details');
      expect(checkoutMessage).not.toContain('alert');
      expect(checkoutMessage).not.toContain('body');
      expect(result.checkoutUrls[1]).toEqual({
        outcome: 'answered',
        status: 404,
        serviceMessage: 'checkout page missing',
      });
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('names known failure causes for availability and checkout', async () => {
    const failures: {
      cause: 'timeout' | 'dns' | 'tls' | 'connection';
      fail: () => Promise<never>;
    }[] = [
      {
        cause: 'timeout',
        fail: async () => {
          throw new Error('creator request timed out');
        },
      },
      {
        cause: 'dns',
        fail: async () => {
          const error = new Error('getaddrinfo ENOTFOUND creator.example');
          Object.assign(error, { code: 'ENOTFOUND' });
          throw error;
        },
      },
      {
        cause: 'tls',
        fail: async () => {
          const error = new Error('self signed certificate');
          Object.assign(error, { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' });
          throw error;
        },
      },
      {
        cause: 'connection',
        fail: async () => {
          const error = new Error('connect ECONNREFUSED 93.184.216.34:443');
          Object.assign(error, { code: 'ECONNREFUSED' });
          throw error;
        },
      },
    ];
    for (const { cause, fail } of failures) {
      const service = createCreatorService(
        {
          forCreatorConnection: vi.fn(async () => ({
            endpointUrl: 'https://creator.example/api',
            bearerToken: 'secret-token',
          })),
        },
        {
          resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
          request: vi.fn(fail),
          urlRequest: vi.fn(fail),
        },
      );
      await expect(
        service.testEndpoint({
          endpointUrl: 'https://creator.example/api',
          bearerToken: 'secret-token',
          creatorId: 'creator-1',
          checkoutUrls: [{ mode: 'live', url: 'https://pay.example/checkout' }],
        }),
      ).resolves.toEqual({
        availability: { outcome: 'not_answering', cause },
        checkoutUrls: [{ outcome: 'not_answering', cause }],
      });
    }

    const blocked = createCreatorService(
      {
        forCreatorConnection: vi.fn(async () => ({
          endpointUrl: 'http://127.0.0.1/api',
          bearerToken: 'secret-token',
        })),
      },
      { request: vi.fn(), urlRequest: vi.fn() },
    );
    await expect(
      blocked.testEndpoint({
        endpointUrl: 'http://127.0.0.1/api',
        bearerToken: 'secret-token',
        creatorId: 'creator-1',
        checkoutUrls: [{ mode: 'live', url: 'http://127.0.0.1/checkout' }],
      }),
    ).resolves.toEqual({
      availability: { outcome: 'not_answering', cause: 'unsafe_host' },
      checkoutUrls: [{ outcome: 'not_answering', cause: 'unsafe_host' }],
    });
  });
});
