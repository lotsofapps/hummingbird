import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type {
  OrderView,
  ProjectMode,
  ProjectView,
} from '@hummingbird/contracts';
import { ConsoleViewSwitch } from './ConsoleViewSwitch';
import { ProjectSheet } from './Console';
import {
  defaultConsoleView,
  ordersInView,
  pickProjectForView,
  projectsInView,
} from './consoleView';

const time = '2026-12-18T08:00:00.000Z';

function project(
  id: string,
  name: string,
  mode: ProjectMode,
  stage: ProjectView['stage'] = 'published',
): ProjectView {
  const config = {
    service_url: null,
    payment_path: null,
    checkout_url: null,
    params: {},
  };
  return {
    id,
    name,
    stage,
    mode,
    config: { sandbox: config, live: config },
    on_sale:
      stage === 'published' && mode === 'live'
        ? { on_sale: true }
        : {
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
  };
}

function order(id: string, mode: ProjectMode): OrderView {
  const row: OrderView = {
    id,
    project_id: 'project_1',
    sellable_item_id: 'item_1',
    slug: 'demo-item',
    plan_version_id: 'plan_1',
    provider: 'stripe',
    payment_status: 'paid',
    fulfillment_status: 'fulfilled',
    price_minor: 2000,
    currency: 'USD',
    paid_amount_minor: 2000,
    paid_currency: 'USD',
    quota: 100,
    quota_unit: 'requests',
    validity_seconds: 2_592_000,
    product_ref: 'prod_1',
    display_metadata: {
      name: 'Demo item',
      description: 'A sellable item.',
      image_url: 'https://creator.example/image.png',
    },
    mode,
    created_at: time,
  };
  return row;
}

const projects = [
  project('live_1', 'Alpha Live', 'live'),
  project('sandbox_1', 'Beta Lab', 'sandbox'),
  project('live_old', 'Old Live', 'live', 'archived'),
  project('sandbox_old', 'Old Lab', 'sandbox', 'archived'),
];
const noop = () => undefined;

describe('console view rules', () => {
  it('defaults to live when the account has a live project and sandbox otherwise', () => {
    expect(defaultConsoleView(projects)).toBe('live');
    expect(defaultConsoleView([projects[1]!])).toBe('sandbox');
    expect(defaultConsoleView([])).toBe('sandbox');
  });

  it('lists only projects whose mode matches the view, archived included', () => {
    expect(projectsInView(projects, 'live').map((row) => row.id)).toEqual([
      'live_1',
      'live_old',
    ]);
    expect(projectsInView(projects, 'sandbox').map((row) => row.id)).toEqual([
      'sandbox_1',
      'sandbox_old',
    ]);
  });

  it('picks the selected project in view, then the first active project, then an archived one', () => {
    expect(pickProjectForView(projects, 'live', 'live_1')?.id).toBe('live_1');
    expect(pickProjectForView(projects, 'live', 'sandbox_1')?.id).toBe(
      'live_1',
    );
    expect(pickProjectForView(projects, 'live', 'live_old')?.id).toBe('live_1');
    expect(
      pickProjectForView([projects[2]!, projects[0]!], 'live', 'live_old')?.id,
    ).toBe('live_1');
    expect(pickProjectForView([projects[2]!], 'live', 'nope')?.id).toBe(
      'live_old',
    );
    expect(pickProjectForView([projects[0]!], 'sandbox', 'live_1')).toBeNull();
  });

  it('keeps only orders whose stored mode matches the view', () => {
    const orders = [
      order('order_live', 'live'),
      order('order_sandbox', 'sandbox'),
    ];
    expect(ordersInView(orders, 'live').map((row) => row.id)).toEqual([
      'order_live',
    ]);
    expect(ordersInView(orders, 'sandbox').map((row) => row.id)).toEqual([
      'order_sandbox',
    ]);
  });
});

describe('console view switch', () => {
  it('shows both Sandbox and Live options with the active one pressed', () => {
    const sandbox = renderToStaticMarkup(
      <ConsoleViewSwitch view="sandbox" onChange={noop} />,
    );
    expect(sandbox).toContain('data-console-view-switch');
    expect(sandbox).toContain('aria-label="Console view"');
    expect(sandbox).toContain('>View<');
    expect(sandbox).toContain('data-console-view="sandbox"');
    expect(sandbox).toMatch(
      /aria-pressed="true"[^>]*data-view-option="sandbox"[^>]*data-active="true"/,
    );
    expect(sandbox).toContain('data-view-option="live"');
    expect(sandbox).toContain('data-active="false"');
    expect(sandbox).toContain('Sandbox');
    expect(sandbox).toContain('Live');

    const live = renderToStaticMarkup(
      <ConsoleViewSwitch view="live" onChange={noop} />,
    );
    expect(live).toContain('data-console-view="live"');
    expect(live).toMatch(
      /aria-pressed="true"[^>]*data-view-option="live"[^>]*data-active="true"/,
    );
  });
});

describe('project sheet view filter', () => {
  it('lists only projects in the current console view and explains the scope', () => {
    const live = renderToStaticMarkup(
      <ProjectSheet
        projects={projects}
        view="live"
        selectedId="live_1"
        onSelect={noop}
        onClose={noop}
        onCreated={noop}
      />,
    );
    expect(live).toContain('data-project-sheet-view="live"');
    expect(live).toContain('Live view · showing live projects only');
    expect(live).toContain('Showing Live projects only.');
    expect(live).toContain('Alpha Live');
    expect(live).not.toContain('Beta Lab');
    expect(live).not.toContain('Old Lab');

    const sandbox = renderToStaticMarkup(
      <ProjectSheet
        projects={projects}
        view="sandbox"
        selectedId="sandbox_1"
        onSelect={noop}
        onClose={noop}
        onCreated={noop}
      />,
    );
    expect(sandbox).toContain('data-project-sheet-view="sandbox"');
    expect(sandbox).toContain('Sandbox view · showing sandbox projects only');
    expect(sandbox).toContain('Beta Lab');
    expect(sandbox).not.toContain('Alpha Live');
    expect(sandbox).toContain('New projects start in Sandbox mode.');

    const empty = renderToStaticMarkup(
      <ProjectSheet
        projects={[projects[0]!]}
        view="sandbox"
        selectedId={null}
        onSelect={noop}
        onClose={noop}
        onCreated={noop}
      />,
    );
    expect(empty).toContain('No sandbox projects yet.');
  });
});
