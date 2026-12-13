import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// AC-15 depends on the creator endpoint, which the platform does not run. The
// platform verifies it with scripts/creator-contract.mjs. These tests prove the
// check itself works: a reference endpoint that reserves capacity atomically
// passes, and an endpoint that grants more than its capacity under concurrency
// fails.

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const contractScript = fileURLToPath(
  new URL('../../../scripts/creator-contract.mjs', import.meta.url),
);

type Mode = 'atomic' | 'racy';

type Fixture = {
  endpoint: string;
  grants: () => number;
  reservationRequests: () => number;
  close: () => Promise<void>;
};

type Reservation = { reservation_id: string; expires_at: string };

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

// Starts a reference creator endpoint. In `atomic` mode a reservation decision
// is made synchronously on arrival, so the capacity check cannot interleave. In
// `racy` mode every concurrent request reads the remaining capacity before any
// grant is recorded, which reproduces a non-atomic endpoint that over-allocates.
async function startCreator(mode: Mode, capacity: number): Promise<Fixture> {
  const reservations = new Map<string, Reservation>();
  let granted = 0;
  let reservationRequests = 0;

  const gate = { arrived: 0, waiting: [] as Array<() => void> };
  function waitForAllConcurrent(): Promise<void> {
    return new Promise((resolve) => {
      gate.arrived += 1;
      if (gate.arrived >= capacity + 1) {
        for (const release of gate.waiting) release();
        gate.waiting.length = 0;
        resolve();
        return;
      }
      gate.waiting.push(resolve);
    });
  }

  function decide(remainingAtArrival: number): Reservation | null {
    if (remainingAtArrival < 1) return null;
    granted += 1;
    return {
      reservation_id: `reservation-${granted}`,
      expires_at: new Date(Date.now() + 600_000).toISOString(),
    };
  }

  async function reserve(request: IncomingMessage): Promise<unknown> {
    reservationRequests += 1;
    const body = (await readJsonBody(request)) as {
      attempt_key?: unknown;
    } | null;
    const attemptKey =
      typeof body?.attempt_key === 'string' ? body.attempt_key : '';
    const recorded = reservations.get(attemptKey);
    if (recorded) return { status: 'reserved', ...recorded };
    const remainingAtArrival = capacity - granted;
    if (mode === 'racy') await waitForAllConcurrent();
    const decision = decide(remainingAtArrival);
    if (decision === null) return { status: 'unavailable' };
    reservations.set(attemptKey, decision);
    return { status: 'reserved', ...decision };
  }

  const server = createServer((request, response) => {
    const route = (request.url ?? '').replace(/^\/+/, '');
    void (async () => {
      if (request.method !== 'POST') {
        response.writeHead(404).end();
        return;
      }
      switch (route) {
        case 'v1/metadata':
          await readJsonBody(request);
          reply(response, {
            product_ref: 'product-1',
            name: 'Reference item',
            description: 'Reserves capacity atomically.',
            image_url: 'https://img.example/reference.png',
          });
          return;
        case 'v1/reservations':
          reply(response, await reserve(request));
          return;
        case 'v1/reservations/confirm': {
          const body = (await readJsonBody(request)) as {
            reservation_id?: unknown;
          } | null;
          const id =
            typeof body?.reservation_id === 'string' ? body.reservation_id : '';
          const known = [...reservations.values()].some(
            (reservation) => reservation.reservation_id === id,
          );
          reply(response, { status: known ? 'consumed' : 'unknown' });
          return;
        }
        default:
          response.writeHead(404).end();
      }
    })().catch(() => {
      if (!response.headersSent) response.writeHead(500).end();
    });
  });

  const address = await listen(server);
  return {
    endpoint: `http://127.0.0.1:${address.port}`,
    grants: () => granted,
    reservationRequests: () => reservationRequests,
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

const capacity = 3;

describe('creator endpoint contract check (AC-15)', () => {
  it('passes an endpoint that rejects reservations beyond its capacity under concurrency', async () => {
    const fixture = await startCreator('atomic', capacity);
    try {
      const result = await runContractCheck({
        CREATOR_ENDPOINT: fixture.endpoint,
        HUMMINGBIRD_SERVER_KEY: 'token',
        PRODUCT_REF: 'product-1',
        CAPACITY: String(capacity),
      });

      expect(result.code).toBe(0);
      expect(result.stdout).toContain('PASS atomic capacity');
      expect(result.stdout).toContain('creator endpoint contract passed');
      // capacity + 1 concurrent attempts, plus one idempotent repeat.
      expect(fixture.reservationRequests()).toBe(capacity + 2);
      expect(fixture.grants()).toBe(capacity);
    } finally {
      await fixture.close();
    }
  }, 20_000);

  it('fails an endpoint that grants capacity twice under concurrency', async () => {
    const fixture = await startCreator('racy', capacity);
    try {
      const result = await runContractCheck({
        CREATOR_ENDPOINT: fixture.endpoint,
        HUMMINGBIRD_SERVER_KEY: 'token',
        PRODUCT_REF: 'product-1',
        CAPACITY: String(capacity),
      });

      expect(result.code).toBe(1);
      expect(result.stdout).toContain('FAIL atomic capacity');
      expect(result.stdout).toContain(
        `${capacity + 1} reservations granted for capacity ${capacity}`,
      );
      expect(result.stdout).not.toContain('PASS atomic capacity');
      expect(fixture.grants()).toBe(capacity + 1);
    } finally {
      await fixture.close();
    }
  }, 20_000);
});
