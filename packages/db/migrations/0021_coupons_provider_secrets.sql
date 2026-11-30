-- Discount coupons and per-purpose provider secrets. Both are additive: the
-- existing provider_connection credential columns stay until the code that
-- reads them moves to provider_secret.

ALTER TABLE provider_connection
  ADD COLUMN verification_state text NOT NULL DEFAULT 'invalid'
    CHECK (verification_state IN ('pending', 'verified', 'invalid')),
  ADD COLUMN verified_at timestamptz;
ALTER TABLE provider_connection ADD CONSTRAINT provider_connection_verified_at_check
  CHECK ((verification_state = 'verified') = (verified_at IS NOT NULL));

-- A credential is still a record, but verification is a fact that moves:
-- writing the notification secret, a valid notification and deleting that
-- secret all change these two columns. Nothing else on the row may change.
CREATE FUNCTION reject_provider_connection_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (to_jsonb(NEW) - 'verification_state' - 'verified_at')
       = (to_jsonb(OLD) - 'verification_state' - 'verified_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'provider_connection is immutable';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER provider_connection_no_update_or_delete ON provider_connection;
CREATE TRIGGER provider_connection_verification_may_change
  BEFORE UPDATE OR DELETE ON provider_connection
  FOR EACH ROW EXECUTE FUNCTION reject_provider_connection_mutation();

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

ALTER TABLE commerce_alert DROP CONSTRAINT commerce_alert_type_check;
ALTER TABLE commerce_alert ADD CONSTRAINT commerce_alert_type_check
  CHECK (type IN ('confirmation_pending', 'replacement_unavailable',
    'resolution_required', 'payment_amount_mismatch'));

ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_entity_type_check
  CHECK (entity_type IN ('entitlement', 'budget_hold', 'order', 'claim',
    'checkout_session', 'reservation_attempt', 'provider_event', 'creator',
    'creator_key', 'plan_version', 'sellable_item', 'coupon',
    'coupon_redemption', 'provider_secret'));
