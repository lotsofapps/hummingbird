import {
  createAesGcmEncryption,
  createPurchaseHandleSigner,
} from '@hummingbird/application/commerce';
import { createNotificationUseCases } from '@hummingbird/application/notifications';
import {
  createServicePlanUseCases,
  createUnavailableServicePlanBilling,
} from '@hummingbird/application/service-plan';
import { createOperatorUseCases } from '@hummingbird/application/operator';
import {
  createServiceLog,
  serviceSink,
  type LogWrite,
} from '@hummingbird/observability';
import {
  createPool,
  hashApiToken,
  PostgresCommerceStore,
  PostgresConnectionStore,
  PostgresCreatorReadStore,
  PostgresCreatorSettingsStore,
  PostgresLedger,
  PostgresOfferStore,
  PostgresOperatorStore,
  PostgresRunEvents,
  PostgresServicePlanStore,
  readOperationalCounts,
} from '@hummingbird/db';
import { applyMigrations } from '@hummingbird/db/migrate';
import type { CreatorService } from '@hummingbird/providers';
import {
  createCreatorService,
  createWaffoServicePlanBilling,
  createSmtpEmailSender,
  parseCreatorEndpointAllowlist,
} from '@hummingbird/providers';
import { requiredEnv } from '@hummingbird/config';
import { createWebhookAlerter } from './alerts.js';
import { parseTrustProxy } from './deployment.js';
import { assertEnvironment } from './env.js';
import { createServer } from './server.js';
import { createSignInAuth } from './sign-in.js';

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

// Read through a parameter so Bun's compiler cannot inline the build-time
// NODE_ENV into a compiled binary; the runtime value chooses the guards.
function nodeEnvValue(env: NodeJS.ProcessEnv): string | undefined {
  return env.NODE_ENV;
}

const production = nodeEnvValue(process.env) === 'production';
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY, { production });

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
const creatorEndpoints = parseCreatorEndpointAllowlist(
  process.env.CREATOR_ENDPOINT_ALLOWLIST,
  { production },
);
const connections = new PostgresConnectionStore(
  pool,
  encryption,
  creatorEndpoints,
);
const runEvents = new PostgresRunEvents(pool);
// The creator client is built before the server; bind its run log to the
// server's logger once the server exists.
let logCreatorAnswer: (line: Record<string, unknown>) => void = () => undefined;
const creator: CreatorService = createCreatorService(connections, {
  allowlist: creatorEndpoints,
  log: (line) => logCreatorAnswer(line),
});
const alertUrl = process.env.ALERT_WEBHOOK_URL;
const alert = alertUrl ? createWebhookAlerter(alertUrl) : undefined;
const smtpUrl = process.env.SMTP_URL;
const smtpFrom = process.env.SMTP_FROM;
const email =
  smtpUrl && smtpFrom ? createSmtpEmailSender(smtpUrl, smtpFrom) : undefined;
const waffoMerchantId = process.env.PLATFORM_WAFFO_MERCHANT_ID;
const waffoPrivateKey = process.env.PLATFORM_WAFFO_PRIVATE_KEY?.replaceAll(
  '\\n',
  '\n',
);
const waffoWebhookPublicKey =
  process.env.PLATFORM_WAFFO_WEBHOOK_PUBLIC_KEY?.replaceAll('\\n', '\n');
const waffoStoreSlug = process.env.PLATFORM_WAFFO_STORE_SLUG;
const waffoProductStarter = process.env.PLATFORM_WAFFO_PRODUCT_STARTER;
const waffoProductBuilder = process.env.PLATFORM_WAFFO_PRODUCT_BUILDER;
const waffoProductStudio = process.env.PLATFORM_WAFFO_PRODUCT_STUDIO;
const waffoProductStudioExtraBlock =
  process.env.PLATFORM_WAFFO_PRODUCT_STUDIO_EXTRA_BLOCK;
const waffoEnvironmentValue = process.env.PLATFORM_WAFFO_ENVIRONMENT?.trim();
const waffoEnvironment =
  !waffoEnvironmentValue || waffoEnvironmentValue === 'prod'
    ? 'prod'
    : waffoEnvironmentValue === 'test'
      ? 'test'
      : null;
const servicePlanBilling =
  waffoMerchantId &&
  waffoPrivateKey &&
  waffoWebhookPublicKey &&
  waffoStoreSlug &&
  waffoProductStarter &&
  waffoProductBuilder &&
  waffoProductStudio &&
  waffoProductStudioExtraBlock &&
  waffoEnvironment
    ? createWaffoServicePlanBilling({
        merchantId: waffoMerchantId,
        privateKey: waffoPrivateKey,
        webhookPublicKey: waffoWebhookPublicKey,
        storeSlug: waffoStoreSlug,
        productIds: {
          starter: waffoProductStarter,
          builder: waffoProductBuilder,
          studio: waffoProductStudio,
          studioExtraBlock: waffoProductStudioExtraBlock,
        },
        environment: waffoEnvironment,
      })
    : createUnavailableServicePlanBilling();
const servicePlan = createServicePlanUseCases({
  store: new PostgresServicePlanStore(pool),
  billing: servicePlanBilling,
  encryption,
  email,
});

const signIn = createSignInAuth(process.env);
const auth = signIn.auth;
function envText(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  return trimmed;
}
const buyerUrl = envText(process.env.BUYER_URL);
const buyerOrigin =
  envText(process.env.BUYER_ORIGIN) ??
  (buyerUrl ? new URL(buyerUrl).origin : undefined);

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
  notifications,
  servicePlan,
  creator,
  connections,
  handles,
  encryption,
  hashToken: hashApiToken,
  email,
  alert,
  operatorToken: process.env.OPERATOR_TOKEN,
  operatorId: process.env.OPERATOR_ID,
  operatorRequests,
  auth,
  creatorEndpoints,
  dashboardOrigin: process.env.DASHBOARD_ORIGIN,
  buyerOrigin,
  ticketBaseUrl:
    buyerUrl ?? process.env.DASHBOARD_URL ?? process.env.CREATOR_API_PUBLIC_URL,
  platformBaseUrl: buyerUrl ?? process.env.CREATOR_API_PUBLIC_URL,
  trustProxy,
  runEvents,
  readiness: async () => {
    await pool.query('SELECT 1');
  },
  gauges: async () => {
    const counts = await readOperationalCounts(pool);
    return [
      {
        name: 'hummingbird_claims_issued',
        help: 'Claim codes issued.',
        value: counts.claimsIssued,
      },
      {
        name: 'hummingbird_claims_redeemed',
        help: 'Claim codes redeemed.',
        value: counts.claimsRedeemed,
      },
      {
        name: 'hummingbird_orders_pending_confirmation',
        help: 'Paid orders waiting for reservation confirmation.',
        value: counts.ordersPendingConfirmation,
      },
      {
        name: 'hummingbird_orders_resolution_required',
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

const shutdown = async () => {
  await app.close();
  await pool.end();
};
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void shutdown();
  });
}
