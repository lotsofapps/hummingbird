import { useState } from 'react';
import type { PublicItem } from '@hummingbird/contracts';
import { presentationView } from '@hummingbird/contracts';
import { api, errorMessage } from '../api';
import { ErrorBanner } from '../components';
import { formatDuration, formatMoney, providerName } from '../format';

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
    <div className="buyer-gallery" data-presentation-gallery>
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

/**
 * The composed buyer page. It takes only the public item data, so the public
 * route and the console preview render the same layouts from the same fields.
 */
export function BuyerOffer({
  item,
  linkId,
  preview = false,
}: {
  item: PublicItem;
  linkId?: string;
  preview?: boolean;
}) {
  const presentation = presentationView(item.presentation);
  const layout = presentation.layout;
  const hero = presentation.hero_url ?? (item.image_url.trim() || null);
  const [email, setEmail] = useState('');
  const [coupon, setCoupon] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [discount, setDiscount] = useState<number | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const paused = !item.purchasable;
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
    <OfferImage src={presentation.icon_url} className="buyer-icon" />
  );
  const heroImage = <OfferImage src={hero} className="buyer-hero-image" />;
  const gallery =
    presentation.gallery_urls.length > 0 ? (
      <BuyerGallery urls={presentation.gallery_urls} />
    ) : null;

  const sample = (
    <div className="buyer-sample" data-buyer-sample>
      <div>
        <span className="muted">POST</span> /v1/
        {operationOf(item.operations)}
      </div>
      <div>{'{ "input": "…" }'}</div>
      <div className="muted">→</div>
      <div>{'{ "result": "ok" }'}</div>
      <p className="label">SAMPLE REQUEST · {item.quota} PER PACK</p>
    </div>
  );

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
      {paused ? (
        <div className="buyer-paused" data-buyer-paused>
          <b>BUYING IS PAUSED</b>
          <span>No payment can be taken right now.</span>
        </div>
      ) : null}
      <button
        type="submit"
        className="buyer-buy"
        disabled={preview || starting || paused}
      >
        {paused ? 'Buy now · paused' : 'Buy now'}
      </button>
      <p className="buyer-fine">
        Payment by {providerName(item.provider)}. No account needed. By buying,
        you agree to the seller’s terms.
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

  if (layout === 'poster') {
    return (
      <article
        className="buyer-offer is-poster"
        data-buyer-page
        data-presentation-layout={layout}
      >
        <div className="buyer-poster-hero" data-presentation-hero>
          {heroImage}
          <div className="buyer-poster-caption">
            {seller}
            {nameline}
          </div>
        </div>
        <div className="buyer-details-col">
          {gallery}
          {sample}
          {description}
          {pricePanel}
          {benefits}
          {purchase}
          {foot}
        </div>
      </article>
    );
  }

  if (layout === 'split') {
    return (
      <article
        className="buyer-offer is-split"
        data-buyer-page
        data-presentation-layout={layout}
      >
        <div className="buyer-layout is-split">
          <div className="buyer-media" data-presentation-hero>
            {heroImage}
            {gallery}
          </div>
          <div className="buyer-details-col">
            {sample}
            {seller}
            {nameline}
            {description}
            {pricePanel}
            {benefits}
            {purchase}
            {foot}
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      className="buyer-offer is-classic"
      data-buyer-page
      data-presentation-layout={layout}
    >
      <div className="buyer-details-col">
        <div className="buyer-hero" data-presentation-hero>
          {heroImage}
        </div>
        {gallery}
        {sample}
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
