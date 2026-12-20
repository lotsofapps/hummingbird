import { useEffect, useState, type ReactNode } from 'react';
import { api, type SignInProvider } from './api';
import { SignInGraphic } from './signin/SignInGraphic';

const signInErrors: Record<string, string> = {
  invalid_request:
    'The sign-in response was incomplete. Please start sign-in again.',
  signin_failed: 'Sign-in failed. Please try again.',
  email_unverified:
    'The sign-in provider did not verify an email address. Use an account with a verified email, then sign in again.',
  unprovisioned:
    'This account has no creator access. Ask the platform operator to provision it, then sign in again.',
};

type CallbackError = { code: string; message: string };

/** The four callback refusals the Creator API redirects with (design/ux.md). */
function readCallbackError(): CallbackError | null {
  if (typeof window === 'undefined') return null;
  const code = new URLSearchParams(window.location.search).get('error');
  if (!code) return null;
  return {
    code,
    message: signInErrors[code] ?? 'Sign-in failed. Please try again.',
  };
}

/**
 * The designed entry. Providers come from `/auth/providers`; the first is the
 * orange action and any further provider is quiet. The pressed link waits as
 * `signing in…` while the browser leaves for the provider. No method is added
 * when the list is empty, and a callback refusal is one message with a way back.
 */
export function SignInOptions({
  providers,
  error = null,
  callbackError = null,
  backHref = '/',
}: {
  providers: readonly SignInProvider[] | null;
  error?: string | null;
  callbackError?: CallbackError | null;
  backHref?: string;
}) {
  const [signingIn, setSigningIn] = useState<string | null>(null);

  function begin(id: string, event: { preventDefault(): void }) {
    if (signingIn !== null) {
      event.preventDefault();
      return;
    }
    setSigningIn(id);
  }

  const handoff = signingIn !== null;
  const refused = callbackError !== null;
  const notConfigured =
    !refused && providers !== null && providers.length === 0;

  const providerAction = (provider: SignInProvider, index: number) => {
    const busy = signingIn === provider.id;
    const waiting = handoff && !busy;
    return (
      <a
        key={provider.id}
        className={[
          'btn',
          index === 0 ? '' : 'quiet',
          busy ? 'is-busy' : '',
          waiting ? 'off' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        href={api.providerLoginUrl(provider.login_path)}
        aria-busy={busy || undefined}
        aria-disabled={waiting || undefined}
        onClick={(event) => begin(provider.id, event)}
      >
        {busy ? 'signing in…' : `Sign in with ${provider.label}`}
      </a>
    );
  };

  let actions: ReactNode = null;
  if (refused) {
    const retry = providers?.[0] ?? null;
    actions = (
      <>
        {retry || providers === null ? (
          <a
            className="btn"
            href={retry ? api.providerLoginUrl(retry.login_path) : api.loginUrl}
            aria-busy={signingIn === 'retry' || undefined}
            onClick={(event) => begin('retry', event)}
          >
            {signingIn === 'retry' ? 'signing in…' : 'Retry'}
          </a>
        ) : null}
        <a className="lnk" href={backHref}>
          Back to sign in
        </a>
      </>
    );
  } else if (!notConfigured) {
    actions =
      providers === null ? (
        <a
          className={signingIn === 'default' ? 'btn is-busy' : 'btn'}
          href={api.loginUrl}
          aria-busy={signingIn === 'default' || undefined}
          onClick={(event) => begin('default', event)}
        >
          {signingIn === 'default' ? 'signing in…' : 'Sign in'}
        </a>
      ) : (
        providers.map(providerAction)
      );
  }

  let alert: ReactNode = null;
  if (refused) {
    alert = (
      <div className="entry-alert">
        <h2 className="xlab">Sign-in error</h2>
        <p className="xmsg">{callbackError.message}</p>
      </div>
    );
  } else if (notConfigured) {
    alert = (
      <div className="entry-alert">
        <h2 className="xlab">No provider</h2>
        <p className="xmsg">
          Sign-in is not configured. Ask the platform operator.
        </p>
      </div>
    );
  } else if (error) {
    alert = (
      <div className="entry-alert">
        <h2 className="xlab">Sign-in error</h2>
        <p className="xmsg">{error}</p>
      </div>
    );
  }

  let fine: ReactNode = null;
  if (refused) {
    fine = (
      <p className="entry-fine">
        The callback returned <b>{callbackError.code}</b>. The console holds no
        password and no code; the way back is the entry.
      </p>
    );
  } else if (notConfigured) {
    fine = (
      <p className="entry-fine">
        The console asked <b>/auth/providers</b> and got an empty list. It shows
        no action.
      </p>
    );
  } else if (handoff) {
    fine = (
      <p className="entry-fine">
        <span className="entry-stamp">waiting for the provider</span>The browser
        is at the provider. Nothing is typed in this console.
      </p>
    );
  }

  const showIntro = !refused && !notConfigured;

  return (
    <div className="hb">
      <div className="hb-page">
        <div className="frame">
          <div className="f-top">
            <div className="f-brand">
              <b>Hummingbird</b>
              <span>Creator console</span>
            </div>
            <div className="sp" />
            <a className="f-guide" href="/guide">
              Guide
            </a>
          </div>
          <main className="f-main entry-main">
            <div className="entry-grid">
              <div className="entry-card">
                {alert}
                {showIntro ? (
                  <h2 className="entry-lede">
                    Sell a plan. We keep the books.
                  </h2>
                ) : null}
                {actions ? <div className="entry-acts">{actions}</div> : null}
                {fine}
              </div>
              <SignInGraphic />
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}

export function SignIn({ error: pageError = null }: { error?: string | null }) {
  const callbackError = readCallbackError();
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

  return (
    <SignInOptions
      providers={providers}
      error={pageError}
      callbackError={callbackError}
      backHref={typeof window === 'undefined' ? '/' : window.location.pathname}
    />
  );
}
