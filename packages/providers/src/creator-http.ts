import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { LookupFunction } from 'node:net';
import type { IncomingMessage } from 'node:http';
import {
  availabilityResponse,
  reservationResult,
} from '@hummingbird/contracts/commerce';
import {
  CreatorRequestError,
  withCheckoutProbe,
  type CreatorRequestContext,
  type CreatorService,
  type EndpointAvailabilityOutcome,
  type EndpointFailureCause,
  type EndpointUrlOutcome,
} from './commerce.js';
import {
  bodyServiceMessage,
  extractServiceMessage,
} from './creator-service-message.js';
import {
  type CreatorEndpointAllowlist,
  noCreatorEndpoints,
} from './creator-endpoint-allowlist.js';

type Connection = {
  endpointUrl: string;
  bearerToken: string;
};

export type CreatorConnectionReader = {
  forCreatorConnection(id: string): Promise<Connection | null>;
};

type Address = { address: string; family: number };
type Resolver = (hostname: string) => Promise<readonly Address[]>;
type Requester = (
  url: URL,
  options: Parameters<typeof httpsRequest>[1] & { lookup: LookupFunction },
  body: object,
) => Promise<unknown>;
type UrlAnswer = { status: number; text?: string | undefined };
type UrlRequester = (
  url: URL,
  options: Parameters<typeof httpsRequest>[1] & { lookup: LookupFunction },
) => Promise<number | UrlAnswer>;

const timeoutMs = 5_000;
/**
 * The product a reachability read asks about. The candidate is asked for one
 * product so the request looks like a checkout's; its answer is not read, so
 * the value only has to be a legal product reference.
 */
const probeProductRef = 'probe';
const maxResponseBytes = 16 * 1024;
const privateNetworkRanges = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const;

const blockedIpv4 = new BlockList();
for (const [subnet, prefix] of privateNetworkRanges) {
  blockedIpv4.addSubnet(subnet, prefix, 'ipv4');
}

const blockedIpv6 = new BlockList();
for (const [subnet, prefix] of [
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  blockedIpv6.addSubnet(subnet, prefix, 'ipv6');
}

function isForbiddenAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return blockedIpv4.check(address, 'ipv4');
  if (family !== 6 || address.includes('%')) return true;
  const normalized = address.toLowerCase();
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice('::ffff:'.length);
    if (isIP(mapped) === 4) return blockedIpv4.check(mapped, 'ipv4');
    return true;
  }
  return (
    normalized === '::' ||
    normalized === '::1' ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    /^fe[89ab]/.test(normalized) ||
    normalized.startsWith('ff') ||
    blockedIpv6.check(normalized, 'ipv6') ||
    !normalized.startsWith('2') ||
    !/^2[0-9a-f]{0,3}:/.test(normalized)
  );
}

function networkFailure(error: unknown): CreatorRequestError {
  if (error instanceof CreatorRequestError) return error;
  if (error instanceof Error && error.message === 'creator request timed out')
    return new CreatorRequestError('timeout', 'creator request timed out');
  const code =
    error && typeof error === 'object' && 'code' in error
      ? error.code
      : undefined;
  const detail =
    typeof code === 'string'
      ? code
      : error instanceof Error
        ? error.message
        : undefined;
  return new CreatorRequestError(
    'unreachable',
    typeof code === 'string'
      ? `could not reach creator service (${code})`
      : 'could not reach creator service',
    undefined,
    detail,
  );
}

async function resolvePublicAddresses(
  hostname: string,
): Promise<readonly Address[]> {
  if (isIP(hostname)) {
    if (isForbiddenAddress(hostname))
      throw new CreatorRequestError('unsafe_host', 'unsafe creator host');
    return [{ address: hostname, family: isIP(hostname) }];
  }
  const addresses = await lookup(hostname, { all: true, order: 'verbatim' });
  if (
    !addresses.length ||
    addresses.some(({ address }) => isForbiddenAddress(address))
  )
    throw new CreatorRequestError('unsafe_host', 'unsafe creator host');
  return addresses;
}

// Resolution for an origin named in the endpoint allowlist. The address is still
// pinned to the target that this resolution returns, so a DNS answer cannot move
// between validation and connect.
async function resolveAllowedAddresses(
  hostname: string,
): Promise<readonly Address[]> {
  if (isIP(hostname)) return [{ address: hostname, family: isIP(hostname) }];
  const addresses = await lookup(hostname, { all: true, order: 'verbatim' });
  if (!addresses.length)
    throw new CreatorRequestError('unsafe_host', 'unsafe creator host');
  return addresses;
}

function readBoundedText(
  response: IncomingMessage,
  limit: number,
): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let length = 0;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      response.removeListener('data', onData);
      resolve(Buffer.concat(chunks).toString('utf8'));
    };
    const onData = (chunk: Buffer | string) => {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      const remaining = limit - length;
      if (remaining > 0) {
        const part =
          bytes.length > remaining ? bytes.subarray(0, remaining) : bytes;
        chunks.push(part);
        length += part.length;
      }
      if (length >= limit) {
        response.removeListener('data', onData);
        response.resume();
        finish();
      }
    };
    response.on('data', onData);
    response.on('end', finish);
    response.on('error', finish);
  });
}

function readJsonResponse(
  response: IncomingMessage,
  req: ReturnType<typeof httpsRequest>,
  resolve: (value: unknown) => void,
  reject: (error: unknown) => void,
): void {
  if (
    response.statusCode === undefined ||
    response.statusCode < 200 ||
    response.statusCode >= 300
  ) {
    const status = response.statusCode;
    if (status === undefined) {
      response.resume();
      reject(new CreatorRequestError('http_status', 'creator request failed'));
      return;
    }
    void readBoundedText(response, maxResponseBytes).then((text) => {
      reject(
        new CreatorRequestError(
          'http_status',
          `creator request failed with status ${status}`,
          status,
          undefined,
          text,
        ),
      );
    });
    return;
  }
  const declared = Number(response.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxResponseBytes) {
    reject(
      new CreatorRequestError('invalid_response', 'creator response too large'),
    );
    req.destroy();
    return;
  }
  const chunks: Buffer[] = [];
  let length = 0;
  let tooLarge = false;
  response.on('data', (chunk: Buffer | string) => {
    if (tooLarge) return;
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.length;
    if (length > maxResponseBytes) {
      tooLarge = true;
      reject(
        new CreatorRequestError(
          'invalid_response',
          'creator response too large',
        ),
      );
      req.destroy();
      return;
    }
    chunks.push(bytes);
  });
  response.on('error', reject);
  response.on('end', () => {
    if (tooLarge) return;
    const text = Buffer.concat(chunks).toString('utf8');
    try {
      resolve(JSON.parse(text) as unknown);
    } catch {
      reject(
        new CreatorRequestError(
          'invalid_response',
          'invalid creator response',
          undefined,
          undefined,
          text,
        ),
      );
    }
  });
}

// A reachability read answers on the status line alone: the candidate has
// answered, whatever it said. A checkout needs the body, so it keeps using
// requestJson; the save-time probe only asks whether the host is there.
const requestReachable: Requester = async (url, options, body): Promise<void> =>
  new Promise((resolve, reject) => {
    const send = url.protocol === 'http:' ? httpRequest : httpsRequest;
    const req = send(url, options, (response) => {
      response.resume();
      const status = response.statusCode;
      if (status === 401 || status === 403) {
        reject(
          new CreatorRequestError(
            'http_status',
            'creator endpoint rejected the service secret',
            status,
          ),
        );
        return;
      }
      resolve();
    });
    req.on('error', (error) => {
      reject(
        options.signal?.aborted
          ? new CreatorRequestError('timeout', 'creator request timed out')
          : error,
      );
    });
    const timeout = options.timeout ?? timeoutMs;
    req.setTimeout(timeout, () =>
      req.destroy(
        new CreatorRequestError('timeout', 'creator request timed out'),
      ),
    );
    req.end(JSON.stringify(body));
  });

const requestJson: Requester = async (url, options, body): Promise<unknown> =>
  new Promise((resolve, reject) => {
    let settled = false;
    const succeed = (value: unknown) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    const send = url.protocol === 'http:' ? httpRequest : httpsRequest;
    const req = send(url, options, (response) => {
      readJsonResponse(response, req, succeed, fail);
    });
    req.on('error', (error) => {
      // The shared deadline aborts the request; keep the cause nameable as a
      // timeout so the publish log can say what happened.
      fail(
        options.signal?.aborted
          ? new CreatorRequestError('timeout', 'creator request timed out')
          : error,
      );
    });
    const timeout = options.timeout ?? timeoutMs;
    req.setTimeout(timeout, () =>
      req.destroy(
        new CreatorRequestError('timeout', 'creator request timed out'),
      ),
    );
    req.end(JSON.stringify(body));
  });

const requestUrlStatus: UrlRequester = async (
  url,
  options,
): Promise<UrlAnswer> =>
  new Promise((resolve, reject) => {
    const send = url.protocol === 'http:' ? httpRequest : httpsRequest;
    const req = send(url, options, (response) => {
      const status = response.statusCode ?? 0;
      if (status >= 400) {
        void readBoundedText(response, maxResponseBytes).then((text) =>
          resolve({ status, ...(text ? { text } : {}) }),
        );
        return;
      }
      response.resume();
      resolve({ status });
    });
    req.on('error', (error) => {
      reject(
        options.signal?.aborted
          ? new CreatorRequestError('timeout', 'creator request timed out')
          : error,
      );
    });
    const timeout = options.timeout ?? timeoutMs;
    req.setTimeout(timeout, () =>
      req.destroy(
        new CreatorRequestError('timeout', 'creator request timed out'),
      ),
    );
    req.end();
  });

function creatorContextHeaders(context: CreatorRequestContext): {
  mode: 'sandbox' | 'live';
  params: Record<string, string>;
  headers: Record<string, string>;
} {
  const mode = context.mode ?? 'live';
  const params = context.params ?? {};
  return {
    mode,
    params,
    headers: {
      'x-hummingbird-mode': mode,
      'x-hummingbird-params': JSON.stringify(params),
    },
  };
}

function creatorContextBody(context: CreatorRequestContext): {
  mode: 'sandbox' | 'live';
  params: Record<string, string>;
} {
  const { mode, params } = creatorContextHeaders(context);
  return { mode, params };
}

async function withPinnedLookup<T>(
  url: URL,
  allowPrivate: boolean,
  resolveHost: Resolver,
  run: (
    lookup: LookupFunction,
    signal: AbortSignal,
    timeout: number,
  ) => Promise<T>,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let addresses: readonly Address[];
    try {
      addresses = await Promise.race([
        (allowPrivate ? resolveAllowedAddresses : resolveHost)(url.hostname),
        new Promise<never>((_resolve, reject) =>
          controller.signal.addEventListener(
            'abort',
            () =>
              reject(
                new CreatorRequestError('timeout', 'creator request timed out'),
              ),
            { once: true },
          ),
        ),
      ]);
    } catch (error) {
      throw networkFailure(error);
    }
    if (controller.signal.aborted)
      throw new CreatorRequestError('timeout', 'creator request timed out');
    const address = addresses[0];
    if (
      !address ||
      (!allowPrivate &&
        addresses.some(({ address: candidate }) =>
          isForbiddenAddress(candidate),
        ))
    )
      throw new CreatorRequestError('unsafe_host', 'unsafe creator host');
    const lookupPinned: LookupFunction = (_hostname, options, callback) => {
      if (options.all) {
        callback(null, [{ address: address.address, family: address.family }]);
        return;
      }
      callback(null, address.address, address.family);
    };
    const timeout = Math.max(1, deadline - Date.now());
    try {
      return await run(lookupPinned, controller.signal, timeout);
    } catch (error) {
      throw networkFailure(error);
    }
  } finally {
    clearTimeout(timer);
  }
}

async function resolveAndRequest(
  url: URL,
  token: string,
  body: object,
  runId: string | undefined,
  resolveHost: Resolver,
  request: Requester,
  allowPrivate: boolean,
  context: CreatorRequestContext = {},
): Promise<unknown> {
  return withPinnedLookup(
    url,
    allowPrivate,
    resolveHost,
    (lookup, signal, timeout) =>
      request(
        url,
        {
          method: 'POST',
          agent: false,
          signal,
          timeout,
          maxHeaderSize: 8 * 1024,
          rejectUnauthorized: true,
          servername: isIP(url.hostname) ? undefined : url.hostname,
          lookup,
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
            accept: 'application/json',
            ...creatorContextHeaders(context).headers,
            ...(runId ? { 'x-run-id': runId } : {}),
          },
        },
        body,
      ),
  );
}

async function resolveUrlStatus(
  url: URL,
  resolveHost: Resolver,
  request: UrlRequester,
  allowPrivate: boolean,
): Promise<UrlAnswer> {
  const answer = await withPinnedLookup(
    url,
    allowPrivate,
    resolveHost,
    (lookup, signal, timeout) =>
      request(url, {
        method: 'GET',
        agent: false,
        signal,
        timeout,
        maxHeaderSize: 8 * 1024,
        rejectUnauthorized: true,
        servername: isIP(url.hostname) ? undefined : url.hostname,
        lookup,
        headers: { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
      }),
  );
  return typeof answer === 'number' ? { status: answer } : answer;
}

function failureCause(error: unknown): EndpointFailureCause {
  if (error instanceof CreatorRequestError) {
    if (error.kind === 'timeout') return 'timeout';
    if (error.kind === 'unsafe_host') return 'unsafe_host';
    if (error.kind === 'unreachable') {
      const detail = error.causeCode ?? '';
      if (/timed out|timeout/i.test(detail)) return 'timeout';
      if (/(?:EAI_|ENOTFOUND)/i.test(detail)) return 'dns';
      if (
        /(?:CERT_|ERR_TLS|ERR_SSL|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER|EPROTO|certificate|TLS|SSL)/i.test(
          detail,
        )
      )
        return 'tls';
      if (/(?:ECONN|EHOST|ENET|EPIPE|socket hang up)/i.test(detail))
        return 'connection';
      return 'unknown';
    }
  }
  const code =
    error &&
    typeof error === 'object' &&
    'code' in error &&
    typeof error.code === 'string'
      ? error.code
      : '';
  if (code === 'ETIMEDOUT') return 'timeout';
  if (/(?:EAI_|ENOTFOUND)/i.test(code)) return 'dns';
  if (
    /(?:CERT_|ERR_TLS|ERR_SSL|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER|EPROTO)/i.test(
      code,
    )
  )
    return 'tls';
  if (/(?:ECONN|EHOST|ENET|EPIPE)/i.test(code)) return 'connection';
  const message = error instanceof Error ? error.message : '';
  if (/timed out|timeout/i.test(message)) return 'timeout';
  if (/getaddrinfo|ENOTFOUND|EAI_/i.test(message)) return 'dns';
  if (/certificate|TLS|SSL/i.test(message)) return 'tls';
  if (/ECONN|socket hang up/i.test(message)) return 'connection';
  return 'unknown';
}

function availabilityFailure(
  error: unknown,
  bearerToken: string,
): EndpointAvailabilityOutcome {
  if (error instanceof CreatorRequestError) {
    if (error.kind === 'http_status' && error.status !== undefined) {
      const serviceMessage = error.responseText
        ? extractServiceMessage(error.responseText, [bearerToken])
        : undefined;
      return {
        outcome: 'status',
        status: error.status,
        ...(serviceMessage ? { serviceMessage } : {}),
      };
    }
    if (error.kind === 'invalid_response') {
      const serviceMessage = error.responseText
        ? extractServiceMessage(error.responseText, [bearerToken])
        : undefined;
      return {
        outcome: 'invalid_response',
        ...(serviceMessage ? { serviceMessage } : {}),
      };
    }
  }
  return { outcome: 'not_answering', cause: failureCause(error) };
}

export type CreatorAnswerLog = (line: Record<string, unknown>) => void;

export type CreatorServiceOptions = {
  /** Origins that may use a non-HTTPS scheme and a private address. */
  allowlist?: CreatorEndpointAllowlist;
  resolveHost?: Resolver;
  request?: Requester;
  /** Test seam for the save-time reachability read. */
  reachableRequest?: Requester;
  /** Test seam for checkout URL status reads. */
  urlRequest?: UrlRequester;
  /** Records the answer the creator gave, with the run id that asked. */
  log?: CreatorAnswerLog;
};

export function createCreatorService(
  connections: CreatorConnectionReader,
  options: CreatorServiceOptions = {},
): CreatorService {
  const allowlist = options.allowlist ?? noCreatorEndpoints;
  const resolveHost = options.resolveHost ?? resolvePublicAddresses;
  const request = options.request ?? requestJson;
  const reachableRequest = options.reachableRequest ?? requestReachable;
  const urlRequest = options.urlRequest ?? requestUrlStatus;

  function logAnswer(
    runId: string | undefined,
    operation: string,
    outcome: string,
  ): void {
    if (!runId) return;
    options.log?.({
      event: 'creator.request',
      run_id: runId,
      operation,
      outcome,
    });
  }

  function safeUrl(raw: string, message: string): URL {
    const url = new URL(raw);
    if (
      url.username ||
      url.password ||
      (url.protocol !== 'https:' && !allowlist.allows(url.origin))
    )
      throw new CreatorRequestError('unsafe_host', message);
    return url;
  }

  function safeBase(endpointUrl: string): URL {
    return safeUrl(endpointUrl, 'unsafe creator endpoint');
  }

  function creatorUrl(endpoint: string, path: string): URL {
    return new URL(path, `${endpoint.replace(/\/+$/, '')}/`);
  }

  function availabilityUrl(base: URL): URL {
    return creatorUrl(base.href, 'v1/availability');
  }

  async function connection(
    id: string,
    serviceUrl?: string | null,
  ): Promise<Connection> {
    const found = await connections.forCreatorConnection(id);
    if (!found)
      throw new CreatorRequestError(
        'connection_not_found',
        'creator connection not found',
      );
    const endpointUrl =
      serviceUrl !== undefined && serviceUrl !== null && serviceUrl !== ''
        ? serviceUrl
        : found.endpointUrl;
    safeBase(endpointUrl);
    return { ...found, endpointUrl };
  }

  async function post(
    id: string,
    path: string,
    body: object,
    runId: string | undefined,
    context: CreatorRequestContext,
  ) {
    const found = await connection(id, context.serviceUrl);
    const url = creatorUrl(found.endpointUrl, path);
    return resolveAndRequest(
      url,
      found.bearerToken,
      { ...body, ...creatorContextBody(context) },
      runId,
      resolveHost,
      request,
      allowlist.allows(url.origin),
      context,
    );
  }

  return {
    async probeEndpoint(input) {
      const base = safeBase(input.endpointUrl);
      const url = availabilityUrl(base);
      try {
        await resolveAndRequest(
          url,
          input.bearerToken,
          {
            product_ref: probeProductRef,
            ...creatorContextBody(input),
          },
          input.runId,
          resolveHost,
          reachableRequest,
          allowlist.allows(url.origin),
          input,
        );
      } catch (error) {
        // The reason is the caller's to name; the branch is logged so a save
        // that refused is never silent.
        const rejected =
          error instanceof CreatorRequestError &&
          error.kind === 'http_status' &&
          (error.status === 401 || error.status === 403);
        logAnswer(
          input.runId,
          'probe',
          rejected ? 'secret_rejected' : 'unreachable',
        );
        throw error;
      }
      logAnswer(input.runId, 'probe', 'reachable');
    },
    async testEndpoint(input) {
      let availability: EndpointAvailabilityOutcome;
      try {
        const endpointUrl =
          input.serviceUrl !== undefined &&
          input.serviceUrl !== null &&
          input.serviceUrl !== ''
            ? input.serviceUrl
            : input.endpointUrl;
        const base = safeUrl(endpointUrl, 'unsafe creator endpoint');
        const url = availabilityUrl(base);
        const body = await resolveAndRequest(
          url,
          input.bearerToken,
          {
            product_ref: probeProductRef,
            ...creatorContextBody(input),
          },
          input.runId,
          resolveHost,
          request,
          allowlist.allows(url.origin),
          input,
        );
        const serviceMessage = bodyServiceMessage(body, [input.bearerToken]);
        availability = {
          outcome: 'answered',
          body,
          ...(serviceMessage ? { serviceMessage } : {}),
        };
      } catch (error) {
        availability = availabilityFailure(error, input.bearerToken);
      }
      const checkoutUrls: EndpointUrlOutcome[] = [];
      for (const target of input.checkoutUrls ?? []) {
        try {
          const url = withCheckoutProbe(
            safeUrl(target.url, 'unsafe checkout url'),
            {
              creatorId: input.creatorId,
              mode: target.mode,
              params: target.params,
              platformBaseUrl: input.platformBaseUrl,
            },
          );
          const answer = await resolveUrlStatus(
            url,
            resolveHost,
            urlRequest,
            allowlist.allows(url.origin),
          );
          const serviceMessage = answer.text
            ? extractServiceMessage(answer.text, [input.bearerToken])
            : undefined;
          checkoutUrls.push({
            outcome: 'answered',
            status: answer.status,
            ...(serviceMessage ? { serviceMessage } : {}),
          });
        } catch (error) {
          checkoutUrls.push({
            outcome: 'not_answering',
            cause: failureCause(error),
          });
        }
      }
      return { availability, checkoutUrls };
    },
    async reserve(input) {
      const json = await post(
        input.connectionId,
        'v1/reservations',
        {
          product_ref: input.productRef,
          attempt_key: input.attemptKey,
        },
        input.runId,
        input,
      );
      const parsed = reservationResult.safeParse(json);
      if (!parsed.success)
        throw new Error('invalid creator reservation response');
      if (parsed.data.status === 'reserved') {
        logAnswer(input.runId, 'reserve', 'reserved');
        return {
          status: 'reserved' as const,
          reservationId: parsed.data.reservation_id,
          expiresAt: parsed.data.expires_at,
        };
      }
      logAnswer(input.runId, 'reserve', 'unavailable');
      return { status: 'unavailable' as const };
    },
    async confirm(input) {
      const response = await post(
        input.connectionId,
        'v1/reservations/confirm',
        {
          reservation_id: input.reservationId,
          confirmation_key: input.confirmationKey,
        },
        input.runId,
        input,
      );
      if (
        typeof response !== 'object' ||
        response === null ||
        !('status' in response) ||
        !['consumed', 'expired', 'unknown'].includes(String(response.status))
      )
        throw new Error('invalid creator confirmation response');
      logAnswer(input.runId, 'confirm', String(response.status));
      return response.status as 'consumed' | 'expired' | 'unknown';
    },
    async checkAvailability(input) {
      const json = await post(
        input.connectionId,
        'v1/availability',
        {
          product_ref: input.productRef,
        },
        input.runId,
        input,
      );
      const parsed = availabilityResponse.safeParse(json);
      if (!parsed.success)
        throw new CreatorRequestError(
          'invalid_response',
          'invalid creator availability response',
        );
      if (parsed.data.available) {
        logAnswer(input.runId, 'availability', 'available');
        return { available: true as const };
      }
      const reason = parsed.data.reason?.trim() ?? '';
      logAnswer(input.runId, 'availability', 'unavailable');
      return {
        available: false as const,
        reason: reason.length > 0 ? reason : null,
      };
    },
  };
}
