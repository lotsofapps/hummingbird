import { describe, expect, it } from 'vitest';
import { CommerceError } from './errors.js';
import { canIssueClaim, validatePurchaseSnapshot } from './commerce.js';

describe('commerce rules', () => {
  it('issues a claim only after payment and fulfillment are complete', () => {
    expect(canIssueClaim('pending', 'fulfilled')).toBe(false);
    expect(canIssueClaim('paid', 'pending_confirmation')).toBe(false);
    expect(canIssueClaim('paid', 'fulfilled')).toBe(true);
  });

  it('rejects invalid immutable purchase snapshots', () => {
    expect(() =>
      validatePurchaseSnapshot({
        priceMinor: 0,
        currency: 'USD',
        quota: 10,
        validitySeconds: 3600,
        metadata: {},
      }),
    ).toThrow(CommerceError);
    expect(() =>
      validatePurchaseSnapshot({
        priceMinor: 500,
        currency: 'usd',
        quota: 10,
        validitySeconds: 3600,
        metadata: {},
      }),
    ).toThrow(CommerceError);
  });
});
