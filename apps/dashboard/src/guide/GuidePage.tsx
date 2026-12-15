import { useState } from 'react';
import guideMarkdown from '../../../../docs/guide/hummingbird-guide.md?raw';
import { extractGuideHeadings, renderMarkdown } from './markdown';

const content = renderMarkdown(guideMarkdown);
const headings = extractGuideHeadings(guideMarkdown);

function tocLabel(text: string): string {
  return text
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
}

/** The public guide page. It reads no session and calls no API. */
export function GuidePage() {
  const [open, setOpen] = useState(
    () =>
      typeof window === 'undefined' ||
      !window.matchMedia('(max-width: 899px)').matches,
  );

  return (
    <div className="hb">
      <div className="hb-page">
        <div className="frame guide-frame">
          <div className="f-top">
            <a className="f-brand" href="/">
              <b>Hummingbird</b>
              <span>Guide · public</span>
            </a>
            <div className="sp" />
            <nav className="guide-top" aria-label="Guide files">
              <a href="/guide.md">Markdown</a>
              <a href="/llms.txt">llms.txt</a>
              <a href="/">Console</a>
            </nav>
          </div>
          <main className="f-main guide-main">
            <div className="guide-layout">
              <nav
                className={`guide-toc${open ? ' is-open' : ''}`}
                aria-label="Guide contents"
              >
                <button
                  type="button"
                  className="guide-toc-toggle"
                  aria-expanded={open}
                  aria-controls="guide-toc-list"
                  onClick={() => setOpen((value) => !value)}
                >
                  Contents
                  <span aria-hidden="true">{open ? '−' : '+'}</span>
                </button>
                <ol id="guide-toc-list" className="guide-toc-list">
                  {headings.map((heading) => (
                    <li
                      key={heading.id}
                      className={
                        heading.level === 3 ? 'guide-toc-sub' : undefined
                      }
                    >
                      <a href={`#${heading.id}`}>{tocLabel(heading.text)}</a>
                    </li>
                  ))}
                </ol>
              </nav>
              <article className="guide-doc">{content}</article>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
