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
    list_layout: null,
    cover_style: null,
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
    for (const theme of [
      ['Slip', 'home-slip'],
      ['Exhibit', 'home-exhibit'],
      ['Index', 'home-index'],
      ['Pillow', 'home-pillow'],
      ['Prompt', 'home-prompt'],
      ['Stamp', 'home-stamp'],
    ]) {
      expect(html).toContain(`aria-label="${theme[0]}"`);
      expect(html).toContain(`src="/marketplace/${theme[1]}.png"`);
    }
    expect(html).toContain('aria-label="Amber (default)"');
    expect(html).toContain('aria-label="Sky"');
    expect(html).toContain('aria-label="Lime"');
    expect(html).toContain('aria-label="Cards (default)"');
    expect(html).toContain('aria-label="Rows"');
    expect(html).toContain('Default for Exhibit');
    expect(html).toContain('aria-label="Image (default)"');
    expect(html).toContain('aria-label="Theme art"');
    expect(html).toContain('aria-label="Type cover"');
    expect(html).toContain('value="https://img.example/mark.png"');
    expect(html).toContain('value="https://img.example/cover.png"');
    expect(html).toContain('value="https://img.example/intro.mp4"');
    expect(html).toContain('Use theme mark');
    expect(html).toContain('Use theme art');
    expect(html).toContain('Use a type cover');
    expect(html).toContain('Exhibit only');
    expect(html).toContain('<b>Saved</b>');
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
    expect(html).toContain('Default for Slip');
    expect(html).toContain('aria-label="Rows (default)"');
    expect(html).toContain('aria-label="Cards"');
  });

  it('offers each theme its own three accents and default list layout', () => {
    const expectations = [
      {
        theme: 'pillow',
        label: 'Pillow',
        accent: 'bubblegum',
        accents: ['Bubblegum (default)', 'Grape', 'Sea'],
        listDefault: 'Cards (default)',
        listOther: 'Rows',
      },
      {
        theme: 'prompt',
        label: 'Prompt',
        accent: 'phosphor',
        accents: ['Phosphor (default)', 'Ice', 'Ember'],
        listDefault: 'Rows (default)',
        listOther: 'Cards',
      },
      {
        theme: 'stamp',
        label: 'Stamp',
        accent: 'tomato',
        accents: ['Tomato (default)', 'Acid', 'Bubblegum'],
        listDefault: 'Cards (default)',
        listOther: 'Rows',
      },
    ] as const;
    for (const {
      theme,
      label,
      accent,
      accents,
      listDefault,
      listOther,
    } of expectations) {
      const html = renderToStaticMarkup(
        <MarketplacePage
          project={project({ theme, accent })}
          navigate={noop}
          onProjectUpdated={noop}
        />,
      );
      for (const accentLabel of accents) {
        expect(html, theme).toContain(`aria-label="${accentLabel}"`);
      }
      expect(html, theme).toContain(`Default for ${label}`);
      expect(html, theme).toContain(`aria-label="${listDefault}"`);
      expect(html, theme).toContain(`aria-label="${listOther}"`);
    }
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
