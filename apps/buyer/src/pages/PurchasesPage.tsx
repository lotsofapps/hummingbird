import { useCallback } from 'react';
import { api } from '@hummingbird/buyer-ui';
import { BuyerShell, Empty, ErrorBanner, Loading } from '@hummingbird/buyer-ui';
import { formatDate } from '@hummingbird/buyer-ui';
import { useRemote } from '@hummingbird/buyer-ui';

function state(entry: {
  payment_status: string;
  claimed_at: string | null;
  access_active: boolean;
}): string {
  if (entry.payment_status !== 'paid') return 'Payment pending';
  if (entry.access_active) return 'Access active';
  if (entry.claimed_at) return 'Access ended';
  return 'Ready to claim';
}

export function PurchasesPage() {
  const load = useCallback(() => api.purchases(), []);
  const remote = useRemote(load);
  const purchases = remote.data?.purchases ?? [];

  return (
    <BuyerShell>
      <section className="card" data-purchases-page>
        <h1>Your purchases</h1>
        <p className="muted">
          Purchases made on this browser in the last 30 days. This list is only
          a reminder: copy and save each use link when you get it. If a purchase
          is missing, recover it with your email.
        </p>

        {remote.loading ? <Loading /> : null}
        {remote.error ? <ErrorBanner message={remote.error} /> : null}

        {!remote.loading && !remote.error && purchases.length === 0 ? (
          <Empty>No purchases on this browser.</Empty>
        ) : null}

        {purchases.length > 0 ? (
          <ul className="recovery-orders">
            {purchases.map((entry) => (
              <li key={entry.order_id} className="row">
                <span>
                  {entry.offer_name}
                  <span className="muted">
                    {' '}
                    · {formatDate(entry.created_at)} · {state(entry)}
                  </span>
                </span>
                <span>
                  {entry.use_link ? (
                    <a href={entry.use_link}>Use link</a>
                  ) : null}{' '}
                  <a
                    href={`/purchase?order_id=${encodeURIComponent(entry.order_id)}`}
                  >
                    View purchase
                  </a>
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="actions">
          <a href="/recover">Recover purchase</a>
        </div>
      </section>
    </BuyerShell>
  );
}
