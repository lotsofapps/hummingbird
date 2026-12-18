import { useMemo, useState, type FormEvent } from 'react';
import type {
  CreatorConnectionView,
  ItemView,
  OfferOptionsView,
  PlanView,
  ProjectServiceView,
  ProjectView,
} from '@hummingbird/contracts';
import { api } from '../api';
import {
  formatDuration,
  formatMoney,
  majorToMinor,
  providerName,
} from '../format';
import { defaultImages, defaultImageUrl } from '../pages/ItemMedia';
import { SetupPrerequisiteSheet } from './SetupSheets';
import { ErrorNote, Field, Sheet } from './ui';

type Props = {
  project: ProjectView;
  plans: PlanView[];
  items: ItemView[];
  connections: CreatorConnectionView[];
  services: ProjectServiceView[];
  options: OfferOptionsView;
  onRefresh: () => void;
  onClose: () => void;
  onCreated: (itemId: string) => void;
};

function currentPlans(plans: PlanView[]): PlanView[] {
  const byName = new Map<string, PlanView>();
  for (const plan of plans) {
    const existing = byName.get(plan.name);
    if (!existing || plan.current || plan.version > existing.version)
      byName.set(plan.name, plan);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  return slug || 'offer';
}

function uniqueSlug(base: string, items: ItemView[]): string {
  const taken = new Set(items.map((item) => item.slug));
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(`${base}-${index}`)) index += 1;
  return `${base}-${index}`;
}

export function OfferWizard({
  project,
  plans,
  items,
  connections,
  services,
  options,
  onRefresh,
  onClose,
  onCreated,
}: Props) {
  const livePlans = useMemo(() => currentPlans(plans), [plans]);
  const [step, setStep] = useState(1);
  const [mode, setMode] = useState<'new' | 'existing'>(
    livePlans.length > 0 ? 'existing' : 'new',
  );
  const [planName, setPlanName] = useState(livePlans[0]?.name ?? '');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState(options.currencies[0] ?? 'USD');
  const [quota, setQuota] = useState('');
  const [unit, setUnit] = useState(options.quota_units[0] ?? 'credits');
  const [validity, setValidity] = useState(
    String(options.validity_presets[0] ?? 2_592_000),
  );
  const [displayName, setDisplayName] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState(
    defaultImageUrl(defaultImages[0]!.path),
  );
  const [productRef, setProductRef] = useState('');
  const [serviceId, setServiceId] = useState(services[0]?.id ?? '');
  const [endpointId, setEndpointId] = useState(connections[0]?.id ?? '');
  const [provider, setProvider] = useState<'stripe' | 'paddle' | 'paypal'>(
    'stripe',
  );
  const [error, setError] = useState<unknown>(null);
  const [inline, setInline] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);

  const endpoint = connections.find((entry) => entry.id === endpointId);
  const service = services.find((entry) => entry.id === serviceId);
  const selectedPlan = livePlans.find((plan) => plan.name === planName);

  function next(event: FormEvent) {
    event.preventDefault();
    setInline(null);
    if (step === 1) {
      if (mode === 'existing' && !selectedPlan) {
        setInline('Choose a plan.');
        return;
      }
      if (mode === 'new') {
        if (!name.trim()) return setInline('Name the plan.');
        if (!(Number(price) > 0)) return setInline('Set a price above zero.');
        if (!(Number(quota) > 0)) return setInline('Set a quota above zero.');
        if (!(Number(validity) > 0)) return setInline('Choose a validity.');
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!displayName.trim()) return setInline('Name the offer.');
      if (!productRef.trim())
        return setInline('Add the provider product reference.');
      if (!service) return setInline('Choose a service.');
      if (!endpoint) return setInline('Choose the service endpoint.');
      setStep(3);
      return;
    }
    void create();
  }

  async function create() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const slug = uniqueSlug(slugify(displayName), items);
      const shared = {
        slug,
        provider,
        product_ref: productRef.trim(),
        endpoint_url: endpoint!.endpoint_url,
        service_id: service!.id,
        creator_connection_id: endpoint!.id,
        display_metadata: {
          name: displayName.trim(),
          description: description.trim(),
          image_url: imageUrl,
        },
      };
      let item: ItemView;
      if (mode === 'existing') {
        item = await api.createItem({
          project_id: project.id,
          plan_version_id: selectedPlan!.id,
          ...shared,
        });
      } else {
        const created = await api.createOffer({
          project_id: project.id,
          plan: {
            name: name.trim(),
            price_minor: majorToMinor(Number(price), currency),
            currency,
            quota: Number(quota),
            quota_unit: unit.trim(),
            validity_seconds: Number(validity),
            operations: {},
          },
          item: shared,
        });
        item = created.item;
      }
      const published = await api.publishItem(project.id, item.id);
      onCreated(published.id);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const reviewPrice =
    mode === 'existing'
      ? selectedPlan
        ? formatMoney(selectedPlan.price_minor, selectedPlan.currency)
        : '—'
      : formatMoney(majorToMinor(Number(price) || 0, currency), currency);
  const reviewQuota =
    mode === 'existing'
      ? `${selectedPlan?.quota ?? 0} ${selectedPlan?.quota_unit ?? ''}`
      : `${quota || 0} ${unit}`;
  const reviewValidity = formatDuration(
    mode === 'existing'
      ? (selectedPlan?.validity_seconds ?? 0)
      : Number(validity) || 0,
  );

  return (
    <>
      <Sheet
        label="New offer"
        name={step === 1 ? 'Price' : step === 2 ? 'Service' : 'Review'}
        meta={`Step ${step} of 3`}
        onClose={setupOpen ? () => undefined : onClose}
      >
        <form onSubmit={next}>
          <ErrorNote error={error} />
          {step === 1 ? (
            <div className="sect first">
              <div className="k">Price</div>
              <div className="v">
                {livePlans.length > 0 ? (
                  <Field label="Plan">
                    <select
                      value={mode === 'existing' ? planName : '__new'}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value === '__new') {
                          setMode('new');
                        } else {
                          setMode('existing');
                          setPlanName(value);
                        }
                      }}
                    >
                      {livePlans.map((plan) => (
                        <option key={plan.name} value={plan.name}>
                          {plan.name} · v{plan.version} ·{' '}
                          {formatMoney(plan.price_minor, plan.currency)}
                        </option>
                      ))}
                      <option value="__new">New plan</option>
                    </select>
                  </Field>
                ) : null}
                {mode === 'new' ? (
                  <>
                    <Field label="Plan name">
                      <input
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="Starter"
                      />
                    </Field>
                    <Field label="Price">
                      <input
                        inputMode="decimal"
                        value={price}
                        onChange={(event) => setPrice(event.target.value)}
                        placeholder="12.00"
                      />
                    </Field>
                    <Field label="Currency">
                      <select
                        value={currency}
                        onChange={(event) => setCurrency(event.target.value)}
                      >
                        {options.currencies.map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Quota">
                      <input
                        inputMode="numeric"
                        value={quota}
                        onChange={(event) => setQuota(event.target.value)}
                        placeholder="500"
                      />
                    </Field>
                    <Field label="Unit">
                      <select
                        value={unit}
                        onChange={(event) => setUnit(event.target.value)}
                      >
                        {options.quota_units.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Validity">
                      <select
                        value={validity}
                        onChange={(event) => setValidity(event.target.value)}
                      >
                        {options.validity_presets.map((seconds) => (
                          <option key={seconds} value={String(seconds)}>
                            {formatDuration(seconds)}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </>
                ) : null}
              </div>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="sect first">
              <div className="k">Service</div>
              <div className="v">
                <Field label="Display name" hint="the buyer sees this name">
                  <input
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    placeholder="Credit lookup"
                  />
                </Field>
                <Field label="Description">
                  <textarea
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="What the buyer gets"
                  />
                </Field>
                <Field label="Image">
                  <select
                    value={imageUrl}
                    onChange={(event) => setImageUrl(event.target.value)}
                  >
                    {defaultImages.map((image) => (
                      <option
                        key={image.id}
                        value={defaultImageUrl(image.path)}
                      >
                        {image.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Provider product reference">
                  <input
                    value={productRef}
                    onChange={(event) => setProductRef(event.target.value)}
                    placeholder="pri_…"
                  />
                </Field>
                <Field
                  label="Service"
                  hint="required · picks the Service URL the buyer's use link opens"
                >
                  {services.length > 0 ? (
                    <select
                      value={serviceId}
                      onChange={(event) => setServiceId(event.target.value)}
                      aria-label="Service"
                      aria-required="true"
                    >
                      {services.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name} · {entry.service_url ?? entry.path}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="mut">
                      No services yet.{' '}
                      <a
                        href="/setup/your-service"
                        onClick={(event) => {
                          event.preventDefault();
                          setSetupOpen(true);
                        }}
                      >
                        Open Your service
                      </a>
                    </span>
                  )}
                </Field>
                <Field label="Service endpoint">
                  {connections.length > 0 ? (
                    <select
                      value={endpointId}
                      onChange={(event) => setEndpointId(event.target.value)}
                    >
                      {connections.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.endpoint_url}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="mut">
                      No endpoint yet.{' '}
                      <a
                        href="/setup/your-service"
                        onClick={(event) => {
                          event.preventDefault();
                          setSetupOpen(true);
                        }}
                      >
                        Open Your service
                      </a>
                    </span>
                  )}
                </Field>
                <Field label="Payment provider">
                  <select
                    value={provider}
                    onChange={(event) =>
                      setProvider(
                        event.target.value as 'stripe' | 'paddle' | 'paypal',
                      )
                    }
                  >
                    {(['stripe', 'paddle', 'paypal'] as const).map((name) => (
                      <option key={name} value={name}>
                        {providerName(name)}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </div>
          ) : null}

          {step === 3 ? (
            <>
              <div className="sect first">
                <div className="k">Offer</div>
                <div className="v">
                  {displayName}{' '}
                  <span className="mut">· draft until published</span>
                </div>
              </div>
              <div className="sect">
                <div className="k">Price</div>
                <div className="v">
                  {reviewPrice} · {reviewQuota} · {reviewValidity}
                </div>
              </div>
              <div className="sect">
                <div className="k">Plan</div>
                <div className="v">
                  {mode === 'existing'
                    ? `${selectedPlan?.name} · v${selectedPlan?.version}`
                    : `${name} · new plan`}
                </div>
              </div>
              <div className="sect">
                <div className="k">Service</div>
                <div className="v">
                  {service ? (
                    <>
                      {service.name}
                      <div className="mut">
                        {service.service_url ?? service.path}
                      </div>
                    </>
                  ) : (
                    '—'
                  )}
                  <div className="mut">{endpoint?.endpoint_url}</div>
                  <div className="mut">
                    {providerName(provider)} · {productRef || '—'}
                  </div>
                </div>
              </div>
              <div className="sect">
                <div className="k">Display</div>
                <div className="v">
                  {displayName}
                  {description ? (
                    <div className="mut">{description}</div>
                  ) : null}
                </div>
              </div>
            </>
          ) : null}

          {inline ? <div className="mut">{inline}</div> : null}
          <div className="acts">
            {step > 1 ? (
              <button
                type="button"
                className="lnk"
                onClick={() => {
                  setInline(null);
                  setError(null);
                  setStep(step - 1);
                }}
              >
                Back
              </button>
            ) : null}
            <button
              type="submit"
              className="btn"
              disabled={busy || (step === 2 && (!service || !endpoint))}
              aria-busy={busy || undefined}
            >
              {step === 3 ? 'Create & publish' : 'Next'}
            </button>
            <button type="button" className="lnk" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </Sheet>
      {setupOpen ? (
        <SetupPrerequisiteSheet
          projectId={project.id}
          endpointUrl={
            endpoint?.endpoint_url ?? connections[0]?.endpoint_url ?? null
          }
          needsService={services.length === 0}
          onClose={() => setSetupOpen(false)}
          onEndpointSaved={(connectionId) => {
            setEndpointId(connectionId);
            onRefresh();
          }}
          onServiceSaved={(saved) => {
            setServiceId(saved.id);
            onRefresh();
          }}
        />
      ) : null}
    </>
  );
}
