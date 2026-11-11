import { describe, expect, it, vi } from 'vitest';
import { LedgerError } from '@flea-market/domain/errors';
import type { Ledger } from './index.js';
import {
  createBalanceUseCase,
  createEntitlementRevocationUseCase,
  createLedgerUseCases,
  hashAccessSecret,
} from './index.js';

describe('ledger use cases', () => {
  it('uses the configured operation cost and rejects unknown operations', async () => {
    const authorize = vi.fn(async () => ({
      decision: 'allowed' as const,
      holdId: 'hold-1',
      unitsHeld: 3,
      remaining: 7,
      expiresAt: new Date('2026-10-28T12:05:00Z'),
    }));
    const ledger = {
      authorize,
    } as unknown as Ledger;
    const useCases = createLedgerUseCases(
      ledger,
      { unitsForOperation: vi.fn(async () => 3) },
      () => new Date('2026-10-28T12:00:00Z'),
    );

    await useCases.authorize(
      { creatorId: 'creator-1' },
      {
        entitlement_id: 'entitlement-1',
        access_secret: 'secret-1',
        operation: 'inference',
        idempotency_key: 'key-1',
      },
    );
    expect(authorize).toHaveBeenCalledWith(
      expect.objectContaining({
        units: 3,
        creatorId: 'creator-1',
        accessSecretHash: hashAccessSecret('secret-1'),
        audit: expect.objectContaining({
          entityType: 'entitlement',
          actorType: 'creator_service',
          actorId: 'creator-1',
          entityId: 'entitlement-1',
          before: { remaining: null },
          after: { operation: 'inference', units: 3 },
        }),
      }),
    );

    const unknown = createLedgerUseCases(ledger, {
      unitsForOperation: vi.fn(async () => null),
    });
    await expect(
      unknown.authorize(
        { creatorId: 'creator-1' },
        {
          entitlement_id: 'entitlement-1',
          access_secret: 'secret-1',
          operation: 'unknown',
          idempotency_key: 'key-2',
        },
      ),
    ).rejects.toMatchObject({ code: 'forbidden' });
    expect(authorize).toHaveBeenCalledTimes(1);
  });

  it('includes the access secret in the idempotency payload', async () => {
    const payloadHashes: string[] = [];
    const authorize = vi.fn(
      async (input: Parameters<Ledger['authorize']>[0]) => {
        payloadHashes.push(input.payloadHash);
        return {
          decision: 'denied' as const,
          holdId: null,
          unitsHeld: 0,
          remaining: 10,
          expiresAt: null,
        };
      },
    );
    const useCases = createLedgerUseCases({ authorize } as unknown as Ledger, {
      unitsForOperation: vi.fn(async () => 1),
    });
    const request = {
      entitlement_id: 'entitlement-1',
      operation: 'inference',
      idempotency_key: 'key-1',
    };
    await useCases.authorize(
      { creatorId: 'creator-1' },
      { ...request, access_secret: 'secret-a' },
    );
    await useCases.authorize(
      { creatorId: 'creator-1' },
      { ...request, access_secret: 'secret-b' },
    );
    expect(payloadHashes).toHaveLength(2);
    expect(payloadHashes[0]).not.toBe(payloadHashes[1]);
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
