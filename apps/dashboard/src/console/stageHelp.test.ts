import { describe, expect, it } from 'vitest';
import type {
  ClaimView,
  EntitlementView,
  OrderView,
} from '@hummingbird/contracts';
import { stageHelp } from './ui';

const time = '2026-11-18T08:00:00.000Z';

const order: OrderView = {
  id: 'order_1',
  project_id: 'project_1',
  sellable_item_id: 'item_1',
  slug: 'STG-FIXTURE-MXLUPG9M',
  plan_version_id: 'plan_version_1',
  provider: 'paddle',
  payment_status: 'paid',
  fulfillment_status: 'fulfilled',
  price_minor: 500,
  currency: 'USD',
  paid_amount_minor: 500,
  paid_currency: 'USD',
  quota: 100,
  quota_unit: 'credits',
  validity_seconds: 2_592_000,
  product_ref: 'prod_demo_1',
  display_metadata: {
    name: 'Fixture',
    description: 'A fixture offer.',
    image_url: 'https://creator.example/image.png',
  },
  created_at: time,
};

const issuedClaim: ClaimView = {
  id: 'claim_1',
  project_id: 'project_1',
  order_id: 'order_1',
  slug: order.slug,
  issued_at: time,
  redeemed_at: null,
  valid_until: null,
  remaining: null,
  total: null,
  state: 'issued',
};

const redeemedClaim: ClaimView = {
  ...issuedClaim,
  redeemed_at: time,
  state: 'redeemed',
};

const activeEntitlement: EntitlementView = {
  id: 'entitlement_1',
  project_id: 'project_1',
  order_id: order.id,
  plan_version_id: order.plan_version_id,
  quota: 100,
  expires_at: time,
  revoked_at: null,
  created_at: time,
  slug: order.slug,
  buyer_ref: 'buyer ••••9f2c1a2b',
  used: 0,
  held: 0,
  remaining: 100,
  state: 'active',
};

describe('stageHelp', () => {
  it('explains awaiting payment', () => {
    expect(
      stageHelp(
        {
          ...order,
          payment_status: 'pending',
          fulfillment_status: 'awaiting_payment',
        },
        undefined,
        undefined,
      ),
    ).toBe(
      'Payment is not confirmed yet. If the buyer already paid, resend the paid notice.',
    );
  });

  it('explains an expired order', () => {
    expect(
      stageHelp(
        {
          ...order,
          payment_status: 'pending',
          fulfillment_status: 'expired',
        },
        undefined,
        undefined,
      ),
    ).toBe(
      'The buyer did not pay within the 30-minute payment window. The order is closed; the buyer can buy again.',
    );
  });

  it('explains confirming', () => {
    expect(
      stageHelp(
        { ...order, fulfillment_status: 'pending_confirmation' },
        undefined,
        undefined,
      ),
    ).toBe('Payment is confirmed. The claim code is being issued.');
  });

  it('explains code issued', () => {
    expect(stageHelp(order, issuedClaim, undefined)).toBe(
      'The claim code is issued and waiting for the buyer to redeem it.',
    );
  });

  it('explains in use', () => {
    expect(stageHelp(order, redeemedClaim, activeEntitlement)).toBe(
      'The buyer redeemed the code. Access is in use.',
    );
  });

  it('explains an off-platform spent ticket with an issued claim code', () => {
    expect(
      stageHelp(
        { ...order, source: 'direct_sale', ticket_state: 'spent' },
        issuedClaim,
        undefined,
      ),
    ).toBe('The buyer holds the claim code and has not redeemed it yet.');
  });

  it('explains an off-platform spent ticket redeemed from the sale link', () => {
    expect(
      stageHelp(
        { ...order, source: 'direct_sale', ticket_state: 'spent' },
        undefined,
        activeEntitlement,
      ),
    ).toBe('The buyer opened the sale link. Access is in use.');
  });

  it('explains needs support', () => {
    expect(
      stageHelp(
        { ...order, fulfillment_status: 'resolution_required' },
        undefined,
        undefined,
      ),
    ).toBe('Fulfilment needs resolution. Contact support.');
  });

  it('names a failed payment', () => {
    expect(
      stageHelp(
        {
          ...order,
          payment_status: 'failed',
          fulfillment_status: 'awaiting_payment',
        },
        undefined,
        undefined,
      ),
    ).toBe('Payment failed.');
  });

  it('names a claim code that expired before redemption', () => {
    expect(
      stageHelp(
        order,
        {
          ...issuedClaim,
          state: 'expired',
          valid_until: '2026-12-16T00:00:00.000Z',
        },
        { ...activeEntitlement, state: 'expired', used: 0 },
      ),
    ).toBe('The claim code expired before the buyer redeemed it.');
  });

  it('names an off-platform sale link that expired before opening', () => {
    expect(
      stageHelp(
        { ...order, source: 'direct_sale', ticket_state: 'expired' },
        undefined,
        undefined,
      ),
    ).toBe('The Direct sale link expired before the buyer opened it.');
  });
});
