import { useCallback, useState } from 'react';
import type { OperatorRequestView } from '@flea-market/contracts';
import { api } from '../api';
import { Empty, ErrorBanner, Loading, TableWrap } from '../components';
import { formatDate } from '../format';
import { useRemote } from '../useRemote';

const TOKEN_KEY = 'flea-market.operator-token';

function readToken(): string {
  try {
    return window.sessionStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

function storeToken(value: string): void {
  try {
    if (value) window.sessionStorage.setItem(TOKEN_KEY, value);
    else window.sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage can be blocked; the token still works for this page view.
  }
}

function kindLabel(kind: OperatorRequestView['kind']): string {
  return kind === 'verification' ? 'Verification' : 'Support';
}

function OperatorBoard({
  token,
  onCloseToken,
}: {
  token: string;
  onCloseToken: () => void;
}) {
  const load = useCallback(() => api.operatorRequests(token), [token]);
  const remote = useRemote(load);
  const requests = remote.data?.requests ?? [];
  const attention = requests.filter(
    (request) => request.state === 'Needs attention',
  );

  return (
    <>
      <header className="operator-head">
        <div>
          <p className="label">operator console</p>
          <h1>Requests</h1>
          <p className="muted">
            {requests.length} open · {attention.length} needs attention
          </p>
        </div>
        <div className="actions">
          <button
            type="button"
            className="secondary"
            onClick={remote.reload}
            disabled={remote.loading}
          >
            {remote.loading ? 'Reading…' : 'Refresh'}
          </button>
          <button type="button" className="secondary" onClick={onCloseToken}>
            Close token
          </button>
        </div>
      </header>

      {remote.error ? <ErrorBanner message={remote.error} /> : null}
      {remote.loading ? <Loading label="Reading requests…" /> : null}
      {remote.data !== null && !remote.loading && requests.length === 0 ? (
        <Empty>No open requests. Nothing needs attention.</Empty>
      ) : null}

      {requests.length > 0 ? (
        <TableWrap>
          <table className="operator-table" data-operator-requests>
            <thead>
              <tr>
                <th>Kind</th>
                <th>Creator</th>
                <th>Request</th>
                <th>State</th>
                <th>Next step</th>
                <th>Since</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((request) => (
                <tr key={`${request.kind}-${request.id}`}>
                  <td data-label="kind">{kindLabel(request.kind)}</td>
                  <td data-label="creator">
                    {request.creator_name ?? request.creator_id.slice(0, 8)}
                  </td>
                  <td className="mono" data-label="request">
                    {request.subject}
                  </td>
                  <td data-label="state">
                    <span
                      className="operator-state"
                      data-state={
                        request.state === 'Needs attention'
                          ? 'attention'
                          : 'waiting'
                      }
                    >
                      {request.state}
                    </span>
                  </td>
                  <td data-label="next step">{request.next_step}</td>
                  <td className="mono" data-label="since">
                    {formatDate(request.occurred_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ) : null}

      <p className="operator-foot">
        Subjects are masked. This page never shows a provider secret or a buyer
        email.
      </p>
    </>
  );
}

/**
 * The operator side of the request queue. It reads across creators, shows the
 * masked subject only, and offers no write action: verification and support
 * are handled in the provider and support tools the operator already has.
 */
export function OperatorRequestsPage() {
  const [token, setToken] = useState(readToken);
  const [entered, setEntered] = useState(token);
  const [problem, setProblem] = useState<string | null>(null);

  if (!token) {
    return (
      <main className="operator">
        <section className="operator-signin">
          <p className="label">operator console</p>
          <h1>Requests</h1>
          <p className="muted">
            Verification and support requests across creators. The token opens
            this page only; it is kept for this browser session.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const next = entered.trim();
              if (!next) {
                setProblem('Enter the operator token.');
                return;
              }
              setProblem(null);
              storeToken(next);
              setToken(next);
            }}
          >
            <label>
              Operator token
              <input
                type="password"
                value={entered}
                onChange={(event) => setEntered(event.target.value)}
                autoComplete="off"
                required
              />
            </label>
            {problem ? <ErrorBanner message={problem} /> : null}
            <div className="actions">
              <button type="submit">Open requests</button>
            </div>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="operator">
      <OperatorBoard
        token={token}
        onCloseToken={() => {
          storeToken('');
          setToken('');
          setEntered('');
        }}
      />
    </main>
  );
}
