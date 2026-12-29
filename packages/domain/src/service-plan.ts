export const servicePlanPriceCurrency = 'USD';
export const servicePlanGraceMs = 7 * 24 * 60 * 60 * 1000;
export const servicePlanLaunchGraceMs = 14 * 24 * 60 * 60 * 1000;
export const servicePlanProrationMinimumMinor = 70;
export const servicePlanImmediateChangeLeadMs = 24 * 60 * 60 * 1000;

export type ServicePlanStatus =
  'active' | 'past_due' | 'restricted' | 'canceled';

export type PaidServicePlanTier = 'starter' | 'builder' | 'studio';
export type ServicePlanTier = 'free' | PaidServicePlanTier;

export type ServicePlanTierDefinition = {
  priceMinor: number;
  liveServiceLimit: number;
  sandboxLimit: number;
};

export const servicePlanTierDefinitions: Record<
  ServicePlanTier,
  ServicePlanTierDefinition
> = {
  free: { priceMinor: 0, liveServiceLimit: 0, sandboxLimit: 1 },
  starter: { priceMinor: 500, liveServiceLimit: 1, sandboxLimit: 2 },
  builder: { priceMinor: 1000, liveServiceLimit: 3, sandboxLimit: 4 },
  studio: { priceMinor: 2000, liveServiceLimit: 10, sandboxLimit: 6 },
};

export const studioExtraBlockPriceMinor = 500;
export const studioExtraBlockLiveServices = 5;
export const studioExtraBlockSandboxProjects = 1;

export function isPaidServicePlanTier(
  value: string,
): value is PaidServicePlanTier {
  return value === 'starter' || value === 'builder' || value === 'studio';
}

export function normalizeStudioExtraBlocks(
  tier: ServicePlanTier,
  blocks: number | null | undefined,
): number {
  if (tier !== 'studio') return 0;
  const value = blocks ?? 0;
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

export function servicePlanTierPriceMinor(
  tier: ServicePlanTier,
  studioExtraBlocks = 0,
): number {
  const blocks = normalizeStudioExtraBlocks(tier, studioExtraBlocks);
  return (
    servicePlanTierDefinitions[tier].priceMinor +
    blocks * studioExtraBlockPriceMinor
  );
}

export function servicePlanTierLiveLimit(
  tier: ServicePlanTier,
  studioExtraBlocks = 0,
): number {
  const blocks = normalizeStudioExtraBlocks(tier, studioExtraBlocks);
  return (
    servicePlanTierDefinitions[tier].liveServiceLimit +
    blocks * studioExtraBlockLiveServices
  );
}

export function servicePlanTierSandboxLimit(
  tier: ServicePlanTier,
  studioExtraBlocks = 0,
): number {
  const blocks = normalizeStudioExtraBlocks(tier, studioExtraBlocks);
  return (
    servicePlanTierDefinitions[tier].sandboxLimit +
    blocks * studioExtraBlockSandboxProjects
  );
}

export type ServicePlanProject = {
  id: string;
  name: string;
  status: 'sandbox' | 'live' | 'archived';
  madeLiveAt: Date | null;
  createdAt: Date;
};

export type ServicePlanService = {
  id: string;
  projectId: string;
  name: string;
  createdAt: Date;
};

export type ServicePlanLiveService = ServicePlanService & {
  projectName: string;
  liveSince: Date;
};

export type ServicePlanState = {
  status: ServicePlanStatus;
  tier: ServicePlanTier;
  studioExtraBlocks: number;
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

export function planIsActive(
  plan: Pick<ServicePlanState, 'status' | 'graceEndsAt'>,
  now: Date,
): boolean {
  return activePlanStatus(effectivePlanStatus(plan, now));
}

export function liveServiceLimit(
  plan: Pick<
    ServicePlanState,
    'status' | 'tier' | 'studioExtraBlocks' | 'graceEndsAt'
  >,
  now: Date,
): number {
  if (!planIsActive(plan, now)) return 0;
  return servicePlanTierLiveLimit(plan.tier, plan.studioExtraBlocks);
}

export function sandboxLimit(
  plan: Pick<
    ServicePlanState,
    'status' | 'tier' | 'studioExtraBlocks' | 'graceEndsAt'
  >,
  now: Date,
): number {
  if (!planIsActive(plan, now)) return 1;
  return servicePlanTierSandboxLimit(plan.tier, plan.studioExtraBlocks);
}

export function liveProjects(
  projects: readonly ServicePlanProject[],
): ServicePlanProject[] {
  return projects.filter((project) => project.status === 'live');
}

export function inLaunchGrace(
  plan: Pick<ServicePlanState, 'launchGraceEndsAt'>,
  now: Date,
): boolean {
  return plan.launchGraceEndsAt !== null && plan.launchGraceEndsAt > now;
}

/**
 * Every service listed on a live, non-archived project counts toward live
 * service capacity, even when no offer references it.
 */
export function liveServices(
  projects: readonly ServicePlanProject[],
  services: readonly ServicePlanService[],
): ServicePlanLiveService[] {
  const live = new Map(
    liveProjects(projects).map((project) => [project.id, project]),
  );
  return services.flatMap((service) => {
    const project = live.get(service.projectId);
    if (!project) return [];
    const projectLiveAt = project.madeLiveAt ?? project.createdAt;
    return [
      {
        ...service,
        projectName: project.name,
        liveSince:
          projectLiveAt.getTime() >= service.createdAt.getTime()
            ? projectLiveAt
            : service.createdAt,
      },
    ];
  });
}

export function orderedLiveServices(
  projects: readonly ServicePlanProject[],
  services: readonly ServicePlanService[],
): ServicePlanLiveService[] {
  return [...liveServices(projects, services)].sort((left, right) => {
    const leftAt = left.liveSince.getTime();
    const rightAt = right.liveSince.getTime();
    if (leftAt !== rightAt) return leftAt - rightAt;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}

/**
 * The serving limit before launch grace ends is every live service. After
 * launch grace, an active plan serves its tier limit (0 when inactive).
 */
export function allowedLiveServices(
  plan: ServicePlanState,
  projects: readonly ServicePlanProject[],
  services: readonly ServicePlanService[],
  now: Date,
): number {
  if (inLaunchGrace(plan, now)) return liveServices(projects, services).length;
  return planIsActive(plan, now)
    ? servicePlanTierLiveLimit(plan.tier, plan.studioExtraBlocks)
    : 0;
}

/** Oldest live services serve first; newest excess services are restricted. */
export function restrictedServiceIds(
  plan: ServicePlanState,
  projects: readonly ServicePlanProject[],
  services: readonly ServicePlanService[],
  now: Date,
): Set<string> {
  const ordered = orderedLiveServices(projects, services);
  const allowed = allowedLiveServices(plan, projects, services, now);
  return new Set(
    ordered.slice(Math.max(0, allowed)).map((service) => service.id),
  );
}

export function availableLiveServices(
  plan: ServicePlanState,
  projects: readonly ServicePlanProject[],
  services: readonly ServicePlanService[],
  now: Date,
): number {
  if (!planIsActive(plan, now)) return 0;
  const limit = servicePlanTierLiveLimit(plan.tier, plan.studioExtraBlocks);
  return Math.max(0, limit - liveServices(projects, services).length);
}

export function projectWithinLiveServices(
  project: ServicePlanProject,
  restrictedServiceIds: ReadonlySet<string>,
  services: readonly ServicePlanService[],
): boolean {
  if (project.status !== 'live') return true;
  const projectServices = services.filter(
    (service) => service.projectId === project.id,
  );
  if (projectServices.length === 0) return true;
  return projectServices.some(
    (service) => !restrictedServiceIds.has(service.id),
  );
}

export function offerWithinLiveServices(
  serviceId: string | null | undefined,
  restrictedServiceIds: ReadonlySet<string>,
): boolean {
  if (!serviceId) return true;
  return !restrictedServiceIds.has(serviceId);
}

export function graceEndAfterFailure(failedAt: Date): Date {
  return new Date(failedAt.getTime() + servicePlanGraceMs);
}

/**
 * Estimate the prorated charge for an upgrade over the remaining part of the
 * current billing period. The result is clamped to [0, priceDiffMinor].
 */
export function estimatedProrationMinor(input: {
  currentTier: ServicePlanTier;
  currentStudioExtraBlocks: number;
  newTier: ServicePlanTier;
  newStudioExtraBlocks: number;
  periodStart: Date | null;
  periodEnd: Date | null;
  now: Date;
}): number {
  const priceDiff =
    servicePlanTierPriceMinor(input.newTier, input.newStudioExtraBlocks) -
    servicePlanTierPriceMinor(
      input.currentTier,
      input.currentStudioExtraBlocks,
    );
  if (priceDiff <= 0) return 0;
  const start = input.periodStart?.getTime();
  const end = input.periodEnd?.getTime();
  if (start === undefined || end === undefined || end <= start) return 0;
  const now = Math.min(end, Math.max(start, input.now.getTime()));
  const remaining = end - now;
  const estimate = Math.round((priceDiff * remaining) / (end - start));
  return Math.min(priceDiff, Math.max(0, estimate));
}

export type ServicePlanChangeTiming = 'immediate' | 'next_period';

export function upgradeChangeTiming(input: {
  estimatedMinor: number;
  periodEnd: Date | null;
  now: Date;
}): ServicePlanChangeTiming {
  if (input.estimatedMinor < servicePlanProrationMinimumMinor)
    return 'next_period';
  if (!input.periodEnd) return 'next_period';
  return input.periodEnd.getTime() - input.now.getTime() >=
    servicePlanImmediateChangeLeadMs
    ? 'immediate'
    : 'next_period';
}
