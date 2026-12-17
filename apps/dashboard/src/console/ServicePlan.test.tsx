import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ProjectView, ServicePlanView } from '@hummingbird/contracts';
import { PromoteProjectControl, ServicePlanSummary } from './ServicePlan';

const time = '2026-12-16T08:00:00.000Z';

function project(overrides: Partial<ProjectView> = {}): ProjectView {
  const config = {
    service_url: null,
    payment_path: null,
    checkout_url: null,
    params: {},
  };
  return {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Default',
    stage: 'published',
    mode: 'sandbox',
    config: { sandbox: config, live: config },
    on_sale: {
      on_sale: false,
      reason_code: 'test_mode',
      reason: 'Sandbox mode is for testing only.',
      fix_url: '/setup/project',
    },
    endpoint_count: 0,
    plan_count: 0,
    item_count: 0,
    created_at: time,
    updated_at: time,
    ...overrides,
  };
}

function plan(overrides: Partial<ServicePlanView> = {}): ServicePlanView {
  return {
    status: 'active',
    paid_live_slots: 0,
    live_projects: 0,
    available_live_slots: 0,
    sandbox_limit: 1,
    sandbox_projects: 1,
    locked_projects: 0,
    notices: [
      {
        code: 'launch_grace',
        message: 'Launch grace ends soon. Buy live slots.',
      },
    ],
    ...overrides,
  };
}

const noop = () => undefined;

describe('service plan console', () => {
  it('shows the sandbox limit and disables promotion without a live slot', () => {
    const summary = renderToStaticMarkup(
      <ServicePlanSummary plan={plan()} onChanged={noop} />,
    );
    expect(summary).toContain('Sandbox limit: 1');
    expect(summary).toContain('Paid live slots: 0');
    expect(summary).toContain('Available live slots: 0');
    expect(summary).toContain('Launch grace ends soon');
    expect(summary).toContain('Buy live slots');

    const promote = renderToStaticMarkup(
      <PromoteProjectControl
        project={project()}
        plan={plan()}
        onPromoted={noop}
      />,
    );
    expect(promote).toContain('Promote to live');
    expect(promote).toMatch(
      /<button[^>]*disabled[^>]*>Promote to live<\/button>/,
    );
    expect(promote).toContain(
      'No live slot is available. Buy a live slot first.',
    );
  });

  it('shows a restricted service plan and refuses checkout', () => {
    const summary = renderToStaticMarkup(
      <ServicePlanSummary
        plan={plan({
          status: 'restricted',
          paid_live_slots: 2,
          available_live_slots: 0,
          notices: [
            {
              code: 'restricted',
              message: 'Your account is restricted.',
            },
          ],
        })}
        onChanged={noop}
      />,
    );
    expect(summary).toContain('restricted');
    expect(summary).toContain('Your account is restricted.');
    expect(summary).toMatch(
      /<button[^>]*disabled[^>]*>Buy live slots<\/button>/,
    );
  });
});

describe('project console', () => {
  it('shows promote-to-live only for sandbox projects and explains a missing slot', () => {
    const sandbox = renderToStaticMarkup(
      <PromoteProjectControl
        project={project({ mode: 'sandbox' })}
        plan={plan({ available_live_slots: 0 })}
        onPromoted={noop}
      />,
    );
    expect(sandbox).toContain('Sandbox');
    expect(sandbox).toContain('Promote to live');
    expect(sandbox).toMatch(
      /<button[^>]*disabled[^>]*>Promote to live<\/button>/,
    );
    expect(sandbox).toContain('No live slot is available');

    const live = renderToStaticMarkup(
      <PromoteProjectControl
        project={project({ mode: 'live' })}
        plan={plan({ paid_live_slots: 1, available_live_slots: 1 })}
        onPromoted={noop}
      />,
    );
    expect(live).not.toContain('Promote to live');

    const ready = renderToStaticMarkup(
      <PromoteProjectControl
        project={project({ mode: 'sandbox' })}
        plan={plan({ paid_live_slots: 1, available_live_slots: 1 })}
        onPromoted={noop}
      />,
    );
    expect(ready).toContain('Promote to live');
    expect(ready).not.toMatch(
      /<button[^>]*disabled[^>]*>Promote to live<\/button>/,
    );
  });
});
