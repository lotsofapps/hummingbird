import type { ReactNode } from 'react';

export function BuyerShell({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="topbar">
        <a className="brand" href="/">
          Flea Market
        </a>
      </header>
      <main className="buyer">{children}</main>
    </>
  );
}
