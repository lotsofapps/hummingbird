import { useCallback, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import type {
  AuditEntryView,
  ApiTokenView,
  ProjectView,
  ServicePlanView,
} from '@hummingbird/contracts';
import { api } from '../api';
import { formatDate, shortId } from '../format';
import { Icon } from '../icons';
import type { IconName } from '../icons';
import { useRemote } from '../useRemote';
import { statusLabel } from './consoleView';
import { ProjectModeSwitch } from './ProjectModeSwitch';
import { MarketplacePage } from './MarketplacePage';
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

async function fetchSetup(projectId: string) {
  const [connections, apiTokens, audit, items, services] = await Promise.all([
    api.listConnections(projectId),
    api.listApiTokens(),
    api.listAudit(projectId, 100),
    api.listItems(projectId),
    api.listServices(projectId),
  ]);
  return { connections, apiTokens, audit, items, services };
}

type SetupIndexData = Awaited<ReturnType<typeof fetchSetup>>;

function SetupRow({
  href,
  icon,
  title,
  navigate,
  children,
}: {
  href: string;
  icon: IconName;
  title: string;
  navigate: (next: string) => void;
  children: ReactNode;
}) {
  return (
    <a
      className="srow"
      href={href}
      onClick={(event) => {
        event.preventDefault();
        navigate(href);
      }}
    >
      <span className="n">
        <Icon name={icon} />
        {title}
      </span>
      <span className="d">{children}</span>
    </a>
  );
}

function ProjectSummaryRow({
  project,
  navigate,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
}) {
  return (
    <SetupRow
      href="/setup/project"
      icon="project"
      title="Project"
      navigate={navigate}
    >
      {project.name} ·{' '}
      {project.status === 'archived' ? 'Archived' : 'buyers see this name'}
    </SetupRow>
  );
}

function ModeSummaryRow({
  project,
  navigate,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
}) {
  return (
    <SetupRow
      href="/setup/mode"
      icon="replace"
      title="Project mode"
      navigate={navigate}
    >
      {statusLabel(project.status)} ·{' '}
      {project.on_sale.on_sale
        ? 'On sale'
        : `Not selling — ${project.on_sale.reason}`}
    </SetupRow>
  );
}

function ServiceSummaryRow({
  data,
  navigate,
}: {
  data: SetupIndexData | undefined;
  navigate: (next: string) => void;
}) {
  const endpoint = data?.connections.creator_connections[0];
  const services = data?.services ?? [];
  const offerName = data?.items[0]?.slug;
  const serviceNote =
    services.length === 1 ? '1 service' : `${services.length} services`;
  return (
    <SetupRow
      href="/setup/your-service"
      icon="service"
      title="Your service"
      navigate={navigate}
    >
      {serviceNote}
      {endpoint
        ? ` · platform calls ${endpoint.endpoint_url}`
        : ' · no endpoint yet'}
      {offerName ? ` · used by ${offerName}` : ''}
    </SetupRow>
  );
}

function TokenSummaryRow({
  data,
  navigate,
}: {
  data: SetupIndexData | undefined;
  navigate: (next: string) => void;
}) {
  const tokens = data?.apiTokens.api_tokens ?? [];
  const activeTokens = tokens.filter(
    (token) => token.revoked_at === null,
  ).length;
  return (
    <SetupRow
      href="/setup/api-tokens"
      icon="token"
      title="API tokens"
      navigate={navigate}
    >
      {tokens.length} tokens · {activeTokens} active
    </SetupRow>
  );
}

function ActivitySummaryRow({
  data,
  navigate,
}: {
  data: SetupIndexData | undefined;
  navigate: (next: string) => void;
}) {
  const today = (data?.audit ?? []).filter(
    (entry) =>
      new Date(entry.occurred_at).toDateString() === new Date().toDateString(),
  ).length;
  return (
    <SetupRow
      href="/setup/activity"
      icon="activity"
      title="Activity"
      navigate={navigate}
    >
      {today} {today === 1 ? 'event' : 'events'} today
    </SetupRow>
  );
}

function SetupRows({
  data,
  project,
  navigate,
}: {
  data: SetupIndexData | undefined;
  project: ProjectView;
  navigate: (next: string) => void;
}) {
  return (
    <div className="slist">
      <ProjectSummaryRow project={project} navigate={navigate} />
      <ModeSummaryRow project={project} navigate={navigate} />
      <ServiceSummaryRow data={data} navigate={navigate} />
      <TokenSummaryRow data={data} navigate={navigate} />
      <ActivitySummaryRow data={data} navigate={navigate} />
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
  const load = useCallback(() => fetchSetup(project.id), [project.id]);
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

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />
      <div className="cols setuphead">
        <span>Section</span>
        <span className="c-sum">Summary</span>
      </div>
      <SetupRows
        data={remote.data ?? undefined}
        project={project}
        navigate={navigate}
      />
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

function useLifecycleAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

function ConfirmActionView({
  confirmPrompt,
  confirmLabel,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  confirmPrompt: string;
  confirmLabel: string;
  busy: boolean;
  error: unknown;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <>
      <p className="mut">{confirmPrompt}</p>
      <div className="acts">
        <button
          type="button"
          className="lnk dngr"
          onClick={onConfirm}
          disabled={busy}
          aria-busy={busy || undefined}
        >
          {confirmLabel}
        </button>
        <button type="button" className="lnk" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <ErrorNote error={error} />
    </>
  );
}

function DangerAction({
  initialLabel,
  confirmPrompt,
  confirmLabel,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  initialLabel: string;
  confirmPrompt: string;
  confirmLabel: string;
  busy: boolean;
  error: unknown;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  if (!confirm) {
    return (
      <div className="acts">
        <button
          type="button"
          className="lnk dngr"
          onClick={() => setConfirm(true)}
        >
          {initialLabel}
        </button>
        <button type="button" className="lnk" onClick={onCancel}>
          Cancel
        </button>
      </div>
    );
  }
  return (
    <ConfirmActionView
      confirmPrompt={confirmPrompt}
      confirmLabel={confirmLabel}
      busy={busy}
      error={error}
      onConfirm={onConfirm}
      onCancel={() => setConfirm(false)}
    />
  );
}

function UnarchivePanel({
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
  const { busy, error, run } = useLifecycleAction();
  function unarchive() {
    return run(async () => {
      await api.unarchiveProject(project.id);
      onProjectsChanged();
      onChanged();
    });
  }
  return (
    <div className="danger">
      <div className="dhead">Unarchive project</div>
      <p>
        This project is archived. Unarchiving returns it to Sandbox, where you
        can create, edit and publish offers. It will not sell until you go live
        again.
      </p>
      <DangerAction
        initialLabel="Unarchive project"
        confirmPrompt={`Two-step confirm: unarchive ${project.name} and return it to Sandbox.`}
        confirmLabel={`Unarchive ${project.name}`}
        busy={busy}
        error={error}
        onConfirm={() => void unarchive()}
        onCancel={() => navigate('/setup')}
      />
    </div>
  );
}

function ArchivePanel({
  project,
  navigate,
  onProjectsChanged,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
  onProjectsChanged: () => void;
}) {
  const { busy, error, run } = useLifecycleAction();
  function archive() {
    return run(async () => {
      await api.archiveProject(project.id);
      onProjectsChanged();
      navigate('/sales');
    });
  }
  return (
    <div className="danger">
      <div className="dhead">Archive project</div>
      <p>
        This stops selling the service. Buyers can no longer open the project or
        its offers.
      </p>
      <DangerAction
        initialLabel="Archive project"
        confirmPrompt={`Two-step confirm: archiving ${project.name} stops selling its offers. You can unarchive it later from this page.`}
        confirmLabel={`Archive ${project.name}`}
        busy={busy}
        error={error}
        onConfirm={() => void archive()}
        onCancel={() => navigate('/setup')}
      />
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
  if (project.status === 'archived') {
    return (
      <UnarchivePanel
        project={project}
        navigate={navigate}
        onProjectsChanged={onProjectsChanged}
        onChanged={onChanged}
      />
    );
  }
  return (
    <ArchivePanel
      project={project}
      navigate={navigate}
      onProjectsChanged={onProjectsChanged}
    />
  );
}

function TokenList({
  tokens,
  onRevoke,
}: {
  tokens: ApiTokenView[];
  onRevoke: (token: ApiTokenView) => void;
}) {
  return (
    <>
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
                    onClick={() => onRevoke(token)}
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
    </>
  );
}

function TokenHelp() {
  return (
    <>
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
            <code>HUMMINGBIRD_API_TOKEN</code>
          </div>
          <div className="acts">
            <button
              type="button"
              className="lnk"
              onClick={() => {
                void navigator.clipboard.writeText('HUMMINGBIRD_API_TOKEN=');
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
    </>
  );
}

function RevokeTokenSheet({
  revoke,
  busy,
  error,
  onRevoke,
  onClose,
}: {
  revoke: ApiTokenView;
  busy: boolean;
  error: unknown;
  onRevoke: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet
      label="API token"
      name="Revoke token"
      meta={shortId(revoke.id)}
      onClose={onClose}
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
            onClick={onRevoke}
            disabled={busy}
            aria-busy={busy || undefined}
          >
            Revoke token
          </button>
          <button type="button" className="lnk" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
      <ErrorNote error={error} />
    </Sheet>
  );
}

function IssueTokenButton({ onIssue }: { onIssue: () => void }) {
  return (
    <div className="deck">
      <div className="deckctl">
        <button type="button" className="btn" onClick={onIssue}>
          Issue token
        </button>
      </div>
    </div>
  );
}

function ApiTokensLoaded({
  tokens,
  loading,
  error,
  reload,
}: {
  tokens: ApiTokenView[];
  loading: boolean;
  error: string | null;
  reload: () => void;
}) {
  const [issue, setIssue] = useState(false);
  const [revoke, setRevoke] = useState<ApiTokenView | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  async function revokeToken() {
    if (!revoke) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.revokeApiToken(revoke.id);
      reload();
      setRevoke(null);
    } catch (failure) {
      setActionError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <RefreshStatus loading={loading} error={error} />
      <IssueTokenButton onIssue={() => setIssue(true)} />
      <TokenList tokens={tokens} onRevoke={setRevoke} />
      <TokenHelp />
      {issue ? (
        <IssueTokenSheet onClose={() => setIssue(false)} onIssued={reload} />
      ) : null}
      {revoke ? (
        <RevokeTokenSheet
          revoke={revoke}
          busy={busy}
          error={actionError}
          onRevoke={() => void revokeToken()}
          onClose={() => setRevoke(null)}
        />
      ) : null}
    </>
  );
}

function ApiTokensSection({ navigate }: { navigate: (next: string) => void }) {
  const load = useCallback(async () => api.listApiTokens(), []);
  const remote = useRemote(load);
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
  return (
    <>
      {header}
      <ApiTokensLoaded
        tokens={remote.data.api_tokens}
        loading={remote.loading}
        error={remote.error}
        reload={remote.reload}
      />
    </>
  );
}

function TokenCopyActions({ secret }: { secret: string }) {
  return (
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
          void navigator.clipboard.writeText(`HUMMINGBIRD_API_TOKEN=${secret}`);
        }}
      >
        Copy env line
      </button>
    </div>
  );
}

function IssuedToken({
  secret,
  onClose,
}: {
  secret: string;
  onClose: () => void;
}) {
  return (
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
              Set it as <code>HUMMINGBIRD_API_TOKEN</code> in your service. Your
              service sends it as <code>Authorization: Bearer</code> on calls
              into Hummingbird. It is not the service secret.
            </div>
            <TokenCopyActions secret={secret} />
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
  );
}

function IssueTokenForm({
  busy,
  error,
  onIssue,
  onClose,
}: {
  busy: boolean;
  error: unknown;
  onIssue: () => void;
  onClose: () => void;
}) {
  return (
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
      <TokenOnceNotice />
      <div className="sect">
        <div className="k" />
        <div className="v">
          <div className="acts">
            <button
              type="button"
              className="btn"
              onClick={onIssue}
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
  );
}

function TokenOnceNotice() {
  return (
    <div className="sect">
      <div className="k">Token</div>
      <div className="v">
        <b>shown once after issue</b>{' '}
        <span className="mut">the console never shows it again</span>
      </div>
    </div>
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
        <IssuedToken secret={secret} onClose={onClose} />
      ) : (
        <IssueTokenForm
          busy={busy}
          error={error}
          onIssue={() => void issue()}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}

function activityActor(entry: AuditEntryView): string {
  if (entry.actor_type === 'creator') return 'you';
  return entry.actor_type;
}

function filterActivity(all: AuditEntryView[], sevenDays: boolean) {
  if (sevenDays) {
    const cutoff = Date.now() - 7 * 86_400_000;
    return all.filter(
      (entry) => new Date(entry.occurred_at).getTime() >= cutoff,
    );
  }
  return all.filter(
    (entry) =>
      new Date(entry.occurred_at).toDateString() === new Date().toDateString(),
  );
}

function ActivityTable({
  entries,
  sevenDays,
  onOpen,
}: {
  entries: AuditEntryView[];
  sevenDays: boolean;
  onOpen: (entry: AuditEntryView) => void;
}) {
  return (
    <>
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
            onClick={() => onOpen(entry)}
          >
            <span className="n">{clock(entry.occurred_at)}</span>
            <span className="p">
              {entry.action.replaceAll('.', ' ')} · {entry.entity_type}{' '}
              {shortId(entry.entity_id)}
            </span>
            <span className="s">{activityActor(entry)}</span>
          </button>
        ))}
        {entries.length === 0 ? (
          <div className="empty">
            {sevenDays ? 'No events in the last 7 days.' : 'No events today.'}
          </div>
        ) : null}
      </div>
    </>
  );
}

function ActivitySheet({
  entry,
  onClose,
}: {
  entry: AuditEntryView;
  onClose: () => void;
}) {
  return (
    <Sheet
      label="Activity"
      name={entry.action.replaceAll('.', ' ')}
      meta={`${dayLabel(entry.occurred_at)} · ${clock(entry.occurred_at)}`}
      onClose={onClose}
    >
      <div className="sect first">
        <div className="k">Actor</div>
        <div className="v">
          {activityActor(entry)}{' '}
          <span className="mut">{shortId(entry.actor_id)}</span>
        </div>
      </div>
      <div className="sect">
        <div className="k">Entity</div>
        <div className="v">
          {entry.entity_type}{' '}
          <span className="mut">{shortId(entry.entity_id)}</span>
        </div>
      </div>
      {Object.keys(entry.before_state).length > 0 ? (
        <div className="sect">
          <div className="k">Before</div>
          <div className="v">{JSON.stringify(entry.before_state)}</div>
        </div>
      ) : null}
      {Object.keys(entry.after_state).length > 0 ? (
        <div className="sect">
          <div className="k">After</div>
          <div className="v">{JSON.stringify(entry.after_state)}</div>
        </div>
      ) : null}
    </Sheet>
  );
}

function ActivityLoaded({
  all,
  loading,
  error,
}: {
  all: AuditEntryView[];
  loading: boolean;
  error: string | null;
}) {
  const [sevenDays, setSevenDays] = useState(false);
  const [open, setOpen] = useState<AuditEntryView | null>(null);
  const entries = filterActivity(all, sevenDays);
  return (
    <>
      <RefreshStatus loading={loading} error={error} />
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
      <ActivityTable entries={entries} sevenDays={sevenDays} onOpen={setOpen} />
      {open ? (
        <ActivitySheet entry={open} onClose={() => setOpen(null)} />
      ) : null}
    </>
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
  return (
    <>
      {header}
      <ActivityLoaded
        all={remote.data ?? []}
        loading={remote.loading}
        error={remote.error}
      />
    </>
  );
}

function plainClick(event: MouseEvent) {
  return !(
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  );
}

function OnSaleLine({
  project,
  navigate,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
}) {
  const onSale = project.on_sale;
  return (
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
              if (!plainClick(event)) return;
              event.preventDefault();
              navigate('/setup/project');
            }}
          >
            Settings
          </a>
        </>
      )}
    </p>
  );
}

function pausedOnSale(project: ProjectView) {
  const onSale = project.on_sale;
  if (onSale.on_sale) return null;
  return onSale.reason_code === 'plan_unpaid' ||
    onSale.reason_code === 'over_live_slots'
    ? onSale
    : null;
}

function ProjectModeStatus({
  project,
  navigate,
  servicePlan,
  onChanged,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
  servicePlan: ServicePlanView | null;
  onChanged: () => void;
}) {
  const paused = pausedOnSale(project);
  return (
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
          onChanged={onChanged}
        />
      </div>
      <OnSaleLine project={project} navigate={navigate} />
      {paused ? (
        <p className="paused-notice" role="status" data-paused-notice>
          Selling is paused — {paused.reason}
        </p>
      ) : null}
    </div>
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
        <ProjectModeStatus
          project={project}
          navigate={navigate}
          servicePlan={servicePlan}
          onChanged={() => {
            onProjectsChanged();
            onServicePlanChanged();
          }}
        />
      </div>
    </>
  );
}

type SetupPageProps = {
  project: ProjectView;
  view: SetupView;
  navigate: (next: string) => void;
  servicePlan?: ServicePlanView | null;
  onProjectsChanged: () => void;
  onProjectUpdated?: (project: ProjectView) => void;
  onServicePlanChanged?: () => void;
};

type SetupRenderProps = SetupPageProps & {
  servicePlan: ServicePlanView | null;
  onProjectUpdated: (project: ProjectView) => void;
  onServicePlanChanged: () => void;
};

const setupViewRenders: Record<
  SetupView,
  (props: SetupRenderProps) => ReactNode
> = {
  index: ({ project, navigate }) => (
    <SetupIndex project={project} navigate={navigate} />
  ),
  project: ({ project, navigate }) => (
    <ProjectIndexPage project={project} navigate={navigate} />
  ),
  'project/name': ({ project, navigate, onProjectUpdated }) => (
    <ProjectNamePage
      project={project}
      navigate={navigate}
      onProjectUpdated={onProjectUpdated}
    />
  ),
  'project/payment': ({ project, navigate, onProjectUpdated }) => (
    <ProjectPaymentPage
      project={project}
      navigate={navigate}
      onProjectUpdated={onProjectUpdated}
    />
  ),
  'project/offer-options': ({ project, navigate }) => (
    <ProjectOfferOptionsPage project={project} navigate={navigate} />
  ),
  'project/marketplace': ({ project, navigate, onProjectUpdated }) => (
    <MarketplacePage
      project={project}
      navigate={navigate}
      onProjectUpdated={onProjectUpdated}
    />
  ),
  'project/archive': ({ project, navigate, onProjectUpdated }) => (
    <ProjectArchivePage
      project={project}
      navigate={navigate}
      onProjectUpdated={onProjectUpdated}
    />
  ),
  mode: ({
    project,
    navigate,
    servicePlan,
    onProjectsChanged,
    onServicePlanChanged,
  }) => (
    <ProjectModeSection
      project={project}
      navigate={navigate}
      servicePlan={servicePlan}
      onProjectsChanged={onProjectsChanged}
      onServicePlanChanged={onServicePlanChanged}
    />
  ),
  'your-service': ({ project, navigate }) => (
    <YourServiceIndexPage project={project} navigate={navigate} />
  ),
  'your-service/endpoint': ({ project, navigate }) => (
    <YourServiceEndpointPage project={project} navigate={navigate} />
  ),
  'your-service/services': ({ project, navigate }) => (
    <YourServiceServicesPage project={project} navigate={navigate} />
  ),
  'your-service/guide': ({ navigate }) => (
    <YourServiceGuidePage navigate={navigate} />
  ),
  'api-tokens': ({ navigate }) => <ApiTokensSection navigate={navigate} />,
  activity: ({ project, navigate }) => (
    <ActivitySection project={project} navigate={navigate} />
  ),
};

export function SetupPage(props: SetupPageProps) {
  return setupViewRenders[props.view]({
    ...props,
    servicePlan: props.servicePlan ?? null,
    onProjectUpdated: props.onProjectUpdated ?? (() => undefined),
    onServicePlanChanged: props.onServicePlanChanged ?? (() => undefined),
  });
}
