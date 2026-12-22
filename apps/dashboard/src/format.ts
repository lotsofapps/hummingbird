export function currencyDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

export function majorToMinor(value: number, currency: string): number {
  return Math.round(value * 10 ** currencyDigits(currency));
}

export function minorToMajor(minor: number, currency: string): number {
  return minor / 10 ** currencyDigits(currency);
}

export function formatMoney(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: currencyDigits(currency),
    }).format(minor / 10 ** currencyDigits(currency));
  } catch {
    return `${minor} ${currency}`;
  }
}

export function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}

export function pluralize(
  count: number,
  singular: string,
  plural = `${singular}s`,
): string {
  return count === 1 ? singular : plural;
}

/** A duration in the words the console uses, never `day(s)`. */
export function formatDuration(seconds: number): string {
  if (seconds % 86_400 === 0) {
    const days = seconds / 86_400;
    return `${days} ${pluralize(days, 'day')}`;
  }
  if (seconds % 3_600 === 0) {
    const hours = seconds / 3_600;
    return `${hours} ${pluralize(hours, 'hour')}`;
  }
  return `${seconds} ${pluralize(seconds, 'second')}`;
}

/** The public buy route this app serves, never a concept-only host. */
export function buyLink(linkId: string, origin: string): string {
  return `${origin.replace(/\/+$/, '')}/buy/${encodeURIComponent(linkId)}`;
}

/** The `acct_••••7F3Q` shape the console shows for a provider account. */
export function maskAccount(id: string | null): string {
  if (!id) return 'not set';
  const prefix = id.match(/^[a-z]+_/i)?.[0] ?? '';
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
