import { describe, expect, it, vi } from 'vitest';
import { LedgerError } from '@flea-market/domain/errors';
import type { Ledger } from './index.js';
import { createBalanceUseCase, createLedgerUseCases } from './index.js';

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
        operation: 'inference',
        idempotency_key: 'key-1',
      },
    );
    expect(authorize).toHaveBeenCalledWith(
      expect.objectContaining({
        units: 3,
        creatorId: 'creator-1',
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
          operation: 'unknown',
          idempotency_key: 'key-2',
        },
      ),
    ).rejects.toMatchObject({ code: 'forbidden' });
    expect(authorize).toHaveBeenCalledTimes(1);
  });

  it('keeps ledger error instances available to API error mapping', () => {
    expect(new LedgerError('conflict', 'conflict')).toBeInstanceOf(Error);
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
