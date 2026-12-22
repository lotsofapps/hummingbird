import { createReadStream, existsSync, statSync } from 'node:fs';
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

const defaultClientDir = fileURLToPath(new URL('../client', import.meta.url));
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
  const clientDir = resolve(options.clientDir ?? defaultClientDir);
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

  function serveFile(
    request: IncomingMessage,
    response: ServerResponse,
    file: string,
    pathname: string,
  ) {
    let stats;
    try {
      stats = statSync(file);
    } catch {
      sendText(response, 404, 'Not found');
      return;
    }
    const extension = extensionOf(file);
    const hashedAsset = pathname.startsWith('/assets/');
    const headers: Record<string, string | number> = {
      'content-type': contentTypes[extension] ?? 'application/octet-stream',
      'content-length': stats.size,
      'cache-control': hashedAsset
        ? 'public, max-age=31536000, immutable'
        : 'no-store',
      'x-content-type-options': 'nosniff',
    };
    response.writeHead(200, headers);
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    const stream = createReadStream(file);
    stream.on('error', () => response.destroy());
    stream.pipe(response);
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
