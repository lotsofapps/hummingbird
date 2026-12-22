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

/** The `acct_••••7F3Q` shape the console shows for a provider account. */
export function maskAccount(id: string | null): string {
  if (!id) return 'not set';
  const prefix = /^[a-z]+_/i.exec(id)?.[0] ?? '';
  const visible = id
    .slice(prefix.length)
    .replace(/[^0-9a-z]/gi, '')
    .slice(0, 4)
    .toUpperCase();
  return visible ? `${prefix}••••${visible}` : id;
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

export function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}
