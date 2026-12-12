import type { Pool } from 'pg';
import type {
  FeeModelRecord,
  FeeModelStore,
} from '@hummingbird/application/fees';

export class PostgresFeeModelStore implements FeeModelStore {
  constructor(private readonly pool: Pool) {}

  async listFeeModels(): Promise<FeeModelRecord[]> {
    const result = await this.pool.query<{
      provider: FeeModelRecord['provider'];
      variant: string;
      rate_bps: number;
      fixed_minor: string;
      currency: string;
      min_price_minor: string | null;
      max_price_minor: string | null;
      creator_countries: string[];
      buyer_regions: string[];
      requires_approval: boolean;
      source_url: string;
      confirmed_at: Date;
    }>(
      `SELECT provider, variant, rate_bps, fixed_minor, currency,
              min_price_minor, max_price_minor, creator_countries,
              buyer_regions, requires_approval, source_url, confirmed_at
       FROM fee_model
       ORDER BY provider, variant`,
    );
    return result.rows.map((row) => ({
      provider: row.provider,
      variant: row.variant,
      rateBps: row.rate_bps,
      fixedMinor: Number(row.fixed_minor),
      currency: row.currency,
      minPriceMinor:
        row.min_price_minor === null ? null : Number(row.min_price_minor),
      maxPriceMinor:
        row.max_price_minor === null ? null : Number(row.max_price_minor),
      creatorCountries: row.creator_countries,
      buyerRegions: row.buyer_regions,
      requiresApproval: row.requires_approval,
      sourceUrl: row.source_url,
      confirmedAt: row.confirmed_at,
    }));
  }
}
