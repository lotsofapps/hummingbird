import { describe, expect, it, vi } from 'vitest';
import { createGithubProvider, githubIssuer } from './github.js';

function makeFetcher(options: {
  tokenStatus?: number;
  token?: object;
  userStatus?: number;
  user?: object;
  emailsStatus?: number;
  emails?: object[] | object;
}) {
  return vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url === 'https://github.com/login/oauth/access_token') {
      const body = String(init?.body);
      expect(body).toContain('code=code-1');
      expect(body).toContain('client_id=client-1');
      expect(body).toContain('client_secret=secret-1');
      expect(body).toContain('code_verifier=verifier-1');
      expect(body).toContain(
        'redirect_uri=https%3A%2F%2Fapi.example%2Fauth%2Fgithub%2Fcallback',
      );
      return Response.json(
        options.token ?? { access_token: 'gh-token', token_type: 'bearer' },
        { status: options.tokenStatus ?? 200 },
      );
    }
    if (url === 'https://api.github.com/user') {
      expect(init?.headers).toMatchObject({
        authorization: 'Bearer gh-token',
      });
      return Response.json(options.user ?? { id: 1234567, login: 'octocat' }, {
        status: options.userStatus ?? 200,
      });
    }
    if (url === 'https://api.github.com/user/emails') {
      expect(init?.headers).toMatchObject({
        authorization: 'Bearer gh-token',
      });
      return Response.json(
        options.emails ?? [
          {
            email: 'octocat@example.com',
            primary: true,
            verified: true,
          },
        ],
        { status: options.emailsStatus ?? 200 },
      );
    }
    return new Response('not found', { status: 404 });
  });
}

const redirectUri = 'https://api.example/auth/github/callback';

describe('GitHub provider', () => {
  it('builds an authorization URL with state and PKCE S256', async () => {
    const fetcher = makeFetcher({});
    const provider = createGithubProvider({
      clientId: 'client-1',
      clientSecret: 'secret-1',
      fetcher,
    });
    const url = new URL(
      await provider.authorizationUrl({
        state: 'state-1',
        nonce: 'nonce-1',
        codeChallenge: 'challenge-1',
        redirectUri,
      }),
    );
    expect(url.origin + url.pathname).toBe(
      'https://github.com/login/oauth/authorize',
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'client-1',
      redirect_uri: redirectUri,
      state: 'state-1',
      scope: 'user:email',
      code_challenge: 'challenge-1',
      code_challenge_method: 'S256',
    });
  });

  it('exchanges a code and uses the numeric account id as the subject', async () => {
    const provider = createGithubProvider({
      clientId: 'client-1',
      clientSecret: 'secret-1',
      fetcher: makeFetcher({}),
    });
    expect(
      await provider.exchange({
        code: 'code-1',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        redirectUri,
      }),
    ).toEqual({
      issuer: githubIssuer,
      subject: '1234567',
      email: 'octocat@example.com',
      emailVerified: true,
    });
  });

  it('never uses the email as the subject', async () => {
    const provider = createGithubProvider({
      clientId: 'client-1',
      clientSecret: 'secret-1',
      fetcher: makeFetcher({
        user: { id: 42, login: 'octocat', email: 'public@example.com' },
        emails: [
          {
            email: 'octocat@example.com',
            primary: true,
            verified: true,
          },
        ],
      }),
    });
    expect(
      await provider.exchange({
        code: 'code-1',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        redirectUri,
      }),
    ).toEqual({
      issuer: githubIssuer,
      subject: '42',
      email: 'octocat@example.com',
      emailVerified: true,
    });
  });

  it('reports no verified email when the primary address is unverified or absent', async () => {
    for (const { emails, email } of [
      {
        emails: [
          { email: 'octocat@example.com', primary: true, verified: false },
        ],
        email: 'octocat@example.com',
      },
      {
        emails: [
          { email: 'other@example.com', primary: false, verified: true },
        ],
        email: null,
      },
      { emails: [], email: null },
    ]) {
      const provider = createGithubProvider({
        clientId: 'client-1',
        clientSecret: 'secret-1',
        fetcher: makeFetcher({ emails }),
      });
      expect(
        await provider.exchange({
          code: 'code-1',
          codeVerifier: 'verifier-1',
          nonce: 'nonce-1',
          redirectUri,
        }),
        JSON.stringify(emails),
      ).toEqual({
        issuer: githubIssuer,
        subject: '1234567',
        email,
        emailVerified: false,
      });
    }
  });

  it('returns null when the email list cannot be read', async () => {
    const provider = createGithubProvider({
      clientId: 'client-1',
      clientSecret: 'secret-1',
      fetcher: makeFetcher({ emailsStatus: 403 }),
    });
    expect(
      await provider.exchange({
        code: 'code-1',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        redirectUri,
      }),
    ).toBeNull();
  });

  it('returns null when GitHub answers a failed exchange with HTTP 200', async () => {
    const provider = createGithubProvider({
      clientId: 'client-1',
      clientSecret: 'secret-1',
      fetcher: makeFetcher({
        token: { error: 'bad_verification_code' },
      }),
    });
    expect(
      await provider.exchange({
        code: 'code-1',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        redirectUri,
      }),
    ).toBeNull();
  });

  it('returns null when the token or user request fails', async () => {
    const tokenFailure = createGithubProvider({
      clientId: 'client-1',
      clientSecret: 'secret-1',
      fetcher: makeFetcher({ tokenStatus: 400 }),
    });
    expect(
      await tokenFailure.exchange({
        code: 'code-1',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        redirectUri,
      }),
    ).toBeNull();

    const userFailure = createGithubProvider({
      clientId: 'client-1',
      clientSecret: 'secret-1',
      fetcher: makeFetcher({ userStatus: 401 }),
    });
    expect(
      await userFailure.exchange({
        code: 'code-1',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        redirectUri,
      }),
    ).toBeNull();
  });

  it('returns null when the account id is missing or not a positive integer', async () => {
    for (const user of [
      {},
      { id: '1234567' },
      { id: 0 },
      { id: -1 },
      { id: 1.5 },
    ]) {
      const provider = createGithubProvider({
        clientId: 'client-1',
        clientSecret: 'secret-1',
        fetcher: makeFetcher({ user }),
      });
      expect(
        await provider.exchange({
          code: 'code-1',
          codeVerifier: 'verifier-1',
          nonce: 'nonce-1',
          redirectUri,
        }),
        JSON.stringify(user),
      ).toBeNull();
    }
  });
});
