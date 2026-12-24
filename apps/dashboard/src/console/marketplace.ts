import type { MarketplaceTheme } from '@hummingbird/contracts';

export type MarketplaceThemeOption = {
  id: MarketplaceTheme;
  label: string;
  description: string;
  shows: string;
  preview: string;
};

export const marketplaceThemeOptions: readonly MarketplaceThemeOption[] = [
  {
    id: 'slip',
    label: 'Slip',
    description: 'Warm paper, serif titles, quiet list.',
    shows: 'Shows: Mark · Cover · Offer Cover · Offer Gallery (4)',
    preview: '/marketplace/home-slip.png',
  },
  {
    id: 'exhibit',
    label: 'Exhibit',
    description: 'Near-black, big media, bold uppercase.',
    shows:
      'Shows: Mark · Cover · Intro Video · Offer Cover · Offer Video · Offer Gallery (6)',
    preview: '/marketplace/home-exhibit.png',
  },
  {
    id: 'index',
    label: 'Index',
    description: 'Cool white, compact catalogue rows.',
    shows: 'Shows: Mark · Banner · Offer Cover · Offer Gallery (4)',
    preview: '/marketplace/home-index.png',
  },
];

export function marketplaceThemeLabel(theme: MarketplaceTheme): string {
  return (
    marketplaceThemeOptions.find((option) => option.id === theme)?.label ??
    'Slip'
  );
}

export function marketplaceUrlProblem(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > 2000 || !trimmed.startsWith('https://'))
    return 'Enter an HTTPS URL.';
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:') return 'Enter an HTTPS URL.';
  } catch {
    return 'Enter an HTTPS URL.';
  }
  return null;
}

export function normalizedMediaUrl(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function publicProjectLink(publicId: string, origin: string): string {
  const base = origin.trim().replace(/\/+$/, '') || 'https://hmb.sh';
  return `${base}/p/${encodeURIComponent(publicId)}`;
}
