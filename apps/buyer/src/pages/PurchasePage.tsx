import { useCallback, useState } from 'react';
import type {
  ClaimRedemptionResponse,
  PurchaseStatus,
} from '@hummingbird/contracts';
import { api, errorMessage } from '@hummingbird/buyer-ui';
import { ErrorBanner, Loading } from '@hummingbird/buyer-ui';
import { formatDuration, formatMoney, shortId } from '@hummingbird/buyer-ui';
import { useRemote } from '@hummingbird/buyer-ui';
import { BuyerShell } from '@hummingbird/buyer-ui';
import {
  endpointHost,
  ReceiptAccess,
  ReceiptShell,
  type ReceiptFact,
} from './Receipt';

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

type PurchaseState = {
  paid: boolean;
  expired: boolean;
  claimReady: boolean;
  claimCode: string | null;
  claimed: boolean;
  hasServiceUrl: boolean;
  useLink: string | null;
  live: boolean;
};

function purchaseState(
  status: PurchaseStatus,
  secret: ClaimRedemptionResponse | null,
): PurchaseState {
  const paid = status.payment_status === 'paid';
  const claimCode = status.claim_code ?? null;
  const claimed = secret !== null || (status.claimed_at ?? null) !== null;
  const hasServiceUrl = (status.service_url ?? null) !== null;
  const useLink = secret?.use_link ?? status.use_link ?? null;
  const accessActive = secret !== null || status.access_active;
  return {
    paid,
    expired: status.fulfillment_status === 'expired',
    claimReady: paid && status.fulfillment_status === 'fulfilled',
    claimCode,
    claimed,
    hasServiceUrl,
    useLink,
    live: accessActive && (useLink !== null || !hasServiceUrl),
  };
}

function receiptTitle(state: PurchaseState): string {
  if (!state.paid || !state.claimed) return 'Payment received.';
  return state.live ? 'Your access is live.' : 'Your order is paid.';
}

function receiptSubtitle(state: PurchaseState): string {
  if (!state.paid || !state.claimed)
    return 'Keep this page. It is your receipt.';
  if (!state.live)
    return 'Your order is paid. This access is no longer active.';
  return state.useLink
    ? 'Your order is paid. Use the link below to open the service.'
    : 'Use this key with the endpoint.';
}

function receiptStateDetail(state: PurchaseState): string {
  if (state.claimed) return 'Claimed';
  return state.claimReady ? 'Ready to claim' : 'Awaiting delivery';
}

function receiptCopy(state: PurchaseState) {
  if (state.expired)
    return {
      title: 'The payment window closed',
      subtitle:
        'This order is closed because payment did not arrive within the 30-minute payment window.',
      stateDetail: 'Expired',
    };
  return {
    title: receiptTitle(state),
    subtitle: receiptSubtitle(state),
    stateDetail: receiptStateDetail(state),
  };
}

function lostCopy(hasServiceUrl: boolean): string {
  return hasServiceUrl
    ? 'Lost the link? Recover this purchase with the email you entered to open this page again while access is active. Ask the seller for support if access has ended.'
    : 'Lost the link? Recover this purchase with the email you entered. Codes cannot be recovered after you claim; ask the seller for support.';
}

function orderFacts(status: PurchaseStatus): ReceiptFact[] {
  return [
    { label: 'Offer', value: status.offer_name },
    { label: 'Quota', value: `${status.quota} ${status.quota_unit}` },
    { label: 'Order', value: shortId(status.order_id), mono: true },
    {
      label: 'Price',
      value: formatMoney(status.price_minor, status.currency),
      mono: true,
    },
    {
      label: 'Endpoint',
      value: endpointHost(status.endpoint_url),
      mono: true,
    },
  ];
}

function ReceiptActions({ reload }: { reload: () => void }) {
  return (
    <>
      <button className="secondary" type="button" onClick={reload}>
        Refresh
      </button>
      <a href="/purchases">Your purchases</a>
      <a href="/recover">Recover purchase</a>
    </>
  );
}

function MissingPurchase() {
  return (
    <section className="receipt-empty">
      <h1>No purchase on this browser.</h1>
      <p>Open the purchase link from your receipt, or use the seller’s.</p>
      <a className="buyer-buy buyer-buy-link" href="/purchases">
        Your purchases
      </a>
      <a href="/recover">Recover purchase</a>
    </section>
  );
}

function ExpiredNotice({ linkId }: { linkId: string | null }) {
  return (
    <section className="receipt-wait">
      <p>The payment window closed. This order is closed.</p>
      {linkId ? (
        <a
          className="buyer-buy buyer-buy-link"
          href={`/buy/${encodeURIComponent(linkId)}`}
        >
          Buy again
        </a>
      ) : null}
    </section>
  );
}

function ClaimSection({
  status,
  state,
  onRedeemed,
}: {
  status: PurchaseStatus;
  state: PurchaseState;
  onRedeemed: (result: ClaimRedemptionResponse) => void;
}) {
  if (!state.claimCode || state.claimed) return null;
  return (
    <section className="receipt-claim" data-receipt-claim>
      <span className="label">CLAIM CODE · USE ONCE</span>
      <p className="mono receipt-code">{state.claimCode}</p>
      <p className="receipt-note">
        Claiming starts your {formatDuration(status.validity_seconds)}. The code
        works once.
      </p>
      {state.claimReady ? (
        <ClaimForm claimCode={state.claimCode} onRedeemed={onRedeemed} />
      ) : (
        <p className="receipt-wait">
          Your code is ready as soon as delivery is confirmed.
        </p>
      )}
    </section>
  );
}

function PurchaseDetails({
  status,
  state,
  secret,
  onRedeemed,
}: {
  status: PurchaseStatus;
  state: PurchaseState;
  secret: ClaimRedemptionResponse | null;
  onRedeemed: (result: ClaimRedemptionResponse) => void;
}) {
  return (
    <>
      {state.expired ? (
        <ExpiredNotice linkId={status.offer_link_id ?? null} />
      ) : null}
      {!state.paid && !state.expired ? (
        <p className="receipt-wait">
          Payment has not been confirmed yet. This page refreshes itself when
          payment arrives.
        </p>
      ) : null}
      <ClaimSection status={status} state={state} onRedeemed={onRedeemed} />
      {state.claimed ? (
        <ReceiptAccess
          hasServiceUrl={state.hasServiceUrl}
          offerName={status.offer_name}
          quota={status.quota}
          quotaUnit={status.quota_unit}
          useLink={state.useLink}
          accessSecret={secret?.access_secret}
          expiresAt={secret?.expires_at}
          endpointUrl={status.endpoint_url}
        />
      ) : null}
    </>
  );
}

export function PurchasePage() {
  const orderId = requestedOrderId();
  const load = useCallback(() => api.purchaseStatus(orderId), [orderId]);
  const remote = useRemote(load);
  const [secret, setSecret] = useState<ClaimRedemptionResponse | null>(null);
  const status = remote.data;
  const state = status ? purchaseState(status, secret) : null;

  return (
    <BuyerShell>
      {remote.loading ? <Loading /> : null}
      {remote.error ? <ErrorBanner message={remote.error} /> : null}
      {status === null && !remote.loading ? <MissingPurchase /> : null}
      {status && state ? (
        <ReceiptShell
          paid={state.paid}
          expired={state.expired}
          stampDate={status.created_at}
          {...receiptCopy(state)}
          facts={orderFacts(status)}
          lost={lostCopy(state.hasServiceUrl)}
          actions={<ReceiptActions reload={remote.reload} />}
        >
          <PurchaseDetails
            status={status}
            state={state}
            secret={secret}
            onRedeemed={setSecret}
          />
        </ReceiptShell>
      ) : null}
    </BuyerShell>
  );
}
