import type { ItemView, PlanView, PublicItem } from '@hummingbird/contracts';
import { BuyerOffer } from '@hummingbird/buyer-ui';
import { offerName } from '../format';

/** The draft item as the buyer page will see it after a save. */
export function draftPublicItem(
  item: ItemView,
  plan: PlanView | undefined,
  sellerName: string,
): PublicItem {
  return {
    slug: item.slug,
    name: offerName(item.display_metadata, item.slug),
    description: item.display_metadata.description,
    image_url: item.display_metadata.image_url,
    presentation: item.presentation,
    price_minor: plan?.price_minor ?? 0,
    currency: plan?.currency ?? 'USD',
    quota: plan?.quota ?? 0,
    quota_unit: plan?.quota_unit ?? 'credits',
    validity_seconds: plan?.validity_seconds ?? 0,
    endpoint_url: item.endpoint_url,
    seller_name: sellerName,
    operations: plan?.operations ?? {},
    available: true,
    unavailable_reason: null,
    purchasable: true,
  };
}

/** The console's buyer-page pane: the same composition, from draft data. */
export function OfferPreview({
  item,
  plan,
  sellerName,
}: {
  item: ItemView;
  plan: PlanView | undefined;
  sellerName: string;
}) {
  return (
    <div className="offer-preview" data-offer-preview>
      <BuyerOffer item={draftPublicItem(item, plan, sellerName)} preview />
    </div>
  );
}
