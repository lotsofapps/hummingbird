/**
 * Dashboard sign-in as a registry.
 *
 * Each provider is one entry: an id, a display label, the credential variables
 * that must all be set, and the adapter that turns those credentials into an
 * identity provider. The routes are derived from the enabled entries, so a new
 * provider changes this list and its credentials, never the route code.
 *
 * An entry is enabled exactly when its credentials are complete. A partial
 * entry is skipped and named in a startup warning. `env.ts` refuses a partial
 * set before any adapter is built, so this skip is the registry's own guard.
 */
import type {
  IdentityProvider,
  PayloadSigner,
} from '@hummingbird/application/session';
import { createPayloadSigner } from '@hummingbird/application/session';
import {
  createGithubProvider,
  createOidcProvider,
} from '@hummingbird/providers';

export type SignInEnvironment = Readonly<Record<string, string | undefined>>;

/** One enabled provider, with the routes derived for it. */
export type DashboardSignInProvider = {
  id: string;
  label: string;
  identity: IdentityProvider;
  /** Canonical route, `/auth/login/<provider>`. */
  loginPath: string;
  /** Canonical route, `/auth/<provider>/callback`. */
  callbackPath: string;
  /** The URI sent to the provider and used in the token exchange. */
  redirectUri: string;
  /** Route kept for a single-provider deployment, when it differs. */
  defaultLoginPath?: string | undefined;
  /** Callback route that matches the redirect URI, when it differs. */
  defaultCallbackPath?: string | undefined;
  pendingCookie: string;
};

export type DashboardAuth = {
  providers: readonly DashboardSignInProvider[];
  signer: PayloadSigner;
  dashboardUrl: string;
};

export type SignInProviderDefinition = {
  id: string;
  label: (env: SignInEnvironment) => string;
  /** Every variable of the group must be set, or none of them. */
  credentials: readonly string[];
  /** Stable callback the provider is registered against. */
  defaultCallbackPath: string;
  pendingCookie: string;
  create: (credentials: Readonly<Record<string, string>>) => IdentityProvider;
};

function value(entry: string | undefined): string | undefined {
  const trimmed = entry?.trim();
  if (!trimmed) return undefined;
  return trimmed;
}

function credential(
  credentials: Readonly<Record<string, string>>,
  name: string,
): string {
  const found = credentials[name];
  if (!found) throw new Error(`${name} is required`);
  return found;
}

export const signInProviderDefinitions: readonly SignInProviderDefinition[] = [
  {
    id: 'oidc',
    // OIDC covers Google, Entra, Auth0 and Keycloak unchanged; only the
    // issuer, client pair and this label differ.
    label: (env) => value(env.OIDC_LABEL) ?? 'OIDC',
    credentials: ['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET'],
    defaultCallbackPath: '/auth/callback',
    pendingCookie: 'hb_oidc',
    create: (credentials) =>
      createOidcProvider({
        issuer: credential(credentials, 'OIDC_ISSUER'),
        clientId: credential(credentials, 'OIDC_CLIENT_ID'),
        clientSecret: credential(credentials, 'OIDC_CLIENT_SECRET'),
      }),
  },
  {
    id: 'github',
    label: () => 'GitHub',
    credentials: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'],
    defaultCallbackPath: '/auth/github/callback',
    pendingCookie: 'hb_github',
    create: (credentials) =>
      createGithubProvider({
        clientId: credential(credentials, 'GITHUB_CLIENT_ID'),
        clientSecret: credential(credentials, 'GITHUB_CLIENT_SECRET'),
      }),
  },
];

const sessionVariables = [
  'SESSION_KEY',
  'CREATOR_API_PUBLIC_URL',
  'DASHBOARD_URL',
] as const;

export type CreateSignInAuthOptions = {
  /** Test seam: replace an adapter while keeping the registry's decisions. */
  createIdentity?:
    ((definition: SignInProviderDefinition) => IdentityProvider) | undefined;
};

export type SignInAuth = {
  auth: DashboardAuth | undefined;
  warnings: readonly string[];
};

export function createSignInAuth(
  env: SignInEnvironment,
  options: CreateSignInAuthOptions = {},
): SignInAuth {
  const warnings: string[] = [];
  const enabled: {
    definition: SignInProviderDefinition;
    credentials: Record<string, string>;
  }[] = [];

  for (const definition of signInProviderDefinitions) {
    const credentials: Record<string, string> = {};
    const missing: string[] = [];
    for (const name of definition.credentials) {
      const found = value(env[name]);
      if (found) credentials[name] = found;
      else missing.push(name);
    }
    if (missing.length === definition.credentials.length) continue;
    if (missing.length > 0) {
      warnings.push(
        `${definition.label(env)} sign-in is disabled: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} unset; ${definition.credentials.join(', ')} must be all set or all unset`,
      );
      continue;
    }
    enabled.push({ definition, credentials });
  }

  if (enabled.length === 0) return { auth: undefined, warnings };

  const missingSession = sessionVariables.filter((name) => !value(env[name]));
  if (missingSession.length > 0) {
    warnings.push(
      `Dashboard sign-in is disabled: ${missingSession.join(', ')} ${missingSession.length === 1 ? 'is' : 'are'} unset`,
    );
    return { auth: undefined, warnings };
  }

  const publicUrlValue = value(env.CREATOR_API_PUBLIC_URL);
  const dashboardUrl = value(env.DASHBOARD_URL);
  const sessionKey = value(env.SESSION_KEY);
  if (!publicUrlValue || !dashboardUrl || !sessionKey) {
    warnings.push('Dashboard sign-in is disabled: session variables are unset');
    return { auth: undefined, warnings };
  }
  const publicUrl = publicUrlValue.replace(/\/$/, '');
  const single = enabled.length === 1;
  const providers = enabled.map(
    ({ definition, credentials }): DashboardSignInProvider => {
      const callbackPath = `/auth/${definition.id}/callback`;
      return {
        id: definition.id,
        label: definition.label(env),
        identity:
          options.createIdentity?.(definition) ??
          definition.create(credentials),
        loginPath: `/auth/login/${definition.id}`,
        callbackPath,
        redirectUri: `${publicUrl}${definition.defaultCallbackPath}`,
        ...(single ? { defaultLoginPath: '/auth/login' } : {}),
        ...(definition.defaultCallbackPath === callbackPath
          ? {}
          : { defaultCallbackPath: definition.defaultCallbackPath }),
        pendingCookie: definition.pendingCookie,
      };
    },
  );

  return {
    auth: {
      providers,
      signer: createPayloadSigner(sessionKey),
      dashboardUrl,
    },
    warnings,
  };
}
