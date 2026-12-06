import { useCallback, useState } from 'react';
import type {
  ClaimView,
  EntitlementView,
  OrderView,
  ProjectView,
} from '@flea-market/contracts';
import { api } from '../api';
import { Empty, ErrorBanner, Loading, Status } from '../components';
import { formatDate, formatMoney, shortId } from '../format';
import { useRemote } from '../useRemote';

type Day = { key: string; label: string; orders: OrderView[] };

function dayKey(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function dayLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

function timeLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function groupByDay(orders: OrderView[]): Day[] {
  const days: Day[] = [];
  const byKey = new Map<string, Day>();
  for (const order of orders) {
    const key = dayKey(order.created_at);
    let day = byKey.get(key);
    if (!day) {
      day = { key, label: dayLabel(order.created_at), orders: [] };
      byKey.set(key, day);
      days.push(day);
    }
    day.orders.push(order);
  }
  return days;
}

function sum(orders: readonly OrderView[], status?: string): number {
  return orders
    .filter((order) => !status || order.payment_status === status)
    .reduce((total, order) => total + order.price_minor, 0);
}

function currencyOf(orders: readonly OrderView[]): string {
  return orders[0]?.currency ?? 'USD';
}

function paymentStatus(order: OrderView): { value: string; label: string } {
  if (order.payment_status === 'paid') {
    return order.fulfillment_status === 'pending_confirmation'
      ? { value: 'paid-awaiting', label: 'Paid · awaiting fulfilment' }
      : { value: 'paid', label: 'Paid' };
  }
  if (order.payment_status === 'pending') {
    return { value: 'awaiting', label: 'Awaiting payment' };
  }
  return { value: 'failed', label: 'Payment failed' };
}

function fulfilmentWord(order: OrderView): string {
  return order.fulfillment_status.replaceAll('_', ' ');
}

function sourceWord(order: OrderView): string {
  if (order.source !== 'off_platform') return order.provider;
  return order.channel ? `off-platform · ${order.channel}` : 'off-platform';
}

function buyerMask(ref: string | null | undefined): string {
  if (!ref) return '—';
  const tail = ref.replace(/[^0-9a-f]/gi, '').slice(-8);
  return tail ? `${tail.slice(0, 4).toUpperCase()} ••••` : ref;
}

function supportUrl(): string | null {
  const value = import.meta.env.VITE_SUPPORT_URL as string | undefined;
  return value ? value : null;
}

type SalesData = {
  orders: OrderView[];
  claims: ClaimView[];
  entitlements: EntitlementView[];
};

export function SalesPage({
  project,
  onOpenClaims,
}: {
  project: ProjectView;
  onOpenClaims: () => void;
}) {
  const load = useCallback(async (): Promise<SalesData> => {
    const [orders, claims, entitlements] = await Promise.all([
      api.listOrders(project.id, 100),
      api.listClaims(project.id, 100),
      api.listEntitlements(project.id, 100),
    ]);
    return { orders, claims, entitlements };
  }, [project.id]);
  const remote = useRemote(load);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const data = remote.data;
  const orders = data?.orders ?? [];
  const days = groupByDay(orders);
  const selected = orders.find((order) => order.id === selectedId) ?? null;
  const totalPaid = sum(orders, 'paid');
  const totalAwaiting = sum(orders, 'pending');
  const currency = currencyOf(orders);

  return (
    <section className="sales" data-sales="screen">
      <div className="phead">
        <h1>Sales</h1>
        <p className="sub">
          {orders.length} {orders.length === 1 ? 'order' : 'orders'} ·{' '}
          {formatMoney(totalPaid, currency)} paid ·{' '}
          {formatMoney(totalAwaiting, currency)} awaiting
        </p>
      </div>

      {remote.error ? <ErrorBanner message={remote.error} /> : null}
      {remote.loading && data === null ? <Loading /> : null}
      {data !== null && orders.length === 0 ? (
        <Empty>No orders yet.</Empty>
      ) : null}

      {data !== null && orders.length > 0 ? (
        <div className="sales-layout">
          <div className="sales-main">
            <div className="table-wrap">
              <table className="table sales-ledger">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Offer</th>
                    <th>Buyer</th>
                    <th>Provider</th>
                    <th>Time</th>
                    <th className="r">Amount</th>
                    <th>Payment</th>
                    <th>Fulfilment</th>
                  </tr>
                </thead>
                {days.map((day) => (
                  <tbody key={day.key}>
                    <tr className="day">
                      <td colSpan={8}>{day.label}</td>
                    </tr>
                    <SalesRows
                      orders={day.orders}
                      claims={data.claims}
                      entitlements={data.entitlements}
                      selectedId={selectedId}
                      onSelect={setSelectedId}
                    />
                    <tr className="sub">
                      <td colSpan={2}>
                        Subtotal ·{' '}
                        {
                          day.orders.filter(
                            (order) => order.payment_status === 'paid',
                          ).length
                        }{' '}
                        paid ·{' '}
                        {
                          day.orders.filter(
                            (order) => order.payment_status === 'pending',
                          ).length
                        }{' '}
                        awaiting
                      </td>
                      <td colSpan={3} />
                      <td className="r mono">
                        {formatMoney(sum(day.orders), currencyOf(day.orders))}
                      </td>
                      <td colSpan={2} />
                    </tr>
                  </tbody>
                ))}
              </table>
            </div>
            <p className="footnote sales-foot">
              All times are shown in your local time. Day totals include every
              order, paid or not.
            </p>
          </div>
          <aside className="sales-inspector" aria-label="Order inspector">
            {selected ? (
              <SaleInspector
                order={selected}
                claim={
                  data.claims.find((claim) => claim.order_id === selected.id) ??
                  null
                }
                entitlement={
                  data.entitlements.find(
                    (entitlement) => entitlement.order_id === selected.id,
                  ) ?? null
                }
                onOpenClaims={onOpenClaims}
              />
            ) : (
              <p className="inspector-empty">
                Select a row to inspect the order. The page stays where it is.
              </p>
            )}
          </aside>
        </div>
      ) : null}
    </section>
  );
}

function SalesRows({
  orders,
  claims,
  entitlements,
  selectedId,
  onSelect,
}: {
  orders: readonly OrderView[];
  claims: readonly ClaimView[];
  entitlements: readonly EntitlementView[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <>
      {orders.map((order) => {
        const entitlement = entitlements.find(
          (row) => row.order_id === order.id,
        );
        const claim = claims.find((row) => row.order_id === order.id);
        const payment = paymentStatus(order);
        return (
          <tr
            key={order.id}
            className={
              selectedId === order.id ? 'ledger-row is-selected' : 'ledger-row'
            }
            data-order-row={order.id}
            aria-selected={selectedId === order.id}
            tabIndex={0}
            onClick={() => onSelect(order.id)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onSelect(order.id);
              }
            }}
          >
            <td className="mono sale-order">
              {shortId(order.id)}
              {claim ? <span className="row-mark">claim</span> : null}
            </td>
            <td className="sale-offer">
              {order.display_metadata.name || order.slug}
              <div className="muted mono">{order.slug}</div>
            </td>
            <td className="mono muted sale-buyer">
              {buyerMask(entitlement?.buyer_ref ?? null)}
            </td>
            <td className="sale-provider">{sourceWord(order)}</td>
            <td className="mono sale-time">{timeLabel(order.created_at)}</td>
            <td className="mono r sale-amount">
              {formatMoney(order.price_minor, order.currency)}
            </td>
            <td className="sale-payment">
              <Status value={payment.value} label={payment.label} />
            </td>
            <td className="mono fulfilment sale-fulfilment">
              {fulfilmentWord(order)}
            </td>
          </tr>
        );
      })}
    </>
  );
}

function SaleInspector({
  order,
  claim,
  entitlement,
  onOpenClaims,
}: {
  order: OrderView;
  claim: ClaimView | null;
  entitlement: EntitlementView | null;
  onOpenClaims: () => void;
}) {
  const quote = useRemote(
    useCallback(
      () =>
        api.quoteFees({
          price_minor: order.price_minor,
          currency: order.currency,
        }),
      [order.price_minor, order.currency],
    ),
  );
  const fee = quote.data?.quotes.find(
    (entry) => entry.provider === order.provider,
  );
  const payment = paymentStatus(order);
  const support = supportUrl();
  const money = fee
    ? `Buyer pays ${formatMoney(order.price_minor, order.currency)}. ${
        order.provider === 'paddle'
          ? 'Paddle'
          : order.provider === 'stripe'
            ? 'Stripe'
            : order.provider
      } keeps ${formatMoney(fee.fee_minor, order.currency)}. You receive ${formatMoney(
        fee.net_minor,
        order.currency,
      )}. That is ${(fee.effective_bps / 100).toFixed(1)}% of the sale.`
    : `Buyer pays ${formatMoney(order.price_minor, order.currency)}. Fees are not available right now.`;

  return (
    <div className="inspector-body" data-sales-inspector>
      <p className="k">Order {shortId(order.id)}</p>
      <dl className="inspector-facts">
        <div>
          <dt>Offer</dt>
          <dd>
            {order.display_metadata.name || order.slug}
            <span className="muted mono">
              {' '}
              · {shortId(order.plan_version_id)}
            </span>
          </dd>
        </div>
        <div>
          <dt>Buyer ref</dt>
          <dd className="mono">{buyerMask(entitlement?.buyer_ref)}</dd>
        </div>
        <div>
          <dt>Payment</dt>
          <dd>
            <Status value={payment.value} label={payment.label} />
          </dd>
        </div>
        <div>
          <dt>Fulfilment</dt>
          <dd className="mono">{order.fulfillment_status}</dd>
        </div>
        <div>
          <dt>Claim</dt>
          <dd className="mono">{claim ? claim.state : 'none'}</dd>
        </div>
        <div>
          <dt>Access</dt>
          <dd>
            {entitlement
              ? `${entitlement.used} / ${entitlement.quota} · ${entitlement.state.replaceAll('_', ' ')}`
              : 'none'}
          </dd>
        </div>
        <div>
          <dt>{order.source === 'off_platform' ? 'Source' : 'Provider'}</dt>
          <dd>{sourceWord(order)}</dd>
        </div>
        {order.ticket_state ? (
          <div>
            <dt>Ticket</dt>
            <dd className="mono">{order.ticket_state}</dd>
          </div>
        ) : null}
        <div>
          <dt>Placed</dt>
          <dd className="mono">{formatDate(order.created_at)}</dd>
        </div>
      </dl>
      <p className="money-block">
        {order.source === 'off_platform'
          ? `Buyer paid ${formatMoney(order.price_minor, order.currency)} off-platform. The platform did not process this payment and takes no fee.`
          : money}
      </p>
      <div className="inspector-actions">
        {claim ? (
          <button type="button" className="secondary" onClick={onOpenClaims}>
            View claim
          </button>
        ) : (
          <>
            <button
              type="button"
              className="secondary"
              onClick={() =>
                void navigator.clipboard.writeText(order.id).catch(() => {})
              }
            >
              Copy order id
            </button>
            {support ? <a href={support}>Contact support</a> : null}
          </>
        )}
      </div>
    </div>
  );
}
