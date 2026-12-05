import { useCallback } from 'react';
import type {
  ClaimView,
  EntitlementView,
  OrderView,
  ProjectView,
} from '@flea-market/contracts';
import { api } from '../api';
import { CopyBuyLink, Loading, Status } from '../components';
import { formatMoney, pluralize, shortId } from '../format';
import { useRemote } from '../useRemote';

type Today = {
  orders: OrderView[];
  claims: ClaimView[];
  entitlements: EntitlementView[];
  paidWeekMinor: number;
  feeMinor: number | null;
  currency: string;
};

const day = 86_400_000;

function sameDay(value: string, now: Date): boolean {
  const date = new Date(value);
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

function withinWeek(value: string, now: Date): boolean {
  const date = new Date(value);
  return (
    !Number.isNaN(date.getTime()) && now.getTime() - date.getTime() < 7 * day
  );
}

function timeLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
      });
}

function shortDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function money(minor: number, currency: string): string {
  return formatMoney(minor, currency);
}

/** A masked buyer reference, never an email. */
function buyerMask(ref: string | null): string {
  if (!ref) return '—';
  const tail = ref.replace(/[^0-9a-f]/gi, '').slice(-8);
  return tail ? `${tail.slice(0, 4).toUpperCase()} ••••` : ref;
}

function orderStatus(order: OrderView): { value: string; label: string } {
  if (order.payment_status === 'paid') {
    return order.fulfillment_status === 'pending_confirmation'
      ? { value: 'paid-awaiting', label: 'Paid · awaiting fulfilment' }
      : { value: 'paid', label: 'Paid' };
  }
  if (order.payment_status === 'pending') {
    return { value: 'awaiting', label: 'Awaiting payment' };
  }
  return { value: order.payment_status, label: 'Payment failed' };
}

function supportUrl(): string | null {
  const value = import.meta.env.VITE_SUPPORT_URL as string | undefined;
  return value ? value : null;
}

export function TodayPage({
  project,
  buyUrl,
  onAllSales,
}: {
  project: ProjectView;
  buyUrl: string | null;
  onAllSales: () => void;
}) {
  const load = useCallback(async (): Promise<Today> => {
    const [orders, claims, entitlements] = await Promise.all([
      api.listOrders(project.id, 100),
      api.listClaims(project.id, 100),
      api.listEntitlements(project.id, 100),
    ]);
    const now = new Date();
    const thisWeek = orders.filter(
      (order) =>
        order.payment_status === 'paid' && withinWeek(order.created_at, now),
    );
    const paidWeekMinor = thisWeek.reduce(
      (sum, order) => sum + order.price_minor,
      0,
    );
    const currency = orders[0]?.currency ?? 'USD';
    let feeMinor: number | null = null;
    if (paidWeekMinor > 0) {
      try {
        const quote = await api.quoteFees({
          price_minor: paidWeekMinor,
          currency,
        });
        feeMinor = quote.quotes[0]?.fee_minor ?? null;
      } catch {
        feeMinor = null;
      }
    }
    return {
      orders,
      claims,
      entitlements,
      paidWeekMinor,
      feeMinor,
      currency,
    };
  }, [project.id]);
  const remote = useRemote(load);
  const data = remote.data;

  if (remote.loading && data === null)
    return <Loading label="Reading today…" />;
  if (data === null) return <Loading label="Reading today…" />;

  const now = new Date();
  const paidToday = data.orders.filter(
    (order) =>
      order.payment_status === 'paid' && sameDay(order.created_at, now),
  );
  const paidTodayMinor = paidToday.reduce(
    (sum, order) => sum + order.price_minor,
    0,
  );
  const awaiting = data.orders.filter(
    (order) => order.payment_status === 'pending',
  );
  const awaitingMinor = awaiting.reduce(
    (sum, order) => sum + order.price_minor,
    0,
  );
  const activeAccess = data.entitlements.filter(
    (entitlement) =>
      entitlement.state !== 'expired' && entitlement.state !== 'revoked',
  );
  const unclaimed = data.claims.filter((claim) => claim.state === 'issued');
  const pendingPaid = data.orders.find(
    (order) =>
      order.payment_status === 'paid' &&
      order.fulfillment_status === 'pending_confirmation',
  );
  const weekOrders = data.orders.filter((order) =>
    withinWeek(order.created_at, now),
  );
  const weekPaid = weekOrders.filter(
    (order) => order.payment_status === 'paid',
  ).length;
  const support = supportUrl();

  return (
    <section className="today" data-today="screen">
      <p className="today-date">
        {now
          .toLocaleDateString(undefined, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          })
          .toUpperCase()}
      </p>
      <div className="phead">
        <h1>Today</h1>
        <p className="sub">Your shop is live.</p>
      </div>

      <div className="numbers">
        <div className="n">
          <b>{money(paidTodayMinor, data.currency)}</b>
          <span>Paid today</span>
        </div>
        <div className="n">
          <b>{money(awaitingMinor, data.currency)}</b>
          <span>Awaiting payment · {awaiting.length}</span>
        </div>
        <div className="n">
          <b>{activeAccess.length}</b>
          <span>Access in use</span>
        </div>
        <div className="n">
          <b>{weekOrders.length}</b>
          <span>Orders this week</span>
        </div>
      </div>

      <div className="grid cols-2 today-grid">
        <div className="today-left">
          {pendingPaid ? (
            <aside className="warnbox wait" data-warning="operator">
              <span className="ico" aria-hidden="true">
                !
              </span>
              <div>
                <h2>A paid order is waiting for fulfilment</h2>
                <p>
                  Order {shortId(pendingPaid.id)} is paid. We are still
                  confirming fulfilment with your service and retry every
                  minute. Hummingbird owns this step. <b>No action from you.</b>{' '}
                  {support ? <a href={support}>Contact support</a> : null}
                </p>
              </div>
            </aside>
          ) : null}

          <div className="panel">
            <p className="k">Your buy link</p>
            <div className="linkfield">
              <span className="url">{buyUrl ?? 'No published offer yet'}</span>
              {buyUrl ? <CopyBuyLink url={buyUrl} label="Copy" /> : null}
            </div>
            <p className="footnote">
              Send this to buyers. They need no account. Every order on this
              page came from it.
            </p>
          </div>

          <div className="recent">
            <div className="recent-head">
              <h2>Recent sales</h2>
              <button type="button" className="quiet" onClick={onAllSales}>
                All sales →
              </button>
            </div>
            {data.orders.length === 0 ? (
              <p className="muted">No sales yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="table sales-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Offer</th>
                      <th>Buyer</th>
                      <th>Time</th>
                      <th className="r">Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.orders.slice(0, 7).map((order) => {
                      const entitlement = data.entitlements.find(
                        (row) => row.order_id === order.id,
                      );
                      const status = orderStatus(order);
                      return (
                        <tr key={order.id} className="sale-row">
                          <td className="mono sale-order">
                            {shortId(order.id)}
                          </td>
                          <td className="sale-offer">
                            {order.display_metadata.name || order.slug}
                          </td>
                          <td className="mono muted sale-buyer">
                            {buyerMask(entitlement?.buyer_ref ?? null)}
                          </td>
                          <td className="mono sale-time">
                            {timeLabel(order.created_at)}
                          </td>
                          <td className="mono r sale-amount">
                            {money(order.price_minor, order.currency)}
                          </td>
                          <td className="sale-status">
                            <Status value={status.value} label={status.label} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="today-right">
          <div className="panel">
            <p className="k">Access today</p>
            <div className="access-today">
              {activeAccess.length === 0 ? (
                <p className="muted">No access in use right now.</p>
              ) : (
                activeAccess.slice(0, 4).map((entitlement, index) => (
                  <div className="access-line" key={entitlement.id}>
                    {index > 0 ? <hr className="dash" /> : null}
                    <div className="access-head">
                      <span>
                        {buyerMask(entitlement.buyer_ref)} ·{' '}
                        {entitlement.slug ?? 'Offer'}
                      </span>
                      <span className="mono">
                        {entitlement.used} / {entitlement.quota}
                      </span>
                    </div>
                    <div className="meter">
                      <i
                        style={{
                          width: `${
                            entitlement.quota > 0
                              ? Math.min(
                                  100,
                                  (entitlement.used / entitlement.quota) * 100,
                                )
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                    <p className="footnote">
                      {entitlement.remaining} left
                      {entitlement.held > 0
                        ? ` · ${entitlement.held} held`
                        : ''}{' '}
                      · {entitlement.state.replaceAll('_', ' ')} · ends{' '}
                      {shortDate(entitlement.expires_at)}
                    </p>
                  </div>
                ))
              )}
              {unclaimed.length > 0 ? (
                <>
                  <hr className="dash" />
                  <div className="access-unclaimed">
                    <span>
                      {unclaimed.length} paid{' '}
                      {pluralize(unclaimed.length, 'code')} not claimed
                    </span>
                    <span className="mono">issued</span>
                  </div>
                </>
              ) : null}
            </div>
          </div>

          <div className="panel">
            <p className="k">This week</p>
            <dl className="kv">
              <dt>Paid</dt>
              <dd className="mono">
                {money(data.paidWeekMinor, data.currency)}
              </dd>
              <dt>Fees</dt>
              <dd className="mono">
                {data.feeMinor === null
                  ? '—'
                  : `−${money(data.feeMinor, data.currency)}`}
              </dd>
              <dt>You receive</dt>
              <dd className="mono">
                {data.feeMinor === null
                  ? money(data.paidWeekMinor, data.currency)
                  : money(data.paidWeekMinor - data.feeMinor, data.currency)}
              </dd>
              <dt>Payment rate</dt>
              <dd>
                {weekPaid} of {weekOrders.length} paid
              </dd>
            </dl>
            {weekOrders.length > weekPaid ? (
              <p className="footnote">
                {weekOrders.length - weekPaid} of {weekOrders.length} orders is
                still waiting on payment.
              </p>
            ) : null}
          </div>

          <div className="panel flat project-panel">
            <p className="k">Project</p>
            <div className="project-line">
              <b>{project.name}</b>
              <span>{project.state}</span>
            </div>
            <p className="footnote">
              {project.item_count} {pluralize(project.item_count, 'offer')} ·{' '}
              {data.orders.length} {pluralize(data.orders.length, 'sale')}.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
