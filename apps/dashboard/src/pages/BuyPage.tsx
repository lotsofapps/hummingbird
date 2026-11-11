import { useCallback, useState } from 'react';
import { api, errorMessage } from '../api';
import { ErrorBanner, Loading } from '../components';
import { formatMoney } from '../format';
import { useRemote } from '../useRemote';
import { BuyerShell } from './BuyerShell';

function validity(seconds: number): string {
  if (seconds % 86_400 === 0) {
    const days = seconds / 86_400;
    return days === 1 ? '1 day' : `${days} days`;
  }
  const hours = Math.round(seconds / 3_600);
  return hours === 1 ? '1 hour' : `${hours} hours`;
}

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

export function BuyPage({ slug }: { slug: string }) {
  const load = useCallback(() => api.publicItem(slug), [slug]);
  const item = useRemote(load);
  const [email, setEmail] = useState('');
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    if (!item.data) return;
    setStarting(true);
    setError(null);
    try {
      const checkout = await api.beginCheckout({
        sellable_item_slug: item.data.slug,
        idempotency_key: idempotencyKey,
        recovery_email: email.trim() || undefined,
      });
      window.location.assign(checkout.checkout_url);
    } catch (failure) {
      setError(errorMessage(failure));
      setStarting(false);
    }
  }

  return (
    <BuyerShell>
      {item.loading ? <Loading /> : null}
      {item.error ? <ErrorBanner message={item.error} /> : null}
      {item.data === null ? null : (
        <section className="card buyer-item">
          <img
            className="item-image"
            src={item.data.image_url}
            alt={item.data.name}
          />
          <h1>{item.data.name}</h1>
          <p>{item.data.description}</p>
          <p className="price">
            {formatMoney(item.data.price_minor, item.data.currency)}
          </p>
          <p className="muted">
            {item.data.quota} {item.data.quota_unit}, valid for{' '}
            {validity(item.data.validity_seconds)} after you claim.
          </p>

          <form
            className="checkout"
            onSubmit={(event) => {
              event.preventDefault();
              void start();
            }}
          >
            <label>
              Email (optional)
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                maxLength={320}
                autoComplete="email"
              />
            </label>
            <EmailRecoveryDisclosure />

            {error ? <ErrorBanner message={error} /> : null}
            <button type="submit" disabled={starting}>
              {starting ? 'Opening checkout…' : 'Buy now'}
            </button>
            <p className="muted">
              Payment is handled by the seller’s payment provider. You do not
              need an account.
            </p>
          </form>
        </section>
      )}
    </BuyerShell>
  );
}
