import { useEffect, type SyntheticEvent } from 'react';
import type {
  MarketplaceAccent,
  MarketplaceTheme,
} from '@hummingbird/contracts';
import { storefrontCss } from './storefront-css';
import { themeFontHref, type StorefrontDocument } from './storefront';

function useDocumentChrome(
  title: string,
  theme: MarketplaceTheme,
  accent: MarketplaceAccent,
): void {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const previousTitle = document.title;
    const previousBody = document.body.className;
    document.title = title;
    document.body.className = `t-${theme} acc-${accent}`;
    const existing = document.head.querySelector<HTMLLinkElement>(
      `link[data-buyer-theme-font="${theme}"]`,
    );
    let link = existing;
    if (!link) {
      link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = themeFontHref(theme);
      link.dataset.buyerThemeFont = theme;
      document.head.appendChild(link);
    }
    return () => {
      document.title = previousTitle;
      document.body.className = previousBody;
      if (!existing) link.remove();
    };
  }, [title, theme, accent]);
}

/** The shared page surface for a storefront document. */
export function StorefrontPage({
  document,
  onSubmit,
  onInput,
  onClick,
}: {
  document: StorefrontDocument;
  onSubmit?: (event: SyntheticEvent<HTMLDivElement>) => void;
  onInput?: (event: SyntheticEvent<HTMLDivElement>) => void;
  onClick?: (event: SyntheticEvent<HTMLDivElement>) => void;
}) {
  useDocumentChrome(document.title, document.theme, document.accent);
  return (
    <>
      <style>{storefrontCss}</style>
      <div
        className={`t-${document.theme} acc-${document.accent}`}
        data-buyer-page
        data-buyer-theme={document.theme}
        onSubmit={onSubmit}
        onInput={onInput}
        onClick={onClick}
        dangerouslySetInnerHTML={{ __html: document.content }}
      />
    </>
  );
}

/** A plain, themed loading or error page for a client-fetched storefront. */
export function StorefrontStatus({
  state,
  title = 'Hummingbird',
  message,
  onRetry,
}: {
  state: 'loading' | 'error';
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  useDocumentChrome(title, 'slip', 'rust');
  return (
    <>
      <style>{storefrontCss}</style>
      <div
        className="t-slip acc-rust"
        data-buyer-page
        data-buyer-status={state}
      >
        <div className="wrap">
          <main className="blocked">
            <h1>
              {state === 'loading' ? 'Loading…' : 'This page could not load.'}
            </h1>
            <p>{message}</p>
            {state === 'error' && onRetry ? (
              <button className="btn" type="button" onClick={onRetry}>
                Try again
              </button>
            ) : null}
          </main>
        </div>
      </div>
    </>
  );
}
