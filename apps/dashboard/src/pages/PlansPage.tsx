import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CreatePlanVersionRequest,
  ItemView,
  OfferOptionsView,
  PlanView,
  ProjectView,
  SaveOfferOptionsRequest,
} from '@flea-market/contracts';
import { api, errorMessage } from '../api';
import { ErrorBanner, Loading, ProjectStrip, TableWrap } from '../components';
import {
  formatDuration,
  formatMoney,
  majorToMinor,
  minorToMajor,
} from '../format';
import { useRemote } from '../useRemote';
import { CoverFirstRun, type FirstRunTab } from './FirstRun';

type OperationRow = { name: string; units: string };

type PlanInput = {
  name: string;
  plan: Omit<CreatePlanVersionRequest, 'project_id'>;
};

/** The pick list shows the stored value even after the option is removed. */
function withCurrent(
  options: readonly string[],
  current: string,
): { value: string; current: boolean }[] {
  const listed = options.map((value) => ({
    value,
    current: value === current,
  }));
  if (current !== '' && !options.includes(current))
    listed.unshift({ value: current, current: true });
  return listed;
}

function Stepper({
  label,
  value,
  onChange,
  min = 1,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  min?: number;
  disabled?: boolean;
}) {
  const number = Number(value);
  const step = (delta: number) => {
    const next = Number.isSafeInteger(number) ? number + delta : min;
    onChange(String(Math.max(min, next)));
  };
  return (
    <label>
      {label}
      <span className="stepper">
        <button
          type="button"
          className="stepper-key"
          aria-label={`decrease ${label}`}
          onClick={() => step(-1)}
          disabled={disabled || (Number.isSafeInteger(number) && number <= min)}
        >
          −
        </button>
        <input
          className="mono"
          type="number"
          min={min}
          step="1"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          required
        />
        <button
          type="button"
          className="stepper-key"
          aria-label={`increase ${label}`}
          onClick={() => step(1)}
          disabled={disabled}
        >
          +
        </button>
      </span>
    </label>
  );
}

function PlanForm({
  base,
  options,
  onCancel,
  onSubmit,
  onConfigure,
}: {
  base: PlanView | null;
  options: OfferOptionsView;
  onCancel: () => void;
  onSubmit: (input: PlanInput) => Promise<void>;
  onConfigure: () => void;
}) {
  const [name, setName] = useState(base?.name ?? '');
  const [price, setPrice] = useState(
    base ? String(minorToMajor(base.price_minor, base.currency)) : '5.00',
  );
  const [currency, setCurrency] = useState(
    base?.currency ?? options.currencies[0] ?? 'USD',
  );
  const [quota, setQuota] = useState(base ? String(base.quota) : '100');
  const [quotaUnit, setQuotaUnit] = useState(
    base?.quota_unit ?? options.quota_units[0] ?? 'credits',
  );
  const [validity, setValidity] = useState(
    base
      ? String(base.validity_seconds)
      : String(options.validity_presets[0] ?? 2_592_000),
  );
  const [operations, setOperations] = useState<OperationRow[]>(
    base
      ? Object.entries(base.operations).map(([operation, units]) => ({
          name: operation,
          units: String(units),
        }))
      : [],
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const currencyChoices = withCurrent(options.currencies, currency);
  const unitChoices = withCurrent(options.quota_units, quotaUnit);
  const validityChoices =
    validity !== '' && !options.validity_presets.includes(Number(validity))
      ? [Number(validity), ...options.validity_presets]
      : options.validity_presets;
  const operationNames = new Set(
    operations.map((row) => row.name).filter(Boolean),
  );
  const storedOperationNames = operations
    .map((row) => row.name)
    .filter((name) => name !== '' && !options.operation_names.includes(name));
  const operationChoices = [
    ...options.operation_names,
    ...storedOperationNames,
  ];

  function updateOperation(index: number, patch: Partial<OperationRow>) {
    setOperations((rows) =>
      rows.map((row, at) => (at === index ? { ...row, ...patch } : row)),
    );
  }

  function buildInput(): PlanInput | string {
    const priceMinor = majorToMinor(Number(price), currency);
    if (!Number.isSafeInteger(priceMinor) || priceMinor <= 0)
      return 'Price must be greater than zero.';
    const quotaValue = Number(quota);
    if (!Number.isSafeInteger(quotaValue) || quotaValue <= 0)
      return 'Quota must be a positive whole number.';
    const validitySeconds = Number(validity);
    if (!Number.isSafeInteger(validitySeconds) || validitySeconds <= 0)
      return 'Choose a validity period.';
    const planName = name.trim();
    if (!planName) return 'Plan name is required.';

    const costs: Record<string, number> = {};
    for (const row of operations) {
      const operation = row.name.trim();
      if (!operation) continue;
      const units = Number(row.units);
      if (!Number.isSafeInteger(units) || units <= 0)
        return `Operation "${operation}" needs a positive whole-unit cost.`;
      if (costs[operation] !== undefined)
        return `Operation "${operation}" is listed twice.`;
      costs[operation] = units;
    }
    return {
      name: planName,
      plan: {
        price_minor: priceMinor,
        currency,
        quota: quotaValue,
        quota_unit: quotaUnit,
        validity_seconds: validitySeconds,
        operations: costs,
      },
    };
  }

  async function submit() {
    const input = buildInput();
    if (typeof input === 'string') {
      setError(input);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit(input);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="card form plan-editor"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2>{base ? `New version of ${base.name}` : 'New plan'}</h2>
      <p className="muted">
        Only the name is typed. Every other value is a pick from this project's
        offer options.
      </p>
      <div className="grid">
        <label>
          Plan name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={base !== null}
            maxLength={200}
            required
          />
          <span className="field-help">
            One name per project. Every version stays under it.
          </span>
        </label>
        <label>
          Price and currency
          <span className="money-picker">
            <span className="money-shell">
              <input
                className="mono"
                type="number"
                min="0"
                step="any"
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                required
              />
              <span className="money-unit" aria-hidden="true">
                {currency}
              </span>
            </span>
            <select
              aria-label="Currency"
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
              required
            >
              {currencyChoices.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.value}
                  {choice.current && !options.currencies.includes(choice.value)
                    ? ' · current value'
                    : ''}
                </option>
              ))}
            </select>
          </span>
          <span className="field-help">
            The amount the buyer pays and its currency. Both stay fixed for this
            version.
          </span>
        </label>
        <Stepper
          label={`Quota (${quotaUnit})`}
          value={quota}
          onChange={setQuota}
        />
        <label>
          Quota unit
          <select
            value={quotaUnit}
            onChange={(event) => setQuotaUnit(event.target.value)}
            required
          >
            {unitChoices.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.value}
                {choice.current && !options.quota_units.includes(choice.value)
                  ? ' · current value'
                  : ''}
              </option>
            ))}
          </select>
          <span className="field-help">
            What one unit means for your service. It comes from offer options.
          </span>
        </label>
        <label>
          Validity
          <select
            value={validity}
            onChange={(event) => setValidity(event.target.value)}
            required
          >
            {validityChoices.map((seconds) => (
              <option key={seconds} value={seconds}>
                {formatDuration(seconds)}
                {!options.validity_presets.includes(seconds)
                  ? ' · current value'
                  : ''}
              </option>
            ))}
          </select>
          <span className="field-help">
            How long access lasts after the buyer claims the code.
          </span>
        </label>
      </div>
      <p className="field-help">
        Need another currency, unit or period?{' '}
        <button type="button" className="link" onClick={onConfigure}>
          configure offer options
        </button>
      </p>

      <fieldset>
        <legend>Operation costs</legend>
        <p className="field-help">
          Operation cost is the number of budget units deducted for one billable
          call. Empty means this operation does not use the ledger.
        </p>
        {operations.map((row, index) => (
          <div className="row operation-row" key={index}>
            <label>
              Operation
              <select
                className="mono"
                value={row.name}
                onChange={(event) =>
                  updateOperation(index, { name: event.target.value })
                }
                required
              >
                <option value="">choose an operation</option>
                {operationChoices.map((choice) => (
                  <option
                    key={choice}
                    value={choice}
                    disabled={choice !== row.name && operationNames.has(choice)}
                  >
                    {choice}
                    {options.operation_names.includes(choice)
                      ? ''
                      : ' · current value'}
                  </option>
                ))}
              </select>
            </label>
            <Stepper
              label="Operation cost (units per call)"
              value={row.units}
              onChange={(next) => updateOperation(index, { units: next })}
            />
            <button
              type="button"
              className="secondary"
              onClick={() =>
                setOperations((rows) => rows.filter((_, at) => at !== index))
              }
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className="secondary"
          onClick={() =>
            setOperations((rows) => [
              ...rows,
              {
                name:
                  options.operation_names.find(
                    (candidate) => !operationNames.has(candidate),
                  ) ?? '',
                units: '1',
              },
            ])
          }
          disabled={options.operation_names.every((name) =>
            operationNames.has(name),
          )}
        >
          Add operation
        </button>
        {options.operation_names.every((name) => operationNames.has(name)) ? (
          <p className="field-help">
            Every operation name is in use. Add a name in{' '}
            <button type="button" className="link" onClick={onConfigure}>
              configure offer options
            </button>
            .
          </p>
        ) : null}
      </fieldset>

      {error ? <ErrorBanner message={error} /> : null}
      <div className="actions">
        <button type="submit" disabled={saving}>
          {saving ? 'Saving…' : base ? 'Add version' : 'Create plan'}
        </button>
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

type PlanGroup = {
  name: string;
  versions: PlanView[];
  current: PlanView;
};

type Rollback = { name: string; target: PlanView; current: PlanView };

function groupPlans(plans: PlanView[]): PlanGroup[] {
  const names = [...new Set(plans.map((plan) => plan.name))].sort();
  return names.map((name) => {
    const versions = plans
      .filter((plan) => plan.name === name)
      .sort((left, right) => right.version - left.version);
    const current = versions.find((version) => version.current) ?? versions[0]!;
    return { name, versions, current };
  });
}

function RollbackConfirm({
  rollback,
  busy,
  onConfirm,
  onCancel,
}: {
  rollback: Rollback;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      className="rollback-confirm card"
      role="group"
      aria-label={`Confirm rollback for ${rollback.name}`}
    >
      <h3>
        Roll {rollback.name} back to v{rollback.target.version}?
      </h3>
      <p>
        v{rollback.current.version} goes out and v{rollback.target.version}{' '}
        comes back as the current version. Items keep their version.
      </p>
      <div className="actions">
        <button onClick={onConfirm} disabled={busy}>
          {busy ? 'Rolling back…' : 'Confirm rollback'}
        </button>
        <button className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function VersionTable({
  group,
  onRollback,
}: {
  group: PlanGroup;
  onRollback: (target: PlanView) => void;
}) {
  return (
    <TableWrap>
      <table>
        <thead>
          <tr>
            <th>Version</th>
            <th>Price</th>
            <th>Quota</th>
            <th>Items</th>
            <th>Operations</th>
            <th>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {group.versions.map((version) => (
            <tr
              key={version.id}
              data-version={version.version}
              aria-current={version.current ? 'true' : undefined}
            >
              <td>
                v{version.version}
                {version.current ? (
                  <span className="status">current</span>
                ) : null}
              </td>
              <td className="num">
                {formatMoney(version.price_minor, version.currency)}
              </td>
              <td className="num">
                {version.quota} {version.quota_unit}
              </td>
              <td className="num">{version.items}</td>
              <td>
                {Object.entries(version.operations)
                  .map(([operation, units]) => `${operation}: ${units}`)
                  .join(', ') || '—'}
              </td>
              <td className="numeric">
                {version.current ? null : (
                  <button
                    className="secondary"
                    onClick={() => onRollback(version)}
                  >
                    Roll back
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function PlanDetail({
  group,
  items,
  onBack,
  onNewVersion,
  onRollback,
  rollback,
  rolling,
  onConfirmRollback,
  onCancelRollback,
}: {
  group: PlanGroup;
  items: ItemView[];
  onBack: () => void;
  onNewVersion: () => void;
  onRollback: (target: PlanView) => void;
  rollback: Rollback | null;
  rolling: boolean;
  onConfirmRollback: () => void;
  onCancelRollback: () => void;
}) {
  const current = group.current;
  return (
    <section className="detail-view" data-plan-detail={group.name}>
      <button type="button" className="back-link" onClick={onBack}>
        ← plans
      </button>
      <div className="section-head">
        <h1>{group.name}</h1>
        <button onClick={onNewVersion}>New version</button>
      </div>
      <p className="muted">current v{current.version}</p>
      <dl className="detail-figures">
        <div>
          <dt>Price</dt>
          <dd className="num">
            {formatMoney(current.price_minor, current.currency)}
          </dd>
        </div>
        <div>
          <dt>Quota</dt>
          <dd className="num">
            {current.quota} {current.quota_unit}
          </dd>
        </div>
        <div>
          <dt>Validity</dt>
          <dd className="num">{formatDuration(current.validity_seconds)}</dd>
        </div>
        <div>
          <dt>Items</dt>
          <dd className="num">{current.items}</dd>
        </div>
      </dl>

      <div className="plan-operations">
        <h2>Operation costs</h2>
        <p className="field-help">
          Operation cost is the number of budget units deducted for one billable
          call. Empty means this operation does not use the ledger.
        </p>
        {Object.keys(current.operations).length === 0 ? (
          <p className="muted">
            This version does not use the ledger. Every operation is free.
          </p>
        ) : (
          <ul className="operation-list">
            {Object.entries(current.operations).map(([operation, units]) => (
              <li key={operation}>
                <span className="mono">{operation}</span>
                <span className="num">{units} units per call</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="plan-items">
        <h2>Items</h2>
        {items.length === 0 ? (
          <p className="muted">No item uses this plan yet.</p>
        ) : (
          <ul>
            {items.map((item) => {
              const version = group.versions.find(
                (candidate) => candidate.id === item.plan_version_id,
              );
              return (
                <li key={item.id}>
                  <span>{item.display_metadata.name}</span>{' '}
                  <span className="mono">{item.slug}</span>{' '}
                  <span className="num">
                    {version ? `v${version.version}` : 'unknown version'}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <h2>Version history</h2>
      <div className="table-wrap">
        <VersionTable group={group} onRollback={onRollback} />
      </div>
      {rollback ? (
        <RollbackConfirm
          rollback={rollback}
          busy={rolling}
          onConfirm={onConfirmRollback}
          onCancel={onCancelRollback}
        />
      ) : null}
    </section>
  );
}

function OptionsField({
  label,
  help,
  values,
  onChange,
  placeholder,
}: {
  label: string;
  help: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const value = draft.trim();
    if (!value || values.includes(value)) return;
    onChange([...values, value]);
    setDraft('');
  };
  return (
    <fieldset className="option-group">
      <legend>{label}</legend>
      <p className="field-help">{help}</p>
      <ul className="option-list">
        {values.map((value, index) => (
          <li key={`${value}-${index}`}>
            <span className="mono">{value}</span>
            <button
              type="button"
              className="quiet"
              onClick={() => onChange(values.filter((_, at) => at !== index))}
              disabled={values.length === 1}
            >
              remove
            </button>
          </li>
        ))}
      </ul>
      <div className="row">
        <input
          className="mono"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            add();
          }}
          placeholder={placeholder}
          maxLength={64}
        />
        <button type="button" className="secondary" onClick={add}>
          add
        </button>
      </div>
    </fieldset>
  );
}

function OfferOptionsPage({
  project,
  options,
  onBack,
  onSaved,
  onChange,
}: {
  project: ProjectView;
  options: OfferOptionsView;
  onBack: () => void;
  onSaved: () => void;
  onChange: () => void;
}) {
  const [currencies, setCurrencies] = useState(options.currencies);
  const [units, setUnits] = useState(options.quota_units);
  const [validity, setValidity] = useState(
    options.validity_presets.map((seconds) => String(seconds / 86_400)),
  );
  const [operations, setOperations] = useState(options.operation_names);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const input: SaveOfferOptionsRequest = {
        currencies: currencies.map((code) => code.trim().toUpperCase()),
        quota_units: units.map((unit) => unit.trim()).filter(Boolean),
        validity_presets: validity
          .map((days) => Math.round(Number(days) * 86_400))
          .filter((seconds) => Number.isSafeInteger(seconds) && seconds > 0),
        operation_names: operations.map((name) => name.trim()).filter(Boolean),
      };
      await api.saveOfferOptions(project.id, input);
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="detail-view" data-offer-options={project.id}>
      <button type="button" className="back-link" onClick={onBack}>
        ← plans
      </button>
      <div className="section-head">
        <h1>Offer options</h1>
        <button onClick={() => void save()} disabled={saving}>
          {saving ? 'Saving…' : 'Save options'}
        </button>
      </div>
      <ProjectStrip project={project} onChange={onChange} />
      <p className="muted">
        These are this project's picks. A new project starts from the platform
        template, and you edit your copy. Plans and orders keep their stored
        values when an option is removed.
      </p>
      <p className="field-help">
        Validity is stored in days. The plan editor shows it in days, hours or a
        short phrase.
      </p>
      {error ? <ErrorBanner message={error} /> : null}
      <div className="option-grid">
        <OptionsField
          label="Currencies"
          help="Three-letter codes, uppercase. At least one."
          values={currencies}
          onChange={setCurrencies}
          placeholder="USD"
        />
        <OptionsField
          label="Quota units"
          help="What one unit of quota means for your service."
          values={units}
          onChange={setUnits}
          placeholder="credits"
        />
        <OptionsField
          label="Validity presets (days)"
          help="The periods a plan can offer. Days only here."
          values={validity}
          onChange={setValidity}
          placeholder="30"
        />
        <OptionsField
          label="Operation names"
          help="The billable calls your service makes. Operation cost is set on the plan."
          values={operations}
          onChange={setOperations}
          placeholder="generate"
        />
      </div>
    </section>
  );
}

export function PlansPage({
  project,
  onChange,
  onOpenTab,
  focus = null,
  onOpenDetail,
  onBackToList,
  embedded = false,
}: {
  project: ProjectView;
  onChange: () => void;
  onOpenTab: (tab: FirstRunTab) => void;
  /** The route asks for one plan's detail, including on a cold load. */
  focus?: { name: string; path: string } | null;
  onOpenDetail: (name: string) => void;
  onBackToList: () => void;
  embedded?: boolean;
}) {
  const load = useCallback(async () => {
    const [plans, options, items] = await Promise.all([
      api.listPlans(project.id),
      api.offerOptions(project.id),
      api.listItems(project.id),
    ]);
    return { plans, options, items };
  }, [project.id]);
  const remote = useRemote(load);
  const [view, setView] = useState<
    { kind: 'list' } | { kind: 'detail'; name: string } | { kind: 'options' }
  >({ kind: 'list' });
  const [form, setForm] = useState<{ base: PlanView | null } | null>(null);
  const [rollback, setRollback] = useState<Rollback | null>(null);
  const [rollbackError, setRollbackError] = useState<string | null>(null);
  const [rolling, setRolling] = useState(false);
  const scroll = useRef(0);

  useEffect(() => {
    scroll.current = 0;
    setView({ kind: 'list' });
  }, [project.id]);

  const appliedFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!remote.data) return;
    if (focus) {
      if (focus.path === appliedFocus.current) return;
      appliedFocus.current = focus.path;
      setForm(null);
      setView({ kind: 'detail', name: focus.name });
      window.scrollTo({ top: 0 });
      return;
    }
    if (appliedFocus.current === null) return;
    appliedFocus.current = null;
    setView((current) =>
      current.kind === 'detail' ? { kind: 'list' } : current,
    );
    requestAnimationFrame(() => window.scrollTo({ top: scroll.current }));
  }, [focus, remote.data]);

  function openDetail(name: string) {
    scroll.current = window.scrollY;
    onOpenDetail(name);
  }

  function backToList() {
    onBackToList();
  }

  function openOptions() {
    setForm(null);
    setView({ kind: 'options' });
    if (focus) onBackToList();
  }

  async function submit(input: PlanInput) {
    if (form?.base)
      await api.addPlanVersion(form.base.name, {
        project_id: project.id,
        ...input.plan,
      });
    else
      await api.createPlan({
        project_id: project.id,
        name: input.name,
        ...input.plan,
      });
    setForm(null);
    remote.reload();
  }

  async function confirmRollback() {
    if (!rollback) return;
    setRolling(true);
    setRollbackError(null);
    try {
      await api.rollbackPlan(rollback.name, {
        project_id: project.id,
        version: rollback.target.version,
      });
      setRollback(null);
      remote.reload();
    } catch (failure) {
      setRollbackError(errorMessage(failure));
    } finally {
      setRolling(false);
    }
  }

  const groups = remote.data ? groupPlans(remote.data.plans) : [];
  const detail =
    view.kind === 'detail'
      ? (groups.find((group) => group.name === view.name) ?? null)
      : null;

  if (view.kind === 'options' && remote.data) {
    return (
      <OfferOptionsPage
        project={project}
        options={remote.data.options}
        onBack={() => setView({ kind: 'list' })}
        onSaved={() => {
          remote.reload();
          setView({ kind: 'list' });
        }}
        onChange={onChange}
      />
    );
  }

  if (detail) {
    return (
      <section>
        <PlanDetail
          group={detail}
          items={remote.data!.items.filter((item) =>
            detail.versions.some(
              (version) => version.id === item.plan_version_id,
            ),
          )}
          onBack={backToList}
          onNewVersion={() => setForm({ base: detail.current })}
          onRollback={(target) => {
            setRollbackError(null);
            setRollback({
              name: detail.name,
              target,
              current: detail.current,
            });
          }}
          rollback={rollback}
          rolling={rolling}
          onConfirmRollback={() => void confirmRollback()}
          onCancelRollback={() => setRollback(null)}
        />
        {form ? (
          <PlanForm
            key={`${form.base?.id ?? 'new'}-detail`}
            base={form.base}
            options={remote.data!.options}
            onCancel={() => setForm(null)}
            onSubmit={submit}
            onConfigure={openOptions}
          />
        ) : null}
        {rollbackError ? <ErrorBanner message={rollbackError} /> : null}
      </section>
    );
  }

  return (
    <section>
      <div className="section-head">
        {embedded ? <h2>Plans</h2> : <h1>Plans</h1>}
        <div className="actions">
          <button className="secondary" onClick={openOptions}>
            Configure offer options
          </button>
          {!form ? (
            <button onClick={() => setForm({ base: null })}>New plan</button>
          ) : null}
        </div>
      </div>
      {embedded ? null : <ProjectStrip project={project} onChange={onChange} />}
      <p className="muted">
        A plan is immutable once created. Editing creates a new version; past
        orders keep the version they bought. Each plan has one current version;
        a rollback moves the current mark and leaves every version and item as
        it was.
      </p>

      {form ? (
        <PlanForm
          key={form.base?.id ?? 'new'}
          base={form.base}
          options={
            remote.data?.options ?? {
              currencies: ['USD'],
              quota_units: ['credits'],
              validity_presets: [2_592_000],
              operation_names: [],
              updated_at: null,
            }
          }
          onCancel={() => setForm(null)}
          onSubmit={submit}
          onConfigure={openOptions}
        />
      ) : null}

      {rollbackError ? <ErrorBanner message={rollbackError} /> : null}
      {remote.error ? <ErrorBanner message={remote.error} /> : null}
      {remote.loading ? (
        <Loading />
      ) : remote.data === null ? null : remote.data.plans.length === 0 ? (
        <CoverFirstRun projectId={project.id} onOpenTab={onOpenTab} />
      ) : (
        <div className="plan-list">
          {groups.map((group) => (
            <article
              className="plan-block"
              data-plan={group.name}
              key={group.name}
            >
              <div className="plan-row" data-plan-row={group.name}>
                <div className="plan-who">
                  <h2>
                    <button
                      type="button"
                      className="link"
                      onClick={() => openDetail(group.name)}
                    >
                      {group.name}
                    </button>
                  </h2>
                  <span className="status">
                    current v{group.current.version}
                  </span>
                </div>
                <dl className="plan-figures">
                  <div>
                    <dt>Price</dt>
                    <dd className="num">
                      {formatMoney(
                        group.current.price_minor,
                        group.current.currency,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Quota</dt>
                    <dd className="num">
                      {group.current.quota} {group.current.quota_unit}
                    </dd>
                  </div>
                  <div>
                    <dt>Items</dt>
                    <dd className="num">{group.current.items}</dd>
                  </div>
                  <div>
                    <dt>Validity</dt>
                    <dd className="num">
                      {formatDuration(group.current.validity_seconds)}
                    </dd>
                  </div>
                </dl>
                <div className="actions">
                  <button
                    className="secondary"
                    onClick={() => setForm({ base: group.current })}
                  >
                    New version
                  </button>
                </div>
              </div>
              <details className="plan-history">
                <summary>
                  History · {group.versions.length} version
                  {group.versions.length === 1 ? '' : 's'}
                </summary>
                <VersionTable
                  group={group}
                  onRollback={(target) => {
                    setRollbackError(null);
                    setRollback({
                      name: group.name,
                      target,
                      current: group.current,
                    });
                  }}
                />
              </details>
              {rollback?.name === group.name ? (
                <RollbackConfirm
                  rollback={rollback}
                  busy={rolling}
                  onConfirm={() => void confirmRollback()}
                  onCancel={() => setRollback(null)}
                />
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
