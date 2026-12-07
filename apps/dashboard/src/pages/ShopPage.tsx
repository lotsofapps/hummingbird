import { useCallback } from 'react';
import type { AuditEntryView, ProjectView } from '@flea-market/contracts';
import { api } from '../api';
import { ErrorBanner, Loading } from '../components';
import { formatDate, formatDuration, providerName, shortId } from '../format';
import { useRemote } from '../useRemote';
import { AlertsPage } from './AlertsPage';
import { ConnectionsPage } from './ConnectionsPage';

type Shop = {
  options: Awaited<ReturnType<typeof api.offerOptions>>;
  audit: AuditEntryView[];
  checkoutUrl: string | null;
  provider: string | null;
};

function sentence(entry: AuditEntryView): string {
  return `${entry.actor_type} ${entry.action.replaceAll('.', ' ')} on ${
    entry.entity_type
  } ${shortId(entry.entity_id)} · ${formatDate(entry.occurred_at)}`;
}

function validity(seconds: number): string {
  return formatDuration(seconds);
}

export function ShopPage({
  project,
  onChange,
  onEditOptions,
  onOpenAudit,
  onOpenOrders,
  onOpenSettings,
}: {
  project: ProjectView;
  onChange: () => void;
  onEditOptions: () => void;
  onOpenAudit: () => void;
  onOpenOrders: () => void;
  onOpenSettings: () => void;
}) {
  const load = useCallback(async (): Promise<Shop> => {
    const [options, audit, connections] = await Promise.all([
      api.offerOptions(project.id),
      api.listAudit(project.id, 20),
      api.listConnections(project.id),
    ]);
    const active = connections.provider_connections.find(
      (connection) => !connection.retired_at,
    );
    return {
      options,
      audit,
      checkoutUrl: active?.checkout_url ?? null,
      provider: active?.provider ?? null,
    };
  }, [project.id]);
  const remote = useRemote(load);
  const data = remote.data;

  return (
    <section className="shop" data-shop="screen">
      <div className="phead">
        <h1>Shop</h1>
        <p className="sub">
          Creator-wide connections. Each item picks its provider.
        </p>
      </div>

      {remote.error ? <ErrorBanner message={remote.error} /> : null}
      {remote.loading && data === null ? <Loading /> : null}

      <ConnectionsPage
        project={project}
        onChange={onChange}
        embedded
        onOpenSettings={onOpenSettings}
      />

      <p className="footnote shop-note">
        Each item picks its provider when it is created or edited. The provider
        cannot change after the first order; duplicate the item instead.
      </p>

      {data ? (
        <section className="panel shop-options" data-shop-options>
          <div className="section-head">
            <h2>Offer options</h2>
            <button type="button" className="secondary" onClick={onEditOptions}>
              Edit offer options
            </button>
          </div>
          <dl className="shop-options-list">
            <div>
              <dt>Currencies</dt>
              <dd>{data.options.currencies.join(', ')}</dd>
            </div>
            <div>
              <dt>Quota units</dt>
              <dd>{data.options.quota_units.join(', ')}</dd>
            </div>
            <div>
              <dt>Validity presets</dt>
              <dd>{data.options.validity_presets.map(validity).join(' · ')}</dd>
            </div>
            <div>
              <dt>Operations</dt>
              <dd>
                {data.options.operation_names.length > 0
                  ? data.options.operation_names.join(', ')
                  : 'None yet'}
              </dd>
            </div>
          </dl>
        </section>
      ) : null}

      {data ? (
        <section className="panel shop-history" data-shop-history>
          <div className="section-head">
            <h2>History</h2>
            <button type="button" className="secondary" onClick={onOpenAudit}>
              Open full log
            </button>
          </div>
          {data.audit.length === 0 ? (
            <p className="muted">No history yet.</p>
          ) : (
            <ul className="history-list">
              {data.audit.slice(0, 5).map((entry) => (
                <li key={entry.id}>{sentence(entry)}</li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {data?.checkoutUrl && data.provider ? (
        <p className="provider-link">
          <a href={data.checkoutUrl}>Open {providerName(data.provider)}</a>
        </p>
      ) : null}

      <AlertsPage
        project={project}
        onChange={onChange}
        onOpenOrders={onOpenOrders}
        embedded
      />
    </section>
  );
}
