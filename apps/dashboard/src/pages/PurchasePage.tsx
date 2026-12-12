import { useCallback, useEffect, useState } from 'react';
import type { ClaimRedemptionResponse } from '@hummingbird/contracts';
import { api, errorMessage } from '../api';
import { ErrorBanner, Loading } from '../components';
import {
  formatDate,
  formatDuration,
  formatMoney,
  providerName,
  shortId,
} from '../format';
import { useRemote } from '../useRemote';
import { BuyerShell } from './BuyerShell';
import {
  getPaddlePhase,
  pendingPaddleTransaction,
  reopenPaddleCheckout,
  subscribePaddlePhase,
  type PaddlePhase,
} from '../paddle';

function endpointHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function receiptDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
}

function maskSecret(secret: string): string {
  return `${secret.slice(0, 8)}••••••${secret.slice(-4)}`;
}

function CopySecret({ secret }: { secret: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="secondary copy-secret"
      onClick={() => {
        void navigator.clipboard?.writeText(secret).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        });
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

function ClaimForm({
  claimCode,
  onRedeemed,
}: {
  claimCode: string;
  onRedeemed: (result: ClaimRedemptionResponse) => void;
}) {
  const [redeeming, setRedeeming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function redeem() {
    setRedeeming(true);
    setError(null);
    try {
      onRedeemed(await api.redeemClaim(claimCode));
    } catch (failure) {
      setError(errorMessage(failure));
      setRedeeming(false);
    }
  }

  return (
    <>
      {error ? <ErrorBanner message={error} /> : null}
      <button
        type="button"
        className="buyer-buy"
        disabled={redeeming}
        aria-busy={redeeming}
        onClick={() => void redeem()}
      >
        {redeeming ? 'Claiming…' : 'Claim this code'}
      </button>
    </>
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
      <span className="label">PAYMENT</span>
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
  const claimReady = paid && status.fulfillment_status === 'fulfilled';
  const claimCode = status?.claim_code ?? null;
  const claimed = secret !== null || status?.claimed_at != null;

  return (
    <BuyerShell provider={status?.provider}>
      {remote.loading ? <Loading /> : null}
      {remote.error ? <ErrorBanner message={remote.error} /> : null}

      {transaction && !paid ? <PaymentPanel phase={phase} /> : null}

      {status === null && !remote.loading ? (
        <section className="receipt-empty">
          <h1>No purchase on this browser.</h1>
          <p>Open the purchase link from your receipt, or use the seller’s.</p>
          <a className="buyer-buy buyer-buy-link" href="/recover">
            Recover purchase
          </a>
        </section>
      ) : null}

      {status ? (
        <article className="receipt" data-receipt>
          <header className="receipt-head">
            <span className="label">RECEIPT</span>
            {paid ? (
              <span className="receipt-stamp">
                PAID · {receiptDate(status.created_at)}
              </span>
            ) : null}
          </header>

          <h1 className="receipt-title">
            {claimed ? 'Your access is live.' : 'Payment received.'}
          </h1>
          <p className="receipt-sub">
            {claimed
              ? 'Use this key with the endpoint.'
              : 'Keep this page. It is your receipt.'}
          </p>

          {!paid ? (
            <p className="receipt-wait">
              The payment provider has not confirmed this order yet. This page
              refreshes itself when payment arrives.
            </p>
          ) : null}

          {claimCode && !claimed ? (
            <section className="receipt-claim" data-receipt-claim>
              <span className="label">CLAIM CODE · USE ONCE</span>
              <p className="mono receipt-code">{claimCode}</p>
              <p className="receipt-note">
                Claiming starts your {formatDuration(status.validity_seconds)}.
                The code works once.
              </p>
              {claimReady ? (
                <ClaimForm claimCode={claimCode} onRedeemed={setSecret} />
              ) : (
                <p className="receipt-wait">
                  Your code is ready as soon as delivery is confirmed.
                </p>
              )}
            </section>
          ) : null}

          {claimed ? (
            <section className="receipt-access" data-receipt-access>
              <span className="label">ACCESS KEY</span>
              {secret ? (
                <>
                  <div className="receipt-secret">
                    <span className="mono">
                      {maskSecret(secret.access_secret)}
                    </span>
                    <CopySecret secret={secret.access_secret} />
                  </div>
                  <dl className="receipt-facts">
                    <div>
                      <dt>Endpoint</dt>
                      <dd className="mono">
                        {endpointHost(status.endpoint_url)}
                      </dd>
                    </div>
                    <div>
                      <dt>Included</dt>
                      <dd className="mono">
                        {status.quota} {status.quota_unit}
                      </dd>
                    </div>
                    <div>
                      <dt>Expires</dt>
                      <dd className="mono">{formatDate(secret.expires_at)}</dd>
                    </div>
                  </dl>
                </>
              ) : (
                <p className="receipt-note">
                  This key was shown once when you claimed it. It cannot be
                  shown again. Ask the seller for support if you lost it.
                </p>
              )}
            </section>
          ) : null}

          <dl className="receipt-facts">
            <div>
              <dt>Offer</dt>
              <dd>{status.offer_name}</dd>
            </div>
            <div>
              <dt>Quota</dt>
              <dd>
                {status.quota} {status.quota_unit}
              </dd>
            </div>
            <div>
              <dt>Order</dt>
              <dd className="mono">{shortId(status.order_id)}</dd>
            </div>
            <div>
              <dt>Price</dt>
              <dd className="mono">
                {formatMoney(status.price_minor, status.currency)}
              </dd>
            </div>
            <div>
              <dt>Provider</dt>
              <dd>{providerName(status.provider)}</dd>
            </div>
            <div>
              <dt>Endpoint</dt>
              <dd className="mono">{endpointHost(status.endpoint_url)}</dd>
            </div>
          </dl>

          <div className="receipt-state">
            <span className={paid ? 'receipt-state-paid' : ''}>
              {paid ? 'Paid' : 'Awaiting payment'}
            </span>
            <span>
              {claimed
                ? 'Claimed'
                : claimReady
                  ? 'Ready to claim'
                  : 'Awaiting delivery'}
            </span>
          </div>

          <p className="receipt-lost">
            Lost the link? Recover this purchase with the email you entered.
            Codes cannot be recovered after you claim; ask the seller for
            support.
          </p>

          <div className="receipt-actions">
            <button className="secondary" type="button" onClick={remote.reload}>
              Refresh
            </button>
            <a href="/recover">Recover purchase</a>
          </div>
        </article>
      ) : null}
    </BuyerShell>
  );
}
