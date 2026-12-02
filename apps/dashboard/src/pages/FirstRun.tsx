import { useCallback, type ReactNode } from 'react';
import type { ConnectionsView } from '@flea-market/contracts';
import { api } from '../api';
import { Empty, ErrorBanner, Loading } from '../components';
import { useRemote, type Remote } from '../useRemote';

/** The two tabs the creator can reach from the plan and item steps. */
export type FirstRunTab = 'plans' | 'items';

/**
 * One state word per step, read from the API. "reading" is a read in flight,
 * "unknown" a read that failed, "ready" a read that found the object and
 * "open" a read that answered with nothing (§9.1, all eight states).
 */
type ReadState = 'reading' | 'unknown' | 'ready' | 'open';

function readState(
  count: number | undefined,
  remote: Remote<unknown>,
): ReadState {
  if (remote.error !== null) return 'unknown';
  if (remote.loading || remote.data === null) return 'reading';
  return count !== undefined && count > 0 ? 'ready' : 'open';
}

function Step({
  id,
  no,
  name,
  owner,
  state,
  action,
}: {
  id: string;
  no: string;
  name: string;
  owner: string;
  state: ReadState;
  action?: ReactNode;
}) {
  return (
    <li className="first-run-step" data-step={id} data-state={state}>
      <span className="first-run-no" aria-hidden="true">
        {no}
      </span>
      <span className="first-run-body">
        {action ?? <span className="first-run-name">{name}</span>}
        <span className="first-run-owner">{owner}</span>
      </span>
      <span className="first-run-state">{state}</span>
    </li>
  );
}

/**
 * The four ordered steps from an empty tenant to a sale. The two connection
 * steps belong to the platform operator: the block names the operator route
 * in prose and never sends it, and it never shows a token or a key.
 * The blueprint annotation column carries the explanation (§2, §7, §9).
 */
export function FirstRunBlock({
  connections,
  onOpenTab,
}: {
  connections: Remote<ConnectionsView>;
  onOpenTab: (tab: FirstRunTab) => void;
}) {
  const endpointState = readState(
    connections.data?.creator_connections.length,
    connections,
  );
  const providerState = readState(
    connections.data?.provider_connections.length,
    connections,
  );

  return (
    <div className="first-run ledger-layout">
      <div className="first-run-main">
        <p className="label">First run · four steps</p>
        <h2 className="first-run-title">from zero to a sale</h2>
        <ol className="first-run-steps">
          <Step
            id="endpoint"
            no="01"
            name="Creator endpoint"
            owner="operator"
            state={endpointState}
          />
          <Step
            id="provider"
            no="02"
            name="Payment provider"
            owner="operator"
            state={providerState}
          />
          <Step
            id="plan"
            no="03"
            name="First plan"
            owner="you"
            state="open"
            action={
              <button
                type="button"
                className="first-run-name first-run-link"
                onClick={() => onOpenTab('plans')}
              >
                First plan
              </button>
            }
          />
          <Step
            id="item"
            no="04"
            name="First sellable item"
            owner="you"
            state="open"
            action={
              <button
                type="button"
                className="first-run-name first-run-link"
                onClick={() => onOpenTab('items')}
              >
                First sellable item
              </button>
            }
          />
        </ol>
        {connections.error ? (
          <p className="first-run-error" role="alert">
            The connection read did not answer: {connections.error}. These steps
            are unknown, not done.
          </p>
        ) : null}
      </div>
      <aside className="annotation first-run-anno" aria-label="First-run notes">
        <span className="tick" aria-hidden="true" />
        {/* The route breaks after a slash, never inside a segment: a column
            188 px wide cannot hold the whole path, and a mid-token break reads
            as a typo. */}
        <p>
          01 · The operator attaches the creator endpoint with POST{' '}
          <span className="first-run-route">
            /v1
            <wbr />
            /operator
            <wbr />
            /creators
            <wbr />
            /:creatorId
            <wbr />
            /endpoint
          </span>
          .
        </p>
        <p>
          02 · The operator attaches the payment provider with POST{' '}
          <span className="first-run-route">
            /v1
            <wbr />
            /operator
            <wbr />
            /creators
            <wbr />
            /:creatorId
            <wbr />
            /connections
          </span>
          .
        </p>
        <p>
          03 · A plan sets the price, quota and validity. The first order
          freezes its version.
        </p>
        <p>
          04 · An item ties one plan to the endpoint and provider. Publishing it
          opens the buy link.
        </p>
      </aside>
    </div>
  );
}

/**
 * Shown on the Plans cover in place of "No plans yet", only after the plan
 * read has answered empty. It proves the rest of the gate — items and orders
 * both empty — then reads the connections so each connection step can state
 * what the API actually answers. It never fetches an operator route and never
 * holds a credential.
 */
export function CoverFirstRun({
  projectId,
  onOpenTab,
}: {
  projectId: string;
  onOpenTab: (tab: FirstRunTab) => void;
}) {
  const gates = useRemote(
    useCallback(async () => {
      const [items, orders] = await Promise.all([
        api.listItems(projectId),
        api.listOrders(projectId),
      ]);
      return { items, orders };
    }, [projectId]),
  );
  const connections = useRemote(
    useCallback(() => api.listConnections(projectId), [projectId]),
  );

  if (gates.error) return <ErrorBanner message={gates.error} />;
  if (gates.loading || gates.data === null) {
    return <Loading label="Reading the cover…" />;
  }
  if (gates.data.items.length > 0 || gates.data.orders.length > 0) {
    return <Empty>No plans yet.</Empty>;
  }
  return <FirstRunBlock connections={connections} onOpenTab={onOpenTab} />;
}
