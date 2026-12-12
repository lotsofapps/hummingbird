import Fastify, { LogController } from 'fastify';
import type { FastifyServerOptions } from 'fastify';
import {
  createLedgerUseCases,
  type CreatorKeyReader,
  type Ledger,
  type OperationPolicyReader,
} from '@hummingbird/application';
import type { RunEventPort } from '@hummingbird/application/run-events';
import { createRunEventLog } from '@hummingbird/application/run-events';
import {
  authorizeRequest,
  releaseRequest,
  settleRequest,
} from '@hummingbird/contracts';
import { hashCreatorKey } from '@hummingbird/db';
import { LedgerError } from '@hummingbird/domain';
import {
  createHttpMetrics,
  createMetricsRegistry,
  createRunLog,
  createServiceLog,
  serviceLoggerOptions,
  serviceSink,
  type LeveledLogger,
  type LogService,
  type ServiceLog,
  type RunLog,
} from '@hummingbird/observability';

declare module 'fastify' {
  interface FastifyRequest {
    /** The buyer run this usage call belongs to. */
    runId: string;
  }
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const runIdPattern = /^[A-Za-z0-9._:-]{1,200}$/;

function suppliedRunId(
  value: string | string[] | undefined,
): string | undefined {
  return typeof value === 'string' && runIdPattern.test(value)
    ? value
    : undefined;
}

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

export function createServer(
  ledger: Ledger,
  creatorKeys: CreatorKeyReader,
  operationPolicies: OperationPolicyReader,
  readiness?: () => Promise<void>,
  logger?: FastifyServerOptions['logger'],
  runEvents?: RunEventPort,
) {
  const app = Fastify({
    logger: loggerFor(logger, 'usage-api'),
    // One line per request, written below in the standard shape, under the
    // field name the standard uses. Fastify's own pair of request lines would
    // break the one-line-one-event rule.
    logController: new LogController({
      disableRequestLogging: true,
      requestIdLogLabel: 'req_id',
    }),
  });
  const useCases = createLedgerUseCases(ledger, operationPolicies);
  const metrics = createMetricsRegistry();
  const httpMetrics = createHttpMetrics(metrics);
  const decisions = metrics.counter(
    'usage_authorize_decisions_total',
    'Usage authorize decisions by outcome.',
  );

  app.decorateRequest('runId', '');
  app.addHook('onRequest', async (request, reply) => {
    const runId = suppliedRunId(request.headers['x-run-id']) ?? request.id;
    request.runId = runId;
    reply.header('x-run-id', runId);
  });

  /** The writer for a line caused by an inbound request: pino adds req_id. */
  function serviceLogFor(log: LeveledLogger): ServiceLog {
    return createServiceLog({ service: 'usage-api', write: serviceSink(log) });
  }

  const runLogFor = (request: { runId: string; log: LeveledLogger }): RunLog =>
    runEvents
      ? createRunEventLog({
          runId: request.runId,
          service: 'usage-api',
          write: serviceSink(request.log),
          port: runEvents,
        })
      : createRunLog({
          runId: request.runId,
          service: 'usage-api',
          write: serviceSink(request.log),
        });

  app.addHook('onRequest', async (request) => httpMetrics.onRequest(request));
  app.addHook('onResponse', async (request, reply) => {
    httpMetrics.onResponse(request, reply);
    const status = reply.statusCode;
    serviceLogFor(request.log).write({
      event: 'request.completed',
      level: status >= 500 ? 'error' : 'info',
      run_id: request.runId,
      method: request.method,
      route: request.routeOptions?.url ?? 'unmatched',
      status,
      duration_ms: Math.round(reply.elapsedTime),
      outcome: status >= 500 ? 'failed' : status >= 400 ? 'refused' : 'ok',
    });
  });

  app.get('/healthz', async () => ({ status: 'ok' }));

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

  app.get('/metrics', async (_request, reply) =>
    reply
      .type('text/plain; version=0.0.4; charset=utf-8')
      .send(metrics.render()),
  );

  app.post('/v1/usage/authorize', async (request, reply) => {
    const parsed = authorizeRequest.safeParse(request.body);
    if (!parsed.success)
      return reply
        .code(400)
        .send({ code: 'invalid_request', message: 'Invalid request' });
    const creator = await authenticate(
      request.headers.authorization,
      creatorKeys,
    );
    if (!creator)
      return reply
        .code(401)
        .send({ code: 'unauthorized', message: 'Unauthorized' });
    try {
      const result = await useCases.authorize(
        creator,
        parsed.data,
        runLogFor(request),
      );
      decisions.inc({ decision: result.decision });
      return {
        decision: result.decision,
        hold_id: result.holdId,
        units_held: result.unitsHeld,
        remaining: result.remaining,
        expires_at: result.expiresAt?.toISOString() ?? null,
      };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/v1/usage/settle', async (request, reply) => {
    const parsed = settleRequest.safeParse(request.body);
    if (!parsed.success)
      return reply
        .code(400)
        .send({ code: 'invalid_request', message: 'Invalid request' });
    const creator = await authenticate(
      request.headers.authorization,
      creatorKeys,
    );
    if (!creator)
      return reply
        .code(401)
        .send({ code: 'unauthorized', message: 'Unauthorized' });
    try {
      const result = await useCases.settle(
        creator,
        parsed.data,
        runLogFor(request),
      );
      return {
        settled: result.settled,
        units_returned: result.unitsReturned,
        remaining: result.remaining,
      };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post('/v1/usage/release', async (request, reply) => {
    const parsed = releaseRequest.safeParse(request.body);
    if (!parsed.success)
      return reply
        .code(400)
        .send({ code: 'invalid_request', message: 'Invalid request' });
    const creator = await authenticate(
      request.headers.authorization,
      creatorKeys,
    );
    if (!creator)
      return reply
        .code(401)
        .send({ code: 'unauthorized', message: 'Unauthorized' });
    try {
      const result = await useCases.release(
        creator,
        parsed.data,
        runLogFor(request),
      );
      return result;
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get<{ Params: { id: string } }>(
    '/v1/entitlements/:id/balance',
    async (request, reply) => {
      const entitlementId = request.params.id;
      if (!uuidPattern.test(entitlementId))
        return reply
          .code(404)
          .send({ code: 'not_found', message: 'entitlement not found' });
      const creator = await authenticate(
        request.headers.authorization,
        creatorKeys,
      );
      if (!creator)
        return reply
          .code(401)
          .send({ code: 'unauthorized', message: 'Unauthorized' });
      try {
        const result = await useCases.balance(creator, entitlementId);
        return {
          remaining: result.remaining,
          held: result.held,
          state: result.state,
        };
      } catch (error) {
        return sendError(reply, error);
      }
    },
  );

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
    return reply
      .code(status)
      .send(
        status === 503
          ? { code: 'unavailable', message: 'Service unavailable' }
          : { code: 'invalid_request', message: 'Invalid request' },
      );
  });

  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send({ code: 'not_found', message: 'Not found' }),
  );

  return app;
}

async function authenticate(
  authorization: string | undefined,
  creatorKeys: CreatorKeyReader,
): Promise<{ creatorId: string } | null> {
  const match = /^Bearer\s+(.+)$/i.exec(authorization ?? '');
  if (!match?.[1]) return null;
  const creatorId = await creatorKeys.findActiveCreatorKey(
    hashCreatorKey(match[1]),
  );
  return creatorId ? { creatorId } : null;
}

function sendError(
  reply: { code: (status: number) => { send: (body: object) => unknown } },
  error: unknown,
) {
  if (error instanceof LedgerError) {
    const status = {
      not_found: 404,
      invalid_request: 400,
      conflict: 409,
      forbidden: 403,
      misconfigured: 500,
    }[error.code];
    return reply
      .code(status)
      .send({ code: error.code, message: error.message });
  }
  return reply
    .code(503)
    .send({ code: 'unavailable', message: 'Service unavailable' });
}
