import { useEffect, useState } from 'react';
import type {
  ItemView,
  PlanView,
  ProjectView,
  ServicePlanView,
} from '@hummingbird/contracts';
import { api } from '../api';
import { buyLink, formatMoney } from '../format';
import { goLiveGate } from './ServicePlan';
import { ErrorNote, Sheet } from './ui';

export type SellingOffer = {
  id: string;
  name: string;
  price: string | null;
  slug: string;
  linkId: string;
  buyUrl: string | null;
};

function sellingOffers(
  items: readonly ItemView[],
  plans: readonly PlanView[],
  buyerOrigin: string | null,
): SellingOffer[] {
  const planById = new Map(plans.map((plan) => [plan.id, plan]));
  return items
    .filter((item) => item.on_sale.on_sale)
    .map((item) => {
      const plan = planById.get(item.plan_version_id);
      return {
        id: item.id,
        name: item.display_metadata.name,
        price: plan ? formatMoney(plan.price_minor, plan.currency) : null,
        slug: item.slug,
        linkId: item.link_id,
        buyUrl: buyerOrigin ? buyLink(item.link_id, buyerOrigin) : null,
      };
    });
}

const stageLabels: Record<ProjectView['stage'], string> = {
  draft: 'Draft',
  published: 'Published',
  archived: 'Archived',
};

export function SandboxSwitchDialog({
  project,
  offers,
  loading,
  loadError,
  actionError,
  busy,
  onClose,
  onConfirm,
}: {
  project: ProjectView;
  offers: readonly SellingOffer[];
  loading: boolean;
  loadError: unknown;
  actionError: unknown;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [acknowledged, setAcknowledged] = useState(false);
  const confirmDisabled =
    !acknowledged || busy || loading || Boolean(loadError);
  return (
    <Sheet
      label="Project mode"
      name="Switch to sandbox?"
      meta={`${project.name} · ${stageLabels[project.stage]} · Live`}
      onClose={onClose}
    >
      <div className="mode-alarm" role="note" data-mode-alarm>
        <div className="mode-alarm-title">Warning: live sales stop now</div>
        <p>
          Switching this project to Sandbox stops every live offer selling
          immediately. This changes the project mode only. It does not change
          the console view, and other projects keep their own modes.
        </p>
      </div>
      <div className="sect first" data-sandbox-warning>
        <div className="k">
          {`Offers selling now${
            !loading && !loadError ? ` (${offers.length})` : ''
          }`}
        </div>
        <div className="v">
          <p>
            <b>
              These offers stop selling immediately when the project switches to
              sandbox:
            </b>
          </p>
          {loading ? (
            <p className="mut" data-selling-offers-loading>
              Reading selling offers…
            </p>
          ) : loadError ? (
            <ErrorNote
              error={loadError}
              label="Could not read the selling offers"
            />
          ) : offers.length > 0 ? (
            <ul className="mode-offers" data-selling-offers>
              {offers.map((offer) => (
                <li key={offer.id} data-selling-offer={offer.id}>
                  <b>{offer.name}</b>
                  {offer.price ? ` · ${offer.price}` : ''} ·{' '}
                  <span data-offer-slug>{offer.slug}</span>
                  {offer.buyUrl ? (
                    <>
                      {' '}
                      ·{' '}
                      <a href={offer.buyUrl} data-offer-buy-link>
                        {offer.buyUrl}
                      </a>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mut" data-selling-offers-empty>
              No offers are selling right now.
            </p>
          )}
        </div>
      </div>
      <div className="sect">
        <div className="k">What changes</div>
        <div className="v">
          <ul className="mode-consequences" data-switch-consequences>
            <li>
              These offers stop selling immediately. Buyers cannot start a
              checkout.
            </li>
            <li>
              This project&apos;s live service slots are freed and stop counting
              against your plan.
            </li>
            <li>
              Past live sales will not show in Sales while the project is in
              sandbox. Orders and claims are kept, and buyers can still redeem
              claims.
            </li>
            <li>
              The console view stays as it is. Only this project changes mode.
            </li>
          </ul>
        </div>
      </div>
      <div className="confirm" data-mode-confirm-panel>
        <div className="clab">Confirm switch to sandbox</div>
        <label className="mode-ack">
          <input
            type="checkbox"
            checked={acknowledged}
            disabled={busy || loading || Boolean(loadError)}
            onChange={(event) => setAcknowledged(event.target.checked)}
            data-mode-ack
          />
          <span>
            I understand that offers stop selling immediately and that past live
            sales will not show in Sales while this project is in sandbox.
          </span>
        </label>
        <div className="acts">
          <button
            type="button"
            className="lnk dngr"
            disabled={confirmDisabled}
            aria-busy={busy || undefined}
            onClick={() => {
              if (confirmDisabled) return;
              onConfirm();
            }}
            data-mode-confirm
          >
            {busy ? 'Switching to sandbox…' : 'Switch to sandbox'}
          </button>
          <button
            type="button"
            className="lnk"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
        </div>
        <ErrorNote error={actionError} label="Could not switch to sandbox" />
      </div>
    </Sheet>
  );
}

export function ProjectModeSwitch({
  project,
  plan,
  onChanged,
}: {
  project: ProjectView;
  plan: ServicePlanView | null;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [serviceCount, setServiceCount] = useState<number | null>(null);
  const [serviceError, setServiceError] = useState<unknown>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [offers, setOffers] = useState<SellingOffer[]>([]);
  const [offersLoading, setOffersLoading] = useState(false);
  const [offersError, setOffersError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<unknown>(null);

  useEffect(() => {
    if (project.mode !== 'sandbox' || project.stage === 'archived') {
      setServiceCount(null);
      setServiceError(null);
      return;
    }
    let active = true;
    setServiceCount(null);
    setServiceError(null);
    api.listServices(project.id).then(
      (services) => {
        if (active) setServiceCount(services.length);
      },
      (failure: unknown) => {
        if (active) setServiceError(failure);
      },
    );
    return () => {
      active = false;
    };
  }, [project.id, project.mode, project.stage]);

  useEffect(() => {
    if (!dialogOpen) return;
    let active = true;
    setOffers([]);
    setOffersLoading(true);
    setOffersError(null);
    setActionError(null);
    Promise.all([
      api.listItems(project.id),
      api.listPlans(project.id),
      api.publicConfig().catch(() => null),
    ])
      .then(([items, plans, config]) => {
        if (!active) return;
        const origin = config?.buyer_url?.replace(/\/+$/, '') ?? null;
        setOffers(sellingOffers(items, plans, origin));
      })
      .catch((failure: unknown) => {
        if (active) setOffersError(failure);
      })
      .finally(() => {
        if (active) setOffersLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dialogOpen, project.id]);

  if (project.stage === 'archived') return null;

  if (project.mode === 'sandbox') {
    const loadingServices = serviceCount === null && !serviceError;
    const gate = goLiveGate(plan, serviceCount ?? 0);
    const ready = serviceCount !== null && !serviceError && gate.ready && !busy;
    const reason = serviceError
      ? 'Could not read the project services. Try again on the Project page.'
      : loadingServices
        ? null
        : gate.reason;
    const hint = loadingServices ? 'Checking project services…' : reason;

    async function goLive() {
      if (!ready) return;
      setBusy(true);
      setError(null);
      try {
        await api.promoteProject(project.id);
        onChanged();
      } catch (failure) {
        setError(failure);
      } finally {
        setBusy(false);
      }
    }

    return (
      <div className="mode-switch" data-mode-switch="go-live">
        <button
          type="button"
          className="mode-switch-btn"
          disabled={!ready}
          aria-busy={busy || undefined}
          title={hint ?? undefined}
          onClick={() => void goLive()}
          data-mode-switch-button
        >
          {busy ? 'Going live…' : 'Go live'}
        </button>
        {hint ? (
          <span className="mode-switch-hint" data-mode-reason>
            {hint}
            {!loadingServices && !serviceError && gate.reason ? (
              <>
                {' '}
                <a className="lnk" href="/setup" data-upgrade-link>
                  Choose a plan
                </a>
              </>
            ) : null}
          </span>
        ) : null}
        <ErrorNote error={error} label="Could not make the project live" />
      </div>
    );
  }

  async function demote() {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.demoteProject(project.id);
      setDialogOpen(false);
      onChanged();
    } catch (failure) {
      setActionError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mode-switch" data-mode-switch="demote">
      <button
        type="button"
        className="mode-switch-btn"
        disabled={busy}
        onClick={() => {
          setDialogOpen(true);
        }}
        data-mode-switch-button
      >
        Switch to sandbox
      </button>
      {dialogOpen ? (
        <SandboxSwitchDialog
          project={project}
          offers={offers}
          loading={offersLoading}
          loadError={offersError}
          actionError={actionError}
          busy={busy}
          onClose={() => {
            if (!busy) setDialogOpen(false);
          }}
          onConfirm={() => void demote()}
        />
      ) : null}
    </div>
  );
}
