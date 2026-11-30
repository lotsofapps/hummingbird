-- Discount coupons and per-purpose provider secrets. Both are additive: the
-- existing provider_connection credential columns stay until the code that
-- reads them moves to provider_secret.

CREATE TABLE provider_secret (
  creator_id uuid NOT NULL,
  provider_connection_id uuid NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('notification', 'transaction_read', 'catalog_read')),
  ciphertext text NOT NULL CHECK (length(ciphertext) > 0),
  wrapped_dek text NOT NULL CHECK (length(wrapped_dek) > 0),
  key_version text NOT NULL CHECK (length(key_version) > 0),
  aad text NOT NULL CHECK (length(aad) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  rotated_at timestamptz,
  PRIMARY KEY (provider_connection_id, purpose),
  FOREIGN KEY (creator_id, provider_connection_id)
    REFERENCES provider_connection(creator_id, id) ON DELETE CASCADE
);

CREATE TABLE coupon (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL,
  sellable_item_id uuid NOT NULL,
  code text NOT NULL,
  normalized_code text NOT NULL,
  discount_type text NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
  percent integer,
  amount_minor bigint,
  currency text,
  starts_at timestamptz,
  ends_at timestamptz,
  max_redemptions integer,
  reserved_count integer NOT NULL DEFAULT 0,
  redeemed_count integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  provider_discount_ref text NOT NULL CHECK (length(provider_discount_ref) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, normalized_code),
  UNIQUE (creator_id, id),
  FOREIGN KEY (creator_id, sellable_item_id)
    REFERENCES sellable_item(creator_id, id),
  CHECK (normalized_code = upper(normalized_code)),
  CHECK (
    (discount_type = 'percent'
      AND percent BETWEEN 1 AND 99
      AND amount_minor IS NULL
      AND currency IS NULL)
    OR
    (discount_type = 'fixed'
      AND percent IS NULL
      AND amount_minor > 0
      AND currency IS NOT NULL
      AND currency ~ '^[A-Z]{3}$')
  ),
  CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at),
  CHECK (max_redemptions IS NULL OR max_redemptions > 0),
  CHECK (reserved_count >= 0),
  CHECK (redeemed_count >= 0),
  CHECK (max_redemptions IS NULL OR reserved_count + redeemed_count <= max_redemptions)
);

CREATE INDEX coupon_item_idx ON coupon (creator_id, sellable_item_id);

CREATE TABLE coupon_redemption (
  creator_id uuid NOT NULL,
  coupon_id uuid NOT NULL,
  order_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('reserved', 'committed', 'released')),
  discount_minor bigint NOT NULL CHECK (discount_minor >= 0),
  final_price_minor bigint NOT NULL CHECK (final_price_minor > 0),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  committed_at timestamptz,
  PRIMARY KEY (coupon_id, order_id),
  UNIQUE (order_id),
  FOREIGN KEY (creator_id, coupon_id) REFERENCES coupon(creator_id, id),
  FOREIGN KEY (creator_id, order_id) REFERENCES commerce_order(creator_id, id),
  CHECK ((state = 'committed') = (committed_at IS NOT NULL))
);

CREATE INDEX coupon_redemption_expiry_idx
  ON coupon_redemption (expires_at) WHERE state = 'reserved';

ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_entity_type_check
  CHECK (entity_type IN ('entitlement', 'budget_hold', 'order', 'claim',
    'checkout_session', 'reservation_attempt', 'provider_event', 'creator',
    'creator_key', 'plan_version', 'sellable_item', 'coupon',
    'coupon_redemption', 'provider_secret'));
