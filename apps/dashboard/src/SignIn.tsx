import { useEffect, useState } from 'react';
import { api, type SignInProvider } from './api';
import { ErrorBanner, Ghost } from './components';

const signInErrors: Record<string, string> = {
  invalid_request:
    'The sign-in response was incomplete. Please start sign-in again.',
  signin_failed: 'Sign-in failed. Please try again.',
  email_unverified:
    'The sign-in provider did not verify an email address. Use an account with a verified email, then sign in again.',
  unprovisioned:
    'This account has no creator access. Ask the platform operator to provision it, then sign in again.',
};

function signInError(): string | null {
  const code = new URLSearchParams(window.location.search).get('error');
  if (!code) return null;
  return signInErrors[code] ?? 'Sign-in failed. Please try again.';
}

/**
 * The landing vignette: a receipt, a blueprint and one red mark. Decorative
 * only (§9), drawn in the same palette as the console, never a gradient.
 */
function IdentityArt() {
  return (
    <svg
      className="identity-art"
      viewBox="0 0 420 340"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <rect
        x="34"
        y="42"
        width="206"
        height="256"
        fill="var(--slip)"
        stroke="var(--rule)"
      />
      <path d="M34 286h206" stroke="var(--rule)" strokeDasharray="4 5" />
      <rect x="56" y="68" width="92" height="9" fill="var(--ink)" />
      <rect x="56" y="92" width="150" height="3" fill="var(--rule)" />
      {[0, 1, 2, 3].map((row) => (
        <g key={row}>
          <rect
            x="56"
            y={116 + row * 26}
            width={row % 2 === 0 ? 74 : 96}
            height="3"
            fill="var(--ink2)"
          />
          <rect
            x="186"
            y={116 + row * 26}
            width="34"
            height="3"
            fill="var(--ink2)"
          />
        </g>
      ))}
      <path d="M56 224h164" stroke="var(--rule)" strokeDasharray="3 4" />
      <rect x="56" y="240" width="52" height="7" fill="var(--ink)" />
      <rect x="176" y="240" width="44" height="7" fill="var(--ink)" />
      <rect x="56" y="258" width="164" height="3" fill="var(--rule2)" />
      <g transform="rotate(-7 300 246)">
        <rect x="254" y="224" width="96" height="44" fill="var(--green)" />
        <path d="M270 246h64" stroke="var(--paper)" strokeWidth="3" />
      </g>
      <rect
        x="252"
        y="38"
        width="132"
        height="112"
        stroke="var(--blue)"
        strokeWidth="0.75"
      />
      <path
        d="M252 74h132M252 110h132M296 38v112M340 38v112"
        stroke="var(--blue)"
        strokeWidth="0.5"
        opacity="0.5"
      />
      <path
        d="M264 126l28-30 24 18 30-38"
        stroke="var(--blue)"
        strokeWidth="1.25"
      />
      <circle cx="212" cy="52" r="9" fill="var(--red)" />
      <path d="M20 314h380" stroke="var(--rule)" />
    </svg>
  );
}

export function SignInOptions({
  providers,
  error = null,
}: {
  providers: readonly SignInProvider[] | null;
  error?: string | null;
}) {
  const [signingIn, setSigningIn] = useState<string | null>(null);

  function begin(id: string, event: { preventDefault(): void }) {
    if (signingIn !== null) {
      event.preventDefault();
      return;
    }
    setSigningIn(id);
  }

  return (
    <main className="identity">
      <Ghost>hummingbird</Ghost>
      <div className="identity-grid">
        <div className="identity-inner">
          <p className="label">creator console</p>
          <h1>sign in</h1>
          <p className="lede">Sell a plan. We keep the books.</p>
          <p className="identity-sub">
            Orders, claims and usage in one quiet place.
          </p>
          {error ? <ErrorBanner message={error} /> : null}
          <div className="actions">
            {providers === null ? (
              <a
                className={
                  signingIn === 'default' ? 'button is-busy' : 'button'
                }
                href={api.loginUrl}
                aria-busy={signingIn === 'default' || undefined}
                onClick={(event) => begin('default', event)}
              >
                {signingIn === 'default' ? (
                  <>
                    <span className="button-spinner" aria-hidden="true" />
                    signing in…
                  </>
                ) : (
                  'Sign in'
                )}
              </a>
            ) : providers.length === 0 ? (
              <p className="muted">
                Sign-in is not configured. Ask the platform operator.
              </p>
            ) : (
              providers.map((provider, index) => {
                const busy = signingIn === provider.id;
                const waiting = signingIn !== null && !busy;
                return (
                  <a
                    key={provider.id}
                    className={[
                      index === 0 ? 'button' : 'button secondary',
                      busy ? 'is-busy' : '',
                      waiting ? 'is-disabled' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    href={api.providerLoginUrl(provider.login_path)}
                    aria-busy={busy || undefined}
                    aria-disabled={waiting || undefined}
                    onClick={(event) => begin(provider.id, event)}
                  >
                    {busy ? (
                      <>
                        <span className="button-spinner" aria-hidden="true" />
                        signing in…
                      </>
                    ) : (
                      `Sign in with ${provider.label}`
                    )}
                  </a>
                );
              })
            )}
          </div>
        </div>
        <IdentityArt />
      </div>
      <div className="identity-foot">
        <span>
          <span className="live-dot" aria-hidden="true" />
          creator console
        </span>
      </div>
    </main>
  );
}

export function SignIn({ error: pageError = null }: { error?: string | null }) {
  const error = signInError() ?? pageError;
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
