import { useState } from 'react';
import type {
  PaidServicePlanTier,
  ProjectView,
  ServicePlanView,
} from '@hummingbird/contracts';
import { api } from '../api';
import { ErrorNote } from './ui';

export const tierOptions: Array<{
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

export const extraBlockPriceMinor = 500;
export const extraBlockLiveServices = 5;
export const extraBlockSandboxProjects = 1;

export function money(minor: number): string {
  return `$${(minor / 100).toFixed(2)}`;
}

export function tierLabel(tier: ServicePlanView['tier']): string {
  return tier === 'free'
    ? 'Free'
    : (tierOptions.find((option) => option.tier === tier)?.label ?? tier);
}

export function planActive(plan: ServicePlanView): boolean {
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
      ? 'The service plan is restricted. Choose a plan to go live.'
      : !ready
        ? `This project has ${serviceCount} live service(s), but your plan has ${available} available. Choose a larger plan or add Studio blocks.`
        : null;
  return { ready, reason };
}

export function planPriceMinor(
  tier: PaidServicePlanTier,
  blocks: number,
): number {
  const base =
    tierOptions.find((option) => option.tier === tier)?.priceMinor ?? 0;
  return base + (tier === 'studio' ? blocks * extraBlockPriceMinor : 0);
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
  if (project.status !== 'sandbox') return null;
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
      <div className="k">Status</div>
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
            Go live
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
