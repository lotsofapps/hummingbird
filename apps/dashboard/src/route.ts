import { useCallback, useEffect, useState } from 'react';

/** The three places, in design order (design-system §3). */
export const places = [
  { id: 'sales', label: 'Sales' },
  { id: 'offers', label: 'Offers' },
  { id: 'setup', label: 'Setup' },
] as const;

export type Place = (typeof places)[number]['id'];

export type OfferView =
  { kind: 'index' } | { kind: 'plans' } | { kind: 'offer'; id: string };

export type SetupView =
  | 'index'
  | 'project'
  | 'your-service'
  | 'payments'
  | 'server-keys'
  | 'activity';

export type Route =
  | { place: 'sales' }
  | { place: 'offers'; view: OfferView }
  | { place: 'setup'; view: SetupView };

const setupViews = new Set<SetupView>([
  'project',
  'your-service',
  'payments',
  'server-keys',
  'activity',
]);

function normalize(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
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

/** Sales always opens. `/store` keeps its old buyer-facing flag and lands there. */
export function routeFromPath(path: string): Route {
  if (path === '/offers') return { place: 'offers', view: { kind: 'index' } };
  if (path === '/offers/plans')
    return { place: 'offers', view: { kind: 'plans' } };
  const offerId = segment(path, 'offers');
  if (offerId !== null)
    return { place: 'offers', view: { kind: 'offer', id: offerId } };

  if (path === '/setup') return { place: 'setup', view: 'index' };
  const setup = path.startsWith('/setup/')
    ? (path.slice('/setup/'.length) as SetupView)
    : null;
  if (setup !== null && setupViews.has(setup))
    return { place: 'setup', view: setup };

  return { place: 'sales' };
}

export function pathForRoute(route: Route): string {
  if (route.place === 'sales') return '/sales';
  if (route.place === 'offers') {
    if (route.view.kind === 'index') return '/offers';
    if (route.view.kind === 'plans') return '/offers/plans';
    return `/offers/${encodeURIComponent(route.view.id)}`;
  }
  return route.view === 'index' ? '/setup' : `/setup/${route.view}`;
}

/**
 * Console routes are real routes: the rail, trail and browser back button all
 * agree. The query is kept so `?order=` and `?plan=` deep links open a pane.
 */
export function useRoute(): {
  path: string;
  search: string;
  navigate: (next: string) => void;
} {
  const read = () => ({
    path: normalize(window.location.pathname),
    search: window.location.search,
  });
  const [location, setLocation] = useState(read);

  useEffect(() => {
    const onPop = () => setLocation(read());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((next: string) => {
    window.history.pushState(null, '', next);
    setLocation({
      path: normalize(window.location.pathname),
      search: window.location.search,
    });
  }, []);

  return { ...location, navigate };
}
