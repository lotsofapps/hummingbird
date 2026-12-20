import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Field, QuietHelp } from './ui';

describe('quiet help', () => {
  it('renders a quiet mark and keeps the explanation out of closed markup', () => {
    const html = renderToStaticMarkup(
      <QuietHelp label="Services" title="Services">
        <p>Hidden services copy.</p>
      </QuietHelp>,
    );
    expect(html).toContain('class="quiet-help"');
    expect(html).toContain('aria-label="About Services"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="');
    expect(html).toContain('class="quiet-help-mark"');
    expect(html).toContain('>?</span>');
    expect(html).not.toContain('Hidden services copy.');
    expect(html).not.toContain('qhelp-pop');
  });

  it('hides a field hint behind the label mark and keeps the input labelled', () => {
    const html = renderToStaticMarkup(
      <Field
        label="Path"
        hint="required · starts with /"
        controlId="path-input"
      >
        <div className="path-row">
          <input id="path-input" />
        </div>
      </Field>,
    );
    expect(html).toContain('<label for="path-input">Path</label>');
    expect(html).toContain('aria-label="About Path"');
    expect(html).not.toContain('required · starts with /');
    expect(html).toContain('id="path-input"');
  });

  it('renders every field explanation as a quiet mark', () => {
    const html = renderToStaticMarkup(
      <Field label="Code" hint="not case sensitive">
        <input />
      </Field>,
    );
    expect(html).toContain('class="quiet-help"');
    expect(html).toContain('aria-label="About Code"');
    expect(html).toContain('class="quiet-help-mark"');
    expect(html).not.toContain('class="help-mark"');
    expect(html).not.toContain('class="help-text"');
    expect(html).not.toContain('not case sensitive');
  });
});
