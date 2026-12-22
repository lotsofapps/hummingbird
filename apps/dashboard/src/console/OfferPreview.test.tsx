import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ItemView, PlanView } from '@hummingbird/contracts';
import { OfferPreview } from './OfferPreview';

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
  presentation: {
    layout: 'split',
    icon_url: 'https://img.example/icon.png',
    hero_url: 'https://img.example/hero.png',
    gallery_urls: ['https://img.example/one.png'],
  },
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

describe('offer preview', () => {
  it("the preview renders a draft's choices", () => {
    const html = renderToStaticMarkup(
      <OfferPreview item={draft} plan={plan} sellerName="Willow Labs" />,
    );
    expect(html).toContain('data-offer-preview');
    expect(html).toContain('data-presentation-layout="split"');
    expect(html).toContain('buyer-layout is-split');
    expect(html).toContain('src="https://img.example/icon.png"');
    expect(html).toContain('src="https://img.example/hero.png"');
    expect(html).toContain('data-presentation-gallery');
    expect(html).toContain('Starter draft');
    expect(html).toContain('Willow Labs');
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
          sellerName="Willow Labs"
        />,
      );
      expect(html).toContain('item-one');
      expect(html).not.toContain('undefined');
    }
  });
});
