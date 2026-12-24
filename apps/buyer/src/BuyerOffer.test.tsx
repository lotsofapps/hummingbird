import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PublicItem } from '@hummingbird/contracts';
import { BuyerOffer } from '@hummingbird/buyer-ui';

function publicItem(overrides: Partial<PublicItem> = {}): PublicItem {
  return {
    slug: 'item-one',
    name: 'Starter',
    description: 'A starter item',
    image_url: 'https://img.example/metadata.png',
    cover_url: null,
    video_url: null,
    gallery_urls: [],
    price_minor: 500,
    currency: 'USD',
    quota: 100,
    quota_unit: 'credits',
    validity_seconds: 86_400,
    endpoint_url: 'https://creator.example/api',
    seller_name: 'Willow Labs',
    operations: { call: 1 },
    available: true,
    unavailable_reason: null,
    purchasable: true,
    offer_state: 'published',
    project: {
      public_id: 'pub-1',
      name: 'Willow',
      status: 'live',
      theme: 'slip',
      accent: 'rust',
      mark_url: null,
      cover_url: null,
      intro_video_url: null,
    },
    ...overrides,
  };
}

describe('buyer offer', () => {
  it('renders the offer content from the public item', () => {
    const html = renderToStaticMarkup(<BuyerOffer item={publicItem()} />);
    expect(html).toContain('data-buyer-page');
    expect(html).toContain('buyer-offer t-slip acc-rust');
    expect(html).toContain('Starter');
    expect(html).toContain('Willow Labs');
  });

  it('renders video and gallery media when links are set', () => {
    const html = renderToStaticMarkup(
      <BuyerOffer
        item={publicItem({
          cover_url: 'https://img.example/cover.png',
          video_url: 'https://img.example/demo.mp4',
          gallery_urls: ['https://img.example/one.png'],
        })}
      />,
    );
    expect(html).toContain('src="https://img.example/cover.png"');
    expect(html).toContain('src="https://img.example/demo.mp4"');
    expect(html).toContain('data-offer-gallery');
    expect(html).toContain('src="https://img.example/one.png"');
  });

  it('falls back to the item image for the cover', () => {
    const html = renderToStaticMarkup(<BuyerOffer item={publicItem()} />);
    expect(html).toContain('src="https://img.example/metadata.png"');
  });

  it('does not render the sample request block', () => {
    const html = renderToStaticMarkup(<BuyerOffer item={publicItem()} />);
    expect(html).not.toContain('buyer-sample');
    expect(html).not.toContain('SAMPLE REQUEST');
  });
});
