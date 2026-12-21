const maxServiceMessageLength = 240;

function codePoint(value: number): string {
  try {
    return String.fromCodePoint(value);
  } catch {
    return ' ';
  }
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, value: string) => codePoint(Number(value)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, value: string) =>
      codePoint(Number.parseInt(value, 16)),
    );
}

function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<!doctype[^>]*>/gi, ' ')
      .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, ' ')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/?[a-z][^>]*>/gi, ' '),
  );
}

function stripQueryValues(text: string): string {
  return text
    .replace(/\b(?:https?:\/\/|www\.)[^\s"'<>]+/gi, (match) => {
      const hash = match.indexOf('#');
      const withoutHash = hash === -1 ? match : match.slice(0, hash);
      const query = withoutHash.indexOf('?');
      return query === -1 ? withoutHash : withoutHash.slice(0, query);
    })
    .replace(/(\/[^\s"'<>?]*)\?[^\s"'<>]*/g, '$1')
    .replace(/\?[A-Za-z0-9_.~-]+=[^\s"'<>]*/g, '?[redacted]');
}

function redactSecrets(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) {
    const value = secret.trim();
    if (value.length < 4) continue;
    out = out.split(value).join('[redacted]');
    const encoded = encodeURIComponent(value);
    if (encoded !== value) out = out.split(encoded).join('[redacted]');
  }
  return out
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\bBasic\s+[A-Za-z0-9+/=]+/gi, 'Basic [redacted]')
    .replace(
      /(authorization\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      '$1[redacted]',
    )
    .replace(
      /(["']?[A-Za-z0-9_-]*(?:secret|token|password|passwd|api[_-]?key|credential|authorization)[A-Za-z0-9_-]*["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/gi,
      '$1[redacted]',
    )
    .replace(/\bhb_[A-Za-z0-9_-]{8,}\b/g, '[redacted]');
}

/** Clean a service message so it is short and safe to show in the console. */
export function sanitizeServiceMessage(
  text: string,
  secrets: readonly string[] = [],
): string | undefined {
  const cleaned = redactSecrets(stripQueryValues(htmlToText(text)), secrets)
    .split('')
    .map((ch) => {
      const code = ch.charCodeAt(0);
      return code < 32 || code === 127 ? ' ' : ch;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  if (cleaned.length <= maxServiceMessageLength) return cleaned;
  return `${cleaned.slice(0, maxServiceMessageLength - 1).trimEnd()}…`;
}

const messageKeys = [
  'error',
  'error_description',
  'message',
  'detail',
  'reason',
  'title',
] as const;

function pickMessage(value: unknown, depth: number): string | undefined {
  if (depth > 3) return undefined;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = pickMessage(item, depth + 1);
      if (found) return found;
    }
    return undefined;
  }
  if (!value || typeof value !== 'object') return undefined;
  for (const key of messageKeys) {
    if (key in value) {
      const found = pickMessage(
        (value as Record<string, unknown>)[key],
        depth + 1,
      );
      if (found) return found;
    }
  }
  return undefined;
}

/** Read a readable message field from a JSON response body. */
export function bodyServiceMessage(
  body: unknown,
  secrets: readonly string[] = [],
): string | undefined {
  const message = pickMessage(body, 0);
  return message ? sanitizeServiceMessage(message, secrets) : undefined;
}

/** Read a readable message from a bounded raw response body. */
export function extractServiceMessage(
  raw: string,
  secrets: readonly string[] = [],
): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return bodyServiceMessage(parsed, secrets);
    } catch {
      // Not JSON after all; fall through to text.
    }
  }
  return sanitizeServiceMessage(trimmed, secrets);
}
