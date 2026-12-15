import { useCallback } from 'react';
import {
  api,
  BuyerOffer,
  BuyerShell,
  ErrorBanner,
  Loading,
  useRemote,
} from '@hummingbird/buyer-ui';

export function BuyPage({ linkId }: { linkId: string }) {
  const load = useCallback(() => api.publicItem(linkId), [linkId]);
  const item = useRemote(load);
  const data = item.data;

  return (
    <BuyerShell provider={data?.provider}>
      {item.loading ? <Loading /> : null}
      {item.error ? <ErrorBanner message={item.error} /> : null}
      {data ? <BuyerOffer item={data} linkId={linkId} /> : null}
    </BuyerShell>
  );
}
