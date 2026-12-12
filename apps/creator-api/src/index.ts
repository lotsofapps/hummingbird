import {
  createAesGcmEncryption,
  createPurchaseHandleSigner,
} from '@hummingbird/application/commerce';
import { createNotificationUseCases } from '@hummingbird/application/notifications';
import { createOperatorUseCases } from '@hummingbird/application/operator';
import {
  createServiceLog,
  serviceSink,
  type LogWrite,
} from '@hummingbird/observability';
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
  PostgresOperatorStore,
  PostgresRunEvents,
  readOperationalCounts,
} from '@hummingbird/db';
import { applyMigrations } from '@hummingbird/db/migrate';
import type {
  CreatorService,
  PaymentProviderReader,
} from '@hummingbird/providers';
import {
  createCreatorService,
  createPaymentProviderReader,
  createSmtpEmailSender,
  parseCreatorEndpointAllowlist,
} from '@hummingbird/providers';
import { createPaddlePaymentProvider } from '@hummingbird/providers/paddle';
import { createPaypalPaymentProvider } from '@hummingbird/providers/paypal';
import { createStripePaymentProvider } from '@hummingbird/providers/stripe';
import { createWebhookAlerter } from './alerts.js';
import { parseTrustProxy } from './deployment.js';
import { assertEnvironment } from './env.js';
import { createServer } from './server.js';
import { createSignInAuth } from './sign-in.js';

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
const runEvents = new PostgresRunEvents(pool);
// The creator client is built before the server; bind its run log to the
// server's logger once the server exists.
let logCreatorAnswer: (line: Record<string, unknown>) => void = () => {};
const creator: CreatorService = createCreatorService(connections, {
  allowlist: creatorEndpoints,
  log: (line) => logCreatorAnswer(line),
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

const signIn = createSignInAuth(process.env);
const auth = signIn.auth;

const operatorRequests = createOperatorUseCases({
  store: new PostgresOperatorStore(pool),
});

const app = createServer({
  build: {
    version: process.env.HB_VERSION ?? null,
    commit: process.env.HB_COMMIT ?? null,
  },
  store,
  offers,
  reads,
  ledger,
  fees,
  notifications,
  creator,
  connections,
  providers,
  handles,
  encryption,
  hashKey: hashCreatorKey,
  email,
  alert,
  operatorToken: process.env.OPERATOR_TOKEN,
  operatorId: process.env.OPERATOR_ID,
  operatorRequests,
  auth,
  creatorEndpoints,
  dashboardOrigin: process.env.DASHBOARD_ORIGIN,
  ticketBaseUrl:
    process.env.DASHBOARD_URL ?? process.env.CREATOR_API_PUBLIC_URL,
  platformBaseUrl: process.env.CREATOR_API_PUBLIC_URL,
  trustProxy,
  runEvents,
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
const systemLog = createServiceLog({
  service: 'creator-api',
  write: serviceSink(app.log),
});
logCreatorAnswer = (line) => systemLog.write(line as LogWrite);
for (const warning of signIn.warnings)
  systemLog.write({
    event: 'config.disabled',
    level: 'warn',
    capability: 'signin',
    msg: warning,
  });

const port = Number(process.env.PORT ?? 3000);

try {
  // The schema moves before the port opens. A free Render instance runs no
  // pre-deploy command, so the service that needs the schema brings it. The
  // advisory lock inside applyMigrations makes two services booting together
  // queue instead of racing the same file. A failure here ends the process
  // without listening, which is what the platform's health check sees.
  await applyMigrations(pool);
  await app.listen({ host: '0.0.0.0', port });
} catch (error) {
  systemLog.write({
    event: 'service.start.failed',
    level: 'error',
    cause: error instanceof Error ? error.message : String(error),
  });
  await pool.end();
  process.exitCode = 1;
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await app.close();
    await pool.end();
  });
}
