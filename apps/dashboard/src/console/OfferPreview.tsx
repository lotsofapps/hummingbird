import type {
  ItemView,
  PlanView,
  ProjectView,
  PublicItem,
} from '@hummingbird/contracts';
import { renderBuyPage } from '@hummingbird/buyer-ui/storefront';
import { offerName } from '../format';

type DraftPreviewInput = {
  item: ItemView;
  plan: PlanView | undefined;
  project: ProjectView;
  offerPosition?: number;
};

/** The draft item as the buyer page will see it after a save. */
export function draftPublicItem({
  item,
  plan,
  project,
  offerPosition = 1,
}: DraftPreviewInput): PublicItem {
  return {
    slug: item.slug,
    name: offerName(item.display_metadata, item.slug),
    description: item.display_metadata.description,
    image_url: item.display_metadata.image_url,
    cover_url: item.cover_url,
    video_url: item.video_url,
    gallery_urls: item.gallery_urls,
    price_minor: plan?.price_minor ?? 0,
    currency: plan?.currency ?? 'USD',
    quota: plan?.quota ?? 0,
    quota_unit: plan?.quota_unit ?? 'credits',
    validity_seconds: plan?.validity_seconds ?? 0,
    endpoint_url: item.endpoint_url,
    seller_name: project.name,
    operations: plan?.operations ?? {},
    availability: 'available',
    available: true,
    unavailable_reason: null,
    purchasable: true,
    offer_state: 'published',
    gallery_layout: item.gallery_layout,
    offer_position: Math.max(1, Math.floor(offerPosition)),
    project: {
      public_id: project.public_id,
      name: project.name,
      status: project.status,
      theme: project.theme,
      accent: project.accent,
      mark_url: project.mark_url,
      cover_url: project.cover_url,
      intro_video_url: project.intro_video_url,
      list_layout: project.list_layout,
      cover_style: project.cover_style,
    },
  };
}

/** The buyer page document for the draft, with its project's theme and accent. */
export function previewDocument(input: DraftPreviewInput): string {
  return renderBuyPage(draftPublicItem(input), input.item.link_id, {
    idempotencyKey: '00000000-0000-4000-8000-000000000000',
    preview: true,
  });
}

function fitPreview(frame: HTMLIFrameElement): void {
  const height = frame.contentDocument?.documentElement.scrollHeight ?? 0;
  if (height > 0) frame.style.height = `${height}px`;
}

/** The console's buyer-page pane: the same composition, from draft data. */
export function OfferPreview({
  item,
  plan,
  project,
  offerPosition = 1,
}: {
  item: ItemView;
  plan: PlanView | undefined;
  project: ProjectView;
  offerPosition?: number;
}) {
  return (
    <div className="offer-preview" data-offer-preview>
      <iframe
        className="offer-preview-frame"
        title="Buyer page preview"
        sandbox="allow-same-origin allow-scripts"
        srcDoc={previewDocument({ item, plan, project, offerPosition })}
        onLoad={(event) => fitPreview(event.currentTarget)}
      />
    </div>
  );
}
