export type CookieAttributes = {
  path: string;
  maxAgeSeconds: number;
  sameSite?: 'Lax' | 'None';
  secure?: boolean;
};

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
