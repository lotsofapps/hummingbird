import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresFeeModelStore } from './fees.js';
import { applyMigrations } from './migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const pool = new Pool({ connectionString: databaseUrl });
const store = new PostgresFeeModelStore(pool);

suite('Postgres fee model store', () => {
  beforeAll(async () => {
    await applyMigrations(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('reads the seeded provider rates with their confirmation date', async () => {
    const models = await store.listFeeModels();
    for (const model of models) {
      expect(model).toMatchObject({
        currency: 'USD',
        sourceUrl: expect.any(String),
        confirmedAt: new Date('2026-11-04T00:00:00Z'),
      });
    }
    expect(
      models.map((model) => [
        model.provider,
        model.variant,
        model.rateBps,
        model.fixedMinor,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ['stripe', 'standard', 290, 30],
        ['paddle', 'standard', 500, 50],
        ['paypal', 'standard', 299, 49],
        ['paypal', 'micropayments', 500, 5],
      ]),
    );
    expect(
      models.find(
        (model) =>
          model.provider === 'paypal' && model.variant === 'micropayments',
      ),
    ).toMatchObject({
      maxPriceMinor: 999,
      minPriceMinor: null,
      requiresApproval: true,
    });
  });

  it('maps restrictions and large fixed amounts without floating point loss', async () => {
    await pool.query(
      `INSERT INTO fee_model
         (provider, variant, rate_bps, fixed_minor, currency, min_price_minor,
          max_price_minor, creator_countries, buyer_regions, requires_approval,
          source_url, confirmed_at)
       VALUES ('paddle', 'restricted-test', 123, 9007199254740, 'EUR', 100,
         5000, '{US,CA}', '{US}', false, 'https://www.paddle.com/pricing',
         '2026-10-01T00:00:00Z')`,
    );
    try {
      const models = await store.listFeeModels();
      expect(
        models.find((model) => model.variant === 'restricted-test'),
      ).toEqual({
        provider: 'paddle',
        variant: 'restricted-test',
        rateBps: 123,
        fixedMinor: 9_007_199_254_740,
        currency: 'EUR',
        minPriceMinor: 100,
        maxPriceMinor: 5000,
        creatorCountries: ['US', 'CA'],
        buyerRegions: ['US'],
        requiresApproval: false,
        sourceUrl: 'https://www.paddle.com/pricing',
        confirmedAt: new Date('2026-10-01T00:00:00Z'),
      });
    } finally {
      await pool.query(
        `DELETE FROM fee_model WHERE variant = 'restricted-test'`,
      );
    }
  });
});
