import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Loading } from '../components';
import { Console } from './Console';
import { DoneNote, ErrorNote, LoadingNote, RefreshStatus } from './ui';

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
    expect(body).not.toContain('<button');
    expect(body).not.toContain('f-back');
    expect(body).toMatch(/href="\/sales" class="on"/);
    expect(html).toContain('class="head band-sales"');
    expect(html).toContain('Reading the console…');
    expect(html.match(/class="sk-row sk-sale"/g)).toHaveLength(5);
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
      <DoneNote label="Endpoint test" message="Answered · 200" />,
    );
    expect(html).toContain('class="done-note"');
    expect(html).toContain('role="status"');
    expect(html).toContain('Endpoint test');
    expect(html).toContain('Answered · 200');
  });

  it('keeps errors as alerts with their label', () => {
    const html = renderToStaticMarkup(
      <ErrorNote error={new Error('nope')} label="Could not read offers" />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('Could not read offers');
    expect(html).toContain('nope');
  });
});
