import { useEffect, useState } from 'react';
import type { PublicItem } from '@hummingbird/contracts';
import { api, errorMessage } from './api';
import { ErrorBanner } from './components';
import { formatDuration, formatMoney } from './format';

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

/** An image that disappears instead of leaving a broken icon. */
function OfferImage({
  src,
  className,
}: {
  src: string | null;
  className: string;
}) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return null;
  return (
    <img
      className={className}
      src={src}
      alt=""
      onError={() => setBroken(true)}
    />
  );
}

function BuyerGallery({ urls }: { urls: string[] }) {
  const [broken, setBroken] = useState<ReadonlySet<number>>(new Set());
  const visible = urls.filter((_url, index) => !broken.has(index));
  if (visible.length === 0) return null;
  return (
    <div className="buyer-gallery" data-offer-gallery>
      {urls.map((url, index) =>
        broken.has(index) ? null : (
          <img
            key={`${index}-${url}`}
            src={url}
            alt=""
            onError={() => setBroken((current) => new Set(current).add(index))}
          />
        ),
      )}
    </div>
  );
}

function OfferVideo({
  src,
  poster,
}: {
  src: string | null;
  poster: string | null;
}) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return null;
  return (
    <video
      className="buyer-video"
      controls
      playsInline
      preload="metadata"
      poster={poster ?? undefined}
      onError={() => setBroken(true)}
    >
      <source src={src} onError={() => setBroken(true)} />
    </video>
  );
}

/**
 * The composed buyer page. It takes only the public item data, so the public
 * route and the console preview render the same layouts from the same fields.
 */
export function BuyerOffer({
  item: initialItem,
  linkId,
  preview = false,
}: {
  item: PublicItem;
  linkId?: string;
  preview?: boolean;
}) {
  const [item, setItem] = useState(initialItem);
  useEffect(() => {
    setItem(initialItem);
  }, [initialItem]);
  const cover = item.cover_url ?? (item.image_url.trim() || null);
  const [email, setEmail] = useState('');
  const [coupon, setCoupon] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [discount, setDiscount] = useState<number | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [starting, setStarting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unknown = item.availability === 'unknown';
  const paused = !unknown && !item.purchasable;
  const price = formatMoney(
    discount === null ? item.price_minor : item.price_minor - discount,
    item.currency,
  );

  async function applyCoupon() {
    if (preview || !linkId) return;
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

  async function retry() {
    if (preview || !linkId || retrying) return;
    setRetrying(true);
    setError(null);
    try {
      setItem(await api.publicItem(linkId));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setRetrying(false);
    }
  }

  async function start() {
    if (preview || !linkId) return;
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

  const icon = (
    <OfferImage src={item.project.mark_url} className="buyer-icon" />
  );
  const heroImage = <OfferImage src={cover} className="buyer-hero-image" />;
  const gallery =
    item.gallery_urls.length > 0 ? (
      <BuyerGallery urls={item.gallery_urls} />
    ) : null;
  const video = <OfferVideo src={item.video_url} poster={cover} />;

  const nameline = (
    <div className="buyer-nameline">
      {icon}
      <h1 className="buyer-title">{item.name}</h1>
    </div>
  );

  const seller = (
    <p className="buyer-seller">
      Sold by <b>{item.seller_name}</b>
    </p>
  );

  const description = <p className="buyer-description">{item.description}</p>;

  const purchase = (
    <form
      className="buyer-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (unknown) void retry();
        else void start();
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
            disabled={preview || checkingCoupon || !coupon.trim()}
          >
            {checkingCoupon ? 'Checking…' : 'Apply'}
          </button>
        </div>
        {appliedCoupon && discount !== null ? (
          <p className="buyer-coupon-ok">
            Code {appliedCoupon} applied ·{' '}
            {formatMoney(discount, item.currency)} off
          </p>
        ) : null}
        {couponError ? (
          <p className="buyer-coupon-error">{couponError}</p>
        ) : null}
      </details>

      {error ? <ErrorBanner message={error} /> : null}
      {unknown ? (
        <p className="buyer-note buyer-retry-note" data-buyer-retry-note>
          The seller’s service could not be reached. Try again.
        </p>
      ) : null}
      {paused ? (
        <div className="buyer-paused" data-buyer-paused>
          <b>BUYING IS PAUSED</b>
          <span>
            {item.on_sale && !item.on_sale.on_sale
              ? item.on_sale.reason
              : !item.available
                ? (item.unavailable_reason ??
                  "the seller's service is not answering")
                : 'No payment can be taken right now.'}
          </span>
        </div>
      ) : null}
      <button
        type="submit"
        className="buyer-buy"
        disabled={preview || starting || retrying || paused}
      >
        {unknown ? 'Try again' : paused ? 'Buy now · paused' : 'Buy now'}
      </button>
      <p className="buyer-fine">
        No account needed. By buying, you agree to the seller’s terms.
      </p>
    </form>
  );

  const pricePanel = (
    <div className="buyer-price-panel">
      <span className="label">Price</span>
      <span className="mono buyer-amount">{price}</span>
      <span className="buyer-price-note">
        One payment · access lasts {formatDuration(item.validity_seconds)} from
        claim
      </span>
    </div>
  );

  const benefits = (
    <ul className="buyer-benefits">
      <li>
        {item.quota} {item.quota_unit}, counted per call
      </li>
      <li>Starts when you claim, not when you pay</li>
      <li>One code, one buyer, no account</li>
      <li>
        <span className="mono">{endpointHost(item.endpoint_url)}</span> · Docs,
        limits and error codes
      </li>
    </ul>
  );

  const foot = (
    <footer className="buyer-foot">
      <span>Sold by {item.seller_name}</span>
      <a href="/recover">Recover purchase</a>
    </footer>
  );

  return (
    <article
      className={`buyer-offer t-${item.project.theme} acc-${item.project.accent}`}
      data-buyer-page
      data-buyer-theme={item.project.theme}
    >
      <div className="buyer-details-col">
        <div className="buyer-hero">{heroImage}</div>
        {video}
        {gallery}
        {seller}
        {nameline}
        {description}
        {pricePanel}
        {benefits}
        {purchase}
        {foot}
      </div>
    </article>
  );
}
