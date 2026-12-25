import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ProjectView } from '@hummingbird/contracts';
import { ApiError } from '../api';
import { SandboxSwitchDialog, type SellingOffer } from './ProjectModeSwitch';

const time = '2026-12-18T08:00:00.000Z';

const project: ProjectView = {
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
  status: 'live',
  config: {
    sandbox: {
      service_url: null,
      payment_paths: [],
      checkout_url: null,
      params: {},
    },
    live: {
      service_url: null,
      payment_paths: [],
      checkout_url: null,
      params: {},
    },
  },
  on_sale: { on_sale: true },
  endpoint_count: 1,
  plan_count: 1,
  item_count: 1,
  created_at: time,
  updated_at: time,
};

const offers: SellingOffer[] = [
  {
    id: 'item_1',
    name: 'Demo item',
    price: '$20.00',
    slug: 'demo-item',
    linkId: 'demoLink1234',
    buyUrl: 'https://buyer.example/buy/demoLink1234',
  },
];

const noop = () => undefined;

function disabledConfirm(markup: string): boolean {
  return /<button(?=[^>]*disabled="")(?=[^>]*data-mode-confirm(?:="[^"]*")?(?=[\s>]))[^>]*>/.test(
    markup,
  );
}

function render(
  overrides: Partial<Parameters<typeof SandboxSwitchDialog>[0]> = {},
) {
  return renderToStaticMarkup(
    <SandboxSwitchDialog
      project={project}
      offers={offers}
      loading={false}
      loadError={null}
      actionError={null}
      busy={false}
      onClose={noop}
      onConfirm={noop}
      {...overrides}
    />,
  );
}

describe('sandbox switch dialog', () => {
  it('lists selling offers and keeps the final switch disabled until acknowledged', () => {
    const markup = render();
    expect(markup).toContain('Switch to sandbox?');
    expect(markup).toContain('Offers selling now');
    expect(markup).toContain('Demo item');
    expect(markup).toContain('$20.00');
    expect(markup).toContain('demo-item');
    expect(markup).toContain('href="https://buyer.example/buy/demoLink1234"');
    expect(markup).toContain('stop selling immediately');
    expect(markup).toContain('live service slots are freed');
    expect(markup).toContain(
      'Past live sales will not show in Sales while the project is in sandbox.',
    );
    expect(markup).toContain('Orders and claims are kept');
    expect(markup).toContain('data-mode-ack');
    expect(disabledConfirm(markup)).toBe(true);
  });

  it('shows the demote alarm and says it changes the project, not the console view', () => {
    const markup = render();
    expect(markup).toContain('data-mode-alarm');
    expect(markup).toContain('Warning: live sales stop now');
    expect(markup).toContain('does not change the console view');
    expect(markup).toContain('other projects keep their own statuses');
    expect(markup).toContain('Offers selling now (1)');
    expect(markup).toContain('The console view stays as it is.');
  });

  it('shows the project status in the dialog meta', () => {
    const markup = render({ project: { ...project, status: 'sandbox' } });
    expect(markup).toContain('Default · Sandbox');
  });

  it('shows an empty state when no offers are selling', () => {
    const markup = render({ offers: [] });
    expect(markup).toContain('No offers are selling right now.');
    expect(markup).not.toContain('data-selling-offers=""');
  });

  it('keeps the final switch disabled while offers load or fail to load', () => {
    const loading = render({ loading: true, offers: [] });
    expect(loading).toContain('Reading selling offers');
    expect(disabledConfirm(loading)).toBe(true);

    const failed = render({ loadError: new Error('Network down') });
    expect(failed).toContain('Could not read the selling offers');
    expect(failed).toContain('Network down');
    expect(disabledConfirm(failed)).toBe(true);
  });

  it('shows the sandbox limit refusal with the plan link and busy state', () => {
    const refused = render({
      actionError: new ApiError({
        status: 409,
        code: 'sandbox_limit',
        message:
          'The sandbox project limit (1) is reached. Choose a larger plan for another sandbox project.',
        payload: { fix_url: '/setup' },
      }),
    });
    expect(refused).toContain('Could not switch to sandbox');
    expect(refused).toContain('sandbox project limit (1) is reached');
    expect(refused).toContain('data-fix-url="/setup"');
    expect(refused).toContain('Choose a plan');

    const busy = render({ busy: true });
    expect(busy).toContain('Switching to sandbox');
    expect(disabledConfirm(busy)).toBe(true);
  });
});
