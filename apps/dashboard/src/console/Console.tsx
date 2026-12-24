import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type SyntheticEvent,
  type ReactNode,
} from 'react';
import type {
  NotificationView,
  ProjectMode,
  ProjectView,
  ServicePlanView,
} from '@hummingbird/contracts';
import { api, errorMessage } from '../api';
import { Icon, IconSprite } from '../icons';
import { type Route, type Place } from '../route';
import { SalesPage } from './SalesPage';
import { ConsoleViewSwitch } from './ConsoleViewSwitch';
import {
  CONSOLE_VIEW_STORAGE_KEY,
  archivedProjects,
  defaultConsoleView,
  isConsoleView,
  pickProjectForView,
  projectsInView,
  viewLabel,
} from './consoleView';
import { OffersPage } from './OffersPage';
import { OfferPage } from './OfferPage';
import { PlansPage } from './PlansPage';
import { SetupPage } from './SetupPage';
import {
  AccountIdentityPage,
  AccountIndexPage,
  AccountNotificationsPage,
  AccountPlanPage,
} from './AccountPages';
import {
  BackTrail,
  ErrorNote,
  Field,
  ConsoleBackContext,
  LoadingNote,
  PageSheetContext,
  Sheet,
  type LoadingLayout,
} from './ui';
import { SignIn } from '../SignIn';
import { ConsoleMessages } from './ConsoleMessages';

function useSession() {
  const [creatorId, setCreatorId] = useState<string | null | undefined>(
    undefined,
  );
  const [error, setError] = useState<string | null>(null);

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

  return { creatorId, error, setCreatorId };
}

function useProjects(enabled: boolean) {
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [active, setActive] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  if (active !== enabled) {
    setActive(enabled);
    setLoading(enabled);
  }

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    setLoading(true);
    api.listProjects().then(
      (rows) => {
        if (!current) return;
        setProjects(rows);
        setLoading(false);
      },
      (failure: unknown) => {
        if (!current) return;
        setError(errorMessage(failure));
        setLoading(false);
      },
    );
    return () => {
      current = false;
    };
  }, [enabled, version]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const remember = useCallback((project: ProjectView) => {
    setProjects((rows) =>
      rows.some((row) => row.id === project.id)
        ? rows.map((row) => (row.id === project.id ? project : row))
        : [...rows, project],
    );
  }, []);
  return { projects, loading, error, reload, remember };
}

function useServicePlan(enabled: boolean) {
  const [plan, setPlan] = useState<ServicePlanView | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    api.getServicePlan().then(
      (next) => {
        if (!current) return;
        setPlan(next);
        setError(null);
      },
      (failure: unknown) => {
        if (current) setError(failure);
      },
    );
    return () => {
      current = false;
    };
  }, [enabled, version]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  return { plan, error, reload };
}

function useNotification(enabled: boolean) {
  const [notification, setNotification] = useState<NotificationView | null>(
    null,
  );
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    api.getNotification().then(
      (next) => {
        if (!current) return;
        setNotification(next);
        setError(null);
      },
      (failure: unknown) => {
        if (current) setError(failure);
      },
    );
    return () => {
      current = false;
    };
  }, [enabled]);

  const remember = useCallback((next: NotificationView) => {
    setNotification(next);
    setError(null);
  }, []);
  return { notification, error, remember };
}

function initials(id: string): string {
  const letters = id.replace(/[^a-z0-9]/gi, '').slice(0, 2);
  return letters.toUpperCase() || '—';
}

function placeHead(route: Route): { title: string; band: string } {
  if (route.place === 'sales') return { title: 'Sales', band: 'band-sales' };
  if (route.place === 'offers') {
    return route.view.kind === 'plans'
      ? { title: 'Plans', band: 'band-plans' }
      : { title: 'Offers', band: 'band-offers' };
  }
  if (route.place === 'account') {
    const title =
      route.view === 'index'
        ? 'Account'
        : route.view === 'plan'
          ? 'Plan'
          : route.view === 'notifications'
            ? 'Notifications'
            : 'Identity';
    return { title, band: '' };
  }
  const heads: Record<string, { title: string; band: string }> = {
    index: { title: 'Setup', band: 'band-setup' },
    project: { title: 'Project', band: 'band-project' },
    'project/name': { title: 'Name', band: 'band-project' },
    'project/payment': { title: 'Payment', band: 'band-project' },
    'project/offer-options': { title: 'Offer options', band: 'band-project' },
    'project/marketplace': { title: 'Marketplace', band: 'band-project' },
    'project/archive': { title: 'Archive', band: 'band-project' },
    mode: { title: 'Project mode', band: 'band-project' },
    'your-service': { title: 'Your service', band: 'band-service' },
    'your-service/endpoint': { title: 'Endpoint', band: 'band-service' },
    'your-service/services': { title: 'Services', band: 'band-service' },
    'your-service/guide': { title: 'Guide', band: 'band-service' },
    'api-tokens': { title: 'API tokens', band: 'band-tokens' },
    activity: { title: 'Activity', band: 'band-activity' },
  };
  return heads[route.view] ?? { title: 'Setup', band: 'band-setup' };
}

function trailFor(route: Route): {
  parent?: { label: string; href: string };
  parents?: { label: string; href: string }[];
  current: string;
  backTo?: string;
} {
  if (route.place === 'sales') return { current: 'Sales' };
  if (route.place === 'account') {
    if (route.view === 'index') return { current: 'Account' };
    return {
      parent: { label: 'Account', href: '/account' },
      current: placeHead(route).title,
      backTo: '/account',
    };
  }
  if (route.place === 'offers') {
    if (route.view.kind === 'index') return { current: 'Offers' };
    if (route.view.kind === 'plans') {
      return {
        parent: { label: 'Offers', href: '/offers' },
        current: 'Plans',
      };
    }
    return {
      parent: { label: 'Offers', href: '/offers' },
      current: route.view.id,
    };
  }
  if (route.view === 'index') return { current: 'Setup' };
  if (route.view === 'project') {
    return {
      parents: [{ label: 'Setup', href: '/setup' }],
      current: 'Project',
    };
  }
  if (route.view.startsWith('project/')) {
    return {
      parents: [
        { label: 'Setup', href: '/setup' },
        { label: 'Project', href: '/setup/project' },
      ],
      current: placeHead(route).title,
      backTo: '/setup/project',
    };
  }
  if (route.view === 'your-service') {
    return {
      parents: [{ label: 'Setup', href: '/setup' }],
      current: 'Your service',
    };
  }
  if (route.view.startsWith('your-service/')) {
    return {
      parents: [
        { label: 'Setup', href: '/setup' },
        { label: 'Your service', href: '/setup/your-service' },
      ],
      current: placeHead(route).title,
      backTo: '/setup/your-service',
    };
  }
  return {
    parent: { label: 'Setup', href: '/setup' },
    current: placeHead(route).title,
  };
}

function isProjRoute(route: Route): boolean {
  return (
    route.place === 'setup' &&
    (route.view === 'project' ||
      route.view.startsWith('project/') ||
      route.view === 'your-service' ||
      route.view.startsWith('your-service/'))
  );
}

function loadingLayout(route: Route): LoadingLayout {
  if (route.place === 'sales') return 'sales';
  if (route.place === 'offers') {
    return route.view.kind === 'offer' ? 'offer' : 'rows';
  }
  if (route.place === 'account') {
    return route.view === 'index' ? 'setup' : 'sections';
  }
  if (
    route.view === 'index' ||
    route.view === 'project' ||
    route.view === 'your-service'
  ) {
    return 'setup';
  }
  if (
    route.view === 'mode' ||
    route.view.startsWith('project/') ||
    route.view.startsWith('your-service/')
  ) {
    return 'sections';
  }
  return 'rows';
}

function NoProject({
  onNamed,
  navigate,
}: {
  onNamed: () => void;
  navigate: (next: string) => void;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function save(event: SyntheticEvent) {
    event.preventDefault();
    const value = name.trim();
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.createProject({ name: value });
      onNamed();
      setName('');
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="head band-sales">
        <BackTrail current="Sales" navigate={navigate} />
        <h2>Sales</h2>
      </div>
      <div className="firstcard namecard">
        <div className="cardlab">New project</div>
        <h3>Name your project</h3>
        <p>
          This is the name only you see. Naming it fills the chip; you can
          change it later.
        </p>
        <form className="row" onSubmit={(event) => void save(event)}>
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Northline"
            aria-label="Project name"
          />
          <button
            type="submit"
            className="btn"
            disabled={busy || !name.trim()}
            aria-busy={busy || undefined}
          >
            Save
          </button>
        </form>
        <ErrorNote error={error} />
      </div>
      <div className="firstcard firstrun">
        <div className="step">
          <b>Step 2 of 4</b> · Add your service endpoint
        </div>
        <p>
          Paste the URL your service listens on. You will use it to fetch
          entitlements for every sale.
        </p>
        <a className="lnk" href="/setup/your-service">
          Open Your service
        </a>
      </div>
      <div className="cols">
        <span>Time</span>
        <span>Offer</span>
        <span className="c-buyer">Buyer reference</span>
        <span className="r">Amount</span>
        <span>Stage</span>
      </div>
      <div className="empty">
        No sales yet. Your first sale will appear here.
      </div>
    </>
  );
}

function EmptyView({
  view,
  route,
  onSwitch,
  navigate,
}: {
  view: ProjectMode;
  route: Route;
  onSwitch: (next: ProjectMode) => void;
  navigate: (next: string) => void;
}) {
  const head = placeHead(route);
  const other: ProjectMode = view === 'live' ? 'sandbox' : 'live';
  const otherLabel = viewLabel(other);
  return (
    <>
      <div className={`head ${head.band}`}>
        <BackTrail {...trailFor(route)} navigate={navigate} />
        <h2>{head.title}</h2>
      </div>
      <div className="empty view-empty" role="status" data-view-empty={view}>
        <h3>{view === 'live' ? 'No live projects' : 'No sandbox projects'}</h3>
        <p>
          {view === 'live'
            ? 'Live view shows only live projects. New projects start in Sandbox mode.'
            : 'Sandbox view shows only sandbox projects. Switch to Live view to see live projects.'}
        </p>
        <button
          type="button"
          className="btn"
          onClick={() => onSwitch(other)}
          data-switch-view={other}
        >
          Switch to {otherLabel} view
        </button>
      </div>
    </>
  );
}

export function ProjectSheet({
  projects,
  view,
  selectedId,
  onSelect,
  onClose,
  onCreated,
}: {
  projects: ProjectView[];
  view: ProjectMode;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
  onCreated: (project: ProjectView) => void;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [confirmUnarchive, setConfirmUnarchive] = useState<ProjectView | null>(
    null,
  );
  const [archiveError, setArchiveError] = useState<unknown>(null);
  const live = projectsInView(projects, view);
  const archived = archivedProjects(projects);

  async function create(event: SyntheticEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const project = await api.createProject({ name: name.trim() });
      setName('');
      onCreated(project);
      onSelect(project.id);
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  function toggleArchived() {
    const next = !showArchived;
    setShowArchived(next);
    if (!next) {
      setConfirmUnarchive(null);
      setArchiveError(null);
    }
  }

  async function unarchive(project: ProjectView) {
    if (busy) return;
    setBusy(true);
    setArchiveError(null);
    try {
      const updated = await api.unarchiveProject(project.id);
      setConfirmUnarchive(null);
      onCreated(updated);
    } catch (failure) {
      setArchiveError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      label="Projects"
      name="Switch project"
      meta={`${viewLabel(view)} view · showing ${view} projects only`}
      wide
      onClose={onClose}
    >
      <div className="sect first" data-project-sheet-view={view}>
        <div className="k">Projects</div>
        <div className="v">
          <p className="mut" data-project-sheet-scope>
            {`Showing ${viewLabel(view)} projects only. Switch the console view to see ${viewLabel(
              view === 'live' ? 'sandbox' : 'live',
            )} projects.`}
          </p>
          <div className="olist">
            {live.map((project) => (
              <button
                type="button"
                className="orow"
                key={project.id}
                onClick={() => {
                  onSelect(project.id);
                  onClose();
                }}
              >
                <span className="n">{project.name}</span>
                <span className="p">
                  {project.item_count} offers · {project.plan_count} plans
                  {` · ${project.status}`}
                  {!project.on_sale.on_sale ? ` · not selling` : ''}
                </span>
                <span className={project.id === selectedId ? 's' : 's mut'}>
                  {project.id === selectedId ? 'open' : 'switch'}
                </span>
              </button>
            ))}
            {live.length === 0 ? (
              <div className="empty" data-project-sheet-empty>
                No {view} projects yet.
              </div>
            ) : null}
          </div>
          {archived.length > 0 ? (
            <div className="olist archived-list">
              <button
                type="button"
                className="orow arch-toggle"
                aria-expanded={showArchived}
                onClick={toggleArchived}
              >
                <span className="n">Archived</span>
                <span className="p">
                  {archived.length} project{archived.length === 1 ? '' : 's'}
                </span>
                <span className={showArchived ? 's' : 's mut'}>
                  {showArchived ? 'hide' : 'show'}
                </span>
              </button>
              {showArchived
                ? archived.map((project) => (
                    <div
                      className="orow archived"
                      key={project.id}
                      data-status="archived"
                    >
                      <span className="n">{project.name}</span>
                      <span className="p">
                        archived · {project.item_count} offers ·{' '}
                        {project.plan_count} plans
                      </span>
                      <button
                        type="button"
                        className="s orow-act"
                        disabled={busy}
                        onClick={() => {
                          setConfirmUnarchive(project);
                          setArchiveError(null);
                        }}
                      >
                        Unarchive
                      </button>
                    </div>
                  ))
                : null}
            </div>
          ) : null}
          {confirmUnarchive ? (
            <div className="confirm">
              <div className="clab">Confirm unarchive</div>
              <p className="cline">{`Unarchive ${confirmUnarchive.name}?`}</p>
              <p className="csub">
                Unarchiving returns the project to Sandbox. You can edit and
                publish offers there, but it will not sell until you go live
                again.
              </p>
              <div className="acts">
                <button
                  type="button"
                  className="lnk"
                  onClick={() => void unarchive(confirmUnarchive)}
                  disabled={busy}
                  aria-busy={busy || undefined}
                >
                  {`Unarchive ${confirmUnarchive.name}`}
                </button>
                <button
                  type="button"
                  className="lnk"
                  onClick={() => {
                    setConfirmUnarchive(null);
                    setArchiveError(null);
                  }}
                >
                  Cancel
                </button>
              </div>
              <ErrorNote error={archiveError} label="Could not unarchive" />
            </div>
          ) : null}
        </div>
      </div>
      <form className="sect" onSubmit={(event) => void create(event)}>
        <div className="k">New project</div>
        <div className="v">
          <Field
            label="Name"
            hint="New projects start in Sandbox. Creating one switches the console to Sandbox view."
          >
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Northline"
            />
          </Field>
          <div className="acts">
            <button
              type="submit"
              className="lnk"
              disabled={busy || !name.trim()}
              aria-busy={busy || undefined}
            >
              Create project
            </button>
          </div>
          <ErrorNote error={error} />
        </div>
      </form>
    </Sheet>
  );
}

function ConsoleRail({
  place,
  navigate,
}: {
  place: Place | null;
  navigate: (next: string) => void;
}) {
  return (
    <nav className="f-rail">
      {(
        [
          ['sales', 'Sales', 'sales'],
          ['offers', 'Offers', 'offers'],
          ['setup', 'Setup', 'setup'],
        ] as const
      ).map(([id, label, icon]) => (
        <a
          key={id}
          href={`/${id}`}
          className={place === id ? 'on' : ''}
          onClick={(event) => {
            if (
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey ||
              event.button !== 0
            )
              return;
            event.preventDefault();
            navigate(`/${id}`);
          }}
        >
          <Icon name={icon} />
          {label}
        </a>
      ))}
    </nav>
  );
}

export function Console({
  route,
  search,
  navigate,
  canGoBack,
}: {
  route: Route;
  search: string;
  navigate: (next: string) => void;
  canGoBack: boolean;
}) {
  const { creatorId, error: sessionError, setCreatorId } = useSession();
  const signedIn = typeof creatorId === 'string';
  const { projects, loading, error, reload, remember } = useProjects(signedIn);
  const {
    plan: servicePlan,
    error: servicePlanError,
    reload: reloadServicePlan,
  } = useServicePlan(signedIn);
  const {
    notification,
    error: notificationError,
    remember: rememberNotification,
  } = useNotification(signedIn && route.place === 'account');
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    localStorage.getItem('hb.project'),
  );
  const [chosenView, setChosenView] = useState<ProjectMode | null>(() => {
    const stored = localStorage.getItem(CONSOLE_VIEW_STORAGE_KEY);
    return isConsoleView(stored) ? stored : null;
  });
  const [sheet, setSheet] = useState<'projects' | null>(null);
  const [topMenu, setTopMenu] = useState<'view' | 'messages' | null>(null);
  const setViewMenu = useCallback(
    (open: boolean) => setTopMenu(open ? 'view' : null),
    [],
  );
  const setMessagesMenu = useCallback(
    (open: boolean) => setTopMenu(open ? 'messages' : null),
    [],
  );

  // The view is a local view switch only. It never writes to a project.
  const view = chosenView ?? defaultConsoleView(projects);
  const selected = useMemo(
    () =>
      projects.find(
        (entry) =>
          entry.id === selectedId &&
          (entry.status === view || entry.status === 'archived'),
      ) ?? null,
    [projects, selectedId, view],
  );
  const project =
    selected ??
    (!loading ? pickProjectForView(projects, view, selectedId) : null);

  const selectProject = useCallback((id: string) => {
    setSelectedId(id);
    localStorage.setItem('hb.project', id);
  }, []);

  const adoptView = useCallback((next: ProjectMode) => {
    setChosenView(next);
    localStorage.setItem(CONSOLE_VIEW_STORAGE_KEY, next);
  }, []);

  const changeView = useCallback(
    (next: ProjectMode) => {
      if (next === view) return;
      adoptView(next);
      if (route.place === 'offers' && route.view.kind === 'offer') {
        navigate('/offers');
      }
      const nextProject = pickProjectForView(projects, next, selectedId);
      if (nextProject) selectProject(nextProject.id);
    },
    [adoptView, navigate, projects, route, selectedId, selectProject, view],
  );

  const openProject = useCallback(
    (id: string) => {
      const target = projects.find((entry) => entry.id === id);
      if (target && target.status !== 'archived' && target.status !== view)
        adoptView(target.status);
      selectProject(id);
    },
    [adoptView, projects, selectProject, view],
  );

  useEffect(() => {
    if (loading) return;
    const next = pickProjectForView(projects, view, selectedId);
    if (next && next.id !== selectedId) selectProject(next.id);
  }, [loading, projects, view, selectedId, selectProject]);

  async function signOut() {
    try {
      await api.logout();
    } finally {
      setCreatorId(null);
      setSheet(null);
    }
  }

  if (creatorId === null || (creatorId === undefined && sessionError)) {
    return <SignIn error={sessionError} />;
  }

  if (creatorId === undefined) {
    const head = placeHead(route);
    return (
      <ConsoleBackContext.Provider value={canGoBack}>
        <div className="hb">
          <IconSprite />
          <div className="hb-page">
            <div className="frame">
              <div className="f-top">
                <div className="f-brand">
                  <b>Hummingbird</b>
                  <span>Creator console</span>
                </div>
                <ConsoleViewSwitch
                  view={view}
                  onChange={changeView}
                  open={topMenu === 'view'}
                  onOpenChange={setViewMenu}
                />
                <div className="sp" />
                <a className="f-guide" href="/guide">
                  Guide
                </a>
              </div>
              <div className="f-body">
                <ConsoleRail
                  place={route.place === 'account' ? null : route.place}
                  navigate={navigate}
                />
                <main
                  className={`f-main${
                    route.place === 'account' ? ' account' : ''
                  }${isProjRoute(route) ? ' proj' : ''}`}
                >
                  <div className={head.band ? `head ${head.band}` : 'head'}>
                    <BackTrail {...trailFor(route)} navigate={navigate} />
                    <h2>{head.title}</h2>
                  </div>
                  <LoadingNote
                    what="the console"
                    layout={loadingLayout(route)}
                    rows={5}
                  />
                </main>
              </div>
            </div>
          </div>
        </div>
      </ConsoleBackContext.Provider>
    );
  }

  const head = placeHead(route);
  const routeKey =
    route.place === 'offers'
      ? route.view.kind === 'offer'
        ? `offers:offer:${route.view.id}`
        : `offers:${route.view.kind}`
      : route.place === 'setup'
        ? `setup:${route.view}`
        : route.place === 'account'
          ? `account:${route.view}`
          : 'sales';
  const viewKey =
    route.place === 'account'
      ? routeKey
      : `${routeKey}:${project?.id ?? 'no-project'}:${view}`;
  const planKey = servicePlan
    ? `${servicePlan.paddle_subscription_id ?? 'free'}:${
        servicePlan.tier
      }:${servicePlan.studio_extra_blocks}:${
        servicePlan.pending_change?.tier ?? ''
      }:${servicePlan.pending_change?.studio_extra_blocks ?? ''}:${
        servicePlan.status
      }`
    : 'loading';

  let content: ReactNode = null;
  if (route.place === 'account') {
    if (route.view === 'index') {
      content = (
        <AccountIndexPage
          plan={servicePlan}
          planError={servicePlanError}
          notification={notification}
          notificationError={notificationError}
          creatorId={creatorId}
          navigate={navigate}
        />
      );
    } else if (route.view === 'plan') {
      content = (
        <AccountPlanPage
          key={planKey}
          plan={servicePlan}
          loadError={servicePlanError}
          onChanged={reloadServicePlan}
          navigate={navigate}
        />
      );
    } else if (route.view === 'notifications') {
      content = (
        <AccountNotificationsPage
          notification={notification}
          loadError={notificationError}
          onSaved={rememberNotification}
          navigate={navigate}
        />
      );
    } else {
      content = (
        <AccountIdentityPage
          creatorId={creatorId}
          navigate={navigate}
          onSignOut={() => void signOut()}
        />
      );
    }
  } else if (loading) {
    content = (
      <>
        <div className={head.band ? `head ${head.band}` : 'head'}>
          <BackTrail {...trailFor(route)} navigate={navigate} />
          <h2>{head.title}</h2>
        </div>
        <LoadingNote
          what="your projects"
          layout={loadingLayout(route)}
          rows={5}
        />
      </>
    );
  } else if (error) {
    content = (
      <>
        <div className={head.band ? `head ${head.band}` : 'head'}>
          <BackTrail {...trailFor(route)} navigate={navigate} />
          <h2>{head.title}</h2>
        </div>
        <ErrorNote error={error} label="Could not read your projects" />
      </>
    );
  } else if (!project) {
    content =
      view === 'sandbox' && projects.length === 0 ? (
        <NoProject onNamed={reload} navigate={navigate} />
      ) : (
        <EmptyView
          view={view}
          route={route}
          onSwitch={changeView}
          navigate={navigate}
        />
      );
  } else if (route.place === 'sales') {
    content = (
      <SalesPage
        project={project}
        view={view}
        search={search}
        navigate={navigate}
        onProjectReload={reload}
      />
    );
  } else if (route.place === 'offers' && route.view.kind === 'index') {
    content = <OffersPage project={project} navigate={navigate} />;
  } else if (route.place === 'offers' && route.view.kind === 'plans') {
    content = (
      <PlansPage project={project} search={search} navigate={navigate} />
    );
  } else if (route.place === 'offers' && route.view.kind === 'offer') {
    content = (
      <OfferPage
        project={project}
        offerId={route.view.id}
        navigate={navigate}
        onSelectProject={openProject}
      />
    );
  } else if (route.place === 'setup') {
    content = (
      <SetupPage
        project={project}
        view={route.view}
        navigate={navigate}
        servicePlan={servicePlan}
        onProjectsChanged={() => {
          reload();
          reloadServicePlan();
        }}
        onProjectUpdated={remember}
        onServicePlanChanged={reloadServicePlan}
      />
    );
  }

  return (
    <div className="hb">
      <IconSprite />
      <div className="hb-page">
        <div className="frame">
          <div className="f-top">
            <div className="f-brand">
              <b>Hummingbird</b>
              <span>Creator console</span>
            </div>
            <ConsoleViewSwitch
              view={view}
              onChange={changeView}
              open={topMenu === 'view'}
              onOpenChange={setViewMenu}
            />
            <div className="sp" />
            <div
              className={project ? 'f-chip' : 'f-chip mut'}
              role="button"
              tabIndex={0}
              onClick={() => setSheet('projects')}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setSheet('projects');
                }
              }}
            >
              {project ? project.name : 'No project'} <i>▾</i>
            </div>
            <a className="f-guide" href="/guide">
              Guide
            </a>
            <ConsoleMessages
              plan={servicePlan}
              open={topMenu === 'messages'}
              onOpenChange={setMessagesMenu}
            />
            <a
              className="f-who"
              href="/account"
              aria-label="Account"
              title="Account"
              aria-current={
                route.place === 'account'
                  ? route.view === 'index'
                    ? 'page'
                    : 'true'
                  : undefined
              }
              onClick={(event) => {
                if (
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey ||
                  event.button !== 0
                )
                  return;
                event.preventDefault();
                navigate('/account');
              }}
            >
              {initials(creatorId)}
            </a>
          </div>
          <ConsoleBackContext.Provider value={canGoBack}>
            <div className="f-body">
              <ConsoleRail
                place={route.place === 'account' ? null : route.place}
                navigate={navigate}
              />
              <main
                className={`f-main${
                  route.place === 'account' ? ' account' : ''
                }${
                  route.place === 'offers' && route.view.kind === 'offer'
                    ? ' offer'
                    : ''
                }${isProjRoute(route) ? ' proj' : ''}`}
              >
                <div className="view" key={viewKey}>
                  <PageSheetContext.Provider value>
                    {content}
                  </PageSheetContext.Provider>
                </div>
              </main>
            </div>
          </ConsoleBackContext.Provider>
          {sheet === 'projects' ? (
            <ProjectSheet
              projects={projects}
              view={view}
              selectedId={project?.id ?? null}
              onSelect={selectProject}
              onClose={() => setSheet(null)}
              onCreated={(changed) => {
                changeView(changed.status === 'live' ? 'live' : 'sandbox');
                remember(changed);
                reload();
                reloadServicePlan();
              }}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
