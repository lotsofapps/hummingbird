import { useCallback } from 'react';
import { api } from '../api';
import { ErrorBanner, Loading } from '../components';
import { useRemote } from '../useRemote';
import { BuyerOffer } from './BuyerOffer';
import { BuyerShell } from './BuyerShell';

export { EmailRecoveryDisclosure } from './BuyerOffer';

/**
 * The buyer page. Paper and ink, one blue accent, and only the facts a buyer
 * needs: the sample request, the seller, the offer, the price, the email and
 * the buy button. No project, plan version, or internal state word appears.
 * The composition itself lives in BuyerOffer so the console preview is the
 * same page.
 */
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
