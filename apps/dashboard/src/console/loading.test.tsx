import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Loading } from '../components';
import { ApiError } from '../api';
import { SignIn } from '../SignIn';
import { Console } from './Console';
import type { Route } from '../route';
import { DoneNote, ErrorNote, LoadingNote, RefreshStatus } from './ui';

function trailHtml(html: string): string {
  return /<div class="trail offer-trail">[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
}

function trailText(html: string): string {
  return trailHtml(html)
    .replace(/<svg[\s\S]*?<\/svg>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('console loading states', () => {
  it('renders the rail beside main while the session is pending', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => undefined,
    });
    const html = renderToStaticMarkup(
      <Console
        route={{ place: 'sales' }}
        search=""
        navigate={() => undefined}
        canGoBack={false}
      />,
    );
    const body = html.slice(
      html.indexOf('class="f-body"'),
      html.indexOf('class="f-body"') + 600,
    );
    expect(body).toMatch(/^class="f-body"><nav class="f-rail"/);
    expect(body).toContain('<main class="f-main">');
    expect(body).toContain('class="trail offer-trail"');
    expect(body).toMatch(/class="trail-back"[^>]*disabled/);
    expect(body).not.toContain('f-back');
    expect(body).toMatch(/href="\/sales" class="on"/);
    expect(html).toContain('class="head band-sales"');
    expect(trailText(html)).toBe('Back · Sales');
    expect(html).toContain('Reading the console…');
    expect(html.match(/class="sk-row sk-sale"/g)).toHaveLength(5);
    expect(html).not.toContain('data-project-header');
    expect(html).not.toContain('signin-notice');
    expect(html).not.toContain('splan-banner');
    expect(html).not.toContain('data-service-plan-notices');
  });

  it.each([
    [{ place: 'sales' }, 'Back · Sales', null, true],
    [{ place: 'offers', view: { kind: 'index' } }, 'Back · Offers', null, true],
    [
      { place: 'offers', view: { kind: 'plans' } },
      'Back · Offers / Plans',
      '/offers',
      true,
    ],
    [
      { place: 'offers', view: { kind: 'offer', id: 'item_1' } },
      'Back · Offers / item_1',
      '/offers',
      true,
    ],
    [{ place: 'setup', view: 'index' }, 'Back · Setup', null, true],
    [
      { place: 'setup', view: 'project' },
      'Back · Setup / Project',
      '/setup',
      true,
    ],
    [
      { place: 'setup', view: 'mode' },
      'Back · Setup / Project mode',
      '/setup',
      true,
    ],
    [
      { place: 'setup', view: 'your-service' },
      'Back · Setup / Your service',
      '/setup',
      true,
    ],
    [
      { place: 'setup', view: 'api-tokens' },
      'Back · Setup / API tokens',
      '/setup',
      true,
    ],
    [
      { place: 'setup', view: 'activity' },
      'Back · Setup / Activity',
      '/setup',
      true,
    ],
    [{ place: 'account', view: 'index' }, 'Back · Account', null, true],
    [
      { place: 'account', view: 'plan' },
      'Back · Account / Plan',
      '/account',
      false,
    ],
    [
      { place: 'account', view: 'notifications' },
      'Back · Account / Notifications',
      '/account',
      false,
    ],
    [
      { place: 'account', view: 'identity' },
      'Back · Account / Identity',
      '/account',
      false,
    ],
  ] as [Route, string, string | null, boolean][])(
    'shows the Back trail while the session loads for %j',
    (route, expected, parentHref, backDisabled) => {
      vi.stubGlobal('localStorage', {
        getItem: () => null,
        setItem: () => undefined,
      });
      const html = renderToStaticMarkup(
        <Console
          route={route}
          search=""
          navigate={() => undefined}
          canGoBack={false}
        />,
      );
      expect(trailText(html)).toBe(expected);
      if (backDisabled) {
        expect(trailHtml(html)).toMatch(/class="trail-back"[^>]*disabled/);
      } else {
        expect(trailHtml(html)).not.toMatch(/class="trail-back"[^>]*disabled/);
      }
      const link = /<a href="([^"]+)"/.exec(trailHtml(html));
      expect(link?.[1] ?? null).toBe(parentHref);
    },
  );

  it('enables Back when the console has a previous page', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => undefined,
    });
    const html = renderToStaticMarkup(
      <Console
        route={{ place: 'offers', view: { kind: 'index' } }}
        search=""
        navigate={() => undefined}
        canGoBack={true}
      />,
    );
    expect(trailText(html)).toBe('Back · Offers');
    expect(html).not.toMatch(/class="trail-back"[^>]*disabled/);
  });

  it('leaves the sign-in page without a Back trail', () => {
    const html = renderToStaticMarkup(<SignIn />);
    expect(html).toContain('class="entry-card"');
    expect(html).not.toContain('class="head');
    expect(html).not.toContain('class="trail');
    expect(html).not.toContain('trail-back');
    expect(html).not.toContain('>Back<');
  });

  it('shows a status word with a hidden skeleton for the page layout', () => {
    const html = renderToStaticMarkup(
      <LoadingNote what="sales" layout="sales" rows={3} />,
    );
    expect(html).toContain('class="loading-note"');
    expect(html).toMatch(
      /class="loading-status" role="status" aria-live="polite"/,
    );
    expect(html).toContain('Reading sales…');
    expect(html).toMatch(/class="sk-body" aria-hidden="true"/);
    expect(html.match(/class="sk-row sk-sale"/g)).toHaveLength(3);
    expect(html).not.toContain('class="loading-dot"');
  });

  it.each([
    ['rows', 'sk-orow'],
    ['sections', 'sk-sect'],
    ['setup', 'sk-srow'],
    ['connections', 'sk-conn'],
    ['offer', 'sk-offer'],
  ] as const)('matches the %s structure', (layout, marker) => {
    const html = renderToStaticMarkup(
      <LoadingNote what="the page" layout={layout} rows={2} />,
    );
    expect(html).toContain(marker);
    expect(html).toContain('Reading the page…');
    expect(html).toMatch(/role="status"/);
  });

  it('keeps the shared Loading export working', () => {
    const html = renderToStaticMarkup(<Loading label="Reading order" />);
    expect(html).toContain('class="loading"');
    expect(html).toContain('role="status"');
    expect(html).toContain('Reading order');
  });

  it('shows a quiet updating status while data stays on screen', () => {
    const html = renderToStaticMarkup(
      <RefreshStatus loading={true} error={null} />,
    );
    expect(html).toContain('class="updating"');
    expect(html).toContain('role="status"');
    expect(html).toContain('Updating…');
    expect(html).toContain('class="updating-mark" aria-hidden="true"');
    expect(html).not.toContain('role="alert"');
  });

  it('reports a failed refresh in the error alert', () => {
    const html = renderToStaticMarkup(
      <RefreshStatus loading={false} error="network down" />,
    );
    expect(html).toContain('class="error-note"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('Could not refresh');
    expect(html).toContain('network down');
    expect(html).not.toContain('class="updating"');
  });

  it('renders nothing while idle', () => {
    const html = renderToStaticMarkup(
      <RefreshStatus loading={false} error={null} />,
    );
    expect(html).toBe('');
  });

  it('marks a completed action as a status message', () => {
    const html = renderToStaticMarkup(
      <DoneNote
        label="Endpoint test"
        message="The service answered available."
      />,
    );
    expect(html).toContain('class="done-note"');
    expect(html).toContain('role="status"');
    expect(html).toContain('Endpoint test');
    expect(html).toContain('The service answered available.');
  });

  it('keeps errors as alerts with their label', () => {
    const html = renderToStaticMarkup(
      <ErrorNote error={new Error('nope')} label="Could not read offers" />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('Could not read offers');
    expect(html).toContain('nope');
  });

  it('shows the API business reason and request id in a save alert', () => {
    const html = renderToStaticMarkup(
      <ErrorNote
        error={
          new ApiError({
            status: 400,
            code: 'invalid_request',
            message:
              'Offer name can use only lowercase letters, numbers, and hyphens, and must start with a letter or number.',
            requestId: 'req-edit-1',
          })
        }
      />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('Could not save');
    expect(html).toContain(
      'Offer name can use only lowercase letters, numbers, and hyphens, and must start with a letter or number. (request req-edit-1)',
    );
    expect(html).not.toContain('Invalid request');
  });
});
