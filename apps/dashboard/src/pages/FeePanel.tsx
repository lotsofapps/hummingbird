import { useCallback, useState } from 'react';
import type { ProviderFeeQuoteView } from '@flea-market/contracts';
import { api } from '../api';
import { ErrorBanner, Loading } from '../components';
import { formatDate, formatMoney } from '../format';
import { useRemote } from '../useRemote';

const COUNTRY_KEY = 'flea-market.creator-country';

function readCountry(): string {
  try {
    return window.localStorage.getItem(COUNTRY_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeCountry(value: string): void {
  try {
    window.localStorage.setItem(COUNTRY_KEY, value);
  } catch {
    // Storage can be blocked; the value still works for this visit.
  }
}

const providerNames: Record<ProviderFeeQuoteView['provider'], string> = {
  stripe: 'Stripe',
  paddle: 'Paddle',
  paypal: 'PayPal',
};

function providerLabel(quote: ProviderFeeQuoteView): string {
  const name = providerNames[quote.provider];
  return quote.variant === 'standard' ? name : `${name} ${quote.variant}`;
}

function reason(
  quote: ProviderFeeQuoteView,
  best: ProviderFeeQuoteView,
  currency: string,
): string {
  const parts = [
    quote.suggested
      ? 'Lowest total fee at this price.'
      : `${formatMoney(quote.fee_minor - best.fee_minor, currency)} more than the suggested provider.`,
  ];
  if (quote.requires_approval) parts.push('Provider approval required.');
  return parts.join(' ');
}

function percent(bps: number): string {
  return `${(bps / 100).toFixed(1)}%`;
}

function twoLetter(value: string): string | undefined {
  const normalized = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(normalized) ? normalized : undefined;
}

export function FeePanel({
  priceMinor,
  currency,
}: {
  priceMinor: number;
  currency: string;
}) {
  const [country, setCountry] = useState(readCountry);
  const [buyerRegion, setBuyerRegion] = useState('');
  const countryCode = twoLetter(country);
  const regionCode = twoLetter(buyerRegion);
  const load = useCallback(
    () =>
      api.quoteFees({
        price_minor: priceMinor,
        currency,
        country: countryCode,
        buyer_region: regionCode,
      }),
    [priceMinor, currency, countryCode, regionCode],
  );
  const quotes = useRemote(load);

  const data = quotes.data;
  const best = data?.quotes[0];

  return (
    <div className="fee-panel">
      <h3>Provider fees</h3>
      <p className="muted">
        Real fees for the selected plan when paid through each connected
        provider. The suggestion is advisory: it never blocks a choice and never
        connects an account.
      </p>
      <div className="grid">
        <label>
          Creator country (optional)
          <input
            className="mono"
            value={country}
            onChange={(event) => {
              setCountry(event.target.value);
              writeCountry(event.target.value);
            }}
            maxLength={2}
            placeholder="US"
          />
        </label>
        <label>
          Buyer region, if known (optional)
          <input
            className="mono"
            value={buyerRegion}
            onChange={(event) => setBuyerRegion(event.target.value)}
            maxLength={2}
            placeholder="US"
          />
        </label>
      </div>

      {quotes.error ? <ErrorBanner message={quotes.error} /> : null}
      {quotes.loading ? (
        <Loading label="Checking provider fees…" />
      ) : data === null ? null : data.quotes.length === 0 || !best ? (
        <p className="muted">
          No connected provider is eligible for this price, currency and region.
        </p>
      ) : (
        <>
          <ol className="fee-list">
            {data.quotes.map((quote) => (
              <li
                key={`${quote.provider}-${quote.variant}`}
                className={
                  quote.suggested ? 'fee-quote fee-suggested' : 'fee-quote'
                }
              >
                <div className="fee-quote-head">
                  <strong>{providerLabel(quote)}</strong>
                  {quote.suggested ? (
                    <span className="badge badge-published">Suggested</span>
                  ) : null}
                  <span className="fee-amount">
                    {formatMoney(quote.fee_minor, currency)} fee · you receive{' '}
                    {formatMoney(quote.net_minor, currency)}
                  </span>
                </div>
                <div className="muted">
                  {reason(quote, best, currency)} Effective{' '}
                  {percent(quote.effective_bps)} of the sale.
                </div>
                <div className="fee-source">
                  Rate confirmed {formatDate(quote.confirmed_at)} ·{' '}
                  <a href={quote.source_url} target="_blank" rel="noreferrer">
                    provider pricing
                  </a>
                </div>
              </li>
            ))}
          </ol>

          {best.effective_bps > 1_500 ? (
            <div className="warning" role="status">
              This price pays {percent(best.effective_bps)} in fees.{' '}
              {best.minimum_for_under_10_percent_minor === null
                ? 'No supported price brings it under 10% with this provider.'
                : `Charge at least ${formatMoney(
                    best.minimum_for_under_10_percent_minor,
                    currency,
                  )} to bring the fee under 10%.`}
            </div>
          ) : null}

          <p className="money-breakdown">
            Buyer pays {formatMoney(priceMinor, currency)}.{' '}
            {providerLabel(best)} keeps {formatMoney(best.fee_minor, currency)}.
            You receive {formatMoney(best.net_minor, currency)}. That is{' '}
            {percent(best.effective_bps)} of the sale.
          </p>
          <p className="muted">
            Small sales pay more because every provider adds a fixed fee to its
            percentage.
          </p>
        </>
      )}
    </div>
  );
}
