import { useEffect, useState } from 'react';
import { api, errorMessage, type SignInProvider } from './api';
import { ErrorBanner, Ghost, Loading } from './components';
import { shortId } from './format';
import { AuditPage } from './pages/AuditPage';
import { AlertsPage } from './pages/AlertsPage';
import { BuyPage } from './pages/BuyPage';
import { EntitlementsPage } from './pages/EntitlementsPage';
import { ItemsPage } from './pages/ItemsPage';
import { OrdersPage } from './pages/OrdersPage';
import { PlansPage } from './pages/PlansPage';
import { PurchasePage } from './pages/PurchasePage';
import { RecoverPage } from './pages/RecoverPage';

type Tab = 'plans' | 'items' | 'orders' | 'entitlements' | 'alerts' | 'audit';

const tabs: { id: Tab; label: string }[] = [
  { id: 'plans', label: 'Plans' },
  { id: 'items', label: 'Items' },
  { id: 'orders', label: 'Orders' },
  { id: 'entitlements', label: 'Entitlements' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'audit', label: 'Audit log' },
];

const signInErrors: Record<string, string> = {
  invalid_request:
    'The sign-in response was incomplete. Please start sign-in again.',
  signin_failed: 'Sign-in failed. Please try again.',
  unprovisioned:
    'This account has no creator access. Ask the platform operator to provision it, then sign in again.',
};

function signInError(): string | null {
  const code = new URLSearchParams(window.location.search).get('error');
  if (!code) return null;
  return signInErrors[code] ?? 'Sign-in failed. Please try again.';
}

export function SignInOptions({
  providers,
  error = null,
}: {
  providers: readonly SignInProvider[] | null;
  error?: string | null;
}) {
  return (
    <main className="identity">
      <Ghost>hummingbird</Ghost>
      <div className="identity-inner">
        <p className="label">sell once, honour it forever</p>
        <h1>sign in</h1>
        <p className="lede">
          Your items, orders and claim codes. Nothing here is a dashboard you
          have to learn.
        </p>
        {error ? <ErrorBanner message={error} /> : null}
        <div className="actions">
          {providers === null ? (
            <a className="button" href={api.loginUrl}>
              Sign in
            </a>
          ) : providers.length === 0 ? (
            <p className="muted">
              Sign-in is not configured. Ask the platform operator.
            </p>
          ) : (
            providers.map((provider, index) => (
              <a
                key={provider.id}
                className={index === 0 ? 'button' : 'button secondary'}
                href={api.providerLoginUrl(provider.login_path)}
              >
                Sign in with {provider.label}
              </a>
            ))
          )}
        </div>
      </div>
      <div className="identity-foot">
        <span>
          <span className="live-dot" aria-hidden="true" />
          live · creator console
        </span>
        <span>build · paper system</span>
      </div>
    </main>
  );
}

function SignIn() {
  const error = signInError();
  const [providers, setProviders] = useState<readonly SignInProvider[] | null>(
    null,
  );

  useEffect(() => {
    let current = true;
    api.signInProviders().then(
      (body) => {
        if (current) setProviders(body.providers);
      },
      () => {
        // Keep the existing sign-in link as the fallback.
        if (current) setProviders(null);
      },
    );
    return () => {
      current = false;
    };
  }, []);

  return <SignInOptions providers={providers} error={error} />;
}

export function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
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
  return <CreatorApp />;
}

function creatorDate(): string {
  return new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

function CreatorApp() {
  const [creatorId, setCreatorId] = useState<string | null | undefined>(
    undefined,
  );
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('plans');

  useEffect(() => {
    let current = true;
    api.session().then(
      (id) => {
        if (current) setCreatorId(id);
      },
      (failure: unknown) => {
        if (current) setError(errorMessage(failure));
      },
    );
    return () => {
      current = false;
    };
  }, []);

  if (error) {
    return (
      <main className="auth">
        <div className="auth-card">
          <h1>sign in</h1>
          <ErrorBanner message={error} />
          <div className="actions">
            <button onClick={() => window.location.reload()}>Retry</button>
          </div>
        </div>
      </main>
    );
  }

  if (creatorId === undefined) {
    return (
      <main className="auth">
        <Loading label="Opening the console…" />
      </main>
    );
  }

  if (creatorId === null) return <SignIn />;

  async function signOut() {
    try {
      await api.logout();
    } finally {
      setCreatorId(null);
    }
  }

  const activeLabel =
    tabs.find((entry) => entry.id === tab)?.label ?? 'hummingbird';

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="/">
          Hummingbird
        </a>
        <span className="who">
          console · <span className="mono">{shortId(creatorId)}</span>
        </span>
        <button className="secondary" onClick={() => void signOut()}>
          Sign out
        </button>
      </header>
      <aside className="rail">
        <div className="rail-top">
          <a className="brand" href="/">
            Hummingbird
          </a>
          <p className="rail-tag">The money loop, at a glance.</p>
          <p className="label">
            <span className="live-dot" aria-hidden="true" />
            live · {creatorDate()}
          </p>
        </div>
        <nav className="tabs" aria-label="Sections">
          {tabs.map((entry) => (
            <button
              key={entry.id}
              className={entry.id === tab ? 'tab active' : 'tab'}
              aria-current={entry.id === tab ? 'page' : undefined}
              onClick={() => setTab(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </nav>
        <div className="rail-foot">
          <span className="label">creator</span>
          <span className="mono">{shortId(creatorId)}</span>
          <button className="quiet" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </aside>
      <div className="workspace">
        <main className="content" id="main">
          <Ghost>{activeLabel}</Ghost>
          {tab === 'plans' ? <PlansPage /> : null}
          {tab === 'items' ? <ItemsPage /> : null}
          {tab === 'orders' ? <OrdersPage /> : null}
          {tab === 'entitlements' ? <EntitlementsPage /> : null}
          {tab === 'alerts' ? <AlertsPage /> : null}
          {tab === 'audit' ? <AuditPage /> : null}
        </main>
      </div>
    </div>
  );
}
