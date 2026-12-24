import type {
  ItemView,
  PlanView,
  ProjectView,
  PublicItem,
} from '@hummingbird/contracts';
import { BuyerOffer } from '@hummingbird/buyer-ui';
import { offerName } from '../format';

/** The draft item as the buyer page will see it after a save. */
export function draftPublicItem(
  item: ItemView,
  plan: PlanView | undefined,
  project: ProjectView,
): PublicItem {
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
    available: true,
    unavailable_reason: null,
    purchasable: true,
    offer_state: 'published',
    project: {
      public_id: project.public_id,
      name: project.name,
      status: project.status,
      theme: project.theme,
      accent: project.accent,
      mark_url: project.mark_url,
      cover_url: project.cover_url,
      intro_video_url: project.intro_video_url,
    },
  };
}

/** The console's buyer-page pane: the same composition, from draft data. */
export function OfferPreview({
  item,
  plan,
  project,
}: {
  item: ItemView;
  plan: PlanView | undefined;
  project: ProjectView;
}) {
  return (
    <div className="offer-preview" data-offer-preview>
      <BuyerOffer item={draftPublicItem(item, plan, project)} preview />
    </div>
  );
}
