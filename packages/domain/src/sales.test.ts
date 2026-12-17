import { describe, expect, it } from 'vitest';
import {
  deriveOnSale,
  emptyProjectConfig,
  type ProjectConfig,
  type ProjectMode,
  type ProjectStage,
} from './sales.js';

function config(live: Partial<ProjectConfig['live']> = {}): ProjectConfig {
  return {
    sandbox: {
      service_url: null,
      payment_path: null,
      checkout_url: null,
      params: {},
    },
    live: {
      service_url: 'https://creator.example/api',
      payment_path: 'provider_checkout',
      checkout_url: 'https://creator.example/pay',
      params: {},
      ...live,
    },
  };
}

function project(
  stage: ProjectStage = 'published',
  mode: ProjectMode = 'live',
  modeConfig: ProjectConfig = config(),
) {
  return { stage, mode, config: modeConfig };
}

describe('domain sales', () => {
  it('derives one on-sale reason for every blocking condition', () => {
    expect(deriveOnSale({ project: project() })).toEqual({ on_sale: true });

    expect(deriveOnSale({ project: project('draft') })).toMatchObject({
      on_sale: false,
      reason_code: 'project_draft',
    });

    expect(deriveOnSale({ project: project('archived') })).toMatchObject({
      on_sale: false,
      reason_code: 'project_archived',
    });

    expect(
      deriveOnSale({ project: project('published', 'sandbox') }),
    ).toMatchObject({ on_sale: false, reason_code: 'test_mode' });

    expect(
      deriveOnSale({
        project: project('published', 'live', config({ payment_path: null })),
      }),
    ).toMatchObject({ on_sale: false, reason_code: 'payment_path_missing' });

    expect(
      deriveOnSale({
        project: project(
          'published',
          'live',
          config({ payment_path: 'provider_checkout', checkout_url: null }),
        ),
      }),
    ).toMatchObject({ on_sale: false, reason_code: 'payment_path_missing' });

    expect(
      deriveOnSale({
        project: project(
          'published',
          'live',
          config({ payment_path: 'direct_sale', checkout_url: null }),
        ),
      }),
    ).toEqual({ on_sale: true });

    expect(
      deriveOnSale({
        project: project(),
        plan: { paid: false, within_live_slots: true },
      }),
    ).toMatchObject({ on_sale: false, reason_code: 'plan_unpaid' });

    expect(
      deriveOnSale({
        project: project(),
        plan: { paid: true, within_live_slots: false },
      }),
    ).toMatchObject({ on_sale: false, reason_code: 'over_live_slots' });

    expect(
      deriveOnSale({ project: project(), offer: { stage: 'draft' } }),
    ).toMatchObject({ on_sale: false, reason_code: 'offer_draft' });

    expect(
      deriveOnSale({ project: project(), offer: { stage: 'archived' } }),
    ).toMatchObject({ on_sale: false, reason_code: 'offer_archived' });

    for (const input of [
      { project: project('draft') },
      { project: project('archived') },
      { project: project('published', 'sandbox') },
      { project: project('published', 'live', config({ payment_path: null })) },
      { project: project(), plan: { paid: false, within_live_slots: true } },
      { project: project(), plan: { paid: true, within_live_slots: false } },
      { project: project(), offer: { stage: 'draft' } },
      { project: project(), offer: { stage: 'archived' } },
    ] as const) {
      const result = deriveOnSale(input as Parameters<typeof deriveOnSale>[0]);
      expect(result.on_sale).toBe(false);
      if (!result.on_sale) {
        expect(result.reason.length).toBeGreaterThan(0);
        expect(result.fix_url.length).toBeGreaterThan(0);
      }
    }
    expect(emptyProjectConfig().live.payment_path).toBeNull();
  });
});
