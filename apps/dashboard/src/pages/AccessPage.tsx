import { useCallback } from 'react';
import type { ProjectView } from '@flea-market/contracts';
import { api } from '../api';
import { ClaimsPage } from './ClaimsPage';
import { EntitlementsPage } from './EntitlementsPage';
import { useRemote } from '../useRemote';

export function AccessPage({
  project,
  view,
  onChange,
  onChangeView,
}: {
  project: ProjectView;
  view: 'entitlements' | 'claims';
  onChange: () => void;
  onChangeView: (view: 'entitlements' | 'claims') => void;
}) {
  const load = useCallback(async () => {
    const [claims, entitlements] = await Promise.all([
      api.listClaims(project.id, 100),
      api.listEntitlements(project.id, 100),
    ]);
    return { claims, entitlements };
  }, [project.id]);
  const remote = useRemote(load);
  const claims = remote.data?.claims ?? [];
  const entitlements = remote.data?.entitlements ?? [];
  const inUse = entitlements.filter(
    (row) => row.state !== 'expired' && row.state !== 'revoked',
  ).length;
  const unclaimed = claims.filter((claim) => claim.state === 'issued').length;

  return (
    <section className="access" data-access="screen">
      <div className="phead">
        <h1>Access</h1>
        <p className="sub">
          {inUse} access in use · {unclaimed}{' '}
          {unclaimed === 1 ? 'code' : 'codes'} not claimed
        </p>
      </div>

      <div className="subtabs" role="tablist" aria-label="Access sub-views">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'entitlements'}
          className={view === 'entitlements' ? 'subtab on' : 'subtab'}
          onClick={() => onChangeView('entitlements')}
        >
          Entitlements
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'claims'}
          className={view === 'claims' ? 'subtab on' : 'subtab'}
          onClick={() => onChangeView('claims')}
        >
          Claims
        </button>
      </div>

      {view === 'entitlements' ? (
        <EntitlementsPage project={project} onChange={onChange} embedded />
      ) : (
        <ClaimsPage project={project} onChange={onChange} embedded />
      )}

      <p className="footnote access-foot">
        Expired and used-up codes stay readable. A revoked code shows who
        revoked it and when.
      </p>
    </section>
  );
}
