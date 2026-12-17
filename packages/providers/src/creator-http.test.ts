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

  it('fetches display metadata for the configured product reference', async () => {
    const request = vi.fn(
      async (url: URL, _options: RequestOptions, body: object) => {
        expect(url.pathname).toBe('/api/v1/metadata');
        expect(body).toEqual({
          product_ref: 'product-1',
          mode: 'live',
          params: {},
        });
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
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
      },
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

  it('joins every request path to an endpoint saved with a trailing slash', async () => {
    const paths: string[] = [];
    const request = vi.fn(async (url: URL): Promise<unknown> => {
      paths.push(url.pathname);
      if (url.pathname === '/api/v1/metadata')
        return {
          product_ref: 'product-1',
          name: 'Starter',
          description: 'A starter plan',
          image_url: 'https://img.example/starter.png',
        };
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

    await service.fetchMetadata({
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
      '/api/v1/metadata',
      '/api/v1/reservations',
      '/api/v1/reservations/confirm',
    ]);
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
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
      },
    );

    await expect(
      service.fetchMetadata({
        connectionId: 'connection-1',
        productRef: 'product-1',
      }),
    ).rejects.toMatchObject({
      name: 'CreatorRequestError',
      kind: 'product_mismatch',
      message: 'creator metadata product reference does not match the item',
    });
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
      {
        resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
        request,
      },
    );

    await expect(
      service.fetchMetadata({
        connectionId: 'connection-1',
        productRef: 'product-1',
      }),
    ).rejects.toMatchObject({
      name: 'CreatorRequestError',
      kind: 'invalid_response',
      message: 'invalid creator metadata response',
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
          .fetchMetadata({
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
      service.fetchMetadata({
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

  it('reaches a live allowlisted stub over HTTP', async () => {
    const server = createServer((request, response) => {
      request.resume();
      request.on('end', () => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            product_ref: 'product-1',
            name: 'Local stub',
            description: 'Served over plain HTTP on loopback.',
            image_url: 'https://img.example/local.png',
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
      await expect(
        service.fetchMetadata({
          connectionId: 'connection-1',
          productRef: 'product-1',
        }),
      ).resolves.toMatchObject({ name: 'Local stub' });
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('creator HTTP client', () => {
  it('sends mode and active mode params on every request', async () => {
    const calls: Array<{
      options: RequestOptions;
      body: Record<string, unknown>;
    }> = [];
    const request = vi.fn(
      async (url: URL, options: RequestOptions, body: object) => {
        calls.push({ options, body: body as Record<string, unknown> });
        if (url.pathname.endsWith('/metadata'))
          return {
            product_ref: 'product-1',
            name: 'Starter',
            description: 'A starter plan',
            image_url: 'https://img.example/starter.png',
          };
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
    await service.fetchMetadata({ ...context, productRef: 'product-1' });
    expect(calls).toHaveLength(4);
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
});
