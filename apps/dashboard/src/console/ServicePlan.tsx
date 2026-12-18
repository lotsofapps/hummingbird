import { useState, type FormEvent } from 'react';
import type {
  PaidServicePlanTier,
  ProjectView,
  ServicePlanView,
} from '@hummingbird/contracts';
import { api } from '../api';
import { ErrorNote } from './ui';

const tierOptions: Array<{
  tier: PaidServicePlanTier;
  label: string;
  priceMinor: number;
  liveServices: number;
  sandboxProjects: number;
}> = [
  {
    tier: 'starter',
    label: 'Starter',
    priceMinor: 500,
    liveServices: 1,
    sandboxProjects: 2,
  },
  {
    tier: 'builder',
    label: 'Builder',
    priceMinor: 1000,
    liveServices: 3,
    sandboxProjects: 4,
  },
  {
    tier: 'studio',
    label: 'Studio',
    priceMinor: 2000,
    liveServices: 10,
    sandboxProjects: 6,
  },
];

const extraBlockPriceMinor = 500;
const extraBlockLiveServices = 5;
const extraBlockSandboxProjects = 1;

function money(minor: number): string {
  return `$${(minor / 100).toFixed(2)}`;
}

function tierLabel(tier: ServicePlanView['tier']): string {
  return tier === 'free'
    ? 'Free'
    : (tierOptions.find((option) => option.tier === tier)?.label ?? tier);
}

function planActive(plan: ServicePlanView): boolean {
  return plan.status === 'active' || plan.status === 'past_due';
}

export function goLiveGate(
  plan: ServicePlanView | null,
  serviceCount: number,
): { ready: boolean; reason: string | null } {
  const active = plan ? planActive(plan) : false;
  const available = plan?.available_live_services ?? 0;
  const ready = active && available >= serviceCount;
  const reason = !plan
    ? 'The service plan is unavailable.'
    : !active
      ? 'The service plan is restricted. Choose a plan to promote this project.'
      : !ready
        ? `This project has ${serviceCount} live service(s), but your plan has ${available} available. Choose a larger plan or add Studio blocks.`
        : null;
  return { ready, reason };
}

function planPriceMinor(tier: PaidServicePlanTier, blocks: number): number {
  const base =
    tierOptions.find((option) => option.tier === tier)?.priceMinor ?? 0;
  return base + (tier === 'studio' ? blocks * extraBlockPriceMinor : 0);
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
  const [tier, setTier] = useState<PaidServicePlanTier>(
    plan.tier === 'free' ? 'starter' : plan.tier,
  );
  const [blocks, setBlocks] = useState(plan.studio_extra_blocks);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const canBuy = planActive(plan);
  const hasSubscription = Boolean(plan.paddle_subscription_id);
  const selectedBlocks = tier === 'studio' ? blocks : 0;
  const newPriceMinor = planPriceMinor(tier, selectedBlocks);
  const priceDifference = newPriceMinor - plan.price_minor;
  const sameTarget =
    tier === plan.tier && selectedBlocks === plan.studio_extra_blocks;
  const isUpgrade = priceDifference > 0;
  const actionLabel = !hasSubscription
    ? `Start ${tierLabel(tier)}`
    : sameTarget
      ? 'Current plan'
      : isUpgrade
        ? `Upgrade to ${tierLabel(tier)}`
        : `Downgrade to ${tierLabel(tier)}`;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canBuy || sameTarget || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (hasSubscription) {
        await api.changeServicePlan({
          tier,
          studio_extra_blocks: selectedBlocks,
        });
        onChanged?.();
      } else {
        const checkout = await api.startServicePlanCheckout({
          tier,
          studio_extra_blocks: selectedBlocks,
        });
        onChanged?.();
        if (typeof window !== 'undefined')
          window.location.assign(checkout.checkout_url);
      }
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
            Plan: <b>{tierLabel(plan.tier)}</b> · {money(plan.price_minor)}
            /month
          </div>
          <div>
            Status: <b>{plan.status}</b>
          </div>
          <div>
            Live services: {plan.live_services} of {plan.live_service_limit} ·
            Available: {plan.available_live_services}
          </div>
          {plan.tier === 'studio' || plan.studio_extra_blocks > 0 ? (
            <div data-studio-blocks>
              Studio extra blocks: {plan.studio_extra_blocks} (+
              {plan.studio_extra_blocks * extraBlockLiveServices} live services,
              +{plan.studio_extra_blocks * extraBlockSandboxProjects} sandbox
              projects)
            </div>
          ) : null}
          <div data-sandbox-limit>
            Sandbox projects: {plan.sandbox_projects} of {plan.sandbox_limit}
          </div>
          {plan.restricted_service_count > 0 ? (
            <div data-restricted-services>
              Restricted live services: {plan.restricted_service_count}
              {plan.restricted_services.length > 0
                ? ` (${plan.restricted_services
                    .map(
                      (service) => `${service.name} in ${service.project_name}`,
                    )
                    .join(', ')})`
                : ''}
            </div>
          ) : null}
          {plan.pending_change ? (
            <div className="mut" data-pending-change>
              Plan change to {tierLabel(plan.pending_change.tier)}
              {plan.pending_change.tier === 'studio' &&
              plan.pending_change.studio_extra_blocks > 0
                ? ` with ${plan.pending_change.studio_extra_blocks} extra block(s)`
                : ''}{' '}
              starts {plan.pending_change.effective_at}
            </div>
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
          <form className="acts" onSubmit={submit}>
            <fieldset>
              <legend>Choose a plan</legend>
              {tierOptions.map((option) => (
                <label key={option.tier}>
                  <input
                    type="radio"
                    name="service-plan-tier"
                    value={option.tier}
                    checked={tier === option.tier}
                    onChange={() => setTier(option.tier)}
                  />
                  {option.label} {money(option.priceMinor)}/month (
                  {option.liveServices} live services, {option.sandboxProjects}{' '}
                  sandbox projects)
                </label>
              ))}
            </fieldset>
            {tier === 'studio' ? (
              <div data-studio-block-stepper>
                <label>
                  Studio extra blocks (+{extraBlockLiveServices} live services,
                  +{extraBlockSandboxProjects} sandbox project each,{' '}
                  {money(extraBlockPriceMinor)}/month)
                  <button
                    type="button"
                    onClick={() => setBlocks((value) => Math.max(0, value - 1))}
                    aria-label="Remove a Studio extra block"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={blocks}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      setBlocks(
                        Number.isSafeInteger(next) && next >= 0 ? next : 0,
                      );
                    }}
                    aria-label="Studio extra blocks"
                  />
                  <button
                    type="button"
                    onClick={() => setBlocks((value) => value + 1)}
                    aria-label="Add a Studio extra block"
                  >
                    +
                  </button>
                </label>
              </div>
            ) : null}
            <div className="mut">
              Selected: {money(newPriceMinor)}/month
              {hasSubscription && !sameTarget
                ? isUpgrade
                  ? ` · ${money(priceDifference)} upgrade charge`
                  : ` · ${money(-priceDifference)} less per month`
                : ''}
            </div>
            {hasSubscription && !sameTarget ? (
              <p className="mut">
                {isUpgrade
                  ? 'Upgrades start now. You pay the prorated difference now; charges under $0.70 go on the next bill.'
                  : `Downgrades start ${
                      plan.current_period_end ??
                      'at the end of the current billing period'
                    }. You keep your current capacity until then.`}
              </p>
            ) : null}
            <button
              type="submit"
              className="lnk"
              disabled={!canBuy || sameTarget || busy}
              aria-busy={busy || undefined}
              title={canBuy ? undefined : 'The service plan is restricted.'}
            >
              {actionLabel}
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
  serviceCount = 0,
  onPromoted,
}: {
  project: ProjectView;
  plan: ServicePlanView | null;
  serviceCount?: number;
  onPromoted?: (project: ProjectView) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (project.mode !== 'sandbox' || project.stage === 'archived') return null;
  const { ready: hasCapacity, reason } = goLiveGate(plan, serviceCount);

  async function promote() {
    if (!hasCapacity || busy) return;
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
            disabled={!hasCapacity || busy}
            aria-busy={busy || undefined}
            title={reason ?? undefined}
            onClick={() => void promote()}
          >
            Promote to live
          </button>
          {reason ? (
            <>
              <span className="quiet">{reason}</span>{' '}
              <a className="lnk" href="/setup" data-upgrade-link>
                Choose a plan
              </a>
            </>
          ) : null}
        </div>
        <ErrorNote error={error} />
      </div>
    </div>
  );
}
