import { useEffect, useState, type ReactNode } from 'react';
import { api, type SignInProvider } from './api';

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

/** The kit's provider set: the app registry has these two groups. */
const knownProviders = [
  { id: 'oidc', label: 'OIDC', note: 'issuer, client id and secret' },
  { id: 'github', label: 'GitHub', note: 'client id and secret' },
] as const;

function labelList(providers: readonly SignInProvider[]): string {
  const labels = providers.map((provider) => provider.label);
  if (labels.length <= 1) return labels[0] ?? '';
  return `${labels.slice(0, -1).join(', ')} or ${labels[labels.length - 1]}`;
}

function Side({
  slab,
  note,
  children,
}: {
  slab: string;
  note: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside className="entry-side">
      <div className="slab">{slab}</div>
      {children}
      <p className="entry-note">{note}</p>
    </aside>
  );
}

function EntrySide() {
  return (
    <Side
      slab="What this console is"
      note="No dashboard, no buyer account. Sales opens after sign-in."
    >
      <div className="sect first">
        <div className="k">Sell</div>
        <div className="v">
          Plans and offers <span className="mut">one buy link per offer</span>
        </div>
      </div>
      <div className="sect">
        <div className="k">Watch</div>
        <div className="v">
          Sales and access{' '}
          <span className="mut">paid, code issued, in use</span>
        </div>
      </div>
      <div className="sect">
        <div className="k">Fix</div>
        <div className="v">
          The one stuck sale <span className="mut">one action in the pane</span>
        </div>
      </div>
    </Side>
  );
}

function ProviderSetSide({
  providers,
}: {
  providers: readonly SignInProvider[];
}) {
  const enabled = new Map(providers.map((provider) => [provider.id, provider]));
  const rows = [
    ...providers.map((provider) => ({
      id: provider.id,
      label: provider.label,
      note:
        knownProviders.find((known) => known.id === provider.id)?.note ??
        'credentials complete',
      complete: true,
    })),
    ...knownProviders
      .filter((known) => !enabled.has(known.id))
      .map((known) => ({ ...known, complete: false })),
  ];
  return (
    <Side
      slab="Provider set"
      note="The registry adds one button per complete group. A partial group is skipped and named in a startup warning."
    >
      {rows.map((row, index) => (
        <div className={index === 0 ? 'sect first' : 'sect'} key={row.id}>
          <div className="k">{row.label}</div>
          <div className="v">
            {row.complete ? 'complete' : 'absent'}{' '}
            <span className="mut">
              {row.complete ? row.note : 'credentials incomplete; no route'}
            </span>
          </div>
        </div>
      ))}
    </Side>
  );
}

function HandoffSide() {
  return (
    <Side
      slab="What happens next"
      note="The session cookie is server-managed. No provider token and no creator key is stored in the browser."
    >
      <div className="sect first">
        <div className="k">Now</div>
        <div className="v">
          The provider signs you in{' '}
          <span className="mut">this console waits</span>
        </div>
      </div>
      <div className="sect">
        <div className="k">Then</div>
        <div className="v">
          The callback sets a session{' '}
          <span className="mut">Secure · HttpOnly · SameSite</span>
        </div>
      </div>
      <div className="sect">
        <div className="k">After</div>
        <div className="v">
          Sales opens <span className="mut">first run names the project</span>
        </div>
      </div>
    </Side>
  );
}

function CallbackSide() {
  return (
    <Side
      slab="Callback messages"
      note="An unprovisioned or unverified identity is refused with no session. The operator provisions the creator; identities that present its verified email link to it."
    >
      {Object.entries(signInErrors).map(([code, message], index) => (
        <div className={index === 0 ? 'sect first' : 'sect'} key={code}>
          <div className="k">{code}</div>
          <div className="v">
            <span className="msg">{message}</span>
          </div>
        </div>
      ))}
    </Side>
  );
}

function MissingSide() {
  return (
    <Side
      slab="What is missing"
      note="A partial group refuses startup. A complete group adds its button on the next load."
    >
      <div className="sect first">
        <div className="k">OIDC</div>
        <div className="v">
          issuer, client id, secret{' '}
          <span className="mut">all three or none</span>
        </div>
      </div>
      <div className="sect">
        <div className="k">GitHub</div>
        <div className="v">
          client id and secret <span className="mut">both or none</span>
        </div>
      </div>
      <div className="sect">
        <div className="k">Session</div>
        <div className="v">
          key and two URLs{' '}
          <span className="mut">required with any provider</span>
        </div>
      </div>
    </Side>
  );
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
        <div className="xlab">Sign-in error</div>
        <p className="xmsg">{callbackError.message}</p>
      </div>
    );
  } else if (notConfigured) {
    alert = (
      <div className="entry-alert">
        <div className="xlab">No provider</div>
        <p className="xmsg">
          Sign-in is not configured. Ask the platform operator.
        </p>
      </div>
    );
  } else if (error) {
    alert = (
      <div className="entry-alert">
        <div className="xlab">Sign-in error</div>
        <p className="xmsg">{error}</p>
      </div>
    );
  }

  let fine: ReactNode;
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
  } else {
    fine = (
      <p className="entry-fine">
        One creator may link several identities when each presents the same
        verified email. The platform operator provisions the creator; signing in
        does not create an account.
        {providers !== null && providers.length > 1
          ? ' The provider keeps the password, so this console never sees one.'
          : ''}
      </p>
    );
  }

  let side: ReactNode;
  if (refused) side = <CallbackSide />;
  else if (notConfigured) side = <MissingSide />;
  else if (handoff) side = <HandoffSide />;
  else if (providers?.length === 1)
    side = <ProviderSetSide providers={providers} />;
  else side = <EntrySide />;

  const meta = refused
    ? 'entry · callback refused'
    : notConfigured
      ? 'entry · no provider'
      : handoff
        ? 'entry · redirecting'
        : providers === null
          ? 'entry · sign in'
          : providers.length === 1
            ? 'entry · one provider'
            : `entry · ${labelList(providers)}`;

  const showIntro = !refused && !notConfigured;

  return (
    <div className="hb">
      <div className="hb-page">
        <div className="frame">
          <div className="f-top">
            <div className="f-brand">
              <b>Hummingbird</b>
              <span>Creator console · v3.1</span>
            </div>
            <div className="sp" />
          </div>
          <main className="f-main entry-main">
            <div className="head band-login">
              <h2>Sign in</h2>
              <div className="today">
                <b>{notConfigured ? '00' : '01'}</b>
                {meta}
              </div>
            </div>
            <div className="entry-grid">
              <div className="entry-card">
                <div className="entry-lab">Creator console</div>
                {alert}
                {showIntro ? (
                  <>
                    <p className="entry-lede">
                      Sell a plan. We keep the books.
                    </p>
                    <p className="entry-sub">
                      Orders, claims and usage in one quiet place.
                    </p>
                  </>
                ) : null}
                {actions ? <div className="entry-acts">{actions}</div> : null}
                {fine}
              </div>
              {side}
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
