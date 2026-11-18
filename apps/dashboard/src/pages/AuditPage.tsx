import { useCallback, useState } from 'react';
import { api } from '../api';
import { Empty, ErrorBanner, Loading, TableWrap } from '../components';
import { formatDate, formatJson } from '../format';
import { useRemote } from '../useRemote';

export function AuditPage() {
  const [limit, setLimit] = useState(50);
  const load = useCallback(() => api.listAudit(limit), [limit]);
  const entries = useRemote(load);

  return (
    <section>
      <div className="section-head">
        <h1>Audit log</h1>
        <label className="inline">
          Show
          <select
            value={limit}
            onChange={(event) => setLimit(Number(event.target.value))}
          >
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </label>
      </div>
      <p className="muted">
        Append-only history of state changes for this creator account, newest
        first.
      </p>

      {entries.error ? <ErrorBanner message={entries.error} /> : null}
      {entries.loading ? (
        <Loading />
      ) : entries.data === null ? null : entries.data.length === 0 ? (
        <Empty>No audit entries yet.</Empty>
      ) : (
        <TableWrap>
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Entity</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {entries.data.map((entry) => (
                <tr key={entry.id}>
                  <td className="num">{formatDate(entry.occurred_at)}</td>
                  <td>
                    {entry.actor_type}
                    <div className="muted mono">{entry.actor_id}</div>
                  </td>
                  <td>{entry.action}</td>
                  <td>
                    {entry.entity_type}
                    <div className="muted mono">{entry.entity_id}</div>
                  </td>
                  <td>
                    <details>
                      <summary>Before / after</summary>
                      <pre>{formatJson(entry.before_state)}</pre>
                      <pre>{formatJson(entry.after_state)}</pre>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </section>
  );
}
