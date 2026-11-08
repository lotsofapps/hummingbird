import { useCallback, useState } from 'react';
import type { BalanceView } from '@flea-market/contracts';
import { api, errorMessage } from '../api';
import { Empty, ErrorBanner, Loading, Status } from '../components';
import { formatDate, shortId } from '../format';
import { useRemote } from '../useRemote';

type BalanceState =
  | { kind: 'loading' }
  | { kind: 'ready'; balance: BalanceView }
  | { kind: 'error'; message: string };

export function EntitlementsPage() {
  const load = useCallback(() => api.listEntitlements(100), []);
  const entitlements = useRemote(load);
  const [balances, setBalances] = useState<Record<string, BalanceState>>({});

  async function checkBalance(id: string) {
    setBalances((current) => ({ ...current, [id]: { kind: 'loading' } }));
    try {
      const balance = await api.balance(id);
      setBalances((current) => ({
        ...current,
        [id]: { kind: 'ready', balance },
      }));
    } catch (failure) {
      setBalances((current) => ({
        ...current,
        [id]: { kind: 'error', message: errorMessage(failure) },
      }));
    }
  }

  return (
    <section>
      <div className="section-head">
        <h1>Entitlements</h1>
        <button className="secondary" onClick={entitlements.reload}>
          Refresh
        </button>
      </div>
      <p className="muted">
        Balance is read from the budget ledger. Held units are open
        authorizations that are not settled yet.
      </p>

      {entitlements.error ? <ErrorBanner message={entitlements.error} /> : null}
      {entitlements.loading ? (
        <Loading />
      ) : entitlements.data === null ? null : entitlements.data.length === 0 ? (
        <Empty>No entitlements yet.</Empty>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Entitlement</th>
              <th>Order</th>
              <th>Quota</th>
              <th>Expires</th>
              <th>Revoked</th>
              <th>Balance</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {entitlements.data.map((entitlement) => {
              const state = balances[entitlement.id];
              return (
                <tr key={entitlement.id}>
                  <td className="mono">{shortId(entitlement.id)}</td>
                  <td className="mono">
                    {entitlement.order_id ? shortId(entitlement.order_id) : '—'}
                  </td>
                  <td>{entitlement.quota}</td>
                  <td>{formatDate(entitlement.expires_at)}</td>
                  <td>{formatDate(entitlement.revoked_at)}</td>
                  <td>
                    {!state ? (
                      '—'
                    ) : state.kind === 'loading' ? (
                      'Loading…'
                    ) : state.kind === 'error' ? (
                      <span className="negative">{state.message}</span>
                    ) : (
                      <span>
                        {state.balance.remaining} remaining ·{' '}
                        {state.balance.held} held ·{' '}
                        <Status value={state.balance.state} />
                      </span>
                    )}
                  </td>
                  <td className="numeric">
                    <button
                      className="secondary"
                      onClick={() => void checkBalance(entitlement.id)}
                    >
                      Check balance
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
