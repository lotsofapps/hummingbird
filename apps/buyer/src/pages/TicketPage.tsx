import { useCallback, useState } from 'react';
import type {
  TicketClaimCodeResponse,
  TicketRedeemResponse,
} from '@hummingbird/contracts';
import { api, errorMessage } from '@hummingbird/buyer-ui';
import { ErrorBanner, Loading } from '@hummingbird/buyer-ui';
import { formatDate, formatDuration, formatMoney } from '@hummingbird/buyer-ui';
import { useRemote } from '@hummingbird/buyer-ui';
import { BuyerShell } from '@hummingbird/buyer-ui';

type Outcome =
  | { kind: 'access'; result: TicketRedeemResponse }
  | { kind: 'code'; result: TicketClaimCodeResponse }
  | {
      kind: 'claimed';
      result: TicketRedeemResponse;
      code: string;
    };

function CopyValue({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="secondary copy-secret"
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        });
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

/**
 * The Direct sale ticket page. Payment happened directly, so this page never
 * names a provider. It exchanges the link for one access key or one claim code,
 * and shows that secret once.
 */
export function TicketPage({ token }: { token: string }) {
  const load = useCallback(() => api.ticket(token), [token]);
  const ticket = useRemote(load);
  const [busy, setBusy] = useState<'redeem' | 'claim' | 'use-code' | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const data = ticket.data;

  async function redeem() {
    setBusy('redeem');
    setError(null);
    try {
      setOutcome({ kind: 'access', result: await api.redeemTicket(token) });
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(null);
    }
  }

  async function claim() {
    setBusy('claim');
    setError(null);
    try {
      setOutcome({ kind: 'code', result: await api.claimTicketCode(token) });
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(null);
    }
  }

  async function useCode(code: string) {
    setBusy('use-code');
    setError(null);
    try {
      const result = await api.redeemClaim(code);
      setOutcome({ kind: 'claimed', result, code });
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(null);
    }
  }

  function access(result: TicketRedeemResponse) {
    return (
      <section className="receipt-access" data-ticket-access>
        <span className="label">ACCESS KEY · SHOWN ONCE</span>
        <div className="receipt-secret">
          <span className="mono">{result.access_secret}</span>
          <CopyValue value={result.access_secret} />
        </div>
        <p className="receipt-note">
          Copy and save this key now. This key cannot be shown again. The
          browser reminder is not a copy of the key. It works with the seller’s
          service until {formatDate(result.expires_at)}.
        </p>
      </section>
    );
  }

  return (
    <BuyerShell>
      {ticket.loading ? <Loading /> : null}
      {ticket.error ? (
        <article className="buyer-offer" data-ticket-refused>
          <h1 className="buyer-title">This link is no longer valid</h1>
          <p className="buyer-description">
            The ticket may have expired or already been used. Ask the seller for
            a new link.
          </p>
          <footer className="buyer-foot">
            <a href="/purchases">Your purchases</a>
            <a href="/recover">Recover a purchase</a>
          </footer>
        </article>
      ) : null}
      {data ? (
        <article className="buyer-offer" data-ticket-page>
          <p className="buyer-seller">
            Sold by <b>{data.seller_name}</b>
          </p>
          <h1 className="buyer-title">{data.name}</h1>
          <p className="buyer-description">{data.description}</p>

          <div className="buyer-price-panel">
            <span className="label">Price</span>
            <span className="mono buyer-amount">
              {formatMoney(data.price_minor, data.currency)}
            </span>
            <span className="buyer-price-note">
              Paid by Direct sale{data.channel ? ` · ${data.channel}` : ''} ·
              link expires {formatDate(data.expires_at)}
            </span>
          </div>

          <ul className="buyer-benefits">
            <li>
              {data.quota} {data.quota_unit}, counted per call
            </li>
            <li>
              Access lasts {formatDuration(data.validity_seconds)} from the
              moment you use it
            </li>
            <li>One link, one buyer, no account</li>
          </ul>

          {outcome === null ? (
            <div className="actions">
              {error ? <ErrorBanner message={error} /> : null}
              <button
                type="button"
                className="buyer-buy"
                disabled={busy !== null}
                aria-busy={busy === 'redeem' || undefined}
                onClick={() => void redeem()}
              >
                {busy === 'redeem' ? 'Preparing your key…' : 'Use this ticket'}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy !== null}
                aria-busy={busy === 'claim' || undefined}
                onClick={() => void claim()}
              >
                {busy === 'claim'
                  ? 'Preparing your code…'
                  : 'Get a claim code instead'}
              </button>
              <p className="buyer-fine">
                Either choice uses the same ticket once. The other is then
                refused.
              </p>
            </div>
          ) : null}

          {outcome?.kind === 'access' ? access(outcome.result) : null}

          {outcome?.kind === 'code' ? (
            <section className="receipt-claim" data-ticket-claim>
              <span className="label">CLAIM CODE · USE ONCE</span>
              <div className="receipt-secret">
                <span className="mono receipt-code">
                  {outcome.result.claim_code}
                </span>
                <CopyValue value={outcome.result.claim_code} />
              </div>
              <p className="receipt-note">
                This code cannot be shown again. Redeem it to start your access.
              </p>
              {error ? <ErrorBanner message={error} /> : null}
              <button
                type="button"
                className="buyer-buy"
                disabled={busy !== null}
                aria-busy={busy === 'use-code' || undefined}
                onClick={() => void useCode(outcome.result.claim_code)}
              >
                {busy === 'use-code' ? 'Claiming…' : 'Claim this code now'}
              </button>
            </section>
          ) : null}

          {outcome?.kind === 'claimed' ? (
            <>
              {access(outcome.result)}
              <p className="receipt-note">
                Claim code used: <span className="mono">{outcome.code}</span>
              </p>
            </>
          ) : null}

          <footer className="buyer-foot">
            <span>Sold by {data.seller_name}</span>
            <a href="/purchases">Your purchases</a>
            <a href="/recover">Recover purchase</a>
          </footer>
        </article>
      ) : null}
    </BuyerShell>
  );
}
