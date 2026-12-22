import { useState } from 'react';
import type { RecoveryOrder } from '@hummingbird/contracts';
import { api, errorMessage } from '@hummingbird/buyer-ui';
import { ErrorBanner, Empty, Loading } from '@hummingbird/buyer-ui';
import { formatDate } from '@hummingbird/buyer-ui';
import { BuyerShell } from '@hummingbird/buyer-ui';

type Stage = 'request' | 'verify' | 'orders' | 'done';

export function RecoverPage() {
  const [stage, setStage] = useState<Stage>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [session, setSession] = useState('');
  const [orders, setOrders] = useState<RecoveryOrder[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<Stage | undefined>) {
    setBusy(true);
    setError(null);
    try {
      const next = await action();
      if (next) setStage(next);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function requestCode() {
    await run(async () => {
      await api.requestRecovery(email.trim());
      return 'verify';
    });
  }

  async function verifyCode() {
    await run(async () => {
      const verified = await api.verifyRecovery(email.trim(), code.trim());
      const listed = await api.recoveryOrders(verified.recovery_session);
      setSession(verified.recovery_session);
      setOrders(listed.orders);
      return 'orders';
    });
  }

  async function choose(orderId: string) {
    await run(async () => {
      await api.recoveryHandle(session, orderId);
      return 'done';
    });
  }

  return (
    <BuyerShell>
      <section className="card">
        <h1>Recover your purchase</h1>
        <p className="muted">
          Enter the email you used at checkout. We will send a one-time code
          that lets you retrieve your purchase page, an active use link when the
          item has one, and an unredeemed claim.
        </p>

        {error ? <ErrorBanner message={error} /> : null}

        {stage === 'request' ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void requestCode();
            }}
          >
            <label>
              Email
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                maxLength={320}
                autoComplete="email"
                required
              />
            </label>
            <div className="actions">
              <button type="submit" disabled={busy}>
                {busy ? 'Sending…' : 'Send code'}
              </button>
            </div>
          </form>
        ) : null}

        {stage === 'verify' ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void verifyCode();
            }}
          >
            <p>
              If that email matches a purchase, a code is on its way. It expires
              in 15 minutes.
            </p>
            <label>
              6-digit code
              <input
                className="mono"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                autoComplete="one-time-code"
                required
              />
            </label>
            <div className="actions">
              <button type="submit" disabled={busy}>
                {busy ? 'Checking…' : 'Continue'}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setStage('request');
                  setCode('');
                }}
              >
                Use a different email
              </button>
            </div>
          </form>
        ) : null}

        {stage === 'orders' ? (
          <>
            <h2>Choose a purchase</h2>
            {orders.length === 0 ? (
              <Empty>No purchases are available for recovery.</Empty>
            ) : (
              <ul className="recovery-orders">
                {orders.map((order) => (
                  <li key={order.order_id} className="row">
                    <span>
                      {order.item_slug}
                      <span className="muted">
                        {' '}
                        · {formatDate(order.purchased_at)}
                      </span>
                    </span>
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => void choose(order.order_id)}
                    >
                      Get purchase link
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}

        {stage === 'done' ? (
          <div className="status-block">
            <p>
              Your purchase is ready. The link works on this browser for 30
              days.
            </p>
            <a className="button" href="/purchase">
              View purchase
            </a>{' '}
            <a href="/purchases">Your purchases</a>
          </div>
        ) : null}

        {busy && stage === 'orders' ? <Loading label="Getting link…" /> : null}
      </section>
    </BuyerShell>
  );
}
