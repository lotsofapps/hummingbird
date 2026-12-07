import { useCallback, useState } from 'react';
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

function EndpointTable({
  rows,
}: {
  rows: {
    id: string;
    createdAt: string;
    host: string;
    slugs: string[];
    changedAt?: string;
  }[];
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
  const [editing, setEditing] = useState(false);
  const [secret, setSecret] = useState('');
  const [account, setAccount] = useState(connection.provider_account_id ?? '');
  const [checkoutUrl, setCheckoutUrl] = useState(connection.checkout_url ?? '');
  const state = connection.verification_state;
  const retired = connection.retired_at !== null;

  const save = async () => {
    const nextAccount = account.trim();
    const nextCheckout = checkoutUrl.trim();
    const accountChanged =
      nextAccount !== (connection.provider_account_id ?? '');
    const checkoutChanged = nextCheckout !== (connection.checkout_url ?? '');
    setBusy(true);
    try {
      if (!accountChanged && !checkoutChanged && secret === '') {
        setEditing(false);
        return;
      }
      await api.rotateProviderConnection(connection.id, {
        ...(accountChanged && nextAccount
          ? { providerAccountId: nextAccount }
          : {}),
        ...(checkoutChanged && nextCheckout
          ? { checkoutUrl: nextCheckout }
          : {}),
        ...(secret ? { notificationSecret: secret } : {}),
      });
      setSecret('');
      setEditing(false);
      onRetired();
    } catch (error) {
      onProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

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
          onClick={() => setEditing((open) => !open)}
          disabled={busy || retired}
        >
          {editing ? 'cancel' : 'change details'}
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
      {editing ? (
        <form
          className="provider-rotate"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <p className="muted">
            Every field is optional. Leave one blank to keep what is stored. A
            new account id or checkout page starts a fresh row, repoints every
            item and retires the old row.
          </p>
          <label>
            Account id (optional)
            <input
              value={account}
              maxLength={255}
              onChange={(event) => setAccount(event.target.value)}
            />
          </label>
          <label>
            Checkout page (optional)
            <input
              type="url"
              value={checkoutUrl}
              placeholder="https://checkout.example.com/…"
              onChange={(event) => setCheckoutUrl(event.target.value)}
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
          <p className="field-help">
            The secret your provider uses to sign its payment webhook. We use it
            only when the provider sends those signed events to our webhook.
            Leave it blank to keep the current one, or to rely on the
            paid-notice API, which needs no secret.
          </p>
          <span className="provider-actions">
            <button type="submit" disabled={busy}>
              {busy ? 'saving…' : 'save'}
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
            ...(account.trim() ? { providerAccountId: account.trim() } : {}),
            ...(checkoutUrl.trim() ? { checkoutUrl: checkoutUrl.trim() } : {}),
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
      </div>
      <details className="provider-optional">
        <summary>
          Account id, checkout page and notification secret (optional)
        </summary>
        <div className="grid">
          <label>
            Account id
            <input
              value={account}
              maxLength={255}
              onChange={(event) => setAccount(event.target.value)}
            />
          </label>
          <label>
            Checkout page
            <input
              type="url"
              value={checkoutUrl}
              placeholder="https://checkout.example.com/…"
              onChange={(event) => setCheckoutUrl(event.target.value)}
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
          All three fields are optional. Account id is the provider account that
          receives the money: the Paddle seller id, the PayPal merchant id or
          the Stripe account id. Checkout page is the HTTPS page on your own
          site that starts the sale; when you add one, we send the buyer there
          with the order id and checkout key, and a supplied page must be HTTPS.
          The notification secret is optional. It is the secret your provider
          uses to sign its payment webhook, and we use it only when the provider
          sends those signed events to our webhook. With all three left blank,
          checkout sends the buyer to this platform's purchase page and the
          paid-notice API confirms each payment.
        </p>
      </details>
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
 * the platform reads nothing but payment evidence. A creator checkout page,
 * when supplied, is the handoff; without one the buyer waits on the platform
 * purchase page for the creator's paid notice.
 */
export function ConnectionsPage({
  project,
  onChange,
  embedded = false,
  onOpenSettings,
}: {
  project: ProjectView | null;
  onChange: () => void;
  embedded?: boolean;
  onOpenSettings?: () => void;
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
  const [problem, setProblem] = useState<string | null>(null);
  const reload = useCallback(() => {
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
                <EndpointTable rows={creatorRows} />
                {onOpenSettings ? (
                  <p className="connections-settings-link">
                    <button
                      type="button"
                      className="secondary"
                      onClick={onOpenSettings}
                    >
                      Manage endpoints and API keys in Project settings
                    </button>
                  </p>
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
