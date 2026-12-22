import { useState } from 'react';
import type { RecoveryOrder } from '@hummingbird/contracts';
import { api, errorMessage } from '@hummingbird/buyer-ui';
import { ErrorBanner, Empty, Loading } from '@hummingbird/buyer-ui';
import { formatDate } from '@hummingbird/buyer-ui';
import { BuyerShell } from '@hummingbird/buyer-ui';

type Stage = 'request' | 'verify' | 'orders' | 'done';

function RequestForm({
  email,
  busy,
  onEmail,
  onSubmit,
}: {
  email: string;
  busy: boolean;
  onEmail: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label>
        Email
        <input
          type="email"
          value={email}
          onChange={(event) => onEmail(event.target.value)}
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
  );
}

function VerifyForm({
  code,
  busy,
  onCode,
  onBack,
  onSubmit,
}: {
  code: string;
  busy: boolean;
  onCode: (value: string) => void;
  onBack: () => void;
  onSubmit: () => void;
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <p>
        If that email matches a purchase, a code is on its way. It expires in 15
        minutes.
      </p>
      <label>
        6-digit code
        <input
          className="mono"
          value={code}
          onChange={(event) => onCode(event.target.value)}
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
        <button type="button" className="secondary" onClick={onBack}>
          Use a different email
        </button>
      </div>
    </form>
  );
}

function OrderList({
  orders,
  busy,
  onChoose,
}: {
  orders: RecoveryOrder[];
  busy: boolean;
  onChoose: (orderId: string) => void;
}) {
  if (orders.length === 0)
    return <Empty>No purchases are available for recovery.</Empty>;
  return (
    <ul className="recovery-orders">
      {orders.map((order) => (
        <li key={order.order_id} className="row">
          <span>
            {order.item_slug}
            <span className="muted"> · {formatDate(order.purchased_at)}</span>
          </span>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => onChoose(order.order_id)}
          >
            Get purchase link
          </button>
        </li>
      ))}
    </ul>
  );
}

function DoneBlock() {
  return (
    <div className="status-block">
      <p>Your purchase is ready. The link works on this browser for 30 days.</p>
      <a className="button" href="/purchase">
        View purchase
      </a>{' '}
      <a href="/purchases">Your purchases</a>
    </div>
  );
}

type RecoverStageProps = {
  stage: Stage;
  email: string;
  code: string;
  busy: boolean;
  orders: RecoveryOrder[];
  onEmail: (value: string) => void;
  onCode: (value: string) => void;
  onBack: () => void;
  onRequest: () => void;
  onVerify: () => void;
  onChoose: (orderId: string) => void;
};

function RecoverStage(props: RecoverStageProps) {
  if (props.stage === 'request')
    return (
      <RequestForm
        email={props.email}
        busy={props.busy}
        onEmail={props.onEmail}
        onSubmit={props.onRequest}
      />
    );
  if (props.stage === 'verify')
    return (
      <VerifyForm
        code={props.code}
        busy={props.busy}
        onCode={props.onCode}
        onBack={props.onBack}
        onSubmit={props.onVerify}
      />
    );
  if (props.stage === 'orders')
    return (
      <>
        <h2>Choose a purchase</h2>
        <OrderList
          orders={props.orders}
          busy={props.busy}
          onChoose={props.onChoose}
        />
      </>
    );
  return <DoneBlock />;
}

function useRecoverState() {
  const [stage, setStage] = useState<Stage>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [session, setSession] = useState('');
  const [orders, setOrders] = useState<RecoveryOrder[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return {
    stage,
    setStage,
    email,
    setEmail,
    code,
    setCode,
    session,
    setSession,
    orders,
    setOrders,
    busy,
    setBusy,
    error,
    setError,
  };
}

function useRecoverActions(state: ReturnType<typeof useRecoverState>) {
  const { setStage, setBusy, setError, email, code, setSession, setOrders } =
    state;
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
      await api.recoveryHandle(state.session, orderId);
      return 'done';
    });
  }

  return { requestCode, verifyCode, choose };
}

export function RecoverPage() {
  const state = useRecoverState();
  const actions = useRecoverActions(state);
  return (
    <BuyerShell>
      <section className="card">
        <h1>Recover your purchase</h1>
        <p className="muted">
          Enter the email you used at checkout. We will send a one-time code
          that lets you retrieve your purchase page, an active use link when the
          item has one, and an unredeemed claim.
        </p>
        {state.error ? <ErrorBanner message={state.error} /> : null}
        <RecoverStage
          stage={state.stage}
          email={state.email}
          code={state.code}
          busy={state.busy}
          orders={state.orders}
          onEmail={state.setEmail}
          onCode={state.setCode}
          onBack={() => {
            state.setStage('request');
            state.setCode('');
          }}
          onRequest={() => void actions.requestCode()}
          onVerify={() => void actions.verifyCode()}
          onChoose={(orderId) => void actions.choose(orderId)}
        />
        {state.busy && state.stage === 'orders' ? (
          <Loading label="Getting link…" />
        ) : null}
      </section>
    </BuyerShell>
  );
}
