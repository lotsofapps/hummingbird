-- Seller-owned handoff needs three facts the earlier schema did not store:
-- the seller's checkout page, the acknowledged provider price, and the
-- verified payment proof. Checkout also needs a nonce hash so a payment can be
-- resolved without trusting the browser return.

ALTER TABLE provider_connection ADD COLUMN checkout_url text;
ALTER TABLE provider_connection ADD CONSTRAINT provider_connection_checkout_url_check
  CHECK (checkout_url IS NULL OR checkout_url LIKE 'https://%');

-- A seller-owned Paddle connection has no platform write key. The legacy
-- encrypted credential blob remains valid until it is migrated away.
ALTER TABLE provider_connection
  DROP CONSTRAINT provider_connection_credentials_check;
ALTER TABLE provider_connection
  ADD CONSTRAINT provider_connection_credentials_check
  CHECK (
    (
      provider = 'stripe'
      AND api_key_ciphertext IS NOT NULL
      AND webhook_secret_ciphertext IS NOT NULL
      AND credentials_ciphertext IS NULL
    )
    OR (
      provider = 'paddle'
      AND api_key_ciphertext IS NULL
      AND webhook_secret_ciphertext IS NULL
    )
    OR (
      provider = 'paypal'
      AND credentials_ciphertext IS NOT NULL
      AND api_key_ciphertext IS NULL
      AND webhook_secret_ciphertext IS NULL
    )
  );

ALTER TABLE checkout_session ADD COLUMN checkout_nonce_ciphertext text;
ALTER TABLE checkout_session ADD COLUMN checkout_nonce_hash text
  CHECK (checkout_nonce_hash IS NULL OR checkout_nonce_hash ~ '^[0-9a-f]{64}$');
ALTER TABLE checkout_session ADD CONSTRAINT checkout_session_nonce_unique
  UNIQUE (checkout_nonce_hash);

CREATE UNIQUE INDEX commerce_order_nonce_unique
  ON commerce_order ((snapshot->>'checkoutNonceHash'))
  WHERE snapshot->>'checkoutNonceHash' IS NOT NULL;

CREATE TABLE provider_price_link (
  creator_id uuid NOT NULL,
  sellable_item_id uuid NOT NULL,
  plan_version_id uuid NOT NULL,
  provider text NOT NULL CHECK (provider IN ('stripe', 'paddle', 'paypal')),
  provider_price_id text NOT NULL CHECK (length(provider_price_id) > 0),
  acknowledged_at timestamptz NOT NULL,
  acknowledged_by text NOT NULL CHECK (length(acknowledged_by) > 0),
  PRIMARY KEY (sellable_item_id, plan_version_id, provider),
  FOREIGN KEY (creator_id, sellable_item_id)
    REFERENCES sellable_item(creator_id, id) ON DELETE CASCADE,
  FOREIGN KEY (creator_id, plan_version_id)
    REFERENCES plan_version(creator_id, id)
);

CREATE INDEX provider_price_link_item_idx
  ON provider_price_link (creator_id, sellable_item_id);

CREATE TABLE payment_proof (
  id bigserial PRIMARY KEY,
  creator_id uuid NOT NULL,
  provider text NOT NULL CHECK (provider IN ('stripe', 'paddle', 'paypal')),
  provider_transaction_id text NOT NULL CHECK (length(provider_transaction_id) > 0),
  order_id uuid,
  checkout_nonce_hash text CHECK (
    checkout_nonce_hash IS NULL OR checkout_nonce_hash ~ '^[0-9a-f]{64}$'
  ),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  source text NOT NULL CHECK (source IN ('webhook', 'fetch')),
  outcome text NOT NULL CHECK (outcome IN ('paid', 'amount_mismatch', 'unknown_order')),
  created_at timestamptz NOT NULL,
  UNIQUE (provider, provider_transaction_id),
  FOREIGN KEY (creator_id, order_id) REFERENCES commerce_order(creator_id, id)
);

CREATE INDEX payment_proof_order_idx ON payment_proof (creator_id, order_id);

ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_entity_type_check
  CHECK (entity_type IN ('entitlement', 'budget_hold', 'order', 'claim',
    'checkout_session', 'reservation_attempt', 'provider_event', 'creator',
    'creator_key', 'plan_version', 'sellable_item', 'coupon',
    'coupon_redemption', 'provider_secret', 'project',
    'provider_price_link', 'payment_proof'));
