/**
 * The deployment contract the Creator API states to its edge.
 *
 * Production is reached through a TLS-terminating proxy or tunnel. Only the
 * proxies named in `TRUST_PROXY` may set `X-Forwarded-For` and
 * `X-Forwarded-Proto`: those headers choose `request.ip`, which the claim
 * redemption, purchase recovery and the per-address rate limit use, and
 * `request.protocol`, which sets the purchase cookie's `Secure` flag.
 *
 * `TRUST_PROXY=true` is refused because it would trust every client-supplied
 * value. Production must state the contract: unset is refused, and `none` is
 * the explicit way to say no proxy terminates TLS.
 */
export type TrustProxy = boolean | string[];

/** Counter for a forwarded header that arrived with no trusted proxy. */
export const forwardedForIgnoredMetric =
  'hummingbird_forwarded_for_ignored_total';

export function parseTrustProxy(
  value: string | undefined,
  options: { production?: boolean } = {},
): TrustProxy {
  const trimmed = (value ?? '').trim();
  if (trimmed === 'true')
    throw new Error(
      'TRUST_PROXY=true trusts every client-supplied X-Forwarded-For; set the proxy address list instead',
    );
  if (!trimmed) {
    if (options.production)
      throw new Error(
        'TRUST_PROXY must be set in production; use TRUST_PROXY=none when no proxy terminates TLS',
      );
    return false;
  }
  if (trimmed === 'false' || trimmed === 'none') return false;
  return trimmed
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}
