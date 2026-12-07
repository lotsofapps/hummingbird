import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ProjectView } from '@flea-market/contracts';
import { api, errorMessage, type SignInProvider } from './api';
import { CopyBuyLink, Empty, ErrorBanner, Ghost, Loading } from './components';
import {
  accessViewFromPath,
  destinationFromPath,
  destinations,
  offerIdFromPath,
  pathForDestination,
  planNameFromPath,
  useRoute,
  type Destination,
} from './route';
import { AuditPage } from './pages/AuditPage';
import { AlertsPage } from './pages/AlertsPage';
import { BuyPage } from './pages/BuyPage';
import { ItemsPage } from './pages/ItemsPage';
import { OperatorRequestsPage } from './pages/OperatorRequestsPage';
import { ProjectSettingsPage } from './pages/ProjectSettingsPage';
import { PurchasePage } from './pages/PurchasePage';
import { RecoverPage } from './pages/RecoverPage';
import { TodayPage } from './pages/TodayPage';
import { SalesPage } from './pages/SalesPage';
import { AccessPage } from './pages/AccessPage';
import { ShopPage } from './pages/ShopPage';
import { TicketPage } from './pages/TicketPage';
import { buyLink } from './format';

/**
 * Hand-drawn inline icons on the 16 px grid at 1.25 px stroke.
 * Decorative: the label carries the name.
 */
function TabIcon({ id }: { id: Destination }) {
  const paths: Record<Destination, ReactNode> = {
    today: (
      <>
        <path d="M2 6.5 8 2l6 4.5V14H2z" />
        <path d="M6 14V9h4v5" />
      </>
    ),
    offers: (
      <>
        <path d="M2 3h7l5 5-6 6-6-6z" />
        <circle cx="5.5" cy="5.5" r="1" />
      </>
    ),
    sales: (
      <>
        <path d="M3 2h10v12H3z" />
        <path d="M5 5h6M5 8h6M5 11h3" />
      </>
    ),
    access: (
      <>
        <circle cx="5" cy="8" r="3" />
        <path d="M8 8h6M12 8v3" />
      </>
    ),
    shop: (
      <>
        <path d="M2 6 8 2l6 4v1H2z" />
        <path d="M4 7v6M8 7v6M12 7v6M2 14h12" />
      </>
    ),
  };
  return (
    <svg
      className="tab-icon"
      width="16"
      height="16"
      viewBox="0 0 16 16"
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
  if (path.startsWith('/ticket/')) {
    return <TicketPage token={path.slice('/ticket/'.length)} />;
  }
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
  if (path === '/operator/requests') return <OperatorRequestsPage />;
  return <CreatorApp route={path} onNavigate={navigate} />;
}

function chromeDate(): string {
  const now = new Date();
  const date = now.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const time = now.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${date} · ${time}`;
}

type Summary = {
  items: Awaited<ReturnType<typeof api.listItems>>;
  orders: Awaited<ReturnType<typeof api.listOrders>>;
  claims: Awaited<ReturnType<typeof api.listClaims>>;
};

function ProjectSwitcher({
  projects,
  selectedId,
  onSelect,
  onReload,
  onClose,
}: {
  projects: ProjectView[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onReload: () => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<
    | { mode: 'new' }
    | { mode: 'rename'; project: ProjectView }
    | { mode: 'archive'; project: ProjectView }
    | null
  >(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open(next: NonNullable<typeof form>) {
    setForm(next);
    setName(next.mode === 'rename' ? next.project.name : '');
    setError(null);
  }

  async function save() {
    if (!form || form.mode === 'archive') return;
    setSaving(true);
    setError(null);
    try {
      if (form.mode === 'new') {
        await api.createProject({ name: name.trim() });
      } else {
        await api.renameProject(form.project.id, { name: name.trim() });
      }
      setForm(null);
      onReload();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  async function archive() {
    if (!form || form.mode !== 'archive') return;
    setSaving(true);
    setError(null);
    try {
      await api.archiveProject(form.project.id);
      setForm(null);
      onReload();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="switcher-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="switcher-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Choose project"
      >
        <header className="switcher-head">
          <h2>Projects</h2>
          <button
            type="button"
            className="quiet"
            aria-label="Close project switcher"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <ul className="switcher-list">
          {projects.map((project) => (
            <li
              key={project.id}
              className={project.id === selectedId ? 'is-selected' : undefined}
            >
              <button
                type="button"
                className="switcher-pick"
                onClick={() => onSelect(project.id)}
              >
                <b>{project.name}</b>
                <span className="state">
                  {project.state === 'live' ? 'Live' : 'Archived'}
                </span>
              </button>
              <span className="switcher-actions">
                <button
                  type="button"
                  className="quiet"
                  onClick={() => open({ mode: 'rename', project })}
                >
                  Rename
                </button>
                {project.state === 'live' ? (
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => open({ mode: 'archive', project })}
                  >
                    Archive
                  </button>
                ) : null}
              </span>
            </li>
          ))}
          {projects.length === 0 ? (
            <li className="muted">No projects yet.</li>
          ) : null}
        </ul>

        {form?.mode === 'archive' ? (
          <div className="switcher-form">
            <h3>Archive {form.project.name}?</h3>
            <p>
              Items in {form.project.name} stop selling. The project and its
              history stay readable.
            </p>
            {error ? <ErrorBanner message={error} /> : null}
            <div className="actions">
              <button
                type="button"
                disabled={saving}
                onClick={() => void archive()}
              >
                {saving ? 'Archiving…' : 'Confirm archive'}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setForm(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : form ? (
          <form
            className="switcher-form"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <label>
              Project name
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={200}
                required
              />
            </label>
            {error ? <ErrorBanner message={error} /> : null}
            <div className="actions">
              <button type="submit" disabled={saving || name.trim() === ''}>
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setForm(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="switcher-create"
            onClick={() => open({ mode: 'new' })}
          >
            Create project
          </button>
        )}
      </section>
    </div>
  );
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
  const destination = destinationFromPath(route);
  const planName = planNameFromPath(route);
  const offerId = offerIdFromPath(route);
  const subview: 'offers' | 'plans' | 'coupons' =
    planName !== null || route === '/offers/plans'
      ? 'plans'
      : route === '/offers/coupons'
        ? 'coupons'
        : 'offers';
  const [projects, setProjects] = useState<ProjectView[] | null>(null);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectsVersion, setProjectsVersion] = useState(0);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const tabsRef = useRef<HTMLElement>(null);

  const reloadProjects = () => setProjectsVersion((value) => value + 1);
  const selected =
    projects?.find((project) => project.id === projectId) ?? null;

  function chooseProject(id: string) {
    setProjectId(id);
    setSwitcherOpen(false);
    onNavigate('/');
  }

  useEffect(() => {
    const nav = tabsRef.current;
    const active = nav?.querySelector<HTMLElement>('.tab.active');
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    const strip = nav.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    if (item.left < strip.left) nav.scrollLeft += item.left - strip.left - 8;
    else if (item.right > strip.right)
      nav.scrollLeft += item.right - strip.right + 8;
  }, [destination]);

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

  useEffect(() => {
    if (!projectId) {
      setSummary(null);
      return;
    }
    let current = true;
    Promise.all([
      api.listItems(projectId),
      api.listOrders(projectId, 100),
      api.listClaims(projectId, 100),
    ]).then(
      ([items, orders, claims]) => {
        if (current) setSummary({ items, orders, claims });
      },
      () => {
        if (current) setSummary(null);
      },
    );
    return () => {
      current = false;
    };
  }, [projectId]);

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

  const published = summary?.items.find((item) => item.published_at) ?? null;
  const focusedItem = offerId
    ? (summary?.items.find((entry) => entry.id === offerId) ?? null)
    : null;
  const shareItem = focusedItem ?? published;
  const primaryBuyUrl = shareItem
    ? buyLink(shareItem.slug, window.location.origin)
    : null;
  const counts: Partial<Record<Destination, number | undefined>> = {
    offers: summary?.items.length,
    sales: summary?.orders.length,
    access: summary
      ? summary.claims.filter(
          (claim) => claim.state === 'issued' || claim.state === 'redeemed',
        ).length
      : undefined,
  };
  const account =
    route === '/alerts'
      ? 'alerts'
      : route === '/audit'
        ? 'audit'
        : route === '/settings'
          ? 'settings'
          : null;

  const onSubView = (view: 'offers' | 'plans' | 'coupons') =>
    onNavigate(
      view === 'offers'
        ? '/offers'
        : view === 'plans'
          ? '/offers/plans'
          : '/offers/coupons',
    );

  return (
    <div className="app">
      <aside className="rail">
        <a className="rail-brand" href="/">
          <span className="wordmark">HUMMINGBIRD</span>
          <span className="rail-sub">
            The money loop,
            <br />
            at a glance.
          </span>
        </a>
        <button
          type="button"
          className="project-caption"
          onClick={() => setSwitcherOpen(true)}
        >
          <span className="dot" aria-hidden="true" />
          <b>{selected?.name ?? 'No project'}</b>
          <span className="ch">change</span>
        </button>
        <nav className="destinations" aria-label="Console" ref={tabsRef}>
          {destinations.map((entry) => (
            <button
              key={entry.id}
              className={entry.id === destination ? 'tab active' : 'tab'}
              aria-current={entry.id === destination ? 'page' : undefined}
              onClick={() => onNavigate(pathForDestination(entry.id))}
            >
              <TabIcon id={entry.id} />
              <span className="tab-label">{entry.label}</span>
              {counts[entry.id] !== undefined ? (
                <span className="ct">{counts[entry.id]}</span>
              ) : null}
            </button>
          ))}
        </nav>
        <div className="railfoot">
          <button type="button" onClick={() => onNavigate('/alerts')}>
            Alerts
          </button>
          <button type="button" onClick={() => onNavigate('/audit')}>
            Audit log
          </button>
          <button type="button" onClick={() => onNavigate('/settings')}>
            Project settings
          </button>
          <button type="button" onClick={() => onNavigate('/shop')}>
            Notification email
          </button>
          <button type="button" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <span className="mobile-brand">Hummingbird</span>
          <span className="crumbs">{chromeDate()}</span>
          <div className="acts">
            <button
              type="button"
              className="mobile-project"
              onClick={() => setSwitcherOpen(true)}
            >
              {selected?.name ?? 'No project'} ▾
            </button>
            <details className="account-menu">
              <summary>Account</summary>
              <div>
                <button onClick={() => onNavigate('/alerts')}>Alerts</button>
                <button onClick={() => onNavigate('/audit')}>Audit log</button>
                <button onClick={() => onNavigate('/settings')}>
                  Project settings
                </button>
                <button onClick={() => onNavigate('/shop')}>
                  Notification email
                </button>
                <button onClick={() => void signOut()}>Sign out</button>
              </div>
            </details>
            {destination === 'today' && primaryBuyUrl ? (
              <CopyBuyLink
                url={primaryBuyUrl}
                label="Copy buy link"
                className="primary"
              />
            ) : null}
          </div>
        </header>
        <main className="content" id="main">
          {projectsError ? <ErrorBanner message={projectsError} /> : null}
          {account === 'alerts' && selected ? (
            <AlertsPage
              project={selected}
              onChange={() => setSwitcherOpen(true)}
              onOpenOrders={() => onNavigate('/sales')}
            />
          ) : null}
          {account === 'audit' && selected ? (
            <AuditPage
              project={selected}
              onChange={() => setSwitcherOpen(true)}
            />
          ) : null}
          {account === 'settings' ? (
            <ProjectSettingsPage
              project={selected}
              onChange={() => setSwitcherOpen(true)}
            />
          ) : null}
          {account === null && projectsLoading && selected === null ? (
            <Loading />
          ) : null}
          {account === null && !projectsLoading && selected === null ? (
            <section>
              <div className="phead">
                <h1>No project yet</h1>
                <p className="sub">A project is one AI service.</p>
              </div>
              <Empty>
                Create a project to open your shop, offers and sales.
              </Empty>
              <button type="button" onClick={() => setSwitcherOpen(true)}>
                Create project
              </button>
            </section>
          ) : null}
          {account === null && selected !== null ? (
            <>
              {destination === 'today' ? (
                <TodayPage
                  project={selected}
                  buyUrl={primaryBuyUrl}
                  onAllSales={() => onNavigate('/sales')}
                />
              ) : null}
              {destination === 'offers' ? (
                <ItemsPage
                  project={selected}
                  onChange={() => setSwitcherOpen(true)}
                  subview={subview}
                  focus={offerId ? { id: offerId, path: route } : null}
                  planFocus={planName ? { name: planName, path: route } : null}
                  onSubView={onSubView}
                  onOpenDetail={(id) =>
                    onNavigate(`/offers/${encodeURIComponent(id)}`)
                  }
                  onBackToList={() => onNavigate('/offers')}
                  onOpenPlan={(name) =>
                    onNavigate(`/offers/plans/${encodeURIComponent(name)}`)
                  }
                  onOpenPlanDetail={(name) =>
                    onNavigate(`/offers/plans/${encodeURIComponent(name)}`)
                  }
                  onBackToPlans={() => onNavigate('/offers/plans')}
                  onOpenConnections={() => onNavigate('/shop')}
                />
              ) : null}
              {destination === 'sales' ? (
                <SalesPage
                  project={selected}
                  onOpenClaims={() => onNavigate('/access/claims')}
                />
              ) : null}
              {destination === 'access' ? (
                <AccessPage
                  project={selected}
                  view={accessViewFromPath(route)}
                  onChange={() => setSwitcherOpen(true)}
                  onChangeView={(view) =>
                    onNavigate(view === 'claims' ? '/access/claims' : '/access')
                  }
                />
              ) : null}
              {destination === 'shop' ? (
                <ShopPage
                  project={selected}
                  onChange={() => setSwitcherOpen(true)}
                  onEditOptions={() => onNavigate('/offers/plans')}
                  onOpenAudit={() => onNavigate('/audit')}
                  onOpenOrders={() => onNavigate('/sales')}
                  onOpenSettings={() => onNavigate('/settings')}
                />
              ) : null}
            </>
          ) : null}
        </main>
      </div>

      <nav className="mobile-tabs" aria-label="Console">
        {destinations.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={entry.id === destination ? 'tab active' : 'tab'}
            aria-current={entry.id === destination ? 'page' : undefined}
            onClick={() => onNavigate(pathForDestination(entry.id))}
          >
            <TabIcon id={entry.id} />
            <span className="tab-label">{entry.label}</span>
          </button>
        ))}
      </nav>

      {switcherOpen && projects !== null ? (
        <ProjectSwitcher
          projects={projects}
          selectedId={projectId}
          onSelect={chooseProject}
          onReload={reloadProjects}
          onClose={() => setSwitcherOpen(false)}
        />
      ) : null}
    </div>
  );
}
