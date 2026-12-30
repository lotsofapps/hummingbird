import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isProxyTarget, proxyRequest } from '../proxy.js';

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
  /** Build identity answered by GET /version. */
  version?: string | null;
  commit?: string | null;
  /** Creator API origin that public buyer routes proxy to. */
  creatorApiUpstream?: string | undefined;
  /** Upstream timeout in milliseconds for proxied requests. */
  upstreamTimeoutMs?: number | undefined;
  log?: (line: Record<string, unknown>) => void;
};

export type BuyerServer = {
  listen(port?: number, host?: string): Promise<{ url: string; port: number }>;
  close(): Promise<void>;
  server: Server;
};

function isStaticPath(pathname: string): boolean {
  return existsSync(pathname) && statSync(pathname).isFile();
}

function isBuyerPath(pathname: string): boolean {
  return (
    pathname === '/' ||
    pathname === '/p' ||
    pathname.startsWith('/p/') ||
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

function requestOrigin(request: IncomingMessage): string {
  const socket = request.socket as IncomingMessage['socket'] & {
    encrypted?: boolean;
  };
  const protocol = socket.encrypted === true ? 'https' : 'http';
  const host = request.headers.host ?? 'localhost';
  return `${protocol}://${host}`;
}

function incomingHeaders(request: IncomingMessage): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else {
      headers.append(name, value);
    }
  }
  return headers;
}

function readRequestBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

async function toWebRequest(
  request: IncomingMessage,
  url: URL,
): Promise<Request> {
  const method = request.method ?? 'GET';
  const headers = incomingHeaders(request);
  if (method === 'GET' || method === 'HEAD') {
    return new Request(url, { method, headers });
  }
  return new Request(url, {
    method,
    headers,
    body: new Uint8Array(await readRequestBody(request)),
  });
}

async function writeProxyResponse(
  request: IncomingMessage,
  response: ServerResponse,
  result: Response,
) {
  const headers: Record<string, string | string[]> = {};
  for (const [name, value] of result.headers) {
    if (name.toLowerCase() === 'set-cookie') continue;
    headers[name] = value;
  }
  const cookies = result.headers.getSetCookie();
  if (cookies.length > 0) headers['set-cookie'] = cookies;
  if (result.statusText) {
    response.writeHead(result.status, result.statusText, headers);
  } else {
    response.writeHead(result.status, headers);
  }
  if (
    !result.body ||
    request.method === 'HEAD' ||
    result.status === 204 ||
    result.status === 304
  ) {
    response.end();
    return;
  }
  const reader = result.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      response.write(value);
    }
  } finally {
    reader.releaseLock();
  }
  response.end();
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

/** Serves the static buyer build for local previews and legacy containers. */
export function createBuyerServer(
  options: BuyerServerOptions = {},
): BuyerServer {
  const clientDir = resolve(options.clientDir ?? defaultClientDirectory());
  const version = options.version ?? null;
  const commit = options.commit ?? null;
  const creatorApiUpstream = options.creatorApiUpstream;
  const upstreamTimeoutMs = options.upstreamTimeoutMs;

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
      if (pathname === '/version') {
        writeJson(response, 200, { version, commit });
        return;
      }
      writeJson(response, 200, { status: 'ok' });
      return;
    }
    const url = new URL(rawUrl, requestOrigin(request));
    if (isProxyTarget(request, url.pathname)) {
      void (async () => {
        try {
          const webRequest = await toWebRequest(request, url);
          const result = await proxyRequest(webRequest, url, {
            upstream: creatorApiUpstream,
            timeoutMs: upstreamTimeoutMs,
          });
          await writeProxyResponse(request, response, result);
        } catch {
          if (!response.headersSent) {
            writeJson(
              response,
              502,
              {
                code: 'upstream_unavailable',
                message: 'The service is not reachable.',
              },
              { 'x-content-type-options': 'nosniff' },
            );
          } else {
            response.destroy();
          }
        }
      })();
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
