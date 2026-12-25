import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type {
  OrderView,
  ProjectMode,
  ProjectStatus,
  ProjectView,
} from '@hummingbird/contracts';
import { ConsoleViewSwitch } from './ConsoleViewSwitch';
import { ProjectSheet } from './Console';
import {
  archivedProjects,
  defaultConsoleView,
  ordersInView,
  pickProjectForView,
  projectsInView,
} from './consoleView';

const time = '2026-12-18T08:00:00.000Z';

function project(id: string, name: string, status: ProjectStatus): ProjectView {
  const config = {
    service_url: null,
    payment_paths: [],
    checkout_url: null,
    params: {},
  };
  return {
    id,
    name,
    public_id: `pub_${id}`,
    theme: 'slip',
    accent: 'rust',
    mark_url: null,
    cover_url: null,
    intro_video_url: null,
    list_layout: null,
    cover_style: null,
    status,
    config: { sandbox: config, live: config },
    on_sale:
      status === 'live'
        ? { on_sale: true }
        : status === 'archived'
          ? {
              on_sale: false,
              reason_code: 'project_archived',
              reason: 'The project is archived.',
              fix_url: '/setup/project',
            }
          : {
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
  };
}

function order(id: string, mode: ProjectMode): OrderView {
  const row: OrderView = {
    id,
    project_id: 'project_1',
    sellable_item_id: 'item_1',
    slug: 'demo-item',
    plan_version_id: 'plan_1',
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
  project('live_old', 'Old Live', 'archived'),
  project('sandbox_old', 'Old Lab', 'archived'),
];
const noop = () => undefined;

describe('console view rules', () => {
  it('defaults to live when the account has a live project and sandbox otherwise', () => {
    expect(defaultConsoleView(projects)).toBe('live');
    expect(defaultConsoleView([projects[1]!])).toBe('sandbox');
    expect(defaultConsoleView([])).toBe('sandbox');
  });

  it('lists only active projects whose status matches the view', () => {
    expect(projectsInView(projects, 'live').map((row) => row.id)).toEqual([
      'live_1',
    ]);
    expect(projectsInView(projects, 'sandbox').map((row) => row.id)).toEqual([
      'sandbox_1',
    ]);
    expect(archivedProjects(projects).map((row) => row.id)).toEqual([
      'live_old',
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

describe('console env picker', () => {
  it('shows the current view on the picker button with a matching swatch', () => {
    const sandbox = renderToStaticMarkup(
      <ConsoleViewSwitch
        view="sandbox"
        onChange={noop}
        open={false}
        onOpenChange={noop}
      />,
    );
    expect(sandbox).toContain('data-console-view-switch');
    expect(sandbox).toContain('data-console-view="sandbox"');
    expect(sandbox).toContain('aria-haspopup="menu"');
    expect(sandbox).toContain('aria-expanded="false"');
    expect(sandbox).toMatch(
      /class="env-button"[^>]*>.*?class="env-swatch sandbox".*?<\/span>Sandbox<i class="env-caret"/,
    );
    expect(sandbox).not.toContain('>View<');

    const live = renderToStaticMarkup(
      <ConsoleViewSwitch
        view="live"
        onChange={noop}
        open={false}
        onOpenChange={noop}
      />,
    );
    expect(live).toContain('data-console-view="live"');
    expect(live).toMatch(
      /class="env-button"[^>]*>.*?class="env-swatch live".*?<\/span>Live<i class="env-caret"/,
    );
  });

  it('lists both rows with descriptions, checked state and a Current mark on the active view', () => {
    const sandbox = renderToStaticMarkup(
      <ConsoleViewSwitch
        view="sandbox"
        onChange={noop}
        open={false}
        onOpenChange={noop}
      />,
    );
    expect(sandbox).toContain('role="menu"');
    expect(sandbox).toContain('hidden=""');
    expect(sandbox).toMatch(
      /aria-checked="true"[^>]*data-view-option="sandbox"[^>]*data-active="true"/,
    );
    expect(sandbox).toMatch(
      /aria-checked="false"[^>]*data-view-option="live"[^>]*data-active="false"/,
    );
    expect(sandbox).toContain(
      'Draft and test projects. New projects start here.',
    );
    expect(sandbox).toContain('Projects and orders that are on sale.');
    expect(sandbox.match(/class="env-current"/g)).toHaveLength(1);

    const live = renderToStaticMarkup(
      <ConsoleViewSwitch
        view="live"
        onChange={noop}
        open={false}
        onOpenChange={noop}
      />,
    );
    expect(live).toMatch(
      /aria-checked="true"[^>]*data-view-option="live"[^>]*data-active="true"/,
    );
    const currentMarkup = live.slice(live.indexOf('data-view-option="live"'));
    expect(currentMarkup).toContain('Current');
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
    expect(sandbox).not.toContain('New projects start in Sandbox.');
    expect(sandbox).toContain('aria-label="About Name"');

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
