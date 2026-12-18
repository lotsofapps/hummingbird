import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ItemPresentation, PublicItem } from '@hummingbird/contracts';
import { BuyerOffer } from '@hummingbird/buyer-ui';

function publicItem(presentation?: ItemPresentation): PublicItem {
  const item: PublicItem = {
    slug: 'item-one',
    name: 'Starter',
    description: 'A starter item',
    image_url: 'https://img.example/metadata.png',
    presentation: presentation ?? {
      layout: 'classic',
      icon_url: null,
      hero_url: null,
      gallery_urls: [],
    },
    price_minor: 500,
    currency: 'USD',
    quota: 100,
    quota_unit: 'credits',
    validity_seconds: 86_400,
    provider: 'stripe',
    endpoint_url: 'https://creator.example/api',
    seller_name: 'Willow Labs',
    operations: { call: 1 },
    available: true,
    unavailable_reason: null,
    purchasable: true,
  };
  if (presentation === undefined) {
    delete (item as Partial<PublicItem>).presentation;
  }
  return item;
}

describe('buyer presentation', () => {
  it('an item with no presentation renders classic', () => {
    const html = renderToStaticMarkup(<BuyerOffer item={publicItem()} />);
    expect(html).toContain('data-presentation-layout="classic"');
    expect(html).toContain('buyer-offer is-classic');
    expect(html).toContain('Starter');
  });

  it('each layout renders its section', () => {
    const classic = renderToStaticMarkup(
      <BuyerOffer
        item={publicItem({
          layout: 'classic',
          icon_url: 'https://img.example/icon.png',
          hero_url: 'https://img.example/hero.png',
          gallery_urls: ['https://img.example/one.png'],
        })}
      />,
    );
    expect(classic).toContain('data-presentation-layout="classic"');
    expect(classic).toContain('class="buyer-hero"');
    expect(classic).toContain('src="https://img.example/hero.png"');
    expect(classic).toContain('class="buyer-icon"');
    expect(classic).toContain('data-presentation-gallery');

    const split = renderToStaticMarkup(
      <BuyerOffer
        item={publicItem({
          layout: 'split',
          icon_url: null,
          hero_url: 'https://img.example/hero.png',
          gallery_urls: ['https://img.example/one.png'],
        })}
      />,
    );
    expect(split).toContain('data-presentation-layout="split"');
    expect(split).toContain('buyer-layout is-split');
    expect(split).toContain('class="buyer-media"');
    expect(split).toContain('data-presentation-gallery');

    const poster = renderToStaticMarkup(
      <BuyerOffer
        item={publicItem({
          layout: 'poster',
          icon_url: null,
          hero_url: 'https://img.example/hero.png',
          gallery_urls: [],
        })}
      />,
    );
    expect(poster).toContain('data-presentation-layout="poster"');
    expect(poster).toContain('class="buyer-poster-hero"');
    expect(poster).toContain('src="https://img.example/hero.png"');
  });

  it('does not render the sample request block', () => {
    for (const layout of ['classic', 'split', 'poster'] as const) {
      const html = renderToStaticMarkup(
        <BuyerOffer
          item={publicItem({
            layout,
            icon_url: null,
            hero_url: null,
            gallery_urls: [],
          })}
        />,
      );
      expect(html).not.toContain('buyer-sample');
      expect(html).not.toContain('SAMPLE REQUEST');
    }
  });

  it('falls back to the item image for the hero', () => {
    const html = renderToStaticMarkup(<BuyerOffer item={publicItem()} />);
    expect(html).toContain('src="https://img.example/metadata.png"');
  });
});
