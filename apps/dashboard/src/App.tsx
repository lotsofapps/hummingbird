import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ProjectView } from '@flea-market/contracts';
import { api, errorMessage, type SignInProvider } from './api';
import { Empty, ErrorBanner, Ghost, Loading } from './components';
import { shortId } from './format';
import {
  itemIdFromPath,
  pathForTab,
  planNameFromPath,
  tabFromPath,
  useRoute,
  type Tab,
} from './route';
import { AuditPage } from './pages/AuditPage';
import { AlertsPage } from './pages/AlertsPage';
import { BuyPage } from './pages/BuyPage';
import { ClaimsPage } from './pages/ClaimsPage';
import { ConnectionsPage } from './pages/ConnectionsPage';
import { EntitlementsPage } from './pages/EntitlementsPage';
import { ItemsPage } from './pages/ItemsPage';
import { CouponsPage } from './pages/CouponsPage';
import { OrdersPage } from './pages/OrdersPage';
import { PlansPage } from './pages/PlansPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { PurchasePage } from './pages/PurchasePage';
import { RecoverPage } from './pages/RecoverPage';

const tabs: { id: Tab; label: string }[] = [
  { id: 'projects', label: 'Projects' },
  { id: 'connections', label: 'Connections' },
  { id: 'plans', label: 'Plans' },
  { id: 'items', label: 'Items' },
  { id: 'orders', label: 'Orders' },
  { id: 'claims', label: 'Claims' },
  { id: 'coupons', label: 'Coupons' },
  { id: 'entitlements', label: 'Entitlements' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'audit', label: 'Audit log' },
];

/** These tabs read project-owned rows, so the rail gates them on a project. */
const projectTabs = new Set<Tab>([
  'plans',
  'items',
  'orders',
  'claims',
  'coupons',
  'entitlements',
  'alerts',
  'audit',
]);

const tabLabels: Record<Tab, string> = {
  projects: 'Projects',
  plans: 'Plans',
  items: 'Sellable items',
  orders: 'Orders',
  claims: 'Claims',
  coupons: 'Coupons',
  entitlements: 'Entitlements',
  alerts: 'Alerts',
  audit: 'Audit log',
  connections: 'Connections',
};

/**
 * Hand-drawn inline icons on the 14 px grid at 1.25 px stroke
 * (docs/design-system.md §9.2). Decorative: the label carries the name.
 */
function TabIcon({ id }: { id: Tab }) {
  const paths: Record<Tab, ReactNode> = {
    projects: (
      <>
        <path d="M2 3.5h4l1.2 1.5H12v6.5H2z" />
        <path d="M2 6.5h10" />
      </>
    ),
    plans: (
      <>
        <path d="M3 1.75h8v10.5H3z" />
        <path d="M5 4.5h4M5 7h4M5 9.5h2.5" />
      </>
    ),
    items: (
      <>
        <path d="M2.5 4.5 7 2l4.5 2.5v5L7 12 2.5 9.5z" />
        <path d="M2.5 4.5 7 7l4.5-2.5M7 7v5" />
      </>
    ),
    orders: (
      <>
        <path d="M3 1.5h8v11l-2-1.5-2 1.5-2-1.5-2 1.5z" />
        <path d="M5 4.5h4M5 7h4" />
      </>
    ),
    claims: (
      <>
        <path d="M3.5 1.5h7v11h-7z" />
        <path d="M5 4.5h4M5 7h4M5 9.5h2.5" />
        <path d="M9 9.5h1.5v2H9z" />
      </>
    ),
    coupons: (
      <>
        <path d="M2 4.5h10v2a1.5 1.5 0 0 0 0 3v2H2v-2a1.5 1.5 0 0 0 0-3z" />
        <path d="M5.5 4.5v5M8.5 4.5v5" />
      </>
    ),
    entitlements: (
      <>
        <circle cx="4.5" cy="9.5" r="2.5" />
        <path d="M6.5 7.5 11 3M9 5l1.5 1.5M10.5 3.5 12 5" />
      </>
    ),
    alerts: (
      <>
        <path d="M3.5 9.5V6.5a3.5 3.5 0 0 1 7 0v3" />
        <path d="M2.5 9.5h9M6 11.5h2" />
      </>
    ),
    audit: (
      <>
        <path d="M2 7a5 5 0 1 1 1.5 3.6" />
        <path d="M2 3.5V7h3.5" />
        <path d="M7 4.5V7l1.8 1.2" />
      </>
    ),
    connections: (
      <>
        <path d="M5 2.5v2.5M9 2.5v2.5" />
        <path d="M3.5 5h7v1.5A3.5 3.5 0 0 1 7 10 3.5 3.5 0 0 1 3.5 6.5z" />
        <path d="M7 10v1.5" />
      </>
    ),
  };
  return (
    <svg
      className="tab-icon"
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[id]}
    </svg>
  );
}

const signInErrors: Record<string, string> = {
  invalid_request:
    'The sign-in response was incomplete. Please start sign-in again.',
  signin_failed: 'Sign-in failed. Please try again.',
  unprovisioned:
    'This account has no creator access. Ask the platform operator to provision it, then sign in again.',
};

function signInError(): string | null {
  const code = new URLSearchParams(window.location.search).get('error');
  if (!code) return null;
  return signInErrors[code] ?? 'Sign-in failed. Please try again.';
}

/**
 * The landing vignette: a receipt, a blueprint and one red mark. Decorative
 * only (§9), drawn in the same palette as the console, never a gradient.
 */
function IdentityArt() {
  return (
    <svg
      className="identity-art"
      viewBox="0 0 420 340"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <rect
        x="34"
        y="42"
        width="206"
        height="256"
        fill="var(--slip)"
        stroke="var(--rule)"
      />
      <path d="M34 286h206" stroke="var(--rule)" strokeDasharray="4 5" />
      <rect x="56" y="68" width="92" height="9" fill="var(--ink)" />
      <rect x="56" y="92" width="150" height="3" fill="var(--rule)" />
      {[0, 1, 2, 3].map((row) => (
        <g key={row}>
          <rect
            x="56"
            y={116 + row * 26}
            width={row % 2 === 0 ? 74 : 96}
            height="3"
            fill="var(--ink2)"
          />
          <rect
            x="186"
            y={116 + row * 26}
            width="34"
            height="3"
            fill="var(--ink2)"
          />
        </g>
      ))}
      <path d="M56 224h164" stroke="var(--rule)" strokeDasharray="3 4" />
      <rect x="56" y="240" width="52" height="7" fill="var(--ink)" />
      <rect x="176" y="240" width="44" height="7" fill="var(--ink)" />
      <rect x="56" y="258" width="164" height="3" fill="var(--rule2)" />
      <g transform="rotate(-7 300 246)">
        <rect x="254" y="224" width="96" height="44" fill="var(--green)" />
        <path d="M270 246h64" stroke="var(--paper)" strokeWidth="3" />
      </g>
      <rect
        x="252"
        y="38"
        width="132"
        height="112"
        stroke="var(--blue)"
        strokeWidth="0.75"
      />
      <path
        d="M252 74h132M252 110h132M296 38v112M340 38v112"
        stroke="var(--blue)"
        strokeWidth="0.5"
        opacity="0.5"
      />
      <path
        d="M264 126l28-30 24 18 30-38"
        stroke="var(--blue)"
        strokeWidth="1.25"
      />
      <circle cx="212" cy="52" r="9" fill="var(--red)" />
      <path d="M20 314h380" stroke="var(--rule)" />
    </svg>
  );
}

export function SignInOptions({
  providers,
  error = null,
}: {
  providers: readonly SignInProvider[] | null;
  error?: string | null;
}) {
  const [signingIn, setSigningIn] = useState<string | null>(null);

  function begin(id: string, event: { preventDefault(): void }) {
    if (signingIn !== null) {
      event.preventDefault();
      return;
    }
    setSigningIn(id);
  }

  return (
    <main className="identity">
      <Ghost>hummingbird</Ghost>
      <div className="identity-grid">
        <div className="identity-inner">
          <p className="label">creator console</p>
          <h1>sign in</h1>
          <p className="lede">Sell a plan. We keep the books.</p>
          <p className="identity-sub">
            Orders, claims and usage in one quiet place.
          </p>
          {error ? <ErrorBanner message={error} /> : null}
          <div className="actions">
            {providers === null ? (
              <a
                className={
                  signingIn === 'default' ? 'button is-busy' : 'button'
                }
                href={api.loginUrl}
                aria-busy={signingIn === 'default' || undefined}
                onClick={(event) => begin('default', event)}
              >
                {signingIn === 'default' ? (
                  <>
                    <span className="button-spinner" aria-hidden="true" />
                    signing in…
                  </>
                ) : (
                  'Sign in'
                )}
              </a>
            ) : providers.length === 0 ? (
              <p className="muted">
                Sign-in is not configured. Ask the platform operator.
              </p>
            ) : (
              providers.map((provider, index) => {
                const busy = signingIn === provider.id;
                const waiting = signingIn !== null && !busy;
                return (
                  <a
                    key={provider.id}
                    className={[
                      index === 0 ? 'button' : 'button secondary',
                      busy ? 'is-busy' : '',
                      waiting ? 'is-disabled' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    href={api.providerLoginUrl(provider.login_path)}
                    aria-busy={busy || undefined}
                    aria-disabled={waiting || undefined}
                    onClick={(event) => begin(provider.id, event)}
                  >
                    {busy ? (
                      <>
                        <span className="button-spinner" aria-hidden="true" />
                        signing in…
                      </>
                    ) : (
                      `Sign in with ${provider.label}`
                    )}
                  </a>
                );
              })
            )}
          </div>
        </div>
        <IdentityArt />
      </div>
      <div className="identity-foot">
        <span>
          <span className="live-dot" aria-hidden="true" />
          creator console
        </span>
      </div>
    </main>
  );
}

function SignIn() {
  const error = signInError();
  const [providers, setProviders] = useState<readonly SignInProvider[] | null>(
    null,
  );

  useEffect(() => {
    let current = true;
    api.signInProviders().then(
      (body) => {
        if (current) setProviders(body.providers);
      },
      () => {
        // Keep the existing sign-in link as the fallback.
        if (current) setProviders(null);
      },
    );
    return () => {
      current = false;
    };
  }, []);

  return <SignInOptions providers={providers} error={error} />;
}

export function App() {
  const { path, navigate } = useRoute();
  if (path.startsWith('/buy/')) {
    const raw = path.slice('/buy/'.length);
    let slug = raw;
    try {
      slug = decodeURIComponent(raw);
    } catch {
      // A malformed escape cannot name an item; the API will answer 404.
    }
    return <BuyPage slug={slug} />;
  }
  if (path === '/purchase') return <PurchasePage />;
  if (path === '/recover') return <RecoverPage />;
  return <CreatorApp route={path} onNavigate={navigate} />;
}

function creatorDate(): string {
  return new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

function CreatorApp({
  route,
  onNavigate,
}: {
  route: string;
  onNavigate: (path: string) => void;
}) {
  const [creatorId, setCreatorId] = useState<string | null | undefined>(
    undefined,
  );
  const [error, setError] = useState<string | null>(null);
  const tab = tabFromPath(route);
  const planName = planNameFromPath(route);
  const itemId = itemIdFromPath(route);
  const go = (next: Tab) => onNavigate(pathForTab(next));
  const [projects, setProjects] = useState<ProjectView[] | null>(null);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectsVersion, setProjectsVersion] = useState(0);

  const reloadProjects = () => setProjectsVersion((value) => value + 1);
  const selected =
    projects?.find((project) => project.id === projectId) ?? null;

  function chooseProject(id: string) {
    setProjectId(id);
    go('plans');
  }

  // At 390 the rail is a horizontal strip, so the section you pick can start
  // off-screen. Move only the strip, never the page (§9.2).
  const tabsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = tabsRef.current;
    const active = nav?.querySelector<HTMLElement>('.tab.active');
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    const strip = nav.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    if (item.left < strip.left) nav.scrollLeft += item.left - strip.left - 8;
    else if (item.right > strip.right)
      nav.scrollLeft += item.right - strip.right + 8;
  }, [tab]);

  useEffect(() => {
    let current = true;
    api.session().then(
      (id) => {
        if (current) setCreatorId(id);
      },
      (failure: unknown) => {
        if (current) setError(errorMessage(failure));
      },
    );
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    if (creatorId === undefined || creatorId === null) return;
    let current = true;
    setProjectsLoading(true);
    setProjectsError(null);
    api.listProjects().then(
      (list) => {
        if (!current) return;
        setProjects(list);
        setProjectId((existing) => {
          if (list.length === 0) return null;
          if (existing && list.some((project) => project.id === existing)) {
            return existing;
          }
          return (list.find((project) => project.state === 'live') ?? list[0]!)
            .id;
        });
        setProjectsLoading(false);
      },
      (failure: unknown) => {
        if (!current) return;
        setProjectsError(errorMessage(failure));
        setProjectsLoading(false);
      },
    );
    return () => {
      current = false;
    };
  }, [creatorId, projectsVersion]);

  if (error) {
    return (
      <main className="auth">
        <div className="auth-card">
          <h1>sign in</h1>
          <ErrorBanner message={error} />
          <div className="actions">
            <button onClick={() => window.location.reload()}>Retry</button>
          </div>
        </div>
      </main>
    );
  }

  if (creatorId === undefined) {
    return (
      <main className="auth">
        <Loading label="Opening the console…" />
      </main>
    );
  }

  if (creatorId === null) return <SignIn />;

  async function signOut() {
    try {
      await api.logout();
    } finally {
      setCreatorId(null);
    }
  }

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="/">
          Hummingbird
        </a>
        <span className="who">
          console · <span className="mono">{shortId(creatorId)}</span>
        </span>
        {selected ? (
          <span className="topbar-project">project · {selected.name}</span>
        ) : null}
        <button className="secondary" onClick={() => void signOut()}>
          Sign out
        </button>
      </header>
      <aside className="rail">
        <div className="rail-top">
          <a className="brand" href="/">
            Hummingbird
          </a>
          <p className="rail-tag">The money loop, at a glance.</p>
          <p className="label">
            <span className="live-dot" aria-hidden="true" />
            live · {creatorDate()}
          </p>
        </div>
        <nav className="tabs" aria-label="Sections" ref={tabsRef}>
          {tabs
            .filter((entry) => !projectTabs.has(entry.id))
            .map((entry) => {
              return (
                <button
                  key={entry.id}
                  className={entry.id === tab ? 'tab active' : 'tab'}
                  aria-current={entry.id === tab ? 'page' : undefined}
                  onClick={() => go(entry.id)}
                >
                  <TabIcon id={entry.id} />
                  <span className="tab-label">{entry.label}</span>
                </button>
              );
            })}
          <p className="rail-cut" aria-hidden="true" />
          <p className="rail-group">
            <span className="label">in a project</span>
            {selected === null ? (
              <span className="rail-chip">needs a project</span>
            ) : null}
          </p>
          {tabs
            .filter((entry) => projectTabs.has(entry.id))
            .map((entry) => {
              const gated = selected === null;
              return (
                <button
                  key={entry.id}
                  className={entry.id === tab ? 'tab active' : 'tab'}
                  aria-current={entry.id === tab ? 'page' : undefined}
                  aria-disabled={gated || undefined}
                  aria-label={
                    gated ? `${entry.label} needs a project` : undefined
                  }
                  title={gated ? 'Choose a project first' : undefined}
                  onClick={() => {
                    if (!gated) go(entry.id);
                  }}
                >
                  <TabIcon id={entry.id} />
                  <span className="tab-label">{entry.label}</span>
                </button>
              );
            })}
        </nav>
        <div className="rail-foot">
          <span className="label">creator</span>
          <span className="mono">{shortId(creatorId)}</span>
          <button className="quiet" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </aside>
      <div className="workspace">
        <main className="content" id="main">
          {tab === 'projects' ? (
            <ProjectsPage
              projects={projects}
              error={projectsError}
              loading={projectsLoading}
              selectedId={projectId}
              onSelect={chooseProject}
              onReload={reloadProjects}
              onOpenConnections={() => go('connections')}
            />
          ) : null}
          {tab !== 'projects' && tab !== 'connections' && selected === null ? (
            projectsLoading ? (
              <Loading />
            ) : (
              <section>
                <div className="section-head">
                  <h1>{tabLabels[tab]}</h1>
                </div>
                <Empty>
                  A project scopes every tab. Create one on Projects first.
                </Empty>
                <button onClick={() => go('projects')}>Projects</button>
              </section>
            )
          ) : null}
          {selected !== null ? (
            <>
              {tab === 'plans' ? (
                <PlansPage
                  project={selected}
                  onChange={() => go('projects')}
                  onOpenTab={go}
                  focus={planName ? { name: planName, path: route } : null}
                  onOpenDetail={(name) =>
                    onNavigate(`/plans/${encodeURIComponent(name)}`)
                  }
                  onBackToList={() => onNavigate('/plans')}
                />
              ) : null}
              {tab === 'items' ? (
                <ItemsPage
                  project={selected}
                  onChange={() => go('projects')}
                  focus={itemId ? { id: itemId, path: route } : null}
                  onOpenDetail={(id) =>
                    onNavigate(`/items/${encodeURIComponent(id)}`)
                  }
                  onBackToList={() => onNavigate('/items')}
                  onOpenPlan={(name) =>
                    onNavigate(`/plans/${encodeURIComponent(name)}`)
                  }
                  onOpenConnections={() => go('connections')}
                />
              ) : null}
              {tab === 'coupons' ? <CouponsPage project={selected} /> : null}
              {tab === 'orders' ? (
                <OrdersPage
                  project={selected}
                  onChange={() => go('projects')}
                />
              ) : null}
              {tab === 'claims' ? (
                <ClaimsPage
                  project={selected}
                  onChange={() => go('projects')}
                />
              ) : null}
              {tab === 'entitlements' ? (
                <EntitlementsPage
                  project={selected}
                  onChange={() => go('projects')}
                />
              ) : null}
              {tab === 'alerts' ? (
                <AlertsPage
                  project={selected}
                  onChange={() => go('projects')}
                  onOpenOrders={() => go('orders')}
                />
              ) : null}
              {tab === 'audit' ? (
                <AuditPage project={selected} onChange={() => go('projects')} />
              ) : null}
            </>
          ) : null}
          {tab === 'connections' ? (
            <ConnectionsPage
              project={selected}
              onChange={() => go('projects')}
            />
          ) : null}
          {/* §1/§9 — punk owns the cover and the empty state, never a data
              page. In flow at the foot of the page it cannot collide with a
              control, and it cannot be cut by an overlay's clipping. */}
          {tab === 'plans' && selected !== null ? (
            <Ghost>hummingbird</Ghost>
          ) : null}
        </main>
      </div>
    </div>
  );
}
