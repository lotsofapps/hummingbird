import { useCallback, useMemo, useState, type FormEvent } from 'react';
import type {
  ItemView,
  OfferOptionsView,
  PlanView,
  ProjectView,
} from '@hummingbird/contracts';
import { api } from '../api';
import {
  formatDuration,
  formatMoney,
  majorToMinor,
  minorToMajor,
  pluralize,
} from '../format';
import { useRemote } from '../useRemote';
import {
  dayLabel,
  ErrorNote,
  Field,
  LoadingNote,
  QuietHelp,
  RefreshStatus,
  Sheet,
} from './ui';

const PLAN_VERSION_NOTE =
  'Each plan has one active version. Adding a version or rolling back moves every offer using the plan. No offer pins its own version.';

type PlansData = {
  plans: PlanView[];
  items: ItemView[];
  options: OfferOptionsView;
};

function currentPlans(plans: PlanView[]): PlanView[] {
  const byName = new Map<string, PlanView>();
  for (const plan of plans) {
    const existing = byName.get(plan.name);
    if (!existing || plan.current || plan.version > existing.version)
      byName.set(plan.name, plan);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function versionsOf(plans: PlanView[], name: string): PlanView[] {
  return plans
    .filter((plan) => plan.name === name)
    .sort((a, b) => b.version - a.version);
}

function newVersionNumber(plans: PlanView[], name: string): number {
  return (
    Math.max(
      0,
      ...plans.filter((plan) => plan.name === name).map((plan) => plan.version),
    ) + 1
  );
}

function planOffers(items: ItemView[], versions: PlanView[]): string[] {
  const ids = new Set(versions.map((version) => version.id));
  return items
    .filter((item) => ids.has(item.plan_version_id))
    .map((item) => item.slug);
}

function offerNames(offers: string[]): string {
  const shown = offers.slice(0, 5).join(', ');
  return offers.length > 5 ? `${shown} +${offers.length - 5} more` : shown;
}

function NewPlanSheet({
  project,
  options,
  onClose,
  onSaved,
}: {
  project: ProjectView;
  options: OfferOptionsView;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState(options.currencies[0] ?? 'USD');
  const [quota, setQuota] = useState('');
  const [unit, setUnit] = useState(options.quota_units[0] ?? 'credits');
  const [validity, setValidity] = useState(
    String(options.validity_presets[0] ?? 2_592_000),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.createPlan({
        project_id: project.id,
        name: name.trim(),
        price_minor: majorToMinor(Number(price), currency),
        currency,
        quota: Number(quota),
        quota_unit: unit,
        validity_seconds: Number(validity),
        operations: {},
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
      label="Plan"
      name="New plan"
      meta="one price, reusable by offers"
      onClose={onClose}
    >
      <form className="sect first" onSubmit={save}>
        <div className="k">Plan</div>
        <div className="v">
          <Field label="Name">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Starter"
            />
          </Field>
          <Field label="Price">
            <input
              inputMode="decimal"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              placeholder="12.00"
            />
          </Field>
          <Field label="Currency">
            <select
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
            >
              {options.currencies.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Quota">
            <input
              inputMode="numeric"
              value={quota}
              onChange={(event) => setQuota(event.target.value)}
              placeholder="500"
            />
          </Field>
          <Field label="Unit">
            <select
              value={unit}
              onChange={(event) => setUnit(event.target.value)}
            >
              {options.quota_units.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Validity">
            <select
              value={validity}
              onChange={(event) => setValidity(event.target.value)}
            >
              {options.validity_presets.map((seconds) => (
                <option key={seconds} value={String(seconds)}>
                  {formatDuration(seconds)}
                </option>
              ))}
            </select>
          </Field>
          <div className="acts">
            <button
              type="submit"
              className="btn"
              disabled={
                busy ||
                !name.trim() ||
                !(Number(price) > 0) ||
                !(Number(quota) > 0)
              }
              aria-busy={busy || undefined}
            >
              Create plan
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

function PlanSheet({
  archived,
  plans,
  items,
  selected,
  onClose,
  onChanged,
  onRenamed,
  options,
}: {
  archived: boolean;
  plans: PlanView[];
  items: ItemView[];
  selected: string;
  onClose: () => void;
  onChanged: () => void;
  onRenamed: (name: string) => void;
  options: OfferOptionsView;
}) {
  const versions = useMemo(
    () => versionsOf(plans, selected),
    [plans, selected],
  );
  const current = versions.find((version) => version.current) ?? versions[0];
  const offers = planOffers(items, versions);
  const [mode, setMode] = useState<
    'view' | 'add' | 'rollback' | 'rename' | 'delete'
  >('view');
  const [rollback, setRollback] = useState<PlanView | null>(null);
  const [confirmAdd, setConfirmAdd] = useState(false);
  const [newName, setNewName] = useState(selected);
  const [price, setPrice] = useState(
    current ? String(minorToMajor(current.price_minor, current.currency)) : '',
  );
  const [quota, setQuota] = useState(String(current?.quota ?? ''));
  const [unit, setUnit] = useState(current?.quota_unit ?? 'credits');
  const [validity, setValidity] = useState(
    String(current?.validity_seconds ?? 2_592_000),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (!current) {
    return (
      <Sheet label="Plan" name={selected} onClose={onClose}>
        <div className="empty">This plan has no versions.</div>
      </Sheet>
    );
  }

  const nextVersion = newVersionNumber(plans, selected);
  const nextPrice = majorToMinor(Number(price) || 0, current.currency);

  async function addVersion() {
    setBusy(true);
    setError(null);
    try {
      await api.addPlanVersion(selected, {
        project_id: current!.project_id,
        price_minor: nextPrice,
        currency: current!.currency,
        quota: Number(quota),
        quota_unit: unit,
        validity_seconds: Number(validity),
        operations: current!.operations,
      });
      onChanged();
      setMode('view');
      setConfirmAdd(false);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function rollbackTo() {
    if (!rollback) return;
    setBusy(true);
    setError(null);
    try {
      await api.rollbackPlan(selected, {
        project_id: current!.project_id,
        version: rollback.version,
      });
      onChanged();
      setMode('view');
      setRollback(null);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function renamePlan(event: FormEvent) {
    event.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const renamed = await api.renamePlan(selected, {
        project_id: current!.project_id,
        name: newName.trim(),
      });
      setMode('view');
      onRenamed(renamed.name);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function deletePlan() {
    setBusy(true);
    setError(null);
    try {
      await api.deletePlan(selected, current!.project_id);
      onChanged();
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      label="Plan"
      name={selected}
      meta={`${formatMoney(current.price_minor, current.currency)} · v${
        current.version
      } · used by ${current.items} ${pluralize(current.items, 'offer')}`}
      onClose={onClose}
    >
      {mode === 'rename' ? (
        <form className="sect first" onSubmit={renamePlan}>
          <div className="k">Rename plan</div>
          <div className="v">
            <Field label="Name">
              <input
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
              />
            </Field>
            <div className="acts">
              <button
                type="submit"
                className="btn"
                disabled={busy || !newName.trim()}
                aria-busy={busy || undefined}
              >
                Save
              </button>
              <button
                type="button"
                className="lnk"
                onClick={() => {
                  setMode('view');
                  setError(null);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </form>
      ) : null}

      {mode === 'delete' ? (
        <div className="confirm">
          <div className="clab">Confirm delete</div>
          <p className="cline">
            Delete <b>{selected}</b> and all {versions.length}{' '}
            {pluralize(versions.length, 'version')}?
          </p>
          <p className="csub">
            This removes the plan and every version. Offers that use it must be
            changed first.
          </p>
          <div className="acts">
            <button
              type="button"
              className="lnk dngr"
              onClick={() => void deletePlan()}
              disabled={busy}
              aria-busy={busy || undefined}
            >
              Delete plan
            </button>
            <button
              type="button"
              className="lnk"
              onClick={() => {
                setMode('view');
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {mode === 'rollback' && rollback ? (
        <div className="confirm">
          <div className="clab">Confirm rollback</div>
          <p className="cline">
            {offers.length > 0
              ? `Roll back to v${rollback.version}: ${offers.length} ${pluralize(
                  offers.length,
                  'offer',
                )} ${
                  offers.length === 1 ? 'moves' : 'move'
                } to ${formatMoney(rollback.price_minor, rollback.currency)}.`
              : `Roll back to v${rollback.version}? No offer uses this plan yet.`}
          </p>
          <p className="csub">
            {offers.length > 0 ? (
              <>
                Affected offers: <b>{offerNames(offers)}</b>. Every offer on the
                plan moves to v{rollback.version}.{' '}
              </>
            ) : (
              <>
                The plan&apos;s current version moves to v{rollback.version}
                .{' '}
              </>
            )}
            Existing orders keep the version they bought.
          </p>
          <div className="acts">
            <button
              type="button"
              className="lnk"
              onClick={() => void rollbackTo()}
              disabled={busy}
              aria-busy={busy || undefined}
            >
              {`Confirm rollback to v${rollback.version}`}
            </button>
            <button
              type="button"
              className="lnk"
              onClick={() => {
                setMode('view');
                setRollback(null);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {mode === 'add' ? (
        <>
          <div className="sect first">
            <div className="k">New version</div>
            <div className="v">
              <Field label="Price">
                <input
                  inputMode="decimal"
                  value={price}
                  onChange={(event) => setPrice(event.target.value)}
                />
              </Field>
              <Field label="Quota">
                <input
                  inputMode="numeric"
                  value={quota}
                  onChange={(event) => setQuota(event.target.value)}
                />
              </Field>
              <Field label="Unit">
                <select
                  value={unit}
                  onChange={(event) => setUnit(event.target.value)}
                >
                  {options.quota_units.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Validity">
                <select
                  value={validity}
                  onChange={(event) => setValidity(event.target.value)}
                >
                  {options.validity_presets.map((seconds) => (
                    <option key={seconds} value={String(seconds)}>
                      {formatDuration(seconds)}
                    </option>
                  ))}
                </select>
              </Field>
              {confirmAdd ? (
                <div className="confirm">
                  <div className="clab">Confirm version</div>
                  <p className="cline">
                    {offers.length > 0
                      ? `Add v${nextVersion}: ${offers.length} ${pluralize(
                          offers.length,
                          'offer',
                        )} ${
                          offers.length === 1 ? 'moves' : 'move'
                        } to ${formatMoney(nextPrice, current.currency)}.`
                      : `Add v${nextVersion} at ${formatMoney(
                          nextPrice,
                          current.currency,
                        )}? No offer uses this plan yet.`}
                  </p>
                  <p className="csub">
                    {offers.length > 0 ? (
                      <>
                        Affected offers: <b>{offerNames(offers)}</b>. Every
                        offer on the plan moves to v{nextVersion}.{' '}
                      </>
                    ) : (
                      <>
                        The plan&apos;s current version becomes v{nextVersion}
                        .{' '}
                      </>
                    )}
                    Existing orders keep the version they bought.
                  </p>
                  <div className="acts">
                    <button
                      type="button"
                      className="lnk"
                      onClick={() => void addVersion()}
                      disabled={busy}
                      aria-busy={busy || undefined}
                    >
                      {`Confirm v${nextVersion}`}
                    </button>
                    <button
                      type="button"
                      className="lnk"
                      onClick={() => setConfirmAdd(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="acts">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setConfirmAdd(true)}
                    disabled={!(Number(price) > 0) || !(Number(quota) > 0)}
                  >
                    Review change
                  </button>
                  <button
                    type="button"
                    className="lnk"
                    onClick={() => setMode('view')}
                  >
                    Cancel
                  </button>
                </div>
              )}
              <ErrorNote error={error} />
            </div>
          </div>
        </>
      ) : mode === 'rename' || mode === 'delete' ? null : (
        <>
          <div className="sect first">
            <div className="k">
              Operation costs
              <QuietHelp label="Operation costs" title="Operation costs">
                credits per call
              </QuietHelp>
            </div>
            <div className="v">
              {Object.entries(current.operations).length > 0
                ? Object.entries(current.operations)
                    .map(([name, cost]) => `${name} ${cost}`)
                    .join(' · ')
                : 'none'}
            </div>
          </div>
          <div className="sect">
            <div className="k">Offers</div>
            <div className="v">
              {offers.length > 0 ? (
                <>
                  <b>{offers.join(' · ')}</b>{' '}
                  <span className="mut">
                    {offers.length} {pluralize(offers.length, 'offer')} on this
                    plan; adding a version or rolling back moves every one to
                    the new current version
                  </span>
                </>
              ) : (
                <span className="mut">No offer uses this plan yet.</span>
              )}
            </div>
          </div>
          <div className="sect">
            <div className="k">Versions</div>
            <div className="v">
              <div className="vers">
                {versions.map((version) => (
                  <div className="ver" key={version.id}>
                    <b>v{version.version}</b>
                    <span className={version.current ? 'cur' : ''}>
                      {formatMoney(version.price_minor, version.currency)}
                    </span>
                    <span>
                      {version.current
                        ? `current · ${dayLabel(version.created_at)}`
                        : dayLabel(version.created_at)}
                      {!version.current ? (
                        <button
                          type="button"
                          className="lnk"
                          disabled={archived}
                          title={
                            archived ? 'The project is archived.' : undefined
                          }
                          onClick={() => {
                            if (archived) return;
                            setRollback(version);
                            setMode('rollback');
                          }}
                        >
                          Roll back
                        </button>
                      ) : null}
                    </span>
                  </div>
                ))}
              </div>
              <div className="acts">
                <button
                  type="button"
                  className="lnk"
                  disabled={archived}
                  title={archived ? 'The project is archived.' : undefined}
                  onClick={() => {
                    if (archived) return;
                    setNewName(selected);
                    setError(null);
                    setMode('rename');
                  }}
                >
                  Rename
                </button>
                <button
                  type="button"
                  className="lnk dngr"
                  disabled={archived}
                  title={archived ? 'The project is archived.' : undefined}
                  onClick={() => {
                    if (archived) return;
                    setError(null);
                    setMode('delete');
                  }}
                >
                  Delete
                </button>
                <button
                  type="button"
                  className="lnk"
                  disabled={archived}
                  title={archived ? 'The project is archived.' : undefined}
                  onClick={() => {
                    if (archived) return;
                    setMode('add');
                    setConfirmAdd(false);
                  }}
                >
                  Add version
                </button>
                {archived ? (
                  <span className="quiet">The project is archived.</span>
                ) : null}
              </div>
              <div className="note">
                {offers.length > 0
                  ? `This plan is used by ${offers.length} ${pluralize(
                      offers.length,
                      'offer',
                    )}: ${offerNames(offers)}. Adding v${nextVersion} moves ${
                      offers.length === 1 ? 'it' : 'them'
                    } to ${formatMoney(nextPrice, current.currency)}.`
                  : `No offer uses this plan yet. Adding v${nextVersion} makes ${formatMoney(
                      nextPrice,
                      current.currency,
                    )} current.`}
              </div>
            </div>
          </div>
        </>
      )}
      <ErrorNote error={error} />
    </Sheet>
  );
}

export function PlansPage({
  project,
  search,
  navigate,
}: {
  project: ProjectView;
  search: string;
  navigate: (next: string) => void;
}) {
  const load = useCallback(async (): Promise<PlansData> => {
    const [plans, items, options] = await Promise.all([
      api.listPlans(project.id),
      api.listItems(project.id),
      api.offerOptions(project.id),
    ]);
    return { plans, items, options };
  }, [project.id]);
  const remote = useRemote(load);
  const [creating, setCreating] = useState(false);
  const params = new URLSearchParams(search);
  const selected = params.get('plan');

  const header = (
    <div className="head band-plans">
      <div className="trail">
        <a
          href="/offers"
          onClick={(event) => {
            event.preventDefault();
            navigate('/offers');
          }}
        >
          Offers
        </a>
        <span className="sep">/</span>
        <span className="now">Plans</span>
      </div>
      <h2>Plans</h2>
    </div>
  );

  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        {header}
        <LoadingNote what="plans" layout="rows" />
      </>
    );
  }
  if (remote.error && !remote.data) {
    return (
      <>
        {header}
        <ErrorNote error={remote.error} label="Could not read plans" />
      </>
    );
  }

  const data = remote.data;
  const plans = data?.plans ?? [];
  const current = currentPlans(plans);
  const archived = project.status === 'archived';

  function open(name: string) {
    navigate(`/offers/plans?plan=${encodeURIComponent(name)}`);
  }

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />
      <div className="deck">
        <div className="deckctl">
          {archived ? (
            <>
              <button
                type="button"
                className="btn off"
                disabled
                title="The project is archived."
              >
                New plan
              </button>
              <span className="quiet">The project is archived.</span>
            </>
          ) : (
            <a
              className="btn"
              href="#"
              onClick={(event) => {
                event.preventDefault();
                setCreating(true);
              }}
            >
              + New plan
            </a>
          )}
        </div>
      </div>
      <div className="cols planshead">
        <span>Plan</span>
        <span>Terms</span>
        <span className="r">Version</span>
      </div>
      <div className="olist">
        {current.map((plan) => (
          <button
            type="button"
            className="orow"
            key={plan.name}
            onClick={() => open(plan.name)}
          >
            <span className="n">{plan.name}</span>
            <span className="p">
              <b>{formatMoney(plan.price_minor, plan.currency)}</b> · used by{' '}
              {plan.items} {pluralize(plan.items, 'offer')}
            </span>
            <span className="s">v{plan.version}</span>
          </button>
        ))}
        {current.length === 0 ? (
          <div className="empty">No plans yet.</div>
        ) : null}
      </div>
      <p className="planhint">
        <span className="planhint-line" aria-hidden="true">
          {PLAN_VERSION_NOTE}
        </span>
        <QuietHelp label="Plans" title="Plans">
          {PLAN_VERSION_NOTE}
        </QuietHelp>
      </p>

      {selected && data ? (
        <PlanSheet
          archived={archived}
          plans={plans}
          items={data.items}
          selected={selected}
          onClose={() => navigate('/offers/plans')}
          onChanged={remote.reload}
          onRenamed={(name) => {
            remote.reload();
            open(name);
          }}
          options={data.options}
        />
      ) : null}
      {creating && data && !archived ? (
        <NewPlanSheet
          project={project}
          options={data.options}
          onClose={() => setCreating(false)}
          onSaved={remote.reload}
        />
      ) : null}
    </>
  );
}
