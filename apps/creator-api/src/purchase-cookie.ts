/**
 * The `fm_purchase` cookie holds a short list of purchase handles, newest
 * first. It never holds an access secret or key: the server looks every
 * purchase up from the handle.
 */
export const purchaseCookieName = 'fm_purchase';
export const purchaseCookiePath = '/v1/public';
export const legacyPurchaseCookiePath = '/v1/public/purchase';
export const purchaseCookieMaxAgeSeconds = 30 * 24 * 60 * 60;
export const purchaseHandleLimit = 5;

export type ParsedPurchaseCookie = {
  /** True for the list format; false for a pre-list single handle. */
  list: boolean;
  handles: string[];
};

export function parsePurchaseCookie(value: string): ParsedPurchaseCookie {
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) {
      return {
        list: true,
        handles: parsed.filter(
          (item): item is string => typeof item === 'string' && item !== '',
        ),
      };
    }
    return { list: false, handles: [] };
  } catch {
    return { list: false, handles: value ? [value] : [] };
  }
}

/** Merge every `fm_purchase` cookie value into one newest-first list. */
export function purchaseHandlesFromValues(values: readonly string[]): string[] {
  const lists: string[] = [];
  const legacy: string[] = [];
  for (const value of values) {
    const parsed = parsePurchaseCookie(value);
    if (parsed.list) lists.push(...parsed.handles);
    else legacy.push(...parsed.handles);
  }
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const handle of [...lists, ...legacy]) {
    if (!handle || seen.has(handle)) continue;
    seen.add(handle);
    merged.push(handle);
    if (merged.length >= purchaseHandleLimit) break;
  }
  return merged;
}

export function addPurchaseHandle(
  existing: readonly string[],
  handle: string,
): string[] {
  const seen = new Set<string>();
  const next: string[] = [];
  for (const candidate of [handle, ...existing]) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    next.push(candidate);
    if (next.length >= purchaseHandleLimit) break;
  }
  return next;
}

export function encodePurchaseHandles(handles: readonly string[]): string {
  return JSON.stringify(handles);
}
