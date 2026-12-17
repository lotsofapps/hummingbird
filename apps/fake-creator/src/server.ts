import { randomUUID } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import {
  convertPaddleWebhook,
  signedPaddlePaidNotice,
  verifyPaddleWebhook,
} from './paddle.js';
import {
  holdUsage,
  platformOrigins,
  postPaidNotice,
  releaseUsage,
  settleUsage,
  UsageApiError,
} from './platform.js';
import type { PlatformTarget } from './platform.js';
import { createServiceLog } from '@hummingbird/observability';

// A stand-in for the two outbound dependencies the buyer path calls. One
// process carries three faces:
//
//   creator   POST /v1/metadata
//             POST /v1/reservations
//             POST /v1/reservations/confirm
//             The contract the real client expects, with the server key as the
//             bearer, idempotent reservations, and a fixed capacity and
//             reservation lifetime.
//   checkout  GET  /checkout       the fake Paddle page a creator-owned
//             POST /checkout/pay   connection hands the buyer to. Pay acts as
//                                  the creator: it receives the provider's
//                                  signed notice, verifies it with the
//                                  notification secret, converts it and tells
//                                  the platform the order is paid with the
//                                  server key.
//   fault     POST   /fake/fault   {mode, count} arms the next creator calls
//             DELETE /fake/fault   clears every armed fault
//             GET    /fake/report  what the fake actually saw
//   health    GET /health          200, no counters, always on
//
// The checkout face is opt-in: it answers 404 unless the process is given that
// connection's notification secret and the server key. The handoff's
// platform_base_url decides where the buyer returns and where the paid notice
// goes, but only when its origin is the chosen platform's origin or another one
// the process allowlists. The page never shows or logs either secret.
//
// The fault face is deterministic: one armed mode is consumed by the next
// matching creator call (metadata for bad-metadata, reservations for
// dup-reservation, any creator call for slow, 500 and 429). It is a test and
// development tool only and is never imported by a production entrypoint.
//
// Every /fake route requires the same Authorization: Bearer <server key> as the
// creator face, so a fake reachable through a public tunnel cannot be armed by
// a stranger. A wrong or missing bearer answers 401 and does not say whether a
// key is configured. When the server is created with faults disabled, every
// /fake route answers 404 exactly like an unknown route. The checkout face is
// opt-in the same way. The creator face and /health stay unconditional.

export const faultModes = [
  'slow',
  '500',
  'bad-metadata',
  'dup-reservation',
  '429',
] as const;

export type FaultMode = (typeof faultModes)[number];

// The use face holds a one-unit block for the buyer session. The page settles
// the units actually used; unused units return at settle or at the hold's
// expiry.
const useHoldUnits = 1;
const useHoldTtlSeconds = 300;

export type FakeCreatorItem = {
  name: string;
  description: string;
  image_url: string;
};

/**
 * The checkout face: the fake Paddle page a creator-owned connection hands the
 * buyer to. Pay receives the provider's signed transaction.completed notice,
 * verifies it, converts it, tells the platform the order is paid
 * with the server key, and sends the buyer back to the purchase page.
 */
export type FakeCheckoutOptions = {
  /** That connection's notification secret, used to verify the provider notice. */
  notificationSecret: string;
  /** The creator server key that proves the tenant to the platform. */
  serverKey: string;
  /**
   * The platform whose origin Pay trusts by default, and where the buyer
   * returns when the handoff names no allowed origin. Defaults to the local
   * platform; the entrypoint reads it from HUMMINGBIRD_PLATFORM.
   */
  platform?: PlatformTarget;
  /**
   * Extra origins the handoff's `platform_base_url` may name, beyond the
   * chosen platform's own origin. Nothing else is accepted.
   */
  allowedPlatformOrigins?: string[];
  /** Injectable for tests; defaults to the global fetch. */
  fetch?: typeof fetch;
};

/**
 * The use face: the creator's own service page a paid buyer opens from the
 * platform's use link. This process reads the `hb_use` query parameter on the
 * buyer request and verifies it with the Usage API; the code is never echoed.
 */
export type FakeUsageOptions = {
  /** The Usage API base URL, for example http://127.0.0.1:3001. */
  baseUrl: string;
  /** The creator server key that proves the tenant to the Usage API. */
  serverKey: string;
  /** The operation held for each use. Defaults to `answer`. */
  operation?: string;
  /** Injectable for tests; defaults to the global fetch. */
  fetch?: typeof fetch;
};

export type FakeCreatorOptions = {
  /** The bearer the creator face and the fault face require. Unset fails closed. */
  serverKey?: string;
  capacity?: number;
  reservationTtlSeconds?: number;
  item?: Partial<FakeCreatorItem>;
  /** How long a slow fault waits. Must exceed the client timeout. */
  slowDelayMs?: number;
  /**
   * Serve the fault face (POST and DELETE /fake/fault, GET /fake/report).
   * Off by default: when off those routes answer 404 and no fault can apply.
   */
  faults?: boolean;
  /**
   * Serve the checkout face (GET /checkout, POST /checkout/pay). Off by
   * default: while off both routes answer 404 like any unknown route.
   */
  checkout?: FakeCheckoutOptions;
  /**
   * Serve the use face (GET /use, POST /use/settle and /use/release). Off by
   * default: while off those routes answer 404.
   */
  usage?: FakeUsageOptions;
  now?: () => number;
  /** Records the run id and the answer for every creator request. */
  log?: (line: Record<string, unknown>) => void;
};

export type FakeCreatorReport = {
  calls: Record<string, number>;
  last_request: {
    method: string;
    path: string;
    received_at: string;
  } | null;
  reservations: {
    granted: number;
    capacity: number;
    open: number;
  };
  fault: { mode: FaultMode; remaining: number } | null;
};

export type FakeCreatorServer = {
  listen(port?: number, host?: string): Promise<{ url: string; port: number }>;
  close(): Promise<void>;
  report(): FakeCreatorReport;
  setFault(mode: FaultMode | null, count?: number): void;
};

type Body = Record<string, unknown>;
type Result = { status: number; body?: unknown };

type Reservation = {
  reservationId: string;
  expiresAt: string;
  confirmed: boolean;
};

const maxBodyBytes = 64 * 1024;
const metadataRoute = 'POST /v1/metadata';
const reservationsRoute = 'POST /v1/reservations';
const confirmRoute = 'POST /v1/reservations/confirm';

const defaultItem: FakeCreatorItem = {
  name: 'Local fake item',
  description: 'Served by apps/fake-creator on the loopback interface.',
  image_url: 'https://img.example/fake-creator.png',
};

function send(response: ServerResponse, status: number, body?: unknown): void {
  if (response.writableEnded || response.destroyed) return;
  const text = body === undefined ? '' : JSON.stringify(body);
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(text);
}

// The checkout page is self-contained: no script, no image, no font. By
// default the policy allows only the inline style sheet and a form that posts
// back here. Browser form-action covers the redirects a form submission
// follows, so a page whose form response redirects to the platform must name
// that origin too.
const checkoutHeaders = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
};

function contentSecurityPolicy(
  formActions: string[],
  scriptNonce?: string,
): string {
  const actions = ["'self'", ...formActions].join(' ');
  const script = scriptNonce ? `; script-src 'nonce-${scriptNonce}'` : '';
  const connect = scriptNonce ? "; connect-src 'self'" : '';
  return `default-src 'none'; style-src 'unsafe-inline'${script}${connect}; form-action ${actions}; frame-ancestors 'none'`;
}

function sendHtml(
  response: ServerResponse,
  status: number,
  html: string,
  location?: string,
  formActions: string[] = [],
  scriptNonce?: string,
): void {
  if (response.writableEnded || response.destroyed) return;
  response.writeHead(status, {
    ...checkoutHeaders,
    'content-security-policy': contentSecurityPolicy(formActions, scriptNonce),
    'content-type': 'text/html; charset=utf-8',
    ...(location ? { location } : {}),
  });
  response.end(html);
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char] ?? char,
  );
}

async function readForm(request: IncomingMessage): Promise<URLSearchParams> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.length;
    if (length > maxBodyBytes) throw new Error('body too large');
    chunks.push(bytes);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

type CheckoutFields = {
  orderId: string;
  checkoutKey: string;
  amountMinor: string;
  currency: string;
};

function validCheckoutFields(fields: CheckoutFields): boolean {
  return (
    fields.orderId.length > 0 &&
    fields.orderId.length <= 200 &&
    fields.checkoutKey.length > 0 &&
    fields.checkoutKey.length <= 200 &&
    /^[0-9]{1,12}$/.test(fields.amountMinor) &&
    /^[A-Z]{3}$/.test(fields.currency)
  );
}

function checkoutHtml(
  fields: CheckoutFields,
  platformOrigin: string | undefined,
): string {
  const price = `${escapeHtml(fields.currency)} ${(
    Number(fields.amountMinor) / 100
  ).toFixed(2)}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fake checkout</title>
<style>
body { margin: 0; font: 16px/1.5 system-ui, sans-serif; background: #f6f5f2; color: #1d1c1a; }
main { max-width: 28rem; margin: 4rem auto; padding: 1.5rem; background: #fff; border: 1px solid #ddd8cf; border-radius: 12px; }
.badge { margin: 0 0 1rem; font-size: 0.8rem; letter-spacing: 0.04em; text-transform: uppercase; color: #7a5b13; }
h1 { margin: 0 0 0.5rem; font-size: 1.4rem; }
p { margin: 0 0 1rem; color: #4a4844; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 0.25rem 1rem; margin: 0 0 1.5rem; }
dt { color: #6a6761; }
dd { margin: 0; overflow-wrap: anywhere; }
button { width: 100%; padding: 0.8rem 1rem; font: inherit; font-weight: 600; color: #fff; background: #1d1c1a; border: 0; border-radius: 8px; cursor: pointer; }
</style>
</head>
<body>
<main>
<p class="badge">Fake creator &middot; test checkout</p>
<h1>Confirm your purchase</h1>
<p>This page stands in for the seller's Paddle checkout. Pay receives and verifies a signed test notice, then tells the platform the order is paid; no money moves.</p>
<dl>
<dt>Order</dt><dd>${escapeHtml(fields.orderId)}</dd>
<dt>Amount</dt><dd>${price}</dd>
</dl>
<form method="post" action="/checkout/pay">
<input type="hidden" name="order_id" value="${escapeHtml(fields.orderId)}">
<input type="hidden" name="checkout_key" value="${escapeHtml(fields.checkoutKey)}">
<input type="hidden" name="amount_minor" value="${escapeHtml(fields.amountMinor)}">
<input type="hidden" name="currency" value="${escapeHtml(fields.currency)}">
${
  platformOrigin
    ? `<input type="hidden" name="platform_base_url" value="${escapeHtml(platformOrigin)}">`
    : ''
}
<button type="submit">Pay</button>
</form>
</main>
</body>
</html>`;
}

function checkoutMessage(title: string, message: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
body { margin: 0; font: 16px/1.5 system-ui, sans-serif; background: #f6f5f2; color: #1d1c1a; }
main { max-width: 28rem; margin: 4rem auto; padding: 1.5rem; background: #fff; border: 1px solid #ddd8cf; border-radius: 12px; }
h1 { margin: 0 0 0.5rem; font-size: 1.4rem; }
p { margin: 0; color: #4a4844; }
</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(message)}</p>
</main>
</body>
</html>`;
}

async function readJson(request: IncomingMessage): Promise<Body | null> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.length;
    if (length > maxBodyBytes) throw new Error('body too large');
    chunks.push(bytes);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return null;
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error('body must be a JSON object');
  return parsed as Body;
}

function stringField(body: Body | null, name: string): string | null {
  const value = body?.[name];
  return typeof value === 'string' && value ? value : null;
}

// Wait for the delay or for the client to give up, whichever comes first.
function wait(ms: number, request: IncomingMessage): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done(): void {
      clearTimeout(timer);
      request.off('close', done);
      resolve();
    }
    request.once('close', done);
  });
}

function normalizeCheckout(options: FakeCheckoutOptions): FakeCheckoutOptions {
  if (!options.notificationSecret)
    throw new Error('checkout.notificationSecret is required');
  if (!options.serverKey) throw new Error('checkout.serverKey is required');
  return options;
}

function normalizeUsage(options: FakeUsageOptions): FakeUsageOptions {
  if (!options.baseUrl) throw new Error('usage.baseUrl is required');
  if (!options.serverKey) throw new Error('usage.serverKey is required');
  const url = new URL(options.baseUrl);
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new Error('usage.baseUrl must be an http or https URL');
  const operation = options.operation?.trim() || 'answer';
  return { ...options, baseUrl: url.origin, operation };
}

type UsePageView = {
  status: string;
  remaining: string;
  holdId: string | null;
};

function usePageHtml(
  nonce: string,
  operation: string,
  view: UsePageView,
): string {
  const holdAttribute = view.holdId
    ? ` data-hold-id="${escapeHtml(view.holdId)}"`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Fake creator use</title>
<style>
body { margin: 0; font: 16px/1.5 system-ui, sans-serif; background: #f6f5f2; color: #1d1c1a; }
main { max-width: 30rem; margin: 4rem auto; padding: 1.5rem; background: #fff; border: 1px solid #ddd8cf; border-radius: 12px; }
.badge { margin: 0 0 1rem; font-size: 0.8rem; letter-spacing: 0.04em; text-transform: uppercase; color: #7a5b13; }
h1 { margin: 0 0 0.5rem; font-size: 1.4rem; }
p { margin: 0 0 1rem; color: #4a4844; }
.quota { margin: 1rem 0; padding: 1rem; border: 1px solid #ddd8cf; border-radius: 8px; }
.quota strong { display: block; font-size: 1.8rem; }
button { padding: 0.7rem 1rem; margin: 0 0.5rem 0.5rem 0; font: inherit; font-weight: 600; border: 0; border-radius: 8px; cursor: pointer; }
.settle { color: #fff; background: #1d1c1a; }
.release { color: #1d1c1a; background: #e8e3d8; }
</style>
</head>
<body>
<main>
<p class="badge">Fake creator &middot; use link</p>
<h1>Use the service</h1>
<p id="status">${escapeHtml(view.status)}</p>
<div class="quota">
<span>Remaining quota</span>
<strong id="remaining">${escapeHtml(view.remaining)}</strong>
</div>
<div id="actions"${holdAttribute}${view.holdId ? '' : ' hidden'}>
<p>Operation: ${escapeHtml(operation)}. Held units are returned unless settled.</p>
<button type="button" class="settle" id="settle">Run and settle 1</button>
<button type="button" class="release" id="release">Cancel and release</button>
</div>
</main>
<script nonce="${nonce}">
const statusEl = document.getElementById('status');
const remainingEl = document.getElementById('remaining');
const actionsEl = document.getElementById('actions');
const settleButton = document.getElementById('settle');
const releaseButton = document.getElementById('release');
let holdId = actionsEl.dataset.holdId || null;
function show(text) { statusEl.textContent = text; }
function showRemaining(data) {
  if (data && typeof data.remaining === 'number') remainingEl.textContent = String(data.remaining);
}
async function post(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}
settleButton.addEventListener('click', async () => {
  if (!holdId) return;
  try {
    const result = await post('/use/settle', { hold_id: holdId, actual_units: 1 });
    showRemaining(result);
    show('Settled ' + result.settled + ' unit(s).');
    holdId = null;
    actionsEl.hidden = true;
  } catch (error) {
    show('Settle failed: ' + (error instanceof Error ? error.message : 'request failed'));
  }
});
releaseButton.addEventListener('click', async () => {
  if (!holdId) return;
  try {
    const result = await post('/use/release', { hold_id: holdId });
    showRemaining(result);
    show('Hold released.');
    holdId = null;
    actionsEl.hidden = true;
  } catch (error) {
    show('Release failed: ' + (error instanceof Error ? error.message : 'request failed'));
  }
});
</script>
</body>
</html>`;
}

function normalizedOrigin(value: string): string {
  try {
    return new URL(value).origin;
  } catch {
    throw new Error(
      'checkout.allowedPlatformOrigins must hold absolute origins',
    );
  }
}

export function createFakeCreator(
  options: FakeCreatorOptions = {},
): FakeCreatorServer {
  const serverKey = options.serverKey;
  const capacity = options.capacity ?? 5;
  const reservationTtlSeconds = options.reservationTtlSeconds ?? 3600;
  const slowDelayMs = options.slowDelayMs ?? 6_000;
  const faultsEnabled = options.faults ?? false;
  const checkout = options.checkout
    ? normalizeCheckout(options.checkout)
    : null;
  const usage = options.usage ? normalizeUsage(options.usage) : null;
  // The configured platform's origin is always allowed. Every extra entry is
  // normalized to an origin, and an invalid one fails at startup rather than
  // leaving a half-configured allowlist.
  const configuredOrigin = checkout
    ? new URL(platformOrigins[checkout.platform ?? 'development']).origin
    : '';
  const allowedOrigins = new Set<string>(
    configuredOrigin ? [configuredOrigin] : [],
  );
  for (const entry of checkout?.allowedPlatformOrigins ?? [])
    allowedOrigins.add(normalizedOrigin(entry));

  // The handoff's platform_base_url is caller-controlled, so it is used only
  // when its origin is on the allowlist. Never post the server key to an origin
  // the process did not name: a crafted checkout link must not turn the fake
  // into a key exfiltration gadget.
  function checkoutOrigin(
    value: string | null | undefined,
  ): string | undefined {
    if (!value) return undefined;
    let origin: string;
    try {
      origin = new URL(value).origin;
    } catch {
      return undefined;
    }
    return allowedOrigins.has(origin) ? origin : undefined;
  }
  const now = options.now ?? Date.now;
  const item: FakeCreatorItem = { ...defaultItem, ...options.item };

  if (!Number.isInteger(capacity) || capacity < 1)
    throw new Error('capacity must be a positive integer');
  if (!Number.isInteger(reservationTtlSeconds) || reservationTtlSeconds < 1)
    throw new Error('reservationTtlSeconds must be a positive integer');
  if (!Number.isInteger(slowDelayMs) || slowDelayMs < 1)
    throw new Error('slowDelayMs must be a positive integer');

  // Every creator request writes one line in the same shape as the service
  // log: the run id that asked, the route and the answer it gave.
  const log = createServiceLog({
    service: 'fake-creator',
    now: () => new Date(now()),
    write: options.log ?? (() => undefined),
  });

  function writeAnswer(
    request: IncomingMessage,
    route: string,
    result: Result,
  ): void {
    const answer = result.body as { status?: unknown } | undefined;
    const runId = request.headers['x-run-id'];
    log.write({
      event: 'creator.request',
      ...(typeof runId === 'string' ? { run_id: runId } : {}),
      route,
      outcome:
        typeof answer?.status === 'string'
          ? answer.status
          : result.status < 300
            ? 'ok'
            : 'refused',
    });
  }

  const reservations = new Map<string, Reservation>();
  const counters = new Map<string, number>();
  let granted = 0;
  let lastRequest: FakeCreatorReport['last_request'] = null;
  let fault: { mode: FaultMode; remaining: number } | null = null;

  function record(method: string, path: string): void {
    const route = `${method} ${path}`;
    counters.set(route, (counters.get(route) ?? 0) + 1);
    lastRequest = {
      method,
      path,
      received_at: new Date(now()).toISOString(),
    };
  }

  function takeFault(route: string): FaultMode | null {
    if (!faultsEnabled || !fault) return null;
    if (fault.mode === 'bad-metadata' && route !== metadataRoute) return null;
    if (fault.mode === 'dup-reservation' && route !== reservationsRoute)
      return null;
    const mode = fault.mode;
    fault.remaining -= 1;
    if (fault.remaining <= 0) fault = null;
    return mode;
  }

  function expiresIn(): string {
    return new Date(now() + reservationTtlSeconds * 1000).toISOString();
  }

  function reserved(reservation: Reservation, duplicate: boolean): Result {
    return {
      status: 200,
      body: {
        status: 'reserved',
        reservation_id: duplicate
          ? `${reservation.reservationId}-dup`
          : reservation.reservationId,
        expires_at: reservation.expiresAt,
      },
    };
  }

  function reserve(body: Body | null, duplicate: boolean): Result {
    const productRef = stringField(body, 'product_ref');
    const attemptKey = stringField(body, 'attempt_key');
    if (productRef === null)
      return { status: 400, body: { error: 'product_ref is required' } };
    if (attemptKey === null)
      return { status: 400, body: { error: 'attempt_key is required' } };
    const recorded = reservations.get(attemptKey);
    if (recorded) return reserved(recorded, duplicate);
    if (granted >= capacity)
      return { status: 200, body: { status: 'unavailable' } };
    granted += 1;
    const reservation: Reservation = {
      reservationId: `reservation-${granted}`,
      expiresAt: expiresIn(),
      confirmed: false,
    };
    reservations.set(attemptKey, reservation);
    return reserved(reservation, false);
  }

  function confirm(body: Body | null): Result {
    const reservationId = stringField(body, 'reservation_id');
    if (reservationId === null)
      return { status: 400, body: { error: 'reservation_id is required' } };
    const reservation = [...reservations.values()].find(
      (candidate) => candidate.reservationId === reservationId,
    );
    if (!reservation) return { status: 200, body: { status: 'unknown' } };
    if (Date.parse(reservation.expiresAt) <= now())
      return { status: 200, body: { status: 'expired' } };
    reservation.confirmed = true;
    return { status: 200, body: { status: 'consumed' } };
  }

  function metadata(body: Body | null, invalid: boolean): Result {
    const productRef = stringField(body, 'product_ref');
    if (productRef === null)
      return { status: 400, body: { error: 'product_ref is required' } };
    return {
      status: 200,
      body: {
        product_ref: productRef,
        name: invalid ? '' : item.name,
        description: item.description,
        image_url: item.image_url,
      },
    };
  }

  function usageError(error: unknown): { status: number; message: string } {
    const message =
      error instanceof Error ? error.message : 'usage request failed';
    const status =
      error instanceof UsageApiError &&
      error.status >= 400 &&
      error.status < 500
        ? error.status
        : 502;
    return { status, message };
  }

  function usageFailure(response: ServerResponse, error: unknown): void {
    const { status, message } = usageError(error);
    send(response, status, { error: message });
  }

  function sendUsePage(
    response: ServerResponse,
    status: number,
    operation: string,
    view: UsePageView,
  ): void {
    const nonce = randomUUID().replaceAll('-', '');
    sendHtml(
      response,
      status,
      usePageHtml(nonce, operation, view),
      undefined,
      [],
      nonce,
    );
  }

  async function showUse(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    if (!usage) return;
    const operation = usage.operation ?? 'answer';
    const url = new URL(request.url ?? '/', 'http://fake');
    const secret = url.searchParams.get('hb_use')?.trim() ?? '';
    if (!secret || secret.length > 256) {
      sendUsePage(response, 400, operation, {
        status: secret
          ? 'Access denied: invalid use link.'
          : 'Open this page from the use link in your purchase page.',
        remaining: '—',
        holdId: null,
      });
      return;
    }
    try {
      const result = await holdUsage({
        origin: usage.baseUrl,
        apiKey: usage.serverKey,
        accessSecret: secret,
        operation,
        units: useHoldUnits,
        ttlSeconds: useHoldTtlSeconds,
        idempotencyKey: randomUUID(),
        ...(usage.fetch ? { fetch: usage.fetch } : {}),
      });
      log.write({
        event: 'creator.use.held',
        outcome: result.decision,
        remaining: result.remaining,
      });
      if (result.decision !== 'allowed' || !result.hold_id) {
        sendUsePage(response, 200, operation, {
          status: 'Access denied: not enough quota for this operation.',
          remaining: String(result.remaining),
          holdId: null,
        });
        return;
      }
      sendUsePage(response, 200, operation, {
        status: `Access allowed. Held ${result.units_held} unit(s).`,
        remaining: String(result.remaining),
        holdId: result.hold_id,
      });
    } catch (error) {
      log.write({
        event: 'creator.use.held',
        outcome: 'refused',
      });
      const { status, message } = usageError(error);
      sendUsePage(response, status, operation, {
        status: `Access denied: ${message}`,
        remaining: '—',
        holdId: null,
      });
    }
  }

  async function settleUse(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    if (!usage) return;
    let body: Body | null;
    try {
      body = await readJson(request);
    } catch {
      send(response, 400, { error: 'invalid request' });
      return;
    }
    const holdId = stringField(body, 'hold_id');
    const actualUnits = body?.actual_units;
    if (
      !holdId ||
      typeof actualUnits !== 'number' ||
      !Number.isSafeInteger(actualUnits) ||
      actualUnits < 1
    ) {
      send(response, 400, { error: 'hold_id and actual_units are required' });
      return;
    }
    try {
      const result = await settleUsage({
        origin: usage.baseUrl,
        apiKey: usage.serverKey,
        holdId,
        actualUnits,
        idempotencyKey: randomUUID(),
        ...(usage.fetch ? { fetch: usage.fetch } : {}),
      });
      log.write({ event: 'creator.use.settled', outcome: 'settled' });
      send(response, 200, result);
    } catch (error) {
      log.write({ event: 'creator.use.settled', outcome: 'refused' });
      usageFailure(response, error);
    }
  }

  async function releaseUse(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    if (!usage) return;
    let body: Body | null;
    try {
      body = await readJson(request);
    } catch {
      send(response, 400, { error: 'invalid request' });
      return;
    }
    const holdId = stringField(body, 'hold_id');
    if (!holdId) {
      send(response, 400, { error: 'hold_id is required' });
      return;
    }
    try {
      const result = await releaseUsage({
        origin: usage.baseUrl,
        apiKey: usage.serverKey,
        holdId,
        idempotencyKey: randomUUID(),
        ...(usage.fetch ? { fetch: usage.fetch } : {}),
      });
      log.write({ event: 'creator.use.released', outcome: 'released' });
      send(response, 200, result);
    } catch (error) {
      log.write({ event: 'creator.use.released', outcome: 'refused' });
      usageFailure(response, error);
    }
  }

  function showCheckout(
    request: IncomingMessage,
    response: ServerResponse,
  ): void {
    const url = new URL(request.url ?? '/', 'http://fake');
    const fields: CheckoutFields = {
      orderId: url.searchParams.get('order_id')?.trim() ?? '',
      checkoutKey: url.searchParams.get('checkout_key')?.trim() ?? '',
      amountMinor: url.searchParams.get('amount_minor')?.trim() ?? '',
      currency: (url.searchParams.get('currency')?.trim() ?? '').toUpperCase(),
    };
    if (!validCheckoutFields(fields)) {
      sendHtml(
        response,
        400,
        checkoutMessage(
          'Open this page from the store',
          'The link was missing the order details. Go back to the item page and start checkout again.',
        ),
      );
      return;
    }
    // Chromium checks form-action on the redirect after the form POST against
    // this page's policy, so the page must name the origin the browser will
    // land on. That is the handoff origin when it is allowed, and the
    // configured platform otherwise, exactly as the POST decides it.
    const handoffOrigin = checkoutOrigin(
      url.searchParams.get('platform_base_url'),
    );
    sendHtml(response, 200, checkoutHtml(fields, handoffOrigin), undefined, [
      handoffOrigin ?? configuredOrigin,
    ]);
  }

  // Play the creator: take the provider's signed notice, verify it with the
  // notification secret, convert it, then tell the platform the
  // order is paid with the server key. The secrets stay in this process.
  async function payCheckout(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    if (!checkout) return;
    const form = await readForm(request);
    const fields: CheckoutFields = {
      orderId: form.get('order_id')?.trim() ?? '',
      checkoutKey: form.get('checkout_key')?.trim() ?? '',
      amountMinor: form.get('amount_minor')?.trim() ?? '',
      currency: (form.get('currency')?.trim() ?? '').toUpperCase(),
    };
    if (!validCheckoutFields(fields)) {
      sendHtml(
        response,
        400,
        checkoutMessage(
          'Checkout could not start',
          'The order details were incomplete. Go back to the item page and start checkout again.',
        ),
      );
      return;
    }
    // The buyer returns to the platform that made the sale, where the purchase
    // cookie set at checkout start lives. A handoff origin outside the
    // allowlist is ignored and the configured platform is used instead.
    const targetOrigin =
      checkoutOrigin(form.get('platform_base_url')) ?? configuredOrigin;
    const returnUrl = `${targetOrigin}/purchase`;
    // A free staging service can take about 75 seconds to wake, and the first
    // notice of a run arrives while it is still cold. Wait past that, so the
    // buyer's first Pay does not fail and need a retry.
    const noticeTimeoutMs = 90_000;
    let delivered = false;
    let refusedStatus: number | undefined;
    let timedOut = false;
    let failure = '';
    try {
      const notice = signedPaddlePaidNotice({
        notificationSecret: checkout.notificationSecret,
        orderId: fields.orderId,
        checkoutKey: fields.checkoutKey,
        amountMinor: fields.amountMinor,
        currency: fields.currency,
        now,
      });
      if (
        !verifyPaddleWebhook({
          rawBody: notice.body,
          signature: notice.signature,
          secret: checkout.notificationSecret,
          now: new Date(now()),
        })
      )
        throw new Error('the provider notice did not verify');
      const order = convertPaddleWebhook(JSON.parse(notice.body));
      const answer = await postPaidNotice({
        origin: targetOrigin,
        apiKey: checkout.serverKey,
        orderId: order.orderId,
        checkoutKey: order.checkoutKey,
        amountMinor: order.amountMinor,
        currency: order.currency,
        ...(checkout.fetch ? { fetch: checkout.fetch } : {}),
        signal: AbortSignal.timeout(noticeTimeoutMs),
      });
      delivered = answer.ok;
      if (!delivered) {
        refusedStatus = answer.status;
        failure = `The platform answered ${answer.status}.`;
      }
      await answer.arrayBuffer().catch(() => undefined);
    } catch (error) {
      delivered = false;
      timedOut =
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError');
      failure = timedOut
        ? `The platform did not answer within ${noticeTimeoutMs / 1000} seconds.`
        : 'The platform could not be reached or refused the notice.';
    }

    // One line per Pay. The order id, the target host and the outcome are the
    // whole story; the secrets and the checkout key never appear.
    log.write({
      event: 'creator.paid_notice.sent',
      order_id: fields.orderId,
      target_host: new URL(targetOrigin).host,
      outcome: delivered ? 'delivered' : timedOut ? 'timeout' : 'refused',
      ...(refusedStatus === undefined ? {} : { status: refusedStatus }),
    });

    if (!delivered) {
      sendHtml(
        response,
        502,
        checkoutMessage(
          'The platform did not take the notice',
          `${failure} Nothing was charged. Go back to the item page and try again.`,
        ),
      );
      return;
    }
    sendHtml(
      response,
      303,
      checkoutMessage(
        'Paid',
        'Your purchase is confirmed. Continue to see your claim code.',
      ),
      returnUrl,
      [new URL(targetOrigin).origin],
    );
  }

  function unauthorized(request: IncomingMessage): boolean {
    if (serverKey === undefined) return true;
    return (request.headers.authorization ?? '') !== `Bearer ${serverKey}`;
  }

  function report(): FakeCreatorReport {
    return {
      calls: Object.fromEntries(counters),
      last_request: lastRequest,
      reservations: {
        granted,
        capacity,
        open: [...reservations.values()].filter(
          (reservation) => !reservation.confirmed,
        ).length,
      },
      fault: fault ? { ...fault } : null,
    };
  }

  function setFault(mode: FaultMode | null, count = 1): void {
    if (mode === null) {
      fault = null;
      return;
    }
    if (!faultModes.includes(mode))
      throw new Error(`unknown fault mode: ${String(mode)}`);
    if (!Number.isInteger(count) || count < 1 || count > 1_000)
      throw new Error('count must be an integer between 1 and 1000');
    fault = { mode, remaining: count };
  }

  function armFault(body: Body | null): Result {
    const mode = body?.mode;
    if (mode === undefined || mode === null || mode === 'reset') {
      setFault(null);
      return { status: 200, body: { mode: null, count: 0 } };
    }
    if (typeof mode !== 'string' || !faultModes.includes(mode as FaultMode))
      return {
        status: 400,
        body: {
          error: `mode must be one of ${faultModes.join(', ')}, reset`,
        },
      };
    const count = body?.count ?? 1;
    if (!Number.isInteger(count) || (count as number) < 1)
      return {
        status: 400,
        body: { error: 'count must be a positive integer' },
      };
    setFault(mode as FaultMode, count as number);
    return { status: 200, body: { mode, count } };
  }

  async function dispatch(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const method = request.method ?? 'GET';
    const path = new URL(request.url ?? '/', 'http://fake').pathname;
    const route = `${method} ${path}`;

    if (route === 'GET /health') {
      send(response, 200, { status: 'ok' });
      return;
    }

    if (faultsEnabled) {
      const faultRoute =
        route === 'GET /fake/report' ||
        route === 'POST /fake/fault' ||
        route === 'DELETE /fake/fault';
      if (faultRoute) {
        // The fault face is served on public hosts, so the server key guards
        // it. A wrong or missing bearer is 401 whether or not a key is set.
        if (unauthorized(request)) {
          request.resume();
          send(response, 401, { error: 'unauthorized' });
          return;
        }
        if (route === 'GET /fake/report') {
          send(response, 200, report());
          return;
        }
        if (route === 'POST /fake/fault') {
          const result = armFault(await readJson(request));
          send(response, result.status, result.body);
          return;
        }
        setFault(null);
        send(response, 200, { mode: null, count: 0 });
        return;
      }
    }

    if (route === 'GET /checkout' || route === 'POST /checkout/pay') {
      if (!checkout) {
        // Drain any body so a disabled route keeps the connection reusable and
        // answers exactly like any other missing route.
        request.resume();
        send(response, 404, { error: 'not found' });
        return;
      }
      if (route === 'GET /checkout') showCheckout(request, response);
      else await payCheckout(request, response);
      return;
    }

    if (
      route === 'GET /use' ||
      route === 'POST /use/settle' ||
      route === 'POST /use/release'
    ) {
      if (!usage) {
        request.resume();
        send(response, 404, { error: 'not found' });
        return;
      }
      if (route === 'GET /use') await showUse(request, response);
      else if (route === 'POST /use/settle') await settleUse(request, response);
      else await releaseUse(request, response);
      return;
    }

    const known =
      route === metadataRoute ||
      route === reservationsRoute ||
      route === confirmRoute;
    if (!known) {
      // Drain any body so a disabled or unknown route keeps the connection
      // reusable and answers exactly like any other missing route.
      request.resume();
      send(response, 404, { error: 'not found' });
      return;
    }

    record(method, path);

    const creatorCall = path.startsWith('/v1/');
    if (creatorCall && unauthorized(request)) {
      send(response, 401, { error: 'unauthorized' });
      return;
    }

    const mode = creatorCall ? takeFault(route) : null;
    if (mode === '500') {
      const result: Result = { status: 500, body: { error: 'injected 500' } };
      if (creatorCall) writeAnswer(request, route, result);
      send(response, result.status, result.body);
      return;
    }
    if (mode === '429') {
      const result: Result = { status: 429, body: { error: 'rate limited' } };
      if (creatorCall) writeAnswer(request, route, result);
      send(response, result.status, result.body);
      return;
    }
    if (mode === 'slow') {
      await wait(slowDelayMs, request);
      if (request.destroyed || response.destroyed) return;
    }

    const body = await readJson(request);
    let result: Result;
    if (route === metadataRoute)
      result = metadata(body, mode === 'bad-metadata');
    else if (route === reservationsRoute)
      result = reserve(body, mode === 'dup-reservation');
    else result = confirm(body);
    if (creatorCall) writeAnswer(request, route, result);
    send(response, result.status, result.body);
  }

  const server: Server = createHttpServer((request, response) => {
    void dispatch(request, response).catch((error: unknown) => {
      const message =
        error instanceof Error ? error.message : 'unexpected fake error';
      if (!response.headersSent) send(response, 400, { error: message });
      else response.destroy();
    });
  });

  return {
    async listen(port = 0, host = '127.0.0.1') {
      await new Promise<void>((resolve, reject) => {
        const onError = (error: Error): void => {
          server.off('listening', onListening);
          reject(error);
        };
        const onListening = (): void => {
          server.off('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, host);
      });
      const address = server.address();
      if (!address || typeof address === 'string')
        throw new Error('fake creator did not bind a TCP port');
      return { url: `http://${host}:${address.port}`, port: address.port };
    },

    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    },

    report,
    setFault,
  };
}
