import { describe, expect, it } from 'vitest';
import type { ProviderConnectionView } from '@flea-market/contracts';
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
  it('shows an amber operator-owned warning while verification waits', () => {
    const blocker = paymentBlocker([
      connection({ verification_state: 'pending' }),
    ]);
    expect(blocker).toMatchObject({
      tone: 'operator',
      heading: 'Payments are paused',
      owner: 'Hummingbird owns this step.',
      action: false,
    });
    expect(blocker?.body).toContain('Paddle · acct_7F3Q');
    expect(blocker?.body).toContain('no buyer can pay right now');
    expect(blocker?.next).toContain('No action from you');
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
    });
    expect(blocker?.body).toContain('failed verification');
  });

  it('renders the red warning first and names the amber one', () => {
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
    expect(blocker?.second).toBe(
      'Paddle · acct_7F3Q is also waiting on Hummingbird.',
    );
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
    ).toBe('Waiting on Hummingbird');
    expect(
      itemStatus(true, connection({ verification_state: 'invalid' })).label,
    ).toBe('Needs attention');
  });
});
