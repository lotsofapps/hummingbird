import { useCallback, useState, type FormEvent } from 'react';
import type {
  AuditEntryView,
  CreatorConnectionView,
  CreatorKeyView,
  ItemView,
  OfferOptionsView,
  ProjectView,
  ProviderConnectionView,
} from '@hummingbird/contracts';
import { api, ApiError, creatorApiBase } from '../api';
import { formatDate, maskAccount, providerName, shortId } from '../format';
import { Icon } from '../icons';
import { useRemote } from '../useRemote';
import {
  clock,
  dayLabel,
  DoneNote,
  ErrorAlert,
  ErrorNote,
  Field,
  LoadingNote,
  RefreshStatus,
  Sheet,
} from './ui';

/**
 * The server key issued in this tab, held in memory only. It is the bearer the
 * platform sends to the service, so an endpoint attach reuses it instead of
 * asking for a second token. A reload forgets it; the key is shown once.
 */
let issuedServerKey: { keyId: string; value: string } | null = null;

type SetupView =
  | 'index'
  | 'project'
  | 'your-service'
  | 'payments'
  | 'server-keys'
  | 'activity';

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
    <>
      <div className="trail">
        <a
          href="/setup"
          onClick={(event) => {
            event.preventDefault();
            navigate('/setup');
          }}
        >
          Setup
        </a>
        <span className="sep">/</span>
        <span className="now">{now}</span>
      </div>
      <div className={`head ${band}`}>
        <h2>{title}</h2>
      </div>
    </>
  );
}

function hostOf(url: string | null | undefined): string {
  if (!url) return 'No endpoint';
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname.replace(/\/$/, '')}`;
  } catch {
    return url;
  }
}

function SetupIndex({
  project,
  navigate,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
}) {
  const load = useCallback(async () => {
    const [connections, providers, keys, audit, items] = await Promise.all([
      api.listConnections(project.id),
      api.listProviderConnections(),
      api.listCreatorKeys(),
      api.listAudit(project.id, 100),
      api.listItems(project.id),
    ]);
    return { connections, providers, keys, audit, items };
  }, [project.id]);
  const remote = useRemote(load);

  const header = (
    <div className="head band-setup">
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
  const provider = remote.data?.providers.connections.find(
    (entry) => !entry.retired_at,
  );
  const activeKeys = (remote.data?.keys.keys ?? []).filter(
    (key) => key.revoked_at === null,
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
            {project.state === 'archived' ? 'Archived' : 'buyers see this name'}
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
            {endpoint ? hostOf(endpoint.endpoint_url) : 'No endpoint'}
            {offerName ? ` · used by ${offerName}` : ''}
          </span>
        </a>
        <a
          className="srow"
          href="/setup/payments"
          onClick={(event) => {
            event.preventDefault();
            navigate('/setup/payments');
          }}
        >
          <span className="n">
            <Icon name="payments" />
            Payments
          </span>
          <span className="d">
            {provider
              ? `${providerName(provider.provider)} · ${provider.verification_state}`
              : 'No provider connected'}
          </span>
        </a>
        <a
          className="srow"
          href="/setup/server-keys"
          onClick={(event) => {
            event.preventDefault();
            navigate('/setup/server-keys');
          }}
        >
          <span className="n">
            <Icon name="keys" />
            Server keys
          </span>
          <span className="d">
            {remote.data?.keys.keys.length ?? 0} keys · {activeKeys} active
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
  const archived = project.state === 'archived';
  return (
    <div className="sect first">
      <div className="k">Status</div>
      <div className="v">
        {archived ? 'Archived' : 'Live'}{' '}
        <span className="mut">
          {archived
            ? 'selling is stopped; unarchive to sell again'
            : 'buyers can open its offers'}
        </span>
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
  const archived = project.state === 'archived';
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
          This project is archived. Unarchiving makes it live again so buyers
          can open its offers and you can create, edit and publish offers.
        </p>
        {confirmUnarchive ? (
          <>
            <p className="mut">
              Two-step confirm: unarchive {project.name} and make it live again.
            </p>
            <div className="acts">
              <button
                type="button"
                className="lnk"
                onClick={() => void unarchive()}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                {busy ? 'Unarchiving…' : `Unarchive ${project.name}`}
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
              className="lnk"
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
              className="lnk"
              onClick={() => void archive()}
              disabled={busy}
              aria-busy={busy || undefined}
            >
              {busy ? 'Archiving…' : `Archive ${project.name}`}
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
            className="lnk"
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

function ProjectSection({
  project,
  navigate,
  onProjectsChanged,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
  onProjectsChanged: () => void;
}) {
  const load = useCallback(async () => {
    const [connections, options] = await Promise.all([
      api.listConnections(project.id),
      api.offerOptions(project.id),
    ]);
    return { connections, options };
  }, [project.id]);
  const remote = useRemote(load);
  const [rename, setRename] = useState(false);
  const [profile, setProfile] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);

  const header = (
    <SectionHead
      title="Project"
      now="Project"
      band="band-project"
      navigate={navigate}
    />
  );

  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        {header}
        <LoadingNote what="the project" layout="sections" rows={5} />
      </>
    );
  }
  if (remote.error && !remote.data) {
    return (
      <>
        {header}
        <ErrorNote error={remote.error} label="Could not read the project" />
      </>
    );
  }

  const options = remote.data!.options;
  const displayName = remote.data!.connections.display_name;
  const archived = project.state === 'archived';

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />
      <ProjectStatus project={project} />
      <div className="sect">
        <div className="k">Name</div>
        <div className="v">
          {project.name} <span className="mut">only you see this</span>
          <div className="acts">
            <button
              type="button"
              className="lnk"
              onClick={() => setRename(true)}
            >
              Rename
            </button>
          </div>
        </div>
      </div>
      <div className="sect">
        <div className="k">Buyer-facing name</div>
        <div className="v">
          {displayName ?? 'Not set'}{' '}
          <span className="mut">shown on the buy page</span>
          <div className="acts">
            <button
              type="button"
              className="lnk"
              onClick={() => setProfile(true)}
            >
              Change name
            </button>
          </div>
        </div>
      </div>
      <div className="grouplab">Offer options</div>
      <div className="sect">
        <div className="k">Currencies</div>
        <div className="v">
          {options.currencies.join(' · ')}{' '}
          <span className="mut">offers may use any of them</span>
        </div>
      </div>
      <div className="sect">
        <div className="k">Units</div>
        <div className="v">
          {options.quota_units.join(' · ')}{' '}
          <span className="mut">the unit buyers see</span>
        </div>
      </div>
      <div className="sect">
        <div className="k">Operation names</div>
        <div className="v">
          {options.operation_names.length > 0
            ? options.operation_names.join(' · ')
            : 'none'}{' '}
          <span className="mut">each cost comes from the plan</span>
          <div className="acts">
            <button
              type="button"
              className="lnk"
              disabled={archived}
              title={archived ? 'The project is archived.' : undefined}
              onClick={() => setOptionsOpen(true)}
            >
              Edit offer options
            </button>
            {archived ? (
              <span className="quiet">The project is archived.</span>
            ) : null}
          </div>
        </div>
      </div>
      <ProjectLifecycle
        project={project}
        navigate={navigate}
        onProjectsChanged={onProjectsChanged}
        onChanged={remote.reload}
      />

      {rename ? (
        <SimpleNameSheet
          title="Rename project"
          label="Project"
          initial={project.name}
          hint="only you see this name"
          field="Name"
          onClose={() => setRename(false)}
          onSave={async (value) => {
            await api.renameProject(project.id, { name: value });
            remote.reload();
            onProjectsChanged();
          }}
        />
      ) : null}
      {profile ? (
        <SimpleNameSheet
          title="Buyer-facing name"
          label="Project"
          initial={displayName ?? ''}
          hint="shown on the buy page; one name for your account"
          field="Name"
          allowEmpty
          onClose={() => setProfile(false)}
          onSave={async (value) => {
            await api.saveProfile(value || null);
            remote.reload();
          }}
        />
      ) : null}
      {optionsOpen ? (
        <OfferOptionsSheet
          projectId={project.id}
          options={options}
          onClose={() => setOptionsOpen(false)}
          onSaved={remote.reload}
        />
      ) : null}
    </>
  );
}

function SimpleNameSheet({
  title,
  label,
  initial,
  hint,
  field,
  allowEmpty = false,
  onClose,
  onSave,
}: {
  title: string;
  label: string;
  initial: string;
  hint: string;
  field: string;
  allowEmpty?: boolean;
  onClose: () => void;
  onSave: (value: string) => Promise<void>;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!value.trim() && !allowEmpty) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(value.trim());
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet label={label} name={title} meta={hint} onClose={onClose}>
      <form className="sect first" onSubmit={save}>
        <div className="k">{field}</div>
        <div className="v">
          <Field label={field}>
            <input
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </Field>
          <div className="acts">
            <button
              type="submit"
              className="btn"
              disabled={busy}
              aria-busy={busy || undefined}
            >
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="lnk" onClick={onClose}>
              Cancel
            </button>
          </div>
          <ErrorNote error={error} />
        </div>
      </form>
    </Sheet>
  );
}

function OfferOptionsSheet({
  projectId,
  options,
  onClose,
  onSaved,
}: {
  projectId: string;
  options: OfferOptionsView;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [currencies, setCurrencies] = useState(options.currencies.join(', '));
  const [units, setUnits] = useState(options.quota_units.join(', '));
  const [operations, setOperations] = useState(
    options.operation_names.join(', '),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.saveOfferOptions(projectId, {
        currencies: currencies
          .split(',')
          .map((value) => value.trim().toUpperCase())
          .filter(Boolean),
        quota_units: units
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean),
        validity_presets: options.validity_presets,
        operation_names: operations
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean),
      });
      onSaved();
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      label="Project"
      name="Offer options"
      meta="the short lists every offer draws"
      onClose={onClose}
    >
      <form className="sect first" onSubmit={save}>
        <div className="k">Lists</div>
        <div className="v">
          <Field label="Currencies" hint="comma separated, three-letter codes">
            <input
              value={currencies}
              onChange={(event) => setCurrencies(event.target.value)}
            />
          </Field>
          <Field label="Units" hint="comma separated">
            <input
              value={units}
              onChange={(event) => setUnits(event.target.value)}
            />
          </Field>
          <Field label="Operation names" hint="comma separated">
            <input
              value={operations}
              onChange={(event) => setOperations(event.target.value)}
            />
          </Field>
          <div className="acts">
            <button
              type="submit"
              className="btn"
              disabled={busy}
              aria-busy={busy || undefined}
            >
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="lnk" onClick={onClose}>
              Cancel
            </button>
          </div>
          <ErrorNote error={error} />
        </div>
      </form>
    </Sheet>
  );
}

function YourServiceSection({
  project,
  navigate,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
}) {
  const load = useCallback(async () => {
    const [connections, items] = await Promise.all([
      api.listConnections(project.id),
      api.listItems(project.id),
    ]);
    return { connections, items };
  }, [project.id]);
  const remote = useRemote(load);
  const [replace, setReplace] = useState(false);
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [testing, setTesting] = useState(false);
  const [testNote, setTestNote] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const header = (
    <SectionHead
      title="Your service"
      now="Your service"
      band="band-service"
      navigate={navigate}
    />
  );

  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        {header}
        <LoadingNote what="your service" layout="sections" rows={5} />
      </>
    );
  }
  if (remote.error && !remote.data) {
    return (
      <>
        {header}
        <ErrorNote error={remote.error} label="Could not read your service" />
      </>
    );
  }

  const connection: CreatorConnectionView | undefined =
    remote.data!.connections.creator_connections[0];
  const items: ItemView[] = remote.data!.items;
  const usedBy = connection
    ? items.filter(
        (item) =>
          item.creator_connection_id === connection.id ||
          item.endpoint_url === connection.endpoint_url,
      )
    : [];

  async function testEndpoint() {
    if (!connection) return;
    setTesting(true);
    setTestNote(null);
    try {
      await api.testCreatorEndpoint(project.id, connection.id);
      setTestNote({ ok: true, text: 'Answered · 200' });
    } catch (failure) {
      setTestNote({
        ok: false,
        text:
          failure instanceof ApiError
            ? `Failed · ${failure.status} · ${failure.message}`
            : 'Failed · the platform did not answer',
      });
    } finally {
      setTesting(false);
    }
  }

  async function removeEndpoint() {
    if (!connection) return;
    setBusy(true);
    setError(null);
    try {
      await api.removeCreatorEndpoint(project.id, connection.id);
      remote.reload();
      setRemove(false);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const base = creatorApiBase;
  const paidNoticeHttp = `const { HUMMINGBIRD_SERVER_KEY } = process.env;

export async function notifyPaid(event) {
  const custom = event.data.custom_data;
  const response = await fetch(
    \`${base}/v1/orders/\${encodeURIComponent(custom.order_id)}/paid-notice\`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: \`Bearer \${HUMMINGBIRD_SERVER_KEY}\`,
      },
      body: JSON.stringify({
        checkout_key: custom.checkout_nonce,
        amount_minor: Number(event.data.details.totals.subtotal),
        currency: event.data.currency_code,
      }),
    },
  );
  if (!response.ok) {
    throw new Error(\`paid notice failed: \${response.status}\`);
  }
  return response.json();
}`;

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />
      <div className="sect first">
        <div className="k">Host</div>
        <div className="v">
          {connection ? (
            <>
              {hostOf(connection.endpoint_url)}
              <div className="acts">
                <button
                  type="button"
                  className="lnk"
                  onClick={() => void testEndpoint()}
                  disabled={testing}
                  aria-busy={testing || undefined}
                >
                  {testing ? 'Testing…' : 'Test'}
                </button>
              </div>
              {testNote ? (
                testNote.ok ? (
                  <DoneNote label="Endpoint test" message={testNote.text} />
                ) : (
                  <ErrorAlert message={testNote.text} />
                )
              ) : null}
            </>
          ) : (
            'No endpoint yet'
          )}
        </div>
      </div>
      <div className="sect">
        <div className="k">Used by</div>
        <div className="v">
          {usedBy.length > 0 ? (
            <>
              <b>{usedBy.map((item) => item.slug).join(' · ')}</b>{' '}
              <span className="mut">
                {usedBy.length} {usedBy.length === 1 ? 'offer' : 'offers'}
              </span>
            </>
          ) : (
            <span className="mut">No offer uses this endpoint yet.</span>
          )}
        </div>
      </div>
      <div className="sect">
        <div className="k">Changed</div>
        <div className="v">
          {connection ? (
            <>
              {formatDate(connection.updated_at)}{' '}
              <span className="mut">by you</span>
            </>
          ) : (
            '—'
          )}
        </div>
      </div>
      <div className="sect">
        <div className="k">Actions</div>
        <div className="v">
          <div className="acts">
            <button
              type="button"
              className="lnk"
              onClick={() => setReplace(true)}
            >
              {connection ? 'Replace' : 'Add endpoint'}
            </button>
            {connection ? (
              <button
                type="button"
                className="lnk"
                onClick={() => setRemove(true)}
              >
                Remove
              </button>
            ) : null}
          </div>
        </div>
      </div>
      <div className="grouplab">Integration guide</div>
      <div className="sect">
        <div className="k">Base URL</div>
        <div className="v">
          {base} <span className="mut">copy this value</span>
          <div className="acts">
            <button
              type="button"
              className="lnk"
              onClick={() => {
                void navigator.clipboard?.writeText(base);
              }}
            >
              Copy base URL
            </button>
          </div>
        </div>
      </div>
      <div className="sect">
        <div className="k">Auth</div>
        <div className="v">
          Bearer server key{' '}
          <span className="mut">Creator API and Usage API</span>
        </div>
      </div>
      <div className="sect">
        <div className="k">Start with</div>
        <div className="v">
          <div className="steps">
            <span>
              <b>01</b> GET /v1/provider/catalog
            </span>
            <span>
              <b>02</b> PUT /v1/items/:id/provider-price
            </span>
            <span>
              <b>03</b> POST /v1/usage/authorize
            </span>
            <span>
              <b>04</b> POST /v1/items/:id/claim-code
            </span>
          </div>
          <div className="acts">
            <button
              type="button"
              className="lnk"
              onClick={() => {
                void navigator.clipboard?.writeText(
                  `curl -H "Authorization: Bearer $SERVER_KEY" ${base}/v1/provider/catalog`,
                );
              }}
            >
              Copy example request
            </button>
          </div>
        </div>
      </div>
      <div className="grouplab">Creator calls</div>
      <div className="sect">
        <div className="k">Your service answers</div>
        <div className="v">
          <div className="steps">
            <span>
              <b>01</b> POST /v1/metadata
            </span>
            <span>
              <b>02</b> POST /v1/reservations
            </span>
            <span>
              <b>03</b> POST /v1/reservations/confirm
            </span>
          </div>
        </div>
      </div>
      <div className="sect">
        <div className="k">Your service calls</div>
        <div className="v">
          <div className="guide-row">
            <code>POST /v1/orders/:id/paid-notice</code>
            <span className="mut">payment proof</span>
          </div>
          <div className="guide-row">
            <code>POST /v1/items/:id/claim-code</code>
            <span className="mut">off-platform sale</span>
          </div>
          <div className="guide-row">
            <code>POST /v1/usage/authorize</code>
            <span className="mut">before metered work</span>
          </div>
        </div>
      </div>
      <div className="grouplab">SDK and guide</div>
      <div className="sect">
        <div className="k">No package yet</div>
        <div className="v">
          <div className="note">
            No SDK package is published yet. The direct paid-notice HTTP call is
            the primary integration.
          </div>
          <pre className="guide-code">{paidNoticeHttp}</pre>
        </div>
      </div>
      <div className="sect">
        <div className="k">Full guide</div>
        <div className="v">
          <div className="guide-row">
            <a className="lnk" href="/guide">
              Public guide
            </a>
            <a className="lnk" href="/guide.md">
              Markdown
            </a>
            <a className="lnk" href="/llms.txt">
              llms.txt
            </a>
          </div>
        </div>
      </div>
      <div className="grouplab">Paid notice</div>
      <div className="sect">
        <div className="k">Environment</div>
        <div className="v">
          <div className="guide-row">
            <code>HUMMINGBIRD_SERVER_KEY</code>
            <span className="mut">
              set this to the server key from Server keys
            </span>
          </div>
        </div>
      </div>
      <div className="sect">
        <div className="k">Steps</div>
        <div className="v">
          <ol className="guide-steps">
            <li>
              Subscribe your service to the Paddle{' '}
              <code>transaction.completed</code> webhook.
            </li>
            <li>
              Verify the webhook signature with your Paddle notification secret,
              then read <code>custom_data.order_id</code>,{' '}
              <code>custom_data.checkout_nonce</code>,{' '}
              <code>details.totals.subtotal</code> and{' '}
              <code>currency_code</code>.
            </li>
            <li>
              POST those values to{' '}
              <code>/v1/orders/&lt;order id&gt;/paid-notice</code> with{' '}
              <code>HUMMINGBIRD_SERVER_KEY</code> as the bearer.
            </li>
            <li>
              Treat <code>{'{"outcome":"paid"}'}</code> and{' '}
              <code>{'{"outcome":"duplicate"}'}</code> as success. Retry any
              other answer; the order stays pending.
            </li>
          </ol>
          <pre className="guide-code">{paidNoticeHttp}</pre>
          <div className="acts">
            <button
              type="button"
              className="lnk"
              onClick={() => {
                void navigator.clipboard?.writeText(paidNoticeHttp);
              }}
            >
              Copy example request
            </button>
          </div>
        </div>
      </div>
      <div className="sect">
        <div className="k" />
        <div className="v">
          <div className="note">
            Saving asks your service for metadata first and writes nothing when
            it does not answer. Test asks the same question again. Remove is
            refused while an offer still names this host, and the page says
            which offer.
          </div>
        </div>
      </div>

      {replace ? (
        <EndpointSheet
          projectId={project.id}
          connection={connection}
          navigate={navigate}
          onClose={() => setReplace(false)}
          onSaved={remote.reload}
        />
      ) : null}
      {remove && connection ? (
        <Sheet
          label="Your service"
          name="Remove endpoint"
          meta={hostOf(connection.endpoint_url)}
          onClose={() => setRemove(false)}
        >
          <div className="confirm">
            <div className="clab">Confirm remove</div>
            <p className="cline">
              Remove {hostOf(connection.endpoint_url)} from {project.name}.
            </p>
            <p className="csub">
              Refused while an offer still names this host. The offer list on
              this page shows what uses it.
            </p>
            <div className="acts">
              <button
                type="button"
                className="lnk"
                onClick={() => void removeEndpoint()}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                {busy ? 'Removing…' : 'Remove endpoint'}
              </button>
              <button
                type="button"
                className="lnk"
                onClick={() => setRemove(false)}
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

function EndpointSheet({
  projectId,
  connection,
  navigate,
  onClose,
  onSaved,
}: {
  projectId: string;
  connection: CreatorConnectionView | undefined;
  navigate: (next: string) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [url, setUrl] = useState(connection?.endpoint_url ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const sessionKey = issuedServerKey;
  const canSave = Boolean(connection || sessionKey);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.saveCreatorEndpoint({
        ...(connection ? { id: connection.id } : {}),
        projectId,
        url: url.trim(),
        ...(!connection && sessionKey ? { bearerToken: sessionKey.value } : {}),
      });
      onSaved();
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      label="Your service"
      name={connection ? 'Replace endpoint' : 'Add endpoint'}
      meta="one endpoint per project"
      onClose={onClose}
    >
      <form className="sect first" onSubmit={save}>
        <div className="k">Endpoint</div>
        <div className="v">
          <Field label="URL" hint="the host your service listens on">
            <input
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://northline.dev/meta"
            />
          </Field>
          <div className="note">
            {connection
              ? 'The stored server key stays as the bearer; enter only the new URL.'
              : sessionKey
                ? 'The server key issued in this session is the bearer.'
                : 'The bearer is your server key. Issue one under Server keys first.'}
          </div>
          {connection || sessionKey ? null : (
            <div className="acts">
              <button
                type="button"
                className="lnk"
                onClick={() => {
                  onClose();
                  navigate('/setup/server-keys');
                }}
              >
                Go to Server keys
              </button>
            </div>
          )}
          <div className="acts">
            <button
              type="submit"
              className="btn"
              disabled={busy || !url.trim() || !canSave}
              aria-busy={busy || undefined}
            >
              {busy ? 'Saving…' : 'Save endpoint'}
            </button>
            <button type="button" className="lnk" onClick={onClose}>
              Cancel
            </button>
          </div>
          <ErrorNote error={error} />
        </div>
      </form>
    </Sheet>
  );
}

function PaymentsSection({
  project,
  navigate,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
}) {
  const load = useCallback(async () => {
    const [providers, items] = await Promise.all([
      api.listProviderConnections(),
      api.listItems(project.id),
    ]);
    return { providers, items };
  }, [project.id]);
  const remote = useRemote(load);
  const [attach, setAttach] = useState<'stripe' | 'paddle' | 'paypal' | null>(
    null,
  );
  const [rotate, setRotate] = useState<ProviderConnectionView | null>(null);
  const [retire, setRetire] = useState<ProviderConnectionView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const header = (
    <>
      <SectionHead
        title="Payments"
        now="Payments"
        band="band-payments"
        navigate={navigate}
      />
      <p className="lead">
        Connect the provider account that takes the money. Buyers see the
        provider's payment page, not this one.
      </p>
    </>
  );

  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        {header}
        <LoadingNote what="payments" layout="connections" rows={3} />
      </>
    );
  }
  if (remote.error && !remote.data) {
    return (
      <>
        {header}
        <ErrorNote error={remote.error} label="Could not read payments" />
      </>
    );
  }

  const connections = remote.data!.providers.connections;
  const items = remote.data!.items;
  const active = connections.filter((entry) => !entry.retired_at);
  const providers: ('stripe' | 'paddle' | 'paypal')[] = [
    'paddle',
    'stripe',
    'paypal',
  ];

  async function retireConnection() {
    if (!retire) return;
    setBusy(true);
    setError(null);
    try {
      await api.retireProviderConnection(retire.id);
      remote.reload();
      setRetire(null);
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
      <div className="conns">
        {providers.map((name) => {
          const connection = active.find((entry) => entry.provider === name);
          const used = items.filter((item) => item.provider === name).length;
          return (
            <div className="conn" key={name}>
              <div className="cname">{providerName(name)}</div>
              <div className={connection ? 'cstate' : 'cstate quiet'}>
                {connection ? connection.verification_state : 'not attached'}
              </div>
              <div className="cmeta">
                {connection
                  ? `${
                      connection.provider_account_id
                        ? `${maskAccount(connection.provider_account_id)} · `
                        : ''
                    }used by ${used} ${used === 1 ? 'offer' : 'offers'}`
                  : 'Not attached. Attach one to take payments.'}
              </div>
              <div className="cacts">
                {connection ? (
                  <>
                    <button
                      type="button"
                      className="lnk"
                      onClick={() => setRotate(connection)}
                    >
                      Change details
                    </button>
                    <button
                      type="button"
                      className="lnk"
                      onClick={() => setRetire(connection)}
                    >
                      Retire
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="lnk"
                    onClick={() => setAttach(name)}
                  >
                    Attach
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="callout">
        <div className="clab">Handoff</div>
        <p>
          The platform stores no provider key. Buyers are sent to the checkout
          URL you enter here. Your own service verifies the provider notice and
          posts the paid notice to the platform.
        </p>
      </div>
      {active[0] ? (
        <div className="danger">
          <div className="dhead">Retire {providerName(active[0].provider)}</div>
          <p>
            Retiring stops new payments through{' '}
            {providerName(active[0].provider)}. It is refused while an offer
            still uses the connection, so repoint the{' '}
            {
              items.filter((item) => item.provider === active[0]!.provider)
                .length
            }{' '}
            offers first.
          </p>
          <div className="acts">
            <button
              type="button"
              className="lnk"
              onClick={() => setRetire(active[0]!)}
            >
              Retire {providerName(active[0].provider)}
            </button>
            <button
              type="button"
              className="lnk"
              onClick={() => setRetire(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {attach ? (
        <ProviderSheet
          provider={attach}
          connection={null}
          onClose={() => setAttach(null)}
          onSaved={remote.reload}
        />
      ) : null}
      {rotate ? (
        <ProviderSheet
          provider={rotate.provider}
          connection={rotate}
          onClose={() => setRotate(null)}
          onSaved={remote.reload}
        />
      ) : null}
      {retire ? (
        <Sheet
          label="Payments"
          name={`Retire ${providerName(retire.provider)}`}
          meta={providerName(retire.provider)}
          onClose={() => setRetire(null)}
        >
          <div className="confirm">
            <div className="clab">Confirm retire</div>
            <p className="cline">
              Stop new payments through {providerName(retire.provider)}.
            </p>
            <p className="csub">
              Refused while an offer still uses the connection. Existing orders
              are not changed.
            </p>
            <div className="acts">
              <button
                type="button"
                className="lnk"
                onClick={() => void retireConnection()}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                {busy ? 'Retiring…' : 'Retire connection'}
              </button>
              <button
                type="button"
                className="lnk"
                onClick={() => setRetire(null)}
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

function ProviderSheet({
  provider,
  connection,
  onClose,
  onSaved,
}: {
  provider: 'stripe' | 'paddle' | 'paypal';
  connection: ProviderConnectionView | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [checkout, setCheckout] = useState(connection?.checkout_url ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const input = {
        ...(checkout.trim() ? { checkoutUrl: checkout.trim() } : {}),
      };
      if (connection) {
        await api.rotateProviderConnection(connection.id, input);
      } else {
        await api.attachProviderConnection({ provider, ...input });
      }
      onSaved();
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      label="Payments"
      name={connection ? 'Change details' : `Attach ${providerName(provider)}`}
      meta={
        connection
          ? maskAccount(connection.provider_account_id)
          : 'no account details needed'
      }
      onClose={onClose}
    >
      <form className="sect first" onSubmit={save}>
        <div className="k">Connection</div>
        <div className="v">
          <Field label="Checkout URL" hint="optional; where buyers pay">
            <input
              type="url"
              value={checkout}
              onChange={(event) => setCheckout(event.target.value)}
              placeholder="https://…"
            />
          </Field>
          {connection ? null : (
            <div className="note">
              The platform stores no provider key. Your service verifies the
              provider notice and posts the paid notice.
            </div>
          )}
          <div className="acts">
            <button
              type="submit"
              className="btn"
              disabled={busy}
              aria-busy={busy || undefined}
            >
              {busy
                ? 'Saving…'
                : connection
                  ? 'Save details'
                  : `Attach ${providerName(provider)}`}
            </button>
            <button type="button" className="lnk" onClick={onClose}>
              Cancel
            </button>
          </div>
          <ErrorNote error={error} />
        </div>
      </form>
    </Sheet>
  );
}

function ServerKeysSection({ navigate }: { navigate: (next: string) => void }) {
  const load = useCallback(async () => api.listCreatorKeys(), []);
  const remote = useRemote(load);
  const [issue, setIssue] = useState(false);
  const [revoke, setRevoke] = useState<CreatorKeyView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const header = (
    <SectionHead
      title="Server keys"
      now="Server keys"
      band="band-keys"
      navigate={navigate}
    />
  );

  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        {header}
        <LoadingNote what="server keys" layout="rows" rows={4} />
      </>
    );
  }
  if (remote.error && !remote.data) {
    return (
      <>
        {header}
        <ErrorNote error={remote.error} label="Could not read server keys" />
      </>
    );
  }

  const keys = remote.data!.keys;

  async function revokeKey() {
    if (!revoke) return;
    setBusy(true);
    setError(null);
    try {
      await api.revokeCreatorKey(revoke.id);
      if (issuedServerKey?.keyId === revoke.id) issuedServerKey = null;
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
      <div className="olist">
        {keys.map((key) => (
          <div className="orow" key={key.id}>
            <span className="n">{shortId(key.id)}</span>
            <span className="p">
              {key.id} · created {formatDate(key.created_at)}
            </span>
            <span className={key.revoked_at ? 's mut' : 's'}>
              {key.revoked_at ? (
                'revoked'
              ) : (
                <>
                  active ·{' '}
                  <button
                    type="button"
                    className="lnk"
                    onClick={() => setRevoke(key)}
                  >
                    Revoke
                  </button>
                </>
              )}
            </span>
          </div>
        ))}
        {keys.length === 0 ? <div className="empty">No keys yet.</div> : null}
      </div>
      <div className="listacts">
        <button
          type="button"
          className="lnk new"
          onClick={() => setIssue(true)}
        >
          Issue key
        </button>
      </div>
      <div className="sect">
        <div className="k">Where it goes</div>
        <div className="v">
          <div className="guide-row">
            <code>HUMMINGBIRD_SERVER_KEY</code>
            <span className="mut">
              set it in your service; the same key is the bearer the platform
              sends
            </span>
          </div>
          <div className="acts">
            <button
              type="button"
              className="lnk"
              onClick={() => {
                void navigator.clipboard?.writeText('HUMMINGBIRD_SERVER_KEY=');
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
          <div className="note">
            A key is shown once, when it is issued. Revoking it stops your
            service at the next call; there is no grace period.
          </div>
        </div>
      </div>

      {issue ? (
        <IssueKeySheet
          onClose={() => setIssue(false)}
          onIssued={remote.reload}
        />
      ) : null}
      {revoke ? (
        <Sheet
          label="Server key"
          name="Revoke key"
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
                className="lnk"
                onClick={() => void revokeKey()}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                {busy ? 'Revoking…' : 'Revoke key'}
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

function IssueKeySheet({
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
      const issued = await api.issueCreatorKey();
      issuedServerKey = { keyId: issued.key_id, value: issued.api_key };
      setSecret(issued.api_key);
      onIssued();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      label="Server key"
      name="Issue key"
      meta="your service · long-lived"
      onClose={onClose}
    >
      {secret ? (
        <>
          <div className="sect first">
            <div className="k">Secret</div>
            <div className="v">
              <div className="pane">
                <div className="plabel">Server key</div>
                <div className="pkey">{secret}</div>
                <div className="pnote">
                  This is the only time the console shows it. Copy it now.
                </div>
                <div className="pnote">
                  Set it as <code>HUMMINGBIRD_SERVER_KEY</code> in your service.
                  The platform also sends it as the bearer.
                </div>
                <div className="pacts">
                  <button
                    type="button"
                    className="lnk"
                    onClick={() => {
                      void navigator.clipboard?.writeText(secret);
                    }}
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    className="lnk"
                    onClick={() => {
                      void navigator.clipboard?.writeText(
                        `HUMMINGBIRD_SERVER_KEY=${secret}`,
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
            <div className="k">Scope</div>
            <div className="v">
              read entitlements{' '}
              <span className="mut">your service · no offer edits</span>
            </div>
          </div>
          <div className="sect">
            <div className="k">Secret</div>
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
                  {busy ? 'Issuing…' : 'Issue key'}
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
      <div className="listacts">
        <button
          type="button"
          className="lnk"
          onClick={() => setSevenDays((value) => !value)}
        >
          {sevenDays ? 'Show today' : 'Show last 7 days'}
        </button>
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

export function SetupPage({
  project,
  view,
  navigate,
  onProjectsChanged,
}: {
  project: ProjectView;
  view: SetupView;
  navigate: (next: string) => void;
  onProjectsChanged: () => void;
}) {
  if (view === 'index') {
    return <SetupIndex project={project} navigate={navigate} />;
  }
  if (view === 'project') {
    return (
      <ProjectSection
        project={project}
        navigate={navigate}
        onProjectsChanged={onProjectsChanged}
      />
    );
  }
  if (view === 'your-service') {
    return <YourServiceSection project={project} navigate={navigate} />;
  }
  if (view === 'payments') {
    return <PaymentsSection project={project} navigate={navigate} />;
  }
  if (view === 'server-keys') {
    return <ServerKeysSection navigate={navigate} />;
  }
  return <ActivitySection project={project} navigate={navigate} />;
}
