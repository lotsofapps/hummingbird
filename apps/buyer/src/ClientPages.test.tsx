import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PublicProject, PublicProjectOffer } from '@hummingbird/contracts';
import {
  BuyPageView,
  ProjectPage,
  ProjectPageView,
} from '@hummingbird/buyer-ui/StorefrontPages';
import {
  StorefrontPage,
  StorefrontStatus,
} from '@hummingbird/buyer-ui/StorefrontView';

function offer(
  overrides: Partial<PublicProjectOffer> = {},
): PublicProjectOffer {
  return {
    link_id: 'offerLink1234',
    slug: 'pro',
    name: 'Northline Pro',
    cover_url: 'https://img.example/cover.svg',
    gallery_layout: null,
    offer_position: 1,
    price_minor: 2000,
    currency: 'USD',
    quota: 500,
    quota_unit: 'credits',
    validity_seconds: 2_592_000,
    availability: 'available',
    purchasable: true,
    ...overrides,
  };
}

function project(overrides: Partial<PublicProject> = {}): PublicProject {
  return {
    public_id: 'pubProject01',
    name: 'Northline Maps',
    seller_name: 'Northline',
    theme: 'slip',
    accent: 'rust',
    mark_url: 'https://img.example/mark.svg',
    cover_url: 'https://img.example/banner.svg',
    intro_video_url: null,
    list_layout: null,
    cover_style: null,
    offers: [offer()],
    ...overrides,
  };
}

describe('client storefront pages', () => {
  it('renders every project theme and closed layout option', () => {
    for (const [theme, accent] of [
      ['slip', 'rust'],
      ['exhibit', 'amber'],
      ['index', 'cobalt'],
      ['pillow', 'bubblegum'],
      ['prompt', 'phosphor'],
      ['stamp', 'tomato'],
    ] as const) {
      const html = renderToStaticMarkup(
        <ProjectPage project={project({ theme, accent })} />,
      );
      expect(html).toContain('data-buyer-page');
      expect(html).toContain(`t-${theme} acc-${accent}`);
      expect(html).toContain('Northline Maps');
    }
  });

  it('renders empty, sparse and dense offer lists in both layouts', () => {
    for (const [theme, accent] of [
      ['slip', 'rust'],
      ['exhibit', 'amber'],
      ['index', 'cobalt'],
      ['pillow', 'bubblegum'],
      ['prompt', 'phosphor'],
      ['stamp', 'tomato'],
    ] as const) {
      for (const list_layout of ['cards', 'rows'] as const) {
        for (const offer_position of [1, 2, 3, 4]) {
          const html = renderToStaticMarkup(
            <ProjectPage
              project={project({
                theme,
                accent,
                list_layout,
                cover_style: offer_position === 2 ? 'art' : 'type',
                offers: [
                  offer({
                    offer_position,
                    cover_url: null,
                    name: `Offer ${offer_position}`,
                  }),
                  offer({
                    link_id: 'pausedLink12',
                    offer_position: offer_position + 1,
                    purchasable: false,
                    availability: 'unavailable',
                    cover_url: null,
                  }),
                ],
              })}
            />,
          );
          expect(html).toContain('data-buyer-page');
          expect(html).toContain(`t-${theme} acc-${accent}`);
        }
      }
      const empty = renderToStaticMarkup(
        <ProjectPage project={project({ theme, accent, offers: [] })} />,
      );
      expect(empty).toContain('No offers yet. Check back soon.');
    }
  });

  it('renders loading and failed storefront status pages', () => {
    const loading = renderToStaticMarkup(
      <StorefrontStatus state="loading" message="Loading the offer…" />,
    );
    expect(loading).toContain('data-buyer-status="loading"');
    expect(loading).toContain('Loading…');
    expect(loading).not.toContain('Try again');

    const failed = renderToStaticMarkup(
      <StorefrontStatus
        state="error"
        message="The service is not reachable."
        onRetry={() => undefined}
      />,
    );
    expect(failed).toContain('data-buyer-status="error"');
    expect(failed).toContain('This page could not load.');
    expect(failed).toContain('The service is not reachable.');
    expect(failed).toContain('>Try again</button>');
  });

  it('renders a supplied storefront document through the shared page', () => {
    const html = renderToStaticMarkup(
      <StorefrontPage
        document={{
          title: 'Offer',
          theme: 'index',
          accent: 'green',
          content: '<main><h1>Server-supplied content</h1></main>',
        }}
      />,
    );
    expect(html).toContain('t-index acc-green');
    expect(html).toContain('Server-supplied content');
  });

  it('starts both fetch pages in the loading state', () => {
    const projectHtml = renderToStaticMarkup(
      <ProjectPageView publicId="pubProject01" />,
    );
    expect(projectHtml).toContain('data-buyer-status="loading"');
    expect(projectHtml).toContain('Loading the project…');

    const buyHtml = renderToStaticMarkup(
      <BuyPageView linkId="offerLink1234" />,
    );
    expect(buyHtml).toContain('data-buyer-status="loading"');
    expect(buyHtml).toContain('Loading the offer…');
  });
});
