CREATE TABLE fee_model (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (provider IN ('stripe', 'paddle', 'paypal')),
  variant text NOT NULL,
  rate_bps integer NOT NULL CHECK (rate_bps >= 0 AND rate_bps <= 10000),
  fixed_minor bigint NOT NULL CHECK (fixed_minor >= 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  min_price_minor bigint CHECK (min_price_minor IS NULL OR min_price_minor >= 0),
  max_price_minor bigint CHECK (max_price_minor IS NULL OR max_price_minor > 0),
  creator_countries text[] NOT NULL DEFAULT '{}',
  buyer_regions text[] NOT NULL DEFAULT '{}',
  requires_approval boolean NOT NULL DEFAULT false,
  source_url text NOT NULL,
  confirmed_at timestamptz NOT NULL,
  CHECK (
    min_price_minor IS NULL
    OR max_price_minor IS NULL
    OR max_price_minor >= min_price_minor
  ),
  UNIQUE (provider, variant, currency)
);

INSERT INTO fee_model
  (provider, variant, rate_bps, fixed_minor, currency, min_price_minor,
   max_price_minor, creator_countries, buyer_regions, requires_approval,
   source_url, confirmed_at)
VALUES
  ('stripe', 'standard', 290, 30, 'USD', NULL, NULL, '{}', '{}', false,
   'https://stripe.com/pricing', '2026-11-04T00:00:00Z'),
  ('paddle', 'standard', 500, 50, 'USD', NULL, NULL, '{}', '{}', false,
   'https://www.paddle.com/pricing', '2026-11-04T00:00:00Z'),
  ('paypal', 'standard', 299, 49, 'USD', NULL, NULL, '{}', '{}', false,
   'https://www.paypal.com/us/business/paypal-business-fees',
   '2026-11-04T00:00:00Z'),
  ('paypal', 'micropayments', 500, 5, 'USD', NULL, 999, '{}', '{}', true,
   'https://www.paypal.com/us/business/paypal-business-fees',
   '2026-11-04T00:00:00Z');
