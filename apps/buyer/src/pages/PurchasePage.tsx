import { useCallback, useState } from 'react';
import type { ClaimRedemptionResponse } from '@hummingbird/contracts';
import { api, errorMessage } from '@hummingbird/buyer-ui';
import { ErrorBanner, Loading } from '@hummingbird/buyer-ui';
import {
  formatDate,
  formatDuration,
  formatMoney,
  providerName,
  shortId,
} from '@hummingbird/buyer-ui';
import { useRemote } from '@hummingbird/buyer-ui';
import { BuyerShell } from '@hummingbird/buyer-ui';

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

export function PurchasePage() {
  const load = useCallback(() => api.purchaseStatus(), []);
  const remote = useRemote(load);
  const [secret, setSecret] = useState<ClaimRedemptionResponse | null>(null);

  const status = remote.data;
  const paid = status?.payment_status === 'paid';
  const claimReady = paid && status.fulfillment_status === 'fulfilled';
  const claimCode = status?.claim_code ?? null;
  const claimed = secret !== null || status?.claimed_at != null;
  const hasServiceUrl = status?.service_url != null;
  const useLink = secret?.use_link ?? status?.use_link ?? null;
  const accessActive = secret !== null || status?.access_active === true;
  const live = accessActive && (useLink !== null || !hasServiceUrl);

  return (
    <BuyerShell provider={status?.provider}>
      {remote.loading ? <Loading /> : null}
      {remote.error ? <ErrorBanner message={remote.error} /> : null}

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
            {!paid
              ? 'Payment received.'
              : claimed && live
                ? 'Your access is live.'
                : claimed
                  ? 'Your order is paid.'
                  : 'Payment received.'}
          </h1>
          <p className="receipt-sub">
            {!paid || !claimed
              ? 'Keep this page. It is your receipt.'
              : live
                ? useLink
                  ? 'Your order is paid. Use the link below to open the service.'
                  : 'Use this key with the endpoint.'
                : 'Your order is paid. This access is no longer active.'}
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
              <span className="label">
                {hasServiceUrl ? 'USE LINK' : 'ACCESS KEY'}
              </span>
              {useLink ? (
                <>
                  <div className="receipt-secret" data-receipt-use-link>
                    <span className="mono">{useLink}</span>
                    <CopySecret secret={useLink} />
                  </div>
                  <p className="receipt-note">
                    Open this link to use {status.offer_name}. Keep it private;
                    it works while your access is active.
                  </p>
                  <dl className="receipt-facts">
                    <div>
                      <dt>Included</dt>
                      <dd className="mono">
                        {status.quota} {status.quota_unit}
                      </dd>
                    </div>
                    {secret ? (
                      <div>
                        <dt>Expires</dt>
                        <dd className="mono">
                          {formatDate(secret.expires_at)}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </>
              ) : secret ? (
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
              ) : hasServiceUrl ? (
                <p className="receipt-note">
                  Your order is paid. The use link is shown only while your
                  access is active. Ask the seller for support if you need it.
                </p>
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
            {hasServiceUrl
              ? 'Lost the link? Recover this purchase with the email you entered to open this page again while access is active. Ask the seller for support if access has ended.'
              : 'Lost the link? Recover this purchase with the email you entered. Codes cannot be recovered after you claim; ask the seller for support.'}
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
