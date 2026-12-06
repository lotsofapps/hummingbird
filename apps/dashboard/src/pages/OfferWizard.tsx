import { useCallback, useState } from 'react';
import type {
  ConnectionsView,
  CreateOfferView,
  ItemView,
  PlanView,
  ProjectView,
} from '@flea-market/contracts';
import { api, errorMessage } from '../api';
import { CopyBuyLink, ErrorBanner, Loading } from '../components';
import {
  buyLink,
  majorToMinor,
  maskAccount,
  providerName,
  providerStateLabel,
} from '../format';
import { useRemote } from '../useRemote';
import { FeePanel } from './FeePanel';

type WizardValue = {
  planName: string;
  price: string;
  currency: string;
  quota: string;
  quotaUnit: string;
  validityDays: string;
  slug: string;
  providerConnectionId: string;
  productRef: string;
  creatorConnectionId: string;
  name: string;
  description: string;
  imageUrl: string;
};

function initialValue(
  options: {
    currencies: string[];
    quota_units: string[];
    validity_presets: number[];
  },
  connections: ConnectionsView,
): WizardValue {
  const provider = connections.provider_connections.find(
    (connection) => !connection.retired_at,
  );
  const creator = connections.creator_connections[0];
  const validity = options.validity_presets[0] ?? 2_592_000;
  return {
    planName: '',
    price: '',
    currency: options.currencies[0] ?? 'USD',
    quota: '100',
    quotaUnit: options.quota_units[0] ?? 'requests',
    validityDays: String(Math.round(validity / 86_400)),
    slug: '',
    providerConnectionId: provider?.id ?? '',
    productRef: '',
    creatorConnectionId: creator?.id ?? '',
    name: '',
    description: '',
    imageUrl: '',
  };
}

export function OfferWizard({
  project,
  plans,
  connections,
  onCancel,
  onConfigure,
  onOpen,
}: {
  project: ProjectView;
  plans: PlanView[];
  connections: ConnectionsView;
  onCancel: () => void;
  onConfigure: () => void;
  onOpen: (item: ItemView) => void;
}) {
  const options = useRemote(
    useCallback(() => api.offerOptions(project.id), [project.id]),
  );
  const [value, setValue] = useState<WizardValue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<CreateOfferView | null>(null);
  const [publishing, setPublishing] = useState(false);

  const data = options.data;
  const current = value ?? (data ? initialValue(data, connections) : null);
  const activeProviders = connections.provider_connections.filter(
    (connection) => !connection.retired_at,
  );
  const chosenProvider = activeProviders.find(
    (connection) => connection.id === current?.providerConnectionId,
  );
  const chosenCreator = connections.creator_connections.find(
    (connection) => connection.id === current?.creatorConnectionId,
  );
  const priceMinor =
    current && /^\d+(\.\d{1,2})?$/.test(current.price)
      ? majorToMinor(Number(current.price), current.currency)
      : 0;

  function update(patch: Partial<WizardValue>) {
    if (!current) return;
    setValue({ ...current, ...patch });
  }

  async function create() {
    if (!current || !chosenProvider || !chosenCreator) return;
    if (!current.price || priceMinor <= 0) {
      setError('Enter a price above zero.');
      return;
    }
    if (
      !Number.isInteger(Number(current.quota)) ||
      Number(current.quota) <= 0
    ) {
      setError('Enter a whole quota above zero.');
      return;
    }
    if (
      Number.isNaN(Number(current.validityDays)) ||
      Number(current.validityDays) <= 0
    ) {
      setError('Enter a validity above zero days.');
      return;
    }
    if (plans.some((plan) => plan.name === current.planName.trim())) {
      setError('A plan with that name already exists. Pick another name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await api.createOffer({
        project_id: project.id,
        plan: {
          name: current.planName.trim(),
          price_minor: priceMinor,
          currency: current.currency,
          quota: Number(current.quota),
          quota_unit: current.quotaUnit,
          validity_seconds: Number(current.validityDays) * 86_400,
          operations: {},
        },
        item: {
          slug: current.slug.trim(),
          provider: chosenProvider.provider,
          product_ref: current.productRef.trim(),
          endpoint_url: chosenCreator.endpoint_url,
          creator_connection_id: chosenCreator.id,
          provider_connection_id: chosenProvider.id,
          display_metadata: {
            name: current.name.trim(),
            description: current.description.trim(),
            image_url: current.imageUrl.trim(),
          },
        },
      });
      setCreated(result);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  async function publish() {
    if (!created) return;
    setPublishing(true);
    setError(null);
    try {
      const published = await api.publishItem(project.id, created.item.id);
      onOpen(published);
    } catch (failure) {
      setError(errorMessage(failure));
      setPublishing(false);
    }
  }

  if (created) {
    return (
      <section className="card form offer-wizard" data-offer-created>
        <h2>Offer created</h2>
        <p>
          {created.item.display_metadata.name} is a draft. Publish it to make
          the buy link live.
        </p>
        <div className="buy-link-block">
          <span className="label">BUY LINK</span>
          <p className="mono buy-link-url">
            {buyLink(created.item.slug, window.location.origin)}
          </p>
          <CopyBuyLink
            label="Copy buy link"
            url={buyLink(created.item.slug, window.location.origin)}
          />
        </div>
        {error ? <ErrorBanner message={error} /> : null}
        <div className="actions">
          <button
            type="button"
            onClick={() => void publish()}
            disabled={publishing}
          >
            {publishing ? 'Publishing…' : 'Publish offer'}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => onOpen(created.item)}
          >
            Open offer
          </button>
        </div>
      </section>
    );
  }

  if (!current) {
    return (
      <section className="card form offer-wizard">
        {options.error ? <ErrorBanner message={options.error} /> : <Loading />}
      </section>
    );
  }

  const blocked = !chosenProvider || !chosenCreator;

  return (
    <form
      className="card form offer-wizard"
      data-offer-wizard
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
    >
      <h2>New offer</h2>
      <p className="muted">
        One confirmed step creates the plan version and the item. The offer
        starts as a draft; the buy link works after you publish.
      </p>

      <h3>Plan</h3>
      <div className="grid">
        <label>
          Plan name
          <input
            value={current.planName}
            onChange={(event) => update({ planName: event.target.value })}
            maxLength={200}
            required
          />
        </label>
        <label>
          Price
          <input
            className="mono"
            inputMode="decimal"
            value={current.price}
            onChange={(event) => update({ price: event.target.value })}
            placeholder="5.00"
            required
          />
        </label>
        <label>
          Currency
          <select
            value={current.currency}
            onChange={(event) => update({ currency: event.target.value })}
          >
            {(data?.currencies ?? ['USD']).map((currency) => (
              <option key={currency} value={currency}>
                {currency}
              </option>
            ))}
          </select>
        </label>
        <label>
          Quota
          <input
            className="mono"
            inputMode="numeric"
            value={current.quota}
            onChange={(event) => update({ quota: event.target.value })}
            required
          />
        </label>
        <label>
          Quota unit
          <select
            value={current.quotaUnit}
            onChange={(event) => update({ quotaUnit: event.target.value })}
          >
            {(data?.quota_units ?? ['requests']).map((unit) => (
              <option key={unit} value={unit}>
                {unit}
              </option>
            ))}
          </select>
        </label>
        <label>
          Validity (days)
          <input
            className="mono"
            inputMode="numeric"
            value={current.validityDays}
            onChange={(event) => update({ validityDays: event.target.value })}
            required
          />
        </label>
      </div>

      <h3>Item</h3>
      <div className="grid">
        <label>
          Slug
          <input
            className="mono"
            value={current.slug}
            onChange={(event) => update({ slug: event.target.value })}
            pattern="[a-z0-9][a-z0-9\-]{0,127}"
            maxLength={128}
            placeholder="starter-pack"
            required
          />
        </label>
        <label>
          Provider account
          <select
            value={current.providerConnectionId}
            onChange={(event) =>
              update({ providerConnectionId: event.target.value })
            }
            required
          >
            {activeProviders.length === 0 ? (
              <option value="">No connected provider</option>
            ) : null}
            {activeProviders.map((connection) => (
              <option key={connection.id} value={connection.id}>
                {providerName(connection.provider)} ·{' '}
                {maskAccount(connection.provider_account_id)} ·{' '}
                {providerStateLabel(connection.verification_state)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Product reference
          <input
            className="mono"
            value={current.productRef}
            onChange={(event) => update({ productRef: event.target.value })}
            maxLength={255}
            required
          />
        </label>
        <label>
          Creator endpoint
          <select
            value={current.creatorConnectionId}
            onChange={(event) =>
              update({ creatorConnectionId: event.target.value })
            }
            required
          >
            {connections.creator_connections.map((connection) => (
              <option key={connection.id} value={connection.id}>
                {connection.endpoint_url}
              </option>
            ))}
          </select>
        </label>
      </div>

      {activeProviders.length === 0 ? (
        <p className="field-help">
          No provider account is connected.{' '}
          <button type="button" className="link" onClick={onConfigure}>
            Attach one on Connections
          </button>
          .
        </p>
      ) : null}
      {connections.creator_connections.length === 0 ? (
        <p className="field-help">
          No project endpoint yet.{' '}
          <button type="button" className="link" onClick={onConfigure}>
            Add one on Connections
          </button>
          .
        </p>
      ) : null}

      <h3>Display metadata</h3>
      <div className="grid">
        <label>
          Name
          <input
            value={current.name}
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
            value={current.imageUrl}
            onChange={(event) => update({ imageUrl: event.target.value })}
            maxLength={2000}
            required
          />
        </label>
      </div>
      <label>
        Description
        <textarea
          value={current.description}
          onChange={(event) => update({ description: event.target.value })}
          maxLength={4000}
          rows={3}
        />
      </label>

      {priceMinor > 0 ? (
        <FeePanel priceMinor={priceMinor} currency={current.currency} />
      ) : null}

      <div className="buy-link-block" data-wizard-link>
        <span className="label">BUY LINK · BEFORE PUBLISH</span>
        <p className="mono buy-link-url">
          {current.slug
            ? buyLink(current.slug.trim(), window.location.origin)
            : 'Add a slug to see the link'}
        </p>
        {current.slug ? (
          <CopyBuyLink
            label="Copy buy link"
            url={buyLink(current.slug.trim(), window.location.origin)}
          />
        ) : null}
        <p className="muted">
          The link is reserved now and works after you publish.
        </p>
      </div>

      {error ? <ErrorBanner message={error} /> : null}
      <div className="actions">
        <button type="submit" disabled={saving || blocked}>
          {saving ? 'Creating…' : 'Create offer'}
        </button>
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
