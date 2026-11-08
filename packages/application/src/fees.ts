import type {
  ProviderFeeQuoteView,
  ProviderFeesView,
  ProviderName,
} from '@flea-market/contracts';

export type FeeModelRecord = {
  provider: ProviderName;
  variant: string;
  rateBps: number;
  fixedMinor: number;
  currency: string;
  minPriceMinor: number | null;
  maxPriceMinor: number | null;
  creatorCountries: string[];
  buyerRegions: string[];
  requiresApproval: boolean;
  sourceUrl: string;
  confirmedAt: Date;
};

export type FeeModelStore = {
  listFeeModels(): Promise<FeeModelRecord[]>;
};

export type FeeQuoteInput = {
  priceMinor: number;
  currency: string;
  connectedProviders: ProviderName[];
  creatorCountry?: string | undefined;
  buyerRegion?: string | undefined;
};

function included(values: string[], value: string | undefined): boolean {
  return values.length === 0 || (value !== undefined && values.includes(value));
}

function eligible(model: FeeModelRecord, input: FeeQuoteInput): boolean {
  if (!included(model.creatorCountries, input.creatorCountry)) return false;
  if (!included(model.buyerRegions, input.buyerRegion)) return false;
  if (model.minPriceMinor !== null && input.priceMinor < model.minPriceMinor)
    return false;
  if (model.maxPriceMinor !== null && input.priceMinor > model.maxPriceMinor)
    return false;
  return true;
}

function feeFor(model: FeeModelRecord, priceMinor: number): number {
  return Math.ceil(model.fixedMinor + (priceMinor * model.rateBps) / 10_000);
}

function minimumForUnderTenPercent(model: FeeModelRecord): number | null {
  if (model.rateBps >= 1_000) return null;
  let price =
    Math.floor((model.fixedMinor * 10_000) / (1_000 - model.rateBps)) + 1;
  for (let attempts = 0; attempts < 10_000; attempts += 1) {
    if (feeFor(model, price) * 10 < price) return price;
    price += 1;
  }
  return null;
}

export function createFeeQuoteUseCases(store: FeeModelStore) {
  return {
    async quote(input: FeeQuoteInput): Promise<ProviderFeesView> {
      const connected = new Set(input.connectedProviders);
      const best = new Map<
        ProviderName,
        { model: FeeModelRecord; feeMinor: number }
      >();
      for (const model of await store.listFeeModels()) {
        if (model.currency !== input.currency) continue;
        if (!connected.has(model.provider)) continue;
        if (!eligible(model, input)) continue;
        const feeMinor = feeFor(model, input.priceMinor);
        const current = best.get(model.provider);
        if (!current || feeMinor < current.feeMinor)
          best.set(model.provider, { model, feeMinor });
      }
      const quotes: ProviderFeeQuoteView[] = [...best.values()]
        .sort(
          (left, right) =>
            left.feeMinor - right.feeMinor ||
            left.model.provider.localeCompare(right.model.provider),
        )
        .map((candidate, index) => ({
          provider: candidate.model.provider,
          variant: candidate.model.variant,
          fee_minor: candidate.feeMinor,
          net_minor: input.priceMinor - candidate.feeMinor,
          effective_bps: Math.round(
            (candidate.feeMinor * 10_000) / input.priceMinor,
          ),
          suggested: index === 0,
          requires_approval: candidate.model.requiresApproval,
          minimum_for_under_10_percent_minor: minimumForUnderTenPercent(
            candidate.model,
          ),
          source_url: candidate.model.sourceUrl,
          confirmed_at: candidate.model.confirmedAt.toISOString(),
        }));
      return {
        price_minor: input.priceMinor,
        currency: input.currency,
        quotes,
      };
    },
  };
}
