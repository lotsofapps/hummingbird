import { useCallback, useState } from 'react';
import type {
  CreatorConnectionView,
  ItemView,
  OfferOptionsView,
  PlanView,
  ProjectServiceView,
  ProjectView,
} from '@hummingbird/contracts';
import { api } from '../api';
import { formatDuration, formatMoney, offerName, pluralize } from '../format';
import { useRemote } from '../useRemote';
import { OfferWizard } from './OfferWizard';
import {
  BackTrail,
  EmptyNote,
  ErrorNote,
  LoadingNote,
  RefreshStatus,
} from './ui';

type OffersData = {
  items: ItemView[];
  plans: PlanView[];
  connections: CreatorConnectionView[];
  services: ProjectServiceView[];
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
  return (
    <div className="olist">
      {items.map((item) => {
        const plan = planById.get(item.plan_version_id);
        const archived =
          project.status === 'archived' || item.stage === 'archived';
        const live =
          !archived && item.stage === 'published' && project.status === 'live';
        const state = archived ? 'archived' : live ? 'live' : item.stage;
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
              {plan ? (
                <>
                  <b>{formatMoney(plan.price_minor, plan.currency)}</b> ·{' '}
                  {plan.quota} {plan.quota_unit} · valid{' '}
                  {formatDuration(plan.validity_seconds)}
                </>
              ) : (
                offerName(item.display_metadata, item.slug)
              )}
            </span>
            <span
              className={
                state === 'live'
                  ? 's done'
                  : state === 'archived'
                    ? 's mut'
                    : 's draft'
              }
            >
              {state}
              {!item.on_sale.on_sale ? ` · ${item.on_sale.reason}` : ''}
            </span>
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
  if (project.status === 'archived') {
    return (
      <>
        <button
          type="button"
          className="btn off"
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
      className="btn new"
      href="#"
      onClick={(event) => {
        event.preventDefault();
        onNew();
      }}
    >
      + New offer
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
    const [items, plans, connections, services, options] = await Promise.all([
      api.listItems(project.id),
      api.listPlans(project.id),
      api.listConnections(project.id),
      api.listServices(project.id),
      api.offerOptions(project.id),
    ]);
    return {
      items,
      plans,
      connections: connections.creator_connections,
      services,
      options,
    };
  }, [project.id]);
  const remote = useRemote(load);
  const [wizard, setWizard] = useState(false);

  const header = (
    <div className="head band-offers">
      <BackTrail current="Offers" navigate={navigate} />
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
  const liveCount = items.filter(
    (item) => item.stage === 'published' && project.status === 'live',
  ).length;
  const draftCount = items.length - liveCount;

  return (
    <>
      {header}
      <RefreshStatus loading={remote.loading} error={remote.error} />

      <div className="deck">
        <div className="deckctl">
          <NewOfferAction project={project} onNew={() => setWizard(true)} />
          <a
            className="btn ghost"
            href="/offers/plans"
            onClick={(event) => {
              event.preventDefault();
              navigate('/offers/plans');
            }}
          >
            Plans · {planCount} {pluralize(planCount, 'plan')}
          </a>
          <span className="sp" />
          <span className="decksum">
            <b>{items.length}</b> offers · <b>{liveCount}</b> live ·{' '}
            <b>{draftCount}</b> draft
          </span>
        </div>
      </div>

      <div className="cols offershead">
        <span>Offer</span>
        <span className="c-terms">Plan terms</span>
        <span className="r">Status</span>
      </div>

      <OfferList
        project={project}
        items={items}
        plans={plans}
        onOpen={(itemId) => navigate(`/offers/${encodeURIComponent(itemId)}`)}
      />

      {wizard && data && project.status !== 'archived' ? (
        <OfferWizard
          project={project}
          plans={data.plans}
          items={data.items}
          connections={data.connections}
          services={data.services}
          options={data.options}
          onRefresh={remote.reload}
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
