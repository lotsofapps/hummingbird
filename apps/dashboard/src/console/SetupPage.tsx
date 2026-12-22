import { useCallback, useState } from 'react';
import type {
  AuditEntryView,
  ApiTokenView,
  ProjectView,
  ServicePlanView,
} from '@hummingbird/contracts';
import { api } from '../api';
import { formatDate, shortId } from '../format';
import { Icon } from '../icons';
import { useRemote } from '../useRemote';
import { statusLabel } from './consoleView';
import { ProjectModeSwitch } from './ProjectModeSwitch';
import {
  BackTrail,
  clock,
  dayLabel,
  ErrorNote,
  LoadingNote,
  QuietHelp,
  RefreshStatus,
  Sheet,
} from './ui';
import type { SetupView } from '../route';
import {
  ProjectArchivePage,
  ProjectIndexPage,
  ProjectNamePage,
  ProjectOfferOptionsPage,
  ProjectPaymentPage,
  YourServiceEndpointPage,
  YourServiceGuidePage,
  YourServiceIndexPage,
  YourServiceServicesPage,
} from './SetupTopics';

function SectionHead({
  title,
  now,
  band,
  navigate,
}: {
  title: string;
  now: string;
  band: string;
  navigate: (next: string) => void;
}) {
  return (
    <div className={`head ${band}`}>
      <BackTrail
        parent={{ label: 'Setup', href: '/setup' }}
        current={now}
        navigate={navigate}
      />
      <h2>{title}</h2>
    </div>
  );
}

function SetupIndex({
  project,
  navigate,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
}) {
  const load = useCallback(async () => {
    const [connections, apiTokens, audit, items, services] = await Promise.all([
      api.listConnections(project.id),
      api.listApiTokens(),
      api.listAudit(project.id, 100),
      api.listItems(project.id),
      api.listServices(project.id),
    ]);
    return { connections, apiTokens, audit, items, services };
  }, [project.id]);
  const remote = useRemote(load);

  const header = (
    <div className="head band-setup">
      <BackTrail current="Setup" navigate={navigate} />
      <h2>Setup</h2>
    </div>
  );

  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        {header}
        <LoadingNote what="setup" layout="setup" rows={5} />
      </>
    );
  }
  if (remote.error && !remote.data) {
    return (
      <>
        {header}
        <ErrorNote error={remote.error} label="Could not read setup" />
      </>
    );
  }

  const endpoint = remote.data?.connections.creator_connections[0];
  const activeTokens = (remote.data?.apiTokens.api_tokens ?? []).filter(
    (token) => token.revoked_at === null,
  ).length;
  const today = (remote.data?.audit ?? []).filter(
    (entry) =>
      new Date(entry.occurred_at).toDateString() === new Date().toDateString(),
  ).length;
  const offerName = remote.data?.items[0]?.slug;

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />
      <div className="cols setuphead">
        <span>Section</span>
        <span className="c-sum">Summary</span>
      </div>
      <div className="slist">
        <a
          className="srow"
          href="/setup/project"
          onClick={(event) => {
            event.preventDefault();
            navigate('/setup/project');
          }}
        >
          <span className="n">
            <Icon name="project" />
            Project
          </span>
          <span className="d">
            {project.name} ·{' '}
            {project.status === 'archived'
              ? 'Archived'
              : 'buyers see this name'}
          </span>
        </a>
        <a
          className="srow"
          href="/setup/mode"
          onClick={(event) => {
            event.preventDefault();
            navigate('/setup/mode');
          }}
        >
          <span className="n">
            <Icon name="replace" />
            Project mode
          </span>
          <span className="d">
            {statusLabel(project.status)} ·{' '}
            {project.on_sale.on_sale
              ? 'On sale'
              : `Not selling — ${project.on_sale.reason}`}
          </span>
        </a>
        <a
          className="srow"
          href="/setup/your-service"
          onClick={(event) => {
            event.preventDefault();
            navigate('/setup/your-service');
          }}
        >
          <span className="n">
            <Icon name="service" />
            Your service
          </span>
          <span className="d">
            {remote.data?.services.length ?? 0}{' '}
            {remote.data?.services.length === 1 ? 'service' : 'services'}
            {endpoint
              ? ` · platform calls ${endpoint.endpoint_url}`
              : ' · no endpoint yet'}
            {offerName ? ` · used by ${offerName}` : ''}
          </span>
        </a>
        <a
          className="srow"
          href="/setup/api-tokens"
          onClick={(event) => {
            event.preventDefault();
            navigate('/setup/api-tokens');
          }}
        >
          <span className="n">
            <Icon name="token" />
            API tokens
          </span>
          <span className="d">
            {remote.data?.apiTokens.api_tokens.length ?? 0} tokens ·{' '}
            {activeTokens} active
          </span>
        </a>
        <a
          className="srow"
          href="/setup/activity"
          onClick={(event) => {
            event.preventDefault();
            navigate('/setup/activity');
          }}
        >
          <span className="n">
            <Icon name="activity" />
            Activity
          </span>
          <span className="d">
            {today} {today === 1 ? 'event' : 'events'} today
          </span>
        </a>
      </div>
    </>
  );
}

export function ProjectStatus({ project }: { project: ProjectView }) {
  const note =
    project.status === 'archived'
      ? 'selling is stopped; unarchive returns it to Sandbox'
      : project.status === 'sandbox'
        ? 'set up and test it; go live before selling'
        : project.on_sale.on_sale
          ? 'buyers can open its offers'
          : project.on_sale.reason;
  return (
    <div className="sect first">
      <div className="k">Status</div>
      <div className="v">
        <span data-status-badge data-status={project.status}>
          {statusLabel(project.status)}
        </span>{' '}
        <span className="mut">{note}</span>
      </div>
    </div>
  );
}

export function ProjectLifecycle({
  project,
  navigate,
  onProjectsChanged,
  onChanged,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
  onProjectsChanged: () => void;
  onChanged: () => void;
}) {
  const archived = project.status === 'archived';
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmUnarchive, setConfirmUnarchive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function archive() {
    setBusy(true);
    setError(null);
    try {
      await api.archiveProject(project.id);
      onProjectsChanged();
      navigate('/sales');
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function unarchive() {
    setBusy(true);
    setError(null);
    try {
      await api.unarchiveProject(project.id);
      setConfirmUnarchive(false);
      onProjectsChanged();
      onChanged();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  if (archived) {
    return (
      <div className="danger">
        <div className="dhead">Unarchive project</div>
        <p>
          This project is archived. Unarchiving returns it to Sandbox, where you
          can create, edit and publish offers. It will not sell until you go
          live again.
        </p>
        {confirmUnarchive ? (
          <>
            <p className="mut">
              Two-step confirm: unarchive {project.name} and return it to
              Sandbox.
            </p>
            <div className="acts">
              <button
                type="button"
                className="lnk dngr"
                onClick={() => void unarchive()}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                {`Unarchive ${project.name}`}
              </button>
              <button
                type="button"
                className="lnk"
                onClick={() => setConfirmUnarchive(false)}
              >
                Cancel
              </button>
            </div>
            <ErrorNote error={error} />
          </>
        ) : (
          <div className="acts">
            <button
              type="button"
              className="lnk dngr"
              onClick={() => setConfirmUnarchive(true)}
            >
              Unarchive project
            </button>
            <button
              type="button"
              className="lnk"
              onClick={() => navigate('/setup')}
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="danger">
      <div className="dhead">Archive project</div>
      <p>
        This stops selling the service. Buyers can no longer open the project or
        its offers.
      </p>
      {confirmArchive ? (
        <>
          <p className="mut">
            Two-step confirm: archiving {project.name} stops selling its offers.
            You can unarchive it later from this page.
          </p>
          <div className="acts">
            <button
              type="button"
              className="lnk dngr"
              onClick={() => void archive()}
              disabled={busy}
              aria-busy={busy || undefined}
            >
              {`Archive ${project.name}`}
            </button>
            <button
              type="button"
              className="lnk"
              onClick={() => setConfirmArchive(false)}
            >
              Cancel
            </button>
          </div>
          <ErrorNote error={error} />
        </>
      ) : (
        <div className="acts">
          <button
            type="button"
            className="lnk dngr"
            onClick={() => setConfirmArchive(true)}
          >
            Archive project
          </button>
          <button
            type="button"
            className="lnk"
            onClick={() => navigate('/setup')}
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

function ApiTokensSection({ navigate }: { navigate: (next: string) => void }) {
  const load = useCallback(async () => api.listApiTokens(), []);
  const remote = useRemote(load);
  const [issue, setIssue] = useState(false);
  const [revoke, setRevoke] = useState<ApiTokenView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const header = (
    <SectionHead
      title="API tokens"
      now="API tokens"
      band="band-tokens"
      navigate={navigate}
    />
  );

  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        {header}
        <LoadingNote what="API tokens" layout="rows" rows={4} />
      </>
    );
  }
  if (remote.error && !remote.data) {
    return (
      <>
        {header}
        <ErrorNote error={remote.error} label="Could not read API tokens" />
      </>
    );
  }

  if (!remote.data) {
    return (
      <>
        {header}
        <LoadingNote what="API tokens" layout="rows" rows={4} />
      </>
    );
  }

  const tokens = remote.data.api_tokens;

  async function revokeToken() {
    if (!revoke) return;
    setBusy(true);
    setError(null);
    try {
      await api.revokeApiToken(revoke.id);
      remote.reload();
      setRevoke(null);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />
      <div className="deck">
        <div className="deckctl">
          <button type="button" className="btn" onClick={() => setIssue(true)}>
            Issue token
          </button>
        </div>
      </div>
      <div className="cols tokenshead">
        <span>Token</span>
        <span>Id</span>
        <span className="r">State</span>
      </div>
      <div className="olist">
        {tokens.map((token) => (
          <div className="orow" key={token.id}>
            <span className="n">{shortId(token.id)}</span>
            <span className="p">
              {token.id} · created {formatDate(token.created_at)}
            </span>
            <span className={token.revoked_at ? 's draft' : 's'}>
              {token.revoked_at ? (
                'revoked'
              ) : (
                <>
                  active ·{' '}
                  <button
                    type="button"
                    className="lnk dngr"
                    onClick={() => setRevoke(token)}
                  >
                    Revoke
                  </button>
                </>
              )}
            </span>
          </div>
        ))}
        {tokens.length === 0 ? (
          <div className="empty">No tokens yet.</div>
        ) : null}
      </div>
      <div className="sect">
        <div className="k">
          Where it goes
          <QuietHelp label="Where it goes" title="Where it goes">
            set it in your service; your service sends it to the platform. It is
            not the service secret.
          </QuietHelp>
        </div>
        <div className="v">
          <div className="guide-row">
            <code>hummingbird_api_token</code>
          </div>
          <div className="acts">
            <button
              type="button"
              className="lnk"
              onClick={() => {
                void navigator.clipboard.writeText('hummingbird_api_token=');
              }}
            >
              Copy env line
            </button>
          </div>
        </div>
      </div>
      <div className="sect">
        <div className="k" />
        <div className="v">
          <div className="note" data-keep-visible>
            A token is shown once, when it is issued. Revoking it stops your
            service at the next call; there is no grace period.
          </div>
        </div>
      </div>

      {issue ? (
        <IssueTokenSheet
          onClose={() => setIssue(false)}
          onIssued={remote.reload}
        />
      ) : null}
      {revoke ? (
        <Sheet
          label="API token"
          name="Revoke token"
          meta={shortId(revoke.id)}
          onClose={() => setRevoke(null)}
        >
          <div className="confirm">
            <div className="clab">Confirm revoke</div>
            <p className="cline">
              Revoke <b>{shortId(revoke.id)}</b> now.
            </p>
            <p className="csub">
              Your service stops at the next call. There is no grace period.
            </p>
            <div className="acts">
              <button
                type="button"
                className="lnk dngr"
                onClick={() => void revokeToken()}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                Revoke token
              </button>
              <button
                type="button"
                className="lnk"
                onClick={() => setRevoke(null)}
              >
                Cancel
              </button>
            </div>
          </div>
          <ErrorNote error={error} />
        </Sheet>
      ) : null}
    </>
  );
}

function IssueTokenSheet({
  onClose,
  onIssued,
}: {
  onClose: () => void;
  onIssued: () => void;
}) {
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function issue() {
    setBusy(true);
    setError(null);
    try {
      const issued = await api.issueApiToken();
      setSecret(issued.api_token);
      onIssued();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      label="API token"
      name="Issue token"
      meta="your service · long-lived"
      onClose={onClose}
    >
      {secret ? (
        <>
          <div className="sect first">
            <div className="k">Token</div>
            <div className="v">
              <div className="pane">
                <div className="plabel">API token</div>
                <div className="pkey">{secret}</div>
                <div className="pnote">
                  This is the only time the console shows it. Copy it now.
                </div>
                <div className="pnote">
                  Set it as <code>hummingbird_api_token</code> in your service.
                  Your service sends it as <code>Authorization: Bearer</code> on
                  calls into Hummingbird. It is not the service secret.
                </div>
                <div className="pacts">
                  <button
                    type="button"
                    className="lnk"
                    onClick={() => {
                      void navigator.clipboard.writeText(secret);
                    }}
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    className="lnk"
                    onClick={() => {
                      void navigator.clipboard.writeText(
                        `hummingbird_api_token=${secret}`,
                      );
                    }}
                  >
                    Copy env line
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div className="sect">
            <div className="k" />
            <div className="v">
              <div className="acts">
                <button type="button" className="lnk" onClick={onClose}>
                  Close
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="sect first">
            <div className="k">
              Scope
              <QuietHelp label="Scope" title="Scope">
                your service · no offer edits
              </QuietHelp>
            </div>
            <div className="v">read entitlements</div>
          </div>
          <div className="sect">
            <div className="k">Token</div>
            <div className="v">
              <b>shown once after issue</b>{' '}
              <span className="mut">the console never shows it again</span>
            </div>
          </div>
          <div className="sect">
            <div className="k" />
            <div className="v">
              <div className="acts">
                <button
                  type="button"
                  className="btn"
                  onClick={() => void issue()}
                  disabled={busy}
                  aria-busy={busy || undefined}
                >
                  Issue token
                </button>
                <button type="button" className="lnk" onClick={onClose}>
                  Cancel
                </button>
              </div>
              <ErrorNote error={error} />
            </div>
          </div>
        </>
      )}
    </Sheet>
  );
}

function ActivitySection({
  project,
  navigate,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
}) {
  const load = useCallback(() => api.listAudit(project.id, 100), [project.id]);
  const remote = useRemote(load);
  const [sevenDays, setSevenDays] = useState(false);
  const [open, setOpen] = useState<AuditEntryView | null>(null);

  const header = (
    <SectionHead
      title="Activity"
      now="Activity"
      band="band-activity"
      navigate={navigate}
    />
  );

  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        {header}
        <LoadingNote what="activity" layout="rows" rows={5} />
      </>
    );
  }
  if (remote.error && !remote.data) {
    return (
      <>
        {header}
        <ErrorNote error={remote.error} label="Could not read activity" />
      </>
    );
  }

  const all = remote.data ?? [];
  const cutoff = Date.now() - 7 * 86_400_000;
  const entries = sevenDays
    ? all.filter((entry) => new Date(entry.occurred_at).getTime() >= cutoff)
    : all.filter(
        (entry) =>
          new Date(entry.occurred_at).toDateString() ===
          new Date().toDateString(),
      );

  function actor(entry: AuditEntryView): string {
    if (entry.actor_type === 'creator') return 'you';
    return entry.actor_type;
  }

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />
      <div className="deck">
        <div className="deckctl">
          <button
            type="button"
            className="btn ghost"
            onClick={() => setSevenDays((value) => !value)}
          >
            {sevenDays ? 'Show today' : 'Show last 7 days'}
          </button>
        </div>
      </div>
      <div className="cols activityhead">
        <span>Time</span>
        <span>Event</span>
        <span className="r">Actor</span>
      </div>
      <div className="olist">
        {entries.map((entry) => (
          <button
            type="button"
            className="orow"
            key={entry.id}
            onClick={() => setOpen(entry)}
          >
            <span className="n">{clock(entry.occurred_at)}</span>
            <span className="p">
              {entry.action.replaceAll('.', ' ')} · {entry.entity_type}{' '}
              {shortId(entry.entity_id)}
            </span>
            <span className="s">{actor(entry)}</span>
          </button>
        ))}
        {entries.length === 0 ? (
          <div className="empty">
            {sevenDays ? 'No events in the last 7 days.' : 'No events today.'}
          </div>
        ) : null}
      </div>
      {open ? (
        <Sheet
          label="Activity"
          name={open.action.replaceAll('.', ' ')}
          meta={`${dayLabel(open.occurred_at)} · ${clock(open.occurred_at)}`}
          onClose={() => setOpen(null)}
        >
          <div className="sect first">
            <div className="k">Actor</div>
            <div className="v">
              {actor(open)}{' '}
              <span className="mut">{shortId(open.actor_id)}</span>
            </div>
          </div>
          <div className="sect">
            <div className="k">Entity</div>
            <div className="v">
              {open.entity_type}{' '}
              <span className="mut">{shortId(open.entity_id)}</span>
            </div>
          </div>
          {Object.keys(open.before_state).length > 0 ? (
            <div className="sect">
              <div className="k">Before</div>
              <div className="v">{JSON.stringify(open.before_state)}</div>
            </div>
          ) : null}
          {Object.keys(open.after_state).length > 0 ? (
            <div className="sect">
              <div className="k">After</div>
              <div className="v">{JSON.stringify(open.after_state)}</div>
            </div>
          ) : null}
        </Sheet>
      ) : null}
    </>
  );
}

function ProjectModeSection({
  project,
  navigate,
  servicePlan,
  onProjectsChanged,
  onServicePlanChanged,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
  servicePlan: ServicePlanView | null;
  onProjectsChanged: () => void;
  onServicePlanChanged: () => void;
}) {
  const onSale = project.on_sale;
  const paused =
    !onSale.on_sale &&
    (onSale.reason_code === 'plan_unpaid' ||
      onSale.reason_code === 'over_live_slots');
  return (
    <>
      <SectionHead
        title="Project mode"
        now="Project mode"
        band="band-project"
        navigate={navigate}
      />
      <div className="sect first project-mode" data-project-mode>
        <div className="k">Status</div>
        <div className="v">
          <div className="project-mode-top">
            <span
              className="status-badge"
              data-status-badge
              data-status={project.status}
            >
              {statusLabel(project.status)}
            </span>
            <ProjectModeSwitch
              project={project}
              plan={servicePlan}
              onChanged={() => {
                onProjectsChanged();
                onServicePlanChanged();
              }}
            />
          </div>
          <p
            className="on-sale-line"
            data-on-sale={onSale.on_sale ? 'true' : 'false'}
          >
            {onSale.on_sale ? (
              'On sale'
            ) : (
              <>
                Not selling — {onSale.reason}{' '}
                <a
                  href="/setup/project"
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
                    navigate('/setup/project');
                  }}
                >
                  Settings
                </a>
              </>
            )}
          </p>
          {paused ? (
            <p className="paused-notice" role="status" data-paused-notice>
              Selling is paused — {onSale.reason}
            </p>
          ) : null}
        </div>
      </div>
    </>
  );
}

export function SetupPage({
  project,
  view,
  navigate,
  servicePlan = null,
  onProjectsChanged,
  onProjectUpdated = () => undefined,
  onServicePlanChanged = () => undefined,
}: {
  project: ProjectView;
  view: SetupView;
  navigate: (next: string) => void;
  servicePlan?: ServicePlanView | null;
  onProjectsChanged: () => void;
  onProjectUpdated?: (project: ProjectView) => void;
  onServicePlanChanged?: () => void;
}) {
  if (view === 'index') {
    return <SetupIndex project={project} navigate={navigate} />;
  }
  if (view === 'project') {
    return <ProjectIndexPage project={project} navigate={navigate} />;
  }
  if (view === 'project/name') {
    return (
      <ProjectNamePage
        project={project}
        navigate={navigate}
        onProjectUpdated={onProjectUpdated}
      />
    );
  }
  if (view === 'project/payment') {
    return (
      <ProjectPaymentPage
        project={project}
        navigate={navigate}
        onProjectUpdated={onProjectUpdated}
      />
    );
  }
  if (view === 'project/offer-options') {
    return <ProjectOfferOptionsPage project={project} navigate={navigate} />;
  }
  if (view === 'project/archive') {
    return (
      <ProjectArchivePage
        project={project}
        navigate={navigate}
        onProjectUpdated={onProjectUpdated}
      />
    );
  }
  if (view === 'mode') {
    return (
      <ProjectModeSection
        project={project}
        navigate={navigate}
        servicePlan={servicePlan}
        onProjectsChanged={onProjectsChanged}
        onServicePlanChanged={onServicePlanChanged}
      />
    );
  }
  if (view === 'your-service') {
    return <YourServiceIndexPage project={project} navigate={navigate} />;
  }
  if (view === 'your-service/endpoint') {
    return <YourServiceEndpointPage project={project} navigate={navigate} />;
  }
  if (view === 'your-service/services') {
    return <YourServiceServicesPage project={project} navigate={navigate} />;
  }
  if (view === 'your-service/guide') {
    return <YourServiceGuidePage navigate={navigate} />;
  }
  if (view === 'api-tokens') {
    return <ApiTokensSection navigate={navigate} />;
  }
  return <ActivitySection project={project} navigate={navigate} />;
}
