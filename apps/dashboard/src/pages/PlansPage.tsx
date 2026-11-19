import { useCallback, useState } from 'react';
import type {
  CreatePlanVersionRequest,
  PlanView,
} from '@flea-market/contracts';
import { api, errorMessage } from '../api';
import { ErrorBanner, Loading, TableWrap } from '../components';
import { formatMoney, majorToMinor, minorToMajor } from '../format';
import { useRemote } from '../useRemote';
import { CoverFirstRun, type FirstRunTab } from './FirstRun';

type OperationRow = { name: string; units: string };

type PlanInput = { name: string; plan: CreatePlanVersionRequest };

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

export function PlansPage({
  onOpenTab,
}: {
  onOpenTab: (tab: FirstRunTab) => void;
}) {
  const load = useCallback(() => api.listPlans(), []);
  const plans = useRemote(load);
  const [form, setForm] = useState<{ base: PlanView | null } | null>(null);

  async function submit(input: PlanInput) {
    if (form?.base) await api.addPlanVersion(form.base.name, input.plan);
    else await api.createPlan({ name: input.name, ...input.plan });
    setForm(null);
    plans.reload();
  }

  return (
    <section>
      <div className="section-head">
        <h1>Plans</h1>
        {!form ? (
          <button onClick={() => setForm({ base: null })}>New plan</button>
        ) : null}
      </div>
      <p className="muted">
        A plan is immutable once created. Editing creates a new version; past
        orders keep the version they bought.
      </p>

      {form ? (
        <PlanForm
          key={form.base?.id ?? 'new'}
          base={form.base}
          onCancel={() => setForm(null)}
          onSubmit={submit}
        />
      ) : null}

      {plans.error ? <ErrorBanner message={plans.error} /> : null}
      {plans.loading ? (
        <Loading />
      ) : plans.data === null ? null : plans.data.length === 0 ? (
        // The cover's first-run block holds the empty state. It proves the
        // other two reads before it makes a claim (ac-34, ac-35).
        <CoverFirstRun onOpenTab={onOpenTab} />
      ) : (
        <TableWrap>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Version</th>
                <th>Price</th>
                <th>Quota</th>
                <th>Validity</th>
                <th>Operations</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {plans.data.map((plan) => (
                <tr key={plan.id}>
                  <td>{plan.name}</td>
                  <td>v{plan.version}</td>
                  <td className="num">
                    {formatMoney(plan.price_minor, plan.currency)}
                  </td>
                  <td className="num">
                    {plan.quota} {plan.quota_unit}
                  </td>
                  <td className="num">
                    {formatDuration(plan.validity_seconds)}
                  </td>
                  <td>
                    {Object.entries(plan.operations)
                      .map(([operation, units]) => `${operation}: ${units}`)
                      .join(', ') || '—'}
                  </td>
                  <td className="numeric">
                    <button
                      className="secondary"
                      onClick={() => setForm({ base: plan })}
                    >
                      New version
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </section>
  );
}
