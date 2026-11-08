import { useCallback } from 'react';
import { api } from '../api';
import { Empty, ErrorBanner, Loading, Status } from '../components';
import { formatDate, formatMoney, shortId } from '../format';
import { useRemote } from '../useRemote';

export function OrdersPage() {
  const load = useCallback(() => api.listOrders(100), []);
  const orders = useRemote(load);

  return (
    <section>
      <div className="section-head">
        <h1>Orders</h1>
        <button className="secondary" onClick={orders.reload}>
          Refresh
        </button>
      </div>
      <p className="muted">
        Each order keeps the plan version, price and display metadata that were
        current at purchase.
      </p>

      {orders.error ? <ErrorBanner message={orders.error} /> : null}
      {orders.loading ? (
        <Loading />
      ) : orders.data === null ? null : orders.data.length === 0 ? (
        <Empty>No orders yet.</Empty>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Created</th>
              <th>Item</th>
              <th>Amount</th>
              <th>Provider</th>
              <th>Payment</th>
              <th>Fulfillment</th>
              <th>Order</th>
            </tr>
          </thead>
          <tbody>
            {orders.data.map((order) => (
              <tr key={order.id}>
                <td>{formatDate(order.created_at)}</td>
                <td>{order.slug}</td>
                <td>{formatMoney(order.price_minor, order.currency)}</td>
                <td>{order.provider}</td>
                <td>
                  <Status value={order.payment_status} />
                </td>
                <td>
                  <Status value={order.fulfillment_status} />
                </td>
                <td className="mono">{shortId(order.id)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
