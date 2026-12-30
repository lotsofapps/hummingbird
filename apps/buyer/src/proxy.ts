const defaultTimeoutMs = 30_000;

const hopByHop = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
]);

export type ProxyOptions = {
  upstream?: string | undefined;
  timeoutMs?: number | undefined;
};

export function jsonResponse(
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extraHeaders,
    },
  });
}

export function textResponse(
  status: number,
  body: string,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function parseUpstream(raw: string | undefined): URL | null {
  const value = raw?.trim() ?? '';
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname) return null;
    return url;
  } catch {
    return null;
  }
}

function firstHeaderValue(value: string | undefined): string | undefined {
  const first = value?.split(',')[0]?.trim();
  if (!first) return undefined;
  return first;
}

export function isProxyTarget(
  request: { method?: string | undefined },
  pathname: string,
): boolean {
  if (pathname === '/v1/public' || pathname.startsWith('/v1/public/')) {
    return true;
  }
  return (
    request.method === 'POST' &&
    /^\/v1\/orders\/[^/]+\/paid-notice$/.test(pathname)
  );
}

function proxyHeaders(request: Request, url: URL): Headers {
  const headers = new Headers();
  for (const [name, value] of request.headers) {
    const lower = name.toLowerCase();
    if (hopByHop.has(lower)) continue;
    headers.append(name, value);
  }
  const suppliedProto = firstHeaderValue(
    request.headers.get('x-forwarded-proto') ?? undefined,
  );
  const proto =
    suppliedProto === 'https' || suppliedProto === 'http'
      ? suppliedProto
      : url.protocol.slice(0, -1);
  headers.set('x-forwarded-proto', proto);
  headers.set('x-forwarded-host', request.headers.get('host') ?? url.host);

  const priorFor = request.headers.get('x-forwarded-for') ?? undefined;
  const peer = request.headers.get('cf-connecting-ip') ?? undefined;
  const chain = [priorFor, peer].filter((part): part is string =>
    Boolean(part),
  );
  if (chain.length > 0) headers.set('x-forwarded-for', chain.join(', '));
  return headers;
}

function upstreamTarget(upstream: URL, requestUrl: URL): URL {
  const target = new URL(requestUrl.href);
  target.protocol = upstream.protocol;
  target.host = upstream.host;
  const basePath = upstream.pathname.replace(/\/+$/, '');
  target.pathname = `${basePath}${requestUrl.pathname}`;
  return target;
}

function responseHeaders(upstream: Response): Headers {
  const headers = new Headers();
  for (const [name, value] of upstream.headers) {
    const lower = name.toLowerCase();
    if (
      hopByHop.has(lower) ||
      lower === 'set-cookie' ||
      lower === 'content-encoding' ||
      lower === 'content-length'
    ) {
      continue;
    }
    headers.append(name, value);
  }
  for (const cookie of upstream.headers.getSetCookie()) {
    headers.append('set-cookie', cookie);
  }
  return headers;
}

export async function proxyRequest(
  request: Request,
  url: URL,
  options: ProxyOptions = {},
): Promise<Response> {
  const upstream = parseUpstream(options.upstream);
  if (!upstream) {
    return jsonResponse(502, {
      code: 'upstream_unavailable',
      message: 'The service is not reachable.',
    });
  }
  const init: RequestInit = {
    method: request.method,
    headers: proxyHeaders(request, url),
    redirect: 'manual',
    signal: AbortSignal.timeout(options.timeoutMs ?? defaultTimeoutMs),
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.arrayBuffer();
  }
  let response: Response;
  try {
    response = await fetch(upstreamTarget(upstream, url), init);
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      return jsonResponse(504, {
        code: 'upstream_timeout',
        message: 'The service did not answer in time.',
      });
    }
    return jsonResponse(502, {
      code: 'upstream_unavailable',
      message: 'The service is not reachable.',
    });
  }
  const body =
    response.status === 204 || response.status === 304 ? null : response.body;
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: responseHeaders(response),
  });
}
