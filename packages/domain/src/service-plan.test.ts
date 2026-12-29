import { describe, expect, it } from 'vitest';
import {
  activePlanStatus,
  allowedLiveServices,
  availableLiveServices,
  effectivePlanStatus,
  estimatedProrationMinor,
  graceEndAfterFailure,
  inLaunchGrace,
  liveServiceLimit,
  liveServices,
  normalizeStudioExtraBlocks,
  offerWithinLiveServices,
  orderedLiveServices,
  planIsActive,
  projectWithinLiveServices,
  restrictedServiceIds,
  sandboxLimit,
  servicePlanTierLiveLimit,
  servicePlanTierPriceMinor,
  servicePlanTierSandboxLimit,
  upgradeChangeTiming,
  type ServicePlanProject,
  type ServicePlanService,
  type ServicePlanState,
} from './service-plan.js';

const at = (iso: string) => new Date(iso);

function plan(overrides: Partial<ServicePlanState> = {}): ServicePlanState {
  return {
    status: 'active',
    tier: 'free',
    studioExtraBlocks: 0,
    graceEndsAt: null,
    launchGraceEndsAt: null,
    ...overrides,
  };
}

function project(
  id: string,
  overrides: Partial<ServicePlanProject> = {},
): ServicePlanProject {
  return {
    id,
    name: id,
    status: 'live',
    madeLiveAt: null,
    createdAt: at('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function service(
  id: string,
  projectId: string,
  createdAt = '2026-01-02T00:00:00Z',
): ServicePlanService {
  return { id, projectId, name: id, createdAt: at(createdAt) };
}

describe('domain service plan tiers and limits', () => {
  it('prices each tier and Studio extra block', () => {
    expect(servicePlanTierPriceMinor('free')).toBe(0);
    expect(servicePlanTierPriceMinor('starter')).toBe(500);
    expect(servicePlanTierPriceMinor('builder')).toBe(1000);
    expect(servicePlanTierPriceMinor('studio')).toBe(2000);
    expect(servicePlanTierPriceMinor('studio', 2)).toBe(3000);
    expect(servicePlanTierPriceMinor('builder', 2)).toBe(1000);
  });

  it('grants tier live and sandbox limits and Studio blocks', () => {
    expect(servicePlanTierLiveLimit('free')).toBe(0);
    expect(servicePlanTierLiveLimit('starter')).toBe(1);
    expect(servicePlanTierLiveLimit('builder')).toBe(3);
    expect(servicePlanTierLiveLimit('studio')).toBe(10);
    expect(servicePlanTierLiveLimit('studio', 2)).toBe(20);
    expect(servicePlanTierLiveLimit('starter', 2)).toBe(1);

    expect(servicePlanTierSandboxLimit('free')).toBe(1);
    expect(servicePlanTierSandboxLimit('starter')).toBe(2);
    expect(servicePlanTierSandboxLimit('builder')).toBe(4);
    expect(servicePlanTierSandboxLimit('studio')).toBe(6);
    expect(servicePlanTierSandboxLimit('studio', 2)).toBe(8);
    expect(servicePlanTierSandboxLimit('builder', 2)).toBe(4);
  });

  it('normalizes invalid or non-Studio blocks to zero', () => {
    expect(normalizeStudioExtraBlocks('studio', 3)).toBe(3);
    expect(normalizeStudioExtraBlocks('studio', null)).toBe(0);
    expect(normalizeStudioExtraBlocks('studio', -1)).toBe(0);
    expect(normalizeStudioExtraBlocks('studio', 1.5)).toBe(0);
    expect(normalizeStudioExtraBlocks('builder', 3)).toBe(0);
  });

  it('keeps capacity through past_due grace, then falls back to Free', () => {
    const now = at('2026-01-10T00:00:00Z');
    const graceEndsAt = at('2026-01-11T00:00:00Z');
    expect(activePlanStatus('active')).toBe(true);
    expect(activePlanStatus('past_due')).toBe(true);
    expect(activePlanStatus('restricted')).toBe(false);
    expect(activePlanStatus('canceled')).toBe(false);

    const pastDue = plan({
      status: 'past_due',
      tier: 'builder',
      graceEndsAt,
    });
    expect(effectivePlanStatus(pastDue, now)).toBe('past_due');
    expect(planIsActive(pastDue, now)).toBe(true);
    expect(liveServiceLimit(pastDue, now)).toBe(3);
    expect(sandboxLimit(pastDue, now)).toBe(4);

    const ended = at('2026-01-11T00:00:00Z');
    expect(effectivePlanStatus(pastDue, ended)).toBe('restricted');
    expect(planIsActive(pastDue, ended)).toBe(false);
    expect(liveServiceLimit(pastDue, ended)).toBe(0);
    expect(sandboxLimit(pastDue, ended)).toBe(1);

    for (const status of ['restricted', 'canceled'] as const) {
      const stopped = plan({ status, tier: 'studio', studioExtraBlocks: 4 });
      expect(planIsActive(stopped, now)).toBe(false);
      expect(liveServiceLimit(stopped, now)).toBe(0);
      expect(sandboxLimit(stopped, now)).toBe(1);
    }
  });

  it('computes grace end seven days after failure', () => {
    expect(graceEndAfterFailure(at('2026-02-01T00:00:00Z'))).toEqual(
      at('2026-02-08T00:00:00Z'),
    );
  });
});

describe('domain live service counting and ordering', () => {
  it('counts services on live projects only, even without offers', () => {
    const projects = [
      project('live'),
      project('sandbox', { status: 'sandbox' }),
      project('archived', { status: 'archived' }),
    ];
    const services = [
      service('a', 'live'),
      service('b', 'live'),
      service('c', 'sandbox'),
      service('d', 'archived'),
    ];
    expect(liveServices(projects, services).map((item) => item.id)).toEqual([
      'a',
      'b',
    ]);
  });

  it('orders by liveSince then service id', () => {
    const projects = [
      project('p1', {
        createdAt: at('2026-01-01T00:00:00Z'),
        madeLiveAt: at('2026-01-10T00:00:00Z'),
      }),
      project('p2', { createdAt: at('2026-01-05T00:00:00Z') }),
    ];
    const services = [
      service('z', 'p1', '2026-01-08T00:00:00Z'),
      service('a', 'p2', '2026-01-05T00:00:00Z'),
      service('b', 'p2', '2026-01-05T00:00:00Z'),
      service('c', 'p1', '2026-01-11T00:00:00Z'),
    ];
    expect(
      orderedLiveServices(projects, services).map((item) => item.id),
    ).toEqual(['a', 'b', 'z', 'c']);
    expect(orderedLiveServices(projects, services)[2]?.liveSince).toEqual(
      at('2026-01-10T00:00:00Z'),
    );
  });

  it('serves all live services during launch grace but reports real availability', () => {
    const now = at('2026-01-15T00:00:00Z');
    const launch = plan({
      tier: 'starter',
      launchGraceEndsAt: at('2026-01-20T00:00:00Z'),
    });
    const projects = [project('p1')];
    const services = [
      service('s1', 'p1'),
      service('s2', 'p1'),
      service('s3', 'p1'),
    ];
    expect(inLaunchGrace(launch, now)).toBe(true);
    expect(allowedLiveServices(launch, projects, services, now)).toBe(3);
    expect(restrictedServiceIds(launch, projects, services, now).size).toBe(0);
    expect(availableLiveServices(launch, projects, services, now)).toBe(0);
  });

  it('restricts the newest services beyond capacity and restores in reverse', () => {
    const now = at('2026-01-15T00:00:00Z');
    const active = plan({ tier: 'starter' });
    const projects = [project('p1')];
    const services = [
      service('s1', 'p1', '2026-01-02T00:00:00Z'),
      service('s2', 'p1', '2026-01-03T00:00:00Z'),
      service('s3', 'p1', '2026-01-04T00:00:00Z'),
    ];
    expect(allowedLiveServices(active, projects, services, now)).toBe(1);
    expect(
      [...restrictedServiceIds(active, projects, services, now)].sort(),
    ).toEqual(['s2', 's3']);
    expect(availableLiveServices(active, projects, services, now)).toBe(0);

    const builder = plan({ tier: 'builder' });
    expect([...restrictedServiceIds(builder, projects, services, now)]).toEqual(
      [],
    );
    expect(availableLiveServices(builder, projects, services, now)).toBe(0);

    const studio = plan({ tier: 'studio' });
    expect(availableLiveServices(studio, projects, services, now)).toBe(7);

    const stopped = plan({ status: 'canceled', tier: 'studio' });
    expect(
      [...restrictedServiceIds(stopped, projects, services, now)].sort(),
    ).toEqual(['s1', 's2', 's3']);
    expect(availableLiveServices(stopped, projects, services, now)).toBe(0);
  });

  it('computes project and offer on-sale membership from service restrictions', () => {
    const restricted = new Set(['s2']);
    const services = [service('s1', 'p1'), service('s2', 'p1')];
    expect(projectWithinLiveServices(project('p1'), restricted, services)).toBe(
      true,
    );
    expect(projectWithinLiveServices(project('p2'), restricted, services)).toBe(
      true,
    );
    expect(
      projectWithinLiveServices(project('p3'), new Set(['s3']), [
        service('s3', 'p3'),
      ]),
    ).toBe(false);
    expect(
      projectWithinLiveServices(
        project('p4', { status: 'sandbox' }),
        new Set(['s4']),
        [service('s4', 'p4')],
      ),
    ).toBe(true);
    expect(
      projectWithinLiveServices(
        project('p5', { status: 'archived' }),
        new Set(['s5']),
        [service('s5', 'p5')],
      ),
    ).toBe(true);
    expect(offerWithinLiveServices(null, restricted)).toBe(true);
    expect(offerWithinLiveServices('s1', restricted)).toBe(true);
    expect(offerWithinLiveServices('s2', restricted)).toBe(false);
  });
});

describe('domain upgrade proration', () => {
  const periodStart = at('2026-01-01T00:00:00Z');
  const periodEnd = at('2026-01-31T00:00:00Z');

  it('estimates the remaining period share and clamps it', () => {
    expect(
      estimatedProrationMinor({
        currentTier: 'starter',
        currentStudioExtraBlocks: 0,
        newTier: 'builder',
        newStudioExtraBlocks: 0,
        periodStart,
        periodEnd,
        now: at('2026-01-16T00:00:00Z'),
      }),
    ).toBe(250);
    expect(
      estimatedProrationMinor({
        currentTier: 'starter',
        currentStudioExtraBlocks: 0,
        newTier: 'builder',
        newStudioExtraBlocks: 0,
        periodStart,
        periodEnd,
        now: at('2025-12-01T00:00:00Z'),
      }),
    ).toBe(500);
    expect(
      estimatedProrationMinor({
        currentTier: 'starter',
        currentStudioExtraBlocks: 0,
        newTier: 'builder',
        newStudioExtraBlocks: 0,
        periodStart,
        periodEnd,
        now: at('2026-03-01T00:00:00Z'),
      }),
    ).toBe(0);
    expect(
      estimatedProrationMinor({
        currentTier: 'builder',
        currentStudioExtraBlocks: 0,
        newTier: 'starter',
        newStudioExtraBlocks: 0,
        periodStart,
        periodEnd,
        now: at('2026-01-16T00:00:00Z'),
      }),
    ).toBe(0);
    expect(
      estimatedProrationMinor({
        currentTier: 'starter',
        currentStudioExtraBlocks: 0,
        newTier: 'builder',
        newStudioExtraBlocks: 0,
        periodStart,
        periodEnd: periodStart,
        now: at('2026-01-16T00:00:00Z'),
      }),
    ).toBe(0);
  });

  it('chooses an immediate change only above the minimum and 24 hours before renewal', () => {
    expect(
      upgradeChangeTiming({
        estimatedMinor: 69,
        periodEnd,
        now: at('2026-01-16T00:00:00Z'),
      }),
    ).toBe('next_period');
    expect(
      upgradeChangeTiming({
        estimatedMinor: 70,
        periodEnd,
        now: at('2026-01-16T00:00:00Z'),
      }),
    ).toBe('immediate');
    expect(
      upgradeChangeTiming({
        estimatedMinor: 250,
        periodEnd,
        now: at('2026-01-30T01:00:00Z'),
      }),
    ).toBe('next_period');
    expect(
      upgradeChangeTiming({
        estimatedMinor: 250,
        periodEnd: null,
        now: at('2026-01-16T00:00:00Z'),
      }),
    ).toBe('next_period');
  });
});

describe('paid service plan tiers', () => {
  it('accepts only paid tier names', async () => {
    const { isPaidServicePlanTier } = await import('./service-plan.js');
    expect(isPaidServicePlanTier('free')).toBe(false);
    expect(isPaidServicePlanTier('starter')).toBe(true);
    expect(isPaidServicePlanTier('builder')).toBe(true);
    expect(isPaidServicePlanTier('studio')).toBe(true);
    expect(isPaidServicePlanTier('other')).toBe(false);
  });
});
