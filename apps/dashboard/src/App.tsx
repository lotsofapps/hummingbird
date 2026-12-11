import { BuyPage } from './pages/BuyPage';
import { OperatorRequestsPage } from './pages/OperatorRequestsPage';
import { PurchasePage } from './pages/PurchasePage';
import { RecoverPage } from './pages/RecoverPage';
import { TicketPage } from './pages/TicketPage';
import { Console } from './console/Console';
import { routeFromPath, useRoute } from './route';

export { SignInOptions } from './SignIn';

export function App() {
  const { path, search, navigate } = useRoute();
  if (path.startsWith('/ticket/')) {
    return <TicketPage token={path.slice('/ticket/'.length)} />;
  }
  if (path.startsWith('/buy/')) {
    const raw = path.slice('/buy/'.length);
    let slug = raw;
    try {
      slug = decodeURIComponent(raw);
    } catch {
      // A malformed escape cannot name an item; the API will answer 404.
    }
    return <BuyPage slug={slug} />;
  }
  if (path === '/purchase') return <PurchasePage />;
  if (path === '/recover') return <RecoverPage />;
  if (path === '/operator/requests') return <OperatorRequestsPage />;
  return (
    <Console route={routeFromPath(path)} search={search} navigate={navigate} />
  );
}
