import { useCallback } from 'react';
import type { EntitlementView, ProjectView } from '@flea-market/contracts';
import { api } from '../api';
import {
  Empty,
  ErrorBanner,
  Loading,
  ProjectStrip,
  Status,
  TableWrap,
} from '../components';
import { formatDate } from '../format';
import { useRemote } from '../useRemote';

function budget(entitlement: EntitlementView): string {
  const line = `${entitlement.used} / ${entitlement.quota} · ${entitlement.remaining} left`;
  // A hold is neither used nor left, so without it the three numbers do not
  // add up to the quota and the row looks wrong to anyone who checks.
  return entitlement.held > 0 ? `${line} · ${entitlement.held} held` : line;
}

function barWidth(entitlement: EntitlementView): number {
  if (entitlement.quota <= 0) return 0;
  return Math.min(
    100,
    Math.max(0, (entitlement.used / entitlement.quota) * 100),
  );
}

/** The buyer reference, masked to the design's `A3F2 ••••` shape. */
function buyerMask(ref: string | null | undefined): string {
  if (!ref) return '—';
  const tail = ref.replace(/[^0-9a-f]/gi, '').slice(-8);
  return tail ? `${tail.slice(0, 4).toUpperCase()} ••••` : ref;
}

/** One verifiable sum per band keeps a long receipt honest (§8). */
function footer(rows: readonly EntitlementView[]): {
  used: number;
  quota: number;
  percent: number;
} {
  const used = rows.reduce((sum, row) => sum + row.used, 0);
  const quota = rows.reduce((sum, row) => sum + row.quota, 0);
  return {
    used,
    quota,
    percent: quota > 0 ? Math.round((used / quota) * 100) : 0,
  };
}

export function EntitlementsPage({
  project,
  onChange,
  embedded = false,
}: {
  project: ProjectView;
  onChange: () => void;
  embedded?: boolean;
}) {
  const load = useCallback(
    () => api.listEntitlements(project.id, 100),
    [project.id],
  );
  const entitlements = useRemote(load);
  const rows = entitlements.data ?? [];
  const totals = footer(rows);

  return (
    <section className="entitlements-section" data-entitlements="list">
      <div className="section-head">
        {embedded ? <h2>Entitlements</h2> : <h1>Entitlements</h1>}
        <button
          className="secondary"
          onClick={entitlements.reload}
          disabled={entitlements.loading}
          aria-busy={entitlements.loading}
        >
          {entitlements.loading ? 'Reading…' : 'Refresh'}
        </button>
      </div>
      {embedded ? null : <ProjectStrip project={project} onChange={onChange} />}
      {embedded ? null : (
        <p className="lede">
          One request fills every row: budget used, what is left, and one state
          word. Green has area on this screen only. The buyer column is a masked
          reference, never an email.
        </p>
      )}

      {entitlements.error ? <ErrorBanner message={entitlements.error} /> : null}
      {entitlements.loading ? (
        <Loading label="Reading entitlements…" />
      ) : entitlements.data === null ? null : rows.length === 0 ? (
        <Empty>No entitlements yet.</Empty>
      ) : (
        <TableWrap>
          <table>
            <thead>
              <tr>
                <th>Buyer</th>
                <th>Item</th>
                <th>Budget used</th>
                <th>Window ends</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((entitlement) => (
                <tr
                  key={entitlement.id}
                  className="entitlement-row"
                  data-entitlement-id={entitlement.id}
                  data-state={entitlement.state}
                >
                  <td className="entitlement-buyer" data-label="buyer">
                    {buyerMask(entitlement.buyer_ref)}
                  </td>
                  <td className="entitlement-item" data-label="item">
                    {entitlement.slug ?? '—'}
                  </td>
                  <td data-label="budget used">
                    <div className="entitlement-budget">
                      <div
                        className={
                          entitlement.state === 'spent'
                            ? 'meter is-spent'
                            : 'meter'
                        }
                        role="progressbar"
                        aria-label="Budget used"
                        aria-valuemin={0}
                        aria-valuemax={entitlement.quota}
                        aria-valuenow={entitlement.used}
                      >
                        <i style={{ width: `${barWidth(entitlement)}%` }} />
                      </div>
                      <div className="barnum">{budget(entitlement)}</div>
                    </div>
                  </td>
                  <td className="num" data-label="window ends">
                    {formatDate(entitlement.expires_at)}
                  </td>
                  <td data-label="state">
                    <Status value={entitlement.state} />
                  </td>
                </tr>
              ))}
              <tr className="sub">
                <td colSpan={2}>
                  Across {rows.length}{' '}
                  {rows.length === 1 ? 'entitlement' : 'entitlements'}
                </td>
                <td colSpan={2}>
                  {totals.used} / {totals.quota} spent
                </td>
                <td className="r num">{totals.percent}%</td>
              </tr>
            </tbody>
          </table>
        </TableWrap>
      )}
    </section>
  );
}
