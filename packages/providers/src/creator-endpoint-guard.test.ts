import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { createCreatorService } from './creator-http.js';
import { parseCreatorEndpointAllowlist } from './creator-endpoint-allowlist.js';

/** A creator endpoint that answers every request with one status. */
async function answering(status: number): Promise<{
  endpointUrl: string;
  close: () => Promise<void>;
}> {
  const server = createServer((_request, response) => {
    response.writeHead(status).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    endpointUrl: `http://127.0.0.1:${port}/api`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

// The allowlist is how a test reaches loopback at all; production refuses it,
// so each server's own origin is the entry.
const service = (allowlist = parseCreatorEndpointAllowlist(undefined)) =>
  createCreatorService(
    { forCreatorConnection: async () => null },
    {
      allowlist,
      resolveHost: async () => [{ address: '127.0.0.1', family: 4 }],
    },
  );

describe('creator endpoint guard', () => {
  it('treats a 404 answer as reachable and a refused address as unreachable', async () => {
    const notFound = await answering(404);
    try {
      // A save is refused for silence, not for disagreement: a host that says
      // "no such product" has answered, and publish is where metadata is proved.
      await expect(
        service(
          parseCreatorEndpointAllowlist(new URL(notFound.endpointUrl).origin),
        ).probeEndpoint({
          endpointUrl: notFound.endpointUrl,
          bearerToken: 'token-1',
        }),
      ).resolves.toBeUndefined();
    } finally {
      await notFound.close();
    }

    const serverError = await answering(500);
    try {
      await expect(
        service(
          parseCreatorEndpointAllowlist(
            new URL(serverError.endpointUrl).origin,
          ),
        ).probeEndpoint({
          endpointUrl: serverError.endpointUrl,
          bearerToken: 'token-1',
        }),
      ).resolves.toBeUndefined();
    } finally {
      await serverError.close();
    }

    // And an address the guard refuses is unreachable even though it would
    // answer: the read runs the same check a checkout runs.
    await expect(
      service().probeEndpoint({
        endpointUrl: 'https://private.example/api',
        bearerToken: 'token-1',
      }),
    ).rejects.toThrow('unsafe creator host');
  });

  it('refuses 401 and 403 answers as an endpoint secret rejection', async () => {
    for (const status of [401, 403]) {
      const rejected = await answering(status);
      try {
        const error = await service(
          parseCreatorEndpointAllowlist(new URL(rejected.endpointUrl).origin),
        )
          .probeEndpoint({
            endpointUrl: rejected.endpointUrl,
            bearerToken: 'token-1',
          })
          .catch((failure: unknown) => failure);
        expect(error).toMatchObject({
          name: 'CreatorRequestError',
          kind: 'http_status',
          status,
          message: 'creator endpoint rejected the endpoint secret',
        });
      } finally {
        await rejected.close();
      }
    }
  });
});
