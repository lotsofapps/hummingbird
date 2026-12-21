import { useCallback, useState, type FormEvent } from 'react';
import type {
  AuditEntryView,
  CreatorConnectionView,
  CreatorKeyView,
  EndpointTestCheck,
  ItemView,
  ModeConfigView,
  OfferOptionsView,
  PaymentPath,
  ProjectMode,
  ProjectServiceView,
  ProjectView,
  ServicePlanView,
} from '@hummingbird/contracts';
import { api, ApiError } from '../api';
import { formatDate, formatDuration, shortId } from '../format';
import { Icon } from '../icons';
import { useRemote } from '../useRemote';
import { statusLabel } from './consoleView';
import { EndpointSheet, ServiceSheet } from './SetupSheets';
import { PromoteProjectControl } from './ServicePlan';
import { ProjectModeSwitch } from './ProjectModeSwitch';
import {
  BackTrail,
  clock,
  dayLabel,
  DoneNote,
  ErrorAlert,
  ErrorNote,
  Field,
  LoadingNote,
  QuietHelp,
  RefreshStatus,
  Sheet,
} from './ui';

type SetupView =
  'index' | 'project' | 'mode' | 'your-service' | 'server-keys' | 'activity';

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
    const [connections, keys, audit, items, services] = await Promise.all([
      api.listConnections(project.id),
      api.listCreatorKeys(),
      api.listAudit(project.id, 100),
      api.listItems(project.id),
      api.listServices(project.id),
    ]);
    return { connections, keys, audit, items, services };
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

function ProjectSection({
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
  const load = useCallback(async () => {
    const [connections, options, services] = await Promise.all([
      api.listConnections(project.id),
      api.offerOptions(project.id),
      api.listServices(project.id),
    ]);
    return { connections, options, services };
  }, [project.id]);
  const remote = useRemote(load);
  const [rename, setRename] = useState(false);
  const [editMode, setEditMode] = useState<ProjectMode | null>(null);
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
  const archived = project.status === 'archived';
  const chosenPaths = (['provider_checkout', 'direct_sale'] as const)
    .filter((path) =>
      (['sandbox', 'live'] as const).some((mode) =>
        project.config[mode].payment_paths.includes(path),
      ),
    )
    .map((path) =>
      path === 'provider_checkout' ? 'Provider checkout' : 'Direct sale',
    );

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />
      <ProjectStatus project={project} />
      <PromoteProjectControl
        project={project}
        plan={servicePlan}
        serviceCount={remote.data!.services.length}
        onPromoted={() => {
          remote.reload();
          onProjectsChanged();
          onServicePlanChanged();
        }}
      />
      <div className="sect">
        <div className="k">
          Name
          <QuietHelp label="Name" title="Name">
            only you see this
          </QuietHelp>
        </div>
        <div className="v">
          {project.name}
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
      <div className="grouplab">Payment config</div>
      <div className="sect">
        <div className="k">
          Payment paths
          <QuietHelp label="Payment paths" title="Payment paths">
            <p>
              <b>Provider checkout.</b> Buyers pay on your checkout page — any
              payment service or link. Clicking Buy sends them there. Needs: the
              URL.
            </p>
            <p>
              <b>Direct sale.</b> You collect payment your own way; every cent
              stays with you. We record the sale and hand your buyer a claim
              code. Needs: nothing.
            </p>
            <p>
              Each mode chooses its own payment paths. You can turn on one or
              both for a mode. Saving one mode never copies it to the other.
            </p>
            <p>
              The platform sends the active mode automatically in the
              X-Hummingbird-Mode header and mode field, and that mode&apos;s
              params in the X-Hummingbird-Params header and params field.
            </p>
          </QuietHelp>
        </div>
        <div className="v">
          {chosenPaths.length === 0 ? (
            'Not chosen'
          ) : (
            <strong>{chosenPaths.join(' · ')}</strong>
          )}
        </div>
      </div>
      {(['sandbox', 'live'] as const).map((mode) => {
        const config = project.config[mode];
        const hasProviderCheckout =
          config.payment_paths.includes('provider_checkout');
        return (
          <div className="sect" key={mode} data-mode-config={mode}>
            <div className="k">{mode === 'sandbox' ? 'Sandbox' : 'Live'}</div>
            <div className="v">
              <div>
                Payment paths:{' '}
                {config.payment_paths.length === 0
                  ? 'Not chosen'
                  : config.payment_paths
                      .map((path) =>
                        path === 'provider_checkout'
                          ? 'Provider checkout'
                          : 'Direct sale',
                      )
                      .join(' · ')}
              </div>
              {hasProviderCheckout ? (
                <div>Checkout URL: {config.checkout_url ?? 'Not set'}</div>
              ) : null}
              <div className="acts">
                <button
                  type="button"
                  className="lnk"
                  disabled={archived}
                  title={archived ? 'The project is archived.' : undefined}
                  onClick={() => setEditMode(mode)}
                >
                  Edit {mode} config
                </button>
                {archived ? (
                  <span className="quiet">The project is archived.</span>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
      <div className="sect">
        <div className="k">
          Buyer-facing name
          <QuietHelp label="Buyer-facing name" title="Buyer-facing name">
            shown on the buy page
          </QuietHelp>
        </div>
        <div className="v">
          {displayName ?? 'Not set'}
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
      <div className="grouplab">
        <span>
          Offer options
          <QuietHelp label="Offer options" title="Offer options">
            <p>
              Each currency needs three uppercase letters. Offers may use any
              listed here.
            </p>
            <p>The unit buyers see. Each row is one unit.</p>
            <p>Offers pick one of these access lengths.</p>
            <p>
              Each cost comes from the plan. Each row is one operation name.
            </p>
            <p>All four lists are one set that plans and offers draw from.</p>
          </QuietHelp>
        </span>
      </div>
      <div className="sect">
        <div className="k">Currencies</div>
        <div className="v">
          {options.currencies.length > 0 ? (
            <div className="olist">
              {options.currencies.map((currency) => (
                <div className="orow" key={currency}>
                  <span className="n">{currency}</span>
                  <span className="p">three-letter code</span>
                </div>
              ))}
            </div>
          ) : (
            <span className="mut">none</span>
          )}
        </div>
      </div>
      <div className="sect">
        <div className="k">Units</div>
        <div className="v">
          {options.quota_units.length > 0 ? (
            <div className="olist">
              {options.quota_units.map((unit) => (
                <div className="orow" key={unit}>
                  <span className="n">{unit}</span>
                  <span className="p">unit</span>
                </div>
              ))}
            </div>
          ) : (
            <span className="mut">none</span>
          )}
        </div>
      </div>
      <div className="sect">
        <div className="k">Validity presets</div>
        <div className="v">
          {options.validity_presets.length > 0 ? (
            <div className="olist">
              {options.validity_presets.map((seconds) => (
                <div className="orow" key={seconds}>
                  <span className="n">{formatDuration(seconds)}</span>
                  <span className="p">access length</span>
                </div>
              ))}
            </div>
          ) : (
            <span className="mut">none</span>
          )}
        </div>
      </div>
      <div className="sect">
        <div className="k">Operation names</div>
        <div className="v">
          {options.operation_names.length > 0 ? (
            <div className="olist">
              {options.operation_names.map((name) => (
                <div className="orow" key={name}>
                  <span className="n">{name}</span>
                  <span className="p">operation</span>
                </div>
              ))}
            </div>
          ) : (
            <span className="mut">none</span>
          )}
        </div>
      </div>
      <div className="sect">
        <div className="k">Edit</div>
        <div className="v">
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
      {editMode ? (
        <ModeConfigSheet
          mode={editMode}
          config={project.config[editMode]}
          onClose={() => setEditMode(null)}
          onSave={async (input) => {
            await api.saveProjectConfig(project.id, editMode, input);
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

const MODE_DELIVERY_NOTE =
  "The platform sends the active mode automatically in the X-Hummingbird-Mode header and mode field, and that mode's params in the X-Hummingbird-Params header and params field.";

function ModeConfigSheet({
  mode,
  config,
  onClose,
  onSave,
}: {
  mode: ProjectMode;
  config: ModeConfigView;
  onClose: () => void;
  onSave: (input: {
    service_url: string | null;
    payment_paths: PaymentPath[];
    checkout_url: string | null;
    params: Record<string, string>;
  }) => Promise<void>;
}) {
  const [providerCheckout, setProviderCheckout] = useState(
    config.payment_paths.includes('provider_checkout'),
  );
  const [directSale, setDirectSale] = useState(
    config.payment_paths.includes('direct_sale'),
  );
  const [checkoutUrl, setCheckoutUrl] = useState(config.checkout_url ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const paymentPaths: PaymentPath[] = [];
    if (providerCheckout) paymentPaths.push('provider_checkout');
    if (directSale) paymentPaths.push('direct_sale');
    try {
      await onSave({
        service_url: config.service_url,
        payment_paths: paymentPaths,
        checkout_url: providerCheckout ? checkoutUrl.trim() || null : null,
        params: config.params,
      });
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      label="Payment config"
      name={`${mode === 'sandbox' ? 'Sandbox' : 'Live'} config`}
      meta="one mode at a time"
      onClose={onClose}
    >
      <form className="sect first" onSubmit={save}>
        <div className="k">
          {mode === 'sandbox' ? 'Sandbox' : 'Live'}
          <QuietHelp
            label={mode === 'sandbox' ? 'Sandbox' : 'Live'}
            title={mode === 'sandbox' ? 'Sandbox' : 'Live'}
          >
            {MODE_DELIVERY_NOTE}
          </QuietHelp>
        </div>
        <div className="v">
          <div data-payment-paths>
            <label className="mode-ack">
              <input
                type="checkbox"
                checked={providerCheckout}
                aria-label="Provider checkout"
                data-payment-path="provider_checkout"
                onChange={(event) => setProviderCheckout(event.target.checked)}
              />
              <span>
                <b>Provider checkout.</b>
                <QuietHelp label="Provider checkout" title="Provider checkout">
                  Buyers pay on your checkout page. Needs a checkout URL.
                </QuietHelp>
              </span>
            </label>
            {providerCheckout ? (
              <Field
                label="Checkout URL"
                hint="HTTPS URL, no credentials. Buy sends buyers to this page."
              >
                <input
                  type="url"
                  value={checkoutUrl}
                  onChange={(event) => setCheckoutUrl(event.target.value)}
                  placeholder="https://pay.example/checkout"
                />
              </Field>
            ) : null}
            <label className="mode-ack">
              <input
                type="checkbox"
                checked={directSale}
                aria-label="Direct sale"
                data-payment-path="direct_sale"
                onChange={(event) => setDirectSale(event.target.checked)}
              />
              <span>
                <b>Direct sale.</b>
                <QuietHelp label="Direct sale" title="Direct sale">
                  Buyers pay you directly and get a claim code. Needs nothing.
                </QuietHelp>
              </span>
            </label>
          </div>
          <div className="acts">
            <button
              type="submit"
              className="btn"
              disabled={busy}
              aria-busy={busy || undefined}
            >
              Save {mode} config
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
    <Sheet label={label} name={title} onClose={onClose}>
      <form className="sect first" onSubmit={save}>
        <div className="k">{field}</div>
        <div className="v">
          <Field label={field} hint={hint}>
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
              Save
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

type OptionListKey =
  'currencies' | 'quota_units' | 'validity_presets' | 'operation_names';

type OptionRow = { id: string; value: string };

let optionRowSeq = 0;

function optionRows(values: string[]): OptionRow[] {
  return values.map((value) => ({ id: `option-row-${optionRowSeq++}`, value }));
}

const optionLists: {
  key: OptionListKey;
  label: string;
  hint: string;
  placeholder: string;
  addLabel: string;
  empty: string;
  maxLength: number;
  inputMode?: 'numeric';
}[] = [
  {
    key: 'currencies',
    label: 'Currencies',
    hint: 'three uppercase letters per row, like USD',
    placeholder: 'USD',
    addLabel: 'Add currency',
    empty: 'No currencies yet. Add one to let plans and offers use it.',
    maxLength: 3,
  },
  {
    key: 'quota_units',
    label: 'Units',
    hint: 'the unit buyers see',
    placeholder: 'credits',
    addLabel: 'Add unit',
    empty: 'No units yet. Add one to let plans and offers use it.',
    maxLength: 64,
  },
  {
    key: 'validity_presets',
    label: 'Validity presets',
    hint: 'seconds; each row shows what buyers see',
    placeholder: '2592000',
    addLabel: 'Add validity preset',
    empty: 'No validity presets yet. Add one to choose an access length.',
    maxLength: 16,
    inputMode: 'numeric',
  },
  {
    key: 'operation_names',
    label: 'Operation names',
    hint: 'optional; each cost comes from the plan',
    placeholder: 'generate',
    addLabel: 'Add operation name',
    empty: 'No operation names yet. Add one if metered work uses it.',
    maxLength: 64,
  },
];

function optionListProblem(
  key: OptionListKey,
  rows: OptionRow[],
): string | null {
  const values = rows.map((row) => row.value.trim());
  if (values.some((value) => !value))
    return 'Fill in every row or remove the empty one.';
  if (key === 'currencies') {
    if (values.length === 0) return 'Add at least one currency.';
    if (values.length > 12) return 'Use at most 12 currencies.';
    if (values.some((value) => !/^[A-Z]{3}$/.test(value)))
      return 'Use three uppercase letters for each currency, like USD.';
    if (new Set(values).size !== values.length)
      return 'Currencies must be unique.';
    return null;
  }
  if (key === 'quota_units') {
    if (values.length === 0) return 'Add at least one unit.';
    if (values.length > 20) return 'Use at most 20 units.';
    if (values.some((value) => value.length > 64))
      return 'Units must be 1 to 64 characters.';
    if (new Set(values).size !== values.length) return 'Units must be unique.';
    return null;
  }
  if (key === 'validity_presets') {
    if (values.length === 0) return 'Add at least one validity preset.';
    if (values.length > 20) return 'Use at most 20 validity presets.';
    if (
      values.some(
        (value) =>
          !/^\d+$/.test(value) ||
          !Number.isSafeInteger(Number(value)) ||
          Number(value) <= 0,
      )
    )
      return 'Enter a whole number of seconds above zero.';
    if (new Set(values).size !== values.length)
      return 'Validity presets must be unique.';
    return null;
  }
  if (values.length > 50) return 'Use at most 50 operation names.';
  if (values.some((value) => value.length > 64))
    return 'Operation names must be 1 to 64 characters.';
  if (new Set(values).size !== values.length)
    return 'Operation names must be unique.';
  return null;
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
  const [rows, setRows] = useState<Record<OptionListKey, OptionRow[]>>(() => ({
    currencies: optionRows(options.currencies),
    quota_units: optionRows(options.quota_units),
    validity_presets: optionRows(options.validity_presets.map(String)),
    operation_names: optionRows(options.operation_names),
  }));
  const [listErrors, setListErrors] = useState<
    Partial<Record<OptionListKey, string | null>>
  >({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function updateRows(
    key: OptionListKey,
    update: (current: OptionRow[]) => OptionRow[],
  ) {
    setRows((current) => ({ ...current, [key]: update(current[key]) }));
    setListErrors((current) => ({ ...current, [key]: null }));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const found: Partial<Record<OptionListKey, string | null>> = {};
    for (const list of optionLists)
      found[list.key] = optionListProblem(list.key, rows[list.key]);
    setListErrors(found);
    if (Object.values(found).some(Boolean)) return;
    setBusy(true);
    setError(null);
    try {
      await api.saveOfferOptions(projectId, {
        currencies: rows.currencies.map((row) => row.value.trim()),
        quota_units: rows.quota_units.map((row) => row.value.trim()),
        validity_presets: rows.validity_presets.map((row) =>
          Number(row.value.trim()),
        ),
        operation_names: rows.operation_names.map((row) => row.value.trim()),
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
      meta="the short lists every plan and offer draws from"
      onClose={onClose}
    >
      <form className="sect first" onSubmit={save}>
        <div className="k">
          Lists
          <QuietHelp label="Lists" title="Lists">
            Each list is a set of choices. Add one row per option; remove a row
            to take it off future plans and offers.
          </QuietHelp>
        </div>
        <div className="v">
          {optionLists.map((list) => {
            const listRows = rows[list.key];
            const listError = listErrors[list.key];
            return (
              <div className="field opt-field" key={list.key}>
                <span>
                  {list.label}
                  <QuietHelp label={list.label} title={list.label}>
                    {list.hint}
                  </QuietHelp>
                </span>
                <div className="opt-list">
                  {listRows.map((row, index) => {
                    const parsed =
                      list.key === 'validity_presets' &&
                      /^[1-9]\d*$/.test(row.value.trim()) &&
                      Number.isSafeInteger(Number(row.value.trim()))
                        ? Number(row.value.trim())
                        : null;
                    return (
                      <div className="opt-row" key={row.id}>
                        <input
                          value={row.value}
                          inputMode={list.inputMode}
                          maxLength={list.maxLength}
                          placeholder={list.placeholder}
                          aria-label={`${list.label} ${index + 1}`}
                          aria-invalid={listError ? true : undefined}
                          onChange={(event) =>
                            updateRows(list.key, (current) =>
                              current.map((entry, at) =>
                                at === index
                                  ? { ...entry, value: event.target.value }
                                  : entry,
                              ),
                            )
                          }
                        />
                        {parsed !== null ? (
                          <span className="opt-preview">
                            {formatDuration(parsed)}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          className="lnk"
                          aria-label={`Remove ${list.label} ${index + 1}`}
                          onClick={() =>
                            updateRows(list.key, (current) =>
                              current.filter((entry) => entry.id !== row.id),
                            )
                          }
                        >
                          Remove
                        </button>
                      </div>
                    );
                  })}
                  {listRows.length === 0 ? (
                    <div className="opt-empty">{list.empty}</div>
                  ) : null}
                </div>
                {listError ? (
                  <div className="opt-error" role="alert">
                    {listError}
                  </div>
                ) : null}
                <div className="acts">
                  <button
                    type="button"
                    className="lnk"
                    onClick={() =>
                      updateRows(list.key, (current) => [
                        ...current,
                        { id: `option-row-${optionRowSeq++}`, value: '' },
                      ])
                    }
                  >
                    {list.addLabel}
                  </button>
                </div>
              </div>
            );
          })}
          <div className="acts">
            <button
              type="submit"
              className="btn"
              disabled={busy}
              aria-busy={busy || undefined}
            >
              Save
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
  const archived = project.status === 'archived';
  const load = useCallback(async () => {
    const [connections, items, services] = await Promise.all([
      api.listConnections(project.id),
      api.listItems(project.id),
      api.listServices(project.id),
    ]);
    return { connections, items, services };
  }, [project.id]);
  const remote = useRemote(load);
  const [replace, setReplace] = useState(false);
  const [remove, setRemove] = useState(false);
  const [addService, setAddService] = useState(false);
  const [editService, setEditService] = useState<ProjectServiceView | null>(
    null,
  );
  const [removeService, setRemoveService] = useState<ProjectServiceView | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [serviceBusy, setServiceBusy] = useState(false);
  const [serviceError, setServiceError] = useState<unknown>(null);
  const [serviceNotice, setServiceNotice] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testChecks, setTestChecks] = useState<EndpointTestCheck[] | null>(
    null,
  );
  const [testFailure, setTestFailure] = useState<string | null>(null);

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
  const services: ProjectServiceView[] = remote.data!.services;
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
    setTestChecks(null);
    setTestFailure(null);
    try {
      const result = await api.testCreatorEndpoint(project.id, connection.id);
      setTestChecks(result.checks);
    } catch (failure) {
      setTestFailure(
        failure instanceof ApiError
          ? `Failed · ${failure.status} · ${failure.message}`
          : 'Failed · the platform did not answer',
      );
    } finally {
      setTesting(false);
    }
  }

  function checkLabel(check: EndpointTestCheck): string {
    const name =
      check.kind === 'availability'
        ? 'Availability'
        : check.mode === 'sandbox'
          ? 'Sandbox checkout URL'
          : 'Live checkout URL';
    const mode =
      check.kind === 'availability' && check.mode ? ` · ${check.mode}` : '';
    const state = check.passed
      ? check.kind === 'checkout' &&
        check.status !== undefined &&
        check.status >= 400
        ? 'Reachable'
        : 'Passed'
      : 'Failed';
    return `${name}${mode} · ${state}`;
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

  function openServiceSheet(service?: ProjectServiceView) {
    if (!connection) {
      setServiceNotice(
        service
          ? 'Set the Creator endpoint URL first, then edit this service.'
          : 'Set the Creator endpoint URL first, then add a service.',
      );
      return;
    }
    setServiceNotice(null);
    if (service) setEditService(service);
    else setAddService(true);
  }

  async function removeProjectService() {
    if (!removeService) return;
    setServiceBusy(true);
    setServiceError(null);
    try {
      await api.removeService(project.id, removeService.id);
      remote.reload();
      setRemoveService(null);
    } catch (failure) {
      setServiceError(failure);
    } finally {
      setServiceBusy(false);
    }
  }

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />
      <div className="sect first">
        <div className="k">
          Creator endpoint URL
          <QuietHelp label="Creator endpoint URL" title="Creator endpoint URL">
            {connection
              ? "This is the creator service endpoint URL the platform calls to check offer availability. Every offer in this project uses it. Each offer also picks one service below for the buyer's use link."
              : 'Add the creator service endpoint URL the platform calls to check offer availability. Every offer in this project uses it.'}
          </QuietHelp>
        </div>
        <div className="v">
          {connection ? (
            <>
              {connection.endpoint_url}
              <div className="acts">
                <button
                  type="button"
                  className="lnk"
                  onClick={() => void testEndpoint()}
                  disabled={testing}
                  aria-busy={testing || undefined}
                >
                  Test
                </button>
              </div>
              {testChecks?.map((check, index) =>
                check.passed ? (
                  <DoneNote
                    key={`${check.kind}-${check.mode ?? ''}-${index}`}
                    label={checkLabel(check)}
                    message={check.message}
                    diagnosis={check.diagnosis}
                    serviceMessage={check.serviceMessage}
                  />
                ) : (
                  <ErrorAlert
                    key={`${check.kind}-${check.mode ?? ''}-${index}`}
                    label={checkLabel(check)}
                    message={check.message}
                    diagnosis={check.diagnosis}
                    serviceMessage={check.serviceMessage}
                  />
                ),
              )}
              {testFailure ? <ErrorAlert message={testFailure} /> : null}
            </>
          ) : (
            <>No endpoint yet</>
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
                className="lnk dngr"
                onClick={() => setRemove(true)}
              >
                Remove
              </button>
            ) : null}
          </div>
          <p className="note" data-keep-visible>
            Saving asks your service for availability first and writes nothing
            when it does not answer. Test checks the availability route and each
            checkout URL with the saved endpoint secret and reports what each
            one says. Remove is refused while an offer still names this
            endpoint, and the page says which offer.
          </p>
        </div>
      </div>
      <div className="grouplab">Project services</div>
      <div className="sect">
        <div className="k">
          Services
          <QuietHelp label="Services" title="Services">
            When you create or edit an offer, you pick one of these services and
            the offer uses its current Service URL. Linked offers follow edits
            to the service path.
          </QuietHelp>
        </div>
        <div className="v">
          {services.length > 0 ? (
            <div className="svc-list">
              {services.map((service) => (
                <div className="svc-row" key={service.id}>
                  <span className="n">{service.name}</span>
                  <span className="p">
                    <span className="svc-url">
                      {service.service_url ?? service.path}
                    </span>{' '}
                    <span className="mut">
                      {service.linked_offers}{' '}
                      {service.linked_offers === 1 ? 'offer' : 'offers'}
                    </span>
                  </span>
                  <span className="s">
                    <button
                      type="button"
                      className="lnk"
                      disabled={archived}
                      title={archived ? 'The project is archived.' : undefined}
                      onClick={() => openServiceSheet(service)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="lnk dngr"
                      disabled={archived}
                      title={archived ? 'The project is archived.' : undefined}
                      onClick={() => setRemoveService(service)}
                    >
                      Remove
                    </button>
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="opt-empty">
              No services yet. Add the services offers can pick from.
            </div>
          )}
          <p className="note" data-keep-visible>
            Removal is blocked while offers use a service.
          </p>
          <div className="acts">
            <button
              type="button"
              className="lnk"
              disabled={archived}
              title={archived ? 'The project is archived.' : undefined}
              onClick={() => openServiceSheet()}
            >
              Add service
            </button>
            {archived ? (
              <span className="quiet">The project is archived.</span>
            ) : null}
          </div>
          {serviceNotice ? (
            <div className="opt-error" role="alert">
              {serviceNotice}
            </div>
          ) : null}
        </div>
      </div>
      <div className="grouplab">Integration guide</div>
      <div className="sect">
        <div className="k">
          Public guide
          <QuietHelp label="Public guide" title="Public guide">
            The Creator API base URL, server key auth, endpoint contract, curl
            and paid-notice examples are in the public guide.
          </QuietHelp>
        </div>
        <div className="v">
          <div className="acts">
            <a className="lnk" href="/guide#creator-api-base-url-and-auth">
              Base URL and auth
            </a>
            <a className="lnk" href="/guide#your-service-endpoint-contract">
              Endpoint contract
            </a>
            <a className="lnk" href="/guide#paid-notice">
              Paid notice
            </a>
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

      {replace ? (
        <EndpointSheet
          projectId={project.id}
          connection={connection}
          onClose={() => setReplace(false)}
          onSaved={remote.reload}
        />
      ) : null}
      {remove && connection ? (
        <Sheet
          label="Your service"
          name="Remove endpoint"
          meta={connection.endpoint_url}
          onClose={() => setRemove(false)}
        >
          <div className="confirm">
            <div className="clab">Confirm remove</div>
            <p className="cline">
              Remove {connection.endpoint_url} from {project.name}.
            </p>
            <p className="csub">
              Refused while an offer still names this endpoint. The offer list
              on this page shows what uses it.
            </p>
            <div className="acts">
              <button
                type="button"
                className="lnk dngr"
                onClick={() => void removeEndpoint()}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                Remove endpoint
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
      {addService && connection ? (
        <ServiceSheet
          projectId={project.id}
          endpointUrl={connection.endpoint_url}
          onClose={() => setAddService(false)}
          onSaved={remote.reload}
        />
      ) : null}
      {editService && connection ? (
        <ServiceSheet
          projectId={project.id}
          endpointUrl={connection.endpoint_url}
          service={editService}
          onClose={() => setEditService(null)}
          onSaved={remote.reload}
        />
      ) : null}
      {removeService ? (
        <Sheet
          label="Project services"
          name="Remove service"
          meta={removeService.name}
          onClose={() => setRemoveService(null)}
        >
          <div className="confirm">
            <div className="clab">Confirm remove</div>
            <p className="cline">
              Remove {removeService.name} from {project.name}.
            </p>
            <p className="csub">
              Removal is blocked while non-archived offers use this service.
              Archive those offers first.
            </p>
            <div className="acts">
              <button
                type="button"
                className="lnk dngr"
                onClick={() => void removeProjectService()}
                disabled={serviceBusy}
                aria-busy={serviceBusy || undefined}
              >
                Remove service
              </button>
              <button
                type="button"
                className="lnk"
                onClick={() => setRemoveService(null)}
              >
                Cancel
              </button>
            </div>
          </div>
          <ErrorNote error={serviceError} />
        </Sheet>
      ) : null}
    </>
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
            Issue key
          </button>
        </div>
      </div>
      <div className="cols keyshead">
        <span>Key</span>
        <span>Id</span>
        <span className="r">State</span>
      </div>
      <div className="olist">
        {keys.map((key) => (
          <div className="orow" key={key.id}>
            <span className="n">{shortId(key.id)}</span>
            <span className="p">
              {key.id} · created {formatDate(key.created_at)}
            </span>
            <span className={key.revoked_at ? 's draft' : 's'}>
              {key.revoked_at ? (
                'revoked'
              ) : (
                <>
                  active ·{' '}
                  <button
                    type="button"
                    className="lnk dngr"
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
      <div className="sect">
        <div className="k">
          Where it goes
          <QuietHelp label="Where it goes" title="Where it goes">
            set it in your service; your service sends it to the platform. It is
            not the endpoint secret.
          </QuietHelp>
        </div>
        <div className="v">
          <div className="guide-row">
            <code>HUMMINGBIRD_SERVER_KEY</code>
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
          <div className="note" data-keep-visible>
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
                className="lnk dngr"
                onClick={() => void revokeKey()}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                Revoke key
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
                  Your service sends it as <code>Authorization: Bearer</code> on
                  calls into Hummingbird. It is not the endpoint secret.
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
            <div className="k">
              Scope
              <QuietHelp label="Scope" title="Scope">
                your service · no offer edits
              </QuietHelp>
            </div>
            <div className="v">read entitlements</div>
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
                  Issue key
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
          {paused && !onSale.on_sale ? (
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
  onServicePlanChanged = () => undefined,
}: {
  project: ProjectView;
  view: SetupView;
  navigate: (next: string) => void;
  servicePlan?: ServicePlanView | null;
  onProjectsChanged: () => void;
  onServicePlanChanged?: () => void;
}) {
  if (view === 'index') {
    return <SetupIndex project={project} navigate={navigate} />;
  }
  if (view === 'project') {
    return (
      <ProjectSection
        project={project}
        navigate={navigate}
        servicePlan={servicePlan}
        onProjectsChanged={onProjectsChanged}
        onServicePlanChanged={onServicePlanChanged}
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
    return <YourServiceSection project={project} navigate={navigate} />;
  }
  if (view === 'server-keys') {
    return <ServerKeysSection navigate={navigate} />;
  }
  return <ActivitySection project={project} navigate={navigate} />;
}
