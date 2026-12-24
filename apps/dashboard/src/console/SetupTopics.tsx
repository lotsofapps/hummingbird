import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type SyntheticEvent,
} from 'react';
import type {
  CreatorConnectionView,
  EndpointTestCheck,
  ItemView,
  ModeConfigView,
  OfferOptionsView,
  PaymentPath,
  ProjectMode,
  ProjectServiceView,
  ProjectView,
} from '@hummingbird/contracts';
import { api, ApiError } from '../api';
import { formatDate, formatDuration } from '../format';
import { Icon } from '../icons';
import { useRemote } from '../useRemote';
import { statusLabel } from './consoleView';
import { marketplaceThemeLabel } from './marketplace';
import {
  composeServiceUrl,
  serviceOrigin,
  servicePathProblem,
} from './serviceUrl';
import {
  BackTrail,
  DoneNote,
  ErrorAlert,
  ErrorNote,
  Field,
  LoadingNote,
  QuietHelp,
  RefreshStatus,
} from './ui';

type Navigate = (next: string) => void;

const PROJECT_PARENTS = [
  { label: 'Setup', href: '/setup' },
  { label: 'Project', href: '/setup/project' },
];
const SERVICE_PARENTS = [
  { label: 'Setup', href: '/setup' },
  { label: 'Your service', href: '/setup/your-service' },
];
const SETUP_PARENT = [{ label: 'Setup', href: '/setup' }];

function linkTo(navigate: Navigate, href: string) {
  return (event: {
    metaKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    button: number;
    preventDefault: () => void;
  }) => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    )
      return;
    event.preventDefault();
    navigate(href);
  };
}

function ProjectHead({
  title,
  index,
  navigate,
}: {
  title: string;
  index?: boolean;
  navigate: Navigate;
}) {
  return (
    <div className={`head ${index ? 'band-project' : 'band-project'}`}>
      {index ? (
        <BackTrail
          parents={SETUP_PARENT}
          current="Project"
          navigate={navigate}
        />
      ) : (
        <BackTrail
          parents={PROJECT_PARENTS}
          current={title}
          backTo="/setup/project"
          navigate={navigate}
        />
      )}
      <h2>{index ? 'Project' : title}</h2>
    </div>
  );
}

function ServiceHead({
  title,
  index,
  navigate,
}: {
  title: string;
  index?: boolean;
  navigate: Navigate;
}) {
  return (
    <div className="head band-service">
      {index ? (
        <BackTrail
          parents={SETUP_PARENT}
          current="Your service"
          navigate={navigate}
        />
      ) : (
        <BackTrail
          parents={SERVICE_PARENTS}
          current={title}
          backTo="/setup/your-service"
          navigate={navigate}
        />
      )}
      <h2>{index ? 'Your service' : title}</h2>
    </div>
  );
}

function pathNames(paths: PaymentPath[]): string {
  return paths
    .map((path) =>
      path === 'provider_checkout' ? 'Provider checkout' : 'Direct sale',
    )
    .join(' · ');
}

function modePathsLabel(paths: PaymentPath[]): string {
  return paths.length === 0 ? 'Not chosen' : pathNames(paths);
}

function checkoutUrlProblem(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return 'Enter an HTTPS URL with no credentials.';
  }
  if (url.protocol !== 'https:' || url.username || url.password)
    return 'Enter an HTTPS URL with no credentials.';
  return null;
}

function endpointUrlProblem(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Enter an endpoint URL.';
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return 'Creator endpoint must be HTTPS without credentials.';
  }
  if (url.protocol !== 'https:' || url.username || url.password)
    return 'Creator endpoint must be HTTPS without credentials.';
  return null;
}

const AUTH_NOTE = (
  <>
    Hummingbird sends this secret as <code>Authorization: Bearer</code> when it
    calls your service. Your service checks it. It is not your API token.
  </>
);

/* ---------- Setup / Project index ---------- */

export function ProjectIndexPage({
  project,
  navigate,
}: {
  project: ProjectView;
  navigate: Navigate;
}) {
  const load = useCallback(async () => {
    const [connections, options] = await Promise.all([
      api.listConnections(project.id),
      api.offerOptions(project.id),
    ]);
    return { connections, options };
  }, [project.id]);
  const remote = useRemote(load);

  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        <ProjectHead title="Project" index navigate={navigate} />
        <LoadingNote what="the project" layout="setup" rows={4} />
      </>
    );
  }
  if (remote.error && !remote.data) {
    return (
      <>
        <ProjectHead title="Project" index navigate={navigate} />
        <ErrorNote error={remote.error} label="Could not read the project" />
      </>
    );
  }

  const displayName = remote.data?.connections.display_name ?? null;
  const options = remote.data?.options;
  const optionsSummary = options
    ? `${options.currencies.length} ${
        options.currencies.length === 1 ? 'currency' : 'currencies'
      } · ${options.quota_units.length} ${
        options.quota_units.length === 1 ? 'unit' : 'units'
      } · ${options.validity_presets.length} ${
        options.validity_presets.length === 1
          ? 'validity preset'
          : 'validity presets'
      } · ${options.operation_names.length} ${
        options.operation_names.length === 1
          ? 'operation name'
          : 'operation names'
      }`
    : 'Reading offer options…';
  const sandboxPaths = modePathsLabel(project.config.sandbox.payment_paths);
  const livePaths = modePathsLabel(project.config.live.payment_paths);

  return (
    <>
      <ProjectHead title="Project" index navigate={navigate} />
      <RefreshStatus loading={remote.loading} error={remote.error} />
      <div className="cols setuphead">
        <span>Topic</span>
        <span className="c-sum">Summary</span>
      </div>
      <div className="slist">
        <a
          className="srow"
          href="/setup/project/name"
          onClick={linkTo(navigate, '/setup/project/name')}
        >
          <span className="n">
            <Icon name="name" size={16} />
            Name
          </span>
          <span className="d">
            {project.name} · buyers see {displayName ?? 'Not set'}
          </span>
        </a>
        <a
          className="srow"
          href="/setup/project/payment"
          onClick={linkTo(navigate, '/setup/project/payment')}
        >
          <span className="n">
            <Icon name="payment" size={16} />
            Payment
          </span>
          <span className="d">
            Sandbox: {sandboxPaths} · Live: {livePaths}
          </span>
        </a>
        <a
          className="srow"
          href="/setup/project/offer-options"
          onClick={linkTo(navigate, '/setup/project/offer-options')}
        >
          <span className="n">
            <Icon name="options" size={16} />
            Offer options
          </span>
          <span className="d">{optionsSummary}</span>
        </a>
        <a
          className="srow"
          href="/setup/project/marketplace"
          onClick={linkTo(navigate, '/setup/project/marketplace')}
        >
          <span className="n">
            <Icon name="project" size={16} />
            Marketplace
          </span>
          <span className="d">
            {marketplaceThemeLabel(project.theme)} · {project.accent}
          </span>
        </a>
        <a
          className="srow"
          href="/setup/project/archive"
          onClick={linkTo(navigate, '/setup/project/archive')}
        >
          <span className="n">
            <Icon name="archive" size={16} />
            Archive
          </span>
          <span className="d">{statusLabel(project.status)}</span>
        </a>
      </div>
    </>
  );
}

/* ---------- Setup / Project / Name ---------- */

export function ProjectNamePage({
  project,
  navigate,
  onProjectUpdated,
}: {
  project: ProjectView;
  navigate: Navigate;
  onProjectUpdated: (project: ProjectView) => void;
}) {
  const load = useCallback(
    async () => api.listConnections(project.id),
    [project.id],
  );
  const remote = useRemote(load);
  const [name, setName] = useState(project.name);
  const [displayOverride, setDisplayOverride] = useState<
    string | null | undefined
  >(undefined);
  const [editing, setEditing] = useState<'name' | 'buyer' | null>(null);
  const [value, setValue] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [saved, setSaved] = useState<'name' | 'buyer' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const nameInputId = useId();
  const nameErrorId = useId();
  const buyerInputId = useId();

  const displayName =
    displayOverride === undefined
      ? (remote.data?.display_name ?? null)
      : displayOverride;

  function start(kind: 'name' | 'buyer') {
    setEditing(kind);
    setValue(kind === 'name' ? name : (displayName ?? ''));
    setFieldError(null);
    setError(null);
    setSaved(null);
  }

  async function saveName(event: SyntheticEvent) {
    event.preventDefault();
    if (busy || !editing) return;
    const trimmed = value.trim();
    if (editing === 'name' && !trimmed) {
      setFieldError('Enter a name.');
      return;
    }
    setFieldError(null);
    setBusy(true);
    setError(null);
    try {
      if (editing === 'name') {
        const updated = await api.renameProject(project.id, { name: trimmed });
        setName(trimmed);
        onProjectUpdated({ ...updated, name: trimmed });
      } else {
        const next = trimmed || null;
        await api.saveProfile(next);
        setDisplayOverride(next);
      }
      setSaved(editing);
      setEditing(null);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const header = <ProjectHead title="Name" navigate={navigate} />;
  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        {header}
        <LoadingNote what="the project" layout="sections" rows={2} />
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

  const editingName = editing === 'name';
  const editingBuyer = editing === 'buyer';
  const nameRow = editingName ? (
    <form
      className="sect first"
      noValidate
      onSubmit={(event) => void saveName(event)}
    >
      <div className="k">
        Name
        <QuietHelp label="Name" title="Name">
          only you see this
        </QuietHelp>
      </div>
      <div className="v">
        <div className="field">
          <span>
            <label htmlFor={nameInputId}>Project name</label>
          </span>
          <input
            id={nameInputId}
            value={value}
            maxLength={200}
            autoFocus
            autoComplete="off"
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? nameErrorId : undefined}
            onChange={(event) => {
              setValue(event.target.value);
              setFieldError(null);
            }}
          />
          {fieldError ? (
            <div className="note err" id={nameErrorId} role="alert">
              {fieldError}
            </div>
          ) : null}
        </div>
        <div className="acts">
          <button
            type="submit"
            className="lnk"
            disabled={busy}
            aria-busy={busy || undefined}
          >
            Save name
          </button>
          <button
            type="button"
            className="lnk quiet"
            onClick={() => setEditing(null)}
          >
            Cancel
          </button>
        </div>
        <ErrorNote error={error} />
      </div>
    </form>
  ) : (
    <div className="sect first">
      <div className="k">
        Name
        <QuietHelp label="Name" title="Name">
          only you see this
        </QuietHelp>
      </div>
      <div className="v">
        <div className="projval">{name}</div>
        {saved === 'name' ? <div className="note">Saved.</div> : null}
        <div className="acts">
          <button type="button" className="lnk" onClick={() => start('name')}>
            Rename
          </button>
        </div>
      </div>
    </div>
  );
  const buyerRow = editingBuyer ? (
    <form
      className="sect"
      noValidate
      onSubmit={(event) => void saveName(event)}
    >
      <div className="k">
        Buyer-facing name
        <QuietHelp label="Buyer-facing name" title="Buyer-facing name">
          shown on the buy page
        </QuietHelp>
      </div>
      <div className="v">
        <div className="field">
          <span>
            <label htmlFor={buyerInputId}>Buyer-facing name</label>
          </span>
          <input
            id={buyerInputId}
            value={value}
            maxLength={120}
            autoFocus
            autoComplete="off"
            onChange={(event) => setValue(event.target.value)}
          />
        </div>
        <div className="acts">
          <button
            type="submit"
            className="lnk"
            disabled={busy}
            aria-busy={busy || undefined}
          >
            Save name
          </button>
          <button
            type="button"
            className="lnk quiet"
            onClick={() => setEditing(null)}
          >
            Cancel
          </button>
        </div>
        <ErrorNote error={error} />
      </div>
    </form>
  ) : (
    <div className="sect">
      <div className="k">
        Buyer-facing name
        <QuietHelp label="Buyer-facing name" title="Buyer-facing name">
          shown on the buy page
        </QuietHelp>
      </div>
      <div className="v">
        <div className="projval">{displayName ?? 'Not set'}</div>
        {saved === 'buyer' ? <div className="note">Saved.</div> : null}
        <div className="acts">
          <button type="button" className="lnk" onClick={() => start('buyer')}>
            {displayName ? 'Change name' : 'Add name'}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />
      {nameRow}
      {buyerRow}
    </>
  );
}

/* ---------- Setup / Project / Payment ---------- */

export function ProjectPaymentPage({
  project,
  navigate,
  onProjectUpdated,
}: {
  project: ProjectView;
  navigate: Navigate;
  onProjectUpdated: (project: ProjectView) => void;
}) {
  const archived = project.status === 'archived';
  const [configs, setConfigs] = useState<
    Partial<Record<ProjectMode, ModeConfigView>>
  >({});
  const [editingMode, setEditingMode] = useState<ProjectMode | null>(null);
  const [providerCheckout, setProviderCheckout] = useState(false);
  const [directSale, setDirectSale] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [savedMode, setSavedMode] = useState<ProjectMode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function configFor(mode: ProjectMode): ModeConfigView {
    return configs[mode] ?? project.config[mode];
  }

  const chosen = (['provider_checkout', 'direct_sale'] as const).filter(
    (path) =>
      (['sandbox', 'live'] as const).some((mode) =>
        configFor(mode).payment_paths.includes(path),
      ),
  );

  function startEdit(mode: ProjectMode) {
    const config = configFor(mode);
    setEditingMode(mode);
    setProviderCheckout(config.payment_paths.includes('provider_checkout'));
    setDirectSale(config.payment_paths.includes('direct_sale'));
    setCheckoutUrl(config.checkout_url ?? '');
    setFieldError(null);
    setError(null);
    setSavedMode(null);
  }

  async function saveConfig(event: SyntheticEvent) {
    event.preventDefault();
    if (busy || !editingMode) return;
    if (providerCheckout) {
      const problem = checkoutUrlProblem(checkoutUrl);
      if (problem) {
        setFieldError(problem);
        return;
      }
    }
    setFieldError(null);
    const mode = editingMode;
    const config = configFor(mode);
    const paymentPaths: PaymentPath[] = [];
    if (providerCheckout) paymentPaths.push('provider_checkout');
    if (directSale) paymentPaths.push('direct_sale');
    const nextConfig: ModeConfigView = {
      service_url: config.service_url,
      payment_paths: paymentPaths,
      checkout_url: providerCheckout ? checkoutUrl.trim() || null : null,
      params: config.params,
    };
    setBusy(true);
    setError(null);
    try {
      await api.saveProjectConfig(project.id, mode, nextConfig);
      setConfigs((current) => ({ ...current, [mode]: nextConfig }));
      setSavedMode(mode);
      setEditingMode(null);
      onProjectUpdated({
        ...project,
        config: { ...project.config, [mode]: nextConfig },
        updated_at: new Date().toISOString(),
      });
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ProjectHead title="Payment" navigate={navigate} />
      <div className="sect first">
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
          {chosen.length === 0 ? 'Not chosen' : <b>{pathNames(chosen)}</b>}
        </div>
      </div>
      {(['sandbox', 'live'] as const).map((mode) => {
        const config = configFor(mode);
        const providerOn = config.payment_paths.includes('provider_checkout');
        const label = mode === 'sandbox' ? 'Sandbox' : 'Live';
        const editing = editingMode === mode;
        const urlId = `pay-${mode}-url`;
        const urlErrorId = `pay-${mode}-url-err`;
        if (editing) {
          return (
            <form
              className="sect"
              data-mode-config={mode}
              key={mode}
              noValidate
              onSubmit={(event) => void saveConfig(event)}
            >
              <div className="k">
                {label}
                <QuietHelp label={label} title={label}>
                  The platform sends the active mode automatically in the
                  X-Hummingbird-Mode header and mode field, and that mode&apos;s
                  params in the X-Hummingbird-Params header and params field.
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
                      onChange={(event) => {
                        setProviderCheckout(event.target.checked);
                        setFieldError(null);
                      }}
                    />
                    <span>
                      <b>Provider checkout.</b>
                      <QuietHelp
                        label="Provider checkout"
                        title="Provider checkout"
                      >
                        Buyers pay on your checkout page. Needs a checkout URL.
                      </QuietHelp>
                    </span>
                  </label>
                  {providerCheckout ? (
                    <div className="field urlfield">
                      <span>
                        <label htmlFor={urlId}>Checkout URL</label>
                        <QuietHelp label="Checkout URL" title="Checkout URL">
                          HTTPS URL, no credentials. Buy sends buyers to this
                          page.
                        </QuietHelp>
                      </span>
                      <input
                        id={urlId}
                        type="url"
                        value={checkoutUrl}
                        inputMode="url"
                        autoFocus
                        autoComplete="off"
                        placeholder="https://pay.example/checkout"
                        aria-invalid={fieldError ? true : undefined}
                        aria-describedby={fieldError ? urlErrorId : undefined}
                        onChange={(event) => {
                          setCheckoutUrl(event.target.value);
                          setFieldError(null);
                        }}
                      />
                      {fieldError ? (
                        <div className="note err" id={urlErrorId} role="alert">
                          {fieldError}
                        </div>
                      ) : null}
                    </div>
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
                        Buyers pay you directly and get a claim code. Needs
                        nothing.
                      </QuietHelp>
                    </span>
                  </label>
                </div>
                <div className="acts">
                  <button
                    type="submit"
                    className="lnk"
                    disabled={busy}
                    aria-busy={busy || undefined}
                  >
                    Save {mode} config
                  </button>
                  <button
                    type="button"
                    className="lnk quiet"
                    onClick={() => setEditingMode(null)}
                  >
                    Cancel
                  </button>
                </div>
                <ErrorNote error={error} />
              </div>
            </form>
          );
        }
        return (
          <div className="sect" data-mode-config={mode} key={mode}>
            <div className="k">{label}</div>
            <div className="v">
              <div>Payment paths: {modePathsLabel(config.payment_paths)}</div>
              {providerOn ? (
                <div>Checkout URL: {config.checkout_url ?? 'Not set'}</div>
              ) : null}
              {savedMode === mode ? <div className="note">Saved.</div> : null}
              <div className="acts">
                <button
                  type="button"
                  className="lnk"
                  disabled={archived}
                  title={archived ? 'The project is archived.' : undefined}
                  onClick={() => startEdit(mode)}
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
    </>
  );
}

/* ---------- Setup / Project / Offer options ---------- */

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
  descriptor: string;
}[] = [
  {
    key: 'currencies',
    label: 'Currencies',
    hint: 'three uppercase letters per row, like USD',
    placeholder: 'USD',
    addLabel: 'Add currency',
    empty: 'No currencies yet. Add one to let plans and offers use it.',
    maxLength: 3,
    descriptor: 'three-letter code',
  },
  {
    key: 'quota_units',
    label: 'Units',
    hint: 'the unit buyers see',
    placeholder: 'credits',
    addLabel: 'Add unit',
    empty: 'No units yet. Add one to let plans and offers use it.',
    maxLength: 64,
    descriptor: 'unit',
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
    descriptor: 'access length',
  },
  {
    key: 'operation_names',
    label: 'Operation names',
    hint: 'optional; each cost comes from the plan',
    placeholder: 'generate',
    addLabel: 'Add operation name',
    empty: 'No operation names yet. Add one if metered work uses it.',
    maxLength: 64,
    descriptor: 'operation',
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

function OfferOptionsBody({
  projectId,
  options,
  archived,
}: {
  projectId: string;
  options: OfferOptionsView;
  archived: boolean;
}) {
  const [read, setRead] = useState<OfferOptionsView>(options);
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState<Record<OptionListKey, OptionRow[]>>(() => ({
    currencies: optionRows(read.currencies),
    quota_units: optionRows(read.quota_units),
    validity_presets: optionRows(read.validity_presets.map(String)),
    operation_names: optionRows(read.operation_names),
  }));
  const [listErrors, setListErrors] = useState<
    Partial<Record<OptionListKey, string | null>>
  >({});
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function startEdit() {
    setRows({
      currencies: optionRows(read.currencies),
      quota_units: optionRows(read.quota_units),
      validity_presets: optionRows(read.validity_presets.map(String)),
      operation_names: optionRows(read.operation_names),
    });
    setListErrors({});
    setError(null);
    setSaved(false);
    setEditing(true);
  }

  function updateRows(
    key: OptionListKey,
    update: (current: OptionRow[]) => OptionRow[],
  ) {
    setRows((current) => ({ ...current, [key]: update(current[key]) }));
    setListErrors((current) => ({ ...current, [key]: null }));
  }

  async function save(event: SyntheticEvent) {
    event.preventDefault();
    const found: Partial<Record<OptionListKey, string | null>> = {};
    for (const list of optionLists)
      found[list.key] = optionListProblem(list.key, rows[list.key]);
    setListErrors(found);
    if (Object.values(found).some(Boolean)) return;
    const next: OfferOptionsView = {
      currencies: rows.currencies.map((row) => row.value.trim()),
      quota_units: rows.quota_units.map((row) => row.value.trim()),
      validity_presets: rows.validity_presets.map((row) =>
        Number(row.value.trim()),
      ),
      operation_names: rows.operation_names.map((row) => row.value.trim()),
      updated_at: new Date().toISOString(),
    };
    setBusy(true);
    setError(null);
    try {
      await api.saveOfferOptions(projectId, {
        currencies: next.currencies,
        quota_units: next.quota_units,
        validity_presets: next.validity_presets,
        operation_names: next.operation_names,
      });
      setRead(next);
      setEditing(false);
      setSaved(true);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  function readValues(
    key: OptionListKey,
  ): { label: string; descriptor: string }[] {
    if (key === 'currencies')
      return read.currencies.map((value) => ({
        label: value,
        descriptor: 'three-letter code',
      }));
    if (key === 'quota_units')
      return read.quota_units.map((value) => ({
        label: value,
        descriptor: 'unit',
      }));
    if (key === 'validity_presets')
      return read.validity_presets.map((value) => ({
        label: formatDuration(value),
        descriptor: 'access length',
      }));
    return read.operation_names.map((value) => ({
      label: value,
      descriptor: 'operation',
    }));
  }

  return (
    <>
      <div className="grouplab">
        <span>
          Lists
          <QuietHelp label="Lists" title="Lists">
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
      {editing ? (
        <form onSubmit={(event) => void save(event)}>
          {optionLists.map((list, index) => {
            const listRows = rows[list.key];
            const listError = listErrors[list.key];
            return (
              <div
                className={`sect${index === 0 ? ' first' : ''}`}
                key={list.key}
              >
                <div className="k">
                  {list.label}
                  <QuietHelp label={list.label} title={list.label}>
                    {list.hint}
                  </QuietHelp>
                </div>
                <div className="v">
                  <>
                    <div className="opt-list">
                      {listRows.map((row, rowIndex) => {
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
                              aria-label={`${list.label} ${rowIndex + 1}`}
                              aria-invalid={listError ? true : undefined}
                              onChange={(event) =>
                                updateRows(list.key, (current) =>
                                  current.map((entry, at) =>
                                    at === rowIndex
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
                              aria-label={`Remove ${list.label} ${rowIndex + 1}`}
                              onClick={() =>
                                updateRows(list.key, (current) =>
                                  current.filter(
                                    (entry) => entry.id !== row.id,
                                  ),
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
                            {
                              id: `option-row-${optionRowSeq++}`,
                              value: '',
                            },
                          ])
                        }
                      >
                        {list.addLabel}
                      </button>
                    </div>
                  </>
                </div>
              </div>
            );
          })}
          <div className="listacts">
            <button
              type="submit"
              className="lnk"
              disabled={busy}
              aria-busy={busy || undefined}
            >
              Save offer options
            </button>
            <button
              type="button"
              className="lnk quiet"
              onClick={() => setEditing(false)}
            >
              Cancel
            </button>
          </div>
          <ErrorNote error={error} />
        </form>
      ) : (
        <>
          {optionLists.map((list, index) => {
            const values = readValues(list.key);
            return (
              <div
                className={`sect${index === 0 ? ' first' : ''}`}
                key={list.key}
              >
                <div className="k">{list.label}</div>
                <div className="v">
                  {values.length > 0 ? (
                    <div className="olist">
                      {values.map((value, at) => (
                        <div className="orow" key={`${value.label}-${at}`}>
                          <span className="n">{value.label}</span>
                          <span className="p">{value.descriptor}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="opt-empty">{list.empty}</div>
                  )}
                </div>
              </div>
            );
          })}
          <div className="sect">
            <div className="k">Edit</div>
            <div className="v">
              {saved ? <div className="note">Saved.</div> : null}
              <div className="acts">
                <button
                  type="button"
                  className="lnk"
                  disabled={archived}
                  title={archived ? 'The project is archived.' : undefined}
                  onClick={startEdit}
                >
                  Edit offer options
                </button>
                {archived ? (
                  <span className="quiet">The project is archived.</span>
                ) : null}
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}

export function ProjectOfferOptionsPage({
  project,
  navigate,
}: {
  project: ProjectView;
  navigate: Navigate;
}) {
  const load = useCallback(
    async () => api.offerOptions(project.id),
    [project.id],
  );
  const remote = useRemote(load);

  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        <ProjectHead title="Offer options" navigate={navigate} />
        <LoadingNote what="offer options" layout="sections" rows={4} />
      </>
    );
  }
  if (remote.error && !remote.data) {
    return (
      <>
        <ProjectHead title="Offer options" navigate={navigate} />
        <ErrorNote error={remote.error} label="Could not read offer options" />
      </>
    );
  }

  return (
    <>
      <ProjectHead title="Offer options" navigate={navigate} />
      <RefreshStatus loading={remote.loading} error={remote.error} />
      {remote.data ? (
        <OfferOptionsBody
          projectId={project.id}
          options={remote.data}
          archived={project.status === 'archived'}
        />
      ) : null}
    </>
  );
}

/* ---------- Setup / Project / Archive ---------- */

export function ProjectArchivePage({
  project,
  navigate,
  onProjectUpdated,
}: {
  project: ProjectView;
  navigate: Navigate;
  onProjectUpdated: (project: ProjectView) => void;
}) {
  const [archived, setArchived] = useState(project.status === 'archived');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function archive() {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.archiveProject(project.id);
      setArchived(true);
      setConfirm(false);
      onProjectUpdated({ ...project, ...updated, status: 'archived' });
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
      const updated = await api.unarchiveProject(project.id);
      setArchived(false);
      setConfirm(false);
      onProjectUpdated({ ...project, ...updated, status: 'sandbox' });
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ProjectHead title="Archive" navigate={navigate} />
      {archived ? (
        <div className="danger">
          <div className="dhead">Unarchive project</div>
          <p>
            This project is archived. Unarchiving returns it to Sandbox, where
            you can create, edit and publish offers. It will not sell until you
            go live again.
          </p>
          <div className="acts">
            {confirm ? (
              <>
                <span className="confirmq">
                  Unarchiving {project.name} returns it to Sandbox. It will not
                  sell until you go live again.
                </span>
                <button
                  type="button"
                  className="lnk dngr"
                  disabled={busy}
                  aria-busy={busy || undefined}
                  onClick={() => void unarchive()}
                >
                  Unarchive {project.name}
                </button>
                <button
                  type="button"
                  className="lnk quiet"
                  disabled={busy}
                  onClick={() => setConfirm(false)}
                >
                  Keep archived
                </button>
              </>
            ) : (
              <button
                type="button"
                className="lnk dngr"
                onClick={() => {
                  setError(null);
                  setConfirm(true);
                }}
              >
                Unarchive project
              </button>
            )}
          </div>
          <ErrorNote error={error} />
        </div>
      ) : (
        <div className="danger">
          <div className="dhead">Archive project</div>
          <p>
            This stops selling the service. Buyers can no longer open the
            project or its offers.
          </p>
          <div className="acts">
            {confirm ? (
              <>
                <span className="confirmq">
                  Archiving {project.name} stops selling its offers. You can
                  unarchive it later from this page.
                </span>
                <button
                  type="button"
                  className="lnk dngr"
                  disabled={busy}
                  aria-busy={busy || undefined}
                  onClick={() => void archive()}
                >
                  Archive {project.name}
                </button>
                <button
                  type="button"
                  className="lnk quiet"
                  disabled={busy}
                  onClick={() => setConfirm(false)}
                >
                  Keep project
                </button>
              </>
            ) : (
              <button
                type="button"
                className="lnk dngr"
                onClick={() => {
                  setError(null);
                  setConfirm(true);
                }}
              >
                Archive project
              </button>
            )}
          </div>
          <ErrorNote error={error} />
        </div>
      )}
    </>
  );
}

/* ---------- Setup / Your service index ---------- */

export function YourServiceIndexPage({
  project,
  navigate,
}: {
  project: ProjectView;
  navigate: Navigate;
}) {
  const load = useCallback(async () => {
    const [connections, items, services] = await Promise.all([
      api.listConnections(project.id),
      api.listItems(project.id),
      api.listServices(project.id),
    ]);
    return { connections, items, services };
  }, [project.id]);
  const remote = useRemote(load);

  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        <ServiceHead title="Your service" index navigate={navigate} />
        <LoadingNote what="your service" layout="setup" rows={3} />
      </>
    );
  }
  if (remote.error && !remote.data) {
    return (
      <>
        <ServiceHead title="Your service" index navigate={navigate} />
        <ErrorNote error={remote.error} label="Could not read your service" />
      </>
    );
  }

  const connection = remote.data?.connections.creator_connections[0];
  const items: ItemView[] = remote.data?.items ?? [];
  const services = remote.data?.services ?? [];
  const usedBy = connection
    ? items.filter(
        (item) =>
          item.creator_connection_id === connection.id ||
          item.endpoint_url === connection.endpoint_url,
      ).length
    : 0;
  const linkedOffers = services.reduce(
    (total, service) => total + service.linked_offers,
    0,
  );
  const endpointSummary = connection
    ? `${connection.endpoint_url} · ${usedBy} ${
        usedBy === 1 ? 'offer uses' : 'offers use'
      } it`
    : 'No endpoint yet';
  const servicesSummary =
    services.length === 0
      ? 'No services yet'
      : `${services.length} ${
          services.length === 1 ? 'service' : 'services'
        } · ${linkedOffers} linked ${linkedOffers === 1 ? 'offer' : 'offers'}`;

  return (
    <>
      <ServiceHead title="Your service" index navigate={navigate} />
      <RefreshStatus loading={remote.loading} error={remote.error} />
      <div className="cols setuphead">
        <span>Topic</span>
        <span className="c-sum">Summary</span>
      </div>
      <div className="slist">
        <a
          className="srow"
          href="/setup/your-service/endpoint"
          onClick={linkTo(navigate, '/setup/your-service/endpoint')}
        >
          <span className="n">
            <Icon name="endpoint" size={16} />
            Endpoint
          </span>
          <span className="d">{endpointSummary}</span>
        </a>
        <a
          className="srow"
          href="/setup/your-service/services"
          onClick={linkTo(navigate, '/setup/your-service/services')}
        >
          <span className="n">
            <Icon name="service" size={16} />
            Services
          </span>
          <span className="d">{servicesSummary}</span>
        </a>
        <a
          className="srow"
          href="/setup/your-service/guide"
          onClick={linkTo(navigate, '/setup/your-service/guide')}
        >
          <span className="n">
            <Icon name="guide" size={16} />
            Guide
          </span>
          <span className="d">
            Base URL and auth, endpoint contract, paid notice
          </span>
        </a>
      </div>
    </>
  );
}

/* ---------- Setup / Your service / Endpoint ---------- */

export function YourServiceEndpointPage({
  project,
  navigate,
}: {
  project: ProjectView;
  navigate: Navigate;
}) {
  const archived = project.status === 'archived';
  const load = useCallback(async () => {
    const [connections, items] = await Promise.all([
      api.listConnections(project.id),
      api.listItems(project.id),
    ]);
    return { connections, items };
  }, [project.id]);
  const remote = useRemote(load);
  const [override, setOverride] = useState<
    CreatorConnectionView | null | undefined
  >(undefined);
  const [editing, setEditing] = useState<'replace' | 'add' | null>(null);
  const [confirm, setConfirm] = useState<'remove' | 'regenerate' | null>(null);
  const [url, setUrl] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [removeError, setRemoveError] = useState<unknown>(null);
  const [regenBusy, setRegenBusy] = useState(false);
  const [secretError, setSecretError] = useState<unknown>(null);
  const [testing, setTesting] = useState(false);
  const [testChecks, setTestChecks] = useState<EndpointTestCheck[] | null>(
    null,
  );
  const [testFailure, setTestFailure] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const urlInputId = useId();
  const urlErrorId = useId();

  const header = <ServiceHead title="Endpoint" navigate={navigate} />;
  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        {header}
        <LoadingNote what="your service" layout="sections" rows={4} />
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

  const serverConnection = remote.data?.connections.creator_connections[0];
  const connection =
    override === undefined ? serverConnection : (override ?? undefined);
  const items: ItemView[] = remote.data?.items ?? [];
  const usedBy = connection
    ? items.filter(
        (item) =>
          item.creator_connection_id === connection.id ||
          item.endpoint_url === connection.endpoint_url,
      )
    : [];

  async function testEndpoint() {
    if (!connection || testing) return;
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
    const state = check.passed ? 'Passed' : 'Failed';
    return `${name}${mode} · ${state}`;
  }

  function startAdd() {
    setEditing('add');
    setConfirm(null);
    setUrl('');
    setFieldError(null);
    setError(null);
    setSaved(false);
  }

  function startReplace() {
    if (!connection) return;
    setEditing('replace');
    setConfirm(null);
    setUrl(connection.endpoint_url);
    setFieldError(null);
    setError(null);
    setSaved(false);
  }

  async function saveEndpoint(event: SyntheticEvent) {
    event.preventDefault();
    if (busy || !editing) return;
    const problem = endpointUrlProblem(url);
    if (problem) {
      setFieldError(problem);
      return;
    }
    setFieldError(null);
    const value = url.trim();
    setBusy(true);
    setError(null);
    try {
      const savedResponse = await api.saveCreatorEndpoint({
        ...(editing === 'replace' && connection ? { id: connection.id } : {}),
        projectId: project.id,
        endpointUrl: value,
      });
      const now = new Date().toISOString();
      if (editing === 'replace' && connection) {
        setOverride({
          ...connection,
          endpoint_url: value,
          updated_at: now,
        });
      } else {
        setOverride({
          id: savedResponse.connection_id,
          project_id: project.id,
          endpoint_url: value,
          created_at: now,
          updated_at: now,
        });
        if ('service_secret' in savedResponse) {
          setSecret(savedResponse.service_secret);
          setCopied(false);
        }
      }
      setEditing(null);
      setSaved(true);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function removeEndpoint() {
    if (!connection || busy) return;
    setBusy(true);
    setRemoveError(null);
    try {
      await api.removeCreatorEndpoint(project.id, connection.id);
      setOverride(null);
      setConfirm(null);
      setSaved(false);
      setSecret(null);
      setTestChecks(null);
      setTestFailure(null);
    } catch (failure) {
      setConfirm(null);
      setRemoveError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function regenerateSecret() {
    if (!connection || regenBusy) return;
    setRegenBusy(true);
    setSecretError(null);
    try {
      const rotated = await api.regenerateCreatorServiceSecret(
        project.id,
        connection.id,
      );
      setSecret(rotated.service_secret);
      setCopied(false);
      setOverride({
        ...connection,
        updated_at: new Date().toISOString(),
      });
      setConfirm(null);
    } catch (failure) {
      setSecretError(failure);
    } finally {
      setRegenBusy(false);
    }
  }

  const urlHelp = connection
    ? "This is the creator service endpoint URL the platform calls to check offer availability. Every offer in this project uses it. Each offer also picks one service for the buyer's use link."
    : 'Add the creator service endpoint URL the platform calls to check offer availability. Every offer in this project uses it.';

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />
      {editing ? (
        <form
          className="sect first"
          noValidate
          onSubmit={(event) => void saveEndpoint(event)}
        >
          <div className="k">
            Creator endpoint URL
            <QuietHelp
              label="Creator endpoint URL"
              title="Creator endpoint URL"
            >
              {urlHelp}
            </QuietHelp>
          </div>
          <div className="v">
            <div className="field urlfield">
              <span>
                <label htmlFor={urlInputId}>URL</label>
              </span>
              <input
                id={urlInputId}
                value={url}
                inputMode="url"
                type="url"
                maxLength={2000}
                autoFocus
                autoComplete="off"
                placeholder="https://northline.dev/meta"
                aria-invalid={fieldError ? true : undefined}
                aria-describedby={fieldError ? urlErrorId : undefined}
                onChange={(event) => {
                  setUrl(event.target.value);
                  setFieldError(null);
                }}
              />
              {fieldError ? (
                <div className="note err" id={urlErrorId} role="alert">
                  {fieldError}
                </div>
              ) : null}
            </div>
            <div className="field">
              <span>
                Service secret
                <QuietHelp label="Service secret" title="Service secret">
                  {AUTH_NOTE}
                </QuietHelp>
              </span>
              <div className="mut">
                {editing === 'replace'
                  ? 'Secret stored — write-only'
                  : 'Generated by Hummingbird · stored write-only'}
              </div>
            </div>
            <div className="note">
              {editing === 'replace'
                ? 'Saving a new URL keeps the stored service secret.'
                : 'Generate creates the endpoint and its service secret. The secret is shown once. Copy it now — it will not be shown again.'}
            </div>
            <div className="acts">
              <button
                type="submit"
                className="lnk"
                disabled={busy}
                aria-busy={busy || undefined}
              >
                {editing === 'replace' ? 'Save endpoint' : 'Generate'}
              </button>
              <button
                type="button"
                className="lnk quiet"
                onClick={() => setEditing(null)}
              >
                Cancel
              </button>
            </div>
            <ErrorNote error={error} label="Could not save the endpoint" />
          </div>
        </form>
      ) : (
        <div className="sect first">
          <div className="k">
            Creator endpoint URL
            <QuietHelp
              label="Creator endpoint URL"
              title="Creator endpoint URL"
            >
              {urlHelp}
            </QuietHelp>
          </div>
          <div className="v">
            {connection ? (
              <>
                <div className="projval">{connection.endpoint_url}</div>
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
                {saved ? <div className="note">Saved.</div> : null}
                {confirm === 'remove' ? (
                  <div className="acts">
                    <span className="confirmq">
                      Remove {connection.endpoint_url} from {project.name}?
                    </span>
                    <button
                      type="button"
                      className="lnk dngr"
                      disabled={busy}
                      aria-busy={busy || undefined}
                      onClick={() => void removeEndpoint()}
                    >
                      Remove endpoint
                    </button>
                    <button
                      type="button"
                      className="lnk quiet"
                      disabled={busy}
                      onClick={() => setConfirm(null)}
                    >
                      Keep endpoint
                    </button>
                  </div>
                ) : (
                  <div className="acts">
                    <button
                      type="button"
                      className="lnk"
                      disabled={testing}
                      aria-busy={testing || undefined}
                      onClick={() => void testEndpoint()}
                    >
                      Test
                    </button>
                    <button
                      type="button"
                      className="lnk"
                      disabled={archived}
                      title={archived ? 'The project is archived.' : undefined}
                      onClick={startReplace}
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      className="lnk dngr"
                      disabled={archived}
                      title={archived ? 'The project is archived.' : undefined}
                      onClick={() => {
                        setError(null);
                        setRemoveError(null);
                        setConfirm('remove');
                      }}
                    >
                      Remove
                    </button>
                    {archived ? (
                      <span className="quiet">The project is archived.</span>
                    ) : null}
                  </div>
                )}
                {removeError ? (
                  <ErrorNote
                    error={removeError}
                    label="Could not remove the endpoint"
                  />
                ) : null}
                <div className="note">
                  Saving asks your service for availability first and writes
                  nothing when it does not answer. Test checks the availability
                  route and each checkout URL with the saved service secret and
                  reports what each one says. Remove is refused while an offer
                  still names this endpoint, and the page says which offer.
                </div>
              </>
            ) : (
              <>
                <div className="projval">No endpoint yet</div>
                <div className="acts">
                  <button
                    type="button"
                    className="lnk"
                    disabled={archived}
                    title={archived ? 'The project is archived.' : undefined}
                    onClick={startAdd}
                  >
                    Add endpoint
                  </button>
                  {archived ? (
                    <span className="quiet">The project is archived.</span>
                  ) : null}
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {connection ? (
        <div className="sect">
          <div className="k">
            Service secret
            <QuietHelp label="Service secret" title="Service secret">
              {AUTH_NOTE}
            </QuietHelp>
          </div>
          <div className="v">
            {secret ? (
              <div className="pane">
                <div className="plabel">Service secret</div>
                <div className="pkey">{secret}</div>
                <div className="pnote">
                  Secret stored — write-only. Copy it now — it will not be shown
                  again.
                </div>
                <div className="pnote">
                  Set it in your service as{' '}
                  <code>HUMMINGBIRD_SERVICE_SECRET</code>. Hummingbird sends
                  this secret as <code>Authorization: Bearer</code> when it
                  calls your service. Your service checks it. It is not your API
                  token.
                </div>
                <div className="pacts">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(secret);
                      setCopied(true);
                    }}
                  >
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(
                        `HUMMINGBIRD_SERVICE_SECRET=${secret}`,
                      );
                    }}
                  >
                    Copy env line
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSecret(null);
                      setCopied(false);
                    }}
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="projval">Stored — write-only</div>
                {confirm === 'regenerate' ? (
                  <div className="acts">
                    <span className="confirmq">
                      Regenerate the service secret?
                    </span>
                    <button
                      type="button"
                      className="lnk dngr"
                      disabled={regenBusy}
                      aria-busy={regenBusy || undefined}
                      onClick={() => void regenerateSecret()}
                    >
                      Regenerate secret
                    </button>
                    <button
                      type="button"
                      className="lnk quiet"
                      disabled={regenBusy}
                      onClick={() => setConfirm(null)}
                    >
                      Keep secret
                    </button>
                  </div>
                ) : (
                  <div className="acts">
                    <button
                      type="button"
                      className="lnk dngr"
                      disabled={archived}
                      title={archived ? 'The project is archived.' : undefined}
                      onClick={() => {
                        setSecretError(null);
                        setConfirm('regenerate');
                      }}
                    >
                      Regenerate
                    </button>
                    {archived ? (
                      <span className="quiet">The project is archived.</span>
                    ) : null}
                  </div>
                )}
                {secretError ? <ErrorNote error={secretError} /> : null}
                <div className="note">
                  Regenerate replaces it in place; the old secret stops working
                  at once.
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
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
    </>
  );
}

/* ---------- Setup / Your service / Services ---------- */

function ServiceForm({
  projectId,
  endpointUrl,
  service,
  title,
  first,
  onSaved,
  onCancel,
}: {
  projectId: string;
  endpointUrl: string;
  service?: ProjectServiceView;
  title: string;
  first: boolean;
  onSaved: (saved: ProjectServiceView) => void;
  onCancel: () => void;
}) {
  const nameId = useId();
  const pathId = useId();
  const [name, setName] = useState(service?.name ?? '');
  const [path, setPath] = useState(service?.path ?? '');
  const [nameError, setNameError] = useState<string | null>(null);
  const [pathError, setPathError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const origin = serviceOrigin(endpointUrl);
  const preview = composeServiceUrl(endpointUrl, path);

  async function save(event: SyntheticEvent) {
    event.preventDefault();
    if (busy) return;
    const trimmedName = name.trim();
    const pathProblem = servicePathProblem(path);
    setNameError(trimmedName ? null : 'Name the service.');
    setPathError(pathProblem);
    if (!trimmedName || pathProblem) return;
    if (!origin) {
      setPathError('Set the Creator endpoint URL first.');
      return;
    }
    const composed = composeServiceUrl(endpointUrl, path);
    if (!composed || composed.length > 2000) {
      setPathError('The full URL must be 2000 characters or fewer.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = service
        ? await api.updateService(service.id, {
            project_id: projectId,
            name: trimmedName,
            path: path.trim(),
          })
        : await api.createService({
            project_id: projectId,
            name: trimmedName,
            path: path.trim(),
          });
      onSaved(saved);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const shownError = nameError ?? pathError;

  return (
    <form
      className={`sect${first ? ' first' : ''}`}
      noValidate
      onSubmit={(event) => void save(event)}
    >
      <div className="k">{title}</div>
      <div className="v">
        <Field
          label="Name"
          hint="shown in the offer service picker"
          controlId={nameId}
        >
          <input
            id={nameId}
            value={name}
            maxLength={200}
            autoFocus
            autoComplete="off"
            placeholder="Credit lookup"
            aria-invalid={nameError ? true : undefined}
            onChange={(event) => {
              setName(event.target.value);
              setNameError(null);
            }}
          />
        </Field>
        <Field
          label="Path"
          hint="required · starts with / · stays on the Creator endpoint domain"
          controlId={pathId}
        >
          <div className="path-row">
            <span className="path-base">
              {origin ?? 'Set the endpoint first'}
            </span>
            <input
              id={pathId}
              value={path}
              maxLength={2000}
              autoComplete="off"
              placeholder="/use"
              aria-required="true"
              aria-invalid={pathError ? true : undefined}
              onChange={(event) => {
                setPath(event.target.value);
                setPathError(null);
              }}
            />
          </div>
        </Field>
        <div className="path-preview" aria-live="polite">
          <span className="mut">Full URL</span>{' '}
          <span className="svc-url">
            {preview ??
              (origin ? `${origin}/…` : 'Set the Creator endpoint URL first.')}
          </span>
        </div>
        {shownError ? (
          <div className="note err" role="alert">
            {shownError}
          </div>
        ) : null}
        <ErrorNote error={error} />
        <div className="acts">
          <button
            type="submit"
            className="lnk"
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {service ? 'Save service' : 'Add service'}
          </button>
          <button type="button" className="lnk quiet" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </form>
  );
}

export function YourServiceServicesPage({
  project,
  navigate,
}: {
  project: ProjectView;
  navigate: Navigate;
}) {
  const archived = project.status === 'archived';
  const load = useCallback(async () => {
    const [connections, services] = await Promise.all([
      api.listConnections(project.id),
      api.listServices(project.id),
    ]);
    return { connections, services };
  }, [project.id]);
  const remote = useRemote(load);
  const [localServices, setLocalServices] = useState<
    ProjectServiceView[] | null
  >(null);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<{
    id: string;
    error: unknown;
  } | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const editButtons = useRef(new Map<string, HTMLButtonElement>());

  const header = <ServiceHead title="Services" navigate={navigate} />;
  const remoteServices = remote.data?.services;
  const services = useMemo(
    () => localServices ?? remoteServices ?? [],
    [localServices, remoteServices],
  );
  const connection = remote.data?.connections.creator_connections[0];

  useEffect(() => {
    if (!focusId) return;
    const button = editButtons.current.get(focusId);
    if (button) {
      button.focus();
      setFocusId(null);
    }
  }, [focusId, services]);

  async function removeService(service: ProjectServiceView) {
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      await api.removeService(project.id, service.id);
      setLocalServices((current) =>
        (current ?? remote.data?.services ?? []).filter(
          (entry) => entry.id !== service.id,
        ),
      );
      setRemoveId(null);
      setSavedId(null);
    } catch (failure) {
      setRemoveId(null);
      setRemoveError({ id: service.id, error: failure });
    } finally {
      setRemoveBusy(false);
    }
  }

  function applySaved(saved: ProjectServiceView) {
    setLocalServices((current) => {
      const base = current ?? remote.data?.services ?? [];
      return base.some((entry) => entry.id === saved.id)
        ? base.map((entry) => (entry.id === saved.id ? saved : entry))
        : [...base, saved];
    });
    setEditingId(null);
    setAdding(false);
    setSavedId(saved.id);
    setNotice(null);
    setFocusId(saved.id);
  }

  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        {header}
        <LoadingNote what="your service" layout="sections" rows={4} />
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

  function startEdit(service: ProjectServiceView) {
    if (!connection) {
      setNotice('Set the Creator endpoint URL first, then edit this service.');
      return;
    }
    setEditingId(service.id);
    setAdding(false);
    setRemoveId(null);
    setSavedId(null);
    setNotice(null);
    setRemoveError(null);
  }

  function startRemove(service: ProjectServiceView) {
    setRemoveId(service.id);
    setEditingId(null);
    setAdding(false);
    setSavedId(null);
    setNotice(null);
    setRemoveError(null);
  }

  function startAdd() {
    if (!connection) {
      setNotice('Set the Creator endpoint URL first, then add a service.');
      return;
    }
    setAdding(true);
    setEditingId(null);
    setRemoveId(null);
    setSavedId(null);
    setNotice(null);
    setRemoveError(null);
  }

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />
      <div className="grouplab">
        <span>
          Picked by offers
          <QuietHelp label="Picked by offers" title="Picked by offers">
            When you create or edit an offer, you pick one of these services and
            the offer uses its current Service URL. Linked offers follow edits
            to the service path.
          </QuietHelp>
        </span>
      </div>
      {services.length === 0 ? (
        <div className="empty">
          No services yet. Add the services offers can pick from.
        </div>
      ) : null}
      {services.map((service, index) => {
        const editing = editingId === service.id;
        const removing = removeId === service.id;
        const linkedLabel =
          service.linked_offers === 0
            ? 'no linked offers'
            : `${service.linked_offers} linked ${
                service.linked_offers === 1 ? 'offer' : 'offers'
              }`;
        if (editing && connection) {
          return (
            <ServiceForm
              key={service.id}
              projectId={project.id}
              endpointUrl={connection.endpoint_url}
              service={service}
              title={service.name}
              first={index === 0}
              onSaved={applySaved}
              onCancel={() => setEditingId(null)}
            />
          );
        }
        return (
          <div
            className={`sect${index === 0 ? ' first' : ''}`}
            key={service.id}
          >
            <div className="k">{service.name}</div>
            <div className="v">
              <div className="projval">
                {service.service_url ?? service.path}
              </div>
              <div className="mut">{linkedLabel}</div>
              {savedId === service.id ? (
                <div className="note">Saved.</div>
              ) : null}
              {removing ? (
                <div className="acts">
                  <span className="confirmq">
                    Remove {service.name} from {project.name}?
                  </span>
                  <button
                    type="button"
                    className="lnk dngr"
                    disabled={removeBusy}
                    aria-busy={removeBusy || undefined}
                    onClick={() => void removeService(service)}
                  >
                    Remove service
                  </button>
                  <button
                    type="button"
                    className="lnk quiet"
                    disabled={removeBusy}
                    onClick={() => setRemoveId(null)}
                  >
                    Keep service
                  </button>
                </div>
              ) : (
                <div className="acts">
                  <button
                    type="button"
                    className="lnk"
                    ref={(element) => {
                      if (element) editButtons.current.set(service.id, element);
                      else editButtons.current.delete(service.id);
                    }}
                    disabled={archived}
                    title={archived ? 'The project is archived.' : undefined}
                    onClick={() => startEdit(service)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="lnk dngr"
                    disabled={archived}
                    title={archived ? 'The project is archived.' : undefined}
                    onClick={() => startRemove(service)}
                  >
                    Remove
                  </button>
                  {archived ? (
                    <span className="quiet">The project is archived.</span>
                  ) : null}
                </div>
              )}
              {removeError?.id === service.id ? (
                <ErrorNote
                  error={removeError.error}
                  label="Could not remove the service"
                />
              ) : null}
            </div>
          </div>
        );
      })}
      {adding && connection ? (
        <ServiceForm
          key="new-service"
          projectId={project.id}
          endpointUrl={connection.endpoint_url}
          title="New service"
          first={services.length === 0}
          onSaved={applySaved}
          onCancel={() => {
            setAdding(false);
            setNotice(null);
          }}
        />
      ) : (
        <div className={`sect${services.length === 0 ? ' first' : ''}`}>
          <div className="k">Add</div>
          <div className="v">
            <div className="acts">
              <button
                type="button"
                className="lnk"
                disabled={archived}
                title={archived ? 'The project is archived.' : undefined}
                onClick={startAdd}
              >
                Add service
              </button>
              {archived ? (
                <span className="quiet">The project is archived.</span>
              ) : null}
            </div>
            {notice ? (
              <div className="note err" role="alert">
                {notice}
              </div>
            ) : null}
            <div className="note">
              Removal is blocked while offers use a service.
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- Setup / Your service / Guide ---------- */

export function YourServiceGuidePage({ navigate }: { navigate: Navigate }) {
  return (
    <>
      <ServiceHead title="Guide" navigate={navigate} />
      <div className="sect first">
        <div className="k">
          Public guide
          <QuietHelp label="Public guide" title="Public guide">
            The Creator API base URL, API token auth, endpoint contract, curl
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
    </>
  );
}
