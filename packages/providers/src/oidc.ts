import { createRemoteJWKSet, customFetch, jwtVerify } from 'jose';

export type OidcIdentity = {
  issuer: string;
  subject: string;
  email: string | null;
  emailVerified: boolean;
};

export type OidcProvider = {
  authorizationUrl(input: {
    state: string;
    nonce: string;
    codeChallenge: string;
    redirectUri: string;
  }): Promise<string>;
  exchange(input: {
    code: string;
    codeVerifier: string;
    nonce: string;
    redirectUri: string;
  }): Promise<OidcIdentity | null>;
};

export type OidcConfig = {
  issuer: string;
  clientId: string;
  clientSecret: string;
  fetcher?: typeof fetch | undefined;
};

type Discovery = {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
};

function httpsEndpoint(value: unknown): string {
  if (typeof value !== 'string') throw new Error('OIDC endpoint is missing');
  const url = new URL(value);
  if (url.protocol !== 'https:') throw new Error('OIDC endpoint is not HTTPS');
  return url.toString();
}

export function createOidcProvider({
  issuer,
  clientId,
  clientSecret,
  fetcher = fetch,
}: OidcConfig): OidcProvider {
  let discovery: Promise<Discovery> | null = null;
  let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

  function load(): Promise<Discovery> {
    discovery ??= (async () => {
      if (new URL(issuer).protocol !== 'https:')
        throw new Error('OIDC issuer is not HTTPS');
      const response = await fetcher(
        `${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`,
        { redirect: 'error', signal: AbortSignal.timeout(5_000) },
      );
      if (!response.ok) throw new Error('OIDC discovery failed');
      const body = (await response.json()) as Partial<Discovery>;
      if (body.issuer !== issuer)
        throw new Error('OIDC discovery issuer mismatch');
      return {
        issuer: body.issuer,
        authorization_endpoint: httpsEndpoint(body.authorization_endpoint),
        token_endpoint: httpsEndpoint(body.token_endpoint),
        jwks_uri: httpsEndpoint(body.jwks_uri),
      };
    })();
    return discovery;
  }

  return {
    async authorizationUrl({ state, nonce, codeChallenge, redirectUri }) {
      const endpoints = await load();
      const url = new URL(endpoints.authorization_endpoint);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('scope', 'openid email');
      url.searchParams.set('state', state);
      url.searchParams.set('nonce', nonce);
      url.searchParams.set('code_challenge', codeChallenge);
      url.searchParams.set('code_challenge_method', 'S256');
      return url.toString();
    },

    async exchange({ code, codeVerifier, nonce, redirectUri }) {
      try {
        const endpoints = await load();
        const response = await fetcher(endpoints.token_endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            code,
            redirect_uri: redirectUri,
            client_id: clientId,
            client_secret: clientSecret,
            code_verifier: codeVerifier,
          }).toString(),
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) return null;
        const body = (await response.json()) as { id_token?: unknown };
        if (typeof body.id_token !== 'string') return null;
        jwks ??= createRemoteJWKSet(new URL(endpoints.jwks_uri), {
          timeoutDuration: 5_000,
          [customFetch]: (url, options) => fetcher(url, options),
        });
        const { payload } = await jwtVerify(body.id_token, jwks, {
          issuer,
          audience: clientId,
          clockTolerance: 5,
        });
        if (
          payload.nonce !== nonce ||
          typeof payload.sub !== 'string' ||
          payload.sub.length < 1 ||
          payload.sub.length > 255
        )
          return null;
        const email =
          typeof payload.email === 'string' && payload.email.trim()
            ? payload.email
            : null;
        return {
          issuer,
          subject: payload.sub,
          email,
          emailVerified: payload.email_verified === true,
        };
      } catch {
        return null;
      }
    },
  };
}
