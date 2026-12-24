import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ProjectView } from '@hummingbird/contracts';
import { MarketplacePage } from './MarketplacePage';
import {
  marketplaceUrlProblem,
  normalizedMediaUrl,
  publicProjectLink,
} from './marketplace';

function project(overrides: Partial<ProjectView> = {}): ProjectView {
  return {
    id: 'project_1',
    name: 'Default',
    public_id: 'pub_project_1',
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
    accent: 'sky',
    mark_url: 'https://img.example/mark.png',
    cover_url: 'https://img.example/cover.png',
    intro_video_url: 'https://img.example/intro.mp4',
    on_sale: { on_sale: true },
    endpoint_count: 1,
    plan_count: 1,
    item_count: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const noop = () => undefined;

describe('marketplace page', () => {
  it('shows the project link, theme cards, accents and media fields', () => {
    const html = renderToStaticMarkup(
      <MarketplacePage
        project={project()}
        navigate={noop}
        onProjectUpdated={noop}
      />,
    );
    expect(html).toContain('https://hmb.sh/p/pub_project_1');
    expect(html).toContain('aria-label="Slip"');
    expect(html).toContain('aria-label="Exhibit"');
    expect(html).toContain('aria-label="Index"');
    expect(html).toContain('aria-label="Amber (default)"');
    expect(html).toContain('aria-label="Sky"');
    expect(html).toContain('aria-label="Lime"');
    expect(html).toContain('value="https://img.example/mark.png"');
    expect(html).toContain('value="https://img.example/cover.png"');
    expect(html).toContain('value="https://img.example/intro.mp4"');
    expect(html).toContain('Exhibit only');
    expect(html).toContain('<b>Saved</b>');
    expect(html).not.toContain(
      '<span class="mk-pill">Not shown in this theme</span>',
    );
    expect(html).not.toContain('type="color"');
    expect(html).not.toContain('>Save<');
  });

  it('marks the intro video as hidden when the theme is not Exhibit', () => {
    const html = renderToStaticMarkup(
      <MarketplacePage
        project={project({ theme: 'slip', accent: 'rust' })}
        navigate={noop}
        onProjectUpdated={noop}
      />,
    );
    expect(html).toContain('Not shown in this theme');
    expect(html).toContain('aria-label="Rust (default)"');
    expect(html).toContain('aria-label="Pine"');
    expect(html).toContain('aria-label="Navy"');
  });
});

describe('marketplace helpers', () => {
  it('builds the project link, validates media URLs and trims empty slots', () => {
    expect(publicProjectLink('pub id', 'https://hmb.sh/')).toBe(
      'https://hmb.sh/p/pub%20id',
    );
    expect(publicProjectLink('pub_1', '')).toBe('https://hmb.sh/p/pub_1');
    expect(marketplaceUrlProblem('')).toBeNull();
    expect(marketplaceUrlProblem('https://img.example/a.png')).toBeNull();
    expect(marketplaceUrlProblem('http://img.example/a.png')).toBe(
      'Enter an HTTPS URL.',
    );
    expect(marketplaceUrlProblem('not a url')).toBe('Enter an HTTPS URL.');
    expect(
      marketplaceUrlProblem(`https://img.example/${'a'.repeat(2000)}`),
    ).toBe('Enter an HTTPS URL.');
    expect(normalizedMediaUrl('  https://img.example/a.png  ')).toBe(
      'https://img.example/a.png',
    );
    expect(normalizedMediaUrl('   ')).toBeNull();
  });
});
