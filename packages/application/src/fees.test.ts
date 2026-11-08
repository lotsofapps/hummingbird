import { describe, expect, it } from 'vitest';
import type { FeeModelRecord, FeeModelStore } from './fees.js';
import { createFeeQuoteUseCases } from './fees.js';

const confirmedAt = new Date('2026-11-04T00:00:00Z');

function model(overrides: Partial<FeeModelRecord>): FeeModelRecord {
  return {
    provider: 'stripe',
    variant: 'standard',
    rateBps: 290,
    fixedMinor: 30,
    currency: 'USD',
    minPriceMinor: null,
    maxPriceMinor: null,
    creatorCountries: [],
    buyerRegions: [],
    requiresApproval: false,
    sourceUrl: 'https://stripe.com/pricing',
    confirmedAt,
    ...overrides,
  };
}

const stripe = model({});
const paddle = model({
  provider: 'paddle',
  rateBps: 500,
  fixedMinor: 50,
  sourceUrl: 'https://www.paddle.com/pricing',
});
const paypalStandard = model({
  provider: 'paypal',
  rateBps: 299,
  fixedMinor: 49,
  sourceUrl: 'https://www.paypal.com/us/business/paypal-business-fees',
});
const paypalMicropayments = model({
  provider: 'paypal',
  variant: 'micropayments',
  rateBps: 500,
  fixedMinor: 5,
  maxPriceMinor: 999,
  requiresApproval: true,
  sourceUrl: 'https://www.paypal.com/us/business/paypal-business-fees',
});

const allProviders = ['stripe', 'paddle', 'paypal'] as const;

function quote(
  models: FeeModelRecord[],
  input: {
    priceMinor: number;
    currency?: string;
    connectedProviders?: ('stripe' | 'paddle' | 'paypal')[];
    creatorCountry?: string;
    buyerRegion?: string;
  },
) {
  const store: FeeModelStore = { listFeeModels: async () => models };
  return createFeeQuoteUseCases(store).quote({
    priceMinor: input.priceMinor,
    currency: input.currency ?? 'USD',
    connectedProviders: [...(input.connectedProviders ?? allProviders)],
    ...(input.creatorCountry === undefined
      ? {}
      : { creatorCountry: input.creatorCountry }),
    ...(input.buyerRegion === undefined
      ? {}
      : { buyerRegion: input.buyerRegion }),
  });
}

describe('provider fee quotes', () => {
  it('ranks connected providers by real money and marks the cheapest', async () => {
    const result = await quote(
      [stripe, paddle, paypalStandard, paypalMicropayments],
      { priceMinor: 500 },
    );
    expect(result).toMatchObject({
      price_minor: 500,
      currency: 'USD',
    });
    expect(
      result.quotes.map((entry) => ({
        provider: entry.provider,
        variant: entry.variant,
        fee: entry.fee_minor,
        net: entry.net_minor,
        bps: entry.effective_bps,
        suggested: entry.suggested,
      })),
    ).toEqual([
      {
        provider: 'paypal',
        variant: 'micropayments',
        fee: 30,
        net: 470,
        bps: 600,
        suggested: true,
      },
      {
        provider: 'stripe',
        variant: 'standard',
        fee: 45,
        net: 455,
        bps: 900,
        suggested: false,
      },
      {
        provider: 'paddle',
        variant: 'standard',
        fee: 75,
        net: 425,
        bps: 1_500,
        suggested: false,
      },
    ]);
    expect(result.quotes[0]).toMatchObject({
      requires_approval: true,
      source_url: 'https://www.paypal.com/us/business/paypal-business-fees',
      confirmed_at: '2026-11-04T00:00:00.000Z',
    });
  });

  it('drops a price tier when the sale is outside it', async () => {
    const result = await quote(
      [stripe, paddle, paypalStandard, paypalMicropayments],
      { priceMinor: 1_500 },
    );
    expect(
      result.quotes.map((entry) => [entry.provider, entry.fee_minor]),
    ).toEqual([
      ['stripe', 74],
      ['paypal', 94],
      ['paddle', 125],
    ]);
    expect(result.quotes[0]?.suggested).toBe(true);
  });

  it('only ranks providers the creator has connected', async () => {
    const result = await quote([stripe, paddle, paypalStandard], {
      priceMinor: 500,
      connectedProviders: ['paddle'],
    });
    expect(result.quotes).toHaveLength(1);
    expect(result.quotes[0]).toMatchObject({
      provider: 'paddle',
      suggested: true,
    });
  });

  it('filters by currency, creator country and buyer region', async () => {
    const restricted = model({
      provider: 'paddle',
      creatorCountries: ['US'],
      buyerRegions: ['US'],
      sourceUrl: 'https://www.paddle.com/pricing',
    });
    expect(
      (
        await quote([restricted], {
          priceMinor: 500,
          currency: 'EUR',
        })
      ).quotes,
    ).toEqual([]);
    expect((await quote([restricted], { priceMinor: 500 })).quotes).toEqual([]);
    expect(
      (
        await quote([restricted], {
          priceMinor: 500,
          creatorCountry: 'CN',
          buyerRegion: 'US',
        })
      ).quotes,
    ).toEqual([]);
    expect(
      (
        await quote([restricted], {
          priceMinor: 500,
          creatorCountry: 'US',
          buyerRegion: 'US',
        })
      ).quotes,
    ).toHaveLength(1);
  });

  it('reports the minimum price that brings the fee under ten percent', async () => {
    const result = await quote(
      [stripe, paddle, paypalStandard, paypalMicropayments],
      { priceMinor: 500 },
    );
    const byProvider = new Map(
      result.quotes.map((entry) => [entry.provider, entry]),
    );
    expect(byProvider.get('stripe')?.minimum_for_under_10_percent_minor).toBe(
      431,
    );
    expect(byProvider.get('paddle')?.minimum_for_under_10_percent_minor).toBe(
      1_011,
    );
    expect(byProvider.get('paypal')?.minimum_for_under_10_percent_minor).toBe(
      111,
    );
  });

  it('returns no quotes when nothing is connected', async () => {
    const result = await quote([stripe], {
      priceMinor: 500,
      connectedProviders: [],
    });
    expect(result).toEqual({
      price_minor: 500,
      currency: 'USD',
      quotes: [],
    });
  });
});
