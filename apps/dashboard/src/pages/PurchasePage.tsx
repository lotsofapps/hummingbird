import { useCallback, useEffect, useState } from 'react';
import type { ClaimRedemptionResponse } from '@flea-market/contracts';
import { api, errorMessage } from '../api';
import { ErrorBanner, Loading, Status } from '../components';
import { formatDate } from '../format';
import { useRemote } from '../useRemote';
import { BuyerShell } from './BuyerShell';
import {
  getPaddlePhase,
  pendingPaddleTransaction,
  reopenPaddleCheckout,
  subscribePaddlePhase,
  type PaddlePhase,
} from '../paddle';

const fulfillmentCopy: Record<string, string> = {
  awaiting_reservation: 'Preparing your order.',
  awaiting_payment: 'Waiting for the payment provider to confirm payment.',
  pending_confirmation:
    'Payment received. We are confirming delivery with the seller.',
  fulfilled: 'Delivered. Redeem your claim code to get access.',
  resolution_required:
    'Delivery needs attention. Contact the seller with the order details from your receipt.',
};

function RedeemForm({
  prefilled,
  onRedeemed,
  primary = false,
}: {
  prefilled?: string | undefined;
  onRedeemed: (result: ClaimRedemptionResponse) => void;
  primary?: boolean;
}) {
  const [code, setCode] = useState(prefilled ?? '');
  const [redeeming, setRedeeming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function redeem() {
    setRedeeming(true);
    setError(null);
    try {
      const result = await api.redeemClaim(code.trim());
      onRedeemed(result);
    } catch (failure) {
      setError(errorMessage(failure));
      setRedeeming(false);
    }
  }

  return (
    <form
      className={primary ? 'slip-form' : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        void redeem();
      }}
    >
      <label>
        Claim code
        <input
          className="mono"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          maxLength={255}
          required
          autoComplete="off"
        />
      </label>
      {error ? <ErrorBanner message={error} /> : null}
      <div className="actions">
        <button type="submit" disabled={redeeming} aria-busy={redeeming}>
          {redeeming ? 'Redeeming…' : 'Redeem'}
        </button>
      </div>
    </form>
  );
}

const paymentCopy: Record<PaddlePhase, string> = {
  idle: '',
  loading: 'Loading the secure payment window…',
  opening: 'Opening the secure payment window…',
  open: 'Complete the payment in the secure window.',
  closed:
    'The payment window is closed. Your order is still waiting for payment.',
  error: 'The payment window could not open. Try again.',
  completed: 'Payment received. Refreshing your receipt…',
};

function usePaddlePhase(): PaddlePhase {
  const [phase, setPhase] = useState(getPaddlePhase);
  useEffect(() => subscribePaddlePhase(setPhase), []);
  return phase;
}

function PaymentPanel({ phase }: { phase: PaddlePhase }) {
  const stillOpening = phase === 'loading' || phase === 'opening';
  const canRetry = phase === 'closed' || phase === 'error';

  return (
    <div className="payment-panel" aria-live="polite">
      <span className="label">payment</span>
      {stillOpening ? (
        <Loading label={paymentCopy[phase]} />
      ) : (
        <p>{paymentCopy[phase]}</p>
      )}
      {canRetry ? (
        <div className="actions">
          <button type="button" onClick={reopenPaddleCheckout}>
            Pay now
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function PurchasePage() {
  const load = useCallback(() => api.purchaseStatus(), []);
  const remote = useRemote(load);
  const [secret, setSecret] = useState<ClaimRedemptionResponse | null>(null);
  const transaction = pendingPaddleTransaction();
  const phase = usePaddlePhase();

  const status = remote.data;
  const paid = status?.payment_status === 'paid';

  return (
    <BuyerShell>
      <section className="page-head">
        <h1>Your purchase</h1>
        <span className="label">one order · slip</span>
      </section>

      <div className="ledger-layout">
        <div>
          {transaction && status?.payment_status !== 'paid' ? (
            <PaymentPanel phase={phase} />
          ) : null}

          <div className="slip">
            <span className="slip-tear top" aria-hidden="true" />
            <div className="slip-head">Hummingbird</div>
            <div className="slip-sub">order · keep this slip</div>
            <div className="slip-cut" />
            <div className="slip-amount">{status?.claim_code ?? '—'}</div>
            <div className={paid ? 'slip-status paid' : 'slip-status'}>
              {status ? (
                <>
                  {status.payment_status} ·{' '}
                  {status.fulfillment_status.replaceAll('_', ' ')}
                </>
              ) : (
                'no purchase on this browser'
              )}
            </div>
            <div className="slip-cut" />
            <div className="slip-row">
              <span>PAYMENT</span>
              {status ? (
                <Status value={status.payment_status} />
              ) : (
                <span>—</span>
              )}
            </div>
            <div className="slip-row">
              <span>DELIVERY</span>
              {status ? (
                <Status value={status.fulfillment_status} />
              ) : (
                <span>—</span>
              )}
            </div>
            <div className="slip-cut" />
            <div className="slip-row">
              <span>CLAIM</span>
              <b>{status?.claim_code ?? '—'}</b>
            </div>
            <div className="slip-row">
              <span>ACCESS</span>
              <b>{secret ? 'issued' : 'not redeemed'}</b>
            </div>
            {secret ? (
              <div className="slip-row">
                <span>EXPIRES</span>
                <span>{formatDate(secret.expires_at)}</span>
              </div>
            ) : null}
            {paid ? (
              <div className="slip-stamp">
                <span className="stamp">Paid</span>
              </div>
            ) : null}
            <div className="slip-barcode" aria-hidden="true" />
            <div className="slip-fine">
              {(status?.claim_code ?? 'no claim').replaceAll('-', ' ')} · keep
              this slip
            </div>
            <span className="slip-tear bottom" aria-hidden="true" />
          </div>

          <div className="actions">
            <button className="secondary" onClick={remote.reload}>
              Refresh
            </button>
          </div>

          {secret ? (
            <div className="secret">
              <h2>Your access secret</h2>
              <p className="mono secret-value">{secret.access_secret}</p>
              <p>
                Save this secret now. It cannot be shown again. It works until{' '}
                {formatDate(secret.expires_at)}.
              </p>
            </div>
          ) : null}

          {remote.loading ? <Loading /> : null}
          {remote.error ? <ErrorBanner message={remote.error} /> : null}

          {status?.claim_code && !secret ? (
            <>
              <h2>Claim code</h2>
              <p className="mono secret-value">{status.claim_code}</p>
              <RedeemForm
                primary
                prefilled={status.claim_code}
                onRedeemed={setSecret}
              />
            </>
          ) : null}

          {!secret && !remote.loading && status === null ? (
            <RedeemForm primary onRedeemed={setSecret} />
          ) : null}

          {!secret && status ? (
            <details className="disclosure">
              <summary>
                {status.claim_code
                  ? 'Have a different claim code?'
                  : 'Have a claim code?'}
              </summary>
              <RedeemForm onRedeemed={setSecret} />
            </details>
          ) : null}

          {status ? (
            <p className="muted">
              {fulfillmentCopy[status.fulfillment_status] ?? ''}
            </p>
          ) : null}

          <p className="muted">
            Lost your purchase link?{' '}
            <a href="/recover">Recover your purchase</a>.
          </p>
        </div>

        <aside className="annotation" aria-label="Lifecycle notes">
          <span className="tick" aria-hidden="true" />
          <p>Figure 2 · lifecycle of one payment</p>
          <p>
            Every line on the slip is one fact: payment, delivery, the claim and
            the access it buys.
          </p>
          <span className="label">Next</span>
          <p>
            Redeem the claim code to issue the access secret. It is shown once.
          </p>
        </aside>
      </div>
    </BuyerShell>
  );
}
