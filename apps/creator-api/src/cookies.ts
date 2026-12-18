export type CookieAttributes = {
  path: string;
  maxAgeSeconds: number;
  sameSite?: 'Lax' | 'None';
  secure?: boolean;
};

/**
 * Temporary compatibility for the `fm_*` to `hb_*` cookie rename.
 *
 * Sign-in sets only the new session names. A session or pending sign-in created
 * before the rename still carries the old name, so for one release every read
 * falls back to it and every clear covers both. The purchase cookie keeps its
 * legacy name here too: reads merge both names, a set writes only the new name,
 * and a valid legacy handle moves to the new name while the old cookie is
 * cleared. The dashboard notice tells a signed-in creator that the cutover will
 * ask for a sign-in once. Remove the session entries and the `SignInNotice`
 * component in the release after the rename deploys; the purchase entry can be
 * removed after existing 30-day cookies expire. The cutover is recorded in
 * `docs/operations.md`.
 */
const legacyCookieNames: Readonly<Record<string, string>> = {
  hb_session: 'fm_session',
  hb_oidc: 'fm_oidc',
  hb_github: 'fm_github',
  hb_purchase: 'fm_purchase',
};

/** The legacy name of a cookie, or null when it has none. */
export function legacyCookieName(name: string): string | null {
  return legacyCookieNames[name] ?? null;
}

/** The current name and any temporary legacy name a read or clear must cover. */
export function cookieNames(name: string): readonly string[] {
  const legacy = legacyCookieNames[name];
  return legacy ? [name, legacy] : [name];
}

/** Read the current cookie name, then the temporary legacy one. */
export function readCookieCompat(
  header: string | undefined,
  name: string,
): string | null {
  for (const candidate of cookieNames(name)) {
    const value = readCookie(header, candidate);
    if (value !== null) return value;
  }
  return null;
}

export function readCookie(
  header: string | undefined,
  name: string,
): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

/** Read every value for a cookie name, in header order. */
export function readCookies(
  header: string | undefined,
  name: string,
): string[] {
  if (!header) return [];
  const values: string[] = [];
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    try {
      values.push(decodeURIComponent(part.slice(separator + 1).trim()));
    } catch {
      // A malformed value cannot name a purchase.
    }
  }
  return values;
}

export function serializeCookie(
  name: string,
  value: string,
  { path, maxAgeSeconds, sameSite = 'Lax', secure = true }: CookieAttributes,
): string {
  return [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${path}`,
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
    `SameSite=${sameSite}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

export function clearCookie(
  name: string,
  path: string,
  {
    sameSite = 'Lax',
    secure = true,
  }: Pick<CookieAttributes, 'sameSite' | 'secure'> = {},
): string {
  return [
    `${name}=`,
    `Path=${path}`,
    'Max-Age=0',
    'HttpOnly',
    `SameSite=${sameSite}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}
