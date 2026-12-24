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
  | 'project/name'
  | 'project/payment'
  | 'project/offer-options'
  | 'project/marketplace'
  | 'project/archive'
  | 'mode'
  | 'your-service'
  | 'your-service/endpoint'
  | 'your-service/services'
  | 'your-service/guide'
  | 'api-tokens'
  | 'activity';

export type AccountView = 'index' | 'plan' | 'notifications' | 'identity';

export type Route =
  | { place: 'sales' }
  | { place: 'offers'; view: OfferView }
  | { place: 'setup'; view: SetupView }
  | { place: 'account'; view: AccountView };

const setupViews = new Set<SetupView>([
  'project',
  'project/name',
  'project/payment',
  'project/offer-options',
  'project/marketplace',
  'project/archive',
  'mode',
  'your-service',
  'your-service/endpoint',
  'your-service/services',
  'your-service/guide',
  'api-tokens',
  'activity',
]);

const accountViews = new Set<AccountView>([
  'plan',
  'notifications',
  'identity',
]);

function normalize(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

function segment(path: string, prefix: string): string | null {
  const match = new RegExp(`^/${prefix}/([^/]+)$`).exec(path);
  const captured = match?.[1];
  if (!captured) return null;
  try {
    return decodeURIComponent(captured);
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

  if (path === '/account') return { place: 'account', view: 'index' };
  const account = path.startsWith('/account/')
    ? (path.slice('/account/'.length) as AccountView)
    : null;
  if (account !== null && accountViews.has(account))
    return { place: 'account', view: account };

  return { place: 'sales' };
}

export function pathForRoute(route: Route): string {
  if (route.place === 'sales') return '/sales';
  if (route.place === 'offers') {
    if (route.view.kind === 'index') return '/offers';
    if (route.view.kind === 'plans') return '/offers/plans';
    return `/offers/${encodeURIComponent(route.view.id)}`;
  }
  if (route.place === 'setup') {
    return route.view === 'index' ? '/setup' : `/setup/${route.view}`;
  }
  return route.view === 'index' ? '/account' : `/account/${route.view}`;
}

type HistoryState = { hbDepth?: number; hbScroll?: number };

function numberField(state: unknown, field: keyof HistoryState): number {
  if (state && typeof state === 'object') {
    const value = (state as Record<string, unknown>)[field];
    if (typeof value === 'number') return value;
  }
  return 0;
}

/** A saved scroll, or null when the entry was never left (nothing to restore). */
function savedScroll(state: unknown): number | null {
  if (state && typeof state === 'object') {
    const value = (state as Record<string, unknown>).hbScroll;
    if (typeof value === 'number') return value;
  }
  return null;
}

/** Restore a page's scroll once it has rendered; retry while its data loads. */
function restoreScroll(target: number): void {
  let frames = 0;
  const step = () => {
    window.scrollTo(0, target);
    if (Math.abs(window.scrollY - target) <= 1 || frames++ > 90) return;
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * Console routes are real routes: the rail, trail and browser back button all
 * agree. The query is kept so `?order=` and `?plan=` deep links open a pane.
 * Each entry records its depth and scroll, so the console can offer one Back
 * control and return a child page to the list at the same place.
 */
export function useRoute(): {
  path: string;
  search: string;
  navigate: (next: string) => void;
  canGoBack: boolean;
} {
  const read = () => ({
    path: normalize(window.location.pathname),
    search: window.location.search,
  });
  const [location, setLocation] = useState(read);
  const [historyDepth, setHistoryDepth] = useState(() =>
    numberField(window.history.state, 'hbDepth'),
  );

  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    const onPop = () => {
      setLocation(read());
      setHistoryDepth(numberField(window.history.state, 'hbDepth'));
      const scroll = savedScroll(window.history.state);
      if (scroll !== null) restoreScroll(scroll);
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.history.scrollRestoration = previous;
    };
  }, []);

  const navigate = useCallback((next: string) => {
    const current: unknown = window.history.state;
    const depth = numberField(current, 'hbDepth');
    // Remember where this page was, so Back returns to the same place.
    window.history.replaceState(
      {
        ...(current && typeof current === 'object' ? current : {}),
        hbScroll: window.scrollY,
      },
      '',
    );
    window.history.pushState({ hbDepth: depth + 1 }, '', next);
    setHistoryDepth(depth + 1);
    setLocation({
      path: normalize(window.location.pathname),
      search: window.location.search,
    });
  }, []);

  return { ...location, navigate, canGoBack: historyDepth > 0 };
}
