import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

export const sessionTtlMs = 8 * 60 * 60_000;
export const pendingLoginTtlMs = 10 * 60_000;

export type OidcIdentity = {
  issuer: string;
  subject: string;
  email: string | null;
  emailVerified: boolean;
};

export type IdentityProvider = {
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

export type SessionStore = {
  resolveCreatorForVerifiedIdentity(identity: {
    issuer: string;
    subject: string;
    email: string;
  }): Promise<string | null>;
  findCreatorForSubject(
    issuer: string,
    subject: string,
  ): Promise<string | null>;
};

export type PayloadSigner = {
  sign(payload: Record<string, unknown>): string;
  verify(token: string): Record<string, unknown> | null;
};

export type LoginResult =
  | { status: 'signed_in'; token: string; creatorId: string }
  | { status: 'unprovisioned'; issuer: string; subject: string }
  | { status: 'email_unverified'; issuer: string; subject: string }
  | null;

/** One account key for every provider: trimmed, lower-case email. */
export function normalizeVerifiedEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hmac(key: string, body: string): string {
  return createHmac('sha256', key).update(body).digest('base64url');
}

export function createPayloadSigner(
  key: string,
  now: () => number = Date.now,
): PayloadSigner {
  if (key.length < 16) throw new Error('session key is too short');
  return {
    sign(payload) {
      const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
      return `${body}.${hmac(key, body)}`;
    },
    verify(token) {
      const separator = token.lastIndexOf('.');
      if (separator <= 0) return null;
      const body = token.slice(0, separator);
      const signature = Buffer.from(token.slice(separator + 1));
      const expected = Buffer.from(hmac(key, body));
      if (
        signature.length !== expected.length ||
        !timingSafeEqual(signature, expected)
      )
        return null;
      let payload: unknown;
      try {
        payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      } catch {
        return null;
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload))
        return null;
      const expiresAt = (payload as { exp?: unknown }).exp;
      if (typeof expiresAt !== 'number' || expiresAt <= now()) return null;
      return payload as Record<string, unknown>;
    },
  };
}

function sameSecret(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type SessionDependencies = {
  identity: IdentityProvider;
  store: SessionStore;
  signer: PayloadSigner;
  now?: (() => number) | undefined;
  random?: ((bytes: number) => string) | undefined;
};

export function createSessionUseCases({
  identity,
  store,
  signer,
  now = Date.now,
  random = (bytes) => randomBytes(bytes).toString('base64url'),
}: SessionDependencies) {
  return {
    async beginLogin(
      redirectUri: string,
    ): Promise<{ authorizationUrl: string; pendingToken: string }> {
      const state = random(32);
      const nonce = random(16);
      const verifier = random(32);
      const challenge = createHash('sha256')
        .update(verifier)
        .digest('base64url');
      const authorizationUrl = await identity.authorizationUrl({
        state,
        nonce,
        codeChallenge: challenge,
        redirectUri,
      });
      return {
        authorizationUrl,
        pendingToken: signer.sign({
          state,
          nonce,
          verifier,
          exp: now() + pendingLoginTtlMs,
        }),
      };
    },

    async completeLogin(input: {
      code: string;
      state: string;
      pendingToken: string | null;
      redirectUri: string;
    }): Promise<LoginResult> {
      if (!input.pendingToken) return null;
      const pending = signer.verify(input.pendingToken);
      if (
        !pending ||
        typeof pending.state !== 'string' ||
        !sameSecret(pending.state, input.state) ||
        typeof pending.nonce !== 'string' ||
        typeof pending.verifier !== 'string'
      )
        return null;
      let verified: OidcIdentity | null;
      try {
        verified = await identity.exchange({
          code: input.code,
          codeVerifier: pending.verifier,
          nonce: pending.nonce,
          redirectUri: input.redirectUri,
        });
      } catch {
        return null;
      }
      if (!verified) return null;
      const email = verified.email
        ? normalizeVerifiedEmail(verified.email)
        : '';
      if (!email || !verified.emailVerified)
        return {
          status: 'email_unverified',
          issuer: verified.issuer,
          subject: verified.subject,
        };
      const creatorId = await store.resolveCreatorForVerifiedIdentity({
        issuer: verified.issuer,
        subject: verified.subject,
        email,
      });
      if (!creatorId)
        return {
          status: 'unprovisioned',
          issuer: verified.issuer,
          subject: verified.subject,
        };
      return {
        status: 'signed_in',
        creatorId,
        token: signer.sign({
          issuer: verified.issuer,
          subject: verified.subject,
          exp: now() + sessionTtlMs,
        }),
      };
    },

    async sessionCreator(token: string | null): Promise<string | null> {
      if (!token) return null;
      const payload = signer.verify(token);
      if (
        !payload ||
        typeof payload.issuer !== 'string' ||
        typeof payload.subject !== 'string'
      )
        return null;
      return store.findCreatorForSubject(payload.issuer, payload.subject);
    },
  };
}
