import { useCallback, useState, type ReactNode } from 'react';
import type {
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
import {
  formatDate,
  maskAccount,
  providerName,
  providerStateLabel,
  shortId,
} from '../format';
import { useRemote } from '../useRemote';

/** An ApiError already carries the sentence the API chose; anything else does not. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'the request failed';
}

type Listed = {
  displayName: string | null;
  creator: CreatorConnectionView[];
  provider: ProviderConnectionView[];
  items: ItemView[];
};

/** The endpoint reads carry a URL; the drawing names the host. */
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
 * Items that still name an older connection of the same provider. Only one
 * connection per provider is active; the rest are history and will be retired.
 */
function staleProviderSlugs(
  connections: readonly ProviderConnectionView[],
  items: readonly ItemView[],
): string[] {
  const byProvider = new Map<string, ProviderConnectionView[]>();
  for (const connection of connections) {
    const group = byProvider.get(connection.provider) ?? [];
    group.push(connection);
    byProvider.set(connection.provider, group);
  }
  const stale = new Set<string>();
  for (const group of byProvider.values()) {
    const active = group.find((connection) => !connection.retired_at);
    const older = new Set(
      group
        .filter((connection) => connection !== active)
        .map((connection) => connection.id),
    );
    for (const item of items)
      if (item.provider_connection_id && older.has(item.provider_connection_id))
        stale.add(item.slug);
  }
  return [...stale].sort();
}

function RefusedLine({ label, slugs }: { label: string; slugs: string[] }) {
  const count = slugs.length;
  return (
    <p className="connections-stale">
      {count} {count === 1 ? 'item' : 'items'} still name {label}:{' '}
      {slugs.join(', ')}. Removal is refused, because{' '}
      {count === 1 ? 'it stops' : 'they stop'} resolving without it.
    </p>
  );
}

/**
 * The creator's own endpoint is theirs to change. The save is a test: the
 * candidate answers metadata before anything is written, and the stored row is
 * untouched when it does not.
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
  // Not prefilled: the read returns the host and never the path.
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
        <button type="submit" className={busy ? 'is-busy' : ''} disabled={busy}>
          {busy ? (
            <>
              <span className="button-spinner" aria-hidden="true" />
              save & test…
            </>
          ) : (
            'save & test'
          )}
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

function EndpointTable({
  rows,
  actions,
}: {
  rows: {
    id: string;
    createdAt: string;
    host: string;
    slugs: string[];
    changedAt?: string;
  }[];
  actions?: (host: string, id: string) => ReactNode;
}) {
  return (
    <div className="connections-section" data-connections="creator">
      <h2 id="creator-connections-heading">Project endpoints</h2>
      <p className="muted">
        A saved endpoint is tested once for reachability; nothing is written
        when the test fails.
      </p>
      <TableWrap>
        <table aria-labelledby="creator-connections-heading">
          <thead>
            <tr>
              <th>Id</th>
              <th>Host</th>
              <th>Created</th>
              <th>Changed</th>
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
                <td className="mono" data-label="host">
                  {row.host}
                </td>
                <td className="mono" data-label="created">
                  {formatDate(row.createdAt)}
                </td>
                <td className="mono" data-label="changed">
                  {formatDate(row.changedAt ?? row.createdAt)}
                </td>
                <td className="connections-items" data-label="items">
                  {row.slugs.length === 0
                    ? '—'
                    : `${row.slugs.length} · ${row.slugs.join(', ')}`}
                </td>
                <td data-label="state">
                  <Status value={row.slugs.length > 0 ? 'in use' : 'unused'} />
                </td>
                {actions ? (
                  <td data-label="manage">{actions(row.host, row.id)}</td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {rows.length === 0 ? (
        <p className="muted connections-none">No creator endpoints yet.</p>
      ) : null}
    </div>
  );
}

function ProviderCard({
  connection,
  slugs,
  onRetired,
  onProblem,
}: {
  connection: ProviderConnectionView;
  slugs: string[];
  onRetired: () => void;
  onProblem: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState('');
  const [adding, setAdding] = useState(false);
  const [rotation, setRotation] = useState<'replace' | 'rotate' | null>(null);
  const [account, setAccount] = useState(connection.provider_account_id);
  const [checkoutUrl, setCheckoutUrl] = useState('');
  const [rotateSecret, setRotateSecret] = useState('');
  const state = connection.verification_state;
  return (
    <article
      className="provider-card"
      data-connections="provider"
      data-connection-id={connection.id}
      data-state={state}
    >
      <header className="provider-card-head">
        <h3>{providerName(connection.provider)}</h3>
        <span className="provider-state" data-state={state}>
          {providerStateLabel(state)}
        </span>
      </header>
      <dl className="provider-facts">
        <div>
          <dt>Account</dt>
          <dd className="mono">
            {maskAccount(connection.provider_account_id)}
          </dd>
        </div>
        <div>
          <dt>Checkout page</dt>
          <dd className="mono">
            {connection.checkout_url
              ? hostOf(connection.checkout_url)
              : 'not set'}
          </dd>
        </div>
        <div>
          <dt>Items</dt>
          <dd>
            {slugs.length === 0 ? '—' : `${slugs.length} · ${slugs.join(', ')}`}
          </dd>
        </div>
        <div>
          <dt>State</dt>
          <dd>
            <Status value={slugs.length > 0 ? 'in use' : 'unused'} />
          </dd>
        </div>
        <div>
          <dt>Attached</dt>
          <dd>{formatDate(connection.created_at)}</dd>
        </div>
      </dl>
      {state === 'pending' ? (
        <p className="provider-note">
          Pending. The first signed payment verifies it. Checkout is open.
        </p>
      ) : null}
      {state === 'invalid' ? (
        <p className="provider-note provider-invalid">
          Checkout is refused until this connection is verified again.
        </p>
      ) : null}
      <div className="provider-actions">
        <button
          type="button"
          className="secondary"
          onClick={() => setAdding((open) => !open)}
          disabled={busy}
        >
          {adding
            ? 'cancel'
            : state === 'invalid'
              ? 'add secret'
              : 'change secret'}
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => setRotation('replace')}
          disabled={busy || connection.retired_at !== null}
        >
          Replace
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => setRotation('rotate')}
          disabled={busy || connection.retired_at !== null}
        >
          Rotate
        </button>
        <button
          type="button"
          className="secondary"
          onClick={async () => {
            setBusy(true);
            try {
              await api.retireProviderConnection(connection.id);
              onRetired();
            } catch (error) {
              const named = refusedSlugs(error);
              onProblem(
                named
                  ? `${named.join(', ')} still name this connection. Remove it from those items first.`
                  : messageOf(error),
              );
            } finally {
              setBusy(false);
            }
          }}
          disabled={busy}
        >
          retire
        </button>
      </div>
      {adding ? (
        <form
          className="provider-secret"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            try {
              await api.setProviderSecret(
                connection.id,
                'notification',
                secret,
              );
              setSecret('');
              setAdding(false);
              onRetired();
            } catch (error) {
              onProblem(messageOf(error));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Notification secret
            <input
              type="password"
              value={secret}
              autoComplete="off"
              onChange={(event) => setSecret(event.target.value)}
              required
            />
          </label>
          <p className="field-help">
            The secret your provider uses to sign its payment webhook. We use it
            only when the provider sends those signed events to our webhook. It
            is optional: by default the paid-notice API confirms payment, and
            that needs no secret.
          </p>
          <button type="submit" disabled={busy || secret === ''}>
            save secret
          </button>
        </form>
      ) : null}
      {rotation ? (
        <form
          className="provider-rotate"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            try {
              await api.rotateProviderConnection(connection.id, {
                checkoutUrl,
                ...(rotation === 'rotate'
                  ? { providerAccountId: account }
                  : {}),
                ...(rotateSecret ? { notificationSecret: rotateSecret } : {}),
              });
              setCheckoutUrl('');
              setRotateSecret('');
              setRotation(null);
              onRetired();
            } catch (error) {
              onProblem(messageOf(error));
            } finally {
              setBusy(false);
            }
          }}
        >
          <p className="muted">
            {rotation === 'replace'
              ? 'The account id stays. A new checkout page starts a fresh row; every item is repointed and the old row is retired.'
              : 'A new account rotates the whole connection. Every item is repointed and the old row is retired. The old connection stops at once.'}
          </p>
          {rotation === 'rotate' ? (
            <label>
              Account id
              <input
                value={account}
                maxLength={255}
                onChange={(event) => setAccount(event.target.value)}
                required
              />
            </label>
          ) : null}
          <label>
            Checkout page
            <input
              type="url"
              value={checkoutUrl}
              placeholder="https://checkout.example.com/…"
              onChange={(event) => setCheckoutUrl(event.target.value)}
              required
            />
          </label>
          <label>
            Notification secret (optional)
            <input
              type="password"
              value={rotateSecret}
              autoComplete="off"
              onChange={(event) => setRotateSecret(event.target.value)}
            />
          </label>
          <p className="field-help">
            The secret your provider uses to sign its payment webhook. We use it
            only when the provider sends those signed events to our webhook.
            Leave it blank to keep using the paid-notice API.
          </p>
          <span className="provider-actions">
            <button type="submit" disabled={busy}>
              {busy
                ? 'rotating…'
                : rotation === 'replace'
                  ? 'replace'
                  : 'rotate'}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setRotation(null)}
              disabled={busy}
            >
              cancel
            </button>
          </span>
        </form>
      ) : null}
    </article>
  );
}

function AttachProviderForm({ onAttached }: { onAttached: () => void }) {
  const [provider, setProvider] =
    useState<ProviderConnectionView['provider']>('stripe');
  const [account, setAccount] = useState('');
  const [checkoutUrl, setCheckoutUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="card provider-attach"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setProblem(null);
        try {
          await api.attachProviderConnection({
            provider,
            providerAccountId: account,
            checkoutUrl,
            ...(secret ? { notificationSecret: secret } : {}),
          });
          setAccount('');
          setCheckoutUrl('');
          setSecret('');
          onAttached();
        } catch (error) {
          setProblem(messageOf(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2>Attach a provider account</h2>
      <p className="muted">
        Bring your own account. We never take a write key or manage the money.
      </p>
      <div className="grid">
        <label>
          Provider
          <select
            value={provider}
            onChange={(event) =>
              setProvider(
                event.target.value as ProviderConnectionView['provider'],
              )
            }
          >
            <option value="stripe">stripe</option>
            <option value="paddle">paddle</option>
            <option value="paypal">paypal</option>
          </select>
        </label>
        <label>
          Account id
          <input
            value={account}
            maxLength={255}
            onChange={(event) => setAccount(event.target.value)}
            required
          />
        </label>
        <label>
          Checkout page
          <input
            type="url"
            value={checkoutUrl}
            placeholder="https://checkout.example.com/…"
            onChange={(event) => setCheckoutUrl(event.target.value)}
            required
          />
        </label>
        <label>
          Notification secret (optional)
          <input
            type="password"
            value={secret}
            autoComplete="off"
            onChange={(event) => setSecret(event.target.value)}
          />
        </label>
      </div>
      <p className="field-help">
        Account id is the provider account that receives the money: the Paddle
        seller id, the PayPal merchant id or the Stripe account id. Checkout
        page is the HTTPS page on your own site that starts the sale; we send
        the buyer there with the order id and checkout key. The notification
        secret is optional. It is the secret your provider uses to sign its
        payment webhook, and we use it only when the provider sends those signed
        events to our webhook. By default the paid-notice API confirms each
        payment, and that needs no secret.
      </p>
      {problem ? <ErrorBanner message={problem} /> : null}
      <div className="actions">
        <button type="submit" disabled={busy}>
          {busy ? 'Attaching…' : 'Attach connection'}
        </button>
      </div>
    </form>
  );
}

/**
 * Connections are creator-owned. Project endpoints sit above the cut; provider
 * accounts are creator-wide and sit below it. The page offers no write key:
 * the platform reads nothing but payment evidence, and the creator's checkout
 * page is the handoff for every provider.
 */
export function ConnectionsPage({
  project,
  onChange,
  embedded = false,
}: {
  project: ProjectView | null;
  onChange: () => void;
  embedded?: boolean;
}) {
  const load = useCallback(async (): Promise<Listed> => {
    if (project) {
      const [connections, items] = await Promise.all([
        api.listConnections(project.id),
        api.listItems(project.id),
      ]);
      return {
        displayName: connections.display_name,
        creator: connections.creator_connections,
        provider: connections.provider_connections,
        items,
      };
    }
    const connections = await api.listProviderConnections();
    return {
      displayName: connections.display_name,
      creator: [],
      provider: connections.connections,
      items: [],
    };
  }, [project?.id]);
  const remote = useRemote(load);
  const [refused, setRefused] = useState<{
    label: string;
    slugs: string[];
  } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const reload = useCallback(() => {
    setRefused(null);
    setProblem(null);
    remote.reload();
  }, [remote.reload]);

  const data = remote.data;
  const none =
    data !== null &&
    data.creator.length === 0 &&
    data.provider.length === 0 &&
    project !== null;

  const creatorRows = (data?.creator ?? []).map((connection) => ({
    id: connection.id,
    createdAt: connection.created_at,
    host: hostOf(connection.endpoint_url),
    slugs: namedBy(data?.items ?? [], connection.id, 'creator'),
    changedAt: connection.updated_at,
  }));

  const staleSlugs = staleProviderSlugs(
    data?.provider ?? [],
    data?.items ?? [],
  );

  return (
    <section>
      <div className="section-head">
        {embedded ? (
          <h2>
            Connections
            {data?.displayName ? (
              <span className="connections-tenant"> · {data.displayName}</span>
            ) : null}
          </h2>
        ) : (
          <h1>
            Connections
            {data?.displayName ? (
              <span className="connections-tenant"> · {data.displayName}</span>
            ) : null}
          </h1>
        )}
        <button
          className="secondary"
          onClick={remote.reload}
          disabled={remote.loading}
          aria-busy={remote.loading}
        >
          {remote.loading ? 'Reading…' : 'Refresh'}
        </button>
      </div>
      {project && !embedded ? (
        <ProjectStrip project={project} onChange={onChange} />
      ) : null}
      {!project ? (
        <p className="muted">
          Provider accounts belong to the whole creator account. Choose a
          project to see and test its endpoints.
        </p>
      ) : null}
      <p className="muted">
        You bring every provider account. The platform stores payment evidence
        and order status, never a provider write key.
      </p>

      {remote.error ? <ErrorBanner message={remote.error} /> : null}
      {remote.loading ? <Loading label="Reading connections…" /> : null}
      {problem ? <ErrorBanner message={problem} /> : null}
      {!remote.loading && none ? (
        <Empty>No connections yet. Add a provider account below.</Empty>
      ) : null}

      {!remote.loading && data !== null ? (
        <div className="ledger-layout">
          <div className="connections-main">
            {project ? (
              <>
                <EndpointTable
                  rows={creatorRows}
                  actions={(host, id) => (
                    <EndpointActions
                      projectId={project.id}
                      connectionId={id}
                      host={host}
                      onDone={reload}
                      onRefused={(slugs) =>
                        setRefused({ label: `the endpoint ${host}`, slugs })
                      }
                    />
                  )}
                />
                {refused ? (
                  <RefusedLine label={refused.label} slugs={refused.slugs} />
                ) : null}
                <div className="project-cut" role="separator">
                  <span>provider accounts · creator-wide</span>
                </div>
              </>
            ) : (
              <p className="muted">
                Endpoints are project-owned. Choose a project on Projects to add
                or test one.
              </p>
            )}

            <div className="connections-section" data-connections="provider">
              <h2 id="provider-connections-heading">Provider accounts</h2>
              {staleSlugs.length > 0 ? (
                <p className="connections-stale">
                  {staleSlugs.length}{' '}
                  {staleSlugs.length === 1 ? 'item' : 'items'} still name an
                  older connection of the same provider: {staleSlugs.join(', ')}
                  . They stop resolving when the older row is retired. Rotate
                  that connection to repoint them.
                </p>
              ) : null}
              {data.provider.length === 0 ? (
                <p className="muted connections-none">
                  No provider connections yet.
                </p>
              ) : (
                <div className="provider-grid">
                  {data.provider.map((connection) => (
                    <ProviderCard
                      key={connection.id}
                      connection={connection}
                      slugs={namedBy(data.items, connection.id, 'provider')}
                      onRetired={reload}
                      onProblem={setProblem}
                    />
                  ))}
                </div>
              )}
            </div>
            <AttachProviderForm onAttached={reload} />
          </div>
          <aside
            className="annotation connections-anno"
            aria-label="Provider advice"
          >
            <span className="tick" aria-hidden="true" />
            <p>
              You keep the account, the money and the buyer relationship. We
              keep the order, claim and usage books.
            </p>
            <div className="label">Rotation, four steps</div>
            <ol className="checkout-steps">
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
            <p>
              A connection's identity fields are immutable, so a rotation adds a
              row and retires the old one.
            </p>
            <div className="label">Fit, not a limit</div>
            <ul className="advice">
              <li>Paddle — tax handled for you</li>
              <li>Stripe — widest card coverage</li>
              <li>PayPal — buyers without a card</li>
            </ul>
            <p>
              Ranked by fit for a prepaid plan. Any provider works; none is
              favored by the code.
            </p>
          </aside>
        </div>
      ) : null}
    </section>
  );
}
