import { timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import Fastify, { LogController } from 'fastify';
import type { FastifyReply, FastifyServerOptions } from 'fastify';
import cors from '@fastify/cors';
import type {
  CommerceAlert,
  CommerceEncryption,
  CommerceStore,
  EmailSender,
  PurchaseHandleSigner,
} from '@hummingbird/application/commerce';
import { createCommerceUseCases } from '@hummingbird/application/commerce';
import type { Ledger } from '@hummingbird/application';
import {
  createBalanceUseCase,
  createEntitlementRevocationUseCase,
} from '@hummingbird/application';
import {
  CreatorEndpointInUseError,
  CreatorEndpointNotFoundError,
  CreatorServiceSecretRejectedError,
  CreatorEndpointUnreachableError,
  createCreatorEndpointUseCases,
} from '@hummingbird/application/creator-endpoints';
import type { OfferStore } from '@hummingbird/application/offers';
import {
  createOfferUseCases,
  PlanInUseError,
} from '@hummingbird/application/offers';
import type { CreatorReadStore } from '@hummingbird/application/reads';
import { createReadUseCases } from '@hummingbird/application/reads';
import type { NotificationUseCases } from '@hummingbird/application/notifications';
import type { RunEventPort } from '@hummingbird/application/run-events';
import { createRunEventLog } from '@hummingbird/application/run-events';
import {
  createHttpMetrics,
  createMetricsRegistry,
  createRunLog,
  createServiceLog,
  serviceLoggerOptions,
  serviceSink,
  type Gauge,
  type LeveledLogger,
  type LogService,
  type RunLog,
  type ServiceLog,
} from '@hummingbird/observability';
import {
  createSessionUseCases,
  pendingLoginTtlMs,
  sessionTtlMs,
} from '@hummingbird/application/session';
import {
  attachCreatorEndpointRequest,
  saveCreatorEndpointRequest,
  saveOfferOptionsRequest,
  saveProjectConfigRequest,
  saveProjectMarketplaceRequest,
  saveProfileRequest,
  checkoutRequest,
  claimRedemption,
  couponQuoteRequest,
  createCouponRequest,
  createIntegrationLinkRequest,
  createItemRequest,
  createOfferRequest,
  createPlanRequest,
  createPlanVersionRequest,
  createProjectRequest,
  integrationClaimCodeRequest,
  createProjectServiceRequest,
  issueClaimCodeRequest,
  mintTicketRequest,
  paidNoticeRequest,
  projectListQuery,
  projectQuery,
  provisionCreatorRequest,
  recoveryHandleRequest,
  recoveryRequest,
  recoveryVerify,
  renamePlanRequest,
  renameProjectRequest,
  rollbackPlanRequest,
  setCreatorVerifiedEmailRequest,
  supportHandleRequest,
  updateCouponRequest,
  updateItemRequest,
  updateNotificationRequest,
  servicePlanChangeRequest,
  servicePlanCheckoutRequest,
  updateProjectServiceRequest,
} from '@hummingbird/contracts';
import type {
  OperatorRequestView,
  PurchaseListEntry,
} from '@hummingbird/contracts';
import type { ServicePlanUseCases } from '@hummingbird/application/service-plan';
import type { ConnectionStore } from '@hummingbird/db';
import { ConnectionExistsError, ConnectionInputError } from '@hummingbird/db';
import type {
  CreatorEndpointAllowlist,
  CreatorService,
} from '@hummingbird/providers';
import {
  isAllowedCreatorEndpoint,
  noCreatorEndpoints,
} from '@hummingbird/providers';
import { CommerceError, LedgerError } from '@hummingbird/domain/errors';
import {
  clearCookie,
  cookieNames,
  legacyCookieName,
  readCookieCompat,
  readCookies,
  serializeCookie,
} from './cookies.js';
import {
  addPurchaseHandle,
  encodePurchaseHandles,
  legacyPurchaseCookiePath,
  parsePurchaseCookie,
  purchaseCookieMaxAgeSeconds,
  purchaseCookieName,
  purchaseCookiePath,
  purchaseHandlesFromValues,
} from './purchase-cookie.js';
import { forwardedForIgnoredMetric, type TrustProxy } from './deployment.js';
import type { DashboardAuth, DashboardSignInProvider } from './sign-in.js';
import { validationMessage } from './validation-error.js';
import type { ValidationContext, ValidationIssue } from './validation-error.js';

export type { DashboardAuth } from './sign-in.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** The buyer run this request belongs to. */
    runId: string;
  }
}

export type CreatorApiDependencies = {
  store: CommerceStore;
  offers: OfferStore;
  reads: CreatorReadStore;
  ledger: Ledger;
  notifications: NotificationUseCases;
  servicePlan?: ServicePlanUseCases | undefined;
  creator: CreatorService;
  connections: ConnectionStore;
  handles: PurchaseHandleSigner;
  encryption: CommerceEncryption;
  hashToken: (rawKey: string) => string;
  /** What this build is, so a rollout can prove the new code answers. */
  build?: { version: string | null; commit: string | null } | undefined;
  email?: EmailSender | undefined;
  alert?: ((event: CommerceAlert) => Promise<void>) | undefined;
  operatorToken?: string | undefined;
  operatorId?: string | undefined;
  operatorRequests?:
    { listRequests(): Promise<OperatorRequestView[]> } | undefined;
  auth?: DashboardAuth | undefined;
  creatorEndpoints?: CreatorEndpointAllowlist | undefined;
  dashboardOrigin?: string | undefined;
  /** The buyer host origin allowed to hold the purchase cookie. */
  buyerOrigin?: string | undefined;
  /** The public page a minted ticket link points at. */
  ticketBaseUrl?: string | undefined;
  /** This deployment's own public origin, handed to creator checkout pages. */
  platformBaseUrl?: string | undefined;
  trustProxy?: TrustProxy | undefined;
  logger?: FastifyServerOptions['logger'] | undefined;
  readiness?: (() => Promise<void>) | undefined;
  gauges?: (() => Promise<readonly Gauge[]>) | undefined;
  runEvents?: RunEventPort | undefined;
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const itemDetailQuery = projectQuery.partial();

/** A ticket token is high-entropy base64url; anything else is not a ticket. */
const ticketTokenPattern = /^[A-Za-z0-9_-]{20,128}$/;

const runIdPattern = /^[A-Za-z0-9._:-]{1,200}$/;

function suppliedRunId(
  value: string | string[] | undefined,
): string | undefined {
  return typeof value === 'string' && runIdPattern.test(value)
    ? value
    : undefined;
}

export type CreatorRequest = {
  runId: string;
  log: LeveledLogger;
};

/**
 * Keep the level, stream and destination a caller chose, and add the standard
 * frame: a string level, no pid or hostname, no second timestamp, and the
 * service on every line pino writes.
 */
function loggerFor(
  logger: FastifyServerOptions['logger'] | undefined,
  service: LogService,
): NonNullable<FastifyServerOptions['logger']> {
  const standard = serviceLoggerOptions(service);
  if (logger === undefined || logger === true) return standard;
  if (logger === false) return false;
  if (typeof logger === 'object' && 'child' in logger) return logger;
  return { ...standard, ...logger };
}

function causeOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The writer for a line caused by an inbound request: pino adds req_id. */
function serviceLogFor(log: LeveledLogger): ServiceLog {
  return createServiceLog({
    service: 'creator-api',
    write: serviceSink(log),
  });
}

type SessionUseCases = ReturnType<typeof createSessionUseCases>;

type SignInCallbackRequest = {
  query: { code?: string; state?: string };
  headers: { cookie?: string | undefined };
  host: string;
  log: LeveledLogger;
};

type SignInCallbackContext = {
  request: SignInCallbackRequest;
  reply: FastifyReply;
  provider: DashboardSignInProvider;
  providerSessions: SessionUseCases;
  dashboardUrl: string;
  dashboardOrigin: string | undefined;
};

function redirectSignInError(options: {
  reply: FastifyReply;
  cookies: string[];
  dashboardUrl: string;
  code: string;
}) {
  options.reply.header('set-cookie', options.cookies);
  return options.reply.redirect(
    dashboardErrorUrl(options.dashboardUrl, options.code),
    302,
  );
}

function refuseSignIn(options: {
  reply: FastifyReply;
  cookies: string[];
  dashboardUrl: string;
  log: LeveledLogger;
  providerId: string;
  result: { issuer: string; subject: string };
  message: string;
  code: string;
}) {
  serviceLogFor(options.log).write({
    event: 'signin.refused',
    level: 'warn',
    issuer: options.result.issuer,
    subject: options.result.subject,
    provider: options.providerId,
    msg: options.message,
  });
  return redirectSignInError({
    reply: options.reply,
    cookies: options.cookies,
    dashboardUrl: options.dashboardUrl,
    code: options.code,
  });
}

function callbackCookies(provider: DashboardSignInProvider): string[] {
  return cookieNames(provider.pendingCookie).map((name) =>
    clearCookie(name, '/auth'),
  );
}

function signInFailed(options: {
  request: SignInCallbackRequest;
  reply: FastifyReply;
  provider: DashboardSignInProvider;
  cookies: string[];
  dashboardUrl: string;
  pendingToken: string | null;
}) {
  // A refusal is the one thing an operator has to see, and this route is quiet
  // by design, so say which half refused - without the code and without the
  // state. A missing cookie is the browser's business; a present cookie means
  // the exchange or the state check itself was refused.
  serviceLogFor(options.request.log).write({
    event: 'signin.failed',
    level: 'warn',
    provider: options.provider.id,
    msg: options.pendingToken
      ? 'dashboard sign-in refused: the code exchange or the state check failed'
      : 'dashboard sign-in refused: the callback carried no pending sign-in cookie',
  });
  return redirectSignInError({
    reply: options.reply,
    cookies: options.cookies,
    dashboardUrl: options.dashboardUrl,
    code: 'signin_failed',
  });
}

function refuseSignInResult(options: {
  reply: FastifyReply;
  cookies: string[];
  dashboardUrl: string;
  log: LeveledLogger;
  providerId: string;
  result: { issuer: string; subject: string };
  status: 'email_unverified' | 'unprovisioned';
}) {
  const message =
    options.status === 'email_unverified'
      ? 'dashboard sign-in refused: the provider did not verify an email address'
      : 'dashboard sign-in refused: the verified identity is not provisioned';
  return refuseSignIn({
    reply: options.reply,
    cookies: options.cookies,
    dashboardUrl: options.dashboardUrl,
    log: options.log,
    providerId: options.providerId,
    result: options.result,
    message,
    code: options.status,
  });
}

function finishSignIn(options: {
  request: SignInCallbackRequest;
  reply: FastifyReply;
  cookies: string[];
  dashboardUrl: string;
  dashboardOrigin: string | undefined;
  token: string;
}) {
  options.cookies.push(
    serializeCookie('hb_session', options.token, {
      path: '/',
      maxAgeSeconds: sessionTtlMs / 1000,
      sameSite: sessionCookieSite(
        options.request.host,
        options.dashboardOrigin,
      ),
    }),
  );
  return options.reply
    .header('set-cookie', options.cookies)
    .redirect(options.dashboardUrl, 302);
}

async function handleSignInCallback(
  context: SignInCallbackContext,
): Promise<unknown> {
  const { request, reply, provider, providerSessions, dashboardUrl } = context;
  const cookies = callbackCookies(provider);
  const { code, state } = request.query;
  if (!code || !state) {
    return redirectSignInError({
      reply,
      cookies,
      dashboardUrl,
      code: 'invalid_request',
    });
  }
  const pendingToken = readCookieCompat(
    request.headers.cookie,
    provider.pendingCookie,
  );
  const result = await providerSessions.completeLogin({
    code,
    state,
    pendingToken,
    redirectUri: provider.redirectUri,
  });
  if (!result)
    return signInFailed({
      request,
      reply,
      provider,
      cookies,
      dashboardUrl,
      pendingToken,
    });
  if (result.status !== 'signed_in') {
    return refuseSignInResult({
      reply,
      cookies,
      dashboardUrl,
      log: request.log,
      providerId: provider.id,
      result,
      status: result.status,
    });
  }
  return finishSignIn({
    ...context,
    cookies,
    token: result.token,
  });
}

// Ratchet baseline: the route table is one pre-existing function; new helpers
// live outside it. Split only when the route table is reworked.
// eslint-disable-next-line max-lines-per-function, complexity, sonarjs/cognitive-complexity
export function createServer({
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
  hashToken,
  email,
  alert,
  operatorToken,
  operatorId = 'operator',
  operatorRequests,
  auth,
  creatorEndpoints = noCreatorEndpoints,
  dashboardOrigin,
  buyerOrigin,
  ticketBaseUrl,
  platformBaseUrl,
  trustProxy = false,
  logger,
  readiness,
  gauges,
  runEvents,
  build = { version: null, commit: null },
}: CreatorApiDependencies) {
  const app = Fastify({
    logger: loggerFor(logger, 'creator-api'),
    trustProxy,
    // One line per request, written below in the standard shape, under the
    // field name the standard uses. Fastify's own pair of request lines would
    // break the one-line-one-event rule.
    logController: new LogController({
      disableRequestLogging: true,
      requestIdLogLabel: 'req_id',
    }),
  });
  app.addHook('preParsing', async (request, _reply, payload) => {
    if (request.url.split('?')[0] !== '/v1/billing/paddle/webhook')
      return payload;
    const chunks: Buffer[] = [];
    for await (const chunk of payload) {
      const bytes: Buffer = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(chunk as Uint8Array);
      chunks.push(bytes);
    }
    const rawBody = Buffer.concat(chunks);
    (request as { rawBody?: Buffer }).rawBody = rawBody;
    return Readable.from(rawBody);
  });
  const metrics = createMetricsRegistry();
  const httpMetrics = createHttpMetrics(metrics);

  // One id travels with every line a request causes and crosses services on
  // the outbound creator request. A caller that sends X-Run-Id keeps its own;
  // otherwise the request id becomes the run id.
  app.decorateRequest('runId', '');
  app.addHook('onRequest', async (request, reply) => {
    const runId = suppliedRunId(request.headers['x-run-id']) ?? request.id;
    request.runId = runId;
    reply.header('x-run-id', runId);
  });

  function runLogFor(request: CreatorRequest): RunLog {
    return newRunLog(request.runId, request.log);
  }

  /**
   * The durable variant of the same run log: the line is written and, from the
   * same call, the row that outlives the process. Without a port (unit tests),
   * the plain run log is all there is.
   */
  function newRunLog(runId: string, log: LeveledLogger): RunLog {
    if (!runEvents)
      return createRunLog({
        runId,
        service: 'creator-api',
        write: serviceSink(log),
      });
    return createRunEventLog({
      runId,
      service: 'creator-api',
      write: serviceSink(log),
      port: runEvents,
    });
  }

  const systemLog = createServiceLog({
    service: 'creator-api',
    write: serviceSink(app.log),
  });

  const systemRun = (runId: string): RunLog => newRunLog(runId, app.log);

  app.addHook('onRequest', (request, _reply, done) => {
    httpMetrics.onRequest(request);
    done();
  });
  app.addHook('onResponse', async (request, reply) => {
    httpMetrics.onResponse(request, reply);
    const status = reply.statusCode;
    serviceLogFor(request.log).write({
      event: 'request.completed',
      level: status >= 500 ? 'error' : 'info',
      run_id: request.runId,
      method: request.method,
      route: request.routeOptions.url ?? 'unmatched',
      status,
      duration_ms: Math.round(reply.elapsedTime),
      outcome: status >= 500 ? 'failed' : status >= 400 ? 'refused' : 'ok',
    });
  });
  app.addHook('onRequest', async (request, reply) => {
    if (isStatefulApiPath(request.url))
      reply.header('cache-control', 'no-store');
  });
  const proxyTrusted = Array.isArray(trustProxy)
    ? trustProxy.length > 0
    : trustProxy;
  if (!proxyTrusted) {
    const ignored = metrics.counter(
      forwardedForIgnoredMetric,
      'Requests that carried X-Forwarded-For while no proxy was trusted.',
    );
    let warned = false;
    app.addHook('onRequest', (request, _reply, done) => {
      if (request.headers['x-forwarded-for'] === undefined) {
        done();
        return;
      }
      ignored.inc();
      if (warned) {
        done();
        return;
      }
      warned = true;
      serviceLogFor(request.log).write({
        event: 'forwarded_for.ignored',
        level: 'warn',
        metric: forwardedForIgnoredMetric,
        msg: 'X-Forwarded-For arrived with no trusted proxy; the socket address is used. Set TRUST_PROXY to the proxy addresses.',
      });
      done();
    });
  }

  app.get('/healthz', () => ({ status: 'ok' }));

  // Readiness says the process can serve; this says which code is serving. A
  // deploy that "succeeded" against the old container answers readiness too, so
  // the rollout poll compares this to the commit it just shipped.
  app.get('/version', () => ({
    version: build.version,
    commit: build.commit,
  }));

  app.get('/readyz', async (request, reply) => {
    try {
      await readiness?.();
      return { status: 'ok' };
    } catch (error) {
      serviceLogFor(request.log).write({
        event: 'readiness.failed',
        level: 'error',
        cause: causeOf(error),
        msg: 'readiness check failed',
      });
      return reply.code(503).send({ status: 'unavailable' });
    }
  });

  app.get('/metrics', async (request, reply) => {
    if (request.headers['x-forwarded-for'] !== undefined) {
      serviceLogFor(request.log).write({
        event: 'metrics.scrape.refused',
        level: 'warn',
        msg: 'metrics scrape refused: the request arrived with a forwarded client address',
      });
      return reply.code(404).send({ code: 'not_found', message: 'Not found' });
    }
    let businessGauges: readonly Gauge[] = [];
    if (gauges) {
      try {
        businessGauges = await gauges();
      } catch (error) {
        serviceLogFor(request.log).write({
          event: 'gauges.failed',
          level: 'error',
          cause: causeOf(error),
          msg: 'gauge collection failed',
        });
      }
    }
    return reply
      .type('text/plain; version=0.0.4; charset=utf-8')
      .send(metrics.render(businessGauges));
  });
  const corsOrigins = [dashboardOrigin, buyerOrigin].filter(
    (origin): origin is string => Boolean(origin),
  );
  if (corsOrigins.length > 0) {
    app.register(cors, {
      origin: corsOrigins,
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['authorization', 'content-type'],
    });
  }
  app.addHook('onRequest', async (request, reply) => {
    if (!unsafeMethods.has(request.method)) return;
    if (request.headers.authorization || !request.headers.cookie) return;
    if (request.headers['sec-fetch-site'] === 'same-origin') return;
    const origin = request.headers.origin;
    if (
      origin &&
      isSameOrigin({
        origin,
        host: request.host,
        dashboardOrigin,
        buyerOrigin,
      })
    )
      return;
    return reply
      .code(403)
      .send({ code: 'forbidden', message: 'cross-origin request rejected' });
  });
  if (!alert)
    systemLog.write({
      event: 'config.disabled',
      level: 'warn',
      capability: 'alerts',
      msg: 'ALERT_WEBHOOK_URL is not set; alerts are recorded but not delivered',
    });
  if (!email)
    systemLog.write({
      event: 'config.disabled',
      level: 'warn',
      capability: 'email',
      msg: 'SMTP_URL is not set; email delivery is disabled',
    });
  if (!operatorToken)
    systemLog.write({
      event: 'config.disabled',
      level: 'warn',
      capability: 'operator',
      msg: 'OPERATOR_TOKEN is not set; operator routes are disabled',
    });
  if (!auth)
    systemLog.write({
      event: 'config.disabled',
      level: 'warn',
      capability: 'signin',
      msg: 'No dashboard sign-in provider is complete; dashboard sign-in is disabled',
    });
  const commerce = createCommerceUseCases({
    store,
    creator,
    handles,
    encryption,
    email: email ?? {
      send: () => Promise.reject(new Error('email delivery is not configured')),
    },
    alert,
    runFor: systemRun,
    ticketBaseUrl,
    platformBaseUrl,
    log: {
      warn: (context, message) =>
        systemLog.write({ ...context, level: 'warn', msg: message }),
    },
  });
  const offersUseCases = createOfferUseCases({
    store: offers,
    hashToken,
  });
  const readUseCases = createReadUseCases(reads, encryption);
  const balanceUseCase = createBalanceUseCase(ledger);
  const revocations = createEntitlementRevocationUseCase(ledger);
  const cookieContext = (
    reply: FastifyReply,
    request: CookieRequest,
  ): PurchaseCookieContext => ({
    reply,
    request,
    dashboardOrigin,
    buyerOrigin,
  });
  const signInProviders = auth?.providers ?? [];
  const sessions =
    auth && signInProviders[0]
      ? createSessionUseCases({
          identity: signInProviders[0].identity,
          store: reads,
          signer: auth.signer,
        })
      : null;

  app.get('/auth/providers', () => ({
    providers: signInProviders.map((provider) => ({
      id: provider.id,
      label: provider.label,
      login_path: provider.loginPath,
    })),
  }));

  if (auth && sessions) {
    const dashboard = auth;
    // Routes come from the registry. A single provider keeps `/auth/login` as
    // the default; several providers require a choice at the namespaced path.
    for (const provider of signInProviders) {
      const providerSessions = createSessionUseCases({
        identity: provider.identity,
        store: reads,
        signer: dashboard.signer,
      });

      const registerLogin = (path: string) => {
        app.get(path, async (_request, reply) => {
          try {
            const { authorizationUrl, pendingToken } =
              await providerSessions.beginLogin(provider.redirectUri);
            return await reply
              .header(
                'set-cookie',
                serializeCookie(provider.pendingCookie, pendingToken, {
                  path: '/auth',
                  maxAgeSeconds: pendingLoginTtlMs / 1000,
                }),
              )
              .redirect(authorizationUrl, 302);
          } catch (error) {
            systemLog.write({
              event: 'signin.failed',
              level: 'error',
              cause: causeOf(error),
              provider: provider.id,
              msg: `${provider.label} sign-in could not start`,
            });
            return reply
              .code(503)
              .send({ code: 'unavailable', message: 'Sign-in unavailable' });
          }
        });
      };

      const registerCallback = (path: string) => {
        app.get<{ Querystring: { code?: string; state?: string } }>(
          path,
          // Warn, not info: the request line carries the query string, and the
          // query string carries the authorization code. Nothing below logs it.
          { logLevel: 'warn' },
          async (request, reply) =>
            handleSignInCallback({
              request,
              reply,
              provider,
              providerSessions,
              dashboardUrl: dashboard.dashboardUrl,
              dashboardOrigin,
            }),
        );
      };

      registerLogin(provider.loginPath);
      if (
        provider.defaultLoginPath &&
        provider.defaultLoginPath !== provider.loginPath
      )
        registerLogin(provider.defaultLoginPath);
      registerCallback(provider.callbackPath);
      if (
        provider.defaultCallbackPath &&
        provider.defaultCallbackPath !== provider.callbackPath
      )
        registerCallback(provider.defaultCallbackPath);
    }

    if (signInProviders.length > 1) {
      app.get('/auth/login', async (_request, reply) =>
        reply.code(400).send({
          code: 'invalid_request',
          message: `Choose a sign-in provider: ${signInProviders
            .map((provider) => provider.loginPath)
            .join(', ')}`,
        }),
      );
    }

    app.get('/auth/me', async (request, reply) => {
      const creatorId = await sessions.sessionCreator(
        readCookieCompat(request.headers.cookie, 'hb_session'),
      );
      if (!creatorId)
        return reply
          .code(401)
          .send({ code: 'unauthorized', message: 'Not signed in' });
      return { creator_id: creatorId };
    });

    app.post('/auth/logout', async (request, reply) => {
      return (
        reply
          // The same attribute the cookie was set with, or the browser keeps it.
          .header(
            'set-cookie',
            cookieNames('hb_session').map((name) =>
              clearCookie(name, '/', {
                sameSite: sessionCookieSite(request.host, dashboardOrigin),
              }),
            ),
          )
          .code(204)
          .send()
      );
    });
  }

  const sweep = async () => {
    try {
      await commerce.expireUnpaidOrders();
      await commerce.retryLegacyConfirmations();
      await commerce.releaseExpiredCoupons();
      await commerce.expireTickets();
      if (alert) await commerce.deliverAlerts();
      await commerce.purgeRecoveryData();
    } catch (error) {
      systemLog.write({
        event: 'commerce.sweep.failed',
        level: 'error',
        cause: causeOf(error),
        msg: 'commerce retry sweep failed',
      });
    }
  };
  const confirmationTimer = setInterval(() => void sweep(), 30_000);
  confirmationTimer.unref();
  app.addHook('onClose', () => {
    clearInterval(confirmationTimer);
  });
  let servicePlanTimer: NodeJS.Timeout | undefined;
  if (servicePlan) {
    const sweepPlan = async () => {
      try {
        await servicePlan.sweep();
      } catch (error) {
        systemLog.write({
          event: 'service_plan.sweep.failed',
          level: 'error',
          cause: causeOf(error),
          msg: 'service plan sweep failed',
        });
      }
    };
    app.addHook('onReady', () => {
      void sweepPlan();
      servicePlanTimer = setInterval(() => void sweepPlan(), 24 * 60 * 60_000);
      servicePlanTimer.unref();
    });
    app.addHook('onClose', () => {
      if (servicePlanTimer) clearInterval(servicePlanTimer);
    });
  }

  async function creatorIdFrom(
    authorization: string | undefined,
    cookieHeader: string | undefined,
  ) {
    const key = bearer(authorization);
    if (key) return offersUseCases.authenticate(hashToken(key));
    if (!sessions) return null;
    return sessions.sessionCreator(
      readCookieCompat(cookieHeader, 'hb_session'),
    );
  }

  /**
   * Token management is for the signed-in creator only. An API token must
   * not be able to issue or revoke API tokens: one leaked token would
   * otherwise become a permanent way to replace itself.
   */
  async function sessionCreatorId(
    cookieHeader: string | undefined,
  ): Promise<string | null> {
    if (!sessions) return null;
    return sessions.sessionCreator(
      readCookieCompat(cookieHeader, 'hb_session'),
    );
  }

  app.get('/v1/api-tokens', async (request, reply) => {
    const creatorId = await sessionCreatorId(request.headers.cookie);
    if (!creatorId) return unauthorized(reply, 'creator session');
    try {
      return {
        api_tokens: await offersUseCases.listApiTokens(creatorId),
      };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/v1/api-tokens', async (request, reply) => {
    const creatorId = await sessionCreatorId(request.headers.cookie);
    if (!creatorId) return unauthorized(reply, 'creator session');
    try {
      const issued = await offersUseCases.issueApiToken(
        creatorId,
        creatorId,
        'creator_service',
      );
      return await reply.code(201).send({
        token_id: issued.tokenId,
        api_token: issued.apiToken,
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.delete<{ Params: { tokenId: string } }>(
    '/v1/api-tokens/:tokenId',
    async (request, reply) => {
      const creatorId = await sessionCreatorId(request.headers.cookie);
      if (!creatorId) return unauthorized(reply, 'creator session');
      if (!uuidPattern.test(request.params.tokenId))
        return notFound(reply, 'API token');
      try {
        const revoked = await offersUseCases.revokeApiToken(
          creatorId,
          request.params.tokenId,
          creatorId,
          'creator_service',
        );
        if (!revoked) return notFound(reply, 'API token');
        return await reply.code(204).send();
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  /**
   * The project a scoped route names, resolved inside the signed-in creator.
   * A missing, foreign or other creator's id all answer the same 404: the
   * request never learns which of those it was.
   */
  async function projectExists(
    creatorId: string,
    projectId: string,
  ): Promise<boolean> {
    return (await offersUseCases.getProject(creatorId, projectId)) !== null;
  }

  // A ticket link is a bearer secret; the public route is rate-limited per
  // client so guessing is both useless and slow.
  const ticketWindows = new Map<string, { start: number; count: number }>();
  function ticketAllowed(client: string): boolean {
    const at = Date.now();
    const windowMs = 60_000;
    const limit = 60;
    const entry = ticketWindows.get(client);
    if (!entry || at - entry.start >= windowMs) {
      ticketWindows.set(client, { start: at, count: 1 });
      return true;
    }
    if (entry.count >= limit) return false;
    entry.count += 1;
    return true;
  }

  app.post('/v1/tickets', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    const parsed = mintTicketRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    try {
      return await commerce.mintTicket(
        parsed.data,
        creatorId,
        runLogFor(request),
      );
    } catch (error) {
      return sendError(reply, error);
    }
  });

  /**
   * The same off-platform sale as `/v1/tickets`, spent at once so the response
   * is one claim code and never a link or token. The item id is in the path;
   * the body is the rest of a ticket mint.
   */
  app.post<{ Params: { id: string } }>(
    '/v1/items/:id/claim-code',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id)) return notFound(reply, 'item');
      const parsed = issueClaimCodeRequest.safeParse(request.body);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      try {
        return await commerce.issueClaimCode(
          { ...parsed.data, sellable_item_id: request.params.id },
          creatorId,
          runLogFor(request),
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/v1/items/:id/integration-links',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id)) return notFound(reply, 'item');
      const parsed = createIntegrationLinkRequest.safeParse(request.body);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await reply.code(201).send(
          await commerce.createIntegrationLink(
            {
              project_id: parsed.data.project_id,
              sellable_item_id: request.params.id,
            },
            creatorId,
            runLogFor(request),
          ),
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get<{ Params: { id: string }; Querystring: { project_id?: string } }>(
    '/v1/items/:id/integration-links',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id)) return notFound(reply, 'item');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await commerce.listIntegrationLinks(
          {
            project_id: parsed.data.project_id,
            sellable_item_id: request.params.id,
          },
          creatorId,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.delete<{ Params: { id: string }; Querystring: { project_id?: string } }>(
    '/v1/integration-links/:id',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'integration link');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        await commerce.revokeIntegrationLink(
          {
            project_id: parsed.data.project_id,
            link_id: request.params.id,
          },
          creatorId,
          runLogFor(request),
        );
        return await reply.code(204).send();
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get('/v1/service-plan', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    if (!servicePlan)
      return sendError(
        reply,
        new CommerceError('unavailable', 'Service plan unavailable'),
      );
    try {
      return await servicePlan.getPlan(creatorId);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/v1/service-plan/checkout', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    if (!servicePlan)
      return sendError(
        reply,
        new CommerceError('unavailable', 'Service plan unavailable'),
      );
    const parsed = servicePlanCheckoutRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    try {
      return await servicePlan.startCheckout(creatorId, parsed.data);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/v1/service-plan/change', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    if (!servicePlan)
      return sendError(
        reply,
        new CommerceError('unavailable', 'Service plan unavailable'),
      );
    const parsed = servicePlanChangeRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    try {
      return await servicePlan.changePlan(creatorId, parsed.data);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/v1/billing/paddle/webhook', async (request, reply) => {
    if (!servicePlan)
      return sendError(
        reply,
        new CommerceError('unavailable', 'Service plan unavailable'),
      );
    const rawBody = (request as { rawBody?: Buffer }).rawBody;
    if (!rawBody)
      return sendError(
        reply,
        new CommerceError('invalid_request', 'raw webhook body is required'),
      );
    const signatureHeader = request.headers['paddle-signature'];
    const signature =
      typeof signatureHeader === 'string' ? signatureHeader : undefined;
    try {
      return await servicePlan.handleWebhook({ rawBody, signature });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post<{ Params: { id: string } }>(
    '/v1/projects/:id/promote',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'project');
      if (!servicePlan)
        return sendError(
          reply,
          new CommerceError('unavailable', 'Service plan unavailable'),
        );
      try {
        await servicePlan.promoteProject(creatorId, request.params.id);
        const project = await offersUseCases.getProject(
          creatorId,
          request.params.id,
        );
        if (!project) return notFound(reply, 'project');
        return project;
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/v1/projects/:id/demote',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'project');
      if (!servicePlan)
        return sendError(
          reply,
          new CommerceError('unavailable', 'Service plan unavailable'),
        );
      try {
        await servicePlan.demoteProject(creatorId, request.params.id);
        const project = await offersUseCases.getProject(
          creatorId,
          request.params.id,
        );
        if (!project) return notFound(reply, 'project');
        return project;
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get('/v1/projects', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    try {
      return await offersUseCases.listProjects(creatorId);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/v1/projects', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    const parsed = createProjectRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues, 'Project');
    try {
      return await reply
        .code(201)
        .send(await offersUseCases.createProject(creatorId, parsed.data));
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.patch<{ Params: { id: string } }>(
    '/v1/projects/:id',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'project');
      const parsed = renameProjectRequest.safeParse(request.body);
      if (!parsed.success)
        return invalid(reply, parsed.error.issues, 'Project');
      try {
        return await offersUseCases.renameProject(
          creatorId,
          request.params.id,
          parsed.data,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.put<{ Params: { id: string; mode: string } }>(
    '/v1/projects/:id/config/:mode',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'project');
      const mode = request.params.mode;
      if (mode !== 'sandbox' && mode !== 'live')
        return invalid(reply, 'Mode must be "sandbox" or "live".');
      const parsed = saveProjectConfigRequest.safeParse(request.body);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, request.params.id)))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.saveProjectConfig(
          creatorId,
          request.params.id,
          mode,
          parsed.data,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.put<{ Params: { id: string } }>(
    '/v1/projects/:id/marketplace',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'project');
      const parsed = saveProjectMarketplaceRequest.safeParse(request.body);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, request.params.id)))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.saveProjectMarketplace(
          creatorId,
          request.params.id,
          parsed.data,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/v1/projects/:id/archive',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.archiveProject(
          creatorId,
          request.params.id,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/v1/projects/:id/unarchive',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.unarchiveProject(
          creatorId,
          request.params.id,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get<{ Params: { id: string } }>(
    '/v1/projects/:id/offer-options',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'project');
      if (!(await projectExists(creatorId, request.params.id)))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.getOfferOptions(
          creatorId,
          request.params.id,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.put<{ Params: { id: string } }>(
    '/v1/projects/:id/offer-options',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'project');
      const parsed = saveOfferOptionsRequest.safeParse(request.body);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, request.params.id)))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.saveOfferOptions(
          creatorId,
          request.params.id,
          parsed.data,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get<{ Querystring: { project_id?: string } }>(
    '/v1/services',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.listProjectServices(
          creatorId,
          parsed.data.project_id,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post('/v1/services', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    const parsed = createProjectServiceRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues, 'Service');
    if (!(await projectExists(creatorId, parsed.data.project_id)))
      return notFound(reply, 'project');
    try {
      return await reply
        .code(201)
        .send(
          await offersUseCases.createProjectService(
            creatorId,
            parsed.data.project_id,
            parsed.data,
          ),
        );
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.put<{ Params: { id: string } }>(
    '/v1/services/:id',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'service');
      const parsed = updateProjectServiceRequest.safeParse(request.body);
      if (!parsed.success)
        return invalid(reply, parsed.error.issues, 'Service');
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.updateProjectService(
          creatorId,
          parsed.data.project_id,
          request.params.id,
          parsed.data,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.delete<{ Params: { id: string }; Querystring: { project_id?: string } }>(
    '/v1/services/:id',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'service');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.removeProjectService(
          creatorId,
          parsed.data.project_id,
          request.params.id,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post('/v1/plans', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    const parsed = createPlanRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues, 'Plan');
    if (!(await projectExists(creatorId, parsed.data.project_id)))
      return notFound(reply, 'project');
    try {
      return await reply
        .code(201)
        .send(
          await offersUseCases.createPlan(
            creatorId,
            parsed.data.project_id,
            parsed.data,
          ),
        );
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get('/v1/plans', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    const parsed = projectQuery.safeParse(request.query);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    if (!(await projectExists(creatorId, parsed.data.project_id)))
      return notFound(reply, 'project');
    try {
      return await offersUseCases.listPlans(creatorId, parsed.data.project_id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get<{ Params: { id: string } }>(
    '/v1/plans/:id',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id)) return notFound(reply, 'plan');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.getPlan(
          creatorId,
          parsed.data.project_id,
          request.params.id,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post<{ Params: { name: string } }>(
    '/v1/plans/:name/versions',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      const parsed = createPlanVersionRequest.safeParse(request.body);
      if (!parsed.success) return invalid(reply, parsed.error.issues, 'Plan');
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      if (request.params.name.length > 200)
        return invalid(reply, 'Plan name must be 200 characters or fewer.');
      try {
        return await reply
          .code(201)
          .send(
            await offersUseCases.addPlanVersion(
              creatorId,
              parsed.data.project_id,
              request.params.name,
              parsed.data,
            ),
          );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post<{ Params: { name: string } }>(
    '/v1/plans/:name/rollback',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      const parsed = rollbackPlanRequest.safeParse(request.body);
      if (!parsed.success) return invalid(reply, parsed.error.issues, 'Plan');
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      if (request.params.name.length > 200)
        return invalid(reply, 'Plan name must be 200 characters or fewer.');
      try {
        return await offersUseCases.rollbackPlan(
          creatorId,
          parsed.data.project_id,
          request.params.name,
          parsed.data.version,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.patch<{ Params: { name: string } }>(
    '/v1/plans/:name',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      const parsed = renamePlanRequest.safeParse(request.body);
      if (!parsed.success) return invalid(reply, parsed.error.issues, 'Plan');
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      if (request.params.name.length > 200)
        return invalid(reply, 'Plan name must be 200 characters or fewer.');
      try {
        return await offersUseCases.renamePlan(
          creatorId,
          parsed.data.project_id,
          request.params.name,
          parsed.data,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.delete<{
    Params: { name: string };
    Querystring: { project_id?: string };
  }>('/v1/plans/:name', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    const parsed = projectQuery.safeParse(request.query);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    if (!(await projectExists(creatorId, parsed.data.project_id)))
      return notFound(reply, 'project');
    if (request.params.name.length > 200)
      return invalid(reply, 'Plan name must be 200 characters or fewer.');
    try {
      return await offersUseCases.deletePlan(
        creatorId,
        parsed.data.project_id,
        request.params.name,
      );
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/v1/offers', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    const parsed = createOfferRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    if (!(await projectExists(creatorId, parsed.data.project_id)))
      return notFound(reply, 'project');
    try {
      return await reply
        .code(201)
        .send(
          await offersUseCases.createOffer(
            creatorId,
            parsed.data.project_id,
            parsed.data,
          ),
        );
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/v1/items', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    const parsed = createItemRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    if (!(await projectExists(creatorId, parsed.data.project_id)))
      return notFound(reply, 'project');
    try {
      return await reply
        .code(201)
        .send(
          await offersUseCases.createItem(
            creatorId,
            parsed.data.project_id,
            parsed.data,
          ),
        );
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get('/v1/items', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    const parsed = projectQuery.safeParse(request.query);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    if (!(await projectExists(creatorId, parsed.data.project_id)))
      return notFound(reply, 'project');
    try {
      return await offersUseCases.listItems(creatorId, parsed.data.project_id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get<{ Params: { id: string } }>(
    '/v1/items/:id',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id)) return notFound(reply, 'item');
      const parsed = itemDetailQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      const projectId = parsed.data.project_id ?? null;
      if (projectId && !(await projectExists(creatorId, projectId)))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.getItem(
          creatorId,
          projectId,
          request.params.id,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get<{ Params: { id: string } }>(
    '/v1/items/:id/preview',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id)) return notFound(reply, 'item');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.previewItem(
          creatorId,
          parsed.data.project_id,
          request.params.id,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/v1/items/:id',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id)) return notFound(reply, 'item');
      const parsed = updateItemRequest.safeParse(request.body);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.updateItem(
          creatorId,
          parsed.data.project_id,
          request.params.id,
          parsed.data,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string }; Querystring: { project_id?: string } }>(
    '/v1/items/:id/publish',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id)) return notFound(reply, 'item');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.publishItem(
          creatorId,
          parsed.data.project_id,
          request.params.id,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string }; Querystring: { project_id?: string } }>(
    '/v1/items/:id/archive',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id)) return notFound(reply, 'item');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.archiveItem(
          creatorId,
          parsed.data.project_id,
          request.params.id,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string }; Querystring: { project_id?: string } }>(
    '/v1/items/:id/unarchive',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id)) return notFound(reply, 'item');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await offersUseCases.unarchiveItem(
          creatorId,
          parsed.data.project_id,
          request.params.id,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get('/v1/coupons', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    try {
      return { coupons: await offersUseCases.listCoupons(creatorId) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/v1/coupons', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    const parsed = createCouponRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues, 'Coupon');
    try {
      return await reply
        .code(201)
        .send(await offersUseCases.createCoupon(creatorId, parsed.data));
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.patch<{ Params: { id: string } }>(
    '/v1/coupons/:id',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'coupon');
      const parsed = updateCouponRequest.safeParse(request.body);
      if (!parsed.success) return invalid(reply, parsed.error.issues, 'Coupon');
      try {
        return await offersUseCases.updateCoupon(
          creatorId,
          request.params.id,
          parsed.data,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/v1/coupons/:id/deactivate',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'coupon');
      try {
        return await offersUseCases.deactivateCoupon(
          creatorId,
          request.params.id,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get<{ Querystring: { limit?: string; project_id?: string } }>(
    '/v1/orders',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      const parsed = projectListQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await readUseCases.listOrders(
          creatorId,
          parsed.data.project_id,
          parsed.data.limit,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get<{ Params: { id: string }; Querystring: { project_id?: string } }>(
    '/v1/orders/:id',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id)) return notFound(reply, 'order');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        const order = await readUseCases.getOrder(
          creatorId,
          parsed.data.project_id,
          request.params.id,
        );
        if (!order) return notFound(reply, 'order');
        return order;
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/v1/orders/:id/paid-notice',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id)) return notFound(reply, 'order');
      const parsed = paidNoticeRequest.safeParse(request.body);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      const source = bearer(request.headers.authorization)
        ? 'service'
        : 'dashboard';
      try {
        const result = await commerce.markPaidNotice(
          {
            creatorId,
            orderId: request.params.id,
            actorId: creatorId,
            source,
            checkoutKey: parsed.data.checkout_key,
            amountMinor: parsed.data.amount_minor,
            currency: parsed.data.currency,
            mode: parsed.data.mode,
          },
          runLogFor(request),
        );
        return await reply.code(200).send(result);
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get<{ Querystring: { limit?: string; project_id?: string } }>(
    '/v1/entitlements',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      const parsed = projectListQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await readUseCases.listEntitlements(
          creatorId,
          parsed.data.project_id,
          parsed.data.limit,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get<{ Querystring: { limit?: string; project_id?: string } }>(
    '/v1/claims',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      const parsed = projectListQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await readUseCases.listClaims(
          creatorId,
          parsed.data.project_id,
          parsed.data.limit,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  /**
   * The one route that carries a code. The response is never cacheable, and
   * every successful reveal appends one audit row naming the claim and the
   * creator, never the code. A claim outside the tenant is a 404, the same
   * answer as a claim that does not exist.
   */
  app.post<{ Params: { id: string }; Querystring: { project_id?: string } }>(
    '/v1/claims/:id/reveal',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id)) return notFound(reply, 'claim');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        const revealed = await readUseCases.revealClaim(
          creatorId,
          parsed.data.project_id,
          request.params.id,
          creatorId,
        );
        if (!revealed) return notFound(reply, 'claim');
        return await reply.header('cache-control', 'no-store').send(revealed);
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get<{ Params: { id: string }; Querystring: { project_id?: string } }>(
    '/v1/entitlements/:id/balance',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'entitlement');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await balanceUseCase.balance(
          { creatorId },
          request.params.id,
          parsed.data.project_id,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  const creatorEndpointUseCases = createCreatorEndpointUseCases({
    store: connections,
    creator,
    platformBaseUrl,
  });

  app.post('/v1/connections', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    const parsed = saveCreatorEndpointRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    if (!(await projectExists(creatorId, parsed.data.project_id)))
      return notFound(reply, 'project');
    try {
      const saved = await creatorEndpointUseCases.save({
        creatorId,
        projectId: parsed.data.project_id,
        actorId: creatorId,
        endpointUrl: parsed.data.endpoint_url,
      });
      return await reply.code(201).send({
        connection_id: saved.id,
        service_secret: saved.serviceSecret,
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.put<{ Params: { id: string } }>(
    '/v1/connections/:id',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'creator endpoint');
      const parsed = saveCreatorEndpointRequest.safeParse(request.body);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        const saved = await creatorEndpointUseCases.save({
          creatorId,
          projectId: parsed.data.project_id,
          actorId: creatorId,
          connectionId: request.params.id,
          endpointUrl: parsed.data.endpoint_url,
        });
        return { connection_id: saved.id };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.delete<{ Params: { id: string }; Querystring: { project_id?: string } }>(
    '/v1/connections/:id',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'creator endpoint');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await creatorEndpointUseCases.remove({
          creatorId,
          projectId: parsed.data.project_id,
          connectionId: request.params.id,
          actorId: creatorId,
        });
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string }; Querystring: { project_id?: string } }>(
    '/v1/connections/:id/test',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'creator endpoint');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await creatorEndpointUseCases.test({
          creatorId,
          projectId: parsed.data.project_id,
          connectionId: request.params.id,
        });
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post<{ Params: { id: string }; Querystring: { project_id?: string } }>(
    '/v1/connections/:id/secret',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      if (!uuidPattern.test(request.params.id))
        return notFound(reply, 'creator endpoint');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        const rotated = await creatorEndpointUseCases.regenerateSecret({
          creatorId,
          projectId: parsed.data.project_id,
          connectionId: request.params.id,
          actorId: creatorId,
        });
        return {
          connection_id: rotated.id,
          service_secret: rotated.serviceSecret,
        };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.put('/v1/profile', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    const parsed = saveProfileRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    try {
      return await creatorEndpointUseCases.setDisplayName({
        creatorId,
        displayName: parsed.data.display_name,
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get<{ Querystring: { project_id?: string } }>(
    '/v1/connections',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      const parsed = projectQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await readUseCases.listConnections(
          creatorId,
          parsed.data.project_id,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get<{ Querystring: { limit?: string; project_id?: string } }>(
    '/v1/audit',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      const parsed = projectListQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return await readUseCases.listAudit(
          creatorId,
          parsed.data.project_id,
          parsed.data.limit,
        );
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get<{ Querystring: { limit?: string; project_id?: string } }>(
    '/v1/alerts',
    async (request, reply) => {
      const creatorId = await creatorIdFrom(
        request.headers.authorization,
        request.headers.cookie,
      );
      if (!creatorId) return unauthorized(reply, 'API token');
      const parsed = projectListQuery.safeParse(request.query);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      if (!(await projectExists(creatorId, parsed.data.project_id)))
        return notFound(reply, 'project');
      try {
        return {
          alerts: await readUseCases.listAlerts(
            creatorId,
            parsed.data.project_id,
            parsed.data.limit,
          ),
        };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get('/v1/notifications', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    try {
      return await notifications.get(creatorId);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.put('/v1/notifications', async (request, reply) => {
    const creatorId = await creatorIdFrom(
      request.headers.authorization,
      request.headers.cookie,
    );
    if (!creatorId) return unauthorized(reply, 'API token');
    const parsed = updateNotificationRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    try {
      return await notifications.set(creatorId, parsed.data.email);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  if (operatorToken) {
    app.register(
      // Ratchet baseline: pre-existing operator route table.
      // eslint-disable-next-line max-lines-per-function
      (operator, _opts, done) => {
        operator.addHook('onRequest', async (request, reply) => {
          if (!operatorAuthorized(request.headers.authorization, operatorToken))
            return unauthorized(reply, 'operator token');
        });

        operator.post('/creators', async (request, reply) => {
          const parsed = provisionCreatorRequest.safeParse(request.body);
          if (!parsed.success) return invalid(reply, parsed.error.issues);
          try {
            const created = await offersUseCases.provisionCreator(
              parsed.data.issuer,
              parsed.data.subject,
              operatorId,
              parsed.data.email,
            );
            return await reply.code(201).send({
              creator_id: created.creatorId,
              user_id: created.userId,
              api_token: created.apiToken,
            });
          } catch (error) {
            return sendError(reply, error);
          }
        });

        operator.put<{ Params: { creatorId: string } }>(
          '/creators/:creatorId/verified-email',
          async (request, reply) => {
            const parsed = setCreatorVerifiedEmailRequest.safeParse(
              request.body,
            );
            if (!parsed.success) return invalid(reply, parsed.error.issues);
            try {
              await offersUseCases.setCreatorVerifiedEmail(
                request.params.creatorId,
                parsed.data.email,
                operatorId,
              );
              return await reply.code(204).send();
            } catch (error) {
              return sendError(reply, error);
            }
          },
        );

        operator.post<{ Params: { creatorId: string } }>(
          '/creators/:creatorId/api-tokens',
          async (request, reply) => {
            if (!uuidPattern.test(request.params.creatorId))
              return notFound(reply, 'creator');
            try {
              const issued = await offersUseCases.issueApiToken(
                request.params.creatorId,
                operatorId,
              );
              return await reply.code(201).send({
                token_id: issued.tokenId,
                api_token: issued.apiToken,
              });
            } catch (error) {
              return sendError(reply, error);
            }
          },
        );

        operator.post<{ Params: { creatorId: string } }>(
          '/creators/:creatorId/endpoint',
          async (request, reply) => {
            if (!uuidPattern.test(request.params.creatorId))
              return notFound(reply, 'creator');
            const parsed = attachCreatorEndpointRequest.safeParse(request.body);
            if (!parsed.success)
              return invalid(reply, parsed.error.issues, 'Endpoint');
            const endpoint = new URL(parsed.data.url);
            if (!isAllowedCreatorEndpoint(endpoint, creatorEndpoints))
              return endpointNotAllowed(reply);
            if (
              !(await offersUseCases.getProject(
                request.params.creatorId,
                parsed.data.project_id,
              ))
            )
              return notFound(reply, 'project');
            try {
              const connectionId = await connections.provisionCreator({
                creatorId: request.params.creatorId,
                projectId: parsed.data.project_id,
                endpointUrl: parsed.data.url,
                bearerToken: parsed.data.bearer_token,
                actorId: operatorId,
              });
              return await reply
                .code(201)
                .send({ connection_id: connectionId });
            } catch (error) {
              return sendError(reply, error);
            }
          },
        );

        operator.delete<{ Params: { creatorId: string; tokenId: string } }>(
          '/creators/:creatorId/api-tokens/:tokenId',
          async (request, reply) => {
            if (
              !uuidPattern.test(request.params.creatorId) ||
              !uuidPattern.test(request.params.tokenId)
            )
              return notFound(reply, 'API token');
            try {
              const revoked = await offersUseCases.revokeApiToken(
                request.params.creatorId,
                request.params.tokenId,
                operatorId,
              );
              if (!revoked) return notFound(reply, 'API token');
              return await reply.code(204).send();
            } catch (error) {
              return sendError(reply, error);
            }
          },
        );

        operator.post<{ Params: { entitlementId: string } }>(
          '/entitlements/:entitlementId/revoke',
          async (request, reply) => {
            if (!uuidPattern.test(request.params.entitlementId))
              return notFound(reply, 'entitlement');
            try {
              await revocations.revoke(
                request.params.entitlementId,
                operatorId,
              );
              return await reply.code(204).send();
            } catch (error) {
              return sendError(reply, error);
            }
          },
        );

        operator.get('/requests', async (_request, reply) => {
          if (!operatorRequests)
            return reply.code(501).send({ error: 'not_implemented' });
          try {
            return { requests: await operatorRequests.listRequests() };
          } catch (error) {
            return sendError(reply, error);
          }
        });

        operator.post<{ Params: { orderId: string } }>(
          '/orders/:orderId/support-handle',
          async (request, reply) => {
            if (!uuidPattern.test(request.params.orderId))
              return notFound(reply, 'order');
            const parsed = supportHandleRequest.safeParse(request.body);
            if (!parsed.success) return invalid(reply, parsed.error.issues);
            try {
              const issued = await commerce.issueSupportHandle({
                orderId: request.params.orderId,
                actorId: operatorId,
                reason: parsed.data.reason,
              });
              return await reply
                .code(201)
                .send({ purchase_handle: issued.purchase_handle });
            } catch (error) {
              return sendError(reply, error);
            }
          },
        );
        done();
      },
      { prefix: '/v1/operator' },
    );
  }

  app.get('/v1/public/config', async (_request, reply) => {
    const base = ticketBaseUrl ?? platformBaseUrl;
    return reply.send({
      buyer_url: base ? base.replace(/\/+$/, '') : null,
    });
  });

  app.post('/v1/public/checkouts', async (request, reply) => {
    const parsed = checkoutRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    try {
      const checkout = await commerce.checkout(parsed.data, runLogFor(request));
      setPurchaseHandleCookie(
        cookieContext(reply, request),
        checkout.purchase_handle,
      );
      return await reply.send({
        order_id: checkout.order_id,
        checkout_url: checkout.checkout_url,
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get<{ Params: { publicId: string } }>(
    '/v1/public/projects/:publicId',
    async (request, reply) => {
      try {
        const project = await commerce.getPublicProject(
          request.params.publicId,
        );
        if (!project) return notFound(reply, 'project');
        return project;
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.get<{ Params: { linkId: string } }>(
    '/v1/public/items/:linkId',
    async (request, reply) => {
      try {
        const item = await commerce.getPublicItem(
          request.params.linkId,
          runLogFor(request),
        );
        if (!item) return notFound(reply, 'item');
        return item;
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

  app.post('/v1/public/coupons/quote', async (request, reply) => {
    const parsed = couponQuoteRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues, 'Coupon');
    try {
      return await commerce.quoteCoupon(parsed.data, runLogFor(request));
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post<{ Params: { token: string } }>(
    '/v1/public/integrations/:token/claim-code',
    async (request, reply) => {
      reply.header('referrer-policy', 'no-referrer');
      if (!ticketAllowed(request.ip))
        return reply
          .code(429)
          .send({ code: 'rate_limited', message: 'Too many requests' });
      if (!ticketTokenPattern.test(request.params.token))
        return integrationRefused(reply);
      const parsed = integrationClaimCodeRequest.safeParse(request.body);
      if (!parsed.success) return invalid(reply, parsed.error.issues);
      try {
        return await commerce.claimCodeWithIntegrationLink(
          request.params.token,
          parsed.data,
          runLogFor(request),
        );
      } catch (error) {
        if (error instanceof CommerceError && error.code === 'not_found')
          return integrationRefused(reply);
        return sendError(reply, error);
      }
    },
  );

  app.get<{ Params: { token: string } }>(
    '/v1/public/tickets/:token',
    async (request, reply) => {
      reply.header('referrer-policy', 'no-referrer');
      if (!ticketAllowed(request.ip))
        return reply
          .code(429)
          .send({ code: 'rate_limited', message: 'Too many requests' });
      if (!ticketTokenPattern.test(request.params.token))
        return ticketRefused(reply);
      try {
        return await commerce.getPublicTicket(request.params.token);
      } catch {
        return ticketRefused(reply);
      }
    },
  );

  app.post<{ Params: { token: string } }>(
    '/v1/public/tickets/:token/redeem',
    async (request, reply) => {
      reply.header('referrer-policy', 'no-referrer');
      if (!ticketAllowed(request.ip))
        return reply
          .code(429)
          .send({ code: 'rate_limited', message: 'Too many requests' });
      if (!ticketTokenPattern.test(request.params.token))
        return ticketRefused(reply);
      try {
        const result = await commerce.redeemTicket(
          request.params.token,
          request.ip,
          runLogFor(request),
        );
        if (result.purchase_handle)
          setPurchaseHandleCookie(
            cookieContext(reply, request),
            result.purchase_handle,
          );
        return await reply.send({
          entitlement_id: result.entitlement_id,
          access_secret: result.access_secret,
          expires_at: result.expires_at,
        });
      } catch {
        return ticketRefused(reply);
      }
    },
  );

  app.post<{ Params: { token: string } }>(
    '/v1/public/tickets/:token/claim-code',
    async (request, reply) => {
      reply.header('referrer-policy', 'no-referrer');
      if (!ticketAllowed(request.ip))
        return reply
          .code(429)
          .send({ code: 'rate_limited', message: 'Too many requests' });
      if (!ticketTokenPattern.test(request.params.token))
        return ticketRefused(reply);
      try {
        const result = await commerce.claimTicketCode(
          request.params.token,
          request.ip,
          runLogFor(request),
        );
        if (result.purchase_handle)
          setPurchaseHandleCookie(
            cookieContext(reply, request),
            result.purchase_handle,
          );
        return await reply.send({ claim_code: result.claim_code });
      } catch {
        return ticketRefused(reply);
      }
    },
  );

  app.post('/v1/public/claims/preview', async (request, reply) => {
    reply.header('referrer-policy', 'no-referrer');
    if (!ticketAllowed(request.ip))
      return reply
        .code(429)
        .send({ code: 'rate_limited', message: 'Too many requests' });
    const parsed = claimRedemption.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    try {
      return await commerce.previewClaim(parsed.data.claim_code);
    } catch (error) {
      if (error instanceof CommerceError && error.code === 'not_found')
        return claimRefused(reply);
      return sendError(reply, error);
    }
  });

  app.post('/v1/public/claims/redeem', async (request, reply) => {
    const parsed = claimRedemption.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    try {
      const result = await commerce.redeemClaim(
        parsed.data,
        request.ip,
        runLogFor(request),
      );
      if (result.purchase_handle)
        setPurchaseHandleCookie(
          cookieContext(reply, request),
          result.purchase_handle,
        );
      return await reply.send({
        entitlement_id: result.entitlement_id,
        access_secret: result.access_secret,
        expires_at: result.expires_at,
        use_link: result.use_link,
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/v1/public/purchase-recovery', async (request, reply) => {
    const parsed = recoveryRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    try {
      await commerce.requestRecovery(parsed.data, request.ip);
    } catch (error) {
      return sendError(reply, error);
    }
    return reply.code(202).send({ received: true });
  });

  app.post('/v1/public/purchase-recovery/verify', async (request, reply) => {
    const parsed = recoveryVerify.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues, 'Recovery');
    try {
      return await commerce.verifyRecovery(parsed.data, request.ip);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get('/v1/public/purchase-recovery/orders', async (request, reply) => {
    const session = bearer(request.headers.authorization);
    if (!session) return notFound(reply, 'recovery session');
    try {
      return await commerce.recoveryOrders(session);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/v1/public/purchase-recovery/handle', async (request, reply) => {
    const parsed = recoveryHandleRequest.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error.issues);
    const session = bearer(request.headers.authorization);
    if (!session) return notFound(reply, 'recovery session');
    try {
      const issued = await commerce.recoveryHandle(
        session,
        parsed.data.order_id,
      );
      setPurchaseHandleCookie(
        cookieContext(reply, request),
        issued.purchase_handle,
      );
      return await reply.send({ received: true });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get<{ Querystring: { order_id?: string } }>(
    '/v1/public/purchase',
    async (request, reply) =>
      handlePurchaseLookup({
        commerce,
        reply,
        request,
        dashboardOrigin,
        buyerOrigin,
      }),
  );

  app.get('/v1/public/purchases', async (request, reply) => {
    const handles = purchaseHandlesFrom(request.headers.cookie);
    const purchases: PurchaseListEntry[] = [];
    const seen = new Set<string>();
    try {
      for (const handle of handles) {
        const status = await commerce.purchaseStatus(handle);
        if (!status || seen.has(status.order_id)) continue;
        seen.add(status.order_id);
        purchases.push({
          order_id: status.order_id,
          offer_name: status.offer_name,
          created_at: status.created_at,
          payment_status: status.payment_status,
          fulfillment_status: status.fulfillment_status,
          claimed_at: status.claimed_at,
          access_active: status.access_active,
          use_link: status.use_link,
        });
      }
    } catch (error) {
      return sendError(reply, error);
    }
    if (purchases.length === 0 && hasPurchaseCookie(request.headers.cookie))
      clearPurchaseCookies(cookieContext(reply, request));
    else if (purchases.length > 0)
      migrateLegacyPurchaseCookie(cookieContext(reply, request), handles);
    return reply.send({ purchases });
  });

  app.addHook('onSend', async (request, reply, payload) => {
    if (reply.statusCode < 400 || typeof payload !== 'string') return payload;
    try {
      const body = JSON.parse(payload) as unknown;
      if (!body || typeof body !== 'object' || Array.isArray(body))
        return payload;
      return JSON.stringify({ ...body, request_id: request.id });
    } catch {
      return payload;
    }
  });

  app.setErrorHandler((error, request, reply) => {
    const status =
      typeof error === 'object' &&
      error !== null &&
      'statusCode' in error &&
      typeof error.statusCode === 'number' &&
      error.statusCode >= 400 &&
      error.statusCode < 500
        ? error.statusCode
        : 503;
    serviceLogFor(request.log).write({
      event: 'request.failed',
      level: status >= 500 ? 'error' : 'info',
      run_id: request.runId,
      status,
      cause: causeOf(error),
    });
    return reply.code(status).send(
      status === 503
        ? { code: 'unavailable', message: 'Service unavailable' }
        : {
            code: 'invalid_request',
            message: clientErrorMessage(error, status),
          },
    );
  });

  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send({ code: 'not_found', message: 'Not found' }),
  );

  return app;
}

function bearer(authorization: string | undefined): string | null {
  const match = /^Bearer\s+(.+)$/i.exec(authorization ?? '');
  return match?.[1] ?? null;
}

/**
 * Which site the session cookie may travel to.
 *
 * A dashboard on another host is another *site* as well whenever the platform's
 * domain is a public suffix - onrender.com is one - so a SameSite=Lax cookie is
 * withheld from the dashboard's requests and every read answers "Not signed
 * in" even though sign-in worked. None is right in both cases: it is what a
 * cross-site dashboard needs, and it changes nothing same-site. CSRF is not
 * delegated to this attribute - a cross-origin mutation is refused by the
 * origin guard above.
 */
function sessionCookieSite(
  host: string,
  dashboardOrigin: string | undefined,
): 'Lax' | 'None' {
  if (!dashboardOrigin) return 'Lax';
  try {
    return new URL(dashboardOrigin).host === host ? 'Lax' : 'None';
  } catch {
    return 'None';
  }
}

type CookieRequest = {
  protocol: string;
  headers: Record<string, string | string[] | undefined>;
};

function purchaseCookieAttributes(
  request: CookieRequest,
  dashboardOrigin: string | undefined,
  buyerOrigin: string | undefined,
) {
  const origin = headerValue(request.headers, 'origin');
  const crossSite =
    (dashboardOrigin !== undefined &&
      dashboardOrigin === origin &&
      headerValue(request.headers, 'sec-fetch-site') === 'cross-site') ||
    (buyerOrigin !== undefined &&
      buyerOrigin === origin &&
      headerValue(request.headers, 'sec-fetch-site') === 'cross-site');
  return {
    path: purchaseCookiePath,
    maxAgeSeconds: purchaseCookieMaxAgeSeconds,
    sameSite: crossSite ? ('None' as const) : ('Lax' as const),
    secure:
      request.protocol === 'https' || crossSite || isHttpsOrigin(buyerOrigin),
  };
}

function purchaseCookieNames(): readonly string[] {
  return cookieNames(purchaseCookieName);
}

function purchaseHandlesFrom(header: string | undefined): string[] {
  return purchaseHandlesFromValues(
    purchaseCookieNames().flatMap((name) => readCookies(header, name)),
  );
}

function hasPurchaseCookie(header: string | undefined): boolean {
  return purchaseCookieNames().some((name) => hasCookie(header, name));
}

function hasPreListPurchaseCookie(
  header: string | undefined,
  name: string,
): boolean {
  return readCookies(header, name).some((value) => {
    const parsed = parsePurchaseCookie(value);
    return !parsed.list && parsed.handles.length > 0;
  });
}

function hasPurchaseCookieToMigrate(header: string | undefined): boolean {
  const legacy = legacyCookieName(purchaseCookieName);
  if (legacy !== null && hasCookie(header, legacy)) return true;
  return hasPreListPurchaseCookie(header, purchaseCookieName);
}

function legacyPurchaseCookieClears(
  header: string | undefined,
  attributes: ReturnType<typeof purchaseCookieAttributes>,
): string[] {
  const clears: string[] = [];
  const legacy = legacyCookieName(purchaseCookieName);
  if (legacy !== null && hasCookie(header, legacy))
    clears.push(
      clearCookie(legacy, purchaseCookiePath, attributes),
      clearCookie(legacy, legacyPurchaseCookiePath, attributes),
    );
  if (hasPreListPurchaseCookie(header, purchaseCookieName))
    clears.push(
      clearCookie(purchaseCookieName, legacyPurchaseCookiePath, attributes),
    );
  return clears;
}

type PurchaseCookieContext = {
  reply: FastifyReply;
  request: CookieRequest;
  dashboardOrigin: string | undefined;
  buyerOrigin: string | undefined;
};

function setPurchaseHandleCookie(
  context: PurchaseCookieContext,
  handle: string,
): void {
  const attributes = purchaseCookieAttributes(
    context.request,
    context.dashboardOrigin,
    context.buyerOrigin,
  );
  const cookieHeader = headerValue(context.request.headers, 'cookie');
  const handles = addPurchaseHandle(purchaseHandlesFrom(cookieHeader), handle);
  context.reply.header('set-cookie', [
    serializeCookie(
      purchaseCookieName,
      encodePurchaseHandles(handles),
      attributes,
    ),
    ...legacyPurchaseCookieClears(cookieHeader, attributes),
  ]);
}

function migrateLegacyPurchaseCookie(
  context: PurchaseCookieContext,
  handles: string[],
): void {
  const cookieHeader = headerValue(context.request.headers, 'cookie');
  if (!hasPurchaseCookieToMigrate(cookieHeader) || handles.length === 0) return;
  const attributes = purchaseCookieAttributes(
    context.request,
    context.dashboardOrigin,
    context.buyerOrigin,
  );
  context.reply.header('set-cookie', [
    serializeCookie(
      purchaseCookieName,
      encodePurchaseHandles(handles),
      attributes,
    ),
    ...legacyPurchaseCookieClears(cookieHeader, attributes),
  ]);
}

function clearPurchaseCookies(context: PurchaseCookieContext): void {
  const attributes = purchaseCookieAttributes(
    context.request,
    context.dashboardOrigin,
    context.buyerOrigin,
  );
  context.reply.header(
    'set-cookie',
    purchaseCookieNames().flatMap((name) => [
      clearCookie(name, purchaseCookiePath, attributes),
      clearCookie(name, legacyPurchaseCookiePath, attributes),
    ]),
  );
}

type CommerceUseCases = ReturnType<typeof createCommerceUseCases>;

type PurchaseLookupRequest = CookieRequest & {
  query: { order_id?: string };
};

type PurchaseLookup = {
  commerce: CommerceUseCases;
  reply: FastifyReply;
  request: PurchaseLookupRequest;
  dashboardOrigin: string | undefined;
  buyerOrigin: string | undefined;
};

function queryOrderId(query: { order_id?: string }): string | null {
  const raw = query.order_id;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed === '' ? null : trimmed;
}

function clearStalePurchaseCookies(context: PurchaseCookieContext): void {
  if (hasPurchaseCookie(headerValue(context.request.headers, 'cookie')))
    clearPurchaseCookies(context);
}

async function lookupByHeader(
  options: PurchaseLookup & {
    handles: string[];
    headerHandle: string;
    requestedOrderId: string | null;
  },
): Promise<unknown> {
  const status = await options.commerce.purchaseStatus(options.headerHandle);
  if (
    !status ||
    (options.requestedOrderId !== null &&
      status.order_id !== options.requestedOrderId)
  )
    return notFound(options.reply, 'purchase');
  migrateLegacyPurchaseCookie(options, options.handles);
  return status;
}

async function lookupRequestedOrder(
  options: PurchaseLookup & {
    handles: string[];
    requestedOrderId: string;
  },
): Promise<unknown> {
  let anyResolved = false;
  for (const handle of options.handles) {
    const status = await options.commerce.purchaseStatus(handle);
    if (status) anyResolved = true;
    if (status?.order_id === options.requestedOrderId) {
      migrateLegacyPurchaseCookie(options, options.handles);
      return status;
    }
  }
  if (!anyResolved) clearStalePurchaseCookies(options);
  return notFound(options.reply, 'purchase');
}

async function lookupAnyPurchase(
  options: PurchaseLookup & { handles: string[] },
): Promise<unknown> {
  for (const handle of options.handles) {
    const status = await options.commerce.purchaseStatus(handle);
    if (status) {
      migrateLegacyPurchaseCookie(options, options.handles);
      return status;
    }
  }
  clearStalePurchaseCookies(options);
  return notFound(options.reply, 'purchase');
}

async function handlePurchaseLookup(lookup: PurchaseLookup): Promise<unknown> {
  const cookieHeader = headerValue(lookup.request.headers, 'cookie');
  const handles = purchaseHandlesFrom(cookieHeader);
  const requestedOrderId = queryOrderId(lookup.request.query);
  const authorization = headerValue(lookup.request.headers, 'authorization');
  const headerHandle = bearer(authorization);
  if (authorization && !headerHandle) return notFound(lookup.reply, 'purchase');
  if (headerHandle && handles.length > 0 && !handles.includes(headerHandle))
    return notFound(lookup.reply, 'purchase');
  try {
    if (headerHandle)
      return await lookupByHeader({
        ...lookup,
        handles,
        headerHandle,
        requestedOrderId,
      });
    if (handles.length === 0) {
      clearStalePurchaseCookies(lookup);
      return notFound(lookup.reply, 'purchase');
    }
    if (requestedOrderId !== null)
      return await lookupRequestedOrder({
        ...lookup,
        handles,
        requestedOrderId,
      });
    return await lookupAnyPurchase({ ...lookup, handles });
  } catch (error) {
    return sendError(lookup.reply, error);
  }
}

function isHttpsOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  try {
    return new URL(origin).protocol === 'https:';
  } catch {
    return false;
  }
}

function hasCookie(header: string | undefined, name: string): boolean {
  return (
    header?.split(';').some((part) => part.trim().startsWith(`${name}=`)) ??
    false
  );
}

function headerValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string {
  const value = headers[name];
  return typeof value === 'string' ? value : '';
}

function dashboardErrorUrl(base: string, code: string): string {
  const url = new URL(base);
  url.searchParams.set('error', code);
  return url.toString();
}

function operatorAuthorized(
  authorization: string | undefined,
  operatorToken: string,
): boolean {
  const given = bearer(authorization);
  if (!given) return false;
  const left = Buffer.from(given);
  const right = Buffer.from(operatorToken);
  return left.length === right.length && timingSafeEqual(left, right);
}

const unsafeMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Every `/v1` and `/auth` response is stateful: a purchase handle, a recovery
 * session, a creator credential or a claim result. A shared cache must never
 * keep one. The dashboard's immutable, content-hashed assets are served by
 * static hosting and are not this server's responses.
 */
function isStatefulApiPath(url: string): boolean {
  const path = url.split('?', 1)[0] ?? url;
  return path.startsWith('/v1/') || path.startsWith('/auth/');
}

function isSameOrigin(options: {
  origin: string;
  host: string;
  dashboardOrigin: string | undefined;
  buyerOrigin: string | undefined;
}): boolean {
  if (options.dashboardOrigin && options.origin === options.dashboardOrigin)
    return true;
  if (options.buyerOrigin && options.origin === options.buyerOrigin)
    return true;
  try {
    return new URL(options.origin).host === options.host;
  } catch {
    return false;
  }
}

function invalid(
  reply: { code: (status: number) => { send: (body: object) => unknown } },
  problem: string | readonly ValidationIssue[],
  context?: string | ValidationContext,
) {
  const message =
    typeof problem === 'string'
      ? problem
      : validationMessage(
          problem,
          typeof context === 'string' ? { noun: context } : context,
        );
  return reply.code(400).send({ code: 'invalid_request', message });
}

function endpointNotAllowed(reply: {
  code: (status: number) => { send: (body: object) => unknown };
}) {
  return reply.code(400).send({
    code: 'endpoint_not_allowed',
    message:
      'Creator endpoint must be an HTTPS URL with no username or password.',
  });
}

function clientErrorMessage(error: unknown, status: number): string {
  const errorCode =
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
      ? error.code
      : '';
  if (status === 413 || errorCode === 'FST_ERR_CTP_BODY_TOO_LARGE')
    return 'The request body is too large.';
  if (status === 415 || errorCode === 'FST_ERR_CTP_INVALID_MEDIA_TYPE')
    return 'The request body must be JSON.';
  if (errorCode === 'FST_ERR_CTP_INVALID_JSON_BODY')
    return 'The request body is not valid JSON.';
  if (errorCode === 'FST_ERR_CTP_EMPTY_JSON_BODY')
    return 'The request body is required.';
  return 'The request could not be read.';
}

function unauthorized(
  reply: { code: (status: number) => { send: (body: object) => unknown } },
  scope: string,
) {
  return reply
    .code(401)
    .send({ code: 'unauthorized', message: `Invalid ${scope}` });
}

function notFound(
  reply: { code: (status: number) => { send: (body: object) => unknown } },
  entity: string,
) {
  return reply
    .code(404)
    .send({ code: 'not_found', message: `${entity} not found` });
}

/** Unknown, spent and expired tickets answer the same refusal. */
function ticketRefused(reply: {
  code: (status: number) => { send: (body: object) => unknown };
}) {
  return reply
    .code(404)
    .send({ code: 'not_found', message: 'ticket not found' });
}

/** Unknown and already redeemed claim codes answer the same refusal. */
function claimRefused(reply: {
  code: (status: number) => { send: (body: object) => unknown };
}) {
  return reply
    .code(404)
    .send({ code: 'not_found', message: 'claim not found' });
}

/** Unknown and revoked integration links answer the same refusal. */
function integrationRefused(reply: {
  code: (status: number) => { send: (body: object) => unknown };
}) {
  return reply
    .code(404)
    .send({ code: 'not_found', message: 'integration link not found' });
}

type ErrorReply = {
  code: (status: number) => { send: (body: object) => unknown };
};

type ErrorReplyResult = { value: unknown } | null;

function sendConnectionError(
  reply: ErrorReply,
  error: unknown,
): ErrorReplyResult {
  if (error instanceof ConnectionInputError)
    return {
      value: reply
        .code(400)
        .send({ code: 'invalid_request', message: error.message }),
    };
  if (error instanceof ConnectionExistsError)
    return {
      value: reply.code(409).send({
        code: 'conflict',
        message: error.message,
        connection_id: error.connectionId,
      }),
    };
  return null;
}

function sendEndpointError(
  reply: ErrorReply,
  error: unknown,
): ErrorReplyResult {
  if (error instanceof CreatorEndpointNotFoundError)
    return { value: notFound(reply, 'creator endpoint') };
  if (error instanceof CreatorEndpointUnreachableError)
    return {
      value: reply.code(422).send({
        code: 'endpoint_unreachable',
        message: error.message,
      }),
    };
  if (error instanceof CreatorServiceSecretRejectedError)
    return {
      value: reply.code(422).send({
        code: 'service_secret_rejected',
        message: error.message,
      }),
    };
  if (error instanceof CreatorEndpointInUseError)
    return {
      value: reply.code(409).send({
        code: 'conflict',
        message: error.message,
        item_slugs: [...error.itemSlugs],
      }),
    };
  if (error instanceof PlanInUseError)
    return {
      value: reply.code(409).send({
        code: 'conflict',
        message: error.message,
        item_slugs: [...error.itemSlugs],
      }),
    };
  return null;
}

function sendLedgerError(reply: ErrorReply, error: unknown): ErrorReplyResult {
  if (!(error instanceof LedgerError)) return null;
  const status = {
    not_found: 404,
    invalid_request: 400,
    conflict: 409,
    forbidden: 403,
    misconfigured: 500,
  }[error.code];
  return {
    value: reply
      .code(status)
      .send({ code: error.code, message: error.message }),
  };
}

function sendCommerceError(
  reply: ErrorReply,
  error: unknown,
): ErrorReplyResult {
  if (!(error instanceof CommerceError)) return null;
  const status = {
    not_found: 404,
    invalid_request: 400,
    conflict: 409,
    forbidden: 400,
    unavailable: 503,
    rate_limited: 429,
    locked: 429,
    project_archived: 409,
    project_restricted: 409,
    project_sandbox: 409,
    payment_path_missing: 409,
    plan_unpaid: 409,
    over_live_slots: 409,
    offer_draft: 409,
    offer_archived: 409,
    sandbox_limit: 409,
    no_live_slot: 409,
    service_plan_restricted: 409,
    misconfigured: 500,
  }[error.code];
  const body: Record<string, unknown> = {
    code: error.code,
    message: error.message,
  };
  if (error.fixUrl !== undefined) {
    body.reason_code = error.code;
    body.reason = error.message;
    body.fix_url = error.fixUrl;
  }
  return { value: reply.code(status).send(body) };
}

function sendError(reply: ErrorReply, error: unknown) {
  const handled =
    sendConnectionError(reply, error) ??
    sendEndpointError(reply, error) ??
    sendLedgerError(reply, error) ??
    sendCommerceError(reply, error);
  if (handled) return handled.value;
  return reply
    .code(503)
    .send({ code: 'unavailable', message: 'Service unavailable' });
}
