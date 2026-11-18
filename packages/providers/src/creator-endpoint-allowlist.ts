/**
 * Exact origins for which the Creator API may call a non-HTTPS creator endpoint
 * at a loopback or private address.
 *
 * The unsafe-address guard is on by default: an empty allowlist refuses every
 * non-HTTPS endpoint and every loopback, private and link-local destination.
 * The allowlist exists for local development only, and startup refuses it in
 * production.
 */
export type CreatorEndpointAllowlist = {
  readonly origins: readonly string[];
  allows(origin: string): boolean;
};

export const noCreatorEndpoints: CreatorEndpointAllowlist = {
  origins: [],
  allows: () => false,
};

export function parseCreatorEndpointAllowlist(
  value: string | undefined,
  options: { production?: boolean } = {},
): CreatorEndpointAllowlist {
  const origins: string[] = [];
  for (const entry of (value ?? '').split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    if (options.production)
      throw new Error('CREATOR_ENDPOINT_ALLOWLIST must be unset in production');
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw new Error(
        `CREATOR_ENDPOINT_ALLOWLIST entry "${trimmed}" must be an http(s) origin`,
      );
    }
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/'
    )
      throw new Error(
        `CREATOR_ENDPOINT_ALLOWLIST entry "${trimmed}" must be an http(s) origin`,
      );
    if (!origins.includes(url.origin)) origins.push(url.origin);
  }
  return { origins, allows: (origin) => origins.includes(origin) };
}

/**
 * The one rule a stored creator endpoint must satisfy: no embedded credentials
 * and HTTPS, except for an origin the development allowlist names. The
 * unsafe-address guard is separate: it runs on every call to the endpoint, so a
 * host that later resolves to a private address is still refused.
 */
export function isAllowedCreatorEndpoint(
  endpoint: URL,
  allowlist: CreatorEndpointAllowlist,
): boolean {
  return (
    !endpoint.username &&
    !endpoint.password &&
    (endpoint.protocol === 'https:' || allowlist.allows(endpoint.origin))
  );
}
