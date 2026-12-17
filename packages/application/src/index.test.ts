import { describe, expect, it, vi } from 'vitest';
import { LedgerError } from '@hummingbird/domain/errors';
import type { Ledger } from './index.js';
import {
  createBalanceUseCase,
  createEntitlementRevocationUseCase,
  createLedgerUseCases,
  hashAccessSecret,
} from './index.js';

type HoldResult = Awaited<ReturnType<Ledger['hold']>>;

const denied = (reason: HoldResult['reason']): HoldResult => ({
  decision: 'denied',
  reason,
  holdId: null,
  unitsHeld: 0,
  remaining: 10,
  expiresAt: null,
});

describe('ledger use cases', () => {
  it('passes the operation check and holds the requested units', async () => {
    const hold = vi.fn(async (): Promise<HoldResult> => ({
      decision: 'allowed',
      reason: null,
      holdId: 'hold-1',
      unitsHeld: 5,
      remaining: 5,
      expiresAt: new Date('2026-10-28T12:02:00Z'),
    }));
    const ledger = { hold } as unknown as Ledger;
    const useCases = createLedgerUseCases(
      ledger,
      {
        operationCost: vi.fn(async () => ({
          status: 'priced' as const,
          units: 3,
        })),
      },
      () => new Date('2026-10-28T12:00:00Z'),
    );

    await useCases.hold(
      { creatorId: 'creator-1' },
      {
        entitlement_id: 'entitlement-1',
        access_secret: 'secret-1',
        operation: 'inference',
        units: 5,
        ttl_seconds: 120,
        idempotency_key: 'key-1',
      },
    );
    expect(hold).toHaveBeenCalledWith(
      expect.objectContaining({
        cost: { status: 'priced', units: 3 },
        units: 5,
        expiresAt: new Date('2026-10-28T12:02:00Z'),
        creatorId: 'creator-1',
        accessSecretHash: hashAccessSecret('secret-1'),
        audit: expect.objectContaining({
          entityType: 'entitlement',
          actorType: 'creator_service',
          actorId: 'creator-1',
          entityId: 'entitlement-1',
          before: { remaining: null },
          after: { operation: 'inference' },
        }),
      }),
    );

    hold.mockResolvedValueOnce(denied('unknown_operation'));
    const unknown = createLedgerUseCases(ledger, {
      operationCost: vi.fn(async () => ({
        status: 'unknown_operation' as const,
      })),
    });
    await expect(
      unknown.hold(
        { creatorId: 'creator-1' },
        {
          entitlement_id: 'entitlement-1',
          access_secret: 'secret-1',
          operation: 'unknown',
          units: 1,
          ttl_seconds: 300,
          idempotency_key: 'key-2',
        },
      ),
    ).rejects.toMatchObject({
      code: 'forbidden',
      message: 'unknown operation',
    });
    expect(hold).toHaveBeenCalledTimes(2);
  });

  it('maps a refusal reason to its error and keeps budget denials as decisions', async () => {
    const hold = vi.fn(async (): Promise<HoldResult> =>
      denied('invalid_access_secret'),
    );
    const useCases = createLedgerUseCases({ hold } as unknown as Ledger, {
      operationCost: vi.fn(async () => ({
        status: 'priced' as const,
        units: 1,
      })),
    });
    const request = {
      entitlement_id: 'entitlement-1',
      access_secret: 'secret-1',
      operation: 'inference',
      units: 2,
      ttl_seconds: 300,
      idempotency_key: 'key-1',
    };

    await expect(
      useCases.hold({ creatorId: 'creator-1' }, request),
    ).rejects.toMatchObject({
      code: 'forbidden',
      message: 'invalid access secret',
    });

    hold.mockResolvedValueOnce(denied('not_configured'));
    await expect(
      useCases.hold({ creatorId: 'creator-1' }, request),
    ).rejects.toMatchObject({ code: 'misconfigured' });

    hold.mockResolvedValueOnce(denied('expired'));
    await expect(
      useCases.hold({ creatorId: 'creator-1' }, request),
    ).resolves.toMatchObject({ decision: 'denied', reason: 'expired' });
  });

  it('rejects an unknown entitlement before the ledger reads it', async () => {
    const hold = vi.fn();
    const useCases = createLedgerUseCases({ hold } as unknown as Ledger, {
      operationCost: vi.fn(async () => null),
    });
    await expect(
      useCases.hold(
        { creatorId: 'creator-1' },
        {
          entitlement_id: 'entitlement-1',
          access_secret: 'secret-1',
          operation: 'inference',
          units: 1,
          ttl_seconds: 300,
          idempotency_key: 'key-1',
        },
      ),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(hold).not.toHaveBeenCalled();
  });

  it('includes the access secret, units and ttl in the idempotency payload', async () => {
    const payloadHashes: string[] = [];
    const hold = vi.fn(async (input: Parameters<Ledger['hold']>[0]) => {
      payloadHashes.push(input.payloadHash);
      return denied('insufficient_budget');
    });
    const useCases = createLedgerUseCases({ hold } as unknown as Ledger, {
      operationCost: vi.fn(async () => ({
        status: 'priced' as const,
        units: 1,
      })),
    });
    const request = {
      entitlement_id: 'entitlement-1',
      operation: 'inference',
      units: 2,
      ttl_seconds: 300,
      idempotency_key: 'key-1',
    };
    await useCases.hold(
      { creatorId: 'creator-1' },
      { ...request, access_secret: 'secret-a' },
    );
    await useCases.hold(
      { creatorId: 'creator-1' },
      { ...request, access_secret: 'secret-b' },
    );
    await useCases.hold(
      { creatorId: 'creator-1' },
      { ...request, access_secret: 'secret-a', units: 3 },
    );
    await useCases.hold(
      { creatorId: 'creator-1' },
      { ...request, access_secret: 'secret-a', ttl_seconds: 60 },
    );
    expect(payloadHashes).toHaveLength(4);
    expect(new Set(payloadHashes).size).toBe(4);
  });

  it('resolves the entitlement from the access secret alone', async () => {
    const resolveEntitlementBySecret = vi.fn(async () => 'entitlement-9');
    const hold = vi.fn(async (): Promise<HoldResult> => ({
      decision: 'allowed',
      reason: null,
      holdId: 'hold-9',
      unitsHeld: 1,
      remaining: 9,
      expiresAt: new Date('2026-10-28T12:05:00Z'),
    }));
    const operationCost = vi.fn(async () => ({
      status: 'priced' as const,
      units: 1,
    }));
    const useCases = createLedgerUseCases(
      { resolveEntitlementBySecret, hold } as unknown as Ledger,
      { operationCost },
      () => new Date('2026-10-28T12:00:00Z'),
    );

    await useCases.hold(
      { creatorId: 'creator-1' },
      {
        access_secret: 'secret-1',
        operation: 'inference',
        units: 1,
        ttl_seconds: 300,
        idempotency_key: 'key-1',
      },
    );

    const secretHash = hashAccessSecret('secret-1');
    expect(resolveEntitlementBySecret).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      accessSecretHash: secretHash,
    });
    expect(operationCost).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      entitlementId: 'entitlement-9',
      operation: 'inference',
    });
    expect(hold).toHaveBeenCalledWith(
      expect.objectContaining({
        entitlementId: 'entitlement-9',
        accessSecretHash: secretHash,
      }),
    );
  });

  it('refuses an unknown access secret before it prices the operation', async () => {
    const resolveEntitlementBySecret = vi.fn(async () => null);
    const operationCost = vi.fn();
    const hold = vi.fn();
    const events: Record<string, unknown>[] = [];
    const useCases = createLedgerUseCases(
      { resolveEntitlementBySecret, hold } as unknown as Ledger,
      { operationCost },
    );

    await expect(
      useCases.hold(
        { creatorId: 'creator-1' },
        {
          access_secret: 'secret-that-matches-nothing',
          operation: 'inference',
          units: 1,
          ttl_seconds: 300,
          idempotency_key: 'key-1',
        },
        {
          runId: 'run-1',
          event: (_name, fields) => {
            events.push(fields ?? {});
          },
        },
      ),
    ).rejects.toMatchObject({
      code: 'forbidden',
      message: 'invalid access secret',
    });
    expect(operationCost).not.toHaveBeenCalled();
    expect(hold).not.toHaveBeenCalled();
    expect(JSON.stringify(events)).not.toContain('secret-that-matches-nothing');
  });

  it('keeps ledger error instances available to API error mapping', () => {
    expect(new LedgerError('conflict', 'conflict')).toBeInstanceOf(Error);
  });

  it('revokes an entitlement with an operator audit row', async () => {
    const revokeEntitlement = vi.fn(async () => ({
      creatorId: 'creator-1',
      revokedAt: new Date('2026-11-11T00:00:00Z'),
    }));
    const useCases = createEntitlementRevocationUseCase(
      { revokeEntitlement } as unknown as Ledger,
      () => new Date('2026-11-11T00:00:00Z'),
    );
    await useCases.revoke('entitlement-1', 'operator-1');
    expect(revokeEntitlement).toHaveBeenCalledWith({
      entitlementId: 'entitlement-1',
      now: new Date('2026-11-11T00:00:00Z'),
      audit: expect.objectContaining({
        action: 'revoke',
        actorType: 'operator',
        actorId: 'operator-1',
        entityType: 'entitlement',
        entityId: 'entitlement-1',
        before: {},
        after: {},
      }),
    });
  });

  it('reads a balance only for the trusted creator', async () => {
    const balance = vi.fn(async () => ({
      remaining: 7,
      held: 5,
      state: 'active' as const,
    }));
    const useCases = createBalanceUseCase(
      { balance } as unknown as Ledger,
      () => new Date('2026-11-04T00:00:00Z'),
    );
    expect(
      await useCases.balance({ creatorId: 'creator-1' }, 'entitlement-1'),
    ).toEqual({ remaining: 7, held: 5, state: 'active' });
    expect(balance).toHaveBeenCalledWith({
      creatorId: 'creator-1',
      entitlementId: 'entitlement-1',
      now: new Date('2026-11-04T00:00:00Z'),
    });
  });
});
