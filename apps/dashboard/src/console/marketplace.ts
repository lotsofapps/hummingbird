import type {
  MarketplaceAccent,
  MarketplaceTheme,
} from '@hummingbird/contracts';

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
    shows: 'Shows: Mark · Cover · Offer Cover · Offer Gallery (4)',
    preview: '/marketplace/home-index.png',
  },
  {
    id: 'pillow',
    label: 'Pillow',
    description: 'Blush ground, pill buttons, soft rounded cards.',
    shows: 'Shows: Mark · Cover · Offer Cover · Offer Gallery (4)',
    preview: '/marketplace/home-pillow.png',
  },
  {
    id: 'prompt',
    label: 'Prompt',
    description: 'Dark terminal, monospace, square corners.',
    shows: 'Shows: Mark · Cover · Offer Cover · Offer Gallery (4)',
    preview: '/marketplace/home-prompt.png',
  },
  {
    id: 'stamp',
    label: 'Stamp',
    description: 'Poster type, hard shadows, accent blocks.',
    shows: 'Shows: Mark · Cover · Offer Cover · Offer Gallery (4)',
    preview: '/marketplace/home-stamp.png',
  },
];

export function marketplaceThemeLabel(theme: MarketplaceTheme): string {
  return (
    marketplaceThemeOptions.find((option) => option.id === theme)?.label ??
    'Slip'
  );
}

/** The bundled accent colours, as shown in the editor swatches. */
export const accentColours: Record<MarketplaceAccent, string> = {
  rust: '#b53416',
  pine: '#1e5a45',
  navy: '#1f3f8f',
  amber: '#ffb454',
  sky: '#7cc8ff',
  lime: '#b9ef6a',
  cobalt: '#1b4de4',
  green: '#0e6a4c',
  plum: '#7a2e9e',
  bubblegum: '#c2255c',
  grape: '#5f3dc4',
  sea: '#0b6b7a',
  phosphor: '#8ef0a6',
  ice: '#8cc8ff',
  ember: '#ffa56b',
  tomato: '#ff5a36',
  acid: '#c6f03a',
};

/** The bundled theme assets are served from the platform's buyer origin. */
const platformOrigin = 'https://hmb.sh';

export function themeMarkArt(theme: MarketplaceTheme): string {
  return `${platformOrigin}/media/defaults/${theme}-mark.svg`;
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

export const mediaLoadError =
  'This link did not load. Use a direct HTTPS image link or use theme art.';

/** A simple browser-side load check for editor links. Unknown off-DOM is ok. */
export function mediaLinkLoads(
  value: string,
  kind: 'image' | 'video' = 'image',
): Promise<boolean> {
  const trimmed = value.trim();
  if (!trimmed) return Promise.resolve(true);
  if (typeof window === 'undefined' || typeof document === 'undefined')
    return Promise.resolve(true);
  if (kind === 'video') {
    return new Promise((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      let timer = 0;
      const finish = (ok: boolean) => {
        window.clearTimeout(timer);
        video.onloadedmetadata = null;
        video.onerror = null;
        video.removeAttribute('src');
        resolve(ok);
      };
      timer = window.setTimeout(() => finish(false), 5000);
      video.onloadedmetadata = () => finish(true);
      video.onerror = () => finish(false);
      video.src = trimmed;
    });
  }
  return new Promise((resolve) => {
    const image = new Image();
    const timer = window.setTimeout(() => resolve(false), 5000);
    image.onload = () => {
      window.clearTimeout(timer);
      resolve(true);
    };
    image.onerror = () => {
      window.clearTimeout(timer);
      resolve(false);
    };
    image.src = trimmed;
  });
}

export function normalizedMediaUrl(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function publicProjectLink(publicId: string, origin: string): string {
  const base = origin.trim().replace(/\/+$/, '') || 'https://hmb.sh';
  return `${base}/p/${encodeURIComponent(publicId)}`;
}
