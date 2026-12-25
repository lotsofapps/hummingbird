import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ServicePlanView } from '@hummingbird/contracts';
import { SIGN_IN_NOTICE_CODE, SIGN_IN_NOTICE_MESSAGE } from '../components';
import { SetupPage } from './SetupPage';
import type { ProjectView } from '@hummingbird/contracts';
import { ConsoleMessages } from './ConsoleMessages';

const time = '2026-12-18T08:00:00.000Z';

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
    sandbox_projects: 0,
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

function project(overrides: Partial<ProjectView> = {}): ProjectView {
  const config = {
    service_url: null,
    payment_paths: [],
    checkout_url: null,
    params: {},
  };
  return {
    id: 'project_1',
    name: 'Default',
    public_id: 'pub_project_1',
    theme: 'slip',
    accent: 'rust',
    mark_url: null,
    cover_url: null,
    intro_video_url: null,
    list_layout: null,
    cover_style: null,
    status: 'live',
    config: { sandbox: config, live: config },
    on_sale: {
      on_sale: false,
      reason_code: 'plan_unpaid',
      reason: 'The plan is unpaid.',
      fix_url: '/setup/project',
    },
    endpoint_count: 1,
    plan_count: 1,
    item_count: 1,
    created_at: time,
    updated_at: time,
    ...overrides,
  };
}

const noop = () => undefined;

describe('console messages', () => {
  it('shows the badge and lists the sign-in notice and plan notices when open', () => {
    const markup = renderToStaticMarkup(
      <ConsoleMessages plan={plan()} open onOpenChange={noop} />,
    );
    expect(markup).toContain('data-messages-button');
    expect(markup).toContain('aria-haspopup="dialog"');
    expect(markup).toContain('aria-expanded="true"');
    expect(markup).toContain('data-message-count');
    expect(markup).toContain('>2<');
    expect(markup).toContain('Messages');
    expect(markup).toContain(`data-notice="${SIGN_IN_NOTICE_CODE}"`);
    expect(markup).toContain(SIGN_IN_NOTICE_MESSAGE);
    expect(markup).toContain('data-notice="launch_grace"');
    expect(markup).toContain('Launch grace ends soon. Choose a plan.');
    expect(markup).not.toContain('hidden=""');
    expect(markup).not.toContain('No messages.');
  });

  it('keeps the menu closed and collapsed until asked', () => {
    const markup = renderToStaticMarkup(
      <ConsoleMessages plan={plan()} open={false} onOpenChange={noop} />,
    );
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('hidden=""');
    expect(markup).toContain('data-messages-menu');
  });

  it('counts only the sign-in notice when the plan has no notices', () => {
    const markup = renderToStaticMarkup(
      <ConsoleMessages plan={plan({ notices: [] })} open onOpenChange={noop} />,
    );
    expect(markup).toContain('>1<');
    expect(markup).toContain(SIGN_IN_NOTICE_MESSAGE);
    expect(markup).not.toContain('launch_grace');
    const noPlan = renderToStaticMarkup(
      <ConsoleMessages plan={null} open onOpenChange={noop} />,
    );
    expect(noPlan).toContain('>1<');
    expect(noPlan).toContain(SIGN_IN_NOTICE_MESSAGE);
  });
});

describe('setup project mode page', () => {
  it('shows the project status, mode switch, on-sale line and paused notice', () => {
    const markup = renderToStaticMarkup(
      <SetupPage
        project={project()}
        view="mode"
        navigate={noop}
        onProjectsChanged={noop}
      />,
    );
    expect(markup).toContain('class="head band-project"');
    expect(markup).toContain('Setup');
    expect(markup).toContain('/');
    expect(markup).toContain('Project mode');
    expect(markup).toContain('data-project-mode');
    expect(markup).toContain('data-status-badge');
    expect(markup).toContain('data-status="live"');
    expect(markup).toContain('Switch to sandbox');
    expect(markup).toContain('data-on-sale="false"');
    expect(markup).toContain('Not selling — The plan is unpaid.');
    expect(markup).toContain('href="/setup/project"');
    expect(markup).toContain('Settings');
    expect(markup).toContain('data-paused-notice');
    expect(markup).toContain('Selling is paused — The plan is unpaid.');
  });

  it('shows On sale for a selling project and no paused notice', () => {
    const markup = renderToStaticMarkup(
      <SetupPage
        project={project({ on_sale: { on_sale: true } })}
        view="mode"
        navigate={noop}
        onProjectsChanged={noop}
      />,
    );
    expect(markup).toContain('data-on-sale="true"');
    expect(markup).toContain('On sale');
    expect(markup).not.toContain('data-paused-notice');
  });

  it('shows Go live for a sandbox project', () => {
    const markup = renderToStaticMarkup(
      <SetupPage
        project={project({
          status: 'sandbox',
          on_sale: {
            on_sale: false,
            reason_code: 'project_sandbox',
            reason: 'This project is in Sandbox, so it cannot sell.',
            fix_url: '/setup/project',
          },
        })}
        view="mode"
        navigate={noop}
        onProjectsChanged={noop}
      />,
    );
    expect(markup).toContain('data-status="sandbox"');
    expect(markup).toContain('Go live');
  });
});
