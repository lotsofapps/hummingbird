import { describe, expect, it } from 'vitest';
import { remainingUnits, releaseHold, settleHold } from './index.js';

const now = new Date('2026-10-27T12:00:00Z');
const hold = {
  id: 'hold-1',
  entitlementId: 'entitlement-1',
  units: 10,
  expiresAt: new Date(now.getTime() + 60_000),
  state: 'open' as const,
};

describe('ledger domain rules', () => {
  it('derives remaining units from quota, settled usage, and open holds', () => {
    expect(
      remainingUnits(
        100,
        [{ kind: 'settle', units: 6, holdId: hold.id }],
        [hold],
      ),
    ).toBe(84);
  });

  it('settles only an open, unexpired hold within its reserved units', () => {
    expect(settleHold(hold, 6, now).state).toBe('settled');
    expect(() => settleHold(hold, 11, now)).toThrow(/exceeds held units/);
    expect(() => settleHold(hold, 6, hold.expiresAt)).toThrow(/expired/);
  });

  it('releases only an open hold', () => {
    expect(releaseHold(hold).state).toBe('released');
    expect(() => releaseHold({ ...hold, state: 'released' })).toThrow(
      /not open/,
    );
  });
});
