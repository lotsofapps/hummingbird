import { BuyerShell } from '@hummingbird/buyer-ui';
import { BuyPage } from './pages/BuyPage';
import { ProjectPage } from './pages/ProjectPage';
import { PurchasePage } from './pages/PurchasePage';
import { PurchasesPage } from './pages/PurchasesPage';
import { RecoverPage } from './pages/RecoverPage';
import { RedeemPage } from './pages/RedeemPage';
import { TicketPage } from './pages/TicketPage';

function currentPath(): string {
  return window.location.pathname.replace(/\/+$/, '') || '/';
}

export function App() {
  const path = currentPath();
  if (path.startsWith('/ticket/')) {
    return <TicketPage token={path.slice('/ticket/'.length)} />;
  }
  if (path.startsWith('/buy/')) {
    const raw = path.slice('/buy/'.length);
    let linkId = raw;
    try {
      linkId = decodeURIComponent(raw);
    } catch {
      // A malformed escape cannot name an item; the API will answer 404.
    }
    return <BuyPage linkId={linkId} />;
  }
  if (path.startsWith('/p/')) {
    const raw = path.slice('/p/'.length);
    let publicId = raw;
    try {
      publicId = decodeURIComponent(raw);
    } catch {
      // A malformed escape cannot name a project; the API will answer 404.
    }
    return <ProjectPage publicId={publicId} />;
  }
  if (path === '/purchase') return <PurchasePage />;
  if (path === '/purchases') return <PurchasesPage />;
  if (path === '/recover') return <RecoverPage />;
  if (path === '/redeem') return <RedeemPage />;
  return (
    <BuyerShell>
      <article className="buyer-offer" data-buyer-not-found>
        <h1 className="buyer-title">Page not found</h1>
        <p className="buyer-description">
          Check the link, or recover a purchase with the email you used.
        </p>
        <footer className="buyer-foot">
          <a href="/recover">Recover purchase</a>
        </footer>
      </article>
    </BuyerShell>
  );
}
