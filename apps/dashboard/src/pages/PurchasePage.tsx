import { useCallback, useState } from 'react';
import type { ClaimRedemptionResponse } from '@flea-market/contracts';
import { api, errorMessage } from '../api';
import { ErrorBanner, Loading, Status } from '../components';
import { formatDate } from '../format';
import { useRemote } from '../useRemote';
import { BuyerShell } from './BuyerShell';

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
}: {
  prefilled?: string | undefined;
  onRedeemed: (result: ClaimRedemptionResponse) => void;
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
      onSubmit={(event) => {
        event.preventDefault();
        void redeem();
      }}
    >
      <label>
        Claim code
        <input
          value={code}
          onChange={(event) => setCode(event.target.value)}
          maxLength={255}
          required
          autoComplete="off"
        />
      </label>
      {error ? <ErrorBanner message={error} /> : null}
      <div className="actions">
        <button type="submit" disabled={redeeming}>
          {redeeming ? 'Redeeming…' : 'Redeem'}
        </button>
      </div>
    </form>
  );
}

export function PurchasePage() {
  const load = useCallback(() => api.purchaseStatus(), []);
  const remote = useRemote(load);
  const [secret, setSecret] = useState<ClaimRedemptionResponse | null>(null);

  const status = remote.data;

  return (
    <BuyerShell>
      <section className="card">
        <h1>Your purchase</h1>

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

        {status ? (
          <div className="status-block">
            <div className="row">
              <span>
                Payment <Status value={status.payment_status} />
              </span>
              <span>
                Delivery <Status value={status.fulfillment_status} />
              </span>
              <button className="secondary" onClick={remote.reload}>
                Refresh
              </button>
            </div>
            <p className="muted">
              {fulfillmentCopy[status.fulfillment_status] ?? ''}
            </p>
            {status.claim_code && !secret ? (
              <>
                <h2>Claim code</h2>
                <p className="mono secret-value">{status.claim_code}</p>
                <RedeemForm
                  prefilled={status.claim_code}
                  onRedeemed={setSecret}
                />
              </>
            ) : null}
          </div>
        ) : null}

        {!secret && !remote.loading && status === null ? (
          <RedeemForm onRedeemed={setSecret} />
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

        <p className="muted">
          Lost your purchase link? <a href="/recover">Recover your purchase</a>.
        </p>
      </section>
    </BuyerShell>
  );
}
