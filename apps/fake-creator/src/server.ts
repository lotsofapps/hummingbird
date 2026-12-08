import { createHmac, randomUUID } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { createServiceLog } from '@flea-market/observability';

// A stand-in for the two outbound dependencies the buyer path calls. One
// process carries four faces:
//
//   creator   POST /creator/v1/metadata
//             POST /creator/v1/reservations
//             POST /creator/v1/reservations/confirm
//             The contract the real client expects, with the bearer token,
//             idempotent reservations, CAPACITY and RESERVATION_TTL_SECONDS.
//   provider  POST /paddle/transactions
//   checkout  GET  /checkout       the fake Paddle page a seller-owned
//             POST /checkout/pay   connection hands the buyer to; Pay signs
//                                  and posts the Paddle transaction.completed
//                                  notice to the platform's callback route
//   fault     POST   /fake/fault   {mode, count} arms the next creator calls
//             DELETE /fake/fault   clears every armed fault
//             GET    /fake/report  what the fake actually saw
//   health    GET /health          200, no counters, always on
//
// The checkout face is opt-in: it answers 404 unless the process is given that
// connection's notification secret. The platform origin and the connection id
// come from each checkout handoff link, not from env. Pay posts a notice only to
// a platform origin in the configured allowlist; with none listed it refuses and
// signs nothing. The page never shows or logs the secret; it only carries the
// checkout key the platform put in the link.
//
// The fault face is deterministic: one armed mode is consumed by the next
// matching creator call (metadata for bad-metadata, reservations for
// dup-reservation, any creator call for slow, 500 and 429). It is a test and
// development tool only and is never imported by a production entrypoint.
//
// The fault face is opt-in. Unless the server is created with faults enabled,
// every /fake route answers 404 exactly like an unknown route, so a fake
// reachable through a public tunnel exposes no way to arm a fault or read what
// it saw. The checkout face is opt-in the same way. The creator face, the
// Paddle face and /health stay unconditional.

export const faultModes = [
  'slow',
  '500',
  'bad-metadata',
  'dup-reservation',
  '429',
] as const;

export type FaultMode = (typeof faultModes)[number];

export type FakeCreatorItem = {
  name: string;
  description: string;
  image_url: string;
};

/**
 * The checkout face: the fake Paddle page a seller-owned connection hands the
 * buyer to. Pay posts a signed transaction.completed notice to the platform and
 * sends the buyer back to the purchase page.
 */
export type FakeCheckoutOptions = {
  /** That connection's notification secret. Used only to sign the notice. */
  webhookSecret: string;
  /** Paddle business id to put on the notice, when the connection has one. */
  sellerId?: string;
  /** Where Pay sends the buyer. Defaults to `<platform origin>/purchase`. */
  returnUrl?: string;
  /**
   * The platform origins a paid notice may be posted to. Pay refuses, signs
   * nothing and posts nothing when the handoff's origin is not listed. An empty
   * list refuses every Pay.
   */
  allowedPlatformOrigins: readonly string[];
  /** Injectable for tests; defaults to the global fetch. */
  fetch?: typeof fetch;
};

export type FakeCreatorOptions = {
  creatorToken?: string;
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
  last_transaction: {
    id: string;
    custom_data: unknown;
    checkout_url: string;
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
const metadataRoute = 'POST /creator/v1/metadata';
const reservationsRoute = 'POST /creator/v1/reservations';
const confirmRoute = 'POST /creator/v1/reservations/confirm';
const transactionRoute = 'POST /paddle/transactions';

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

// The checkout page is self-contained: no script, no image, no font. The
// policy allows only the inline style sheet and a form that posts back here.
const checkoutHeaders = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'content-security-policy':
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
};

function sendHtml(
  response: ServerResponse,
  status: number,
  html: string,
  location?: string,
): void {
  if (response.writableEnded || response.destroyed) return;
  response.writeHead(status, {
    ...checkoutHeaders,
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
  platformBaseUrl: string;
  connectionId: string;
};

/**
 * The origin a paid notice is posted to, or null when the value is not an
 * http or https URL. The handoff link names it, so it is checked before any
 * notice is signed.
 */
export function platformOrigin(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  return parsed.origin;
}

/** The callback route a seller-owned Paddle connection posts its notice to. */
export function paddleNoticeUrl(
  platformBaseUrl: string,
  connectionId: string,
): string {
  const origin = platformOrigin(platformBaseUrl);
  if (!origin)
    throw new Error('platform_base_url must be an http or https origin');
  if (!connectionId.trim())
    throw new Error('provider_connection_id is required');
  return `${origin}/v1/public/provider-callbacks/paddle/${encodeURIComponent(
    connectionId.trim(),
  )}`;
}

function validCheckoutFields(fields: CheckoutFields): boolean {
  return (
    fields.orderId.length > 0 &&
    fields.orderId.length <= 200 &&
    fields.checkoutKey.length > 0 &&
    fields.checkoutKey.length <= 200 &&
    /^[0-9]{1,12}$/.test(fields.amountMinor) &&
    /^[A-Z]{3}$/.test(fields.currency) &&
    platformOrigin(fields.platformBaseUrl) !== null &&
    fields.connectionId.length > 0 &&
    fields.connectionId.length <= 200
  );
}

function checkoutHtml(fields: CheckoutFields): string {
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
<p>This page stands in for the seller's Paddle checkout. Pay sends a signed test notice to the platform; no money moves.</p>
<dl>
<dt>Order</dt><dd>${escapeHtml(fields.orderId)}</dd>
<dt>Amount</dt><dd>${price}</dd>
</dl>
<form method="post" action="/checkout/pay">
<input type="hidden" name="order_id" value="${escapeHtml(fields.orderId)}">
<input type="hidden" name="checkout_key" value="${escapeHtml(fields.checkoutKey)}">
<input type="hidden" name="amount_minor" value="${escapeHtml(fields.amountMinor)}">
<input type="hidden" name="currency" value="${escapeHtml(fields.currency)}">
<input type="hidden" name="platform_base_url" value="${escapeHtml(fields.platformBaseUrl)}">
<input type="hidden" name="provider_connection_id" value="${escapeHtml(fields.connectionId)}">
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
  if (!options.webhookSecret)
    throw new Error('checkout.webhookSecret is required');
  const allowedPlatformOrigins = options.allowedPlatformOrigins.map((entry) => {
    const origin = platformOrigin(entry);
    if (origin === null)
      throw new Error(
        'checkout.allowedPlatformOrigins must list http or https origins',
      );
    return origin;
  });
  if (options.returnUrl === undefined)
    return { ...options, allowedPlatformOrigins };
  const returnUrl = options.returnUrl.trim();
  const returnParsed = new URL(returnUrl);
  if (returnParsed.protocol !== 'http:' && returnParsed.protocol !== 'https:')
    throw new Error('checkout.returnUrl must use http or https');
  return { ...options, allowedPlatformOrigins, returnUrl };
}

export function createFakeCreator(
  options: FakeCreatorOptions = {},
): FakeCreatorServer {
  const creatorToken = options.creatorToken ?? 'dev-creator-token';
  const capacity = options.capacity ?? 5;
  const reservationTtlSeconds = options.reservationTtlSeconds ?? 3600;
  const slowDelayMs = options.slowDelayMs ?? 6_000;
  const faultsEnabled = options.faults ?? false;
  const checkout = options.checkout
    ? normalizeCheckout(options.checkout)
    : null;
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
  let lastTransaction: FakeCreatorReport['last_transaction'] = null;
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

  function transaction(body: Body | null): Result {
    const number = counters.get(transactionRoute) ?? 1;
    const id = `txn_fake_${number}`;
    const checkoutUrl = `https://sandbox-checkout.invalid/${id}`;
    lastTransaction = {
      id,
      custom_data: body?.custom_data ?? null,
      checkout_url: checkoutUrl,
    };
    return {
      status: 200,
      body: { data: { id, checkout: { url: checkoutUrl } } },
    };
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
      platformBaseUrl: url.searchParams.get('platform_base_url')?.trim() ?? '',
      connectionId:
        url.searchParams.get('provider_connection_id')?.trim() ?? '',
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
    sendHtml(response, 200, checkoutHtml(fields));
  }

  // Sign and deliver the paid notice the way Paddle does: HMAC-SHA256 over
  // `<timestamp>:<raw body>`. The secret stays in this process.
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
      platformBaseUrl: form.get('platform_base_url')?.trim() ?? '',
      connectionId: form.get('provider_connection_id')?.trim() ?? '',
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
    // Checked before anything is signed: a platform that is not listed gets no
    // notice, and the secret is never used for it.
    const origin = platformOrigin(fields.platformBaseUrl);
    if (origin === null || !checkout.allowedPlatformOrigins.includes(origin)) {
      sendHtml(
        response,
        403,
        checkoutMessage(
          'This platform is not allowed',
          'This fake creator sends no notice to the platform named in the link. Nothing was signed or sent.',
        ),
      );
      return;
    }

    const event = JSON.stringify({
      event_id: `evt_${randomUUID()}`,
      event_type: 'transaction.completed',
      data: {
        id: `txn_fake_${randomUUID()}`,
        ...(checkout.sellerId ? { business_id: checkout.sellerId } : {}),
        custom_data: {
          order_id: fields.orderId,
          checkout_nonce: fields.checkoutKey,
        },
        details: { totals: { subtotal: fields.amountMinor } },
        currency_code: fields.currency,
      },
    });
    const timestamp = Math.floor(now() / 1000);
    const signature = `ts=${timestamp};h1=${createHmac(
      'sha256',
      checkout.webhookSecret,
    )
      .update(`${timestamp}:${event}`)
      .digest('hex')}`;
    const noticeUrl = paddleNoticeUrl(
      fields.platformBaseUrl,
      fields.connectionId,
    );
    const returnUrl =
      checkout.returnUrl ?? `${new URL(noticeUrl).origin}/purchase`;
    const sendNotice = checkout.fetch ?? fetch;
    // A free staging service can take about 75 seconds to wake, and the first
    // notice of a run arrives while it is still cold. Wait past that, so the
    // buyer's first Pay does not fail and need a retry.
    const noticeTimeoutMs = 90_000;
    let delivered = false;
    let failure = '';
    try {
      const answer = await sendNotice(noticeUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'paddle-signature': signature,
        },
        body: event,
        signal: AbortSignal.timeout(noticeTimeoutMs),
      });
      delivered = answer.ok;
      if (!delivered) failure = `The platform answered ${answer.status}.`;
      await answer.arrayBuffer().catch(() => undefined);
    } catch (error) {
      delivered = false;
      failure =
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError')
          ? `The platform did not answer within ${noticeTimeoutMs / 1000} seconds.`
          : 'The platform could not be reached.';
    }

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
    );
  }

  function unauthorized(request: IncomingMessage): boolean {
    return (request.headers.authorization ?? '') !== `Bearer ${creatorToken}`;
  }

  function report(): FakeCreatorReport {
    return {
      calls: Object.fromEntries(counters),
      last_request: lastRequest,
      last_transaction: lastTransaction,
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
      if (route === 'GET /fake/report') {
        send(response, 200, report());
        return;
      }
      if (route === 'POST /fake/fault') {
        const result = armFault(await readJson(request));
        send(response, result.status, result.body);
        return;
      }
      if (route === 'DELETE /fake/fault') {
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

    const known =
      route === metadataRoute ||
      route === reservationsRoute ||
      route === confirmRoute ||
      route === transactionRoute;
    if (!known) {
      // Drain any body so a disabled or unknown route keeps the connection
      // reusable and answers exactly like any other missing route.
      request.resume();
      send(response, 404, { error: 'not found' });
      return;
    }

    record(method, path);

    const creatorCall = path.startsWith('/creator/');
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
    else if (route === confirmRoute) result = confirm(body);
    else result = transaction(body);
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
