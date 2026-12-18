/**
 * The one stored form of a creator endpoint: its absolute URL with no trailing
 * slash on the path. Request paths join onto this value, so an endpoint saved
 * as `https://creator.example/` calls `https://creator.example/v1/availability`,
 * never a path with a doubled slash.
 */
export function normalizeCreatorEndpoint(endpoint: URL): string {
  const pathname = endpoint.pathname.endsWith('/')
    ? endpoint.pathname.slice(0, -1)
    : endpoint.pathname;
  return `${endpoint.origin}${pathname}${endpoint.search}${endpoint.hash}`;
}

/** The stored form of a raw endpoint value, or null when it does not parse. */
export function parseCreatorEndpoint(value: string): string | null {
  try {
    return normalizeCreatorEndpoint(new URL(value));
  } catch {
    return null;
  }
}
