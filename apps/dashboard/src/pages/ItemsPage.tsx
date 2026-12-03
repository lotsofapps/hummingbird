import { useCallback, useState } from 'react';
import type {
  ConnectionsView,
  ItemView,
  PlanView,
  ProjectView,
} from '@flea-market/contracts';
import { api, errorMessage } from '../api';
import {
  Empty,
  ErrorBanner,
  Loading,
  ProjectStrip,
  Status,
  TableWrap,
} from '../components';
import { currencyDigits, formatMoney, minorToMajor, shortId } from '../format';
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

function ItemForm({
  projectId,
  draft,
  plans,
  connections,
  onCancel,
  onSaved,
}: {
  projectId: string;
  draft: Draft;
  plans: PlanView[];
  connections: ConnectionsView;
  onCancel: () => void;
  onSaved: () => void;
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
      if (value.id) await api.updateItem(value.id, body);
      else await api.createItem({ ...body, slug: value.slug.trim() });
      onSaved();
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
                {connection.provider} · {connection.provider_account_id}
              </option>
            ))}
          </select>
        </label>
      </div>

      {creatorConnections.length === 0 ? (
        <ErrorBanner message="No creator connection is provisioned. Ask the platform operator." />
      ) : null}
      {providerConnections.length === 0 ? (
        <ErrorBanner
          message={`No ${value.provider} connection is provisioned. Ask the platform operator.`}
        />
      ) : null}
      <p className="muted">
        The endpoint URL is fixed by the creator connection. Provider fees are
        paid by you, directly to the provider.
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

export function ItemsPage({
  project,
  onChange,
}: {
  project: ProjectView;
  onChange: () => void;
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
  const [actionError, setActionError] = useState<string | null>(null);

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
          onSaved={() => {
            setDraft(null);
            remote.reload();
          }}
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
          <table>
            <thead>
              <tr>
                <th>Slug</th>
                <th>Plan</th>
                <th>Provider</th>
                <th>Product ref</th>
                <th>State</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => {
                const plan = data.plans.find(
                  (candidate) => candidate.id === item.plan_version_id,
                );
                return (
                  <tr key={item.id}>
                    <td>
                      {item.slug}
                      <div className="muted mono">{shortId(item.id)}</div>
                    </td>
                    <td>
                      {plan
                        ? `${plan.name} v${plan.version}`
                        : shortId(item.plan_version_id)}
                    </td>
                    <td>{item.provider}</td>
                    <td className="mono">{item.product_ref}</td>
                    <td>
                      <Status
                        value={item.published_at ? 'published' : 'draft'}
                      />
                    </td>
                    <td className="numeric">
                      <button
                        className="secondary"
                        onClick={() => setDraft(draftFromItem(item))}
                      >
                        Edit
                      </button>{' '}
                      <button
                        className="secondary"
                        onClick={() =>
                          setDraft({
                            ...draftFromItem(item),
                            id: null,
                            slug: '',
                          })
                        }
                      >
                        Duplicate
                      </button>{' '}
                      {!item.published_at ? (
                        <button
                          className="secondary"
                          onClick={() => void publish(item)}
                        >
                          Publish
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
    </section>
  );
}
