import { useCallback, useState } from 'react';
import type {
  CreatorConnectionView,
  ItemView,
  OfferOptionsView,
  PlanView,
  ProjectView,
  ProviderConnectionView,
} from '@hummingbird/contracts';
import { api } from '../api';
import { formatDuration, formatMoney, pluralize } from '../format';
import { useRemote } from '../useRemote';
import { OfferWizard } from './OfferWizard';
import { EmptyNote, ErrorNote, LoadingNote, RefreshStatus } from './ui';

type OffersData = {
  items: ItemView[];
  plans: PlanView[];
  connections: CreatorConnectionView[];
  providers: ProviderConnectionView[];
  options: OfferOptionsView;
};

export function OfferList({
  project,
  items,
  plans,
  onOpen,
}: {
  project: ProjectView;
  items: ItemView[];
  plans: PlanView[];
  onOpen: (id: string) => void;
}) {
  const planById = new Map(plans.map((plan) => [plan.id, plan]));
  const archived = project.state === 'archived';
  return (
    <div className="olist">
      {items.map((item) => {
        const plan = planById.get(item.plan_version_id);
        const state = archived
          ? 'archived'
          : item.published_at !== null
            ? 'live'
            : 'draft';
        return (
          <a
            className="orow"
            key={item.id}
            href={`/offers/${encodeURIComponent(item.id)}`}
            onClick={(event) => {
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey ||
                event.button !== 0
              )
                return;
              event.preventDefault();
              onOpen(item.id);
            }}
          >
            <span className="n">{item.slug}</span>
            <span className="p">
              {plan
                ? `${formatMoney(plan.price_minor, plan.currency)} · ${
                    plan.quota
                  } ${plan.quota_unit} · valid ${formatDuration(
                    plan.validity_seconds,
                  )}`
                : item.display_metadata.name}
            </span>
            <span className={state === 'live' ? 's' : 's mut'}>{state}</span>
          </a>
        );
      })}
      {items.length === 0 ? (
        <EmptyNote>No offers yet. Create one to start selling.</EmptyNote>
      ) : null}
    </div>
  );
}

export function NewOfferAction({
  project,
  onNew,
}: {
  project: ProjectView;
  onNew: () => void;
}) {
  if (project.state === 'archived') {
    return (
      <>
        <button
          type="button"
          className="lnk"
          disabled
          title="The project is archived."
        >
          New offer
        </button>
        <span className="quiet">The project is archived.</span>
      </>
    );
  }
  return (
    <a
      className="lnk new"
      href="#"
      onClick={(event) => {
        event.preventDefault();
        onNew();
      }}
    >
      New offer
    </a>
  );
}

export function OffersPage({
  project,
  navigate,
}: {
  project: ProjectView;
  navigate: (next: string) => void;
}) {
  const load = useCallback(async (): Promise<OffersData> => {
    const [items, plans, connections, providers, options] = await Promise.all([
      api.listItems(project.id),
      api.listPlans(project.id),
      api.listConnections(project.id),
      api.listProviderConnections(),
      api.offerOptions(project.id),
    ]);
    return {
      items,
      plans,
      connections: connections.creator_connections,
      providers: providers.connections,
      options,
    };
  }, [project.id]);
  const remote = useRemote(load);
  const [wizard, setWizard] = useState(false);

  const header = (
    <div className="head band-offers">
      <h2>Offers</h2>
    </div>
  );

  if (remote.loading && !remote.data && !remote.error) {
    return (
      <>
        {header}
        <LoadingNote what="offers" layout="rows" />
      </>
    );
  }
  if (remote.error && !remote.data) {
    return (
      <>
        {header}
        <ErrorNote error={remote.error} label="Could not read offers" />
      </>
    );
  }

  const data = remote.data;
  const items = data?.items ?? [];
  const plans = data?.plans ?? [];
  const planCount = new Set(plans.map((plan) => plan.name)).size;

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />

      <OfferList
        project={project}
        items={items}
        plans={plans}
        onOpen={(itemId) => navigate(`/offers/${encodeURIComponent(itemId)}`)}
      />

      <div className="listacts">
        <NewOfferAction project={project} onNew={() => setWizard(true)} />
        <a
          className="lnk"
          href="/offers/plans"
          onClick={(event) => {
            event.preventDefault();
            navigate('/offers/plans');
          }}
        >
          Plans · {planCount} {pluralize(planCount, 'plan')}
        </a>
      </div>

      {wizard && data && project.state === 'live' ? (
        <OfferWizard
          project={project}
          plans={data.plans}
          items={data.items}
          connections={data.connections}
          providers={data.providers}
          options={data.options}
          navigate={navigate}
          onClose={() => setWizard(false)}
          onCreated={(itemId) => {
            setWizard(false);
            navigate(`/offers/${encodeURIComponent(itemId)}`);
          }}
        />
      ) : null}
    </>
  );
}
