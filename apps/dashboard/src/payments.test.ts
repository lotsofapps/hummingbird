import { describe, expect, it } from 'vitest';
import type { ProviderConnectionView } from '@hummingbird/contracts';
import { itemStatus, paymentBlocker } from './payments';

function connection(
  patch: Partial<ProviderConnectionView> = {},
): ProviderConnectionView {
  return {
    id: 'provider_connection_1',
    provider: 'paddle',
    provider_account_id: 'acct_7F3Q',
    checkout_url: null,
    verification_state: 'verified',
    retired_at: null,
    created_at: '2026-11-18T08:00:00.000Z',
    ...patch,
  };
}

describe('the one payment blocker', () => {
  it('shows no blocker while verification is pending', () => {
    expect(
      paymentBlocker([connection({ verification_state: 'pending' })]),
    ).toBeNull();
  });

  it('shows a red seller-owned warning when checkout is refused', () => {
    const blocker = paymentBlocker([
      connection({ verification_state: 'invalid' }),
    ]);
    expect(blocker).toMatchObject({
      tone: 'seller',
      heading: 'Checkout is refused',
      owner: 'You own this step.',
      next: 'Open Connections',
      action: true,
      second: null,
    });
    expect(blocker?.body).toContain('failed verification');
  });

  it('names an empty account id without printing null', () => {
    const blocker = paymentBlocker([
      connection({
        provider_account_id: null,
        verification_state: 'invalid',
      }),
    ]);
    expect(blocker?.body).toContain('Paddle · not set');
    expect(blocker?.body).not.toContain('null');
  });

  it('ignores a pending connection when another is refused', () => {
    const blocker = paymentBlocker([
      connection({ id: 'pending_1', verification_state: 'pending' }),
      connection({
        id: 'invalid_1',
        provider: 'stripe',
        provider_account_id: 'acct_bad',
        verification_state: 'invalid',
      }),
    ]);
    expect(blocker?.tone).toBe('seller');
    expect(blocker?.second).toBeNull();
  });

  it('shows nothing when every account is verified or retired', () => {
    expect(
      paymentBlocker([
        connection(),
        connection({ id: 'old', retired_at: '2026-11-20T08:00:00.000Z' }),
      ]),
    ).toBeNull();
  });

  it('uses the seven-word offer states', () => {
    expect(itemStatus(false, connection()).label).toBe('Draft');
    expect(itemStatus(true, connection()).label).toBe('Live');
    expect(
      itemStatus(true, connection({ verification_state: 'pending' })).label,
    ).toBe('Live');
    expect(
      itemStatus(true, connection({ verification_state: 'invalid' })).label,
    ).toBe('Needs attention');
  });
});
