import { useId, useState, type SyntheticEvent } from 'react';
import type {
  NotificationView,
  PaidServicePlanTier,
  ServicePlanView,
} from '@hummingbird/contracts';
import { api, ApiError } from '../api';
import { Icon } from '../icons';
import {
  extraBlockLiveServices,
  extraBlockPriceMinor,
  extraBlockSandboxProjects,
  money,
  planActive,
  planPriceMinor,
  tierLabel,
  tierOptions,
} from './ServicePlan';
import { BackTrail, ErrorNote, LoadingNote } from './ui';

type Navigate = (next: string) => void;

function AccountHead({
  title,
  navigate,
}: {
  title: 'Account' | 'Plan' | 'Notifications' | 'Identity';
  navigate: Navigate;
}) {
  return (
    <div className="head">
      {title === 'Account' ? (
        <BackTrail current="Account" navigate={navigate} />
      ) : (
        <BackTrail
          parent={{ label: 'Account', href: '/account' }}
          current={title}
          backTo="/account"
          navigate={navigate}
        />
      )}
      <h2>{title}</h2>
    </div>
  );
}

export function shortAccountId(creatorId: string): string {
  return creatorId.length > 16 ? `${creatorId.slice(0, 16)}…` : creatorId;
}

function statusStamp(plan: ServicePlanView): {
  label: string;
  tone: 'done' | 'warn';
} {
  if (plan.status === 'active') return { label: 'Active', tone: 'done' };
  if (plan.status === 'past_due') return { label: 'Past due', tone: 'warn' };
  return { label: 'Restricted', tone: 'warn' };
}

function hasSubscription(plan: ServicePlanView): boolean {
  return Boolean(plan.waffo_order_id);
}

function accountDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function AccountIndexPage({
  plan,
  planError,
  notification,
  notificationError,
  creatorId,
  navigate,
}: {
  plan: ServicePlanView | null;
  planError: unknown;
  notification: NotificationView | null;
  notificationError: unknown;
  creatorId: string;
  navigate: Navigate;
}) {
  const planSummary = plan
    ? `${tierLabel(plan.tier)} · ${money(plan.price_minor)}/month · ${
        hasSubscription(plan) ? statusStamp(plan).label : 'No subscription'
      }`
    : planError
      ? 'Plan unavailable'
      : 'Reading plan…';
  const notificationSummary = notification
    ? notification.email
      ? `Email set · ${notification.email}`
      : 'No email set'
    : notificationError
      ? 'Notifications unavailable'
      : 'Reading notifications…';

  return (
    <>
      <AccountHead title="Account" navigate={navigate} />
      <div className="cols setuphead">
        <span>Topic</span>
        <span className="c-sum">Summary</span>
      </div>
      <div className="slist">
        <a
          className="srow"
          href="/account/plan"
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
            navigate('/account/plan');
          }}
        >
          <span className="n">
            <Icon name="plan" size={16} />
            Plan
          </span>
          <span className="d">{planSummary}</span>
        </a>
        <a
          className="srow"
          href="/account/notifications"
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
            navigate('/account/notifications');
          }}
        >
          <span className="n">
            <Icon name="bell" size={16} />
            Notifications
          </span>
          <span className="d">{notificationSummary}</span>
        </a>
        <a
          className="srow"
          href="/account/identity"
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
            navigate('/account/identity');
          }}
        >
          <span className="n">
            <Icon name="id" size={16} />
            Identity
          </span>
          <span className="d">{`Account ID ${shortAccountId(creatorId)}`}</span>
        </a>
      </div>
    </>
  );
}

function optionLabel(option: (typeof tierOptions)[number]): string {
  return `${plural(option.liveServices, 'live service')} · ${plural(
    option.sandboxProjects,
    'sandbox project',
  )}`;
}

export function AccountPlanPage({
  plan,
  loadError,
  onChanged,
  navigate,
}: {
  plan: ServicePlanView | null;
  loadError: unknown;
  onChanged: () => void;
  navigate: Navigate;
}) {
  const subscriptionTier =
    plan && hasSubscription(plan) && plan.tier !== 'free' ? plan.tier : null;
  const initialTier: PaidServicePlanTier = subscriptionTier ?? 'starter';
  const initialBlocks =
    plan && subscriptionTier === 'studio' ? plan.studio_extra_blocks : 0;

  const [tier, setTier] = useState<PaidServicePlanTier>(initialTier);
  const [blocks, setBlocks] = useState(initialBlocks);
  const [blocksInput, setBlocksInput] = useState(String(initialBlocks));
  const [blocksError, setBlocksError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const studioBlocksId = useId();

  if (!plan) {
    return (
      <>
        <AccountHead title="Plan" navigate={navigate} />
        {loadError ? (
          <ErrorNote
            error={loadError}
            label="Could not read your service plan"
          />
        ) : (
          <LoadingNote what="your service plan" layout="sections" rows={4} />
        )}
      </>
    );
  }

  const hasSub = hasSubscription(plan);
  const stamp = statusStamp(plan);
  const pickerDisabled = hasSub && !planActive(plan);
  const selectedBlocks = tier === 'studio' ? blocks : 0;
  const newPriceMinor = planPriceMinor(tier, selectedBlocks);
  const priceDifference = newPriceMinor - plan.price_minor;
  const sameTarget =
    hasSub && tier === plan.tier && selectedBlocks === plan.studio_extra_blocks;
  const blockChange = selectedBlocks - plan.studio_extra_blocks;
  const blocksEditable = hasSub && plan.tier === 'studio' && tier === 'studio';
  const minBlocks = blocksEditable
    ? Math.max(0, plan.studio_extra_blocks - 1)
    : 0;
  const maxBlocks = blocksEditable ? plan.studio_extra_blocks + 1 : 0;
  const blocksMustBeRemoved =
    hasSub &&
    plan.tier === 'studio' &&
    plan.studio_extra_blocks > 0 &&
    tier !== 'studio';
  const actionLabel = !hasSub
    ? `Start ${tierLabel(tier)}`
    : sameTarget
      ? 'Current plan'
      : blocksMustBeRemoved
        ? 'Remove extra blocks first'
        : tier === plan.tier
          ? blockChange > 0
            ? `Add ${plural(blockChange, 'extra block')}`
            : `Remove ${plural(Math.abs(blockChange), 'extra block')}`
          : priceDifference > 0
            ? `Upgrade to ${tierLabel(tier)}`
            : priceDifference < 0
              ? `Downgrade to ${tierLabel(tier)}`
              : `Change to ${tierLabel(tier)}`;
  const summaryTier =
    selectedBlocks > 0
      ? `${tierLabel(tier)} with ${plural(selectedBlocks, 'extra block')}`
      : tierLabel(tier);
  const diffNote =
    hasSub && priceDifference !== 0 ? (
      <>
        {' '}
        ·{' '}
        <span className="nw">
          {money(Math.abs(priceDifference))}{' '}
          {priceDifference > 0 ? 'more' : 'less'} per month
        </span>
      </>
    ) : null;
  const renewDate = plan.current_period_end
    ? accountDate(plan.current_period_end)
    : null;
  const note = pickerDisabled
    ? 'The service plan is restricted. The plan cannot be changed right now.'
    : !hasSub
      ? 'You will go to a hosted payment page to start the plan. Nothing is charged until you pay there.'
      : sameTarget
        ? null
        : blocksMustBeRemoved
          ? 'Remove Studio extra blocks before changing to another plan.'
          : tier === plan.tier && blockChange > 0
            ? 'Adding a Studio extra block opens a hosted payment page. Your current plan stays active until it is confirmed.'
            : tier === plan.tier && blockChange < 0
              ? `Extra blocks are removed ${
                  renewDate ?? 'at the end of the current billing period'
                }. You keep the block until then.`
              : priceDifference > 0
                ? 'Changing plans opens a hosted payment page. Your current plan stays active until the change is confirmed.'
                : `Downgrades start ${
                    renewDate ?? 'at the end of the current billing period'
                  }. You keep your current capacity until then.`;
  const pending = plan.pending_change;
  const pendingPrice = pending
    ? planPriceMinor(pending.tier, pending.studio_extra_blocks)
    : 0;
  const pausedCount =
    plan.restricted_services.length > 0
      ? plan.restricted_services.length
      : plan.restricted_service_count;
  const pausedNames = plan.restricted_services
    .map((service) => `${service.name} (${service.project_name})`)
    .join(', ');

  function setBlockCount(next: number) {
    const clamped = Math.max(minBlocks, Math.min(maxBlocks, next));
    setBlocks(clamped);
    setBlocksInput(String(clamped));
    setBlocksError(false);
  }

  function onBlocksInput(raw: string) {
    if (/^\d+$/.test(raw)) {
      const next = Number(raw);
      if (Number.isInteger(next) && next >= minBlocks && next <= maxBlocks) {
        setBlocks(next);
        setBlocksInput(String(next));
        setBlocksError(false);
        return;
      }
    }
    setBlocksInput(String(blocks));
    setBlocksError(true);
  }

  async function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (pickerDisabled || sameTarget || blocksMustBeRemoved || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (hasSub) {
        const change = await api.changeServicePlan({
          tier,
          studio_extra_blocks: selectedBlocks,
        });
        onChanged();
        if (typeof window !== 'undefined' && change.checkout_url)
          window.location.assign(change.checkout_url);
      } else {
        const checkout = await api.startServicePlanCheckout({
          tier,
          studio_extra_blocks: selectedBlocks,
        });
        onChanged();
        if (typeof window !== 'undefined' && checkout.checkout_url)
          window.location.assign(checkout.checkout_url);
      }
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const renewsAt = plan.current_period_end ?? pending?.effective_at;

  return (
    <>
      <AccountHead title="Plan" navigate={navigate} />
      <div className="sect first">
        <div className="k">Current plan</div>
        <div className="v">
          {hasSub ? (
            <>
              <b>{tierLabel(plan.tier)}</b> · {money(plan.price_minor)}
              /month <span className={`st ${stamp.tone}`}>{stamp.label}</span>
            </>
          ) : (
            <>
              <b>No subscription</b> <span className="st draft">Free</span>
              <div className="mut">
                Choose a plan to publish live services and sandbox projects.
              </div>
            </>
          )}
        </div>
      </div>
      {hasSub && plan.status === 'past_due' && plan.grace_ends_at ? (
        <div className="sect">
          <div className="k">Grace ends</div>
          <div className="v">
            {accountDate(plan.grace_ends_at)}{' '}
            <span className="mut">· live services keep running until then</span>
          </div>
        </div>
      ) : hasSub && renewsAt ? (
        <div className="sect">
          <div className="k">Renews</div>
          <div className="v">
            {accountDate(renewsAt)}
            {pending ? (
              <span className="mut">
                {` · then ${tierLabel(pending.tier)} · ${money(
                  pendingPrice,
                )}/month`}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
      {pausedCount > 0 ? (
        <div className="sect">
          <div className="k">Paused services</div>
          <div className="v">
            <b>
              {plural(pausedCount, 'live service')}
              {':'}
            </b>{' '}
            {pausedNames}{' '}
            <span className="mut">· they return when the plan covers them</span>
          </div>
        </div>
      ) : null}
      {hasSub ? (
        <>
          <div className="grouplab">
            <span>What it covers</span>
          </div>
          <div className="sect">
            <div className="k">Live services</div>
            <div className="v">
              {plan.live_services} of {plan.live_service_limit} used{' '}
              <span className="mut">
                · {plan.available_live_services} available
              </span>
            </div>
          </div>
          <div className="sect">
            <div className="k">Sandbox projects</div>
            <div className="v">
              {plan.sandbox_projects} of {plan.sandbox_limit} used
            </div>
          </div>
          {plan.studio_extra_blocks > 0 ? (
            <div className="sect">
              <div className="k">Extra blocks</div>
              <div className="v">
                {plural(plan.studio_extra_blocks, 'Studio block')}{' '}
                <span className="mut">
                  · adds {extraBlockLiveServices} live services and{' '}
                  {extraBlockSandboxProjects} sandbox project
                </span>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
      <div className="grouplab">
        <span>{hasSub ? 'Change plan' : 'Choose a plan'}</span>
      </div>
      <form className="planpick" onSubmit={(event) => void submit(event)}>
        <fieldset disabled={pickerDisabled}>
          <legend className="vh">
            {hasSub ? 'Change plan' : 'Choose a plan'}
          </legend>
          {tierOptions.map((option) => {
            const optionId = `plan-${option.tier}`;
            const studio = option.tier === 'studio';
            const optionPrice = studio
              ? planPriceMinor('studio', blocks)
              : option.priceMinor;
            return (
              <div className="planopt" key={option.tier}>
                <input
                  type="radio"
                  id={optionId}
                  name="tier"
                  value={option.tier}
                  checked={tier === option.tier}
                  disabled={pickerDisabled}
                  aria-labelledby={`${optionId}-name ${optionId}-price`}
                  onChange={() => {
                    setTier(option.tier);
                    setBlocksError(false);
                  }}
                />
                <label className="mark" htmlFor={optionId} aria-hidden="true" />
                <label className="ptext" htmlFor={optionId}>
                  <span className="pname" id={`${optionId}-name`}>
                    {option.label}
                    {hasSub && option.tier === plan.tier ? (
                      <>
                        {' '}
                        <span className="st done">Current plan</span>
                      </>
                    ) : null}
                  </span>
                  <span className="pprice" id={`${optionId}-price`}>
                    <span data-amt>{`$${optionPrice / 100}`}</span>
                    <span>/month</span>
                  </span>
                  <span className="pdesc">{optionLabel(option)}</span>
                </label>
                {studio ? (
                  <div className="planx">
                    <label className="planx-lab" htmlFor={studioBlocksId}>
                      Extra blocks
                    </label>
                    <button
                      type="button"
                      className="step"
                      aria-label="Remove one extra block"
                      disabled={
                        pickerDisabled || !blocksEditable || blocks <= minBlocks
                      }
                      onClick={() => setBlockCount(blocks - 1)}
                    >
                      −
                    </button>
                    <input
                      className="stepn"
                      id={studioBlocksId}
                      type="number"
                      inputMode="numeric"
                      min={minBlocks}
                      max={maxBlocks}
                      step="1"
                      value={blocksInput}
                      disabled={pickerDisabled || !blocksEditable}
                      aria-invalid={blocksError || undefined}
                      onChange={(event) => onBlocksInput(event.target.value)}
                    />
                    <button
                      type="button"
                      className="step"
                      aria-label="Add one extra block"
                      disabled={
                        pickerDisabled || !blocksEditable || blocks >= maxBlocks
                      }
                      onClick={() => setBlockCount(blocks + 1)}
                    >
                      +
                    </button>
                    <span className="planx-note">
                      {blocksEditable
                        ? `${money(extraBlockPriceMinor)}/month each · adds ${extraBlockLiveServices} live services and ${extraBlockSandboxProjects} sandbox project`
                        : 'Studio extra blocks can be added after Studio is active.'}
                    </span>
                    <span
                      className="planx-err"
                      role="alert"
                      hidden={!blocksError}
                    >
                      {blocksError
                        ? 'Change one Studio extra block at a time.'
                        : ''}
                    </span>
                  </div>
                ) : null}
              </div>
            );
          })}
        </fieldset>
        <div className="planfoot">
          <div className="pf-sum">
            <span className="pf-lab">Selected</span>{' '}
            <b>
              {summaryTier} ·{' '}
              <span className="nw">{money(newPriceMinor)}/month</span>
              {diffNote}
            </b>
          </div>
          <div className="acts">
            <button
              type="submit"
              className="btn"
              disabled={
                pickerDisabled || sameTarget || blocksMustBeRemoved || busy
              }
              aria-busy={busy || undefined}
            >
              {actionLabel}
            </button>
          </div>
          {note ? <p className="pf-note">{note}</p> : null}
        </div>
      </form>
      <ErrorNote
        error={error}
        label={
          hasSub ? 'Could not change your plan' : 'Could not start checkout'
        }
      />
    </>
  );
}

export function AccountNotificationsPage({
  notification,
  loadError,
  onSaved,
  navigate,
}: {
  notification: NotificationView | null;
  loadError: unknown;
  onSaved: (next: NotificationView) => void;
  navigate: Navigate;
}) {
  const [mode, setMode] = useState<'view' | 'edit' | 'confirmRemove'>('view');
  const [draft, setDraft] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  const email = notification?.email ?? null;

  function beginEdit() {
    setDraft('');
    setFieldError(null);
    setSaveError(null);
    setSaved(null);
    setMode('edit');
  }

  function cancelEdit() {
    setDraft('');
    setFieldError(null);
    setSaveError(null);
    setMode('view');
  }

  async function save(event: SyntheticEvent) {
    event.preventDefault();
    if (busy) return;
    const value = draft.trim();
    if (
      value.length === 0 ||
      value.length > 320 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
    ) {
      setFieldError('Enter a valid email address.');
      return;
    }
    setBusy(true);
    setFieldError(null);
    setSaveError(null);
    try {
      const result = await api.setNotification(value);
      onSaved(result);
      setSaved(result.email);
      setDraft('');
      setMode('view');
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 400) {
        setFieldError('Enter a valid email address.');
      } else {
        setSaveError(failure);
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (busy) return;
    setBusy(true);
    setSaveError(null);
    try {
      const result = await api.setNotification(null);
      onSaved(result);
      setSaved(null);
      setDraft('');
      setMode('view');
    } catch (failure) {
      setSaveError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <AccountHead title="Notifications" navigate={navigate} />
      {!notification ? (
        loadError ? (
          <ErrorNote
            error={loadError}
            label="Could not read your notification email"
          />
        ) : (
          <LoadingNote
            what="your notification email"
            layout="sections"
            rows={1}
          />
        )
      ) : mode === 'edit' ? (
        <form
          className="sect first"
          noValidate
          onSubmit={(event) => void save(event)}
        >
          <div className="k">Email</div>
          <div className="v">
            <div className="field">
              <span>
                <label htmlFor="acct-email">New notification email</label>
              </span>
              <input
                id="acct-email"
                type="email"
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setFieldError(null);
                }}
                placeholder="you@example.com"
                autoComplete="email"
                aria-invalid={fieldError ? true : undefined}
                aria-describedby={fieldError ? 'acct-email-err' : undefined}
              />
              {fieldError ? (
                <div className="note err" id="acct-email-err" role="alert">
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
                Save email
              </button>
              <button
                type="button"
                className="lnk quiet"
                disabled={busy}
                onClick={cancelEdit}
              >
                Cancel
              </button>
            </div>
            <ErrorNote
              error={saveError}
              label="Could not save your notification email"
            />
          </div>
        </form>
      ) : email ? (
        <div className="sect first">
          <div className="k">Notification email</div>
          <div className="v">
            <div className="emailnow">{email}</div>
            {saved ? <div className="mut">{`Saved as ${saved}.`}</div> : null}
            <div className="mut">
              Platform alerts for this account go here. Buyers never see this
              address.
            </div>
            {mode === 'confirmRemove' ? (
              <div className="acts">
                <span className="confirmq">Platform alerts will stop.</span>
                <button
                  type="button"
                  className="lnk dngr"
                  disabled={busy}
                  aria-busy={busy || undefined}
                  onClick={() => void remove()}
                >
                  Remove email
                </button>
                <button
                  type="button"
                  className="lnk quiet"
                  disabled={busy}
                  onClick={() => {
                    setSaveError(null);
                    setMode('view');
                  }}
                >
                  Keep email
                </button>
              </div>
            ) : (
              <div className="acts">
                <button type="button" className="lnk" onClick={beginEdit}>
                  Change email
                </button>
                <button
                  type="button"
                  className="lnk quiet"
                  onClick={() => {
                    setSaveError(null);
                    setMode('confirmRemove');
                  }}
                >
                  Remove email
                </button>
              </div>
            )}
            <ErrorNote
              error={saveError}
              label="Could not remove your notification email"
            />
          </div>
        </div>
      ) : (
        <div className="sect first">
          <div className="k">Notification email</div>
          <div className="v">
            <div className="emailnow">No email set</div>
            <div className="mut">
              Platform alerts are off. Add an email to receive them.
            </div>
            <div className="acts">
              <button type="button" className="lnk" onClick={beginEdit}>
                Add email
              </button>
            </div>
            <ErrorNote
              error={saveError}
              label="Could not save your notification email"
            />
          </div>
        </div>
      )}
    </>
  );
}

export function AccountIdentityPage({
  creatorId,
  navigate,
  onSignOut,
}: {
  creatorId: string;
  navigate: Navigate;
  onSignOut: () => void;
}) {
  return (
    <>
      <AccountHead title="Identity" navigate={navigate} />
      <div className="sect first">
        <div className="k">Account ID</div>
        <div className="v">
          <span className="mono">{creatorId}</span>
          <div className="mut">
            The platform operator uses this ID for your account.
          </div>
        </div>
      </div>
      <div className="sect">
        <div className="k">Sign-in</div>
        <div className="v">
          Managed by the platform operator.
          <div className="mut">
            The console does not list your sign-in methods.
          </div>
        </div>
      </div>
      <div className="sect">
        <div className="k">Sign out</div>
        <div className="v">
          Sign out of the creator console. You will need to sign in again.
          <div className="acts">
            <button type="button" className="lnk" onClick={onSignOut}>
              Sign out
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
