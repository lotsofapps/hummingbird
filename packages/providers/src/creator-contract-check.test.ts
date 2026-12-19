import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// AC-15 depends on the creator endpoint, which the platform does not run. The
// platform verifies it with scripts/creator-contract.mjs. These tests prove the
// check itself works: a reference endpoint that answers availability passes,
// and an endpoint that returns a malformed availability answer fails.

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const contractScript = fileURLToPath(
  new URL('../../../scripts/creator-contract.mjs', import.meta.url),
);

type Mode = 'valid' | 'invalid';

type Fixture = {
  endpoint: string;
  requests: () => number;
  close: () => Promise<void>;
};

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text.length === 0 ? null : JSON.parse(text);
}

function reply(response: ServerResponse, body: unknown): void {
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

function listen(server: ReturnType<typeof createServer>): Promise<AddressInfo> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () =>
      resolve(server.address() as AddressInfo),
    );
  });
}

async function startCreator(mode: Mode): Promise<Fixture> {
  let requestCount = 0;
  const server = createServer((request, response) => {
    const route = (request.url ?? '').replace(/^\/+/, '');
    void (async () => {
      if (request.method !== 'POST' || route !== 'v1/availability') {
        response.writeHead(404).end();
        return;
      }
      requestCount += 1;
      await readJsonBody(request);
      if (mode === 'invalid') return reply(response, { status: 'available' });
      reply(response, { available: true });
    })().catch(() => {
      if (!response.headersSent) response.writeHead(500).end();
    });
  });

  const address = await listen(server);
  return {
    endpoint: `http://127.0.0.1:${address.port}`,
    requests: () => requestCount,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

function runContractCheck(env: Record<string, string>): Promise<{
  code: number;
  stdout: string;
}> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [contractScript],
      { cwd: repoRoot, env: { ...process.env, ...env }, timeout: 20_000 },
      (error, stdout) => {
        const code =
          error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
        resolve({ code, stdout });
      },
    );
  });
}

describe('creator endpoint contract check (AC-15)', () => {
  it('passes an endpoint that answers availability and its probe', async () => {
    const fixture = await startCreator('valid');
    try {
      const result = await runContractCheck({
        CREATOR_ENDPOINT: fixture.endpoint,
        HUMMINGBIRD_ENDPOINT_SECRET: 'token',
        PRODUCT_REF: 'product-1',
      });

      expect(result.code).toBe(0);
      expect(result.stdout).toContain('PASS availability');
      expect(result.stdout).toContain('PASS probe');
      expect(result.stdout).toContain('creator endpoint contract passed');
      expect(fixture.requests()).toBe(2);
    } finally {
      await fixture.close();
    }
  }, 20_000);

  it('fails an endpoint that breaks the availability contract', async () => {
    const fixture = await startCreator('invalid');
    try {
      const result = await runContractCheck({
        CREATOR_ENDPOINT: fixture.endpoint,
        HUMMINGBIRD_ENDPOINT_SECRET: 'token',
        PRODUCT_REF: 'product-1',
      });

      expect(result.code).toBe(1);
      expect(result.stdout).toContain('FAIL availability');
      expect(result.stdout).toContain('FAIL probe');
      expect(result.stdout).not.toContain('PASS availability');
    } finally {
      await fixture.close();
    }
  }, 20_000);
});
