import { useCallback, useState } from 'react';
import type {
  ConnectionsView,
  CreatorKeyView,
  ItemView,
  ProjectView,
} from '@flea-market/contracts';
import { api, ApiError, creatorApiBase } from '../api';
import {
  CopyValue,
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

/** The slugs a refused removal names, when the API answers 409. */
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

function hostOf(endpointUrl: string): string {
  try {
    return new URL(endpointUrl).host || endpointUrl;
  } catch {
    return endpointUrl;
  }
}

/** The creator client appends `v1/...` to this base, so the guide says so. */
function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path}`;
}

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

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="copy-row">
      <span className="label">{label}</span>
      <code className="mono">{value}</code>
      <CopyValue value={value} />
    </div>
  );
}

function Snippet({ label, value }: { label: string; value: string }) {
  return (
    <figure className="guide-snippet">
      <figcaption>
        <span className="label">{label}</span>
        <CopyValue value={value} />
      </figcaption>
      <pre className="mono">{value}</pre>
    </figure>
  );
}

/* ── Guide visuals ─────────────────────────────────────────────────────── */

function GuideFlow() {
  return (
    <svg
      className="guide-figure"
      viewBox="0 0 760 258"
      role="img"
      aria-labelledby="guide-flow-title guide-flow-desc"
    >
      <title id="guide-flow-title">How the three APIs fit together</title>
      <desc id="guide-flow-desc">
        A buyer starts checkout at Hummingbird. Hummingbird calls your service
        to reserve fulfilment. Your service answers metadata and reservations.
        After payment Hummingbird confirms the reservation. Your service reads
        the catalog and acknowledges the provider price.
      </desc>
      <rect
        x="14"
        y="58"
        width="196"
        height="132"
        fill="var(--slip)"
        stroke="var(--rule)"
      />
      <rect
        x="280"
        y="58"
        width="196"
        height="132"
        fill="var(--slip)"
        stroke="var(--rule)"
      />
      <rect
        x="546"
        y="58"
        width="200"
        height="132"
        fill="var(--slip)"
        stroke="var(--rule)"
      />
      <text x="112" y="84" textAnchor="middle" className="guide-svg-head">
        your service
      </text>
      <text x="378" y="84" textAnchor="middle" className="guide-svg-head">
        hummingbird
      </text>
      <text x="646" y="84" textAnchor="middle" className="guide-svg-head">
        buyer &amp; provider
      </text>
      <text x="112" y="112" textAnchor="middle" className="guide-svg">
        metadata
      </text>
      <text x="112" y="132" textAnchor="middle" className="guide-svg">
        reservations
      </text>
      <text x="112" y="152" textAnchor="middle" className="guide-svg">
        provider price ack
      </text>
      <text x="378" y="112" textAnchor="middle" className="guide-svg">
        orders · claims
      </text>
      <text x="378" y="132" textAnchor="middle" className="guide-svg">
        entitlements · ledger
      </text>
      <text x="378" y="152" textAnchor="middle" className="guide-svg">
        catalog read
      </text>
      <text x="646" y="112" textAnchor="middle" className="guide-svg">
        hosted checkout
      </text>
      <text x="646" y="132" textAnchor="middle" className="guide-svg">
        payment
      </text>
      <text x="646" y="152" textAnchor="middle" className="guide-svg">
        provider account
      </text>
      <path
        d="M212 104h64"
        stroke="var(--blue)"
        strokeWidth="1.25"
        markerEnd="url(#guide-arrow)"
      />
      <text x="244" y="96" textAnchor="middle" className="guide-svg-small">
        reserve
      </text>
      <path
        d="M276 144h-64"
        stroke="var(--ink2)"
        strokeWidth="1.25"
        markerEnd="url(#guide-arrow)"
      />
      <text x="244" y="160" textAnchor="middle" className="guide-svg-small">
        metadata
      </text>
      <path
        d="M478 104h64"
        stroke="var(--blue)"
        strokeWidth="1.25"
        markerEnd="url(#guide-arrow)"
      />
      <text x="510" y="96" textAnchor="middle" className="guide-svg-small">
        pay
      </text>
      <path
        d="M478 144h-64"
        stroke="var(--ink2)"
        strokeWidth="1.25"
        markerEnd="url(#guide-arrow)"
      />
      <text x="510" y="160" textAnchor="middle" className="guide-svg-small">
        price
      </text>
      <defs>
        <marker
          id="guide-arrow"
          markerWidth="7"
          markerHeight="7"
          refX="6"
          refY="3.5"
          orient="auto"
        >
          <path d="M0 0l7 3.5L0 7z" fill="currentColor" />
        </marker>
      </defs>
    </svg>
  );
}

function EndpointContractFigure() {
  return (
    <svg
      className="guide-figure"
      viewBox="0 0 760 300"
      role="img"
      aria-labelledby="endpoint-contract-title endpoint-contract-desc"
    >
      <title id="endpoint-contract-title">
        The three calls your endpoint answers
      </title>
      <desc id="endpoint-contract-desc">
        Hummingbird posts to v1 metadata, v1 reservations and v1 reservations
        confirm on your endpoint. Each call returns JSON.
      </desc>
      <text x="120" y="30" textAnchor="middle" className="guide-svg-head">
        hummingbird
      </text>
      <text x="600" y="30" textAnchor="middle" className="guide-svg-head">
        your endpoint
      </text>
      <path
        d="M136 52v224M584 52v224"
        stroke="var(--rule)"
        strokeDasharray="4 5"
      />
      {[
        [
          '1',
          'POST /v1/metadata',
          76,
          'product_ref',
          'name · description · image_url',
        ],
        [
          '2',
          'POST /v1/reservations',
          150,
          'product_ref · attempt_key',
          'status · reservation_id',
        ],
        [
          '3',
          'POST /v1/reservations/confirm',
          224,
          'reservation_id · confirmation_key',
          'status',
        ],
      ].map(([step, call, y, request, response]) => (
        <g key={call}>
          <circle cx="64" cy={Number(y)} r="10" fill="var(--blue)" />
          <text
            x="64"
            y={Number(y) + 3}
            textAnchor="middle"
            className="guide-svg-no"
          >
            {step}
          </text>
          <path
            d={`M136 ${Number(y)}h440`}
            stroke="var(--blue)"
            strokeWidth="1.25"
            markerEnd="url(#guide-arrow-2)"
          />
          <text x="150" y={Number(y) - 7} className="guide-svg-small">
            {call}
          </text>
          <text x="150" y={Number(y) + 15} className="guide-svg-small">
            → {request}
          </text>
          <path
            d={`M576 ${Number(y) + 18}h-440`}
            stroke="var(--ink2)"
            strokeWidth="1.25"
            strokeDasharray="3 3"
            markerEnd="url(#guide-arrow-2)"
          />
          <text x="150" y={Number(y) + 34} className="guide-svg-small">
            ← {response}
          </text>
        </g>
      ))}
      <defs>
        <marker
          id="guide-arrow-2"
          markerWidth="7"
          markerHeight="7"
          refX="6"
          refY="3.5"
          orient="auto"
        >
          <path d="M0 0l7 3.5L0 7z" fill="currentColor" />
        </marker>
      </defs>
    </svg>
  );
}

function CatalogAndPriceFigure() {
  return (
    <svg
      className="guide-figure"
      viewBox="0 0 760 250"
      role="img"
      aria-labelledby="catalog-price-title catalog-price-desc"
    >
      <title id="catalog-price-title">
        Read the catalog, set the price, acknowledge it
      </title>
      <desc id="catalog-price-desc">
        Your service reads the catalog from Hummingbird with its creator key,
        creates the matching price in its own provider account, then posts the
        provider price id back to Hummingbird.
      </desc>
      <rect
        x="20"
        y="70"
        width="170"
        height="110"
        fill="var(--slip)"
        stroke="var(--rule)"
      />
      <rect
        x="300"
        y="70"
        width="170"
        height="110"
        fill="var(--slip)"
        stroke="var(--rule)"
      />
      <rect
        x="580"
        y="70"
        width="160"
        height="110"
        fill="var(--slip)"
        stroke="var(--rule)"
      />
      <text x="105" y="96" textAnchor="middle" className="guide-svg-head">
        your service
      </text>
      <text x="385" y="96" textAnchor="middle" className="guide-svg-head">
        hummingbird
      </text>
      <text x="660" y="96" textAnchor="middle" className="guide-svg-head">
        your provider
      </text>
      <text x="105" y="126" textAnchor="middle" className="guide-svg">
        catalog items
      </text>
      <text x="105" y="146" textAnchor="middle" className="guide-svg">
        plan versions
      </text>
      <text x="385" y="126" textAnchor="middle" className="guide-svg">
        GET /v1/provider/
      </text>
      <text x="385" y="146" textAnchor="middle" className="guide-svg">
        catalog
      </text>
      <text x="660" y="126" textAnchor="middle" className="guide-svg">
        create the price
      </text>
      <text x="660" y="146" textAnchor="middle" className="guide-svg">
        in your account
      </text>
      <path
        d="M190 112h108"
        stroke="var(--blue)"
        strokeWidth="1.25"
        markerEnd="url(#guide-arrow-3)"
      />
      <text x="244" y="104" textAnchor="middle" className="guide-svg-small">
        read
      </text>
      <path
        d="M300 140h-108"
        stroke="var(--ink2)"
        strokeWidth="1.25"
        markerEnd="url(#guide-arrow-3)"
      />
      <text x="244" y="156" textAnchor="middle" className="guide-svg-small">
        items
      </text>
      <path
        d="M470 112h108"
        stroke="var(--ink2)"
        strokeWidth="1.25"
        markerEnd="url(#guide-arrow-3)"
      />
      <text x="524" y="104" textAnchor="middle" className="guide-svg-small">
        price
      </text>
      <path
        d="M580 140h-108"
        stroke="var(--blue)"
        strokeWidth="1.25"
        markerEnd="url(#guide-arrow-3)"
      />
      <text x="524" y="156" textAnchor="middle" className="guide-svg-small">
        price id
      </text>
      <path
        d="M190 200q188-48 376 0"
        stroke="var(--blue)"
        strokeWidth="1.25"
        fill="none"
        markerEnd="url(#guide-arrow-3)"
      />
      <text x="378" y="226" textAnchor="middle" className="guide-svg-small">
        PUT /v1/items/{'{id}'}/provider-price →{' '}
        {'{plan_version_id, provider_price_id}'}
      </text>
      <defs>
        <marker
          id="guide-arrow-3"
          markerWidth="7"
          markerHeight="7"
          refX="6"
          refY="3.5"
          orient="auto"
        >
          <path d="M0 0l7 3.5L0 7z" fill="currentColor" />
        </marker>
      </defs>
    </svg>
  );
}

function KeyFigure() {
  return (
    <svg
      className="guide-figure guide-figure-small"
      viewBox="0 0 520 96"
      role="img"
      aria-labelledby="key-figure-title key-figure-desc"
    >
      <title id="key-figure-title">Where the creator key goes</title>
      <desc id="key-figure-desc">
        Send the key as a bearer token on your service calls to Hummingbird.
        Hummingbird never sends that key to a buyer or shows it again.
      </desc>
      <rect
        x="8"
        y="20"
        width="120"
        height="56"
        fill="var(--slip)"
        stroke="var(--rule)"
      />
      <text x="68" y="44" textAnchor="middle" className="guide-svg-head">
        creator key
      </text>
      <text x="68" y="62" textAnchor="middle" className="guide-svg">
        shown once
      </text>
      <path
        d="M136 48h92"
        stroke="var(--blue)"
        strokeWidth="1.25"
        markerEnd="url(#guide-arrow-4)"
      />
      <rect
        x="236"
        y="20"
        width="276"
        height="56"
        fill="var(--band)"
        stroke="var(--rule)"
      />
      <text x="252" y="44" className="guide-svg">
        Authorization: Bearer &lt;key&gt;
      </text>
      <text x="252" y="62" className="guide-svg-small">
        on every catalog and price call
      </text>
      <defs>
        <marker
          id="guide-arrow-4"
          markerWidth="7"
          markerHeight="7"
          refX="6"
          refY="3.5"
          orient="auto"
        >
          <path d="M0 0l7 3.5L0 7z" fill="currentColor" />
        </marker>
      </defs>
    </svg>
  );
}

/* ── Keys ──────────────────────────────────────────────────────────────── */

function KeyPanel({
  keys,
  onChanged,
}: {
  keys: readonly CreatorKeyView[];
  onChanged: () => void;
}) {
  const [issued, setIssued] = useState<{
    keyId: string;
    apiKey: string;
  } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function issue() {
    setBusy('issue');
    setProblem(null);
    try {
      const created = await api.issueCreatorKey();
      setIssued({ keyId: created.key_id, apiKey: created.api_key });
      onChanged();
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(null);
    }
  }

  async function revoke(id: string) {
    setBusy(id);
    setProblem(null);
    try {
      await api.revokeCreatorKey(id);
      onChanged();
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section
      className="panel settings-section connections-section"
      data-settings="keys"
    >
      <div className="section-head">
        <h2>Creator API keys</h2>
        <button
          type="button"
          onClick={() => void issue()}
          disabled={busy !== null}
          aria-busy={busy === 'issue' ? true : undefined}
        >
          {busy === 'issue' ? 'Issuing…' : 'Issue key'}
        </button>
      </div>
      <p className="muted">
        Keys are creator-wide: one key works for every project. A key is shown
        once, when it is issued. We store only its hash, so an existing key
        cannot be read back.
      </p>

      <KeyFigure />

      {issued ? (
        <div className="key-reveal" role="status" data-key-reveal>
          <p className="label">new key · shown once</p>
          <div className="copy-row">
            <code className="mono key-value">{issued.apiKey}</code>
            <CopyValue value={issued.apiKey} label="Copy key" />
          </div>
          <p className="muted">
            Put it in your service now. This console will not show it again.
          </p>
          <button
            type="button"
            className="quiet"
            onClick={() => setIssued(null)}
          >
            I stored it
          </button>
        </div>
      ) : null}

      {problem ? <ErrorBanner message={problem} /> : null}

      {keys.length === 0 ? (
        <Empty>No keys yet. Issue one for your service.</Empty>
      ) : (
        <TableWrap>
          <table className="settings-table">
            <thead>
              <tr>
                <th>Key</th>
                <th>Created</th>
                <th>State</th>
                <th>Manage</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => (
                <tr key={key.id} data-key-row={key.id}>
                  <td className="mono" title={key.id} data-label="key">
                    {shortId(key.id)}
                  </td>
                  <td className="mono" data-label="created">
                    {formatDate(key.created_at)}
                  </td>
                  <td data-label="state">
                    <Status
                      value={key.revoked_at ? 'revoked' : 'active'}
                      label={key.revoked_at ? 'Revoked' : 'Active'}
                    />
                  </td>
                  <td data-label="manage">
                    {key.revoked_at ? (
                      <span className="muted">—</span>
                    ) : (
                      <button
                        type="button"
                        className="quiet"
                        onClick={() => void revoke(key.id)}
                        disabled={busy !== null}
                      >
                        {busy === key.id ? 'Revoking…' : 'Revoke'}
                      </button>
                    )}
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

/* ── Endpoints ─────────────────────────────────────────────────────────── */

type EndpointForm =
  | { mode: 'new' }
  | { mode: 'replace'; id: string; url: string; host: string }
  | null;

function EndpointPanel({
  project,
  connections,
  items,
  onChanged,
}: {
  project: ProjectView;
  connections: ConnectionsView | null;
  items: readonly ItemView[];
  onChanged: () => void;
}) {
  const [form, setForm] = useState<EndpointForm>(null);
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [refused, setRefused] = useState<string[] | null>(null);
  const endpoints = connections?.creator_connections ?? [];

  function open(next: NonNullable<EndpointForm>) {
    setForm(next);
    setUrl(next.mode === 'replace' ? next.url : '');
    setToken('');
    setProblem(null);
    setRefused(null);
  }

  async function save() {
    if (!form) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.saveCreatorEndpoint({
        ...(form.mode === 'replace' ? { id: form.id } : {}),
        projectId: project.id,
        url,
        ...(token ? { bearerToken: token } : {}),
      });
      setForm(null);
      setToken('');
      onChanged();
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    setProblem(null);
    setRefused(null);
    try {
      await api.removeCreatorEndpoint(project.id, id);
      onChanged();
    } catch (error) {
      const slugs = refusedSlugs(error);
      if (slugs) setRefused(slugs);
      else setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="panel settings-section connections-section"
      data-settings="endpoint"
    >
      <div className="section-head">
        <h2>Your service URL</h2>
        <button
          type="button"
          className="secondary"
          onClick={() => open({ mode: 'new' })}
          disabled={busy}
        >
          Add endpoint
        </button>
      </div>
      <p className="muted">
        This is the URL Hummingbird calls for one project. The creator client
        appends <span className="mono">v1/metadata</span>,{' '}
        <span className="mono">v1/reservations</span> and{' '}
        <span className="mono">v1/reservations/confirm</span>. A save tests the
        candidate once; nothing is written when it does not answer.
      </p>

      {endpoints.length === 0 ? (
        <Empty>No endpoint yet. Add the base URL of the service you run.</Empty>
      ) : (
        <TableWrap>
          <table className="settings-table" aria-label="Project endpoints">
            <thead>
              <tr>
                <th>Service URL</th>
                <th>Created</th>
                <th>Changed</th>
                <th>Items</th>
                <th>State</th>
                <th>Manage</th>
              </tr>
            </thead>
            <tbody>
              {endpoints.map((endpoint) => {
                const slugs = namedBy(items, endpoint.id, 'creator');
                return (
                  <tr key={endpoint.id} data-endpoint-row={endpoint.id}>
                    <td className="mono" data-label="service url">
                      <span className="endpoint-url">
                        {endpoint.endpoint_url}
                      </span>
                      <CopyValue value={endpoint.endpoint_url} />
                    </td>
                    <td className="mono" data-label="created">
                      {formatDate(endpoint.created_at)}
                    </td>
                    <td className="mono" data-label="changed">
                      {formatDate(endpoint.updated_at)}
                    </td>
                    <td className="connections-items" data-label="items">
                      {slugs.length === 0
                        ? '—'
                        : `${slugs.length} · ${slugs.join(', ')}`}
                    </td>
                    <td data-label="state">
                      <Status value={slugs.length > 0 ? 'in use' : 'unused'} />
                    </td>
                    <td data-label="manage">
                      <span className="connections-actions">
                        <button
                          type="button"
                          className="quiet"
                          onClick={() =>
                            open({
                              mode: 'replace',
                              id: endpoint.id,
                              url: endpoint.endpoint_url,
                              host: hostOf(endpoint.endpoint_url),
                            })
                          }
                          disabled={busy}
                        >
                          Replace
                        </button>
                        <button
                          type="button"
                          className="quiet"
                          onClick={() => void remove(endpoint.id)}
                          disabled={busy}
                        >
                          Remove
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}

      {refused ? (
        <p className="connections-stale">
          {refused.length === 1
            ? '1 item still names'
            : `${refused.length} items still name`}{' '}
          this endpoint: {refused.join(', ')}. Removal is refused, because they
          stop resolving without it.
        </p>
      ) : null}

      {form ? (
        <form
          className="card form endpoint-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <h3>
            {form.mode === 'new' ? 'Add an endpoint' : `Replace ${form.host}`}
          </h3>
          <label>
            Endpoint URL
            <input
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://api.yourservice.com/creator"
              required
            />
          </label>
          <label>
            Bearer token
            {form.mode === 'replace' ? (
              <span className="field-help">
                Leave blank to keep the stored token.
              </span>
            ) : null}
            <input
              type="password"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              autoComplete="off"
              required={form.mode === 'new'}
            />
          </label>
          {problem ? <ErrorBanner message={problem} /> : null}
          <div className="actions">
            <button
              type="submit"
              className={busy ? 'is-busy' : ''}
              disabled={busy}
            >
              {busy ? (
                <>
                  <span className="button-spinner" aria-hidden="true" />
                  save &amp; test…
                </>
              ) : (
                'save & test'
              )}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setForm(null)}
              disabled={busy}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

/* ── Guide ─────────────────────────────────────────────────────────────── */

function Guide({ endpointUrl }: { endpointUrl: string | null }) {
  const endpoint = endpointUrl ?? 'https://api.yourservice.com/creator';
  const metadata = joinUrl(endpoint, 'v1/metadata');
  const reservations = joinUrl(endpoint, 'v1/reservations');
  const confirm = joinUrl(endpoint, 'v1/reservations/confirm');
  const catalog = joinUrl(creatorApiBase, 'v1/provider/catalog');
  const price = joinUrl(
    creatorApiBase,
    'v1/items/{sellable_item_id}/provider-price',
  );

  return (
    <section
      className="panel settings-section settings-guide"
      data-settings="guide"
    >
      <div className="section-head">
        <h2>Integration guide</h2>
      </div>
      <p className="muted">
        Three APIs connect one service. Follow the steps in order. Every value
        you can copy is your own URL or a placeholder, never a stored secret.
      </p>

      <GuideFlow />

      <article className="guide-step">
        <header className="guide-step-head">
          <span className="guide-step-no">01</span>
          <h3>Answer the creator endpoint</h3>
        </header>
        <p>
          Hummingbird calls the service URL you saved above. It posts JSON and
          expects JSON back. The same bearer token you entered on the save is
          sent in <span className="mono">Authorization</span>.
        </p>
        <EndpointContractFigure />
        <dl className="guide-calls">
          <div>
            <dt className="copy-row">
              <span className="label">POST</span>
              <code className="mono">{metadata}</code>
              <CopyValue value={metadata} />
            </dt>
            <dd>
              Return the display metadata for a product reference. The{' '}
              <span className="mono">product_ref</span> must match the request.
            </dd>
          </div>
          <div>
            <dt className="copy-row">
              <span className="label">POST</span>
              <code className="mono">{reservations}</code>
              <CopyValue value={reservations} />
            </dt>
            <dd>
              Reserve one fulfilment unit atomically. Repeating an attempt key
              returns the same reservation.
            </dd>
          </div>
          <div>
            <dt className="copy-row">
              <span className="label">POST</span>
              <code className="mono">{confirm}</code>
              <CopyValue value={confirm} />
            </dt>
            <dd>
              Consume one reservation after payment. Confirmation is idempotent.
            </dd>
          </div>
        </dl>
        <div className="guide-snippets">
          <Snippet
            label="metadata · request"
            value={'{"product_ref":"sku_123"}'}
          />
          <Snippet
            label="metadata · response"
            value={
              '{"product_ref":"sku_123","name":"Flower classifier","description":"Classify a photo.","image_url":"https://cdn.example/flower.png"}'
            }
          />
          <Snippet
            label="reserve · request"
            value={'{"product_ref":"sku_123","attempt_key":"0f7c..."}'}
          />
          <Snippet
            label="reserve · response"
            value={
              '{"status":"reserved","reservation_id":"res_123","expires_at":"2026-12-07T12:00:00Z"}'
            }
          />
          <Snippet
            label="confirm · request"
            value={'{"reservation_id":"res_123","confirmation_key":"4c1e..."}'}
          />
          <Snippet label="confirm · response" value={'{"status":"consumed"}'} />
        </div>
      </article>

      <article className="guide-step">
        <header className="guide-step-head">
          <span className="guide-step-no">02</span>
          <h3>Read the catalog with your creator key</h3>
        </header>
        <p>
          Your service pulls the items and Plan versions it must price. Send a
          creator API key from the panel above as a bearer token.
        </p>
        <CatalogAndPriceFigure />
        <CopyRow label="catalog · GET" value={catalog} />
        <p className="muted">
          Each item carries the ids the price acknowledgement needs, plus the
          provider and the price already stored.
        </p>
        <Snippet
          label="catalog · response"
          value={
            '{"items":[{"sellable_item_id":"item_123","slug":"flower-classifier","plan_version_id":"plan_ver_123","price_minor":2000,"currency":"USD","quota":100,"provider":"stripe","seller_owned":true,"provider_price_id":null}]}'
          }
        />
      </article>

      <article className="guide-step">
        <header className="guide-step-head">
          <span className="guide-step-no">03</span>
          <h3>Acknowledge the provider price</h3>
        </header>
        <p>
          Create the matching price in your own provider account, then send its
          id back. The platform stores the link and uses it at checkout. A new
          Plan version needs a new acknowledgement; an old link never satisfies
          a new version.
        </p>
        <CopyRow label="provider price · PUT" value={price} />
        <Snippet
          label="provider price · request"
          value={
            '{"plan_version_id":"plan_ver_123","provider_price_id":"price_123"}'
          }
        />
        <p className="muted">
          The item is not purchasable until this call succeeds for its current
          Plan version.
        </p>
      </article>

      <aside className="settings-note" aria-label="Scope note">
        <span className="tick" aria-hidden="true" />
        <p>
          API keys are creator-wide. Your service URL and its items belong to
          the project named at the top of this page. Every item names one
          endpoint from its own project.
        </p>
      </aside>
    </section>
  );
}

/* ── Page ──────────────────────────────────────────────────────────────── */

type SettingsData = {
  connections: ConnectionsView | null;
  items: ItemView[];
  keys: CreatorKeyView[];
};

export function ProjectSettingsPage({
  project,
  onChange,
}: {
  project: ProjectView | null;
  onChange: () => void;
}) {
  const load = useCallback(async (): Promise<SettingsData> => {
    const [connections, items, keys] = await Promise.all([
      project
        ? api.listConnections(project.id)
        : Promise.resolve<ConnectionsView | null>(null),
      project ? api.listItems(project.id) : Promise.resolve<ItemView[]>([]),
      api.listCreatorKeys(),
    ]);
    return { connections, items, keys: keys.keys };
  }, [project?.id]);
  const remote = useRemote(load);
  const data = remote.data;
  const firstEndpoint = data?.connections?.creator_connections[0] ?? null;

  return (
    <section className="settings">
      <div className="phead">
        <h1>Project settings</h1>
        <p className="sub">
          One place for the token your service uses and the URL it answers.
        </p>
      </div>
      {project ? <ProjectStrip project={project} onChange={onChange} /> : null}
      {!project ? (
        <Empty>
          Choose a project to manage its endpoint. API keys are creator-wide and
          listed below.
        </Empty>
      ) : null}

      {remote.error ? <ErrorBanner message={remote.error} /> : null}
      {remote.loading && data === null ? (
        <Loading label="Reading settings…" />
      ) : null}

      {data ? (
        <div className="settings-layout">
          <div className="settings-main">
            <KeyPanel keys={data.keys} onChanged={remote.reload} />
            {project ? (
              <EndpointPanel
                project={project}
                connections={data.connections}
                items={data.items}
                onChanged={remote.reload}
              />
            ) : null}
            <Guide endpointUrl={firstEndpoint?.endpoint_url ?? null} />
          </div>
          <aside
            className="annotation settings-anno"
            aria-label="Settings notes"
          >
            <span className="tick" aria-hidden="true" />
            <p>
              Two scopes meet here. API keys belong to the creator account;
              endpoints belong to the selected project.
            </p>
            <div className="label">The loop</div>
            <ol className="checkout-steps">
              <li>
                <span className="rotation-no">01</span> issue a key
              </li>
              <li>
                <span className="rotation-no">02</span> save your service URL
              </li>
              <li>
                <span className="rotation-no">03</span> implement the three
                calls
              </li>
              <li>
                <span className="rotation-no">04</span> acknowledge each price
              </li>
            </ol>
            <p>
              A saved URL is tested once for reachability. A failed save writes
              nothing.
            </p>
          </aside>
        </div>
      ) : null}
    </section>
  );
}
