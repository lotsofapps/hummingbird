import type { ProviderConnectionView } from '@flea-market/contracts';
import { maskAccount, providerName } from './format';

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
  return `${providerName(connection.provider)} · ${maskAccount(connection.provider_account_id)}`;
}

/**
 * One blocker per screen. Only an explicit verification failure refuses
 * checkout; a pending connection may still sell.
 */
export function paymentBlocker(
  connections: readonly ProviderConnectionView[],
): PaymentBlocker | null {
  const live = active(connections);
  const refused = live.find(
    (connection) => connection.verification_state === 'invalid',
  );

  if (refused) {
    return {
      tone: 'seller',
      heading: 'Checkout is refused',
      body: `${account(refused)} failed verification, so no buyer can pay right now.`,
      owner: 'You own this step.',
      next: 'Open Connections',
      action: true,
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
  return { value: 'live', label: 'Live' };
}
