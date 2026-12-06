-- Off-platform tickets. A creator attests a payment, the platform records the
-- sale and reserves one fulfillment unit for the ticket's lifetime. The link's
-- token is stored hashed (and encrypted only so a repeated mint can return the
-- same link); both are purged when the ticket is spent or expires.

ALTER TABLE commerce_order
  ADD COLUMN source text NOT NULL DEFAULT 'platform_checkout'
    CHECK (source IN ('platform_checkout', 'off_platform')),
  ADD COLUMN attestor_id text CHECK (attestor_id IS NULL OR length(attestor_id) > 0),
  ADD COLUMN attested_at timestamptz,
  ADD COLUMN channel text CHECK (channel IS NULL OR length(channel) > 0);

CREATE TABLE ticket (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL,
  project_id uuid NOT NULL,
  sellable_item_id uuid NOT NULL,
  order_id uuid NOT NULL,
  token_hash text CHECK (token_hash IS NULL OR token_hash ~ '^[0-9a-f]{64}$'),
  token_ciphertext text,
  mint_idempotency_key_hash text NOT NULL
    CHECK (mint_idempotency_key_hash ~ '^[0-9a-f]{64}$'),
  state text NOT NULL CHECK (state IN ('active', 'spent', 'expired')),
  spend_kind text CHECK (spend_kind IS NULL OR spend_kind IN ('redeem', 'claim_code')),
  attestor_id text NOT NULL CHECK (length(attestor_id) > 0),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  channel text CHECK (channel IS NULL OR length(channel) > 0),
  reservation_id text NOT NULL CHECK (length(reservation_id) > 0),
  reservation_expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
  spent_at timestamptz,
  UNIQUE (creator_id, mint_idempotency_key_hash),
  UNIQUE (creator_id, order_id),
  UNIQUE (token_hash),
  CHECK ((state = 'active') = (token_hash IS NOT NULL)),
  CHECK ((state = 'active') = (token_ciphertext IS NOT NULL)),
  CHECK ((state = 'spent') = (spent_at IS NOT NULL)),
  CHECK ((state = 'spent') = (spend_kind IS NOT NULL)),
  CHECK (reservation_expires_at >= expires_at),
  FOREIGN KEY (creator_id, project_id) REFERENCES project(creator_id, id),
  FOREIGN KEY (creator_id, sellable_item_id)
    REFERENCES sellable_item(creator_id, id),
  FOREIGN KEY (creator_id, order_id) REFERENCES commerce_order(creator_id, id)
);

CREATE INDEX ticket_project_idx
  ON ticket (creator_id, project_id, created_at DESC);

CREATE INDEX ticket_order_idx ON ticket (creator_id, order_id);

-- A ticket is a financial record. Only the one-time state and the token that
-- dies with it may change; the attestation and the reservation stay put.
CREATE OR REPLACE FUNCTION reject_ticket_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (to_jsonb(NEW) - 'state' - 'spend_kind' - 'spent_at'
          - 'token_hash' - 'token_ciphertext')
       = (to_jsonb(OLD) - 'state' - 'spend_kind' - 'spent_at'
          - 'token_hash' - 'token_ciphertext') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'ticket row is immutable except for its one-time state';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ticket_state_only
  BEFORE UPDATE OR DELETE ON ticket
  FOR EACH ROW EXECUTE FUNCTION reject_ticket_mutation();

ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_entity_type_check
  CHECK (entity_type IN ('entitlement', 'budget_hold', 'order', 'claim',
    'checkout_session', 'reservation_attempt', 'provider_event', 'creator',
    'creator_key', 'plan_version', 'sellable_item', 'coupon',
    'coupon_redemption', 'provider_secret', 'project',
    'provider_price_link', 'payment_proof', 'paid_notice', 'offer_option',
    'ticket'));
