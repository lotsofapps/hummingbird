import { useCallback, useState } from 'react';
import type { OrderView, ProjectView } from '@flea-market/contracts';
import { api } from '../api';
import {
  Empty,
  ErrorBanner,
  Loading,
  ProjectStrip,
  Status,
} from '../components';
import { formatDate, formatMoney, shortId } from '../format';
import { useRemote } from '../useRemote';

type Chunk = { key: string; orders: OrderView[] };

type Day = { key: string; label: string; chunks: Chunk[] };

const chunkSize = 10;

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

/** A subtotal band every 8–10 rows keeps a long ledger verifiable (§8). */
function groupByDay(orders: OrderView[]): Day[] {
  const days: Day[] = [];
  const byKey = new Map<string, Day>();
  for (const order of orders) {
    const key = dayKey(order.created_at);
    let day = byKey.get(key);
    if (!day) {
      day = { key, label: dayLabel(order.created_at), chunks: [] };
      byKey.set(key, day);
      days.push(day);
    }
    let chunk = day.chunks[day.chunks.length - 1];
    if (!chunk || chunk.orders.length >= chunkSize) {
      chunk = { key: `${day.key}:${day.chunks.length}`, orders: [] };
      day.chunks.push(chunk);
    }
    chunk.orders.push(order);
  }
  return days;
}

function paidTotal(orders: readonly OrderView[]): string {
  const paid = orders.filter((order) => order.payment_status === 'paid');
  const first = paid[0] ?? orders[0];
  if (!first) return formatMoney(0, 'USD');
  const minor = paid.reduce((sum, order) => sum + order.price_minor, 0);
  return formatMoney(minor, first.currency);
}

function subtotal(orders: readonly OrderView[]): string {
  const first = orders[0];
  if (!first) return '';
  const minor = orders
    .filter((order) => order.payment_status === 'paid')
    .reduce((sum, order) => sum + order.price_minor, 0);
  return formatMoney(minor, first.currency);
}

function statusCounts(orders: readonly OrderView[]): string {
  const counts = new Map<string, number>();
  for (const order of orders) {
    counts.set(
      order.payment_status,
      (counts.get(order.payment_status) ?? 0) + 1,
    );
  }
  return [...counts.entries()]
    .map(([status, count]) => `${count} ${status}`)
    .join(' · ');
}

function validity(seconds: number): string {
  if (seconds % 86_400 === 0) {
    const days = seconds / 86_400;
    return days === 1 ? '1 day' : `${days} days`;
  }
  const hours = Math.round(seconds / 3_600);
  return hours === 1 ? '1 hour' : `${hours} hours`;
}

function sourceWord(order: OrderView): string {
  if (order.source !== 'off_platform') return order.provider;
  return order.channel ? `off-platform · ${order.channel}` : 'off-platform';
}

export function OrdersPage({
  project,
  onChange,
}: {
  project: ProjectView;
  onChange: () => void;
}) {
  const load = useCallback(() => api.listOrders(project.id, 100), [project.id]);
  const orders = useRemote(load);
  const [expanded, setExpanded] = useState<string | null>(null);

  function toggle(id: string) {
    setExpanded((current) => (current === id ? null : id));
  }

  const rows = orders.data ?? [];
  const days = groupByDay(rows);

  return (
    <section className="ledger">
      <div className="section-head">
        <h1>Orders</h1>
        <div className="ledger-total">
          {paidTotal(rows)} <span className="label">paid</span>
        </div>
        <button className="secondary" onClick={orders.reload}>
          Refresh
        </button>
      </div>
      <ProjectStrip project={project} onChange={onChange} />
      <p className="lede">
        Each order keeps the plan version, price and display metadata that were
        current at purchase. Expand a row to inspect it in place.
      </p>

      {orders.error ? <ErrorBanner message={orders.error} /> : null}
      {orders.loading ? (
        <Loading />
      ) : orders.data === null ? null : rows.length === 0 ? (
        <Empty>No orders yet.</Empty>
      ) : (
        <div className="ledger-layout">
          <div className="ledger-main">
            <table>
              <thead>
                <tr>
                  <th>Order</th>
                  <th className="col-item">Item</th>
                  <th className="col-provider">Provider</th>
                  <th className="col-time">Time</th>
                  <th>Status</th>
                  <th className="r">Amount</th>
                </tr>
              </thead>
              {days.map((day) => (
                <tbody key={day.key}>
                  <tr className="day">
                    <td colSpan={6}>{day.label}</td>
                  </tr>
                  {day.chunks.map((chunk) => (
                    <OrdersChunk
                      key={chunk.key}
                      orders={chunk.orders}
                      expanded={expanded}
                      onToggle={toggle}
                    />
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          <aside className="annotation" aria-label="Ledger notes">
            <span className="tick" aria-hidden="true" />
            <p>Daily subtotals keep the ledger verifiable: one sum per band.</p>
            <p>Select a row to see its order details in place.</p>
          </aside>
        </div>
      )}
    </section>
  );
}

function OrdersChunk({
  orders,
  expanded,
  onToggle,
}: {
  orders: readonly OrderView[];
  expanded: string | null;
  onToggle: (id: string) => void;
}) {
  return (
    <>
      {orders.map((order) => {
        const open = expanded === order.id;
        const detailId = `order-detail-${order.id}`;
        const className =
          order.payment_status === 'failed'
            ? 'ledger-row is-failed'
            : open
              ? 'ledger-row is-selected'
              : 'ledger-row';
        return (
          <FragmentRow
            key={order.id}
            order={order}
            open={open}
            detailId={detailId}
            className={className}
            onToggle={onToggle}
          />
        );
      })}
      <tr className="sub">
        <td>Subtotal</td>
        <td colSpan={3}>{statusCounts(orders)}</td>
        <td />
        <td className="r num">{subtotal(orders)}</td>
      </tr>
    </>
  );
}

function FragmentRow({
  order,
  open,
  detailId,
  className,
  onToggle,
}: {
  order: OrderView;
  open: boolean;
  detailId: string;
  className: string;
  onToggle: (id: string) => void;
}) {
  return (
    <>
      <tr className={className}>
        <td className="id">
          <button
            type="button"
            className="row-toggle"
            aria-expanded={open}
            aria-controls={detailId}
            onClick={() => onToggle(order.id)}
          >
            {shortId(order.id)}
          </button>
        </td>
        <td className="col-item">
          {order.display_metadata.name || order.slug}
          <div className="muted mono">{order.slug}</div>
        </td>
        <td className="col-provider by">{sourceWord(order)}</td>
        <td className="col-time num">{timeLabel(order.created_at)}</td>
        <td>
          <Status value={order.payment_status} />
        </td>
        <td className="r num">
          {formatMoney(order.price_minor, order.currency)}
        </td>
      </tr>
      {open ? (
        <tr className="row-detail" id={detailId}>
          <td colSpan={6}>
            <div className="row-detail-inner">
              <p className="label">Order {shortId(order.id)} details</p>
              <div className="detail-grid">
                <div>
                  <span>Item</span>
                  {order.display_metadata.name || order.slug}
                </div>
                <div>
                  <span>Plan version</span>
                  {shortId(order.plan_version_id)}
                </div>
                <div>
                  <span>Product ref</span>
                  {order.product_ref}
                </div>
                <div>
                  <span>
                    {order.source === 'off_platform' ? 'Source' : 'Provider'}
                  </span>
                  {sourceWord(order)}
                </div>
                {order.ticket_state ? (
                  <div>
                    <span>Ticket</span>
                    {order.ticket_state}
                  </div>
                ) : null}
                <div>
                  <span>Quota</span>
                  {order.quota} {order.quota_unit}
                </div>
                <div>
                  <span>Valid for</span>
                  {validity(order.validity_seconds)}
                </div>
                <div>
                  <span>Delivery</span>
                  <Status value={order.fulfillment_status} />
                </div>
                <div>
                  <span>Created</span>
                  {formatDate(order.created_at)}
                </div>
              </div>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}
