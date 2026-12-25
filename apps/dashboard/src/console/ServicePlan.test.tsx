import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ProjectView, ServicePlanView } from '@hummingbird/contracts';
import { PromoteProjectControl, goLiveGate } from './ServicePlan';

const time = '2026-12-16T08:00:00.000Z';

function project(overrides: Partial<ProjectView> = {}): ProjectView {
  const config = {
    service_url: null,
    payment_paths: [],
    checkout_url: null,
    params: {},
  };
  return {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Default',
    public_id: 'pub_project_1',
    theme: 'slip',
    accent: 'rust',
    mark_url: null,
    cover_url: null,
    intro_video_url: null,
    list_layout: null,
    cover_style: null,
    status: 'sandbox',
    config: { sandbox: config, live: config },
    on_sale: {
      on_sale: false,
      reason_code: 'project_sandbox',
      reason: 'This project is in Sandbox, so it cannot sell.',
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
    tier: 'free',
    studio_extra_blocks: 0,
    price_minor: 0,
    currency: 'USD',
    live_service_limit: 0,
    live_services: 0,
    available_live_services: 0,
    sandbox_limit: 1,
    sandbox_projects: 1,
    restricted_service_count: 0,
    restricted_services: [],
    pending_change: null,
    notices: [
      {
        code: 'launch_grace',
        message: 'Launch grace ends soon. Choose a plan.',
      },
    ],
    ...overrides,
  };
}

const noop = () => undefined;

describe('project console', () => {
  it('shows Go live only for sandbox projects and explains missing live-service capacity', () => {
    const sandbox = renderToStaticMarkup(
      <PromoteProjectControl
        project={project({ status: 'sandbox' })}
        plan={plan({ available_live_services: 0 })}
        serviceCount={1}
        onPromoted={noop}
      />,
    );
    expect(sandbox).toContain('Sandbox');
    expect(sandbox).toContain('Go live');
    expect(sandbox).toMatch(/<button[^>]*disabled[^>]*>Go live<\/button>/);
    expect(sandbox).toContain('This project has 1 live service(s)');
    expect(sandbox).toContain('Choose a plan');

    const noServices = renderToStaticMarkup(
      <PromoteProjectControl
        project={project({ status: 'sandbox' })}
        plan={plan({ available_live_services: 0 })}
        serviceCount={0}
        onPromoted={noop}
      />,
    );
    expect(noServices).not.toMatch(
      /<button[^>]*disabled[^>]*>Go live<\/button>/,
    );

    const live = renderToStaticMarkup(
      <PromoteProjectControl
        project={project({ status: 'live' })}
        plan={plan({
          tier: 'starter',
          live_service_limit: 1,
          available_live_services: 1,
        })}
        onPromoted={noop}
      />,
    );
    expect(live).not.toContain('Go live');

    const archived = renderToStaticMarkup(
      <PromoteProjectControl
        project={project({ status: 'archived' })}
        plan={plan({
          tier: 'starter',
          live_service_limit: 1,
          available_live_services: 1,
        })}
        onPromoted={noop}
      />,
    );
    expect(archived).toBe('');

    const ready = renderToStaticMarkup(
      <PromoteProjectControl
        project={project({ status: 'sandbox' })}
        plan={plan({
          tier: 'starter',
          live_service_limit: 1,
          available_live_services: 1,
        })}
        onPromoted={noop}
      />,
    );
    expect(ready).toContain('Go live');
    expect(ready).not.toMatch(/<button[^>]*disabled[^>]*>Go live<\/button>/);
  });

  it('explains every reason the Project mode Go live switch is blocked', () => {
    expect(goLiveGate(null, 0)).toEqual({
      ready: false,
      reason: 'The service plan is unavailable.',
    });
    expect(
      goLiveGate(plan({ status: 'restricted', available_live_services: 5 }), 1),
    ).toEqual({
      ready: false,
      reason: 'The service plan is restricted. Choose a plan to go live.',
    });
    expect(goLiveGate(plan({ available_live_services: 1 }), 2)).toEqual({
      ready: false,
      reason:
        'This project has 2 live service(s), but your plan has 1 available. Choose a larger plan or add Studio blocks.',
    });
    expect(goLiveGate(plan({ available_live_services: 1 }), 1)).toEqual({
      ready: true,
      reason: null,
    });
  });
});
