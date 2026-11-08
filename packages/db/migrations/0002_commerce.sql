ALTER TABLE audit_log DROP CONSTRAINT audit_log_actor_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_actor_type_check
  CHECK (actor_type IN ('creator_service', 'system', 'provider', 'buyer'));
ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_entity_type_check
  CHECK (entity_type IN ('entitlement', 'budget_hold', 'order', 'claim', 'checkout_session', 'reservation_attempt', 'provider_event'));
ALTER TABLE audit_log ALTER COLUMN entitlement_id DROP NOT NULL;
ALTER TABLE audit_log ALTER COLUMN entity_id TYPE text USING entity_id::text;
ALTER TABLE ledger_idempotency DROP CONSTRAINT ledger_idempotency_action_check;
ALTER TABLE ledger_idempotency ADD CONSTRAINT ledger_idempotency_action_check
  CHECK (action IN ('authorize', 'settle', 'release', 'expire', 'checkout', 'claim'));

CREATE TABLE plan_version (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES creator(id),
  version integer NOT NULL CHECK (version > 0),
  name text NOT NULL,
  price_minor bigint NOT NULL CHECK (price_minor > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  quota bigint NOT NULL CHECK (quota > 0),
  quota_unit text NOT NULL,
  validity_seconds bigint NOT NULL CHECK (validity_seconds > 0),
  operation_costs jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, id),
  UNIQUE (creator_id, name, version)
);

CREATE FUNCTION reject_plan_version_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'plan_version is immutable';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER plan_version_no_update_or_delete
  BEFORE UPDATE OR DELETE ON plan_version
  FOR EACH ROW EXECUTE FUNCTION reject_plan_version_mutation();

CREATE TABLE sellable_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL,
  slug text NOT NULL UNIQUE,
  plan_version_id uuid NOT NULL,
  provider text NOT NULL CHECK (provider IN ('stripe', 'paddle', 'paypal')),
  product_ref text NOT NULL,
  endpoint_url text NOT NULL CHECK (endpoint_url LIKE 'https://%'),
  display_metadata jsonb NOT NULL,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, id),
  FOREIGN KEY (creator_id, plan_version_id) REFERENCES plan_version(creator_id, id)
);

CREATE TABLE commerce_order (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL,
  sellable_item_id uuid NOT NULL,
  plan_version_id uuid NOT NULL,
  snapshot jsonb NOT NULL,
  payment_status text NOT NULL CHECK (payment_status IN ('pending', 'paid', 'failed')),
  fulfillment_status text NOT NULL CHECK (fulfillment_status IN ('awaiting_reservation', 'awaiting_payment', 'pending_confirmation', 'fulfilled', 'resolution_required')),
  reservation_id text,
  reservation_expires_at timestamptz,
  confirmation_key text,
  claim_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, id),
  FOREIGN KEY (creator_id, sellable_item_id) REFERENCES sellable_item(creator_id, id),
  FOREIGN KEY (creator_id, plan_version_id) REFERENCES plan_version(creator_id, id)
);

CREATE TABLE checkout_session (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL,
  sellable_item_id uuid NOT NULL,
  order_id uuid NOT NULL,
  idempotency_key_hash text NOT NULL CHECK (idempotency_key_hash ~ '^[0-9a-f]{64}$'),
  payload_hash text NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  purchase_handle_hash text NOT NULL CHECK (purchase_handle_hash ~ '^[0-9a-f]{64}$'),
  purchase_handle_nonce_ciphertext text NOT NULL,
  purchase_handle_key_version text NOT NULL,
  provider_idempotency_key text NOT NULL,
  reservation_attempt_key text NOT NULL,
  provider_session_id text,
  provider_checkout_url_ciphertext text,
  provider_checkout_expires_at timestamptz,
  claim_delivered_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, sellable_item_id, idempotency_key_hash),
  UNIQUE (creator_id, order_id),
  FOREIGN KEY (creator_id, sellable_item_id) REFERENCES sellable_item(creator_id, id),
  FOREIGN KEY (creator_id, order_id) REFERENCES commerce_order(creator_id, id)
);

CREATE TABLE reservation_attempt (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL,
  order_id uuid NOT NULL,
  attempt_key text NOT NULL,
  state text NOT NULL CHECK (state IN ('pending', 'reserved', 'unavailable')),
  reservation_id text,
  expires_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, order_id, attempt_key),
  FOREIGN KEY (creator_id, order_id) REFERENCES commerce_order(creator_id, id),
  CHECK ((state = 'reserved') = (reservation_id IS NOT NULL AND expires_at IS NOT NULL))
);

CREATE TABLE provider_event (
  id bigserial PRIMARY KEY,
  creator_id uuid NOT NULL,
  order_id uuid NOT NULL,
  provider text NOT NULL CHECK (provider IN ('stripe', 'paddle', 'paypal')),
  event_id text NOT NULL,
  payload_hash text NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  received_at timestamptz NOT NULL,
  UNIQUE (provider, event_id),
  FOREIGN KEY (creator_id, order_id) REFERENCES commerce_order(creator_id, id)
);

CREATE TABLE purchase_handle (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL,
  order_id uuid NOT NULL,
  handle_hash text NOT NULL CHECK (handle_hash ~ '^[0-9a-f]{64}$'),
  key_version text NOT NULL,
  nonce_ciphertext text NOT NULL,
  expires_at timestamptz NOT NULL,
  UNIQUE (creator_id, order_id),
  UNIQUE (handle_hash),
  FOREIGN KEY (creator_id, order_id) REFERENCES commerce_order(creator_id, id)
);

CREATE TABLE claim_code (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL,
  order_id uuid NOT NULL,
  code_hash text NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  code_ciphertext text NOT NULL,
  created_at timestamptz NOT NULL,
  redeemed_at timestamptz,
  UNIQUE (creator_id, order_id),
  UNIQUE (code_hash),
  FOREIGN KEY (creator_id, order_id) REFERENCES commerce_order(creator_id, id)
);

ALTER TABLE claim_code ADD CONSTRAINT claim_code_creator_id_unique
  UNIQUE (creator_id, id);
ALTER TABLE commerce_order ADD CONSTRAINT commerce_order_claim_fk
  FOREIGN KEY (creator_id, claim_id) REFERENCES claim_code(creator_id, id)
  DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX commerce_order_created_idx ON commerce_order(created_at);
CREATE INDEX provider_event_order_idx ON provider_event(creator_id, order_id);

CREATE FUNCTION reject_commerce_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER provider_event_no_update_or_delete
  BEFORE UPDATE OR DELETE ON provider_event
  FOR EACH ROW EXECUTE FUNCTION reject_commerce_mutation();
