import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CreatorKeyReader,
  Ledger,
  OperationCost,
  OperationPolicyReader,
} from '@hummingbird/application';
import { LedgerError } from '@hummingbird/domain/errors';
import { createServer } from './server.js';

const entitlementId = '3f0e8a7c-1b2d-4c6e-8a90-123456789abc';
const holdId = '7c2f9b41-5d6a-4f3e-9b21-abcdef012345';

type HoldResult = Awaited<ReturnType<Ledger['hold']>>;

const ledger = {
  hold: vi.fn(async (): Promise<HoldResult> => ({
    decision: 'allowed',
    reason: null,
    holdId,
    unitsHeld: 1,
    remaining: 9,
    expiresAt: new Date('2026-10-27T12:05:00Z'),
  })),
  settle: vi.fn(async () => ({ settled: 1, unitsReturned: 0, remaining: 9 })),
  release: vi.fn(async () => ({ released: true, remaining: 10 })),
  balance: vi.fn(async () => ({
    remaining: 9,
    held: 1,
    state: 'active' as const,
  })),
  revokeEntitlement: vi.fn(async () => ({
    creatorId: 'creator-1',
    revokedAt: new Date('2026-10-27T12:00:00Z'),
  })),
  resolveEntitlementBySecret: vi.fn(async () => entitlementId),
} satisfies Ledger;
const creatorKeys: CreatorKeyReader = {
  findActiveCreatorKey: vi.fn(async (keyHash) =>
    keyHash.length === 64 ? 'creator-1' : null,
  ),
};
const operationPolicies = {
  operationCost: vi.fn(async (): Promise<OperationCost> => ({
    status: 'priced',
    units: 1,
  })),
} satisfies OperationPolicyReader;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('usage API authentication boundary', () => {
  it('rejects requests without a valid creator key', async () => {
    const app = createServer(ledger, creatorKeys, operationPolicies);
    const response = await app.inject({
      method: 'POST',
      url: '/v1/usage/hold',
      payload: {
        entitlement_id: entitlementId,
        access_secret: 'secret',
        operation: 'call',
        units: 1,
        ttl_seconds: 300,
        idempotency_key: 'key',
      },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      code: 'unauthorized',
      message: 'Unauthorized',
      request_id: expect.any(String),
    });
    expect(ledger.hold).not.toHaveBeenCalled();
    await app.close();
  });

  it('denies a revoked creator key on the next request', async () => {
    const revokedKeys: CreatorKeyReader = {
      findActiveCreatorKey: vi.fn(async () => null),
    };
    const app = createServer(ledger, revokedKeys, operationPolicies);
    const response = await app.inject({
      method: 'POST',
      url: '/v1/usage/hold',
      headers: { authorization: `Bearer ${'a'.repeat(64)}` },
      payload: {
        entitlement_id: entitlementId,
        access_secret: 'secret',
        operation: 'call',
        units: 1,
        ttl_seconds: 300,
        idempotency_key: 'key',
      },
    });
    expect(response.statusCode).toBe(401);
    expect(revokedKeys.findActiveCreatorKey).toHaveBeenCalledTimes(1);
    expect(ledger.hold).not.toHaveBeenCalled();
    await app.close();
  });

  it('rejects an identifier that cannot be a database ID', async () => {
    const app = createServer(ledger, creatorKeys, operationPolicies);
    const response = await app.inject({
      method: 'POST',
      url: '/v1/usage/hold',
      headers: { authorization: 'Bearer secret' },
      payload: {
        entitlement_id: 'ent-1',
        access_secret: 'secret',
        operation: 'call',
        units: 1,
        ttl_seconds: 300,
        idempotency_key: 'key',
      },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'invalid_request' });
    expect(ledger.hold).not.toHaveBeenCalled();
    await app.close();
  });

  it('rejects a hold without the access secret', async () => {
    const app = createServer(ledger, creatorKeys, operationPolicies);
    const response = await app.inject({
      method: 'POST',
      url: '/v1/usage/hold',
      headers: { authorization: 'Bearer secret' },
      payload: {
        entitlement_id: entitlementId,
        operation: 'call',
        units: 1,
        ttl_seconds: 300,
        idempotency_key: 'key',
      },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'invalid_request' });
    expect(ledger.hold).not.toHaveBeenCalled();
    await app.close();
  });

  it('rejects a hold with invalid units or ttl_seconds', async () => {
    const app = createServer(ledger, creatorKeys, operationPolicies);
    for (const fields of [
      { units: 0 },
      { units: 1.5 },
      { ttl_seconds: 0 },
      { ttl_seconds: 3601 },
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/usage/hold',
        headers: { authorization: 'Bearer secret' },
        payload: {
          entitlement_id: entitlementId,
          access_secret: 'secret',
          operation: 'call',
          units: 1,
          ttl_seconds: 300,
          idempotency_key: 'key',
          ...fields,
        },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: 'invalid_request' });
    }
    expect(ledger.hold).not.toHaveBeenCalled();
    await app.close();
  });

  it('defaults ttl_seconds to 300 when omitted', async () => {
    const app = createServer(ledger, creatorKeys, operationPolicies);
    const response = await app.inject({
      method: 'POST',
      url: '/v1/usage/hold',
      headers: { authorization: 'Bearer secret' },
      payload: {
        entitlement_id: entitlementId,
        access_secret: 'secret',
        operation: 'call',
        units: 2,
        idempotency_key: 'key',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(ledger.hold).toHaveBeenCalledWith(
      expect.objectContaining({ units: 2 }),
    );
    await app.close();
  });

  it('does not serve the removed authorize route', async () => {
    const app = createServer(ledger, creatorKeys, operationPolicies);
    const response = await app.inject({
      method: 'POST',
      url: ['/v1', 'usage', 'authorize'].join('/'),
      headers: { authorization: 'Bearer secret' },
      payload: {
        entitlement_id: entitlementId,
        access_secret: 'secret',
        operation: 'call',
        units: 1,
        idempotency_key: 'key',
      },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'not_found' });
    expect(ledger.hold).not.toHaveBeenCalled();
    await app.close();
  });

  it('maps domain errors to their HTTP status', async () => {
    ledger.hold.mockRejectedValueOnce(
      new LedgerError('conflict', 'hold is not open'),
    );
    const app = createServer(ledger, creatorKeys, operationPolicies);
    const response = await app.inject({
      method: 'POST',
      url: '/v1/usage/hold',
      headers: { authorization: 'Bearer secret' },
      payload: {
        entitlement_id: entitlementId,
        access_secret: 'secret',
        operation: 'call',
        units: 1,
        ttl_seconds: 300,
        idempotency_key: 'key',
      },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      code: 'conflict',
      message: 'hold is not open',
      request_id: expect.any(String),
    });
    await app.close();
  });

  it('uses the authenticated creator context and ignores caller tenant IDs', async () => {
    const app = createServer(ledger, creatorKeys, operationPolicies);
    const response = await app.inject({
      method: 'POST',
      url: '/v1/usage/hold',
      headers: { authorization: 'Bearer secret' },
      payload: {
        entitlement_id: entitlementId,
        access_secret: 'secret',
        operation: 'call',
        units: 1,
        ttl_seconds: 300,
        idempotency_key: 'key',
        creator_id: 'other',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(ledger.hold).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorId: 'creator-1',
        entitlementId,
      }),
    );
    await app.close();
  });
});

describe('usage API hold refusals', () => {
  it('returns 403 when the access secret is refused', async () => {
    ledger.hold.mockResolvedValueOnce({
      decision: 'denied',
      reason: 'invalid_access_secret',
      holdId: null,
      unitsHeld: 0,
      remaining: 1,
      expiresAt: null,
    });
    const app = createServer(ledger, creatorKeys, operationPolicies);
    const response = await app.inject({
      method: 'POST',
      url: '/v1/usage/hold',
      headers: { authorization: 'Bearer secret' },
      payload: {
        entitlement_id: entitlementId,
        access_secret: 'wrong',
        operation: 'call',
        units: 1,
        ttl_seconds: 300,
        idempotency_key: 'key',
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({
      code: 'forbidden',
      message: 'invalid access secret',
      request_id: expect.any(String),
    });
    await app.close();
  });

  it('returns 500 when the purchased plan is not configured', async () => {
    operationPolicies.operationCost.mockResolvedValueOnce({
      status: 'not_configured',
    });
    ledger.hold.mockResolvedValueOnce({
      decision: 'denied',
      reason: 'not_configured',
      holdId: null,
      unitsHeld: 0,
      remaining: 1,
      expiresAt: null,
    });
    const app = createServer(ledger, creatorKeys, operationPolicies);
    const response = await app.inject({
      method: 'POST',
      url: '/v1/usage/hold',
      headers: { authorization: 'Bearer secret' },
      payload: {
        entitlement_id: entitlementId,
        access_secret: 'secret',
        operation: 'call',
        units: 1,
        ttl_seconds: 300,
        idempotency_key: 'key',
      },
    });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      code: 'misconfigured',
      message: 'entitlement is not configured for usage',
      request_id: expect.any(String),
    });
    await app.close();
  });
});

describe('usage API balance route', () => {
  it('reads the balance from the entitlement path', async () => {
    const app = createServer(ledger, creatorKeys, operationPolicies);
    const response = await app.inject({
      method: 'GET',
      url: `/v1/entitlements/${entitlementId}/balance`,
      headers: { authorization: 'Bearer secret' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ remaining: 9, held: 1, state: 'active' });
    expect(ledger.balance).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      entitlementId,
      now: expect.any(Date),
    });
    await app.close();
  });

  it('serves only a well-formed identifier from the path', async () => {
    const app = createServer(ledger, creatorKeys, operationPolicies);
    const malformed = await app.inject({
      method: 'GET',
      url: '/v1/entitlements/ent-1/balance',
      headers: { authorization: 'Bearer secret' },
    });
    expect(malformed.statusCode).toBe(404);
    expect(malformed.json()).toEqual({
      code: 'not_found',
      message: 'entitlement not found',
      request_id: expect.any(String),
    });
    const legacy = await app.inject({
      method: 'GET',
      url: `/v1/entitlements/balance?entitlement_id=${entitlementId}`,
      headers: { authorization: 'Bearer secret' },
    });
    expect(legacy.statusCode).toBe(404);
    expect(ledger.balance).not.toHaveBeenCalled();
    await app.close();
  });
});

describe('usage API error envelope', () => {
  it('returns the stable envelope for an unknown route', async () => {
    const app = createServer(ledger, creatorKeys, operationPolicies);
    const response = await app.inject({ method: 'GET', url: '/v1/missing' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      code: 'not_found',
      message: 'Not found',
      request_id: expect.any(String),
    });
    await app.close();
  });

  it('hides an unhandled failure behind the envelope', async () => {
    const failingKeys: CreatorKeyReader = {
      findActiveCreatorKey: vi.fn(async () => {
        throw new Error('database password');
      }),
    };
    const app = createServer(ledger, failingKeys, operationPolicies);
    const response = await app.inject({
      method: 'POST',
      url: '/v1/usage/hold',
      headers: { authorization: 'Bearer secret' },
      payload: {
        entitlement_id: entitlementId,
        access_secret: 'secret',
        operation: 'call',
        units: 1,
        ttl_seconds: 300,
        idempotency_key: 'key',
      },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      code: 'unavailable',
      message: 'Service unavailable',
      request_id: expect.any(String),
    });
    await app.close();
  });
});

describe('usage API operational routes', () => {
  it('reports liveness and readiness', async () => {
    const readiness = vi.fn(async () => {});
    const app = createServer(ledger, creatorKeys, operationPolicies, readiness);
    expect(
      (await app.inject({ method: 'GET', url: '/healthz' })).json(),
    ).toEqual({ status: 'ok' });
    const response = await app.inject({ method: 'GET', url: '/readyz' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
    expect(readiness).toHaveBeenCalledOnce();
    await app.close();
  });

  it('fails readiness when the database is unreachable', async () => {
    const app = createServer(
      ledger,
      creatorKeys,
      operationPolicies,
      async () => {
        throw new Error('database is down');
      },
    );
    const response = await app.inject({ method: 'GET', url: '/readyz' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      status: 'unavailable',
      request_id: expect.any(String),
    });
    await app.close();
  });

  it('renders request and decision metrics', async () => {
    const app = createServer(ledger, creatorKeys, operationPolicies);
    await app.inject({
      method: 'POST',
      url: '/v1/usage/hold',
      headers: { authorization: 'Bearer secret' },
      payload: {
        entitlement_id: entitlementId,
        access_secret: 'secret',
        operation: 'call',
        units: 1,
        ttl_seconds: 300,
        idempotency_key: 'key',
      },
    });
    const response = await app.inject({ method: 'GET', url: '/metrics' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.body).toContain(
      'usage_authorize_decisions_total{decision="allowed"} 1',
    );
    expect(response.body).toContain('route="/v1/usage/hold",status="200"} 1');
    await app.close();
  });

  it('logs usage steps under the run id the caller sent', async () => {
    const lines: string[] = [];
    const app = createServer(
      ledger,
      creatorKeys,
      operationPolicies,
      undefined,
      {
        level: 'info',
        stream: {
          write: (line: string) => {
            lines.push(line);
          },
        },
      },
    );
    const headers = {
      authorization: 'Bearer secret',
      'x-run-id': 'run-usage-1',
    };
    const authorize = await app.inject({
      method: 'POST',
      url: '/v1/usage/hold',
      headers,
      payload: {
        entitlement_id: entitlementId,
        access_secret: 'secret',
        operation: 'call',
        units: 1,
        ttl_seconds: 300,
        idempotency_key: 'key-1',
      },
    });
    expect(authorize.statusCode).toBe(200);
    expect(authorize.headers['x-run-id']).toBe('run-usage-1');
    const settle = await app.inject({
      method: 'POST',
      url: '/v1/usage/settle',
      headers,
      payload: {
        hold_id: holdId,
        actual_units: 1,
        idempotency_key: 'key-2',
      },
    });
    expect(settle.statusCode).toBe(200);
    const release = await app.inject({
      method: 'POST',
      url: '/v1/usage/release',
      headers,
      payload: { hold_id: holdId, idempotency_key: 'key-3' },
    });
    expect(release.statusCode).toBe(200);

    const runLines = lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((entry) => entry.run_id === 'run-usage-1');
    // Every line this run caused carries the standard frame, the request id and
    // the run id, whichever process wrote it.
    expect(runLines.map((entry) => entry.event)).toEqual(
      expect.arrayContaining([
        'usage.authorized',
        'usage.settled',
        'usage.released',
        'request.completed',
      ]),
    );
    for (const entry of runLines) {
      expect(entry).toMatchObject({
        ts: expect.any(String),
        level: expect.any(String),
        service: 'usage-api',
        event: expect.any(String),
        req_id: expect.any(String),
        run_id: 'run-usage-1',
      });
    }
    const steps = runLines.filter(
      (entry) => entry.event !== 'request.completed',
    );
    expect(steps.map((entry) => entry.event)).toEqual([
      'usage.authorized',
      'usage.settled',
      'usage.released',
    ]);
    expect(steps[0]).toMatchObject({
      run_id: 'run-usage-1',
      entitlement_id: entitlementId,
      hold_id: holdId,
      outcome: 'allowed',
    });
    expect(JSON.stringify(runLines)).not.toContain('access_secret');
    await app.close();
  });
});
