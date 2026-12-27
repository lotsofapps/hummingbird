import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  createServer as createHttpServer,
  request as httpRequest,
  type ClientRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { Socket } from 'node:net';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PublicItem, PublicProject } from '@hummingbird/contracts';
import {
  isValidEmail,
  renderBuyPage,
  renderProjectNotAvailablePage,
  renderProjectPage,
  renderRemovedOfferPage,
  renderUnknownOfferPage,
} from '@hummingbird/buyer-ui/storefront';

// A normal build serves `dist/client` next to `dist/server`. A compiled
// binary embeds the same directory at `./client` through `bun build --compile
// --asset`.
const defaultClientDir = new URL('../client', import.meta.url);
const defaultClientDirCandidates = [
  defaultClientDir,
  new URL('./client', import.meta.url),
  new URL('./apps/buyer/dist/client', import.meta.url),
];

function defaultClientDirectory(): string {
  for (const candidate of defaultClientDirCandidates) {
    const directory = fileURLToPath(candidate);
    if (existsSync(directory)) return directory;
  }
  return fileURLToPath(defaultClientDir);
}
const defaultUpstream = 'http://creator-api:3000';
const proxyTimeoutMs = 30_000;

const hopByHop = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

export type BuyerServerOptions = {
  /** The built SPA directory. Defaults to dist/client next to this file. */
  clientDir?: string;
  /** The internal Creator API address. A scheme is added when absent. */
  creatorApiUpstream?: string;
  /** Build identity answered by GET /version. */
  version?: string | null;
  commit?: string | null;
  log?: (line: Record<string, unknown>) => void;
};

export type BuyerServer = {
  listen(port?: number, host?: string): Promise<{ url: string; port: number }>;
  close(): Promise<void>;
  server: Server;
};

function parseUpstream(raw: string): URL {
  const value = raw.trim() || defaultUpstream;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value)
    ? value
    : `http://${value}`;
  const url = new URL(withScheme);
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new Error('CREATOR_API_UPSTREAM must be http or https');
  if (!url.hostname) throw new Error('CREATOR_API_UPSTREAM needs a host');
  return url;
}

function headerText(
  headers: IncomingHttpHeaders,
  name: string,
): string | undefined {
  const value = headers[name];
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.join(', ');
  return undefined;
}

function firstHeaderValue(value: string | undefined): string | undefined {
  const first = value?.split(',')[0]?.trim();
  if (!first) return undefined;
  return first;
}

function isStaticPath(pathname: string): boolean {
  return existsSync(pathname) && statSync(pathname).isFile();
}

function isBuyerPath(pathname: string): boolean {
  return (
    pathname === '/' ||
    pathname === '/purchase' ||
    pathname === '/recover' ||
    pathname === '/purchases' ||
    pathname === '/redeem' ||
    pathname === '/buy' ||
    pathname.startsWith('/buy/') ||
    pathname === '/ticket' ||
    pathname.startsWith('/ticket/')
  );
}

function extensionOf(pathname: string): string {
  return extname(pathname).toLowerCase();
}

function writeJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    ...headers,
  });
  response.end(payload);
}

function sendText(
  response: ServerResponse,
  status: number,
  text: string,
  headers: Record<string, string> = {},
) {
  response.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
    ...headers,
  });
  response.end(text);
}

function sendHtml(
  response: ServerResponse,
  status: number,
  html: string,
  headOnly = false,
  headers: Record<string, string> = {},
) {
  const payload = Buffer.from(html, 'utf8');
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': payload.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  if (headOnly) response.end();
  else response.end(payload);
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function readBody(request: IncomingMessage, limit = 16_384) {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request as AsyncIterable<Buffer | string>) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    size += buffer.length;
    if (size > limit) throw new Error('request body too large');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function forwardedProto(request: IncomingMessage, socket: Socket): string {
  const supplied = firstHeaderValue(
    headerText(request.headers, 'x-forwarded-proto'),
  );
  if (supplied === 'https' || supplied === 'http') return supplied;
  const encrypted =
    (socket as Socket & { encrypted?: boolean }).encrypted === true;
  return encrypted ? 'https' : 'http';
}

function proxyTarget(
  request: IncomingMessage,
  rawUrl: string,
  pathname: string,
): boolean {
  if (!rawUrl.startsWith('/') || rawUrl.startsWith('//')) return false;
  if (pathname === '/v1/public' || pathname.startsWith('/v1/public/'))
    return true;
  return (
    request.method === 'POST' &&
    /^\/v1\/orders\/[^/]+\/paid-notice$/.test(pathname)
  );
}

function safePathname(rawUrl: string): string | null {
  if (!rawUrl.startsWith('/') || rawUrl.startsWith('//')) return null;
  let pathname: string;
  try {
    pathname = decodeURIComponent(rawUrl.split('?', 1)[0] ?? '/');
  } catch {
    return null;
  }
  if (pathname.includes('\0') || pathname.includes('\\')) return null;
  if (pathname.split('/').some((part) => part === '..')) return null;
  return pathname;
}

export function createBuyerServer(
  options: BuyerServerOptions = {},
): BuyerServer {
  const clientDir = resolve(options.clientDir ?? defaultClientDirectory());
  const upstream = parseUpstream(options.creatorApiUpstream ?? defaultUpstream);
  const log = options.log ?? (() => undefined);
  const version = options.version ?? null;
  const commit = options.commit ?? null;

  function proxy(
    request: IncomingMessage,
    response: ServerResponse,
    rawUrl: string,
  ) {
    const target = new URL(rawUrl, upstream);
    target.protocol = upstream.protocol;
    target.host = upstream.host;
    const transport =
      upstream.protocol === 'https:' ? httpsRequest : httpRequest;

    const headers: IncomingHttpHeaders = {};
    for (const [name, value] of Object.entries(request.headers)) {
      if (value === undefined || hopByHop.has(name) || name === 'host')
        continue;
      headers[name] = value;
    }
    const originalHost = headerText(request.headers, 'host');
    headers['x-forwarded-proto'] = forwardedProto(request, request.socket);
    if (originalHost) headers['x-forwarded-host'] = originalHost;
    const priorFor = headerText(request.headers, 'x-forwarded-for');
    const peer = request.socket.remoteAddress;
    const chain = [priorFor, peer].filter((part): part is string =>
      Boolean(part),
    );
    if (chain.length > 0) headers['x-forwarded-for'] = chain.join(', ');

    let responded = false;
    const fail = (status: number, code: string, message: string) => {
      if (responded) return;
      responded = true;
      if (!response.headersSent) writeJson(response, status, { code, message });
      else response.destroy();
    };

    const upstreamRequest: ClientRequest = transport(
      target,
      {
        method: request.method,
        headers,
        timeout: proxyTimeoutMs,
      },
      (upstreamResponse) => {
        responded = true;
        const responseHeaders: IncomingHttpHeaders = {};
        for (const [name, value] of Object.entries(upstreamResponse.headers)) {
          if (value === undefined || hopByHop.has(name)) continue;
          responseHeaders[name] = value;
        }
        response.writeHead(
          upstreamResponse.statusCode ?? 502,
          upstreamResponse.statusMessage,
          responseHeaders,
        );
        upstreamResponse.pipe(response);
        upstreamResponse.on('error', () => response.destroy());
      },
    );

    upstreamRequest.on('timeout', () => {
      upstreamRequest.destroy();
      fail(504, 'upstream_timeout', 'The service did not answer in time.');
    });
    upstreamRequest.on('error', (error) => {
      log({
        event: 'buyer.proxy.failed',
        level: 'error',
        cause: error instanceof Error ? error.message : String(error),
        msg: 'creator API request failed through the buyer proxy',
      });
      fail(502, 'upstream_unavailable', 'The service is not reachable.');
    });
    request.on('aborted', () => upstreamRequest.destroy());
    response.on('close', () => {
      if (!response.writableEnded) upstreamRequest.destroy();
    });
    request.pipe(upstreamRequest);
  }

  async function fetchUpstream(
    path: string,
    init: {
      method?: string;
      headers?: Record<string, string>;
      body?: string;
    } = {},
  ) {
    const target = new URL(path, upstream);
    target.protocol = upstream.protocol;
    target.host = upstream.host;
    return fetch(target, {
      method: init.method ?? 'GET',
      headers: { accept: 'application/json', ...(init.headers ?? {}) },
      ...(init.body !== undefined ? { body: init.body } : {}),
      signal: AbortSignal.timeout(proxyTimeoutMs),
    });
  }

  async function fetchItem(linkId: string): Promise<{
    status: number;
    item: PublicItem | null;
  }> {
    const response = await fetchUpstream(
      `/v1/public/items/${encodeURIComponent(linkId)}`,
    );
    if (response.status === 404) return { status: 404, item: null };
    if (!response.ok) return { status: response.status, item: null };
    const body = (await response.json()) as PublicItem;
    return { status: 200, item: body };
  }

  function sendItemState(
    response: ServerResponse,
    item: PublicItem | null,
    linkId: string,
    options: Parameters<typeof renderBuyPage>[2],
    headOnly: boolean,
    forceStatus?: number,
  ): boolean {
    if (!item) {
      sendHtml(response, 404, renderUnknownOfferPage(), headOnly);
      return true;
    }
    if (item.project.status !== 'live') {
      sendHtml(
        response,
        404,
        renderProjectNotAvailablePage(
          item.seller_name,
          item.project.theme,
          item.project.accent,
        ),
        headOnly,
      );
      return true;
    }
    if (item.offer_state !== 'published') {
      sendHtml(response, 404, renderRemovedOfferPage(item), headOnly);
      return true;
    }
    sendHtml(
      response,
      forceStatus ?? 200,
      renderBuyPage(item, linkId, options),
      headOnly,
    );
    return true;
  }

  async function handleProjectPage(
    response: ServerResponse,
    publicId: string,
    headOnly: boolean,
  ) {
    const upstreamResponse = await fetchUpstream(
      `/v1/public/projects/${encodeURIComponent(publicId)}`,
    );
    if (upstreamResponse.status === 404) {
      sendHtml(response, 404, renderProjectNotAvailablePage(), headOnly);
      return;
    }
    if (!upstreamResponse.ok) {
      sendText(response, 502, 'The service is not reachable.');
      return;
    }
    const project = (await upstreamResponse.json()) as PublicProject;
    sendHtml(response, 200, renderProjectPage(project), headOnly);
  }

  async function handleBuyGet(
    response: ServerResponse,
    linkId: string,
    headOnly: boolean,
  ) {
    const { status, item } = await fetchItem(linkId);
    if (status !== 200 && status !== 404) {
      sendText(response, 502, 'The service is not reachable.');
      return;
    }
    sendItemState(
      response,
      item,
      linkId,
      { idempotencyKey: randomUUID() },
      headOnly,
    );
  }

  function isBuyableItem(item: PublicItem | null): item is PublicItem {
    return (
      item !== null &&
      item.project.status === 'live' &&
      item.offer_state === 'published' &&
      item.purchasable
    );
  }

  async function readBuyForm(request: IncomingMessage) {
    try {
      return await readBody(request);
    } catch {
      return null;
    }
  }

  function parseBuyForm(raw: string) {
    const fields = new URLSearchParams(raw);
    const email = (fields.get('email') ?? '').trim();
    const suppliedKey = fields.get('idempotency_key') ?? '';
    const idempotencyKey = uuidPattern.test(suppliedKey)
      ? suppliedKey
      : randomUUID();
    const retry = fields.get('retry') === '1';
    return { email, idempotencyKey, retry };
  }

  function checkoutHeaders(request: IncomingMessage): Record<string, string> {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
    };
    const cookie = headerText(request.headers, 'cookie');
    if (cookie) headers.cookie = cookie;
    headers['x-forwarded-proto'] = forwardedProto(request, request.socket);
    const host = headerText(request.headers, 'host');
    if (host) headers['x-forwarded-host'] = host;
    return headers;
  }

  async function checkoutErrorMessage(
    upstreamResponse: Awaited<ReturnType<typeof fetchUpstream>>,
  ): Promise<string> {
    try {
      const body = (await upstreamResponse.json()) as { message?: unknown };
      if (typeof body.message === 'string' && body.message.trim())
        return body.message.trim();
    } catch {
      // Keep the plain fallback message.
    }
    return 'Try again.';
  }

  async function redirectToCheckout(
    response: ServerResponse,
    upstreamResponse: Awaited<ReturnType<typeof fetchUpstream>>,
  ) {
    let checkoutUrl: unknown;
    try {
      checkoutUrl = (
        (await upstreamResponse.json()) as { checkout_url?: unknown }
      ).checkout_url;
    } catch {
      checkoutUrl = null;
    }
    if (typeof checkoutUrl !== 'string' || !checkoutUrl.trim()) {
      sendText(response, 502, 'The service is not reachable.');
      return;
    }
    const redirectHeaders: Record<string, string | string[]> = {
      location: checkoutUrl,
      'cache-control': 'no-store',
    };
    const setCookies = upstreamResponse.headers.getSetCookie();
    if (setCookies.length > 0) redirectHeaders['set-cookie'] = setCookies;
    response.writeHead(303, redirectHeaders);
    response.end();
  }

  async function renderCheckoutFailure(
    response: ServerResponse,
    linkId: string,
    form: { email: string; idempotencyKey: string },
    upstreamResponse: Awaited<ReturnType<typeof fetchUpstream>>,
  ) {
    const message = await checkoutErrorMessage(upstreamResponse);
    const latest = await fetchItem(linkId);
    if (!isBuyableItem(latest.item)) {
      sendItemState(
        response,
        latest.item,
        linkId,
        { idempotencyKey: form.idempotencyKey },
        false,
      );
      return;
    }
    const status = upstreamResponse.status;
    sendItemState(
      response,
      latest.item,
      linkId,
      {
        idempotencyKey: form.idempotencyKey,
        email: form.email,
        notice: message,
      },
      false,
      status >= 400 && status < 500 ? status : 502,
    );
  }

  async function startCheckout(
    request: IncomingMessage,
    response: ServerResponse,
    linkId: string,
    form: { email: string; idempotencyKey: string },
  ) {
    const upstreamResponse = await fetchUpstream('/v1/public/checkouts', {
      method: 'POST',
      headers: checkoutHeaders(request),
      body: JSON.stringify({
        sellable_item_link_id: linkId,
        idempotency_key: form.idempotencyKey,
        ...(form.email !== '' ? { recovery_email: form.email } : {}),
      }),
    });
    if (upstreamResponse.ok) {
      await redirectToCheckout(response, upstreamResponse);
      return;
    }
    await renderCheckoutFailure(response, linkId, form, upstreamResponse);
  }

  async function handleBuyPost(
    request: IncomingMessage,
    response: ServerResponse,
    linkId: string,
  ) {
    const raw = await readBuyForm(request);
    if (raw === null) {
      sendText(response, 400, 'Bad request');
      return;
    }
    const form = parseBuyForm(raw);
    const { status, item } = await fetchItem(linkId);
    if (status !== 200 && status !== 404) {
      sendText(response, 502, 'The service is not reachable.');
      return;
    }
    if (form.retry) {
      sendItemState(
        response,
        item,
        linkId,
        {
          idempotencyKey: form.idempotencyKey,
          ...(form.email !== '' ? { email: form.email } : {}),
        },
        false,
      );
      return;
    }
    if (!isBuyableItem(item)) {
      sendItemState(
        response,
        item,
        linkId,
        { idempotencyKey: form.idempotencyKey },
        false,
      );
      return;
    }
    if (form.email !== '' && !isValidEmail(form.email)) {
      sendItemState(
        response,
        item,
        linkId,
        {
          idempotencyKey: form.idempotencyKey,
          email: form.email,
          emailError: true,
        },
        false,
        400,
      );
      return;
    }
    await startCheckout(request, response, linkId, form);
  }

  async function handleStorefront(
    request: IncomingMessage,
    response: ServerResponse,
    pathname: string,
  ) {
    const headOnly = request.method === 'HEAD';
    if (pathname.startsWith('/p/')) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        sendText(response, 405, 'Method not allowed', { allow: 'GET, HEAD' });
        return;
      }
      const rest = pathname.slice('/p/'.length);
      if (!rest || rest.includes('/')) {
        sendHtml(response, 404, renderProjectNotAvailablePage(), headOnly);
        return;
      }
      await handleProjectPage(response, rest, headOnly);
      return;
    }
    const rest = pathname.slice('/buy/'.length);
    if (request.method === 'POST') {
      await handleBuyPost(request, response, rest);
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      sendText(response, 405, 'Method not allowed', {
        allow: 'GET, HEAD, POST',
      });
      return;
    }
    await handleBuyGet(response, rest, headOnly);
  }

  function serveFile(
    request: IncomingMessage,
    response: ServerResponse,
    file: string,
    pathname: string,
  ) {
    const extension = extensionOf(file);
    const hashedAsset = pathname.startsWith('/assets/');
    let body: Buffer;
    try {
      // readFileSync also reads Bun's embedded assets in a compiled binary;
      // createReadStream fails on those paths.
      body = readFileSync(file);
    } catch {
      sendText(response, 404, 'Not found');
      return;
    }
    response.writeHead(200, {
      'content-type': contentTypes[extension] ?? 'application/octet-stream',
      'content-length': body.length,
      'cache-control': hashedAsset
        ? 'public, max-age=31536000, immutable'
        : 'no-store',
      'x-content-type-options': 'nosniff',
    });
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    response.end(body);
  }

  function serveStatic(
    request: IncomingMessage,
    response: ServerResponse,
    pathname: string,
  ) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      sendText(response, 405, 'Method not allowed', { allow: 'GET, HEAD' });
      return;
    }
    if (pathname === '/' || pathname === '/index.html') {
      serveFile(request, response, resolve(clientDir, 'index.html'), pathname);
      return;
    }
    const relative = pathname.replace(/^\/+/, '');
    const candidate = resolve(clientDir, relative);
    if (
      candidate !== clientDir &&
      !candidate.startsWith(`${clientDir}${sep}`)
    ) {
      sendText(response, 404, 'Not found');
      return;
    }
    if (isStaticPath(candidate)) {
      serveFile(request, response, candidate, pathname);
      return;
    }
    if (isBuyerPath(pathname) || extensionOf(pathname) === '') {
      serveFile(request, response, resolve(clientDir, 'index.html'), '/');
      return;
    }
    sendText(response, 404, 'Not found');
  }

  const server = createHttpServer((request, response) => {
    const rawUrl = request.url ?? '/';
    const pathname = safePathname(rawUrl);
    if (pathname === null) {
      sendText(response, 400, 'Bad request');
      return;
    }

    if (
      pathname === '/healthz' ||
      pathname === '/readyz' ||
      pathname === '/version'
    ) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        sendText(response, 405, 'Method not allowed', {
          allow: 'GET, HEAD',
        });
        return;
      }
      if (pathname === '/healthz') {
        writeJson(response, 200, { status: 'ok' });
        return;
      }
      if (pathname === '/readyz') {
        writeJson(response, 200, { status: 'ok' });
        return;
      }
      writeJson(response, 200, { version, commit });
      return;
    }

    if (pathname.startsWith('/p/') || pathname.startsWith('/buy/')) {
      void handleStorefront(request, response, pathname).catch(
        (error: unknown) => {
          log({
            event: 'buyer.storefront.failed',
            level: 'error',
            cause: error instanceof Error ? error.message : String(error),
            msg: 'storefront request failed',
          });
          if (!response.headersSent)
            sendText(response, 502, 'The service is not reachable.');
          else response.destroy();
        },
      );
      return;
    }

    if (proxyTarget(request, rawUrl, pathname)) {
      proxy(request, response, rawUrl);
      return;
    }

    if (pathname === '/v1' || pathname.startsWith('/v1/')) {
      sendText(response, 404, 'Not found');
      return;
    }

    serveStatic(request, response, pathname);
  });

  return {
    server,
    listen(port = 3002, host = '0.0.0.0') {
      return new Promise((resolveListen, reject) => {
        const onError = (error: Error) => {
          server.off('listening', onListening);
          reject(error);
        };
        const onListening = () => {
          server.off('error', onError);
          const address = server.address();
          const actualPort =
            address && typeof address === 'object' ? address.port : port;
          resolveListen({
            url: `http://${host}:${actualPort}`,
            port: actualPort,
          });
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, host);
      });
    },
    close() {
      return new Promise((resolveClose, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolveClose();
        });
      });
    },
  };
}
