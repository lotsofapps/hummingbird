import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  ConnectionsView,
  EntitlementView,
  ItemView,
  OrderView,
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
  Status,
  TableWrap,
} from '../components';
import {
  buyLink,
  currencyDigits,
  formatDuration,
  formatMoney,
  maskAccount,
  minorToMajor,
  providerName,
  providerStateLabel,
} from '../format';
import { itemStatus, paymentBlocker } from '../payments';
import { useRemote } from '../useRemote';
import { CouponsPage } from './CouponsPage';
import { PlansPage } from './PlansPage';
import { FeePanel } from './FeePanel';
import { OfferWizard } from './OfferWizard';
import { BuyerCardPreview, DefaultImagePicker } from './ItemMedia';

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

/** Every plan version in the project, grouped by name, current first. */
function planGroups(
  plans: PlanView[],
): { name: string; versions: PlanView[] }[] {
  const groups = new Map<string, PlanView[]>();
  for (const plan of plans) {
    const versions = groups.get(plan.name) ?? [];
    versions.push(plan);
    groups.set(plan.name, versions);
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, versions]) => ({
      name,
      versions: versions
        .slice()
        .sort(
          (left, right) =>
            Number(right.current) - Number(left.current) ||
            right.version - left.version,
        ),
    }));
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
  return null;
}

/**
 * The buyer page is paused only for the four reasons the design names: an
 * invalid connection, no acknowledged provider price, an archived project,
 * or display metadata the buyer page cannot serve.
 */
function previewBlocked(
  item: ItemView,
  plan: PlanView | undefined,
  connections: ConnectionsView,
  project: ProjectView,
): boolean {
  if (project.state === 'archived') return true;
  if (!plan || !item.product_ref.trim()) return true;
  if (connectionFor(item, connections)?.verification_state === 'invalid') {
    return true;
  }
  return !item.display_metadata.name.trim();
}

function ItemForm({
  projectId,
  draft,
  plans,
  connections,
  onCancel,
  onSaved,
  onConfigure,
  onOpenPlans,
}: {
  projectId: string;
  draft: Draft;
  plans: PlanView[];
  connections: ConnectionsView;
  onCancel: () => void;
  onSaved: (item: ItemView) => void;
  onConfigure: () => void;
  onOpenPlans: () => void;
}) {
  const [value, setValue] = useState(draft);
  const [error, setError] = useState<string | null>(null);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState<{
    from: PlanView;
    to: PlanView;
  } | null>(null);

  function update(patch: Partial<Draft>) {
    setValue((current) => ({ ...current, ...patch }));
  }

  function chooseProviderConnection(id: string) {
    const connection = connections.provider_connections.find(
      (candidate) => candidate.id === id,
    );
    update({
      provider_connection_id: id,
      provider: connection?.provider ?? value.provider,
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

  async function readMetadata() {
    if (!value.creator_connection_id || !value.product_ref.trim()) return;
    setReading(true);
    setMetadataError(null);
    try {
      const preview = await api.itemMetadataPreview({
        project_id: projectId,
        creator_connection_id: value.creator_connection_id,
        product_ref: value.product_ref.trim(),
      });
      update({
        name: preview.name,
        description: preview.description,
        image_url: preview.image_url,
      });
    } catch (failure) {
      setMetadataError(errorMessage(failure));
    } finally {
      setReading(false);
    }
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

  const providerChoices = connections.provider_connections.filter(
    (connection) =>
      !connection.retired_at || connection.id === value.provider_connection_id,
  );
  const creatorConnections = connections.creator_connections;
  const selectedPlan = plans.find((plan) => plan.id === value.plan_version_id);
  const planChoices = planGroups(plans);

  return (
    <form
      className="card form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2>{value.id ? `Edit ${value.slug}` : 'Duplicate offer'}</h2>
      <p className="muted">
        An item is one offer buyers can buy. It links one plan version, one
        provider account and one creator endpoint. The display fields below are
        all a buyer sees.
      </p>
      <div className="grid">
        <label>
          Slug
          <input
            className="mono"
            value={value.slug}
            onChange={(event) => update({ slug: event.target.value })}
            pattern="[a-z0-9][a-z0-9\-]{0,127}"
            maxLength={128}
            placeholder="starter-pack"
            readOnly={value.id !== null}
            required
          />
          <span className="field-help">
            The last part of the buy link. Lowercase letters, numbers and
            hyphens. It never changes after the item exists.
          </span>
        </label>
        <div className="field">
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
              {planChoices.map((group) => (
                <optgroup key={group.name} label={group.name}>
                  {group.versions.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name} v{plan.version} ·{' '}
                      {formatMoney(plan.price_minor, plan.currency)} ·{' '}
                      {plan.quota} {plan.quota_unit}
                      {plan.current ? ' · current' : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <span className="field-help">
            Sets the price, currency, quota and validity. A new version changes
            the price without changing orders already placed.
          </span>
        </div>
        <div className="field">
          <label>
            Price and currency (from the plan version)
            <span className="money-shell">
              <input
                className="mono"
                value={
                  selectedPlan
                    ? minorToMajor(
                        selectedPlan.price_minor,
                        selectedPlan.currency,
                      ).toFixed(currencyDigits(selectedPlan.currency))
                    : '—'
                }
                readOnly
                aria-readonly="true"
              />
              <span className="money-unit" aria-hidden="true">
                {selectedPlan?.currency ?? '—'}
              </span>
            </span>
          </label>
          <span className="field-help">
            Both come from the plan version. To sell in another currency, add it
            in offer options, then make a plan version in that currency.{' '}
            <button type="button" className="link" onClick={onOpenPlans}>
              Open Plans
            </button>
          </span>
        </div>
        <label>
          Provider account
          <select
            value={value.provider_connection_id}
            onChange={(event) => chooseProviderConnection(event.target.value)}
            required
          >
            {providerChoices.map((connection) => (
              <option key={connection.id} value={connection.id}>
                {providerName(connection.provider)} ·{' '}
                {maskAccount(connection.provider_account_id)} ·{' '}
                {providerStateLabel(connection.verification_state)}
              </option>
            ))}
          </select>
          <span className="field-help">
            The account that takes the payment. An item keeps its provider after
            the first order; duplicate the item to change it.
          </span>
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
          <span className="field-help">
            The product id your service knows. We send it on each checkout and
            usage call so your endpoint knows which product was bought, and we
            use it to read display metadata below.
          </span>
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
          <span className="field-help">
            Your service, reached over HTTPS. It validates purchases and serves
            display metadata.
          </span>
        </label>
        <label>
          Endpoint URL
          <input value={value.endpoint_url} readOnly />
          <span className="field-help">
            Read-only. It comes from the chosen creator endpoint.
          </span>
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
      {providerChoices.length === 0 ? (
        <p className="field-help">
          No provider account is connected.{' '}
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
      <p className="field-help">
        These fields are the whole buyer page. Read them from your endpoint, or
        type them yourself.
      </p>
      <div className="actions">
        <button
          type="button"
          className="secondary"
          onClick={() => void readMetadata()}
          disabled={
            reading || !value.product_ref.trim() || !value.creator_connection_id
          }
        >
          {reading ? 'Reading…' : 'Read from endpoint'}
        </button>
      </div>
      <p className="field-help">
        Reads the name, description and image your endpoint serves for this
        product reference. It fills the fields below and saves nothing.
      </p>
      {metadataError ? <ErrorBanner message={metadataError} /> : null}
      <div className="grid">
        <div className="field">
          <label>
            Name
            <input
              value={value.name}
              onChange={(event) => update({ name: event.target.value })}
              maxLength={200}
              required
            />
          </label>
          <span className="field-help">
            The title buyers see on the offer page.
          </span>
        </div>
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
          <span className="field-help">
            Paste the URL of your own image, or pick a bundled image below.
          </span>
        </label>
      </div>
      <DefaultImagePicker
        value={value.image_url}
        onChange={(imageUrl) => update({ image_url: imageUrl })}
      />
      <label>
        Description
        <textarea
          value={value.description}
          onChange={(event) => update({ description: event.target.value })}
          maxLength={4000}
          rows={3}
        />
        <span className="field-help">
          Plain text shown under the name on the offer page. Blank is allowed.
        </span>
      </label>

      <BuyerCardPreview
        name={value.name}
        description={value.description}
        imageUrl={value.image_url}
        priceMinor={selectedPlan?.price_minor}
        currency={selectedPlan?.currency}
        provider={value.provider}
      />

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
          <p className="muted">
            The new version needs its provider price acknowledged before the
            item can sell.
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
            providerChoices.length === 0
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
  paused,
  onClose,
}: {
  item: ItemView;
  plan: PlanView | undefined;
  paused: boolean;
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
  return createPortal(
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
          <div className="buyer-sample" data-preview-sample>
            <div>
              <span className="muted">POST</span> /v1/classify
            </div>
            <div>{'{ "image": "flower.jpg" }'}</div>
            <div className="muted">→</div>
            <div>{'{ "label": "daisy", "score": 0.97 }'}</div>
            <p className="label">SAMPLE REQUEST · 100 PER PACK</p>
          </div>
          <p className="buyer-seller">
            Sold by <b>Willow Labs</b> ·{' '}
            <span className="preview-link">Contact</span> ·{' '}
            <span className="preview-link">Terms</span>
          </p>
          <p className="label">plan</p>
          <h2 id="preview-title">
            {item.display_metadata.name || 'Starter pack'}
          </h2>
          <p className="buyer-description">
            {item.display_metadata.description ||
              '100 requests to the flower classifier. Claim one code to get an API key, valid 30 days after you claim.'}
          </p>
          <div className="buyer-price">
            <span className="mono buyer-amount">
              {plan ? formatMoney(plan.price_minor, plan.currency) : '$5.00'}
            </span>
            <span className="buyer-provider">
              {providerName(item.provider)} · secure
            </span>
          </div>
          {paused ? (
            <div className="buyer-paused">
              <b>BUYING IS PAUSED</b>
              <span>No payment can be taken right now.</span>
            </div>
          ) : null}
          <button type="button" className="buyer-buy" disabled={paused}>
            {paused ? 'Buy now · paused' : 'Buy now'}
          </button>
          <p className="field-help">
            This is what buyers see. No account, no project, no plan.
          </p>
        </article>
      </section>
    </div>,
    document.body,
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
  planVersions,
  projectName,
  orders,
  entitlements,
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
  planVersions: PlanView[];
  projectName: string;
  orders: OrderView[];
  entitlements: EntitlementView[];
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
  const name = item.display_metadata.name || item.slug;
  const paidMinor = orders
    .filter((order) => order.payment_status === 'paid')
    .reduce((total, order) => total + order.price_minor, 0);
  const currency = plan?.currency ?? orders[0]?.currency ?? 'USD';
  const accessInUse = entitlements.filter(
    (entitlement) =>
      entitlement.state !== 'expired' && entitlement.state !== 'revoked',
  ).length;
  const summary = plan
    ? `${plan.quota} ${plan.quota_unit} · ${formatDuration(
        plan.validity_seconds,
      )} · ${formatMoney(plan.price_minor, plan.currency)} · for ${projectName}`
    : `No plan version · for ${projectName}`;

  return (
    <section className="detail-view" data-item-detail={item.slug}>
      <button type="button" className="back-link" onClick={onBack}>
        ← Offers
      </button>
      <p className="crumbs">Offers / {name}</p>
      <div className="section-head">
        <h1>{name}</h1>
        <div className="actions">
          <CopyBuyLink
            url={buyLink(item.slug, window.location.origin)}
            label="Copy buy link"
            className=""
          />
          <button className="secondary" onClick={onEdit}>
            Edit
          </button>
          <button className="secondary" onClick={onDuplicate}>
            Duplicate
          </button>
          {!item.published_at ? (
            <button onClick={onPublish}>Publish</button>
          ) : null}
        </div>
      </div>
      <p className="detail-summary">
        <Status value={state.value} label={state.label} />{' '}
        <span className="muted">{summary}</span>{' '}
        {reason ? <span className="not-sellable">{reason}</span> : null}
      </p>

      {blocker ? (
        <PaymentsWarning blocker={blocker} onFix={onOpenConnections} />
      ) : null}

      <p className="provider-rule">
        {providerConnection ? (
          <>
            <b>
              {providerName(providerConnection.provider)} ·{' '}
              {maskAccount(providerConnection.provider_account_id)} ·{' '}
              {providerConnection.verification_state}
            </b>
            {providerConnection.verification_state === 'pending'
              ? ' Pending does not block checkout.'
              : providerConnection.verification_state === 'verified'
                ? ' Verified. Checkout is open.'
                : ''}
            <br />
          </>
        ) : null}
        Each item picks its provider. It cannot change after the first order;
        duplicate the item instead.
      </p>

      <div className="buy-link-block">
        <p className="k">Your buy link</p>
        <div className="linkfield">
          <code className="buy-link-url">
            {buyLink(item.slug, window.location.origin)}
          </code>
          <CopyBuyLink
            url={buyLink(item.slug, window.location.origin)}
            label="Copy"
          />
          <button type="button" className="secondary" onClick={onPreview}>
            Preview
          </button>
        </div>
        <p className="footnote">
          This is what buyers see. No account, no project, no plan.
        </p>
      </div>

      <section className="detail-block" data-price-versions>
        <h2>Price versions</h2>
        <table className="table version-table">
          <thead>
            <tr>
              <th>Version</th>
              <th className="r">Price</th>
              <th>Quota</th>
              <th>Validity</th>
            </tr>
          </thead>
          <tbody>
            {planVersions
              .slice()
              .sort((left, right) => left.version - right.version)
              .map((version) => (
                <tr key={version.id}>
                  <td>
                    v{version.version}
                    {version.current ? (
                      <span className="muted"> · current</span>
                    ) : null}
                  </td>
                  <td className="r mono">
                    {formatMoney(version.price_minor, version.currency)}
                  </td>
                  <td>
                    {version.quota} {version.quota_unit}
                  </td>
                  <td>{formatDuration(version.validity_seconds)}</td>
                </tr>
              ))}
          </tbody>
        </table>
        <div className="actions">
          {plan ? (
            <button
              type="button"
              className="secondary"
              onClick={() => onOpenPlan(plan.name)}
            >
              New price version
            </button>
          ) : null}
        </div>
      </section>

      <dl className="detail-figures">
        <div>
          <dt>Orders</dt>
          <dd className="num">{orders.length}</dd>
        </div>
        <div>
          <dt>Paid</dt>
          <dd className="num">{formatMoney(paidMinor, currency)}</dd>
        </div>
        <div>
          <dt>Access in use</dt>
          <dd className="num">{accessInUse}</dd>
        </div>
      </dl>

      {plan ? <WhatYouReceive plan={plan} provider={item.provider} /> : null}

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
                ? `${providerConnection.provider} · ${maskAccount(providerConnection.provider_account_id)}`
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

function WhatYouReceive({
  plan,
  provider,
}: {
  plan: PlanView;
  provider: string;
}) {
  const quote = useRemote(
    useCallback(
      () =>
        api.quoteFees({
          price_minor: plan.price_minor,
          currency: plan.currency,
        }),
      [plan.price_minor, plan.currency],
    ),
  );
  const fee = quote.data?.quotes.find((entry) => entry.provider === provider);
  const label = providerName(provider);
  return (
    <div className="detail-block" data-what-you-receive>
      <h2>What you receive</h2>
      <p>
        {fee
          ? `Buyer pays ${formatMoney(plan.price_minor, plan.currency)}. ${label} keeps ${formatMoney(fee.fee_minor, plan.currency)}. You receive ${formatMoney(fee.net_minor, plan.currency)}. That is ${(fee.effective_bps / 100).toFixed(1)}% of the sale.`
          : `Buyer pays ${formatMoney(plan.price_minor, plan.currency)}. Fees are not available right now.`}
      </p>
      <p>
        {label} collects tax for you. Sales under $10 pay a larger share in
        fixed fees.
      </p>
    </div>
  );
}

export function ItemsPage({
  project,
  onChange,
  focus = null,
  subview = 'offers',
  planFocus = null,
  onSubView,
  onOpenDetail,
  onBackToList,
  onOpenPlan,
  onOpenPlanDetail,
  onBackToPlans,
  onOpenConnections,
}: {
  project: ProjectView;
  onChange: () => void;
  /** The route asks for one item's detail, including on a cold load. */
  focus?: { id: string; path: string } | null;
  subview?: 'offers' | 'plans' | 'coupons';
  planFocus?: { name: string; path: string } | null;
  onSubView: (view: 'offers' | 'plans' | 'coupons') => void;
  onOpenDetail: (id: string) => void;
  onBackToList: () => void;
  onOpenPlan: (name: string) => void;
  onOpenPlanDetail: (name: string) => void;
  onBackToPlans: () => void;
  onOpenConnections: () => void;
}) {
  const load = useCallback(async () => {
    const [items, plans, connections, orders, entitlements] = await Promise.all(
      [
        api.listItems(project.id),
        api.listPlans(project.id),
        api.listConnections(project.id),
        api.listOrders(project.id, 100),
        api.listEntitlements(project.id, 100),
      ],
    );
    return { items, plans, connections, orders, entitlements };
  }, [project.id]);
  const remote = useRemote(load);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [creating, setCreating] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(focus?.id ?? null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'live' | 'draft' | 'attention'>(
    'all',
  );
  const scroll = useRef(0);

  useEffect(() => {
    setDetailId(null);
    setDraft(null);
    setCreating(false);
    setPreviewId(null);
  }, [project.id]);

  const appliedFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!remote.data) return;
    if (focus) {
      if (focus.path === appliedFocus.current) return;
      appliedFocus.current = focus.path;
      setDraft(null);
      setCreating(false);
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
  const previewPanel =
    previewItem && data ? (
      <PreviewPanel
        item={previewItem}
        plan={planFor(previewItem)}
        paused={previewBlocked(
          previewItem,
          planFor(previewItem),
          data.connections,
          project,
        )}
        onClose={() => setPreviewId(null)}
      />
    ) : null;

  if (subview === 'plans') {
    return (
      <section className="offers-view">
        <OffersHeader onSubView={onSubView} current="plans" />
        <PlansPage
          project={project}
          onChange={onChange}
          onOpenTab={() => onSubView('plans')}
          focus={planFocus}
          onOpenDetail={onOpenPlanDetail}
          onBackToList={onBackToPlans}
          embedded
        />
      </section>
    );
  }

  if (subview === 'coupons') {
    return (
      <section className="offers-view">
        <OffersHeader onSubView={onSubView} current="coupons" />
        <CouponsPage project={project} embedded />
      </section>
    );
  }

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
            onOpenPlans={() => onSubView('plans')}
          />
        ) : (
          <ItemDetail
            item={detailItem}
            plan={plan}
            planVersions={
              plan
                ? data.plans.filter(
                    (candidate) =>
                      candidate.name === plan.name ||
                      candidate.id === detailItem.plan_version_id,
                  )
                : []
            }
            projectName={project.name}
            orders={data.orders.filter(
              (order) => order.sellable_item_id === detailItem.id,
            )}
            entitlements={data.entitlements.filter((entitlement) =>
              data.orders.some(
                (order) =>
                  order.id === entitlement.order_id &&
                  order.sellable_item_id === detailItem.id,
              ),
            )}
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

  const decorated = (data?.items ?? []).map((item) => {
    const plan = data?.plans.find(
      (candidate) => candidate.id === item.plan_version_id,
    );
    const connection = data ? connectionFor(item, data.connections) : undefined;
    const state = itemStatus(Boolean(item.published_at), connection);
    return { item, plan, connection, state };
  });
  const counts = {
    all: decorated.length,
    live: decorated.filter((row) => row.state.value === 'live').length,
    draft: decorated.filter((row) => row.state.value === 'draft').length,
    attention: decorated.filter((row) => row.state.value === 'attention')
      .length,
  };
  const shown = decorated.filter(
    (row) => filter === 'all' || row.state.value === filter,
  );

  return (
    <section className="offers-view">
      <OffersHeader onSubView={onSubView} current="offers" />
      <div className="offers-head">
        <div className="filters" role="group" aria-label="Filter offers">
          {(
            [
              ['all', 'All'],
              ['live', 'Live'],
              ['draft', 'Draft'],
              ['attention', 'Needs attention'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={filter === value ? 'chip on' : 'chip'}
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {label} <span className="count">{counts[value]}</span>
            </button>
          ))}
        </div>
        {!draft && !creating && data ? (
          <button onClick={() => setCreating(true)}>New offer</button>
        ) : null}
      </div>

      {pageBlocker ? (
        <PaymentsWarning blocker={pageBlocker} onFix={onOpenConnections} />
      ) : null}

      {creating && data ? (
        <OfferWizard
          project={project}
          plans={data.plans}
          connections={data.connections}
          onCancel={() => setCreating(false)}
          onConfigure={onOpenConnections}
          onOpenOptions={() => onSubView('plans')}
          onOpen={(item) => {
            setCreating(false);
            onOpenDetail(item.id);
            remote.reload();
            window.scrollTo({ top: 0 });
          }}
        />
      ) : null}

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
          onOpenPlans={() => onSubView('plans')}
        />
      ) : null}

      {remote.error ? <ErrorBanner message={remote.error} /> : null}
      {actionError ? <ErrorBanner message={actionError} /> : null}
      {remote.loading ? (
        <Loading />
      ) : data === null ? null : data.items.length === 0 ? (
        <Empty>No offers yet.</Empty>
      ) : (
        <>
          {shown
            .filter((row) => row.state.value !== 'live')
            .map((row) =>
              row.state.value === 'draft' ? (
                <div className="reason-panel" key={`reason-${row.item.id}`}>
                  <div>
                    <b>{row.item.display_metadata.name || row.item.slug}</b>
                    <p>
                      Draft. Publishing makes it buyable and opens its buy link.
                    </p>
                  </div>
                  <button type="button" onClick={() => void publish(row.item)}>
                    Publish offer
                  </button>
                </div>
              ) : (
                <div
                  className="reason-panel is-red"
                  key={`reason-${row.item.id}`}
                >
                  <div>
                    <b>{row.item.display_metadata.name || row.item.slug}</b>
                    <p>
                      Checkout is refused. The provider connection failed
                      verification, so this offer cannot sell.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="secondary"
                    onClick={onOpenConnections}
                  >
                    Open Connections
                  </button>
                </div>
              ),
            )}
          <TableWrap>
            <table className="offer-table">
              <thead>
                <tr>
                  <th>Offer</th>
                  <th>Provider</th>
                  <th className="r">Price</th>
                  <th>Quota</th>
                  <th>Validity</th>
                  <th>State</th>
                  <th>Share</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(({ item, plan, connection, state }) => (
                  <tr key={item.id} data-offer-row={item.id}>
                    <td data-label="offer">
                      <button
                        type="button"
                        className="link"
                        onClick={() => openDetail(item.id)}
                      >
                        {item.display_metadata.name || item.slug}
                      </button>
                      {item.published_at ? (
                        <div className="muted mono offer-url">
                          {buyLink(item.slug, window.location.origin).replace(
                            /^https?:\/\//,
                            '',
                          )}
                        </div>
                      ) : (
                        <div className="muted offer-url">Not published yet</div>
                      )}
                    </td>
                    <td data-label="provider">
                      {providerName(item.provider)}
                      {connection ? (
                        <span className="muted">
                          {' '}
                          · {providerStateLabel(connection.verification_state)}
                        </span>
                      ) : null}
                    </td>
                    <td className="r mono" data-label="price">
                      {plan
                        ? formatMoney(plan.price_minor, plan.currency)
                        : '—'}
                    </td>
                    <td data-label="quota">
                      {plan ? `${plan.quota} ${plan.quota_unit}` : '—'}
                    </td>
                    <td data-label="validity">
                      {plan ? formatDuration(plan.validity_seconds) : '—'}
                    </td>
                    <td data-label="state">
                      <Status value={state.value} label={state.label} />
                    </td>
                    <td className="offer-share" data-label="share">
                      {item.published_at ? (
                        <CopyBuyLink
                          label="Copy link"
                          url={buyLink(item.slug, window.location.origin)}
                        />
                      ) : (
                        <span className="muted">—</span>
                      )}
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setPreviewId(item.id)}
                      >
                        Preview
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </>
      )}
      {previewPanel}
    </section>
  );
}

function OffersHeader({
  current,
  onSubView,
}: {
  current: 'offers' | 'plans' | 'coupons';
  onSubView: (view: 'offers' | 'plans' | 'coupons') => void;
}) {
  return (
    <>
      <div className="phead">
        <h1>Offers</h1>
        <p className="sub">What buyers can buy, and what they get.</p>
      </div>
      <div className="subtabs" role="tablist" aria-label="Offer sub-views">
        {(
          [
            ['offers', 'Offers'],
            ['plans', 'Plans'],
            ['coupons', 'Coupons'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={current === value}
            className={current === value ? 'subtab on' : 'subtab'}
            onClick={() => onSubView(value)}
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );
}
