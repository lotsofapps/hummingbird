import { useCallback, useState } from 'react';
import type {
  CreatePlanVersionRequest,
  PlanView,
  ProjectView,
} from '@flea-market/contracts';
import { api, errorMessage } from '../api';
import { ErrorBanner, Loading, ProjectStrip } from '../components';
import { formatMoney, majorToMinor, minorToMajor } from '../format';
import { useRemote } from '../useRemote';
import { CoverFirstRun, type FirstRunTab } from './FirstRun';

type OperationRow = { name: string; units: string };

type PlanInput = {
  name: string;
  plan: Omit<CreatePlanVersionRequest, 'project_id'>;
};

function formatDuration(seconds: number): string {
  if (seconds % 86_400 === 0) return `${seconds / 86_400} day(s)`;
  if (seconds % 3_600 === 0) return `${seconds / 3_600} hour(s)`;
  return `${seconds} second(s)`;
}

function PlanForm({
  base,
  onCancel,
  onSubmit,
}: {
  base: PlanView | null;
  onCancel: () => void;
  onSubmit: (input: PlanInput) => Promise<void>;
}) {
  const [name, setName] = useState(base?.name ?? '');
  const [price, setPrice] = useState(
    base ? String(minorToMajor(base.price_minor, base.currency)) : '5.00',
  );
  const [currency, setCurrency] = useState(base?.currency ?? 'USD');
  const [quota, setQuota] = useState(base ? String(base.quota) : '100');
  const [quotaUnit, setQuotaUnit] = useState(base?.quota_unit ?? 'credits');
  const [days, setDays] = useState(
    base ? String(base.validity_seconds / 86_400) : '30',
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

  function updateOperation(index: number, patch: Partial<OperationRow>) {
    setOperations((rows) =>
      rows.map((row, at) => (at === index ? { ...row, ...patch } : row)),
    );
  }

  function buildInput(): PlanInput | string {
    const code = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code))
      return 'Currency must be a three-letter code.';
    const priceMinor = majorToMinor(Number(price), code);
    if (!Number.isSafeInteger(priceMinor) || priceMinor <= 0)
      return 'Price must be greater than zero.';
    const quotaValue = Number(quota);
    if (!Number.isSafeInteger(quotaValue) || quotaValue <= 0)
      return 'Quota must be a positive whole number.';
    if (!quotaUnit.trim()) return 'Quota unit is required.';
    const validity = Math.round(Number(days) * 86_400);
    if (!Number.isSafeInteger(validity) || validity <= 0)
      return 'Validity must be at least one day.';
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
        currency: code,
        quota: quotaValue,
        quota_unit: quotaUnit.trim(),
        validity_seconds: validity,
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
      className="card form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2>{base ? `New version of ${base.name}` : 'New plan'}</h2>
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
        </label>
        <label>
          Price ({currency.trim().toUpperCase() || 'currency'})
          <input
            className="mono"
            type="number"
            min="0"
            step="any"
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            required
          />
        </label>
        <label>
          Currency
          <input
            className="mono"
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
            maxLength={3}
            required
          />
        </label>
        <label>
          Quota
          <input
            className="mono"
            type="number"
            min="1"
            step="1"
            value={quota}
            onChange={(event) => setQuota(event.target.value)}
            required
          />
        </label>
        <label>
          Quota unit
          <input
            value={quotaUnit}
            onChange={(event) => setQuotaUnit(event.target.value)}
            maxLength={64}
            required
          />
        </label>
        <label>
          Validity (days)
          <input
            className="mono"
            type="number"
            min="0.01"
            step="any"
            value={days}
            onChange={(event) => setDays(event.target.value)}
            required
          />
        </label>
      </div>

      <fieldset>
        <legend>Operation costs</legend>
        <p className="muted">
          Units deducted for each billable operation. Leave empty if the creator
          service does not use the ledger.
        </p>
        {operations.map((row, index) => (
          <div className="row" key={index}>
            <input
              className="mono"
              placeholder="operation, for example generate"
              value={row.name}
              maxLength={64}
              onChange={(event) =>
                updateOperation(index, { name: event.target.value })
              }
            />
            <input
              className="mono"
              type="number"
              min="1"
              step="1"
              placeholder="units"
              value={row.units}
              onChange={(event) =>
                updateOperation(index, { units: event.target.value })
              }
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
            setOperations((rows) => [...rows, { name: '', units: '' }])
          }
        >
          Add operation
        </button>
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

export function PlansPage({
  project,
  onChange,
  onOpenTab,
}: {
  project: ProjectView;
  onChange: () => void;
  onOpenTab: (tab: FirstRunTab) => void;
}) {
  const load = useCallback(() => api.listPlans(project.id), [project.id]);
  const plans = useRemote(load);
  const [form, setForm] = useState<{ base: PlanView | null } | null>(null);
  const [rollback, setRollback] = useState<Rollback | null>(null);
  const [rollbackError, setRollbackError] = useState<string | null>(null);
  const [rolling, setRolling] = useState(false);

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
    plans.reload();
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
      plans.reload();
    } catch (failure) {
      setRollbackError(errorMessage(failure));
    } finally {
      setRolling(false);
    }
  }

  return (
    <section>
      <div className="section-head">
        <h1>Plans</h1>
        {!form ? (
          <button onClick={() => setForm({ base: null })}>New plan</button>
        ) : null}
      </div>
      <ProjectStrip project={project} onChange={onChange} />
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
          onCancel={() => setForm(null)}
          onSubmit={submit}
        />
      ) : null}

      {rollbackError ? <ErrorBanner message={rollbackError} /> : null}
      {plans.error ? <ErrorBanner message={plans.error} /> : null}
      {plans.loading ? (
        <Loading />
      ) : plans.data === null ? null : plans.data.length === 0 ? (
        // The cover's first-run block holds the empty state. It proves the
        // other two reads before it makes a claim (ac-34, ac-35).
        <CoverFirstRun projectId={project.id} onOpenTab={onOpenTab} />
      ) : (
        <div className="plan-list">
          {groupPlans(plans.data).map((group) => (
            <article
              className="plan-block"
              data-plan={group.name}
              key={group.name}
            >
              <div className="plan-row" data-plan-row={group.name}>
                <div className="plan-who">
                  <h2>{group.name}</h2>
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
                <table>
                  <thead>
                    <tr>
                      <th>Version</th>
                      <th>Price</th>
                      <th>Quota</th>
                      <th>Items</th>
                      <th>Operations</th>
                      <th />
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
                            .map(
                              ([operation, units]) => `${operation}: ${units}`,
                            )
                            .join(', ') || '—'}
                        </td>
                        <td className="numeric">
                          {version.current ? null : (
                            <button
                              className="secondary"
                              onClick={() => {
                                setRollbackError(null);
                                setRollback({
                                  name: group.name,
                                  target: version,
                                  current: group.current,
                                });
                              }}
                            >
                              Roll back
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
              {rollback?.name === group.name ? (
                <div
                  className="rollback-confirm card"
                  role="group"
                  aria-label={`Confirm rollback for ${group.name}`}
                >
                  <h3>
                    Roll {group.name} back to v{rollback.target.version}?
                  </h3>
                  <p>
                    v{rollback.current.version} goes out and v
                    {rollback.target.version} comes back as the current version.
                    Items keep their version.
                  </p>
                  <div className="actions">
                    <button
                      onClick={() => void confirmRollback()}
                      disabled={rolling}
                    >
                      {rolling ? 'Rolling back…' : 'Confirm rollback'}
                    </button>
                    <button
                      className="secondary"
                      onClick={() => setRollback(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
