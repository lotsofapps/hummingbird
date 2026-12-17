/**
 * Project services are stored as a path on the project's Creator endpoint
 * origin. The path is validated and normalized once so storage, uniqueness and
 * URL resolution agree everywhere.
 */
export type NormalizedServicePath = {
  /** The trimmed path as the creator supplied it. */
  path: string;
  /** Dot segments collapsed, trailing slash removed, query string kept. */
  normalizedPath: string;
};

export class ServicePathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServicePathError';
  }
}

export function normalizeServicePath(value: string): NormalizedServicePath {
  const path = value.trim();
  if (!path) throw new ServicePathError('service path is required');
  if (path.length > 2000)
    throw new ServicePathError('service path must be at most 2000 characters');
  if (!path.startsWith('/'))
    throw new ServicePathError('service path must start with /');
  if (path.startsWith('//'))
    throw new ServicePathError('service path must not include a host');
  if (/[\s#\\]/.test(path))
    throw new ServicePathError(
      'service path must not contain whitespace, a fragment or a backslash',
    );
  for (const char of path) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f)
      throw new ServicePathError('service path contains a control character');
  }
  let resolved: URL;
  try {
    resolved = new URL(path, 'https://creator.example');
  } catch {
    throw new ServicePathError('service path is not a valid URL path');
  }
  if (
    resolved.origin !== 'https://creator.example' ||
    resolved.username !== '' ||
    resolved.password !== '' ||
    resolved.hash !== ''
  )
    throw new ServicePathError('service path must stay on the creator origin');
  let pathname = resolved.pathname;
  if (pathname.length > 1) {
    pathname = pathname.replace(/\/+$/, '');
    if (!pathname) pathname = '/';
  }
  return { path, normalizedPath: `${pathname}${resolved.search}` };
}

export function isValidServicePath(value: string): boolean {
  try {
    normalizeServicePath(value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve a stored normalized path against the project's current Creator
 * endpoint origin. A missing or invalid endpoint yields no URL.
 */
export function resolveServiceUrl(
  endpointUrl: string | null | undefined,
  normalizedPath: string | null | undefined,
): string | null {
  if (!endpointUrl || !normalizedPath || !isValidServicePath(normalizedPath))
    return null;
  let endpoint: URL;
  try {
    endpoint = new URL(endpointUrl);
  } catch {
    return null;
  }
  if (
    (endpoint.protocol !== 'https:' && endpoint.protocol !== 'http:') ||
    endpoint.username !== '' ||
    endpoint.password !== ''
  )
    return null;
  try {
    const resolved = new URL(normalizedPath, endpoint.origin);
    if (
      resolved.origin !== endpoint.origin ||
      resolved.username !== '' ||
      resolved.password !== '' ||
      resolved.hash !== ''
    )
      return null;
    const url = resolved.toString();
    return url.length <= 2000 ? url : null;
  } catch {
    return null;
  }
}
