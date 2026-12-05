import type { ProviderConnectionView } from '@flea-market/contracts';
import { providerName } from './format';

export type PaymentBlocker = {
  tone: 'operator' | 'seller';
  heading: string;
  /** Names the object, then the consequence. */
  body: string;
  /** Who owns the next step. */
  owner: string;
  /** One action for the seller, or `No action from you`. */
  next: string;
  /** True when the next step is a button the seller can press. */
  action: boolean;
  /** A second blocker, named by the first, never rendered beside it. */
  second: string | null;
};

function active(
  connections: readonly ProviderConnectionView[],
): ProviderConnectionView[] {
  return connections.filter((connection) => !connection.retired_at);
}

function account(connection: ProviderConnectionView): string {
  return `${providerName(connection.provider)} · ${connection.provider_account_id}`;
}

/**
 * One blocker per screen. A seller-owned red problem renders first; when an
 * operator-owned amber problem also exists, the red warning names it.
 */
export function paymentBlocker(
  connections: readonly ProviderConnectionView[],
): PaymentBlocker | null {
  const live = active(connections);
  const refused = live.find(
    (connection) => connection.verification_state === 'invalid',
  );
  const waiting = live.find(
    (connection) => connection.verification_state === 'pending',
  );

  if (refused) {
    return {
      tone: 'seller',
      heading: 'Checkout is refused',
      body: `${account(refused)} failed verification, so no buyer can pay right now.`,
      owner: 'You own this step.',
      next: 'Open Connections',
      action: true,
      second: waiting
        ? `${account(waiting)} is also waiting on Hummingbird.`
        : null,
    };
  }

  if (waiting) {
    return {
      tone: 'operator',
      heading: 'Payments are paused',
      body: `Hummingbird is verifying ${account(waiting)}, so no buyer can pay right now. Buyers can still see your offers.`,
      owner: 'Hummingbird owns this step.',
      next: 'No action from you. Hummingbird will email you when it is fixed.',
      action: false,
      second: null,
    };
  }

  return null;
}

/** The one state word an offer may carry, from the seven-word set. */
export function itemStatus(
  published: boolean,
  connection: ProviderConnectionView | undefined,
): { value: string; label: string } {
  if (!published) return { value: 'draft', label: 'Draft' };
  if (connection?.verification_state === 'invalid') {
    return { value: 'attention', label: 'Needs attention' };
  }
  if (connection?.verification_state === 'pending') {
    return { value: 'waiting', label: 'Waiting on Hummingbird' };
  }
  return { value: 'live', label: 'Live' };
}
