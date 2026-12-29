import { BuyPageView } from '@hummingbird/buyer-ui/StorefrontPages';

export function BuyPage({ linkId }: { linkId: string }) {
  return <BuyPageView linkId={linkId} />;
}
