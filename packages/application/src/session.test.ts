import { describe, expect, it, vi } from 'vitest';
import type { IdentityProvider, SessionStore } from './session.js';
import { createPayloadSigner, createSessionUseCases } from './session.js';

const issuer = 'https://issuer.example';
const now = () => 1_000_000;

function fixture(creatorId: string | null = 'creator-1') {
  const identity: IdentityProvider = {
    authorizationUrl: vi.fn(
      async () => 'https://issuer.example/authorize?state=generated',
    ),
    exchange: vi.fn(async () => ({
      issuer,
      subject: 'subject-1',
      email: 'User@Example.com',
      emailVerified: true,
    })),
  };
  const store: SessionStore = {
    resolveCreatorForVerifiedIdentity: vi.fn(async () => creatorId),
    findCreatorForSubject: vi.fn(async () => creatorId),
  };
  const signer = createPayloadSigner('k'.repeat(32), now);
  return { identity, store, signer };
}

describe('payload signer', () => {
  it('round-trips a signed payload', () => {
    const signer = createPayloadSigner('k'.repeat(32), now);
    const token = signer.sign({ value: 'x', exp: now() + 60_000 });
    expect(signer.verify(token)).toEqual({ value: 'x', exp: now() + 60_000 });
  });

  it('rejects a tampered, malformed or expired token', () => {
    const signer = createPayloadSigner('k'.repeat(32), now);
    const token = signer.sign({ value: 'x', exp: now() + 60_000 });
    expect(signer.verify(`${token}x`)).toBeNull();
    expect(signer.verify('not-a-token')).toBeNull();
    expect(signer.verify('abc.def')).toBeNull();
    expect(
      signer.verify(signer.sign({ value: 'x', exp: now() - 1 })),
    ).toBeNull();
  });

  it('requires a long enough key', () => {
    expect(() => createPayloadSigner('short')).toThrow(
      'session key is too short',
    );
  });
});

describe('session use cases', () => {
  it('starts login with state, nonce and a PKCE challenge', async () => {
    const { identity, store, signer } = fixture();
    const { beginLogin } = createSessionUseCases({
      identity,
      store,
      signer,
      now,
      random: (bytes) => `${bytes}`.padStart(4, '0'),
    });
    const started = await beginLogin('https://api.example/auth/callback');
    expect(started.authorizationUrl).toBe(
      'https://issuer.example/authorize?state=generated',
    );
    expect(identity.authorizationUrl).toHaveBeenCalledWith({
      state: '0032',
      nonce: '0016',
      codeChallenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      redirectUri: 'https://api.example/auth/callback',
    });
    expect(signer.verify(started.pendingToken)).toMatchObject({
      state: '0032',
      nonce: '0016',
      verifier: '0032',
    });
  });

  it('signs in a mapped user', async () => {
    const { identity, store, signer } = fixture();
    const sessions = createSessionUseCases({ identity, store, signer, now });
    const pending = signer.sign({
      state: 'state-1',
      nonce: 'nonce-1',
      verifier: 'verifier-1',
      exp: now() + 60_000,
    });
    const result = await sessions.completeLogin({
      code: 'code-1',
      state: 'state-1',
      pendingToken: pending,
      redirectUri: 'https://api.example/auth/callback',
    });
    expect(result).toMatchObject({
      status: 'signed_in',
      creatorId: 'creator-1',
    });
    expect(identity.exchange).toHaveBeenCalledWith({
      code: 'code-1',
      codeVerifier: 'verifier-1',
      nonce: 'nonce-1',
      redirectUri: 'https://api.example/auth/callback',
    });
    if (result?.status !== 'signed_in') throw new Error('expected sign-in');
    expect(store.resolveCreatorForVerifiedIdentity).toHaveBeenCalledWith({
      issuer,
      subject: 'subject-1',
      email: 'user@example.com',
    });
    expect(await sessions.sessionCreator(result.token)).toBe('creator-1');
  });

  it('refuses a state mismatch, a bad exchange and an expired pending login', async () => {
    const { identity, store, signer } = fixture();
    const sessions = createSessionUseCases({ identity, store, signer, now });
    const pending = signer.sign({
      state: 'state-1',
      nonce: 'nonce-1',
      verifier: 'verifier-1',
      exp: now() + 60_000,
    });
    expect(
      await sessions.completeLogin({
        code: 'code-1',
        state: 'state-2',
        pendingToken: pending,
        redirectUri: 'https://api.example/auth/callback',
      }),
    ).toBeNull();
    expect(
      await sessions.completeLogin({
        code: 'code-1',
        state: 'state-1',
        pendingToken: null,
        redirectUri: 'https://api.example/auth/callback',
      }),
    ).toBeNull();
    const expired = signer.sign({
      state: 'state-1',
      nonce: 'nonce-1',
      verifier: 'verifier-1',
      exp: now() - 1,
    });
    expect(
      await sessions.completeLogin({
        code: 'code-1',
        state: 'state-1',
        pendingToken: expired,
        redirectUri: 'https://api.example/auth/callback',
      }),
    ).toBeNull();

    vi.mocked(identity.exchange).mockResolvedValueOnce(null);
    expect(
      await sessions.completeLogin({
        code: 'code-1',
        state: 'state-1',
        pendingToken: pending,
        redirectUri: 'https://api.example/auth/callback',
      }),
    ).toBeNull();
  });

  it('reports a verified identity without a provisioned tenant', async () => {
    const { identity, store, signer } = fixture(null);
    const sessions = createSessionUseCases({ identity, store, signer, now });
    const pending = signer.sign({
      state: 'state-1',
      nonce: 'nonce-1',
      verifier: 'verifier-1',
      exp: now() + 60_000,
    });
    expect(
      await sessions.completeLogin({
        code: 'code-1',
        state: 'state-1',
        pendingToken: pending,
        redirectUri: 'https://api.example/auth/callback',
      }),
    ).toEqual({
      status: 'unprovisioned',
      issuer,
      subject: 'subject-1',
    });
  });

  it('refuses a sign-in with an unverified or missing email', async () => {
    const { identity, store, signer } = fixture();
    const sessions = createSessionUseCases({ identity, store, signer, now });
    const pending = signer.sign({
      state: 'state-1',
      nonce: 'nonce-1',
      verifier: 'verifier-1',
      exp: now() + 60_000,
    });

    for (const claims of [
      { email: null, emailVerified: false },
      { email: 'user@example.com', emailVerified: false },
      { email: '   ', emailVerified: true },
    ]) {
      vi.mocked(identity.exchange).mockResolvedValueOnce({
        issuer,
        subject: 'subject-1',
        ...claims,
      });
      expect(
        await sessions.completeLogin({
          code: 'code-1',
          state: 'state-1',
          pendingToken: pending,
          redirectUri: 'https://api.example/auth/callback',
        }),
        JSON.stringify(claims),
      ).toEqual({
        status: 'email_unverified',
        issuer,
        subject: 'subject-1',
      });
    }
    expect(store.resolveCreatorForVerifiedIdentity).not.toHaveBeenCalled();
  });

  it('re-checks the mapping on every session read', async () => {
    const { identity, store, signer } = fixture();
    const sessions = createSessionUseCases({ identity, store, signer, now });
    const token = signer.sign({
      issuer,
      subject: 'subject-1',
      exp: now() + 60_000,
    });
    expect(await sessions.sessionCreator(token)).toBe('creator-1');
    expect(store.findCreatorForSubject).toHaveBeenCalledWith(
      issuer,
      'subject-1',
    );
    vi.mocked(store.findCreatorForSubject).mockResolvedValueOnce(null);
    expect(await sessions.sessionCreator(token)).toBeNull();
    expect(await sessions.sessionCreator(null)).toBeNull();
  });
});
