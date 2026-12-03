import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ProjectView } from '@flea-market/contracts';
import { api } from '../api';
import {
  Empty,
  ErrorBanner,
  Loading,
  ProjectStrip,
  TableWrap,
} from '../components';
import { formatDate, formatJson } from '../format';
import { useRemote } from '../useRemote';

export function AuditPage({
  project,
  onChange,
}: {
  project: ProjectView;
  onChange: () => void;
}) {
  const [limit, setLimit] = useState(50);
  const load = useCallback(
    () => api.listAudit(project.id, limit),
    [project.id, limit],
  );
  const entries = useRemote(load);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = useMemo(
    () => entries.data?.find((entry) => entry.id === selectedId) ?? null,
    [entries.data, selectedId],
  );

  // Escape closes; ArrowUp/Down moves the selection (§9.3). A focused form
  // control keeps its own arrow-key behaviour.
  useEffect(() => {
    if (!selectedId) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setSelectedId(null);
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, select, textarea, option')) return;
      event.preventDefault();
      const list = entries.data ?? [];
      const index = list.findIndex((entry) => entry.id === selectedId);
      if (index < 0) return;
      const next =
        event.key === 'ArrowDown'
          ? Math.min(index + 1, list.length - 1)
          : Math.max(index - 1, 0);
      setSelectedId(list[next]?.id ?? null);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [entries.data, selectedId]);

  return (
    <section>
      <div className="section-head">
        <h1>Audit log</h1>
        <label className="inline">
          Show
          <select
            className="mono"
            value={limit}
            onChange={(event) => setLimit(Number(event.target.value))}
          >
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </label>
      </div>
      <ProjectStrip project={project} onChange={onChange} />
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
        <div
          className={
            selected ? 'audit-layout audit-layout-open' : 'audit-layout'
          }
        >
          <div className="audit-table-col">
            <TableWrap>
              <table className="audit-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Entity</th>
                    <th className="cell-action">
                      <span className="sr-only">Before and after state</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {entries.data.map((entry) => (
                    <tr
                      key={entry.id}
                      className={entry.id === selectedId ? 'is-selected' : ''}
                      data-audit-row={entry.id}
                      tabIndex={0}
                      onClick={() => setSelectedId(entry.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setSelectedId(entry.id);
                        }
                      }}
                    >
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
                      <td className="cell-action">
                        <button
                          type="button"
                          className="quiet"
                          aria-label={`Inspect ${entry.action} (before and after state)`}
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedId(entry.id);
                          }}
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </div>

          {selected ? (
            <aside
              className="audit-inspector"
              aria-label="Audit entry"
              data-audit-inspector
            >
              <div className="audit-inspector-head">
                <span className="label">audit entry</span>
                <button
                  type="button"
                  className="quiet"
                  onClick={() => setSelectedId(null)}
                >
                  Close
                </button>
              </div>
              <dl className="audit-meta">
                <div>
                  <dt>Time</dt>
                  <dd className="num">{formatDate(selected.occurred_at)}</dd>
                </div>
                <div>
                  <dt>Actor</dt>
                  <dd>
                    {selected.actor_type} ·{' '}
                    <span className="mono">{selected.actor_id}</span>
                  </dd>
                </div>
                <div>
                  <dt>Action</dt>
                  <dd>{selected.action}</dd>
                </div>
                <div>
                  <dt>Entity</dt>
                  <dd>
                    {selected.entity_type} ·{' '}
                    <span className="mono">{selected.entity_id}</span>
                  </dd>
                </div>
              </dl>
              <p className="label audit-side-label">before</p>
              <pre className="audit-json" data-audit-side="before">
                {formatJson(selected.before_state)}
              </pre>
              <p className="label audit-side-label">after</p>
              <pre className="audit-json" data-audit-side="after">
                {formatJson(selected.after_state)}
              </pre>
            </aside>
          ) : null}
        </div>
      )}
    </section>
  );
}
