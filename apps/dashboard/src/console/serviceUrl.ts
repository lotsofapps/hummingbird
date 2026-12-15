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
