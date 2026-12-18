import { useState } from 'react';
import type {
  ClaimPreview,
  ClaimRedemptionResponse,
} from '@hummingbird/contracts';
import {
  api,
  ApiError,
  BuyerShell,
  ErrorBanner,
  errorMessage,
  formatDuration,
  formatMoney,
} from '@hummingbird/buyer-ui';
import { endpointHost, ReceiptAccess, ReceiptShell } from './Receipt';

function refusal(failure: unknown): string {
  if (failure instanceof ApiError) {
    if (failure.code === 'not_found' || failure.status === 404)
      return 'No unredeemed claim matches that code. Check the code and try again.';
    if (failure.code === 'conflict')
      return 'This code has already been claimed.';
    if (failure.code === 'locked')
      return 'This code is locked after too many failed attempts. Ask the seller for a new code.';
    if (failure.code === 'rate_limited' || failure.status === 429)
      return 'Too many attempts. Wait a minute and try again.';
  }
  return errorMessage(failure);
}

/**
 * A standalone claim-code page. The code alone identifies the item; the buyer
 * confirms it before claiming, then sees the same receipt as the purchase page.
 */
export function RedeemPage() {
  const [code, setCode] = useState('');
  const [previewCode, setPreviewCode] = useState('');
  const [preview, setPreview] = useState<ClaimPreview | null>(null);
  const [imageBroken, setImageBroken] = useState(false);
  const [redemption, setRedemption] = useState<ClaimRedemptionResponse | null>(
    null,
  );
  const [busy, setBusy] = useState<'preview' | 'redeem' | null>(null);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setCode('');
    setPreviewCode('');
    setPreview(null);
    setImageBroken(false);
    setRedemption(null);
    setError(null);
    setBusy(null);
  }

  async function check() {
    const entered = code.trim();
    if (!entered) return;
    setBusy('preview');
    setError(null);
    try {
      const found = await api.previewClaim(entered);
      setPreviewCode(entered);
      setImageBroken(false);
      setPreview(found);
    } catch (failure) {
      setError(refusal(failure));
    } finally {
      setBusy(null);
    }
  }

  async function confirm() {
    if (!preview || !previewCode) return;
    setBusy('redeem');
    setError(null);
    try {
      setRedemption(await api.redeemClaim(previewCode));
    } catch (failure) {
      setError(refusal(failure));
    } finally {
      setBusy(null);
    }
  }

  if (preview && redemption) {
    const useLink = redemption.use_link;
    const hasServiceUrl = useLink !== null;
    return (
      <BuyerShell>
        <ReceiptShell
          redeem
          paid
          stampDate={preview.created_at}
          title="Your access is live."
          subtitle={
            useLink
              ? 'Your order is paid. Use the link below to open the service.'
              : 'Use this key with the endpoint.'
          }
          facts={[
            { label: 'Offer', value: preview.name },
            {
              label: 'Quota',
              value: `${preview.quota} ${preview.quota_unit}`,
            },
            {
              label: 'Price',
              value: formatMoney(preview.price_minor, preview.currency),
              mono: true,
            },
            {
              label: 'Endpoint',
              value: endpointHost(preview.endpoint_url),
              mono: true,
            },
          ]}
          stateDetail="Claimed"
          lost={
            useLink
              ? 'Copy and save this link now. This browser is only a reminder; it is not a copy of the link. The claim code cannot be used again. Ask the seller for support if you lose it.'
              : 'Copy and save this key now. It is shown only now, and the claim code cannot be used again. Ask the seller for support if you lose it.'
          }
          actions={
            <>
              <button className="secondary" type="button" onClick={reset}>
                Redeem another code
              </button>
              <a href="/purchases">Your purchases</a>
              <a href="/recover">Recover purchase</a>
            </>
          }
        >
          <ReceiptAccess
            hasServiceUrl={hasServiceUrl}
            offerName={preview.name}
            quota={preview.quota}
            quotaUnit={preview.quota_unit}
            useLink={useLink}
            accessSecret={redemption.access_secret}
            expiresAt={redemption.expires_at}
            endpointUrl={preview.endpoint_url}
          />
        </ReceiptShell>
      </BuyerShell>
    );
  }

  if (preview) {
    return (
      <BuyerShell>
        <article className="buyer-offer" data-redeem-page data-redeem-confirm>
          {preview.image_url && !imageBroken ? (
            <div className="buyer-hero">
              <img
                className="buyer-hero-image"
                src={preview.image_url}
                alt=""
                onError={() => setImageBroken(true)}
              />
            </div>
          ) : null}
          <p className="buyer-seller">
            Sold by <b>{preview.seller_name}</b>
          </p>
          <h1 className="buyer-title">{preview.name}</h1>
          <p className="buyer-description">{preview.description}</p>

          <div className="buyer-price-panel">
            <span className="label">Price</span>
            <span className="mono buyer-amount">
              {formatMoney(preview.price_minor, preview.currency)}
            </span>
            <span className="buyer-price-note">Claim code · works once</span>
          </div>

          <ul className="buyer-benefits">
            <li>
              {preview.quota} {preview.quota_unit}
            </li>
            <li>
              Access lasts {formatDuration(preview.validity_seconds)} from the
              moment you claim
            </li>
            <li>One code, one buyer, no account</li>
            <li>
              <span className="mono">{endpointHost(preview.endpoint_url)}</span>{' '}
              · Docs, limits and error codes
            </li>
          </ul>

          {error ? <ErrorBanner message={error} /> : null}
          <div className="actions">
            <button
              type="button"
              className="buyer-buy"
              disabled={busy !== null}
              aria-busy={busy === 'redeem' || undefined}
              onClick={() => void confirm()}
            >
              {busy === 'redeem' ? 'Claiming…' : 'Claim this code'}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy !== null}
              onClick={reset}
            >
              Use a different code
            </button>
            <p className="buyer-fine">
              Check the item above before you claim. The code works once and
              cannot be undone.
            </p>
          </div>

          <footer className="buyer-foot">
            <span>Sold by {preview.seller_name}</span>
            <a href="/recover">Recover purchase</a>
          </footer>
        </article>
      </BuyerShell>
    );
  }

  return (
    <BuyerShell>
      <section className="card" data-redeem-page>
        <h1>Redeem a claim code</h1>
        <p className="muted">
          Enter the claim code the seller gave you. Check the item before you
          claim; the code works once.
        </p>

        {error ? <ErrorBanner message={error} /> : null}

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void check();
          }}
        >
          <label>
            Claim code
            <input
              className="mono"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              maxLength={255}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              required
            />
          </label>
          <div className="actions">
            <button
              type="submit"
              disabled={busy !== null || code.trim() === ''}
              aria-busy={busy === 'preview' || undefined}
            >
              {busy === 'preview' ? 'Checking…' : 'Check code'}
            </button>
          </div>
        </form>

        <p className="muted">
          Already claimed? <a href="/purchases">See your purchases</a>. Only
          have your purchase email? <a href="/recover">Recover a purchase</a>.
        </p>
      </section>
    </BuyerShell>
  );
}
