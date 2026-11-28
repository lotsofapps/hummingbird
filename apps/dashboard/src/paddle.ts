/**
 * Paddle's checkout link lands on this app as `/purchase?_ptxn=<transaction>`.
 * Paddle.js on that page opens the payment overlay for the transaction; without
 * it the buyer sees the purchase page and no payment form.
 *
 * The page owns the overlay's visible state: Paddle opens it once on load, but
 * a buyer who closes it needs a way back without reloading the page. The module
 * keeps the transaction and lets the purchase page reopen the same checkout.
 *
 * The client-side token is a public identifier baked in at build time. It is
 * not the creator's API key, which never reaches the browser. A `test_` token
 * must be used with the sandbox environment or Paddle rejects it.
 */
const PADDLE_JS = 'https://cdn.paddle.com/paddle/v2/paddle.js';

export type PaddlePhase =
  'idle' | 'loading' | 'opening' | 'open' | 'closed' | 'error' | 'completed';

type PaddleCheckoutEvent = { name?: string };

type PaddleApi = {
  Environment: { set(environment: 'sandbox' | 'production'): void };
  Initialize(options: {
    token: string;
    eventCallback?: (event: PaddleCheckoutEvent) => void;
  }): void;
  Checkout: { open(options: { transactionId: string }): void };
};

declare global {
  interface Window {
    Paddle?: PaddleApi;
  }
}

let phase: PaddlePhase = 'idle';
let transactionId: string | null = null;
let initialized = false;
const listeners = new Set<(phase: PaddlePhase) => void>();

function setPhase(next: PaddlePhase): void {
  phase = next;
  for (const listener of listeners) listener(next);
}

export function getPaddlePhase(): PaddlePhase {
  return phase;
}

export function subscribePaddlePhase(
  listener: (phase: PaddlePhase) => void,
): () => void {
  listeners.add(listener);
  listener(phase);
  return () => {
    listeners.delete(listener);
  };
}

/** The transaction this page is collecting for, or null on any other page. */
export function pendingPaddleTransaction(): string | null {
  return transactionId;
}

/** Reopen the same checkout after the buyer closed the overlay. */
export function reopenPaddleCheckout(): void {
  if (!transactionId || !initialized || !window.Paddle) return;
  setPhase('opening');
  window.Paddle.Checkout.open({ transactionId });
}

function clearTransactionQuery(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('_ptxn');
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}

/**
 * Warm the connections the overlay uses while the script downloads. Only on a
 * checkout page: every other page pays nothing for it.
 */
function preconnect(origin: string): void {
  if (document.querySelector(`link[rel="preconnect"][href="${origin}"]`)) {
    return;
  }
  const link = document.createElement('link');
  link.rel = 'preconnect';
  link.href = origin;
  link.crossOrigin = '';
  document.head.append(link);
}

export function openPaddleCheckout(token: string | undefined): void {
  if (!token) return;
  const url = new URL(window.location.href);
  if (url.pathname !== '/purchase') return;
  const ptxn = url.searchParams.get('_ptxn');
  if (!ptxn) return;

  transactionId = ptxn;
  setPhase('loading');

  const sandbox = token.startsWith('test_');
  preconnect('https://cdn.paddle.com');
  preconnect('https://buy.paddle.com');
  preconnect(
    sandbox
      ? 'https://sandbox-checkout-service.paddle.com'
      : 'https://checkout-service.paddle.com',
  );

  const start = (): void => {
    const paddle = window.Paddle;
    if (!paddle) {
      setPhase('error');
      return;
    }
    // Paddle.js defaults to production, where a sandbox token is invalid.
    if (sandbox) paddle.Environment.set('sandbox');
    setPhase('opening');
    paddle.Initialize({
      token,
      eventCallback: (event) => {
        switch (event.name) {
          case 'checkout.loaded':
            setPhase('open');
            break;
          case 'checkout.closed':
            // A completed checkout also closes; keep the completed state.
            if (phase !== 'completed') setPhase('closed');
            break;
          case 'checkout.error':
            setPhase('error');
            break;
          case 'checkout.completed':
            setPhase('completed');
            // Drop `_ptxn` first, or the reload opens the same checkout again.
            clearTransactionQuery();
            window.location.reload();
            break;
        }
      },
    });
    initialized = true;
  };

  if (window.Paddle) {
    start();
    return;
  }
  const existing = document.querySelector<HTMLScriptElement>(
    `script[src="${PADDLE_JS}"]`,
  );
  if (existing) {
    existing.addEventListener('load', start, { once: true });
    return;
  }
  const script = document.createElement('script');
  script.src = PADDLE_JS;
  script.async = true;
  script.setAttribute('fetchpriority', 'high');
  script.addEventListener('load', start, { once: true });
  document.head.append(script);
}
