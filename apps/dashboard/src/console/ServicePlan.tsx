import { useState, type FormEvent } from 'react';
import type { ProjectView, ServicePlanView } from '@hummingbird/contracts';
import { api } from '../api';
import { ErrorNote } from './ui';

function planActive(plan: ServicePlanView): boolean {
  return plan.status === 'active' || plan.status === 'past_due';
}

export function ServicePlanBanner({ plan }: { plan: ServicePlanView | null }) {
  if (!plan || plan.notices.length === 0) return null;
  return (
    <div className="splan-banner" role="status" data-service-plan-notices>
      {plan.notices.map((notice) => (
        <p key={notice.code} data-notice={notice.code}>
          {notice.message}
        </p>
      ))}
    </div>
  );
}

export function ServicePlanSummary({
  plan,
  onChanged,
}: {
  plan: ServicePlanView;
  onChanged?: () => void;
}) {
  const [slots, setSlots] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const canBuy = planActive(plan);

  async function buy(event: FormEvent) {
    event.preventDefault();
    const liveSlots = Number(slots);
    if (!Number.isSafeInteger(liveSlots) || liveSlots <= 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const checkout = await api.startServicePlanCheckout({
        live_slots: liveSlots,
      });
      onChanged?.();
      if (typeof window !== 'undefined')
        window.location.assign(checkout.checkout_url);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="splan-summary" data-service-plan>
      <div className="sect first">
        <div className="k">Service plan</div>
        <div className="v">
          <div>
            Status: <b>{plan.status}</b>
          </div>
          <div>
            Paid live slots: {plan.paid_live_slots} · Available live slots:{' '}
            {plan.available_live_slots}
          </div>
          <div>
            Live projects: {plan.live_projects} · Sandbox projects:{' '}
            {plan.sandbox_projects}
          </div>
          <div data-sandbox-limit>Sandbox limit: {plan.sandbox_limit}</div>
          {plan.locked_projects > 0 ? (
            <div>Locked projects: {plan.locked_projects}</div>
          ) : null}
          {plan.current_period_end ? (
            <div className="mut">
              Current period ends {plan.current_period_end}
            </div>
          ) : null}
          {plan.grace_ends_at ? (
            <div className="mut">Payment grace ends {plan.grace_ends_at}</div>
          ) : null}
          {plan.launch_grace_ends_at ? (
            <div className="mut">
              Launch grace ends {plan.launch_grace_ends_at}
            </div>
          ) : null}
          {plan.notices.length > 0 ? (
            <div className="splan-notices">
              {plan.notices.map((notice) => (
                <p key={notice.code}>{notice.message}</p>
              ))}
            </div>
          ) : null}
          <form className="acts" onSubmit={buy}>
            <label>
              Live slots
              <input
                type="number"
                min="1"
                step="1"
                value={slots}
                onChange={(event) => setSlots(event.target.value)}
                aria-label="Live slots"
              />
            </label>
            <button
              type="submit"
              className="lnk"
              disabled={!canBuy || busy}
              aria-busy={busy || undefined}
              title={canBuy ? undefined : 'The service plan is restricted.'}
            >
              Buy live slots
            </button>
          </form>
          {!canBuy ? (
            <span className="quiet">The service plan is restricted.</span>
          ) : null}
          <ErrorNote error={error} />
        </div>
      </div>
    </div>
  );
}

export function PromoteProjectControl({
  project,
  plan,
  onPromoted,
}: {
  project: ProjectView;
  plan: ServicePlanView | null;
  onPromoted?: (project: ProjectView) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (project.environment !== 'sandbox' || project.state !== 'live')
    return null;
  const active = plan ? planActive(plan) : false;
  const hasSlot = active && (plan?.available_live_slots ?? 0) > 0;
  const reason = !plan
    ? 'The service plan is unavailable.'
    : !active
      ? 'The service plan is restricted. Buy live slots once payment is active.'
      : !hasSlot
        ? 'No live slot is available. Buy a live slot first.'
        : null;

  async function promote() {
    if (!hasSlot || busy) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.promoteProject(project.id);
      onPromoted?.(updated);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sect" data-promote-project>
      <div className="k">Environment</div>
      <div className="v">
        Sandbox{' '}
        <span className="mut">
          set up and test it; it cannot sell until it is live
        </span>
        <div className="acts">
          <button
            type="button"
            className="lnk"
            disabled={!hasSlot || busy}
            aria-busy={busy || undefined}
            title={reason ?? undefined}
            onClick={() => void promote()}
          >
            Promote to live
          </button>
          {reason ? <span className="quiet">{reason}</span> : null}
        </div>
        <ErrorNote error={error} />
      </div>
    </div>
  );
}
