import type { ReactNode } from 'react';
import { providerName } from './format';

// The guide stays on the dashboard host. Buyer pages are served by the buyer
// host, so a same-path link would land on the buyer SPA's not-found view.
function guideHref(): string {
  if (typeof window === 'undefined') return '/guide';
  const host = window.location.hostname;
  if (host === 'buyer.localhost') return 'http://localhost:8080/guide';
  if (host.endsWith('.onrender.com'))
    return 'https://flea-market-dashboard.onrender.com/guide';
  return '/guide';
}

/**
 * The buyer frame. It is not the console shell: no rail, no project, no
 * status pill. The header names the shop and the payment provider only.
 */
export function BuyerShell({
  provider,
  children,
}: {
  provider?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="buyer-frame">
      <header className="buyer-band">
        <a className="buyer-brand" href="/">
          HUMMINGBIRD
        </a>
        <div className="buyer-band-right">
          <a className="buyer-guide" href={guideHref()}>
            Guide
          </a>
          <span className="buyer-secure">
            <span className="buyer-secure-desktop">
              {provider
                ? `Secure checkout · ${providerName(provider)}`
                : 'SECURE'}
            </span>
            <span className="buyer-secure-phone">SECURE</span>
          </span>
        </div>
      </header>
      <main className="buyer-page">{children}</main>
    </div>
  );
}
