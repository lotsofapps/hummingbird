export const platformOrigins = {
  development: 'http://127.0.0.1:8080',
  staging: 'https://flea-market-creator-api-sg.onrender.com',
} as const;

export type PlatformTarget = keyof typeof platformOrigins;

export type PlatformSendOptions = {
  /**
   * The platform that receives the request. Unset, development and test (and an
   * unset NODE_ENV) mean the local platform. Production has no default: a
   * production caller must name its target, so a request cannot reach staging by
   * accident.
   */
  target?: PlatformTarget;
  /** The path on the platform, starting with `/`. */
  path: string;
  body: string;
  headers: Record<string, string>;
  fetch?: typeof fetch;
  signal?: AbortSignal;
};

function resolveTarget(target: PlatformTarget | undefined): PlatformTarget {
  if (target) return target;
  if (process.env.NODE_ENV === 'production')
    throw new Error(
      'creator-sdk: NODE_ENV=production needs an explicit platform target',
    );
  return 'development';
}

export async function postToPlatform({
  target,
  path,
  body,
  headers,
  fetch: send = globalThis.fetch,
  signal,
}: PlatformSendOptions): Promise<Response> {
  const origin = platformOrigins[resolveTarget(target)];
  if (!path.startsWith('/'))
    throw new Error('creator-sdk: path must start with "/"');

  return send(`${origin}${path}`, {
    method: 'POST',
    headers,
    body,
    ...(signal ? { signal } : {}),
  });
}
