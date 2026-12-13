import { useCallback, useState } from 'react';
import { api, errorMessage } from '../api';
import { ErrorBanner, Loading } from '../components';
import { formatDuration, formatMoney, providerName } from '../format';
import { useRemote } from '../useRemote';
import { BuyerShell } from './BuyerShell';

export function EmailRecoveryDisclosure() {
  return (
    <details className="disclosure">
      <summary>Why add an email?</summary>
      <p>
        We’ll use this email only to help you recover access to this purchase if
        you lose the purchase link. It is not a buyer account and we will not
        use it for marketing.
      </p>
    </details>
  );
}

function endpointHost(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return url;
  }
}

function operationOf(operations: Record<string, number>): string {
  return Object.keys(operations)[0] ?? 'call';
}

/**
 * The buyer page. Paper and ink, one blue accent, and only the facts a buyer
 * needs: the sample request, the seller, the offer, the price, the email and
 * the buy button. No project, plan version, or internal state word appears.
 */
export function BuyPage({ linkId }: { linkId: string }) {
  const load = useCallback(() => api.publicItem(linkId), [linkId]);
  const item = useRemote(load);
  const [email, setEmail] = useState('');
  const [coupon, setCoupon] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [discount, setDiscount] = useState<number | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const data = item.data;
  const paused = data ? !data.purchasable : false;
  const price = data
    ? formatMoney(
        discount === null ? data.price_minor : data.price_minor - discount,
        data.currency,
      )
    : '';

  async function applyCoupon() {
    if (!data) return;
    const code = coupon.trim();
    if (!code) return;
    setCheckingCoupon(true);
    setCouponError(null);
    try {
      const quote = await api.quoteCoupon({
        sellable_item_link_id: linkId,
        code,
      });
      if (!quote.valid || quote.discount_minor === undefined) {
        setAppliedCoupon(null);
        setDiscount(null);
        setCouponError('That code is not valid for this offer.');
        return;
      }
      setAppliedCoupon(code);
      setDiscount(quote.discount_minor);
    } catch (failure) {
      setCouponError(errorMessage(failure));
    } finally {
      setCheckingCoupon(false);
    }
  }

  async function start() {
    if (!data) return;
    setStarting(true);
    setError(null);
    try {
      const checkout = await api.beginCheckout({
        sellable_item_link_id: linkId,
        idempotency_key: idempotencyKey,
        recovery_email: email.trim() || undefined,
        coupon_code: appliedCoupon ?? undefined,
      });
      window.location.assign(checkout.checkout_url);
    } catch (failure) {
      setError(errorMessage(failure));
      setStarting(false);
    }
  }

  return (
    <BuyerShell provider={data?.provider}>
      {item.loading ? <Loading /> : null}
      {item.error ? <ErrorBanner message={item.error} /> : null}
      {data ? (
        <article className="buyer-offer" data-buyer-page>
          <div className="buyer-sample" data-buyer-sample>
            <div>
              <span className="muted">POST</span> /v1/
              {operationOf(data.operations)}
            </div>
            <div>{'{ "input": "…" }'}</div>
            <div className="muted">→</div>
            <div>{'{ "result": "ok" }'}</div>
            <p className="label">SAMPLE REQUEST · {data.quota} PER PACK</p>
          </div>

          <p className="buyer-seller">
            Sold by <b>{data.seller_name}</b>
          </p>
          <h1 className="buyer-title">{data.name}</h1>
          <p className="buyer-description">{data.description}</p>

          <div className="buyer-price-panel">
            <span className="label">Price</span>
            <span className="mono buyer-amount">{price}</span>
            <span className="buyer-price-note">
              One payment · access lasts {formatDuration(data.validity_seconds)}{' '}
              from claim
            </span>
          </div>

          <ul className="buyer-benefits">
            <li>
              {data.quota} {data.quota_unit}, counted per call
            </li>
            <li>Starts when you claim, not when you pay</li>
            <li>One code, one buyer, no account</li>
            <li>
              <span className="mono">{endpointHost(data.endpoint_url)}</span> ·{' '}
              Docs, limits and error codes
            </li>
          </ul>

          <form
            className="buyer-form"
            onSubmit={(event) => {
              event.preventDefault();
              void start();
            }}
          >
            <label className="buyer-label" htmlFor="buyer-email">
              EMAIL · FOR RECOVERY ONLY
            </label>
            <input
              id="buyer-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              maxLength={320}
              autoComplete="email"
            />
            <EmailRecoveryDisclosure />

            <details className="buyer-coupon">
              <summary>Have a coupon?</summary>
              <div className="buyer-coupon-row">
                <label className="buyer-label" htmlFor="buyer-coupon">
                  Coupon code
                </label>
                <input
                  id="buyer-coupon"
                  className="mono"
                  value={coupon}
                  onChange={(event) => setCoupon(event.target.value)}
                  maxLength={64}
                  autoComplete="off"
                />
                <button
                  type="button"
                  className="secondary"
                  onClick={() => void applyCoupon()}
                  disabled={checkingCoupon || !coupon.trim()}
                >
                  {checkingCoupon ? 'Checking…' : 'Apply'}
                </button>
              </div>
              {appliedCoupon && discount !== null ? (
                <p className="buyer-coupon-ok">
                  Code {appliedCoupon} applied ·{' '}
                  {formatMoney(discount, data.currency)} off
                </p>
              ) : null}
              {couponError ? (
                <p className="buyer-coupon-error">{couponError}</p>
              ) : null}
            </details>

            {error ? <ErrorBanner message={error} /> : null}
            {paused ? (
              <div className="buyer-paused" data-buyer-paused>
                <b>BUYING IS PAUSED</b>
                <span>No payment can be taken right now.</span>
              </div>
            ) : null}
            <button
              type="submit"
              className="buyer-buy"
              disabled={starting || paused}
            >
              {paused ? 'Buy now · paused' : 'Buy now'}
            </button>
            <p className="buyer-fine">
              Payment by {providerName(data.provider)}. No account needed. By
              buying, you agree to the seller’s terms.
            </p>
          </form>

          <footer className="buyer-foot">
            <span>Sold by {data.seller_name}</span>
            <a href="/recover">Recover purchase</a>
          </footer>
        </article>
      ) : null}
    </BuyerShell>
  );
}
