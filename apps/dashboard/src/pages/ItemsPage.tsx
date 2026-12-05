import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ConnectionsView,
  ItemView,
  PlanView,
  ProjectView,
} from '@flea-market/contracts';
import { api, errorMessage } from '../api';
import {
  CopyBuyLink,
  Empty,
  ErrorBanner,
  Loading,
  PaymentsWarning,
  ProjectStrip,
  Status,
  TableWrap,
} from '../components';
import {
  buyLink,
  currencyDigits,
  formatDate,
  formatDuration,
  formatMoney,
  minorToMajor,
  providerStateLabel,
  shortId,
} from '../format';
import { itemStatus, paymentBlocker } from '../payments';
import { useRemote } from '../useRemote';
import { FeePanel } from './FeePanel';

type Provider = 'stripe' | 'paddle' | 'paypal';

type Draft = {
  id: string | null;
  slug: string;
  plan_version_id: string;
  provider: Provider;
  product_ref: string;
  creator_connection_id: string;
  endpoint_url: string;
  provider_connection_id: string;
  name: string;
  description: string;
  image_url: string;
};

function emptyDraft(plans: PlanView[], connections: ConnectionsView): Draft {
  const creator = connections.creator_connections[0];
  const provider =
    connections.provider_connections.find(
      (connection) => connection.provider === 'stripe',
    ) ??
    connections.provider_connections[0] ??
    null;
  return {
    id: null,
    slug: '',
    plan_version_id: plans[0]?.id ?? '',
    provider: provider?.provider ?? 'stripe',
    product_ref: '',
    creator_connection_id: creator?.id ?? '',
    endpoint_url: creator?.endpoint_url ?? '',
    provider_connection_id: provider?.id ?? '',
    name: '',
    description: '',
    image_url: '',
  };
}

function draftFromItem(item: ItemView): Draft {
  return {
    id: item.id,
    slug: item.slug,
    plan_version_id: item.plan_version_id,
    provider: item.provider,
    product_ref: item.product_ref,
    creator_connection_id: item.creator_connection_id ?? '',
    endpoint_url: item.endpoint_url,
    provider_connection_id: item.provider_connection_id ?? '',
    name: item.display_metadata.name,
    description: item.display_metadata.description,
    image_url: item.display_metadata.image_url,
  };
}

function priceWords(plan: PlanView): string {
  const amount = minorToMajor(plan.price_minor, plan.currency).toFixed(
    currencyDigits(plan.currency),
  );
  return `${amount} ${plan.currency}`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

function connectionFor(item: ItemView, connections: ConnectionsView) {
  return connections.provider_connections.find(
    (candidate) => candidate.id === item.provider_connection_id,
  );
}

/** One reason line, in ink2, when an item cannot sell even though it exists. */
function notSellable(
  item: ItemView,
  plan: PlanView | undefined,
  connections: ConnectionsView,
): string | null {
  if (!plan) return 'No plan version is attached.';
  if (!item.published_at) {
    return 'Not published yet. Publishing makes it buyable and opens its buy link.';
  }
  const connection = connectionFor(item, connections);
  if (connection?.verification_state === 'invalid') {
    return 'Its payment account failed verification, so checkout is refused.';
  }
  if (connection?.verification_state === 'pending') {
    return 'Its payment account is not verified, so payment is paused. The offer is live; buyers can open it, but Buy now is off.';
  }
  return null;
}

function ItemForm({
  projectId,
  draft,
  plans,
  connections,
  onCancel,
  onSaved,
  onConfigure,
}: {
  projectId: string;
  draft: Draft;
  plans: PlanView[];
  connections: ConnectionsView;
  onCancel: () => void;
  onSaved: (item: ItemView) => void;
  onConfigure: () => void;
}) {
  const [value, setValue] = useState(draft);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState<{
    from: PlanView;
    to: PlanView;
  } | null>(null);

  function update(patch: Partial<Draft>) {
    setValue((current) => ({ ...current, ...patch }));
  }

  function chooseProvider(provider: Provider) {
    const connection = connections.provider_connections.find(
      (candidate) => candidate.provider === provider,
    );
    update({
      provider,
      provider_connection_id: connection?.id ?? '',
    });
  }

  function chooseCreatorConnection(id: string) {
    const connection = connections.creator_connections.find(
      (candidate) => candidate.id === id,
    );
    update({
      creator_connection_id: id,
      endpoint_url: connection?.endpoint_url ?? '',
    });
  }

  async function save() {
    setSaving(true);
    setError(null);
    setConfirming(null);
    try {
      const body = {
        project_id: projectId,
        plan_version_id: value.plan_version_id,
        provider: value.provider,
        product_ref: value.product_ref.trim(),
        endpoint_url: value.endpoint_url,
        creator_connection_id: value.creator_connection_id,
        provider_connection_id: value.provider_connection_id,
        display_metadata: {
          name: value.name.trim(),
          description: value.description.trim(),
          image_url: value.image_url.trim(),
        },
      };
      const saved = value.id
        ? await api.updateItem(value.id, body)
        : await api.createItem({ ...body, slug: value.slug.trim() });
      onSaved(saved);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  function submit() {
    const from = plans.find((plan) => plan.id === draft.plan_version_id);
    const to = plans.find((plan) => plan.id === value.plan_version_id);
    if (value.id && from && to && from.id !== to.id) {
      setConfirming({ from, to });
      return;
    }
    void save();
  }

  const providerConnections = connections.provider_connections.filter(
    (connection) => connection.provider === value.provider,
  );
  const creatorConnections = connections.creator_connections;
  const selectedPlan = plans.find((plan) => plan.id === value.plan_version_id);
  const itemPlan = plans.find((plan) => plan.id === draft.plan_version_id);
  const planChoices = value.id
    ? [
        ...(itemPlan
          ? plans.filter((plan) => plan.name === itemPlan.name)
          : plans),
      ].sort((left, right) => right.version - left.version)
    : plans;

  return (
    <form
      className="card form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2>{value.id ? `Edit ${value.slug}` : 'New sellable item'}</h2>
      <div className="grid">
        <label>
          Slug
          <input
            className="mono"
            value={value.slug}
            onChange={(event) => update({ slug: event.target.value })}
            pattern="[a-z0-9][a-z0-9-]{0,127}"
            maxLength={128}
            placeholder="starter-pack"
            readOnly={value.id !== null}
            required
          />
        </label>
        <label>
          Plan version
          <select
            aria-label="Plan version"
            value={value.plan_version_id}
            onChange={(event) =>
              update({ plan_version_id: event.target.value })
            }
            required
          >
            {planChoices.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name} v{plan.version} ·{' '}
                {formatMoney(plan.price_minor, plan.currency)} · {plan.quota}{' '}
                {plan.quota_unit}
              </option>
            ))}
          </select>
        </label>
        <label>
          Currency (from the plan version)
          <input
            className="mono"
            value={selectedPlan?.currency ?? '—'}
            readOnly
            aria-readonly="true"
          />
        </label>
        <label>
          Provider
          <select
            value={value.provider}
            onChange={(event) => chooseProvider(event.target.value as Provider)}
          >
            <option value="stripe">Stripe</option>
            <option value="paddle">Paddle</option>
            <option value="paypal">PayPal</option>
          </select>
        </label>
        <label>
          Product reference
          <input
            className="mono"
            value={value.product_ref}
            onChange={(event) => update({ product_ref: event.target.value })}
            maxLength={255}
            required
          />
        </label>
        <label>
          Creator endpoint
          <select
            value={value.creator_connection_id}
            onChange={(event) => chooseCreatorConnection(event.target.value)}
            required
          >
            {creatorConnections.map((connection) => (
              <option key={connection.id} value={connection.id}>
                {connection.endpoint_url}
              </option>
            ))}
          </select>
        </label>
        <label>
          Endpoint URL
          <input value={value.endpoint_url} readOnly />
        </label>
        <label>
          Provider connection
          <select
            value={value.provider_connection_id}
            onChange={(event) =>
              update({ provider_connection_id: event.target.value })
            }
            required
          >
            {providerConnections.map((connection) => (
              <option key={connection.id} value={connection.id}>
                {connection.provider} · {connection.provider_account_id} ·{' '}
                {providerStateLabel(connection.verification_state)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {creatorConnections.length === 0 ? (
        <p className="field-help">
          No project endpoint yet.{' '}
          <button type="button" className="link" onClick={onConfigure}>
            Add one on Connections
          </button>
          .
        </p>
      ) : null}
      {providerConnections.length === 0 ? (
        <p className="field-help">
          No {value.provider} account is attached.{' '}
          <button type="button" className="link" onClick={onConfigure}>
            Attach one on Connections
          </button>
          .
        </p>
      ) : null}
      <p className="muted">
        Currency is one fact: it comes from the plan version and is never a
        second field. Provider fees are paid by you, directly to the provider.
      </p>

      {selectedPlan ? (
        <FeePanel
          priceMinor={selectedPlan.price_minor}
          currency={selectedPlan.currency}
        />
      ) : null}

      <h3>Display metadata</h3>
      <div className="grid">
        <label>
          Name
          <input
            value={value.name}
            onChange={(event) => update({ name: event.target.value })}
            maxLength={200}
            required
          />
        </label>
        <label>
          Image URL
          <input
            className="mono"
            type="url"
            value={value.image_url}
            onChange={(event) => update({ image_url: event.target.value })}
            maxLength={2000}
            required
          />
        </label>
      </div>
      <label>
        Description
        <textarea
          value={value.description}
          onChange={(event) => update({ description: event.target.value })}
          maxLength={4000}
          rows={3}
        />
      </label>

      {confirming ? (
        <div className="card">
          <h3>Confirm plan version change</h3>
          <p>
            price {priceWords(confirming.from)} -&gt;{' '}
            {priceWords(confirming.to)}, quota {confirming.from.quota} -&gt;{' '}
            {confirming.to.quota}
          </p>
          <p className="muted">
            Checkouts already open keep the price they started with.
          </p>
          <div className="actions">
            <button type="button" onClick={() => void save()}>
              Confirm repoint
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setConfirming(null)}
            >
              Keep current version
            </button>
          </div>
        </div>
      ) : null}

      {error ? <ErrorBanner message={error} /> : null}
      <div className="actions">
        <button
          type="submit"
          disabled={
            saving ||
            creatorConnections.length === 0 ||
            providerConnections.length === 0
          }
        >
          {saving ? 'Saving…' : value.id ? 'Save changes' : 'Create item'}
        </button>
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function PreviewPanel({
  item,
  plan,
  onClose,
}: {
  item: ItemView;
  plan: PlanView | undefined;
  onClose: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);
  return (
    <div
      className="preview-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="preview-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preview-title"
        ref={panel}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
          }
        }}
      >
        <header className="preview-head">
          <span className="label">Buyer preview</span>
          <button
            type="button"
            className="quiet alert-close"
            aria-label="Close buyer preview"
            onClick={onClose}
            ref={close}
          >
            ×
          </button>
        </header>
        <article className="buyer-shell">
          {item.display_metadata.image_url ? (
            <img
              className="buyer-image"
              src={item.display_metadata.image_url}
              alt=""
            />
          ) : null}
          <p className="label">plan</p>
          <h2 id="preview-title">{item.display_metadata.name}</h2>
          <p className="buyer-description">
            {item.display_metadata.description || 'No description yet.'}
          </p>
          {plan ? (
            <dl className="buyer-figures">
              <div>
                <dt>price</dt>
                <dd className="num">
                  {formatMoney(plan.price_minor, plan.currency)}
                </dd>
              </div>
              <div>
                <dt>quota</dt>
                <dd>
                  {plan.quota} {plan.quota_unit}
                </dd>
              </div>
              <div>
                <dt>valid for</dt>
                <dd>{formatDuration(plan.validity_seconds)}</dd>
              </div>
            </dl>
          ) : null}
          <button type="button" disabled>
            Buy now
          </button>
          <p className="field-help">
            This is what buyers see. No account, no project, no plan.
          </p>
        </article>
      </section>
    </div>
  );
}

function ReferenceLink({
  label,
  value,
  onClick,
}: {
  label: string;
  value: string;
  onClick: () => void;
}) {
  return (
    <div className="reference">
      <dt>{label}</dt>
      <dd>
        <button type="button" className="link" onClick={onClick}>
          {value}
        </button>
      </dd>
    </div>
  );
}

function ItemDetail({
  item,
  plan,
  connections,
  onBack,
  onEdit,
  onDuplicate,
  onPublish,
  onPreview,
  onOpenPlan,
  onOpenConnections,
}: {
  item: ItemView;
  plan: PlanView | undefined;
  connections: ConnectionsView;
  onBack: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onPublish: () => void;
  onPreview: () => void;
  onOpenPlan: (name: string) => void;
  onOpenConnections: () => void;
}) {
  const reason = notSellable(item, plan, connections);
  const providerConnection = connectionFor(item, connections);
  const blocker = paymentBlocker(
    providerConnection ? [providerConnection] : [],
  );
  const state = itemStatus(Boolean(item.published_at), providerConnection);
  const creatorConnection = connections.creator_connections.find(
    (candidate) => candidate.id === item.creator_connection_id,
  );
  return (
    <section className="detail-view" data-item-detail={item.slug}>
      <button type="button" className="back-link" onClick={onBack}>
        ← items
      </button>
      <div className="section-head">
        <h1>{item.slug}</h1>
        <div className="actions">
          <CopyBuyLink
            url={buyLink(item.slug, window.location.origin)}
            label="Copy buy link"
            className=""
          />
          <button className="secondary" onClick={onPreview}>
            Preview
          </button>
          <button className="secondary" onClick={onDuplicate}>
            Duplicate
          </button>
          <button className="secondary" onClick={onEdit}>
            Edit
          </button>
          {!item.published_at ? (
            <button onClick={onPublish}>Publish</button>
          ) : null}
        </div>
      </div>
      <p className="muted mono">{shortId(item.id)}</p>
      <p>
        <Status value={state.value} label={state.label} />{' '}
        {reason ? <span className="not-sellable">{reason}</span> : null}
      </p>

      {blocker ? (
        <PaymentsWarning blocker={blocker} onFix={onOpenConnections} />
      ) : null}

      <div className="buy-link-block">
        <p className="label">Your buy link</p>
        <p className="muted">Send this to buyers. They need no account.</p>
        <code className="buy-link-url">
          {buyLink(item.slug, window.location.origin)}
        </code>
      </div>

      <dl className="detail-figures">
        <div>
          <dt>Price</dt>
          <dd className="num">
            {plan ? formatMoney(plan.price_minor, plan.currency) : '—'}
          </dd>
        </div>
        <div>
          <dt>Currency</dt>
          <dd className="num">{plan?.currency ?? '—'}</dd>
        </div>
        <div>
          <dt>Quota</dt>
          <dd className="num">
            {plan ? `${plan.quota} ${plan.quota_unit}` : '—'}
          </dd>
        </div>
        <div>
          <dt>Published</dt>
          <dd>{formatDate(item.published_at ?? null)}</dd>
        </div>
      </dl>

      <div className="detail-block">
        <h2>Display</h2>
        <div className="item-display">
          {item.display_metadata.image_url ? (
            <img
              className="item-thumb"
              src={item.display_metadata.image_url}
              alt=""
            />
          ) : null}
          <div>
            <h3>{item.display_metadata.name}</h3>
            <p className="muted">
              {item.display_metadata.description || 'No description.'}
            </p>
          </div>
        </div>
      </div>

      <div className="detail-block">
        <h2>References</h2>
        <dl className="reference-list">
          <ReferenceLink
            label="plan version"
            value={
              plan ? `${plan.name} v${plan.version}` : item.plan_version_id
            }
            onClick={() => {
              if (plan) onOpenPlan(plan.name);
              else onOpenConnections();
            }}
          />
          <ReferenceLink
            label="provider"
            value={
              providerConnection
                ? `${providerConnection.provider} · ${providerConnection.provider_account_id}`
                : item.provider
            }
            onClick={onOpenConnections}
          />
          <ReferenceLink
            label="endpoint"
            value={
              creatorConnection
                ? hostOf(creatorConnection.endpoint_url)
                : hostOf(item.endpoint_url)
            }
            onClick={onOpenConnections}
          />
        </dl>
      </div>
    </section>
  );
}

export function ItemsPage({
  project,
  onChange,
  focus = null,
  onOpenDetail,
  onBackToList,
  onOpenPlan,
  onOpenConnections,
}: {
  project: ProjectView;
  onChange: () => void;
  /** The route asks for one item's detail, including on a cold load. */
  focus?: { id: string; path: string } | null;
  onOpenDetail: (id: string) => void;
  onBackToList: () => void;
  onOpenPlan: (name: string) => void;
  onOpenConnections: () => void;
}) {
  const load = useCallback(async () => {
    const [items, plans, connections] = await Promise.all([
      api.listItems(project.id),
      api.listPlans(project.id),
      api.listConnections(project.id),
    ]);
    return { items, plans, connections };
  }, [project.id]);
  const remote = useRemote(load);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [detailId, setDetailId] = useState<string | null>(focus?.id ?? null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const scroll = useRef(0);

  useEffect(() => {
    setDetailId(null);
    setDraft(null);
    setPreviewId(null);
  }, [project.id]);

  const appliedFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!remote.data) return;
    if (focus) {
      if (focus.path === appliedFocus.current) return;
      appliedFocus.current = focus.path;
      setDraft(null);
      setPreviewId(null);
      setDetailId(focus.id);
      window.scrollTo({ top: 0 });
      return;
    }
    if (appliedFocus.current === null) return;
    appliedFocus.current = null;
    setDetailId(null);
    requestAnimationFrame(() => window.scrollTo({ top: scroll.current }));
  }, [focus, remote.data]);

  function openDetail(id: string) {
    scroll.current = window.scrollY;
    onOpenDetail(id);
  }

  function backToList() {
    onBackToList();
  }

  async function publish(item: ItemView) {
    setActionError(null);
    try {
      await api.publishItem(project.id, item.id);
      remote.reload();
    } catch (failure) {
      setActionError(errorMessage(failure));
    }
  }

  const data = remote.data;
  const detailItem =
    detailId && data
      ? (data.items.find((item) => item.id === detailId) ?? null)
      : null;
  const planFor = useCallback(
    (item: ItemView) =>
      data?.plans.find((plan) => plan.id === item.plan_version_id),
    [data],
  );
  const previewItem =
    previewId && data
      ? (data.items.find((item) => item.id === previewId) ?? null)
      : null;
  const previewPanel = previewItem ? (
    <PreviewPanel
      item={previewItem}
      plan={planFor(previewItem)}
      onClose={() => setPreviewId(null)}
    />
  ) : null;

  if (detailItem && data) {
    const plan = planFor(detailItem);
    return (
      <section>
        {draft ? (
          <ItemForm
            key={draft.id ?? 'new'}
            projectId={project.id}
            draft={draft}
            plans={data.plans}
            connections={data.connections}
            onCancel={() => setDraft(null)}
            onSaved={(saved) => {
              setDraft(null);
              onOpenDetail(saved.id);
              remote.reload();
            }}
            onConfigure={onOpenConnections}
          />
        ) : (
          <ItemDetail
            item={detailItem}
            plan={plan}
            connections={data.connections}
            onBack={backToList}
            onEdit={() => setDraft(draftFromItem(detailItem))}
            onDuplicate={() =>
              setDraft({
                ...draftFromItem(detailItem),
                id: null,
                slug: '',
              })
            }
            onPublish={() => void publish(detailItem)}
            onPreview={() => setPreviewId(detailItem.id)}
            onOpenPlan={onOpenPlan}
            onOpenConnections={onOpenConnections}
          />
        )}
        {previewPanel}
        {actionError ? <ErrorBanner message={actionError} /> : null}
      </section>
    );
  }

  const pageBlocker = paymentBlocker(
    data?.connections.provider_connections ?? [],
  );

  return (
    <section>
      <div className="section-head">
        <h1>Sellable items</h1>
        {!draft && data ? (
          <button
            onClick={() => setDraft(emptyDraft(data.plans, data.connections))}
          >
            New item
          </button>
        ) : null}
      </div>
      <ProjectStrip project={project} onChange={onChange} />
      {pageBlocker ? (
        <PaymentsWarning blocker={pageBlocker} onFix={onOpenConnections} />
      ) : null}
      <p className="muted">
        Publishing fetches display metadata from the creator endpoint. An item
        is purchasable only after it is published.
      </p>

      {draft && data ? (
        <ItemForm
          key={draft.id ?? 'new'}
          projectId={project.id}
          draft={draft}
          plans={data.plans}
          connections={data.connections}
          onCancel={() => setDraft(null)}
          onSaved={(saved) => {
            setDraft(null);
            onOpenDetail(saved.id);
            remote.reload();
            window.scrollTo({ top: 0 });
          }}
          onConfigure={onOpenConnections}
        />
      ) : null}

      {remote.error ? <ErrorBanner message={remote.error} /> : null}
      {actionError ? <ErrorBanner message={actionError} /> : null}
      {remote.loading ? (
        <Loading />
      ) : data === null ? null : data.items.length === 0 ? (
        <Empty>No sellable items yet.</Empty>
      ) : (
        <TableWrap>
          <table className="offer-table">
            <thead>
              <tr>
                <th>Offer</th>
                <th>Plan</th>
                <th>Provider</th>
                <th>Product ref</th>
                <th>State</th>
                <th>Share</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => {
                const plan = data.plans.find(
                  (candidate) => candidate.id === item.plan_version_id,
                );
                const connection = connectionFor(item, data.connections);
                const state = itemStatus(
                  Boolean(item.published_at),
                  connection,
                );
                return (
                  <tr key={item.id}>
                    <td data-label="offer">
                      <button
                        type="button"
                        className="link"
                        onClick={() => openDetail(item.id)}
                      >
                        {item.slug}
                      </button>
                      <div className="muted mono">{shortId(item.id)}</div>
                    </td>
                    <td data-label="plan">
                      {plan
                        ? `${plan.name} v${plan.version}`
                        : shortId(item.plan_version_id)}
                    </td>
                    <td data-label="provider">{item.provider}</td>
                    <td className="mono" data-label="product ref">
                      {item.product_ref}
                    </td>
                    <td data-label="state">
                      <Status value={state.value} label={state.label} />
                    </td>
                    <td className="offer-share" data-label="share">
                      <CopyBuyLink
                        url={buyLink(item.slug, window.location.origin)}
                      />
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setPreviewId(item.id)}
                      >
                        Preview
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
      {previewPanel}
    </section>
  );
}
