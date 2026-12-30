import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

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
