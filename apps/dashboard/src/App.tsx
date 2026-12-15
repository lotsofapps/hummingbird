import { OperatorRequestsPage } from './pages/OperatorRequestsPage';
import { GuidePage } from './guide/GuidePage';
import { Console } from './console/Console';
import { routeFromPath, useRoute } from './route';

export { SignInOptions } from './SignIn';

export function App() {
  const { path, search, navigate, canGoBack } = useRoute();
  if (path === '/guide') return <GuidePage />;
  if (path === '/operator/requests') return <OperatorRequestsPage />;
  return (
    <Console
      route={routeFromPath(path)}
      search={search}
      navigate={navigate}
      canGoBack={canGoBack}
    />
  );
}
