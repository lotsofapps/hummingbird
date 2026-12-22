import type { OidcProvider } from './oidc.js';

/**
 * GitHub is OAuth 2.0, not OIDC: it has no discovery document and returns no
 * id_token. The identity is the numeric account id from `GET /user`, not the
 * email, because an email can change and is not verified for every account.
 * The verified email is read from `GET /user/emails`, which needs the
 * `user:email` scope; it is the account key, never the subject.
 */
export const githubIssuer = 'https://github.com';

const authorizationEndpoint = 'https://github.com/login/oauth/authorize';
const tokenEndpoint = 'https://github.com/login/oauth/access_token';
const userEndpoint = 'https://api.github.com/user';
const emailsEndpoint = 'https://api.github.com/user/emails';

export type GithubConfig = {
  clientId: string;
  clientSecret: string;
  fetcher?: typeof fetch | undefined;
};

export function createGithubProvider({
  clientId,
  clientSecret,
  fetcher = fetch,
}: GithubConfig): OidcProvider {
  return {
    authorizationUrl({ state, codeChallenge, redirectUri }) {
      const url = new URL(authorizationEndpoint);
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('state', state);
      url.searchParams.set('scope', 'user:email');
      url.searchParams.set('code_challenge', codeChallenge);
      url.searchParams.set('code_challenge_method', 'S256');
      return Promise.resolve(url.toString());
    },

    async exchange({ code, codeVerifier, redirectUri }) {
      try {
        const tokenResponse = await fetcher(tokenEndpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            accept: 'application/json',
          },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            code,
            redirect_uri: redirectUri,
            code_verifier: codeVerifier,
          }).toString(),
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        });
        if (!tokenResponse.ok) return null;
        const token = (await tokenResponse.json()) as {
          access_token?: unknown;
        };
        // GitHub answers a failed exchange with HTTP 200 and an `error` body,
        // so the presence of a string token is the success check.
        if (typeof token.access_token !== 'string' || token.access_token === '')
          return null;

        const userResponse = await fetcher(userEndpoint, {
          headers: {
            accept: 'application/vnd.github+json',
            authorization: `Bearer ${token.access_token}`,
            'x-github-api-version': '2022-11-28',
          },
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        });
        if (!userResponse.ok) return null;
        const user = (await userResponse.json()) as { id?: unknown };
        if (
          typeof user.id !== 'number' ||
          !Number.isSafeInteger(user.id) ||
          user.id < 1
        )
          return null;

        const emailsResponse = await fetcher(emailsEndpoint, {
          headers: {
            accept: 'application/vnd.github+json',
            authorization: `Bearer ${token.access_token}`,
            'x-github-api-version': '2022-11-28',
          },
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        });
        if (!emailsResponse.ok) return null;
        const emails = (await emailsResponse.json()) as unknown;
        if (!Array.isArray(emails)) return null;
        const primary = emails.find(
          (
            entry,
          ): entry is {
            email?: unknown;
            primary?: unknown;
            verified?: unknown;
          } =>
            Boolean(entry) &&
            typeof entry === 'object' &&
            (entry as { primary?: unknown }).primary === true,
        );
        const email =
          primary && typeof primary.email === 'string' && primary.email.trim()
            ? primary.email
            : null;
        return {
          issuer: githubIssuer,
          subject: String(user.id),
          email,
          emailVerified: primary?.verified === true,
        };
      } catch {
        return null;
      }
    },
  };
}
