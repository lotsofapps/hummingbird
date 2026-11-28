/**
 * Paddle's checkout link lands on this app as `/purchase?_ptxn=<transaction>`.
 * Paddle.js on that page opens the payment overlay for the transaction; without
 * it the buyer sees the purchase page and no payment form.
 *
 * The client-side token is a public identifier baked in at build time. It is
 * not the creator's API key, which never reaches the browser. A `test_` token
 * must be used with the sandbox environment or Paddle rejects it.
 */
const PADDLE_JS = 'https://cdn.paddle.com/paddle/v2/paddle.js';

type PaddleCheckoutEvent = { name?: string };

type PaddleApi = {
  Environment: { set(environment: 'sandbox' | 'production'): void };
  Initialize(options: {
    token: string;
    eventCallback?: (event: PaddleCheckoutEvent) => void;
  }): void;
};

declare global {
  interface Window {
    Paddle?: PaddleApi;
  }
}

function clearTransactionQuery(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('_ptxn');
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}

export function openPaddleCheckout(token: string | undefined): void {
  if (!token) return;
  const url = new URL(window.location.href);
  if (url.pathname !== '/purchase' || !url.searchParams.has('_ptxn')) return;

  const start = (): void => {
    const paddle = window.Paddle;
    if (!paddle) return;
    // Paddle.js defaults to production, where a sandbox token is invalid.
    if (token.startsWith('test_')) paddle.Environment.set('sandbox');
    paddle.Initialize({
      token,
      eventCallback: (event) => {
        if (event.name !== 'checkout.completed') return;
        // Drop `_ptxn` first, or the reload opens the same checkout again.
        clearTransactionQuery();
        window.location.reload();
      },
    });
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
  script.addEventListener('load', start, { once: true });
  document.head.append(script);
}
