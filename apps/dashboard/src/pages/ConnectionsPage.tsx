import { useCallback, type ReactNode } from 'react';
import type {
  ConnectionsView,
  CreatorConnectionView,
  ItemView,
  ProviderConnectionView,
} from '@flea-market/contracts';
import { api } from '../api';
import { Empty, ErrorBanner, Loading, Status, TableWrap } from '../components';
import { formatDate, shortId } from '../format';
import { useRemote } from '../useRemote';

type Listed = { connections: ConnectionsView; items: ItemView[] };

/**
 * The endpoint reads carry a URL; the drawing names the host, because the path
 * is inside the connection and the console has no business inventing one.
 */
function hostOf(endpointUrl: string): string {
  try {
    return new URL(endpointUrl).host || endpointUrl;
  } catch {
    return endpointUrl;
  }
}

/** The slugs that name a connection, sorted so the column reads the same twice. */
function namedBy(
  items: readonly ItemView[],
  id: string,
  kind: 'creator' | 'provider',
): string[] {
  return items
    .filter((item) =>
      kind === 'creator'
        ? item.creator_connection_id === id
        : item.provider_connection_id === id,
    )
    .map((item) => item.slug)
    .sort();
}

/**
 * Provider connections of one provider are append-only rows. The newest row is
 * the live one; an older row is retired only after every item stops naming it.
 * The dashboard never writes, so it can only say which items are still behind.
 */
type Stale = { connection: ProviderConnectionView; slugs: string[] };

function staleConnections(
  connections: readonly ProviderConnectionView[],
  items: readonly ItemView[],
): Stale[] {
  const groups = new Map<string, ProviderConnectionView[]>();
  for (const connection of connections) {
    const group = groups.get(connection.provider) ?? [];
    group.push(connection);
    groups.set(connection.provider, group);
  }

  const stale: Stale[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const [newest] = [...group].sort(
      (a, b) =>
        Date.parse(b.created_at) - Date.parse(a.created_at) ||
        a.id.localeCompare(b.id),
    );
    if (!newest) continue;
    for (const connection of group) {
      if (connection.id === newest.id) continue;
      const slugs = namedBy(items, connection.id, 'provider');
      if (slugs.length > 0) stale.push({ connection, slugs });
    }
  }
  return stale;
}

/**
 * One red line, once per screen: the blue print explains, the red line is the
 * one thing that breaks when the operator retires the old row (§4).
 */
function StaleLine({ stale }: { stale: Stale[] }) {
  if (stale.length === 0) return null;
  const count = stale.reduce((sum, entry) => sum + entry.slugs.length, 0);
  const parts = stale.map(
    (entry) =>
      `${entry.slugs.join(', ')} (${entry.connection.provider} ${shortId(
        entry.connection.id,
      )})`,
  );
  return (
    <p className="connections-stale">
      {count} {count === 1 ? 'item' : 'items'} still name an older connection:{' '}
      {parts.join('; ')}. {count === 1 ? 'It stops' : 'They stop'} resolving
      when the older row is retired.
    </p>
  );
}

/** A POST route breaks after each segment, never inside one (see FirstRun). */
function Route({ path }: { path: string }) {
  const segments = path.split('/');
  return (
    <span className="connections-route">
      {segments.map((segment, index) => (
        <span key={index}>
          {index > 0 ? (
            <>
              <wbr />/{segment}
            </>
          ) : (
            segment
          )}
        </span>
      ))}
    </span>
  );
}

function ConnectionTable({
  kind,
  label,
  rows,
}: {
  kind: 'provider' | 'creator';
  label: string;
  rows: {
    id: string;
    createdAt: string;
    values: { label: string; value: ReactNode }[];
    slugs: string[];
  }[];
}) {
  const state = (slugs: string[]) => (slugs.length > 0 ? 'in use' : 'unused');
  const headingId = `${kind}-connections-heading`;
  return (
    <div className="connections-section" data-connections={kind}>
      <h2 id={headingId}>{label}</h2>
      <TableWrap>
        <table aria-labelledby={headingId}>
          <thead>
            <tr>
              <th>Id</th>
              {kind === 'provider' ? <th>Provider</th> : null}
              {kind === 'provider' ? <th>Account id</th> : <th>Host</th>}
              <th>Created</th>
              <th>Items</th>
              <th>State</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} data-connection-id={row.id}>
                <td className="mono" title={row.id} data-label="id">
                  {shortId(row.id)}
                </td>
                {row.values.map((cell) => (
                  <td key={cell.label} className="mono" data-label={cell.label}>
                    {cell.value}
                  </td>
                ))}
                <td className="mono" data-label="created">
                  {formatDate(row.createdAt)}
                </td>
                <td className="connections-items" data-label="items">
                  {row.slugs.length === 0
                    ? '—'
                    : `${row.slugs.length} · ${row.slugs.join(', ')}`}
                </td>
                <td data-label="state">
                  <Status value={state(row.slugs)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {rows.length === 0 ? (
        <p className="muted connections-none">
          {kind === 'provider'
            ? 'No provider connections yet.'
            : 'No creator endpoints yet.'}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Connections are read-only. The operator owns both route and credential, and
 * a provider connection is immutable by trigger, so the screen explains a
 * rotation instead of offering a control the database would refuse.
 * Reachability, latency and last-event are absent on purpose: the reads do
 * not carry them, and this page never probes a provider (ac-36, ac-37).
 */
export function ConnectionsPage() {
  const load = useCallback(async (): Promise<Listed> => {
    const [connections, items] = await Promise.all([
      api.listConnections(),
      api.listItems(),
    ]);
    return { connections, items };
  }, []);
  const remote = useRemote(load);

  const data = remote.data;
  const stale = data
    ? staleConnections(data.connections.provider_connections, data.items)
    : [];
  const none =
    data !== null &&
    data.connections.creator_connections.length === 0 &&
    data.connections.provider_connections.length === 0;

  const providerRows = (data?.connections.provider_connections ?? []).map(
    (connection: ProviderConnectionView) => ({
      id: connection.id,
      createdAt: connection.created_at,
      values: [
        { label: 'provider', value: connection.provider },
        { label: 'account id', value: connection.provider_account_id },
      ],
      slugs: namedBy(data?.items ?? [], connection.id, 'provider'),
    }),
  );
  const creatorRows = (data?.connections.creator_connections ?? []).map(
    (connection: CreatorConnectionView) => ({
      id: connection.id,
      createdAt: connection.created_at,
      values: [{ label: 'host', value: hostOf(connection.endpoint_url) }],
      slugs: namedBy(data?.items ?? [], connection.id, 'creator'),
    }),
  );

  return (
    <section>
      <div className="section-head">
        <h1>Connections</h1>
        <button
          className="secondary"
          onClick={remote.reload}
          disabled={remote.loading}
          aria-busy={remote.loading}
        >
          {remote.loading ? 'Reading…' : 'Refresh'}
        </button>
      </div>
      <p className="muted">
        The platform operator attaches both kinds: POST{' '}
        <Route path="/v1/operator/creators/:creatorId/connections" /> and POST{' '}
        <Route path="/v1/operator/creators/:creatorId/endpoint" />. There is no
        add form or in-place edit here. Reachability is not probed: this page
        reads stored rows and never calls a provider.
      </p>

      {remote.error ? <ErrorBanner message={remote.error} /> : null}
      {remote.loading ? <Loading label="Reading connections…" /> : null}
      {!remote.loading && none ? (
        <Empty>No connections yet. The platform operator attaches both.</Empty>
      ) : null}

      {!remote.loading && data !== null && !none ? (
        <div className="ledger-layout">
          <div className="connections-main">
            <ConnectionTable
              kind="provider"
              label="Provider connections"
              rows={providerRows}
            />
            <StaleLine stale={stale} />
            <ConnectionTable
              kind="creator"
              label="Creator endpoints"
              rows={creatorRows}
            />
          </div>
          <aside
            className="annotation connections-anno"
            aria-label="Rotation notes"
          >
            <span className="tick" aria-hidden="true" />
            <p>
              Both kinds are immutable. A write to an existing row is refused by
              the database: provider_connection is immutable by trigger.
            </p>
            <p>
              A rotate control would be a lie the database refuses. A rotation
              is rows of work, in this order.
            </p>
            <div className="label">Rotation, in order</div>
            <ol className="rotation">
              <li>
                <span className="rotation-no">01</span> add connection
              </li>
              <li>
                <span className="rotation-no">02</span> repoint items
              </li>
              <li>
                <span className="rotation-no">03</span> verify one event
              </li>
              <li>
                <span className="rotation-no">04</span> retire old row
              </li>
            </ol>
          </aside>
        </div>
      ) : null}
    </section>
  );
}
