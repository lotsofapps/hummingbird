import { currencyDigits } from '@hummingbird/buyer-ui';

export {
  currencyDigits,
  formatDate,
  formatDuration,
  formatMoney,
  pluralize,
  shortId,
} from '@hummingbird/buyer-ui';

export function majorToMinor(value: number, currency: string): number {
  return Math.round(value * 10 ** currencyDigits(currency));
}

export function minorToMajor(minor: number, currency: string): number {
  return minor / 10 ** currencyDigits(currency);
}

/** The public buy route this app serves, never a concept-only host. */
export function buyLink(linkId: string, origin: string): string {
  return `${origin.replace(/\/+$/, '')}/buy/${encodeURIComponent(linkId)}`;
}

export function providerStateLabel(state: string): string {
  if (state === 'verified') return 'Verified';
  if (state === 'pending') return 'Waiting on Hummingbird';
  if (state === 'invalid') return 'Needs attention';
  return state.replaceAll('_', ' ');
}

/** The buyer-facing offer name: display name when set, otherwise the slug. */
export function offerName(
  display: { name?: string } | undefined,
  slug: string,
): string {
  const name = display?.name;
  return typeof name === 'string' && name.trim().length > 0 ? name : slug;
}
