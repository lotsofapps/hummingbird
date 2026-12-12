import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { JWK } from 'jose';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createOidcProvider } from './oidc.js';

const issuer = 'https://issuer.example';
const clientId = 'client-1';

type Fixture = {
  privateKey: CryptoKey;
  publicJwk: JWK;
};

let fixture: Fixture;

beforeAll(async () => {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  fixture = {
    privateKey,
    publicJwk: { ...(await exportJWK(publicKey)), kid: 'key-1', alg: 'RS256' },
  };
});

async function idToken(
  nonce: string,
  overrides: {
    audience?: string;
    email?: string | null;
    email_verified?: boolean;
  } = {},
) {
  return new SignJWT({
    nonce,
    email: overrides.email === undefined ? 'user@example.com' : overrides.email,
    email_verified: overrides.email_verified ?? true,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'key-1' })
    .setIssuer(issuer)
    .setAudience(overrides.audience ?? clientId)
    .setSubject('subject-1')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(fixture.privateKey);
}

function makeFetcher(options: {
  discovery?: object;
  tokenStatus?: number;
  idToken?: () => Promise<string>;
}) {
  return vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url === `${issuer}/.well-known/openid-configuration`) {
      return Response.json(
        options.discovery ?? {
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/jwks`,
        },
      );
    }
    if (url === `${issuer}/token`) {
      const body = String(init?.body);
      expect(body).toContain('code_verifier=verifier-1');
      expect(body).toContain('client_secret=secret-1');
      expect(body).toContain('grant_type=authorization_code');
      return Response.json(
        { id_token: await options.idToken!() },
        { status: options.tokenStatus ?? 200 },
      );
    }
    if (url === `${issuer}/jwks`) {
      return Response.json({ keys: [fixture.publicJwk] });
    }
    return new Response('not found', { status: 404 });
  });
}

describe('OIDC provider', () => {
  it('builds an authorization URL with PKCE and nonce', async () => {
    const fetcher = makeFetcher({});
    const provider = createOidcProvider({
      issuer,
      clientId,
      clientSecret: 'secret-1',
      fetcher,
    });
    const url = new URL(
      await provider.authorizationUrl({
        state: 'state-1',
        nonce: 'nonce-1',
        codeChallenge: 'challenge-1',
        redirectUri: 'https://api.example/auth/callback',
      }),
    );
    expect(url.origin + url.pathname).toBe(`${issuer}/authorize`);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: 'https://api.example/auth/callback',
      scope: 'openid email',
      state: 'state-1',
      nonce: 'nonce-1',
      code_challenge: 'challenge-1',
      code_challenge_method: 'S256',
    });
  });

  it('exchanges a code for a verified identity', async () => {
    const fetcher = makeFetcher({ idToken: () => idToken('nonce-1') });
    const provider = createOidcProvider({
      issuer,
      clientId,
      clientSecret: 'secret-1',
      fetcher,
    });
    expect(
      await provider.exchange({
        code: 'code-1',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        redirectUri: 'https://api.example/auth/callback',
      }),
    ).toEqual({
      issuer,
      subject: 'subject-1',
      email: 'user@example.com',
      emailVerified: true,
    });
  });

  it('reports a missing or unverified email without refusing the exchange', async () => {
    for (const claims of [
      { email: null, email_verified: false },
      { email: 'user@example.com', email_verified: false },
    ]) {
      const provider = createOidcProvider({
        issuer,
        clientId,
        clientSecret: 'secret-1',
        fetcher: makeFetcher({
          idToken: () => idToken('nonce-1', claims),
        }),
      });
      expect(
        await provider.exchange({
          code: 'code-1',
          codeVerifier: 'verifier-1',
          nonce: 'nonce-1',
          redirectUri: 'https://api.example/auth/callback',
        }),
        JSON.stringify(claims),
      ).toEqual({
        issuer,
        subject: 'subject-1',
        email: claims.email,
        emailVerified: false,
      });
    }
  });

  it('rejects a mismatched nonce or audience', async () => {
    const badNonce = createOidcProvider({
      issuer,
      clientId,
      clientSecret: 'secret-1',
      fetcher: makeFetcher({ idToken: () => idToken('other-nonce') }),
    });
    expect(
      await badNonce.exchange({
        code: 'code-1',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        redirectUri: 'https://api.example/auth/callback',
      }),
    ).toBeNull();

    const badAudience = createOidcProvider({
      issuer,
      clientId,
      clientSecret: 'secret-1',
      fetcher: makeFetcher({
        idToken: () => idToken('nonce-1', { audience: 'other-client' }),
      }),
    });
    expect(
      await badAudience.exchange({
        code: 'code-1',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        redirectUri: 'https://api.example/auth/callback',
      }),
    ).toBeNull();
  });

  it('returns null when the token endpoint fails', async () => {
    const provider = createOidcProvider({
      issuer,
      clientId,
      clientSecret: 'secret-1',
      fetcher: makeFetcher({ tokenStatus: 400, idToken: () => idToken('x') }),
    });
    expect(
      await provider.exchange({
        code: 'code-1',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        redirectUri: 'https://api.example/auth/callback',
      }),
    ).toBeNull();
  });

  it('refuses a non-HTTPS issuer', async () => {
    const fetcher = makeFetcher({});
    const provider = createOidcProvider({
      issuer: 'http://issuer.example',
      clientId,
      clientSecret: 'secret-1',
      fetcher,
    });
    await expect(
      provider.authorizationUrl({
        state: 'state-1',
        nonce: 'nonce-1',
        codeChallenge: 'challenge-1',
        redirectUri: 'https://api.example/auth/callback',
      }),
    ).rejects.toThrow('issuer is not HTTPS');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('refuses discovery endpoints that are not HTTPS', async () => {
    const provider = createOidcProvider({
      issuer,
      clientId,
      clientSecret: 'secret-1',
      fetcher: makeFetcher({
        discovery: {
          issuer,
          authorization_endpoint: 'http://issuer.example/authorize',
          token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/jwks`,
        },
      }),
    });
    await expect(
      provider.authorizationUrl({
        state: 'state-1',
        nonce: 'nonce-1',
        codeChallenge: 'challenge-1',
        redirectUri: 'https://api.example/auth/callback',
      }),
    ).rejects.toThrow('not HTTPS');
  });
});
