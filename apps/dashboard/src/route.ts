import { useCallback, useEffect, useState } from 'react';

/** The five rail destinations, in design order (design-system §3). */
export const destinations = [
  { id: 'today', label: 'Today' },
  { id: 'offers', label: 'Offers' },
  { id: 'sales', label: 'Sales' },
  { id: 'access', label: 'Access' },
  { id: 'shop', label: 'Shop' },
] as const;

export type Destination = (typeof destinations)[number]['id'];

const destinationSet = new Set<string>(destinations.map((entry) => entry.id));

function normalize(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

export function pathForDestination(destination: Destination): string {
  return destination === 'today' ? '/' : `/${destination}`;
}

/** A detail route keeps its parent destination selected. */
export function destinationFromPath(path: string): Destination {
  const first = path.split('/')[1] ?? '';
  // The store is served under /store on this host, so it opens the same page
  // as the shop destination rather than the Today page.
  if (first === 'store') return 'shop';
  if (destinationSet.has(first)) return first as Destination;
  return 'today';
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

/** `/offers/plans/:name` is the plan sub-view. */
export function planNameFromPath(path: string): string | null {
  return segment(path, 'offers/plans');
}

/** `/offers/:id` is an offer detail route, never a destination. */
export function offerIdFromPath(path: string): string | null {
  if (path === '/offers/plans' || path.startsWith('/offers/plans/'))
    return null;
  if (path === '/offers/coupons') return null;
  return segment(path, 'offers');
}

export type AccessView = 'entitlements' | 'claims';

export function accessViewFromPath(path: string): AccessView {
  return path === '/access/claims' ? 'claims' : 'entitlements';
}

/**
 * Detail views are real routes: the `←` control and the browser back button
 * agree. The hook keeps one path state for the whole console.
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
