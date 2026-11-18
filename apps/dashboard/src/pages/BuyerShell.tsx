import type { ReactNode } from 'react';
import { Ghost } from '../components';

export function BuyerShell({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="topbar buyer-topbar">
        <a className="brand" href="/">
          Hummingbird
        </a>
        <span className="who">buying · paper receipt</span>
      </header>
      <main className="buyer">
        <Ghost>hummingbird</Ghost>
        {children}
      </main>
    </>
  );
}
