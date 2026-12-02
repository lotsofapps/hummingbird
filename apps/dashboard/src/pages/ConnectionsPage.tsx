import { useCallback, useState, type ReactNode } from 'react';
import type {
  ConnectionsView,
  CreatorConnectionView,
  ItemView,
  ProjectView,
  ProviderConnectionView,
} from '@flea-market/contracts';
import { api, ApiError } from '../api';
import {
  Empty,
  ErrorBanner,
  Loading,
  ProjectStrip,
  Status,
  TableWrap,
} from '../components';
import { formatDate, shortId } from '../format';
import { useRemote } from '../useRemote';

/** An ApiError already carries the sentence the API chose; anything else does not. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'the request failed';
}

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
 * A 409 that refuses an endpoint removal names the items still holding it.
 * The refusal is data the page must show, not a sentence it must repeat.
 */
function refusedSlugs(error: unknown): string[] | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const body = error.payload as { item_slugs?: unknown } | null | undefined;
  const slugs = body?.item_slugs;
  if (!Array.isArray(slugs)) return null;
  const named = slugs.filter(
    (slug): slug is string => typeof slug === 'string',
  );
  return named.length > 0 ? named : null;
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

/**
 * The one red line for a refused removal: which items hold the endpoint, and
 * what removing it would break (§4, the same shape as a stale provider row).
 */
function RefusedLine({ host, slugs }: { host: string; slugs: string[] }) {
  const count = slugs.length;
  return (
    <p className="connections-stale">
      {count} {count === 1 ? 'item' : 'items'} still name the endpoint {host}:{' '}
      {slugs.join(', ')}. Removing it is refused, because{' '}
      {count === 1 ? 'it stops' : 'they stop'} resolving without it.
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
  actions,
}: {
  kind: 'provider' | 'creator';
  label: string;
  rows: {
    id: string;
    createdAt: string;
    values: { label: string; value: ReactNode }[];
    slugs: string[];
    changedAt?: string;
  }[];
  actions?: (host: string) => ReactNode;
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
              {kind === 'creator' ? <th>Changed</th> : null}
              <th>Items</th>
              <th>State</th>
              {actions ? <th>Manage</th> : null}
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
                {kind === 'creator' ? (
                  <td className="mono" data-label="changed">
                    {formatDate(row.changedAt ?? row.createdAt)}
                  </td>
                ) : null}
                <td className="connections-items" data-label="items">
                  {row.slugs.length === 0
                    ? '—'
                    : `${row.slugs.length} · ${row.slugs.join(', ')}`}
                </td>
                <td data-label="state">
                  <Status value={state(row.slugs)} />
                </td>
                {actions ? (
                  <td data-label="manage">
                    {actions(String(row.values[0]?.value ?? ''))}
                  </td>
                ) : null}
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
 * The creator's own endpoint is theirs to change, so a creator row offers
 * replace and remove. A provider row does not: that credential names a buyer's
 * receipt and the row is immutable by trigger. Nothing here shows a token, and
 * nothing here writes a provider connection.
 */
function EndpointActions({
  projectId,
  connectionId,
  host,
  onDone,
  onRefused,
}: {
  projectId: string;
  connectionId: string;
  host: string;
  onDone: () => void;
  onRefused: (slugs: string[]) => void;
}) {
  const [mode, setMode] = useState<'idle' | 'replace'>('idle');
  // Not prefilled: the read returns the host and never the path, so any url this
  // form started with would be one the console invented and a save would write.
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await api.saveCreatorEndpoint({
        id: connectionId,
        projectId,
        url,
        ...(token ? { bearerToken: token } : {}),
      });
      setMode('idle');
      setToken('');
      onDone();
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await api.removeCreatorEndpoint(projectId, connectionId);
      onDone();
    } catch (error) {
      // 409 names the items that still hold it: the row is not the problem, so
      // the refusal is drawn as the screen's one red line, not as a sentence.
      const slugs = refusedSlugs(error);
      if (slugs) onRefused(slugs);
      else setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'idle')
    return (
      <span className="connections-actions">
        <button
          className="secondary"
          onClick={() => setMode('replace')}
          disabled={busy}
        >
          Replace
        </button>
        <button className="secondary" onClick={remove} disabled={busy}>
          Remove
        </button>
        {problem ? (
          <span className="connections-problem">{problem}</span>
        ) : null}
      </span>
    );

  return (
    <form
      className="connections-replace"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label>
        Endpoint url
        <input
          type="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder={`https://${host}/…`}
          required
        />
      </label>
      <label>
        Bearer token (leave blank to keep the stored one)
        <input
          type="password"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          autoComplete="off"
        />
      </label>
      <span className="connections-actions">
        <button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => setMode('idle')}
          disabled={busy}
        >
          Cancel
        </button>
      </span>
      {problem ? <span className="connections-problem">{problem}</span> : null}
    </form>
  );
}

/**
 * Connections are read-only. The operator owns both route and credential, and
 * a provider connection is immutable by trigger, so the screen explains a
 * rotation instead of offering a control the database would refuse.
 * Reachability, latency and last-event are absent on purpose: the reads do
 * not carry them, and this page never probes a provider (ac-36, ac-37).
 */
export function ConnectionsPage({
  project,
  onChange,
}: {
  project: ProjectView;
  onChange: () => void;
}) {
  const load = useCallback(async (): Promise<Listed> => {
    const [connections, items] = await Promise.all([
      api.listConnections(project.id),
      api.listItems(project.id),
    ]);
    return { connections, items };
  }, [project.id]);
  const remote = useRemote(load);
  const [refused, setRefused] = useState<{
    host: string;
    slugs: string[];
  } | null>(null);
  // A reload is also how a refusal stops applying: the row changed.
  const reload = useCallback(() => {
    setRefused(null);
    remote.reload();
  }, [remote.reload]);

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
      changedAt: connection.updated_at,
    }),
  );

  return (
    <section>
      <div className="section-head">
        <h1>
          Connections
          {data?.connections.display_name ? (
            <span className="connections-tenant">
              {' '}
              · {data.connections.display_name}
            </span>
          ) : null}
        </h1>
        <button
          className="secondary"
          onClick={remote.reload}
          disabled={remote.loading}
          aria-busy={remote.loading}
        >
          {remote.loading ? 'Reading…' : 'Refresh'}
        </button>
      </div>
      <ProjectStrip project={project} onChange={onChange} />
      <p className="muted">
        The platform operator attaches each kind: POST{' '}
        <Route path="/v1/operator/creators/:creatorId/connections" /> and POST{' '}
        <Route path="/v1/operator/creators/:creatorId/endpoint" />. Your own
        endpoint is yours to replace or remove, and the save asks it for
        metadata first. Reachability is not probed: this page reads stored rows
        and never calls a provider.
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
              kind="creator"
              label="Creator endpoints"
              rows={creatorRows}
              actions={(host) => (
                <EndpointActions
                  projectId={project.id}
                  connectionId={
                    creatorRows.find(
                      (row) => String(row.values[0]?.value ?? '') === host,
                    )?.id ?? ''
                  }
                  host={host}
                  onDone={reload}
                  onRefused={(slugs) => setRefused({ host, slugs })}
                />
              )}
            />
            {refused ? (
              <RefusedLine host={refused.host} slugs={refused.slugs} />
            ) : null}
            <div className="project-cut" role="separator">
              <span>provider accounts · creator-wide</span>
            </div>
            <ConnectionTable
              kind="provider"
              label="Provider connections"
              rows={providerRows}
            />
            <StaleLine stale={stale} />
          </div>
          <aside
            className="annotation connections-anno"
            aria-label="Rotation notes"
          >
            <span className="tick" aria-hidden="true" />
            <p>
              A provider connection is immutable by trigger, so this page offers
              no edit for one. Your own endpoint is a setting: replace it or
              remove it, as long as no item still names it.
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
