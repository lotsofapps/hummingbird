import { useCallback, useEffect, useState } from 'react';

export const tabIds = [
  'projects',
  'plans',
  'items',
  'orders',
  'claims',
  'coupons',
  'entitlements',
  'alerts',
  'audit',
  'connections',
] as const;

export type Tab = (typeof tabIds)[number];

const tabSet = new Set<string>(tabIds);

function normalize(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

/** A tab is a real path, so browser back moves between sections too. */
export function pathForTab(tab: Tab): string {
  return tab === 'projects' ? '/' : `/${tab}`;
}

export function tabFromPath(path: string): Tab {
  const first = path.split('/')[1] ?? '';
  return tabSet.has(first) ? (first as Tab) : 'projects';
}

function segment(path: string, prefix: string): string | null {
  const match = new RegExp(`^/${prefix}/([^/]+)$`).exec(path);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return null;
  }
}

export function planNameFromPath(path: string): string | null {
  return segment(path, 'plans');
}

export function itemIdFromPath(path: string): string | null {
  return segment(path, 'items');
}

/**
 * Detail views are real routes (§9.7, §9.8): the `←` control and the browser
 * back button agree. The hook keeps one path state for the whole console.
 */
export function useRoute(): {
  path: string;
  navigate: (next: string) => void;
} {
  const [path, setPath] = useState(() => normalize(window.location.pathname));

  useEffect(() => {
    const onPop = () => setPath(normalize(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((next: string) => {
    const target = normalize(next);
    if (target !== normalize(window.location.pathname)) {
      window.history.pushState(null, '', target);
    }
    setPath(target);
  }, []);

  return { path, navigate };
}
