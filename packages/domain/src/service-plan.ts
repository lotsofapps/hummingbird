export const servicePlanPriceMinor = 500;
export const servicePlanPriceCurrency = 'USD';
export const servicePlanGraceMs = 7 * 24 * 60 * 60 * 1000;
export const servicePlanLaunchGraceMs = 14 * 24 * 60 * 60 * 1000;

export type ServicePlanStatus =
  'active' | 'past_due' | 'restricted' | 'canceled';

export type ServicePlanProject = {
  id: string;
  name: string;
  environment: 'sandbox' | 'live';
  stage: 'draft' | 'published' | 'archived';
  madeLiveAt: Date | null;
  createdAt: Date;
};

export type ServicePlanState = {
  status: ServicePlanStatus;
  paidLiveSlots: number;
  graceEndsAt: Date | null;
  launchGraceEndsAt: Date | null;
};

export function activePlanStatus(status: ServicePlanStatus): boolean {
  return status === 'active' || status === 'past_due';
}

/** A past-due plan becomes restricted once its 7-day grace has ended. */
export function effectivePlanStatus(
  plan: Pick<ServicePlanState, 'status' | 'graceEndsAt'>,
  now: Date,
): ServicePlanStatus {
  if (
    plan.status === 'past_due' &&
    plan.graceEndsAt !== null &&
    plan.graceEndsAt.getTime() <= now.getTime()
  )
    return 'restricted';
  return plan.status;
}

export function sandboxLimit(plan: ServicePlanState, now: Date): number {
  return activePlanStatus(effectivePlanStatus(plan, now))
    ? 1 + plan.paidLiveSlots
    : 1;
}

export function liveProjects(
  projects: readonly ServicePlanProject[],
): ServicePlanProject[] {
  return projects.filter(
    (project) => project.environment === 'live' && project.stage !== 'archived',
  );
}

export function inLaunchGrace(plan: ServicePlanState, now: Date): boolean {
  return plan.launchGraceEndsAt !== null && plan.launchGraceEndsAt > now;
}

/** The serving live count before launch grace ends is every live project. */
export function allowedLiveSlots(
  plan: ServicePlanState,
  projects: readonly ServicePlanProject[],
  now: Date,
): number {
  if (inLaunchGrace(plan, now)) return liveProjects(projects).length;
  return activePlanStatus(effectivePlanStatus(plan, now))
    ? plan.paidLiveSlots
    : 0;
}

/** Oldest live projects serve first; newest excess projects are restricted. */
export function restrictedProjectIds(
  plan: ServicePlanState,
  projects: readonly ServicePlanProject[],
  now: Date,
): Set<string> {
  const ordered = [...liveProjects(projects)].sort((left, right) => {
    const leftAt = (left.madeLiveAt ?? left.createdAt).getTime();
    const rightAt = (right.madeLiveAt ?? right.createdAt).getTime();
    if (leftAt !== rightAt) return leftAt - rightAt;
    return left.id.localeCompare(right.id);
  });
  const allowed = allowedLiveSlots(plan, projects, now);
  return new Set(
    ordered.slice(Math.max(0, allowed)).map((project) => project.id),
  );
}

export function availableLiveSlots(
  plan: ServicePlanState,
  projects: readonly ServicePlanProject[],
  now: Date,
): number {
  if (!activePlanStatus(effectivePlanStatus(plan, now))) return 0;
  return Math.max(0, plan.paidLiveSlots - liveProjects(projects).length);
}

export function graceEndAfterFailure(failedAt: Date): Date {
  return new Date(failedAt.getTime() + servicePlanGraceMs);
}
