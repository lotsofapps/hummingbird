import { useMemo, useState, type SyntheticEvent } from 'react';
import type {
  CreatorConnectionView,
  ItemView,
  OfferOptionsView,
  PlanView,
  ProjectServiceView,
  ProjectView,
} from '@hummingbird/contracts';
import { api } from '../api';
import { formatDuration, formatMoney, majorToMinor } from '../format';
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
  const [offerName, setOfferName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState(
    defaultImageUrl(defaultImages[0].path),
  );
  const [productRef, setProductRef] = useState('');
  const [serviceId, setServiceId] = useState(services[0]?.id ?? '');
  const [error, setError] = useState<unknown>(null);
  const [inline, setInline] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);

  const service = services.find((entry) => entry.id === serviceId);
  const offerSlug = uniqueSlug(slugify(offerName), items);
  const selectedPlan = livePlans.find((plan) => plan.name === planName);

  function next(event: SyntheticEvent) {
    event.preventDefault();
    setInline(null);
    if (step === 1) {
      if (mode === 'existing' && !selectedPlan) {
        setInline('Choose a plan.');
        return;
      }
      if (mode === 'new') {
        if (!name.trim()) {
          setInline('Name the plan.');
          return;
        }
        if (!(Number(price) > 0)) {
          setInline('Set a price above zero.');
          return;
        }
        if (!(Number(quota) > 0)) {
          setInline('Set a quota above zero.');
          return;
        }
        if (!(Number(validity) > 0)) {
          setInline('Choose a validity.');
          return;
        }
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!offerName.trim()) {
        setInline('Name the offer.');
        return;
      }
      if (!service) {
        setInline('Choose a service.');
        return;
      }
      setStep(3);
      return;
    }
    void create();
  }

  async function create() {
    if (busy) return;
    if (!service) {
      setInline('Choose a service.');
      return;
    }
    const plan = selectedPlan;
    if (mode === 'existing' && !plan) {
      setInline('Choose a plan.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const slug = offerSlug;
      const shared = {
        slug,
        service_id: service.id,
        cover_url: null,
        video_url: null,
        gallery_urls: [],
        gallery_layout: null,
        ...(productRef.trim() ? { product_ref: productRef.trim() } : {}),
        display_metadata: {
          ...(displayName.trim() ? { name: displayName.trim() } : {}),
          description: description.trim(),
          image_url: imageUrl,
        },
      };
      let item: ItemView;
      if (mode === 'existing' && plan) {
        item = await api.createItem({
          project_id: project.id,
          plan_version_id: plan.id,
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
                  <Field
                    label="Plan"
                    hint="Choose a plan the buyer pays for, or pick New plan to set the price and quota."
                  >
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
                    <Field
                      label="Plan name"
                      hint="The name shown in the console. Buyers see the offer name instead."
                    >
                      <input
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="Starter"
                      />
                    </Field>
                    <Field
                      label="Price"
                      hint="What the buyer pays for one purchase."
                    >
                      <input
                        inputMode="decimal"
                        value={price}
                        onChange={(event) => setPrice(event.target.value)}
                        placeholder="12.00"
                      />
                    </Field>
                    <Field
                      label="Currency"
                      hint="The currency the buyer is charged in."
                    >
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
                    <Field
                      label="Quota"
                      hint="How many units the buyer can spend after redeeming the claim code."
                    >
                      <input
                        inputMode="numeric"
                        value={quota}
                        onChange={(event) => setQuota(event.target.value)}
                        placeholder="500"
                      />
                    </Field>
                    <Field
                      label="Unit"
                      hint="What the quota counts, such as credits or requests."
                    >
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
                    <Field
                      label="Validity"
                      hint="How long the buyer has to use the quota after redeeming the claim code."
                    >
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
                <Field
                  label="Name"
                  hint="The offer title in the console and part of the offer link. Buyers see this name when Display name is blank."
                >
                  <input
                    value={offerName}
                    onChange={(event) => setOfferName(event.target.value)}
                    placeholder="Credit lookup"
                  />
                </Field>
                <Field
                  label="Display name"
                  hint="Optional. The buyer sees this name on the offer page. Leave blank to show the Name."
                >
                  <input
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    placeholder="Blank shows the Name"
                  />
                </Field>
                <Field
                  label="Description"
                  hint="Shown under the offer name on the buyer page."
                >
                  <textarea
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="What the buyer gets"
                  />
                </Field>
                <Field
                  label="Image"
                  hint="Shown as the offer image on the buyer page."
                >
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
                <Field
                  label="Product reference"
                  hint="Sent to your service in the availability check to identify this product. Leave blank to use the offer slug."
                >
                  <input
                    value={productRef}
                    onChange={(event) => setProductRef(event.target.value)}
                    placeholder={
                      offerName.trim()
                        ? `Defaults to ${offerSlug}`
                        : 'Defaults to the offer slug'
                    }
                  />
                </Field>
                <Field
                  label="Service"
                  hint="Required. Picks the Service URL the buyer's use link opens."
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
              </div>
            </div>
          ) : null}

          {step === 3 ? (
            <>
              <div className="sect first">
                <div className="k">Offer</div>
                <div className="v">
                  {offerName.trim()}{' '}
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
                </div>
              </div>
              <div className="sect">
                <div className="k">Display</div>
                <div className="v">
                  {displayName.trim() || offerSlug}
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
              disabled={busy || (step === 2 && !service)}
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
          endpointUrl={connections[0]?.endpoint_url ?? null}
          needsService={services.length === 0}
          onClose={() => setSetupOpen(false)}
          onEndpointSaved={() => {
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
