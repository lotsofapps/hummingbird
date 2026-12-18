import { useCallback, useState } from 'react';
import type { ClaimRedemptionResponse } from '@hummingbird/contracts';
import { api, errorMessage } from '@hummingbird/buyer-ui';
import { ErrorBanner, Loading } from '@hummingbird/buyer-ui';
import {
  formatDuration,
  formatMoney,
  providerName,
  shortId,
} from '@hummingbird/buyer-ui';
import { useRemote } from '@hummingbird/buyer-ui';
import { BuyerShell } from '@hummingbird/buyer-ui';
import { endpointHost, ReceiptAccess, ReceiptShell } from './Receipt';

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

function requestedOrderId(): string | undefined {
  const value = new URLSearchParams(window.location.search).get('order_id');
  return value && value.trim() !== '' ? value.trim() : undefined;
}

export function PurchasePage() {
  const orderId = requestedOrderId();
  const load = useCallback(() => api.purchaseStatus(orderId), [orderId]);
  const remote = useRemote(load);
  const [secret, setSecret] = useState<ClaimRedemptionResponse | null>(null);

  const status = remote.data;
  const paid = status?.payment_status === 'paid';
  const expired = status?.fulfillment_status === 'expired';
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
          <a className="buyer-buy buyer-buy-link" href="/purchases">
            Your purchases
          </a>
          <a href="/recover">Recover purchase</a>
        </section>
      ) : null}

      {status ? (
        <ReceiptShell
          paid={paid ?? false}
          expired={expired}
          stampDate={status.created_at}
          title={
            expired
              ? 'The payment window closed'
              : !paid
                ? 'Payment received.'
                : claimed && live
                  ? 'Your access is live.'
                  : claimed
                    ? 'Your order is paid.'
                    : 'Payment received.'
          }
          subtitle={
            expired
              ? 'This order is closed because payment did not arrive within the 30-minute payment window.'
              : !paid || !claimed
                ? 'Keep this page. It is your receipt.'
                : live
                  ? useLink
                    ? 'Your order is paid. Use the link below to open the service.'
                    : 'Use this key with the endpoint.'
                  : 'Your order is paid. This access is no longer active.'
          }
          facts={[
            { label: 'Offer', value: status.offer_name },
            {
              label: 'Quota',
              value: `${status.quota} ${status.quota_unit}`,
            },
            {
              label: 'Order',
              value: shortId(status.order_id),
              mono: true,
            },
            {
              label: 'Price',
              value: formatMoney(status.price_minor, status.currency),
              mono: true,
            },
            { label: 'Provider', value: providerName(status.provider) },
            {
              label: 'Endpoint',
              value: endpointHost(status.endpoint_url),
              mono: true,
            },
          ]}
          stateDetail={
            expired
              ? 'Expired'
              : claimed
                ? 'Claimed'
                : claimReady
                  ? 'Ready to claim'
                  : 'Awaiting delivery'
          }
          lost={
            hasServiceUrl
              ? 'Lost the link? Recover this purchase with the email you entered to open this page again while access is active. Ask the seller for support if access has ended.'
              : 'Lost the link? Recover this purchase with the email you entered. Codes cannot be recovered after you claim; ask the seller for support.'
          }
          actions={
            <>
              <button
                className="secondary"
                type="button"
                onClick={remote.reload}
              >
                Refresh
              </button>
              <a href="/purchases">Your purchases</a>
              <a href="/recover">Recover purchase</a>
            </>
          }
        >
          {expired ? (
            <section className="receipt-wait">
              <p>The payment window closed. This order is closed.</p>
              {status.offer_link_id ? (
                <a
                  className="buyer-buy buyer-buy-link"
                  href={`/buy/${encodeURIComponent(status.offer_link_id)}`}
                >
                  Buy again
                </a>
              ) : null}
            </section>
          ) : null}

          {!paid && !expired ? (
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
            <ReceiptAccess
              hasServiceUrl={hasServiceUrl}
              offerName={status.offer_name}
              quota={status.quota}
              quotaUnit={status.quota_unit}
              useLink={useLink}
              accessSecret={secret?.access_secret}
              expiresAt={secret?.expires_at}
              endpointUrl={status.endpoint_url}
            />
          ) : null}
        </ReceiptShell>
      ) : null}
    </BuyerShell>
  );
}
