import guideMarkdown from '../../../../docs/guide/hummingbird-guide.md?raw';
import { renderMarkdown } from './markdown';

const content = renderMarkdown(guideMarkdown);

/** The public guide page. It reads no session and calls no API. */
export function GuidePage() {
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
            <article className="guide-doc">{content}</article>
          </main>
        </div>
      </div>
    </div>
  );
}
