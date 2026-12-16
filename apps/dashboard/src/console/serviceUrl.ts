/**
 * A buyer use link is `<service_url>?hb_use=<secret>`, or `&hb_use=`. The console checks the
 * base before it sends it so the creator sees why it is refused.
 */
export function serviceUrlProblem(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Enter the Service URL.';
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return 'Service URL must be a full https:// address.';
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    trimmed.includes('#')
  )
    return 'Service URL must use HTTPS, with no credentials and no # fragment.';
  return null;
}

/** The fixed Creator endpoint origin that project service paths join onto. */
export function serviceOrigin(
  endpointUrl: string | null | undefined,
): string | null {
  if (!endpointUrl?.trim()) return null;
  try {
    const url = new URL(endpointUrl.trim());
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** A project service path must stay on the Creator endpoint origin. */
export function servicePathProblem(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Enter the Path.';
  if (!trimmed.startsWith('/')) return 'Path must start with /.';
  if (trimmed.startsWith('//')) return 'Path must not include a host.';
  if (/[\s\\]/.test(trimmed))
    return 'Path must not contain spaces or backslashes.';
  if (trimmed.includes('#')) return 'Path must not include a # fragment.';
  try {
    const base = new URL('https://creator.example');
    const resolved = new URL(trimmed, base);
    if (
      resolved.origin !== base.origin ||
      resolved.username ||
      resolved.password ||
      resolved.hash
    )
      return 'Path must stay on the Creator endpoint domain.';
  } catch {
    return 'Path must be a valid URL path.';
  }
  return null;
}

/** The composed absolute URL shown as a preview and sent to the API. */
export function composeServiceUrl(
  endpointUrl: string | null | undefined,
  path: string,
): string | null {
  const origin = serviceOrigin(endpointUrl);
  if (!origin || servicePathProblem(path)) return null;
  try {
    return new URL(path.trim(), origin).toString();
  } catch {
    return null;
  }
}

/** The editable path part of an existing stored service URL. */
export function servicePathFromUrl(value: string): string {
  try {
    const url = new URL(value);
    return `${url.pathname}${url.search}`;
  } catch {
    return '';
  }
}
