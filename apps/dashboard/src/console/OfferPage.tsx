import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type SyntheticEvent,
} from 'react';
import type {
  ClaimView,
  CouponView,
  CreatedIntegrationLink,
  CreatorConnectionView,
  EntitlementView,
  IntegrationLinkView,
  ItemView,
  OrderView,
  PlanView,
  ProjectServiceView,
  ProjectView,
} from '@hummingbird/contracts';
import { api } from '../api';
import {
  buyLink,
  currencyDigits,
  formatDuration,
  formatMoney,
  majorToMinor,
  minorToMajor,
  offerName,
  shortId,
} from '../format';
import { useRemote } from '../useRemote';
import { defaultImages, defaultImageUrl } from '../pages/ItemMedia';
import { buildIntegrationRequest } from './integrationRequest';
import {
  mediaLinkLoads,
  mediaLoadError,
  marketplaceThemeLabel,
  marketplaceUrlProblem,
  normalizedMediaUrl,
} from './marketplace';
import { OfferPreview } from './OfferPreview';
import { SetupPrerequisiteSheet } from './SetupSheets';
import {
  BackTrail,
  EmptyNote,
  ErrorNote,
  Field,
  LoadingNote,
  QuietHelp,
  RefreshStatus,
  Sheet,
  dayLabel,
} from './ui';

type OfferData = {
  item: ItemView | null;
  plan: PlanView | undefined;
  plans: PlanView[];
  orders: OrderView[];
  claims: ClaimView[];
  entitlements: EntitlementView[];
  coupons: CouponView[];
  connections: CreatorConnectionView[];
  integrationLinks: IntegrationLinkView[];
  services: ProjectServiceView[];
  offerPosition: number;
};

function shortUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    return url;
  }
}

function couponDiscount(coupon: CouponView): string {
  if (coupon.discount_type === 'percent' && coupon.percent !== null)
    return `${coupon.percent}% off`;
  if (coupon.amount_minor !== null)
    return `${formatMoney(coupon.amount_minor, coupon.currency ?? 'USD')} off`;
  return 'discount';
}

function priceText(minor: number, currency: string): string {
  return `${minorToMajor(minor, currency).toFixed(
    currencyDigits(currency),
  )} ${currency}`;
}

const offerNamePattern = /^[a-z0-9][a-z0-9-]{0,127}$/;

function nameProblem(value: string): string | null {
  if (!value) return 'Enter a name.';
  if (!offerNamePattern.test(value))
    return 'Use lowercase letters, digits, and hyphens, starting with a letter or digit.';
  return null;
}

function cartsEqual(left: string, right: string): boolean {
  return left.trim() === right.trim();
}

function planChoices(
  plans: PlanView[],
  currentVersionId: string,
): { name: string; version: PlanView }[] {
  const byName = new Map<string, PlanView[]>();
  for (const plan of plans) {
    const list = byName.get(plan.name) ?? [];
    list.push(plan);
    byName.set(plan.name, list);
  }
  return [...byName.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, versions]) => ({
      name,
      version:
        versions.find((version) => version.id === currentVersionId) ??
        versions.find((version) => version.current) ??
        versions.reduce((latest, version) =>
          version.version > latest.version ? version : latest,
        ),
    }));
}

function quotaText(plan: PlanView, other: PlanView): string {
  const left =
    plan.quota_unit === other.quota_unit
      ? `${plan.quota}`
      : `${plan.quota} ${plan.quota_unit}`;
  return `${left} -> ${other.quota} ${other.quota_unit}`;
}

function OfferEditSheet({
  project,
  item,
  plans,
  services,
  connections,
  navigate,
  onRefresh,
  onClose,
  onSaved,
}: {
  project: ProjectView;
  item: ItemView;
  plans: PlanView[];
  services: ProjectServiceView[];
  connections: CreatorConnectionView[];
  navigate: (next: string) => void;
  onRefresh: () => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [slug, setSlug] = useState(item.slug);
  const [nameError, setNameError] = useState<string | null>(null);
  const nameInputId = useId();
  const nameErrorId = `${nameInputId}-error`;
  const [displayName, setDisplayName] = useState(
    item.display_metadata.name ?? '',
  );
  const [description, setDescription] = useState(
    item.display_metadata.description,
  );
  const [imageUrl, setImageUrl] = useState(item.display_metadata.image_url);
  const [coverUrl, setCoverUrl] = useState(item.cover_url ?? '');
  const [videoUrl, setVideoUrl] = useState(item.video_url ?? '');
  const [gallery, setGallery] = useState<string[]>(item.gallery_urls);
  const [galleryLayout, setGalleryLayout] = useState(item.gallery_layout);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [galleryErrors, setGalleryErrors] = useState<(string | null)[]>([]);
  const coverInputId = useId();
  const videoInputId = useId();
  const galleryInputId = useId();
  const coverErrorId = `${coverInputId}-error`;
  const videoErrorId = `${videoInputId}-error`;
  const [productRef, setProductRef] = useState(item.product_ref);
  const [serviceId, setServiceId] = useState(item.service_id ?? '');
  const [planVersionId, setPlanVersionId] = useState(item.plan_version_id);
  const [confirmPlan, setConfirmPlan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const selectedService = services.find((service) => service.id === serviceId);
  const choices = planChoices(plans, item.plan_version_id);
  const currentPlan = plans.find((plan) => plan.id === item.plan_version_id);
  const selectedPlan = plans.find((plan) => plan.id === planVersionId);
  const planChanged =
    planVersionId !== item.plan_version_id && selectedPlan !== undefined;

  function checkName(): boolean {
    const problem = nameProblem(slug);
    setNameError(problem);
    return problem === null;
  }

  function checkMedia(): boolean {
    const nextCover = marketplaceUrlProblem(coverUrl);
    const nextVideo = marketplaceUrlProblem(videoUrl);
    const nextGallery = gallery.map((value) => marketplaceUrlProblem(value));
    setCoverError(nextCover);
    setVideoError(nextVideo);
    setGalleryErrors(nextGallery);
    return (
      nextCover === null &&
      nextVideo === null &&
      nextGallery.every((problem) => problem === null)
    );
  }

  const dirty =
    slug !== item.slug ||
    displayName !== (item.display_metadata.name ?? '') ||
    description !== item.display_metadata.description ||
    imageUrl !== item.display_metadata.image_url ||
    !cartsEqual(coverUrl, item.cover_url ?? '') ||
    !cartsEqual(videoUrl, item.video_url ?? '') ||
    galleryLayout !== item.gallery_layout ||
    gallery.length !== item.gallery_urls.length ||
    gallery.some(
      (value, index) => !cartsEqual(value, item.gallery_urls[index] ?? ''),
    ) ||
    productRef !== item.product_ref ||
    serviceId !== (item.service_id ?? '') ||
    planVersionId !== item.plan_version_id;

  function resetMedia() {
    setCoverUrl(item.cover_url ?? '');
    setVideoUrl(item.video_url ?? '');
    setGallery(item.gallery_urls);
    setGalleryLayout(item.gallery_layout);
    setCoverError(null);
    setVideoError(null);
    setGalleryErrors([]);
  }

  async function checkMediaLoads(): Promise<boolean> {
    const [coverOk, videoOk, galleryOk] = await Promise.all([
      mediaLinkLoads(coverUrl, 'image'),
      mediaLinkLoads(videoUrl, 'video'),
      Promise.all(gallery.map((value) => mediaLinkLoads(value, 'image'))),
    ]);
    const nextCover = coverOk ? null : mediaLoadError;
    const nextVideo = videoOk ? null : mediaLoadError;
    const nextGallery = galleryOk.map((ok) => (ok ? null : mediaLoadError));
    setCoverError(nextCover);
    setVideoError(nextVideo);
    setGalleryErrors(nextGallery);
    return (
      nextCover === null &&
      nextVideo === null &&
      nextGallery.every((problem) => problem === null)
    );
  }

  async function send() {
    if (!checkName() || !checkMedia()) return;
    setConfirmPlan(false);
    if (!(await checkMediaLoads())) return;
    setBusy(true);
    setError(null);
    try {
      await api.updateItem(item.id, {
        project_id: project.id,
        slug: slug.trim(),
        display_metadata: {
          ...(displayName.trim() ? { name: displayName.trim() } : {}),
          description: description.trim(),
          image_url: imageUrl,
        },
        cover_url: normalizedMediaUrl(coverUrl),
        video_url: normalizedMediaUrl(videoUrl),
        gallery_urls: gallery
          .map(normalizedMediaUrl)
          .filter((value): value is string => value !== null),
        gallery_layout: galleryLayout,
        product_ref: productRef.trim(),
        service_id: serviceId,
        ...(planChanged ? { plan_version_id: planVersionId } : {}),
      });
      onSaved();
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function save(event: SyntheticEvent) {
    event.preventDefault();
    if (!checkName()) {
      setError(null);
      return;
    }
    if (!serviceId) {
      setError(
        new Error(
          services.length > 0
            ? 'Choose a service.'
            : 'Add a service under Your service first.',
        ),
      );
      return;
    }
    if (planChanged) {
      setConfirmPlan(true);
      return;
    }
    await send();
  }

  return (
    <>
      <Sheet
        label="Offer"
        name="Edit"
        meta={`${item.slug} · ${
          item.stage === 'archived'
            ? 'archived'
            : item.stage === 'published' && project.status === 'live'
              ? 'live'
              : item.stage
        }`}
        wide
        onClose={setupOpen ? () => undefined : onClose}
      >
        <form className="sect first" onSubmit={(event) => void save(event)}>
          <div className="k">Display</div>
          <div className="v">
            <Field
              label="Name"
              hint="The offer title in the console and part of the link. Use lowercase letters, digits, and hyphens."
              controlId={nameInputId}
            >
              <>
                <input
                  id={nameInputId}
                  value={slug}
                  onChange={(event) => {
                    setSlug(event.target.value);
                    if (nameError) setNameError(null);
                  }}
                  maxLength={128}
                  aria-invalid={nameError ? true : undefined}
                  aria-describedby={nameError ? nameErrorId : undefined}
                />
                {nameError ? (
                  <div className="note err" id={nameErrorId} role="alert">
                    {nameError}
                  </div>
                ) : null}
              </>
            </Field>
            <Field
              label="Display name"
              hint="Optional. The buyer sees this name on the offer page. Leave blank to show the Name."
            >
              <input
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                maxLength={200}
              />
            </Field>
            <Field
              label="Description"
              hint="Shown under the offer name on the buyer page."
            >
              <textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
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
                {!defaultImages.some(
                  (image) => defaultImageUrl(image.path) === imageUrl,
                ) ? (
                  <option value={imageUrl}>Current image</option>
                ) : null}
                {defaultImages.map((image) => (
                  <option key={image.id} value={defaultImageUrl(image.path)}>
                    {image.label}
                  </option>
                ))}
              </select>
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
                  {!serviceId ? (
                    <option value="">Choose a service</option>
                  ) : null}
                  {services.map((service) => (
                    <option key={service.id} value={service.id}>
                      {service.name} · {service.service_url ?? service.path}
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
              {selectedService ? (
                <div className="mut" data-service-url>
                  {selectedService.service_url ?? selectedService.path}
                </div>
              ) : null}
            </Field>
            <Field
              label="Product reference"
              hint="Sent to your service in the availability check to identify this product. Leave blank to use the offer slug."
            >
              <input
                value={productRef}
                onChange={(event) => setProductRef(event.target.value)}
                placeholder={`Defaults to ${item.slug}`}
              />
            </Field>
            <Field
              label="Plan"
              hint="Changing the plan changes the price and quota for new buyers. Open checkouts and existing orders keep what they bought."
            >
              <select
                value={planVersionId}
                onChange={(event) => {
                  setPlanVersionId(event.target.value);
                  setConfirmPlan(false);
                  setError(null);
                }}
              >
                {choices.map(({ name, version }) => (
                  <option key={version.id} value={version.id}>
                    {name} v{version.version} ·{' '}
                    {priceText(version.price_minor, version.currency)} ·{' '}
                    {version.quota} {version.quota_unit}
                    {version.current ? ' · current' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <div className="page-theme-line" data-offer-page-theme>
              Page theme: <b>{marketplaceThemeLabel(project.theme)}</b> ·{' '}
              <a
                href="/setup/project/marketplace"
                onClick={(event) => {
                  event.preventDefault();
                  navigate('/setup/project/marketplace');
                }}
              >
                Set in Setup → Project → Marketplace
              </a>
            </div>
            <Field
              label="Cover image link"
              hint="Ratios: Slip 16:9 buy page, 3:2 cards; Exhibit 3:2 card, full-bleed hero on its buy page (520px tall, 440px on phones); Index square list thumb and 4:3 buy page; Pillow 4:3 cards and 16:10 buy page; Prompt and Stamp 3:2 cards and 16:9 buy page. Empty or failed → the theme's offer art for this offer's position (1–4 cycling). Use theme art fills the slot with that art."
              controlId={coverInputId}
            >
              <>
                <div className="mk-url-row">
                  <input
                    id={coverInputId}
                    type="url"
                    value={coverUrl}
                    maxLength={2000}
                    placeholder="https://…"
                    aria-invalid={coverError ? true : undefined}
                    aria-describedby={coverError ? coverErrorId : undefined}
                    onChange={(event) => {
                      setCoverUrl(event.target.value);
                      if (coverError) setCoverError(null);
                    }}
                    onBlur={() =>
                      setCoverError(marketplaceUrlProblem(coverUrl))
                    }
                  />
                  <div className="mk-url-acts">
                    <button
                      type="button"
                      className="btn ghost mk-act"
                      onClick={() => {
                        setCoverUrl('');
                        setCoverError(null);
                      }}
                    >
                      Use theme art
                    </button>
                    <button
                      type="button"
                      className="btn ghost mk-act"
                      onClick={() => {
                        setCoverUrl('');
                        setCoverError(null);
                      }}
                    >
                      Remove image
                    </button>
                  </div>
                </div>
                {coverError ? (
                  <div className="note err" id={coverErrorId} role="alert">
                    {coverError}
                  </div>
                ) : null}
              </>
            </Field>
            <Field
              label="Video link"
              hint="Direct link to one .mp4 or .webm file. Shown under “Video” on the buy page in Exhibit only; other themes keep the link and mark it not shown. Leave empty for no video. Hidden when broken."
              controlId={videoInputId}
            >
              <>
                <div className="media-flags">
                  <span className="media-flag">Exhibit only</span>
                  {project.theme !== 'exhibit' ? (
                    <span className="media-flag">Not shown in this theme</span>
                  ) : null}
                </div>
                <input
                  id={videoInputId}
                  type="url"
                  value={videoUrl}
                  maxLength={2000}
                  placeholder="https://…"
                  aria-invalid={videoError ? true : undefined}
                  aria-describedby={videoError ? videoErrorId : undefined}
                  onChange={(event) => {
                    setVideoUrl(event.target.value);
                    if (videoError) setVideoError(null);
                  }}
                  onBlur={() => setVideoError(marketplaceUrlProblem(videoUrl))}
                />
                {videoError ? (
                  <div className="note err" id={videoErrorId} role="alert">
                    {videoError}
                  </div>
                ) : null}
              </>
            </Field>
            <div className="field-gallery">
              <div className="field-label">
                <label>Gallery image links</label>
                <span className="media-flag">Up to 6</span>
              </div>
              <div className="gallery-rows">
                {gallery.map((url, index) => (
                  <div className="gallery-row" key={index}>
                    <span className="gallery-num">{index + 1}</span>
                    <input
                      type="url"
                      value={url}
                      maxLength={2000}
                      placeholder="https://…"
                      aria-label={`Gallery image ${index + 1}`}
                      aria-invalid={galleryErrors[index] ? true : undefined}
                      aria-describedby={
                        galleryErrors[index]
                          ? `${galleryInputId}-${index}-error`
                          : undefined
                      }
                      onChange={(event) => {
                        setGallery(
                          gallery.map((entry, at) =>
                            at === index ? event.target.value : entry,
                          ),
                        );
                        setGalleryErrors((current) =>
                          current.map((problem, at) =>
                            at === index ? null : problem,
                          ),
                        );
                      }}
                      onBlur={() =>
                        setGalleryErrors((current) =>
                          gallery.map((value, at) =>
                            at === index
                              ? marketplaceUrlProblem(value)
                              : (current[at] ?? null),
                          ),
                        )
                      }
                    />
                    <button
                      type="button"
                      className="lnk"
                      onClick={() => {
                        setGallery(
                          gallery.filter((_entry, at) => at !== index),
                        );
                        setGalleryErrors((current) =>
                          current.filter((_entry, at) => at !== index),
                        );
                      }}
                    >
                      Remove
                    </button>
                    {galleryErrors[index] ? (
                      <div
                        className="note err"
                        id={`${galleryInputId}-${index}-error`}
                        role="alert"
                      >
                        {galleryErrors[index]}
                      </div>
                    ) : null}
                  </div>
                ))}
                {gallery.length < 6 ? (
                  <button
                    type="button"
                    className="lnk"
                    onClick={() => {
                      setGallery([...gallery, '']);
                      setGalleryErrors((current) => [...current, null]);
                    }}
                  >
                    Add image link
                  </button>
                ) : null}
              </div>
              <p className="note">
                Square in Slip (a row of four); 4:3 in Exhibit, Index, Prompt
                and Stamp; 4:3 in Pillow with rounded tiles. Up to 6 links; the
                current theme shows its limit (4 in Slip, Index, Pillow, Prompt,
                Stamp; 6 in Exhibit) and the rest stay saved. Gallery has no
                default art: an empty or all-broken gallery is hidden.
              </p>
              <div className="field-label mk-gallery-layout">
                <span>Gallery layout</span>
                <span className="media-flag">This offer</span>
              </div>
              <div
                className="mk-accent-row"
                role="radiogroup"
                aria-label="Gallery layout"
              >
                {(
                  [
                    ['grid', 'Grid', 'Default'],
                    ['large', 'Large', undefined],
                  ] as const
                ).map(([value, label, defaultLabel]) => (
                  <label
                    key={value}
                    className={
                      (galleryLayout ?? 'grid') === value
                        ? 'mk-accent-chip sel'
                        : 'mk-accent-chip'
                    }
                  >
                    <input
                      type="radio"
                      name="offer-gallery-layout"
                      value={value}
                      checked={(galleryLayout ?? 'grid') === value}
                      aria-label={`${label}${defaultLabel ? ' (default)' : ''}`}
                      onChange={() => setGalleryLayout(value)}
                    />
                    <span>{label}</span>
                    {defaultLabel ? (
                      <span className="mk-accent-def">{defaultLabel}</span>
                    ) : null}
                  </label>
                ))}
              </div>
              <p className="note">
                Grid: two columns of smaller tiles. Large: one column of wider
                tiles — 16:10 in Slip, Exhibit and Pillow, 4:3 kept in Index,
                Prompt and Stamp.
              </p>
            </div>
            {confirmPlan && currentPlan && selectedPlan ? (
              <div className="confirm">
                <div className="clab">Confirm plan change</div>
                <p className="cline">
                  {`Change to ${selectedPlan.name} v${selectedPlan.version}: price ${priceText(
                    currentPlan.price_minor,
                    currentPlan.currency,
                  )} -> ${priceText(
                    selectedPlan.price_minor,
                    selectedPlan.currency,
                  )}, quota ${quotaText(currentPlan, selectedPlan)}.`}
                </p>
                <p className="csub">
                  Open checkouts keep their price. Existing orders keep what
                  they bought.
                </p>
                <div className="acts">
                  <button
                    type="button"
                    className="lnk"
                    onClick={() => void send()}
                    disabled={busy}
                    aria-busy={busy || undefined}
                  >
                    Confirm plan change
                  </button>
                  <button
                    type="button"
                    className="lnk"
                    onClick={() => setConfirmPlan(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="note edit-status" data-offer-edit-status>
                  <b>{dirty ? 'Unsaved changes' : 'Saved'}</b>
                </p>
                <div className="acts">
                  <button
                    type="submit"
                    className="btn"
                    disabled={busy}
                    aria-busy={busy || undefined}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    className="lnk"
                    onClick={() => {
                      resetMedia();
                      onClose();
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
            <ErrorNote error={error} />
          </div>
        </form>
      </Sheet>
      {setupOpen ? (
        <SetupPrerequisiteSheet
          projectId={project.id}
          endpointUrl={connections[0]?.endpoint_url ?? null}
          needsService={services.length === 0}
          onClose={() => setSetupOpen(false)}
          onEndpointSaved={() => onRefresh()}
          onServiceSaved={(saved) => {
            setServiceId(saved.id);
            onRefresh();
          }}
        />
      ) : null}
    </>
  );
}

function PreviewSheet({
  project,
  item,
  plan,
  offerPosition,
  buyerOrigin,
  onClose,
}: {
  project: ProjectView;
  item: ItemView;
  plan: PlanView | undefined;
  offerPosition: number;
  buyerOrigin: string;
  onClose: () => void;
}) {
  return (
    <Sheet
      label="Preview"
      name="Buyer page"
      meta={`${item.slug} · ${
        plan ? formatMoney(plan.price_minor, plan.currency) : '—'
      }`}
      wide
      onClose={onClose}
    >
      <div className="pv">
        <div className="pl">What the buyer sees</div>
        <div className="n">{plan?.quota ?? 0}</div>
        <div className="u">{plan?.quota_unit ?? 'credits'}</div>
        <div className="pane">
          <div className="plabel">
            Use link
            <QuietHelp label="Use link" title="Use link">
              The use link is issued on the buyer page after payment and can be
              shown again while access is active. It is never shown on this
              console page.
            </QuietHelp>
          </div>
          <div className="pkey">shown while access is active</div>
        </div>
      </div>
      <div className="sect first">
        <div className="k">
          Buy link
          <QuietHelp label="Buy link" title="Buy link">
            same link for every buyer
          </QuietHelp>
        </div>
        <div className="v">{shortUrl(buyLink(item.link_id, buyerOrigin))}</div>
      </div>
      {item.stage === 'draft' ? (
        <div className="sect">
          <div className="k" />
          <div className="v">
            <div className="note">
              This offer is a draft, so the public buyer page is not open yet.
            </div>
          </div>
        </div>
      ) : null}
      <div className="pvpage">
        <div className="cardlab">Page</div>
        <OfferPreview
          item={item}
          plan={plan}
          project={project}
          offerPosition={offerPosition}
        />
      </div>
    </Sheet>
  );
}

function CouponSheet({
  item,
  coupon,
  currency,
  onClose,
  onSaved,
}: {
  item: ItemView;
  coupon: CouponView | null;
  currency: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [code, setCode] = useState(coupon?.code ?? '');
  const [type, setType] = useState<'percent' | 'fixed'>(
    coupon?.discount_type ?? 'percent',
  );
  const [percent, setPercent] = useState(String(coupon?.percent ?? 10));
  const [amount, setAmount] = useState(
    coupon?.amount_minor !== null && coupon?.amount_minor !== undefined
      ? String(coupon.amount_minor / 100)
      : '',
  );
  const [max, setMax] = useState(
    coupon?.max_redemptions ? String(coupon.max_redemptions) : '',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);

  async function save(event: SyntheticEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const base = {
        code: code.trim(),
        discount_type: type,
        ...(type === 'percent'
          ? { percent: Number(percent) }
          : {
              amount_minor: majorToMinor(Number(amount), currency),
            }),
        ...(max.trim() ? { max_redemptions: Number(max) } : {}),
      };
      if (coupon) {
        await api.updateCoupon(coupon.id, base);
      } else {
        await api.createCoupon({ sellable_item_id: item.id, ...base });
      }
      onSaved();
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function deactivate() {
    if (!coupon) return;
    setBusy(true);
    setError(null);
    try {
      await api.deactivateCoupon(coupon.id);
      onSaved();
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      label="Coupon"
      name={coupon ? coupon.code : 'New coupon'}
      meta={
        coupon
          ? `used ${coupon.redeemed_count} of ${coupon.max_redemptions ?? '∞'}`
          : 'one code for this offer'
      }
      onClose={onClose}
    >
      <form className="sect first" onSubmit={(event) => void save(event)}>
        <div className="k">Discount</div>
        <div className="v">
          <Field
            label="Code"
            hint="The code a buyer types at checkout. It is not case sensitive."
          >
            <input
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              placeholder="EARLY"
              disabled={Boolean(coupon)}
            />
          </Field>
          <Field
            label="Type"
            hint="Percent takes a share off the price. Amount takes a fixed amount off in the offer currency."
          >
            <select
              value={type}
              onChange={(event) =>
                setType(event.target.value as 'percent' | 'fixed')
              }
            >
              <option value="percent">Percent off</option>
              <option value="fixed">Amount off</option>
            </select>
          </Field>
          {type === 'percent' ? (
            <Field
              label="Percent"
              hint="The discount percentage, from 1 to 99."
            >
              <input
                inputMode="numeric"
                value={percent}
                onChange={(event) => setPercent(event.target.value)}
              />
            </Field>
          ) : (
            <Field
              label="Amount"
              hint="The fixed amount off the price, in the offer currency."
            >
              <input
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="2.00"
              />
            </Field>
          )}
          <Field
            label="Max redemptions"
            hint="The most times buyers can use this code. Leave blank for no limit."
          >
            <input
              inputMode="numeric"
              value={max}
              onChange={(event) => setMax(event.target.value)}
            />
          </Field>
          <div className="acts">
            <button
              type="submit"
              className="btn"
              disabled={busy || !code.trim()}
              aria-busy={busy || undefined}
            >
              {coupon ? 'Save coupon' : 'Create coupon'}
            </button>
            <button type="button" className="lnk" onClick={onClose}>
              Cancel
            </button>
          </div>
          <ErrorNote error={error} />
        </div>
      </form>
      {coupon?.active ? (
        <div className="confirm">
          <div className="clab">Deactivate coupon</div>
          <p className="cline">
            Buyers can no longer use {coupon.code} after this.
          </p>
          <p className="csub">
            Existing orders and redemptions are not changed.
          </p>
          {confirmDeactivate ? (
            <div className="acts">
              <button
                type="button"
                className="lnk"
                onClick={() => void deactivate()}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                Deactivate coupon
              </button>
              <button
                type="button"
                className="lnk"
                onClick={() => setConfirmDeactivate(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="acts">
              <button
                type="button"
                className="lnk"
                onClick={() => setConfirmDeactivate(true)}
              >
                Deactivate
              </button>
            </div>
          )}
        </div>
      ) : null}
    </Sheet>
  );
}

function ClaimCodeSheet({
  project,
  item,
  plan,
  onClose,
  onIssued,
}: {
  project: ProjectView;
  item: ItemView;
  plan: PlanView | undefined;
  onClose: () => void;
  onIssued: () => void;
}) {
  const currency = plan?.currency ?? 'USD';
  const [paymentCode, setPaymentCode] = useState('');
  const [channel, setChannel] = useState('');
  const [amount, setAmount] = useState(
    plan ? String(minorToMajor(plan.price_minor, plan.currency)) : '',
  );
  // One key for this attempt: a retry after a failed answer reuses it, so the
  // platform returns the same code instead of recording a second sale.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [code, setCode] = useState<string | null>(null);
  const [issuedPaymentCode, setIssuedPaymentCode] = useState<string | null>(
    null,
  );
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function generate(event: SyntheticEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const label = channel.trim();
      const reference = paymentCode.trim();
      const paid = Number(amount);
      const issued = await api.issueClaimCode(item.id, {
        project_id: project.id,
        idempotency_key: idempotencyKey,
        ...(reference ? { payment_code: reference } : {}),
        ...(label ? { channel: label } : {}),
        ...(amount.trim() && Number.isFinite(paid) && paid > 0
          ? { amount_minor: majorToMinor(paid, currency) }
          : {}),
      });
      setCode(issued.claim_code);
      setIssuedPaymentCode(reference || null);
      onIssued();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Sheet
      label="Claim code"
      name={code ? 'Code issued' : 'Sold elsewhere?'}
      meta={`${item.slug} · ${
        plan ? formatMoney(plan.price_minor, plan.currency) : '—'
      }`}
      onClose={onClose}
    >
      {code ? (
        <>
          <div className="sect first">
            <div className="k">Claim code</div>
            <div className="v">
              <code className="claim-code">{code}</code>
              <div className="acts">
                <button
                  type="button"
                  className="lnk"
                  onClick={() => void copy()}
                >
                  {copied ? 'Copied' : 'Copy code'}
                </button>
              </div>
              <p className="note">
                This code is single-use, is shown only once here, and the buyer
                redeems it on the buy page's claim form.
              </p>
            </div>
          </div>
          {issuedPaymentCode ? (
            <div className="sect">
              <div className="k">Payment code</div>
              <div className="v">
                <code>{issuedPaymentCode}</code>
                <p className="note">
                  This claim code is bound to this external payment reference.
                </p>
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <form className="sect first" onSubmit={(event) => void generate(event)}>
          <div className="k">Sale</div>
          <div className="v">
            <Field
              label="Payment code"
              hint="optional; the other platform's transaction or receipt number"
            >
              <input
                value={paymentCode}
                maxLength={128}
                onChange={(event) => setPaymentCode(event.target.value)}
                placeholder="WeChat transaction id, invoice number"
              />
            </Field>
            <Field
              label="Where did you sell it?"
              hint="optional; for your own records"
            >
              <input
                value={channel}
                maxLength={100}
                onChange={(event) => setChannel(event.target.value)}
                placeholder="WeChat, Instagram, in person"
              />
            </Field>
            <Field
              label={`Amount paid (${currency})`}
              hint="optional; the item price when blank"
            >
              <input
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </Field>
            <div className="acts">
              <button
                type="submit"
                className="btn"
                disabled={busy}
                aria-busy={busy || undefined}
              >
                Generate code
              </button>
              <button type="button" className="lnk" onClick={onClose}>
                Cancel
              </button>
            </div>
            <ErrorNote error={error} label="Could not issue a claim code" />
          </div>
        </form>
      )}
    </Sheet>
  );
}

function IntegrationLinkSheet({
  project,
  item,
  plan,
  onClose,
  onChanged,
}: {
  project: ProjectView;
  item: ItemView;
  plan: PlanView | undefined;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [created, setCreated] = useState<CreatedIntegrationLink | null>(null);
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [copied, setCopied] = useState<'curl' | 'link' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const request = buildIntegrationRequest(
    created?.link ?? '',
    idempotencyKey,
    plan?.price_minor,
  );
  const amountMinor = request.body.amount_minor;

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const link = await api.createIntegrationLink(project.id, item.id);
      setCreated(link);
      onChanged();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function copy(kind: 'curl' | 'link') {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(
        kind === 'curl' ? request.curl : created.link,
      );
      setCopied(kind);
    } catch {
      setCopied(null);
    }
  }

  return (
    <Sheet
      label="Integration link"
      name={created ? 'Link created' : 'New integration link'}
      meta={`${item.slug} · this item only`}
      onClose={onClose}
    >
      {created ? (
        <>
          <div className="sect first">
            <div className="k">Method</div>
            <div className="v">
              <code>POST</code>
            </div>
          </div>
          <div className="sect">
            <div className="k">URL</div>
            <div className="v">
              <code className="claim-code">{created.link}</code>
              <p className="note">
                The link is the capability. Send no API token or Authorization
                header.
              </p>
            </div>
          </div>
          <div className="sect">
            <div className="k">Header</div>
            <div className="v">
              <code>Content-Type: application/json</code>
            </div>
          </div>
          <div className="sect">
            <div className="k">Body</div>
            <div className="v">
              <pre className="request-code">{request.pretty}</pre>
              <div className="acts">
                <button
                  type="button"
                  className="lnk"
                  onClick={() => void copy('curl')}
                >
                  {copied === 'curl' ? 'Copied' : 'Copy curl'}
                </button>
                <button
                  type="button"
                  className="lnk"
                  onClick={() => void copy('link')}
                >
                  {copied === 'link' ? 'Copied' : 'Copy link'}
                </button>
              </div>
              <p className="note">
                <code>idempotency_key</code> is a fresh key for this request.
                Reusing it retries the same sale; a new key is a new sale.
              </p>
              {amountMinor !== undefined ? (
                <p className="note">
                  <code>amount_minor</code> is this offer&apos;s price in minor
                  units: {amountMinor}
                  {plan
                    ? ` (${formatMoney(plan.price_minor, plan.currency)})`
                    : ''}
                  .
                </p>
              ) : (
                <p className="note">
                  No positive plan price is known, so <code>amount_minor</code>{' '}
                  is omitted. It is optional.
                </p>
              )}
              <p className="note">
                Optional — omit if not needed: <code>payment_code</code> (the
                other platform&apos;s transaction or receipt number, for example{' '}
                <code>&quot;WX-2026-000123&quot;</code>) and{' '}
                <code>channel</code> (where you sold it, for example{' '}
                <code>&quot;wechat&quot;</code>). Copy curl sends only the body
                above; add them yourself when needed.
              </p>
              <p className="note">
                The call returns <code>200</code> with{' '}
                <code>{'{"claim_code":"…"}'}</code> for one claim code.
              </p>
            </div>
          </div>
          <div className="sect">
            <div className="k">Link</div>
            <div className="v">
              <p className="note">
                This link is shown only once. It can issue claim codes for this
                item and nothing else, carries no API token, and can be revoked
                here if it leaks.
              </p>
            </div>
          </div>
        </>
      ) : (
        <div className="confirm">
          <div className="clab">Create a link for this item</div>
          <p className="cline">
            An outside system can call{' '}
            <code>POST /v1/public/integrations/</code>
            with this link to issue claim codes for <b>{item.slug}</b>.
          </p>
          <p className="csub">
            The link is shown once. It names only this item and can be revoked.
          </p>
          <div className="acts">
            <button
              type="button"
              className="lnk"
              onClick={() => void create()}
              disabled={busy}
              aria-busy={busy || undefined}
            >
              Create link
            </button>
            <button type="button" className="lnk" onClick={onClose}>
              Cancel
            </button>
          </div>
          <ErrorNote
            error={error}
            label="Could not create an integration link"
          />
        </div>
      )}
    </Sheet>
  );
}

export function OfferStateLabel({
  project,
  item,
}: {
  project: ProjectView;
  item: ItemView;
}) {
  const state =
    project.status === 'archived' || item.stage === 'archived'
      ? 'archived'
      : item.stage === 'published' && project.status === 'live'
        ? 'live'
        : item.stage;
  return (
    <span
      className={`o-state st ${
        state === 'live' ? 'done' : state === 'archived' ? 'mut' : 'draft'
      }`}
    >
      {state}
    </span>
  );
}

export function OfferActions({
  project,
  item,
  busy,
  claimRefusal,
  onEdit,
  onDuplicate,
  onClaimCode,
  onPublish,
}: {
  project: ProjectView;
  item: ItemView;
  busy: boolean;
  claimRefusal: string | null;
  onEdit: () => void;
  onDuplicate: () => void;
  onClaimCode: () => void;
  onPublish: () => void;
}) {
  const archived = project.status === 'archived' || item.stage === 'archived';
  const archivedReason =
    project.status === 'archived'
      ? 'The project is archived.'
      : 'The offer is archived.';
  return (
    <div className="pageacts odacts">
      {archived ? (
        <button
          type="button"
          className="btn ghost"
          disabled
          title={archivedReason}
        >
          Edit
        </button>
      ) : (
        <a
          className="btn ghost"
          href="#"
          onClick={(event) => {
            event.preventDefault();
            onEdit();
          }}
        >
          Edit
        </a>
      )}
      {archived ? (
        <button
          type="button"
          className="btn ghost"
          disabled
          title={archivedReason}
        >
          Duplicate
        </button>
      ) : (
        <a
          className="btn ghost"
          href="#"
          onClick={(event) => {
            event.preventDefault();
            onDuplicate();
          }}
        >
          Duplicate
        </a>
      )}
      <button
        type="button"
        className="btn ghost"
        disabled={Boolean(claimRefusal)}
        title={claimRefusal ?? 'Sold elsewhere? Issue a claim code'}
        onClick={onClaimCode}
      >
        Issue claim code
      </button>
      {claimRefusal ? <span className="quiet">{claimRefusal}</span> : null}
      {item.stage === 'draft' ? (
        <button
          type="button"
          className="btn"
          onClick={onPublish}
          disabled={busy || archived}
          aria-busy={busy || undefined}
          title={archived ? archivedReason : undefined}
        >
          Publish
        </button>
      ) : (
        <span className="quiet" data-keep-visible>
          Publish appears on a draft.
        </span>
      )}
    </div>
  );
}

export function ServiceUrlNotice({ item }: { item: ItemView }) {
  if (item.service_url) return null;
  return (
    <div
      className="note service-url-note"
      data-service-url-required
      data-keep-visible
    >
      <b>Service required.</b>{' '}
      {item.stage === 'published'
        ? "This offer has no linked service yet, so buyers get no direct use link. Edit it and choose a service for your buyer's use link."
        : 'Edit this offer and choose a service before publishing.'}
    </div>
  );
}

const itemIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadOffer(
  projectId: string,
  offerId: string,
): Promise<OfferData> {
  const [
    items,
    plans,
    orders,
    claims,
    entitlements,
    coupons,
    connections,
    services,
  ] = await Promise.all([
    api.listItems(projectId),
    api.listPlans(projectId),
    api.listOrders(projectId, 100),
    api.listClaims(projectId, 100),
    api.listEntitlements(projectId, 100),
    api.listCoupons(),
    api.listConnections(projectId),
    api.listServices(projectId),
  ]);
  // Offer pages link by item id. An old slug link still opens, but only
  // within the selected project, so a name shared with another project never
  // opens the wrong item.
  const item =
    items.find((entry) => entry.id === offerId) ??
    items.find((entry) => entry.slug === offerId) ??
    null;
  const offerPosition = item
    ? Math.max(1, items.findIndex((entry) => entry.id === item.id) + 1)
    : 1;
  const plan = item
    ? plans.find((entry) => entry.id === item.plan_version_id)
    : undefined;
  const integrationLinks = item
    ? (await api.listIntegrationLinks(projectId, item.id)).integration_links
    : [];
  return {
    item,
    plan,
    plans,
    orders,
    claims,
    entitlements,
    coupons: coupons.coupons.filter(
      (coupon) => coupon.sellable_item_id === item?.id,
    ),
    connections: connections.creator_connections,
    integrationLinks,
    services,
    offerPosition,
  };
}

export function OfferPage({
  project,
  offerId,
  navigate,
  onSelectProject,
}: {
  project: ProjectView;
  offerId: string;
  navigate: (next: string) => void;
  onSelectProject: (projectId: string) => void;
}) {
  const load = useCallback(async (): Promise<OfferData> => {
    const data = await loadOffer(project.id, offerId);
    if (data.item || !itemIdPattern.test(offerId)) return data;
    let resolved;
    try {
      resolved = await api.getItem(offerId);
    } catch {
      return data;
    }
    if (resolved.item.project_id === project.id) return data;
    onSelectProject(resolved.item.project_id);
    return loadOffer(resolved.item.project_id, offerId);
  }, [project.id, offerId, onSelectProject]);
  const remote = useRemote(load);

  const [edit, setEdit] = useState(false);
  const [preview, setPreview] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const [claimSheet, setClaimSheet] = useState(false);
  const [integrationSheet, setIntegrationSheet] = useState(false);
  const [couponSheet, setCouponSheet] = useState<CouponView | 'new' | null>(
    null,
  );
  const [revoking, setRevoking] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [buyerOrigin, setBuyerOrigin] = useState(() =>
    typeof window === 'undefined' ? '' : window.location.origin,
  );
  useEffect(() => {
    let active = true;
    api
      .publicConfig()
      .then((config) => {
        if (active && config.buyer_url)
          setBuyerOrigin(config.buyer_url.replace(/\/+$/, ''));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const data = remote.data;
  const item = data?.item ?? null;
  const plan = data?.plan;
  const itemOrders = useMemo(
    () =>
      (data?.orders ?? []).filter(
        (order) => order.sellable_item_id === item?.id,
      ),
    [data?.orders, item],
  );
  const paid = itemOrders.filter(
    (order) => order.payment_status === 'paid',
  ).length;
  const inUse = (data?.entitlements ?? []).filter((entitlement) => {
    if (!item) return false;
    const order = itemOrders.find((entry) => entry.id === entitlement.order_id);
    return (
      order &&
      (entitlement.state === 'active' || entitlement.state === 'nearly_spent')
    );
  }).length;
  const buy = item ? buyLink(item.link_id, buyerOrigin) : '';
  // The API refuses these before it writes anything, so say why up front.
  const archivedReason =
    project.status === 'archived' ? 'The project is archived.' : null;
  const claimRefusal = !item
    ? null
    : (archivedReason ??
      (item.stage === 'draft'
        ? 'Publish this offer first.'
        : !plan?.current
          ? 'The plan version is not current.'
          : !item.creator_connection_id
            ? 'Add a creator endpoint first.'
            : null));

  async function publish() {
    if (!item) return;
    if (!item.service_id) {
      setError(new Error('Choose a service before publishing.'));
      return;
    }
    if (!item.service_url) {
      setError(
        new Error('Set the Creator endpoint URL before publishing this offer.'),
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.publishItem(project.id, item.id);
      remote.reload();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function revokeLink(linkId: string) {
    setRevoking(linkId);
    setLinkError(null);
    try {
      await api.revokeIntegrationLink(project.id, linkId);
      remote.reload();
    } catch (failure) {
      setLinkError(failure);
    } finally {
      setRevoking(null);
    }
  }

  async function copyOffer() {
    if (!item) return;
    if (!item.service_id) {
      setError(
        new Error('Edit this offer and choose a service before duplicating.'),
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api.createItem({
        project_id: project.id,
        slug: `${item.slug}-copy`.slice(0, 128),
        plan_version_id: item.plan_version_id,
        product_ref: item.product_ref,
        service_id: item.service_id,
        cover_url: item.cover_url,
        video_url: item.video_url,
        gallery_urls: item.gallery_urls,
        display_metadata: {
          ...item.display_metadata,
          name: `${offerName(item.display_metadata, item.slug)} copy`.slice(
            0,
            200,
          ),
        },
      });
      navigate(`/offers/${encodeURIComponent(created.id)}`);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const trail = (label: string) => (
    <BackTrail
      parent={{ label: 'Offers', href: '/offers' }}
      current={label}
      navigate={navigate}
    />
  );

  if (remote.loading && !data && !remote.error) {
    return (
      <>
        <div className="head band-offers">
          {trail(offerId)}
          <h2 className="o-name">{offerId}</h2>
        </div>
        <LoadingNote what="the offer" layout="offer" rows={2} />
      </>
    );
  }
  if (remote.error && !data) {
    return (
      <>
        <div className="head band-offers">
          {trail(offerId)}
          <h2 className="o-name">{offerId}</h2>
        </div>
        <ErrorNote error={remote.error} label="Could not read the offer" />
      </>
    );
  }
  if (!item) {
    return (
      <>
        <div className="head band-offers">{trail('Not found')}</div>
        <EmptyNote>This offer does not exist in this project.</EmptyNote>
      </>
    );
  }

  return (
    <>
      <div className="head band-offers">
        {trail(item.slug)}
        <h2 className="o-name">{item.slug}</h2>
      </div>

      <RefreshStatus loading={remote.loading} error={remote.error} />

      <div className="deck">
        <div className="deckctl od">
          <div className="odl">
            <div className="odprice">
              <OfferStateLabel project={project} item={item} />
              <b>{plan ? formatMoney(plan.price_minor, plan.currency) : '—'}</b>
              <span className="meta">
                {plan ? (
                  <>
                    {`${plan.quota} ${plan.quota_unit} · ${formatDuration(
                      plan.validity_seconds,
                    )}`}
                    <QuietHelp label="Validity" title="Validity">
                      Valid from the day the buyer redeems the code.
                    </QuietHelp>
                  </>
                ) : (
                  ''
                )}
              </span>
            </div>
            <a
              className="counts"
              href={`/sales?offer=${encodeURIComponent(item.slug)}`}
              title="Open Sales filtered to this offer"
              onClick={(event) => {
                event.preventDefault();
                navigate(`/sales?offer=${encodeURIComponent(item.slug)}`);
              }}
            >
              Orders {itemOrders.length} · Paid {paid} · Access in use {inUse}
            </a>
            <OfferActions
              project={project}
              item={item}
              busy={busy}
              claimRefusal={claimRefusal}
              onEdit={() => setEdit(true)}
              onDuplicate={() => setDuplicate(true)}
              onClaimCode={() => setClaimSheet(true)}
              onPublish={() => void publish()}
            />
            <ErrorNote error={error} />
            <ServiceUrlNotice item={item} />
          </div>
          <div className="pane buy">
            <div className="bl">
              Buy link
              <QuietHelp label="Buy link" title="Buy link">
                same link for every buyer
              </QuietHelp>
            </div>
            <div className="url">{shortUrl(buy)}</div>
            <div className="pacts">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(buy);
                }}
              >
                Copy
              </button>
              <button type="button" onClick={() => setPreview(true)}>
                Preview
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="hbar sec">
        <span>Offer details</span>
      </div>
      <div className="kv">
        <div className="k">Plan</div>
        <div className="v">
          <a
            href={`/offers/plans?plan=${encodeURIComponent(plan?.name ?? '')}`}
            onClick={(event) => {
              event.preventDefault();
              navigate(
                `/offers/plans?plan=${encodeURIComponent(plan?.name ?? '')}`,
              );
            }}
          >
            {plan?.name ?? '—'}
          </a>{' '}
          {plan
            ? `· v${plan.version} · ${formatMoney(
                plan.price_minor,
                plan.currency,
              )} · ${plan.current ? 'current' : 'old version'}`
            : ''}
        </div>
        <div className="k">Product</div>
        <div className="v">{item.product_ref}</div>
        <div className="k">Service URL</div>
        <div className="v">
          {item.service_url
            ? `${item.service_name ? `${item.service_name} · ` : ''}${shortUrl(item.service_url)}`
            : (item.service_name ?? '—')}
        </div>
        <div className="k">Display</div>
        <div className="v">
          {offerName(item.display_metadata, item.slug)}{' '}
          <i>· saved on this offer</i>
        </div>
      </div>

      <section className="coupons">
        <div className="shead">
          <span className="lab">Coupons</span>
          <a
            className="lnk"
            href="#"
            onClick={(event) => {
              event.preventDefault();
              setCouponSheet('new');
            }}
          >
            New coupon
          </a>
        </div>
        <div className="olist">
          {(data?.coupons ?? []).map((coupon) => (
            <button
              type="button"
              className="orow"
              key={coupon.id}
              onClick={() => setCouponSheet(coupon)}
            >
              <span className="n">{coupon.code}</span>
              <span className="p">
                {couponDiscount(coupon)} · {coupon.redeemed_count} of{' '}
                {coupon.max_redemptions ?? '∞'} used
              </span>
              <span className={coupon.active ? 's done' : 's draft'}>
                {coupon.active ? 'active' : 'inactive'}
              </span>
            </button>
          ))}
          {(data?.coupons ?? []).length === 0 ? (
            <EmptyNote>No coupons for this offer.</EmptyNote>
          ) : null}
        </div>
      </section>

      <section className="coupons api">
        <div className="shead">
          <span className="lab">
            API
            <QuietHelp label="API" title="API">
              Call the claim code route from your server with an API token, or
              give an outside system an item-scoped integration link. Each call
              records one Direct sale and returns one claim code.
            </QuietHelp>
          </span>
          <button
            type="button"
            className="lnk"
            disabled={Boolean(claimRefusal)}
            title={claimRefusal ?? 'Create an item-scoped integration link'}
            onClick={() => setIntegrationSheet(true)}
          >
            New integration link
          </button>
        </div>
        <div className="kv api-kv">
          <div className="k">Item ID</div>
          <div className="v">
            <code>{item.id}</code>
          </div>
          <div className="k">Project ID</div>
          <div className="v">
            <code>{project.id}</code>
          </div>
          <div className="k">Claim code API</div>
          <div className="v">
            <code>POST /v1/items/{item.id}/claim-code</code>{' '}
            <i>
              · API token · body: project_id, idempotency_key, optional
              payment_code, channel, amount_minor · returns claim_code
            </i>
          </div>
          <div className="k">Public item API</div>
          <div className="v">
            <code>GET /v1/public/items/{item.link_id}</code>
          </div>
        </div>
        <div className="olist">
          {(data?.integrationLinks ?? []).map((link) => (
            <div className="orow" key={link.id}>
              <span className="n">{shortId(link.id)}</span>
              <span className="p">
                {link.revoked_at
                  ? `revoked ${dayLabel(link.revoked_at)}`
                  : `created ${dayLabel(link.created_at)}`}
              </span>
              {link.revoked_at ? (
                <span className="s draft">revoked</span>
              ) : (
                <span className="s">
                  <button
                    type="button"
                    className="dngr orow-act"
                    disabled={revoking === link.id}
                    aria-busy={revoking === link.id || undefined}
                    onClick={() => void revokeLink(link.id)}
                  >
                    {revoking === link.id ? 'Revoking…' : 'Revoke'}
                  </button>
                </span>
              )}
            </div>
          ))}
          {(data?.integrationLinks ?? []).length === 0 ? (
            <EmptyNote>No integration links for this offer.</EmptyNote>
          ) : null}
        </div>
        <ErrorNote
          error={linkError}
          label="Could not update integration links"
        />
      </section>

      {edit ? (
        <OfferEditSheet
          project={project}
          item={item}
          plans={data?.plans ?? []}
          services={data?.services ?? []}
          connections={data?.connections ?? []}
          navigate={navigate}
          onRefresh={remote.reload}
          onClose={() => setEdit(false)}
          onSaved={remote.reload}
        />
      ) : null}
      {preview ? (
        <PreviewSheet
          project={project}
          item={item}
          plan={plan}
          offerPosition={data?.offerPosition ?? 1}
          buyerOrigin={buyerOrigin}
          onClose={() => setPreview(false)}
        />
      ) : null}
      {duplicate ? (
        <Sheet
          label="Offer"
          name="Duplicate"
          meta={item.slug}
          onClose={() => setDuplicate(false)}
        >
          <div className="confirm">
            <div className="clab">Confirm duplicate</div>
            <p className="cline">
              Create a draft copy of <b>{item.slug}</b>.
            </p>
            <p className="csub">
              The copy starts unpublished; edit it, then publish.
            </p>
            <div className="acts">
              <button
                type="button"
                className="lnk"
                onClick={() => void copyOffer()}
                disabled={busy}
                aria-busy={busy || undefined}
              >
                Duplicate offer
              </button>
              <button
                type="button"
                className="lnk"
                onClick={() => setDuplicate(false)}
              >
                Cancel
              </button>
            </div>
          </div>
          <ErrorNote error={error} />
        </Sheet>
      ) : null}
      {couponSheet ? (
        <CouponSheet
          item={item}
          coupon={couponSheet === 'new' ? null : couponSheet}
          currency={
            couponSheet === 'new'
              ? (plan?.currency ?? 'USD')
              : (couponSheet.currency ?? 'USD')
          }
          onClose={() => setCouponSheet(null)}
          onSaved={remote.reload}
        />
      ) : null}
      {claimSheet ? (
        <ClaimCodeSheet
          project={project}
          item={item}
          plan={plan}
          onClose={() => setClaimSheet(false)}
          onIssued={remote.reload}
        />
      ) : null}
      {integrationSheet ? (
        <IntegrationLinkSheet
          project={project}
          item={item}
          plan={plan}
          onClose={() => setIntegrationSheet(false)}
          onChanged={remote.reload}
        />
      ) : null}
    </>
  );
}
