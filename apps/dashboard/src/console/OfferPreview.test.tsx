import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ItemView, PlanView, ProjectView } from '@hummingbird/contracts';
import { OfferPreview, previewDocument } from './OfferPreview';

const draft: ItemView = {
  id: 'item-1',
  project_id: 'project-1',
  slug: 'item-one',
  link_id: 'link-one',
  plan_version_id: 'plan-1',
  product_ref: 'product-1',
  endpoint_url: 'https://creator.example/api',
  service_id: null,
  service_name: null,
  service_url: null,
  creator_connection_id: null,
  display_metadata: {
    name: 'Starter draft',
    description: 'A draft item',
    image_url: 'https://img.example/metadata.png',
  },
  cover_url: 'https://img.example/cover.png',
  video_url: 'https://img.example/demo.mp4',
  gallery_urls: ['https://img.example/one.png'],
  stage: 'draft' as const,
  on_sale: {
    on_sale: false,
    reason_code: 'offer_draft',
    reason: 'This offer is a draft. Publish it before it can sell.',
    fix_url: '/offers',
  } as const,
  published_at: null,
  created_at: '2026-01-01T00:00:00.000Z',
};

const plan: PlanView = {
  id: 'plan-1',
  project_id: 'project-1',
  name: 'starter',
  version: 1,
  price_minor: 500,
  currency: 'USD',
  quota: 100,
  quota_unit: 'credits',
  validity_seconds: 86_400,
  operations: { call: 1 },
  created_at: '2026-01-01T00:00:00.000Z',
  current: true,
  items: 1,
};

const project: ProjectView = {
  id: 'project-1',
  name: 'Willow Labs',
  public_id: 'pub-project-1',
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
  theme: 'exhibit',
  accent: 'amber',
  mark_url: 'https://img.example/mark.png',
  cover_url: 'https://img.example/project-cover.png',
  intro_video_url: null,
  on_sale: { on_sale: true },
  endpoint_count: 1,
  plan_count: 1,
  item_count: 1,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

describe('offer preview', () => {
  it("the preview renders a draft's media and project theme", () => {
    const html = renderToStaticMarkup(
      <OfferPreview item={draft} plan={plan} project={project} />,
    );
    expect(html).toContain('data-offer-preview');
    expect(html).toContain('title="Buyer page preview"');
    expect(html).toContain('t-exhibit acc-amber');

    const page = previewDocument(draft, plan, project);
    expect(page).toContain('<body class="t-exhibit acc-amber">');
    expect(page).toContain('class="mark" src="https://img.example/mark.png"');
    expect(page).toContain('src="https://img.example/cover.png"');
    expect(page).toContain('src="https://img.example/demo.mp4"');
    expect(page).toContain('class="gal"');
    expect(page).toContain('src="https://img.example/one.png"');
    expect(page).toContain('Starter draft');
    expect(page).toContain('Willow Labs');
    expect(page).not.toContain('<script');
  });

  it('renders a different page for each theme and accent', () => {
    const documents = (['slip', 'exhibit', 'index'] as const).map((theme) =>
      previewDocument(draft, plan, {
        ...project,
        theme,
        accent:
          theme === 'slip' ? 'rust' : theme === 'exhibit' ? 'amber' : 'cobalt',
      }),
    );
    expect(new Set(documents).size).toBe(3);
    expect(documents[0]).toContain('<body class="t-slip acc-rust">');
    expect(documents[1]).toContain('<body class="t-exhibit acc-amber">');
    expect(documents[2]).toContain('<body class="t-index acc-cobalt">');
  });

  it('uses the slug when the display name is missing or blank', () => {
    for (const name of [undefined, '   ']) {
      const display_metadata: ItemView['display_metadata'] = {
        ...draft.display_metadata,
      };
      if (name === undefined) delete display_metadata.name;
      else display_metadata.name = name;
      const html = renderToStaticMarkup(
        <OfferPreview
          item={{ ...draft, display_metadata }}
          plan={plan}
          project={project}
        />,
      );
      expect(html).toContain('item-one');
      expect(html).not.toContain('undefined');
    }
  });
});
