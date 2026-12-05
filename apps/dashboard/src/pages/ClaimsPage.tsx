import { useCallback, useState } from 'react';
import type {
  ClaimState,
  ClaimView,
  ProjectView,
} from '@flea-market/contracts';
import { api, errorMessage } from '../api';
import {
  Empty,
  ErrorBanner,
  Loading,
  ProjectStrip,
  Status,
  TableWrap,
} from '../components';
import { formatDate, pluralize, shortId } from '../format';
import { useRemote } from '../useRemote';

/**
 * The list never carries a code, so the first column cannot print one. It
 * prints a stable reference instead: four characters of the claim id and a
 * bullet run. Reveal is the only path to the code (ac-38, ac-39).
 */
function maskRef(id: string): string {
  return `${shortId(id).slice(0, 4).toUpperCase()} ••••`;
}

const chunkSize = 10;

type Reveal =
  | { kind: 'loading' }
  | { kind: 'ready'; code: string }
  | { kind: 'error'; message: string };

function budget(claim: ClaimView): string {
  return claim.remaining !== null && claim.total !== null
    ? `${claim.remaining} / ${claim.total}`
    : '—';
}

const stateOrder: ClaimState[] = ['issued', 'redeemed', 'expired', 'void'];

function stateCounts(claims: readonly ClaimView[]): string {
  const counts = new Map<ClaimState, number>();
  for (const claim of claims)
    counts.set(claim.state, (counts.get(claim.state) ?? 0) + 1);
  return stateOrder
    .filter((state) => (counts.get(state) ?? 0) > 0)
    .map((state) => `${counts.get(state)} ${state}`)
    .join(' · ');
}

/** One verifiable sum per band keeps a long receipt honest (§8). */
function bandBudget(claims: readonly ClaimView[]): string {
  const budgeted = claims.filter(
    (claim) => claim.remaining !== null && claim.total !== null,
  );
  if (budgeted.length === 0) return '—';
  const remaining = budgeted.reduce(
    (sum, claim) => sum + (claim.remaining ?? 0),
    0,
  );
  const total = budgeted.reduce((sum, claim) => sum + (claim.total ?? 0), 0);
  return `${remaining} / ${total}`;
}

export function ClaimsPage({
  project,
  onChange,
  embedded = false,
}: {
  project: ProjectView;
  onChange: () => void;
  embedded?: boolean;
}) {
  const load = useCallback(() => api.listClaims(project.id, 100), [project.id]);
  const claims = useRemote(load);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [reveals, setReveals] = useState<Record<string, Reveal>>({});

  const rows = claims.data ?? [];
  const unused = rows.filter((claim) => claim.state === 'issued').length;

  function forget(id: string) {
    setReveals((current) => {
      if (!(id in current)) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  /** Closing the row drops the revealed code; it must not linger in the DOM. */
  function toggle(id: string) {
    if (expanded === id) {
      setExpanded(null);
      forget(id);
      return;
    }
    if (expanded) forget(expanded);
    setExpanded(id);
  }

  async function reveal(id: string) {
    setReveals((current) => ({ ...current, [id]: { kind: 'loading' } }));
    try {
      const body = await api.revealClaim(project.id, id);
      setReveals((current) => ({
        ...current,
        [id]: { kind: 'ready', code: body.claim_code },
      }));
    } catch (failure) {
      setReveals((current) => ({
        ...current,
        [id]: { kind: 'error', message: errorMessage(failure) },
      }));
    }
  }

  const bands: ClaimView[][] = [];
  for (let index = 0; index < rows.length; index += chunkSize)
    bands.push(rows.slice(index, index + chunkSize));

  return (
    <section className="claims-section" data-claims="list">
      <div className="section-head">
        {embedded ? <h2>Claims</h2> : <h1>Claims</h1>}
        <div className="ledger-total">
          {rows.length}{' '}
          <span>
            {pluralize(rows.length, 'claim')} · {unused} unused
          </span>
        </div>
        <button
          className="secondary"
          onClick={claims.reload}
          disabled={claims.loading}
          aria-busy={claims.loading}
        >
          {claims.loading ? 'Reading…' : 'Refresh'}
        </button>
      </div>
      {embedded ? null : <ProjectStrip project={project} onChange={onChange} />}
      {embedded ? null : (
        <p className="lede">
          One row per claim code. The list never carries the code: open a row
          and reveal it, which writes one audit row.
        </p>
      )}

      {claims.error ? <ErrorBanner message={claims.error} /> : null}
      <p className="claim-audit-note">
        Revealing a code is recorded in the audit log and shown only until you
        close the row.
      </p>
      {claims.loading ? (
        <Loading label="Reading claims…" />
      ) : claims.data === null ? null : rows.length === 0 ? (
        <Empty>No claims yet.</Empty>
      ) : (
        <div className="ledger-layout">
          <div className="claims-main">
            <TableWrap>
              <table>
                <thead>
                  <tr>
                    <th>Claim</th>
                    <th>Order</th>
                    <th>Item</th>
                    <th>Issued</th>
                    <th>Expires</th>
                    <th>Budget</th>
                    <th>State</th>
                  </tr>
                </thead>
                {bands.map((band, bandIndex) => {
                  const from = bandIndex * chunkSize + 1;
                  const to = bandIndex * chunkSize + band.length;
                  return (
                    <tbody key={bandIndex}>
                      {band.map((claim) => (
                        <ClaimRow
                          key={claim.id}
                          claim={claim}
                          open={expanded === claim.id}
                          reveal={reveals[claim.id]}
                          onToggle={toggle}
                          onReveal={reveal}
                        />
                      ))}
                      <tr className="sub">
                        <td>
                          Rows {from}–{to}
                        </td>
                        <td colSpan={3}>{stateCounts(band)}</td>
                        <td className="r num">{bandBudget(band)}</td>
                        <td />
                        <td />
                      </tr>
                    </tbody>
                  );
                })}
              </table>
            </TableWrap>
          </div>
          <aside className="annotation claims-anno" aria-label="Receipt notes">
            <span className="tick" aria-hidden="true" />
            <p>
              The list shows a mask, never the code. Reveal fetches the code
              once.
            </p>
            <p>
              Budget reads remaining / total. It is empty until a buyer redeems,
              because the window starts at redemption.
            </p>
            <p>
              State is a word: issued, redeemed, expired, void. Expired means
              the access window closed, never that a code was invalidated.
            </p>
          </aside>
        </div>
      )}
    </section>
  );
}

function ClaimRow({
  claim,
  open,
  reveal,
  onToggle,
  onReveal,
}: {
  claim: ClaimView;
  open: boolean;
  reveal: Reveal | undefined;
  onToggle: (id: string) => void;
  onReveal: (id: string) => Promise<void>;
}) {
  const detailId = `claim-detail-${claim.id}`;
  const mask = maskRef(claim.id);
  const className = open ? 'claim-row is-selected' : 'claim-row';
  return (
    <>
      <tr className={className} data-claim-id={claim.id}>
        <td className="id" data-label="claim">
          <button
            type="button"
            className="row-toggle"
            aria-expanded={open}
            aria-controls={detailId}
            aria-label={`Claim ${mask} for ${claim.slug}, order ${shortId(
              claim.order_id,
            )}`}
            title={claim.id}
            onClick={() => onToggle(claim.id)}
          >
            {mask}
          </button>
        </td>
        <td className="id" data-label="order">
          {shortId(claim.order_id)}
        </td>
        <td className="claims-item" data-label="item">
          {claim.slug}
        </td>
        <td className="num" data-label="issued">
          {formatDate(claim.issued_at)}
        </td>
        <td className="num" data-label="expires">
          {formatDate(claim.valid_until)}
        </td>
        <td className="num" data-label="budget">
          {budget(claim)}
        </td>
        <td data-label="state">
          <Status value={claim.state} />
        </td>
      </tr>
      {open ? (
        <tr className="row-detail" id={detailId}>
          <td colSpan={7}>
            <div className="row-detail-inner claim-slip">
              <p className="label">Claim {mask}</p>
              <div className="detail-grid claim-detail-grid">
                <div>
                  <span>Claim id</span>
                  <span className="mono">{claim.id}</span>
                </div>
                <div>
                  <span>Order</span>
                  <span className="mono">{claim.order_id}</span>
                </div>
                <div>
                  <span>Item</span>
                  {claim.slug}
                </div>
                <div>
                  <span>Issued</span>
                  {formatDate(claim.issued_at)}
                </div>
                <div>
                  <span>Redeemed</span>
                  {formatDate(claim.redeemed_at)}
                </div>
                <div>
                  <span>Expires</span>
                  {formatDate(claim.valid_until)}
                </div>
                <div>
                  <span>Budget</span>
                  {budget(claim)}
                </div>
                <div>
                  <span>State</span>
                  <Status value={claim.state} />
                </div>
              </div>
              {claim.state === 'issued' ? (
                <div className="claim-reveal">
                  {reveal?.kind === 'ready' ? (
                    <>
                      <span className="label">Code, one response</span>
                      <code className="claim-code">{reveal.code}</code>
                      <p className="muted claim-reveal-note">
                        Close the row or refresh and it is gone. Every reveal
                        writes one audit row naming the claim and you, never the
                        code.
                      </p>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => void onReveal(claim.id)}
                      disabled={reveal?.kind === 'loading'}
                      aria-busy={reveal?.kind === 'loading'}
                    >
                      {reveal?.kind === 'loading'
                        ? 'Revealing…'
                        : 'Reveal code'}
                    </button>
                  )}
                  {reveal?.kind === 'error' ? (
                    <p className="claim-reveal-error" role="alert">
                      {reveal.message}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}
