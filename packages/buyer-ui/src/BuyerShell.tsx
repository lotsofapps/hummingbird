import type { ReactNode } from 'react';

/**
 * The buyer frame. It is not the console shell: no rail, no project, no
 * status pill. The header names the shop and the remembered purchases only.
 */
export function BuyerShell({ children }: { children: ReactNode }) {
  return (
    <div className="buyer-frame">
      <header className="buyer-band">
        <a className="buyer-brand" href="/">
          HUMMINGBIRD
        </a>
        <div className="buyer-band-right">
          <a className="buyer-nav-link" href="/purchases">
            Your purchases
          </a>
          <span className="buyer-secure">
            <span className="buyer-secure-desktop">SECURE</span>
            <span className="buyer-secure-phone">SECURE</span>
          </span>
        </div>
      </header>
      <main className="buyer-page">{children}</main>
    </div>
  );
}
