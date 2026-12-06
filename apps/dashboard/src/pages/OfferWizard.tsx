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
  formatDuration,
  formatMoney,
  majorToMinor,
  maskAccount,
  providerName,
  providerStateLabel,
} from '../format';
import { useRemote } from '../useRemote';
import { FeePanel } from './FeePanel';
import { BuyerCardPreview, DefaultImagePicker } from './ItemMedia';

type PlanSource = 'new' | 'existing';

type WizardValue = {
  planSource: PlanSource;
  existingPlanVersionId: string;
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
    planSource: 'new',
    existingPlanVersionId: '',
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

/** One choice per plan: its current version, else its highest version. */
function currentPlanVersions(plans: PlanView[]): PlanView[] {
  const current = new Map<string, PlanView>();
  for (const plan of plans) {
    const held = current.get(plan.name);
    if (
      !held ||
      (plan.current && !held.current) ||
      (!held.current && !plan.current && plan.version > held.version)
    ) {
      current.set(plan.name, plan);
    }
  }
  return [...current.values()].sort((left, right) =>
    left.name.localeCompare(right.name),
  );
}

export function OfferWizard({
  project,
  plans,
  connections,
  onCancel,
  onConfigure,
  onOpenOptions,
  onOpen,
}: {
  project: ProjectView;
  plans: PlanView[];
  connections: ConnectionsView;
  onCancel: () => void;
  onConfigure: () => void;
  onOpenOptions: () => void;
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
  const existingPlans = currentPlanVersions(plans);
  const chosenExisting =
    existingPlans.find((plan) => plan.id === current?.existingPlanVersionId) ??
    existingPlans[0];
  const usingExisting = current?.planSource === 'existing';
  const shownPriceMinor = usingExisting
    ? (chosenExisting?.price_minor ?? 0)
    : priceMinor;
  const shownCurrency = usingExisting
    ? (chosenExisting?.currency ?? 'USD')
    : (current?.currency ?? 'USD');

  function update(patch: Partial<WizardValue>) {
    if (!current) return;
    setValue({ ...current, ...patch });
  }

  async function create() {
    if (!current || !chosenProvider || !chosenCreator) return;
    if (usingExisting) {
      if (!chosenExisting) {
        setError('No plan version is available. Choose New plan.');
        return;
      }
    } else {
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
    }
    setSaving(true);
    setError(null);
    const item = {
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
    };
    try {
      if (usingExisting && chosenExisting) {
        const created = await api.createItem({
          project_id: project.id,
          plan_version_id: chosenExisting.id,
          ...item,
        });
        setCreated({ plan: chosenExisting, item: created });
      } else {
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
          item,
        });
        setCreated(result);
      }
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
        A new plan creates the plan version and the item in one confirmed step.
        An existing plan links the item to a plan you already have. The offer
        starts as a draft; the buy link works after you publish.
      </p>

      <h3>Plan</h3>
      <div className="grid">
        <label>
          Plan source
          <select
            value={current.planSource}
            onChange={(event) =>
              update({ planSource: event.target.value as PlanSource })
            }
          >
            <option value="new">New plan</option>
            <option value="existing">Existing plan</option>
          </select>
        </label>
      </div>
      {usingExisting ? (
        <label>
          Existing plan
          <select
            aria-label="Existing plan"
            value={chosenExisting?.id ?? ''}
            onChange={(event) =>
              update({ existingPlanVersionId: event.target.value })
            }
            required
          >
            {existingPlans.length === 0 ? (
              <option value="">No plan version in this project</option>
            ) : null}
            {existingPlans.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name} · v{plan.version} ·{' '}
                {formatMoney(plan.price_minor, plan.currency)} · {plan.quota}{' '}
                {plan.quota_unit} · {formatDuration(plan.validity_seconds)}
                {plan.current ? ' · current' : ''}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <div className="grid">
          <label>
            Plan name
            <input
              value={current.planName}
              onChange={(event) => update({ planName: event.target.value })}
              maxLength={200}
              required
            />
            <span className="field-help">
              One name per project. Every version stays under it.
            </span>
          </label>
          <label>
            Price and currency
            <span className="money-picker">
              <span className="money-shell">
                <input
                  className="mono"
                  inputMode="decimal"
                  value={current.price}
                  onChange={(event) => update({ price: event.target.value })}
                  placeholder="5.00"
                  required
                />
                <span className="money-unit" aria-hidden="true">
                  {current.currency}
                </span>
              </span>
              <select
                aria-label="Currency"
                value={current.currency}
                onChange={(event) => update({ currency: event.target.value })}
              >
                {(data?.currencies ?? ['USD']).map((currency) => (
                  <option key={currency} value={currency}>
                    {currency}
                  </option>
                ))}
              </select>
            </span>
            <span className="field-help">
              The amount the buyer pays and its currency. Both stay fixed for
              this version.
            </span>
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
            <span className="field-help">
              How many units the buyer gets in one purchase.
            </span>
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
            <span className="field-help">
              What one unit means for your service.
            </span>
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
            <span className="field-help">
              How long access lasts after the buyer claims the code.
            </span>
          </label>
        </div>
      )}
      <p className="field-help">
        Need another currency, unit or period?{' '}
        <button type="button" className="link" onClick={onOpenOptions}>
          configure offer options
        </button>
      </p>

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
          <span className="field-help">
            The last part of the buy link. Lowercase letters, numbers and
            hyphens. It never changes after the item exists.
          </span>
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
          <span className="field-help">
            The account that takes the payment. An item keeps its provider after
            the first order.
          </span>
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
          <span className="field-help">
            The product id your service knows. We send it on each checkout and
            usage call so your endpoint knows which product was bought, and we
            use it to read display metadata.
          </span>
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
          <span className="field-help">
            Your service, reached over HTTPS. It validates purchases and serves
            display metadata.
          </span>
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
      <p className="field-help">
        These fields are the whole buyer page. The preview below updates as you
        type.
      </p>
      <div className="grid">
        <div className="field">
          <label>
            Name
            <input
              value={current.name}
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
            value={current.imageUrl}
            onChange={(event) => update({ imageUrl: event.target.value })}
            maxLength={2000}
            required
          />
          <span className="field-help">
            Paste the URL of your own image, or pick a bundled image below.
          </span>
        </label>
      </div>
      <DefaultImagePicker
        value={current.imageUrl}
        onChange={(imageUrl) => update({ imageUrl })}
      />
      <label>
        Description
        <textarea
          value={current.description}
          onChange={(event) => update({ description: event.target.value })}
          maxLength={4000}
          rows={3}
        />
        <span className="field-help">
          Plain text shown under the name on the offer page. Blank is allowed.
        </span>
      </label>

      <BuyerCardPreview
        name={current.name}
        description={current.description}
        imageUrl={current.imageUrl}
        priceMinor={shownPriceMinor > 0 ? shownPriceMinor : undefined}
        currency={shownCurrency}
        provider={chosenProvider?.provider ?? 'stripe'}
      />

      {shownPriceMinor > 0 ? (
        <FeePanel priceMinor={shownPriceMinor} currency={shownCurrency} />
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
