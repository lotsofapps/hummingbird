import {
  isProxyTarget,
  jsonResponse,
  proxyRequest,
  textResponse,
} from '../src/proxy';

export type PagesEnv = {
  CREATOR_API_UPSTREAM?: string;
  HB_VERSION?: string;
  HB_COMMIT?: string;
};

export type PagesContext = {
  request: Request;
  env: PagesEnv;
  next: () => Promise<Response>;
};

function healthResponse(
  request: Request,
  pathname: string,
  env: PagesEnv,
): Response {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return textResponse(405, 'Method not allowed', { allow: 'GET, HEAD' });
  }
  if (pathname === '/healthz' || pathname === '/readyz') {
    return jsonResponse(200, { status: 'ok' });
  }
  return jsonResponse(200, {
    version: env.HB_VERSION ?? null,
    commit: env.HB_COMMIT ?? null,
  });
}

/** Cloudflare Pages Function: health, same-origin API proxy, then static. */
export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);
  const pathname = url.pathname;

  if (
    pathname === '/healthz' ||
    pathname === '/readyz' ||
    pathname === '/version'
  ) {
    return healthResponse(request, pathname, env);
  }
  if (isProxyTarget(request, pathname)) {
    return proxyRequest(request, url, { upstream: env.CREATOR_API_UPSTREAM });
  }
  if (pathname === '/v1' || pathname.startsWith('/v1/')) {
    return textResponse(404, 'Not found');
  }
  return context.next();
}
