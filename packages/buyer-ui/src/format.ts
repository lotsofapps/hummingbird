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

function pluralize(
  count: number,
  singular: string,
  plural = `${singular}s`,
): string {
  return count === 1 ? singular : plural;
}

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

const providerNames: Record<string, string> = {
  stripe: 'Stripe',
  paddle: 'Paddle',
  paypal: 'PayPal',
};

export function providerName(provider: string): string {
  return providerNames[provider] ?? provider;
}
