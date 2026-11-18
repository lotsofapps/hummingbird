import {
  createAesGcmEncryption,
  createPurchaseHandleSigner,
} from '@flea-market/application/commerce';
import { createPayloadSigner } from '@flea-market/application/session';
import { createNotificationUseCases } from '@flea-market/application/notifications';
import {
  createPool,
  hashCreatorKey,
  PostgresCommerceStore,
  PostgresConnectionStore,
  PostgresCreatorReadStore,
  PostgresCreatorSettingsStore,
  PostgresFeeModelStore,
  PostgresLedger,
  PostgresOfferStore,
  readOperationalCounts,
} from '@flea-market/db';
import type {
  CreatorService,
  PaymentProviderReader,
} from '@flea-market/providers';
import {
  createCreatorService,
  createGithubProvider,
  createOidcProvider,
  createPaymentProviderReader,
  createSmtpEmailSender,
  parseCreatorEndpointAllowlist,
} from '@flea-market/providers';
import { createPaddlePaymentProvider } from '@flea-market/providers/paddle';
import { createPaypalPaymentProvider } from '@flea-market/providers/paypal';
import { createStripePaymentProvider } from '@flea-market/providers/stripe';
import { createWebhookAlerter } from './alerts.js';
import { parseTrustProxy } from './deployment.js';
import { assertEnvironment } from './env.js';
import type { DashboardAuth } from './server.js';
import { createServer } from './server.js';

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function previousHandleKeys(value: string | undefined): Record<string, string> {
  if (!value) return {};
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error('PURCHASE_HANDLE_PREVIOUS_KEYS must be a JSON object');
  const keys: Record<string, string> = {};
  for (const [version, key] of Object.entries(parsed)) {
    if (typeof key !== 'string')
      throw new Error(
        'PURCHASE_HANDLE_PREVIOUS_KEYS values must be hex strings',
      );
    keys[version] = key;
  }
  return keys;
}

assertEnvironment(process.env);

const trustProxy = parseTrustProxy(process.env.TRUST_PROXY, {
  production: process.env.NODE_ENV === 'production',
});

const encryption = createAesGcmEncryption(
  requiredEnv('COMMERCE_ENCRYPTION_KEY'),
);
const handles = createPurchaseHandleSigner(
  requiredEnv('PURCHASE_HANDLE_KEY_VERSION'),
  requiredEnv('PURCHASE_HANDLE_KEY'),
  previousHandleKeys(process.env.PURCHASE_HANDLE_PREVIOUS_KEYS),
);
const pool = createPool();
const store = new PostgresCommerceStore(pool);
const offers = new PostgresOfferStore(pool);
const reads = new PostgresCreatorReadStore(pool);
const notifications = createNotificationUseCases({
  store: new PostgresCreatorSettingsStore(pool),
  encryption,
});
const ledger = new PostgresLedger(pool);
const fees = new PostgresFeeModelStore(pool);
const creatorEndpoints = parseCreatorEndpointAllowlist(
  process.env.CREATOR_ENDPOINT_ALLOWLIST,
  { production: process.env.NODE_ENV === 'production' },
);
const connections = new PostgresConnectionStore(
  pool,
  encryption,
  creatorEndpoints,
);
const creator: CreatorService = createCreatorService(connections, {
  allowlist: creatorEndpoints,
});
const successUrl =
  process.env.CHECKOUT_SUCCESS_URL ?? requiredEnv('STRIPE_SUCCESS_URL');
const cancelUrl =
  process.env.CHECKOUT_CANCEL_URL ?? requiredEnv('STRIPE_CANCEL_URL');
const providers: PaymentProviderReader = createPaymentProviderReader([
  createStripePaymentProvider({
    connections,
    successUrl,
    cancelUrl,
  }),
  createPaddlePaymentProvider({
    connections,
    successUrl,
    ...(process.env.PADDLE_API_BASE
      ? { apiBase: process.env.PADDLE_API_BASE }
      : {}),
    ...(process.env.PADDLE_TAX_CATEGORY
      ? { taxCategory: process.env.PADDLE_TAX_CATEGORY }
      : {}),
  }),
  createPaypalPaymentProvider({
    connections,
    successUrl,
    cancelUrl,
    ...(process.env.PAYPAL_API_BASE
      ? { apiBase: process.env.PAYPAL_API_BASE }
      : {}),
  }),
]);

const alertUrl = process.env.ALERT_WEBHOOK_URL;
const alert = alertUrl ? createWebhookAlerter(alertUrl) : undefined;
const smtpUrl = process.env.SMTP_URL;
const smtpFrom = process.env.SMTP_FROM;
const email =
  smtpUrl && smtpFrom ? createSmtpEmailSender(smtpUrl, smtpFrom) : undefined;

const oidc = {
  issuer: process.env.OIDC_ISSUER,
  clientId: process.env.OIDC_CLIENT_ID,
  clientSecret: process.env.OIDC_CLIENT_SECRET,
  sessionKey: process.env.SESSION_KEY,
  publicUrl: process.env.CREATOR_API_PUBLIC_URL,
  dashboardUrl: process.env.DASHBOARD_URL,
};
const configured = Object.values(oidc).filter((value) => value).length;
let auth: DashboardAuth | undefined;
if (configured === Object.keys(oidc).length) {
  const publicUrl = oidc.publicUrl!.replace(/\/$/, '');
  const githubClientId = process.env.GITHUB_CLIENT_ID;
  const githubClientSecret = process.env.GITHUB_CLIENT_SECRET;
  auth = {
    identity: createOidcProvider({
      issuer: oidc.issuer!,
      clientId: oidc.clientId!,
      clientSecret: oidc.clientSecret!,
    }),
    signer: createPayloadSigner(oidc.sessionKey!),
    redirectUri: `${publicUrl}/auth/callback`,
    dashboardUrl: oidc.dashboardUrl!,
    ...(githubClientId && githubClientSecret
      ? {
          github: {
            identity: createGithubProvider({
              clientId: githubClientId,
              clientSecret: githubClientSecret,
            }),
            redirectUri: `${publicUrl}/auth/github/callback`,
          },
        }
      : {}),
  };
} else if (configured > 0) {
  console.warn('OIDC is partially configured; dashboard sign-in is disabled');
}

const app = createServer({
  store,
  offers,
  reads,
  ledger,
  fees,
  notifications,
  creator,
  providers,
  handles,
  encryption,
  hashKey: hashCreatorKey,
  email,
  alert,
  operatorToken: process.env.OPERATOR_TOKEN,
  operatorId: process.env.OPERATOR_ID,
  auth,
  dashboardOrigin: process.env.DASHBOARD_ORIGIN,
  trustProxy,
  readiness: async () => {
    await pool.query('SELECT 1');
  },
  gauges: async () => {
    const counts = await readOperationalCounts(pool);
    return [
      {
        name: 'fm_claims_issued',
        help: 'Claim codes issued.',
        value: counts.claimsIssued,
      },
      {
        name: 'fm_claims_redeemed',
        help: 'Claim codes redeemed.',
        value: counts.claimsRedeemed,
      },
      {
        name: 'fm_orders_pending_confirmation',
        help: 'Paid orders waiting for reservation confirmation.',
        value: counts.ordersPendingConfirmation,
      },
      {
        name: 'fm_orders_resolution_required',
        help: 'Orders that need creator resolution.',
        value: counts.ordersResolutionRequired,
      },
    ];
  },
});
const port = Number(process.env.PORT ?? 3000);

try {
  await app.listen({ host: '0.0.0.0', port });
} catch (error) {
  app.log.error(error);
  await pool.end();
  process.exitCode = 1;
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await app.close();
    await pool.end();
  });
}
