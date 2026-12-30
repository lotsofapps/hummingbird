import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EmailRecoveryDisclosure } from '@hummingbird/buyer-ui/BuyerOffer';

const approvedText =
  'We’ll use this email only to help you recover access to this purchase if you lose the purchase link. It is not a buyer account and we will not use it for marketing.';

describe('checkout email disclosure', () => {
  it('is collapsed by default and shows the approved recovery-only text', () => {
    const html = renderToStaticMarkup(<EmailRecoveryDisclosure />);
    expect(html).toContain('<summary>Why add an email?</summary>');
    expect(html).toMatch(/<details(?![^>]*\bopen\b)[^>]*>/);
    expect(html).toContain(approvedText);
  });
});
