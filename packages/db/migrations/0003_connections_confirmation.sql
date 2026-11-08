CREATE TABLE creator_connection (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES creator(id),
  endpoint_url text NOT NULL CHECK (endpoint_url LIKE 'https://%'),
  bearer_token_ciphertext text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, id)
);

CREATE TABLE provider_connection (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES creator(id),
  provider text NOT NULL CHECK (provider = 'stripe'),
  provider_account_id text NOT NULL,
  api_key_ciphertext text NOT NULL,
  webhook_secret_ciphertext text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, id),
  UNIQUE (creator_id, provider, provider_account_id)
);

CREATE TABLE operator_connection_audit (
  id bigserial PRIMARY KEY,
  creator_id uuid NOT NULL REFERENCES creator(id),
  connection_type text NOT NULL CHECK (connection_type IN ('creator', 'stripe')),
  connection_id uuid NOT NULL,
  actor_id text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION reject_operator_connection_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'operator_connection_audit is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER operator_connection_audit_no_update_or_delete
  BEFORE UPDATE OR DELETE ON operator_connection_audit
  FOR EACH ROW EXECUTE FUNCTION reject_operator_connection_audit_mutation();

CREATE TABLE commerce_confirmation_audit (
  id bigserial PRIMARY KEY,
  creator_id uuid NOT NULL,
  order_id uuid NOT NULL,
  action text NOT NULL,
  occurred_at timestamptz NOT NULL,
  FOREIGN KEY (creator_id, order_id) REFERENCES commerce_order(creator_id, id)
);

CREATE FUNCTION reject_commerce_confirmation_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'commerce_confirmation_audit is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER commerce_confirmation_audit_no_update_or_delete
  BEFORE UPDATE OR DELETE ON commerce_confirmation_audit
  FOR EACH ROW EXECUTE FUNCTION reject_commerce_confirmation_audit_mutation();

ALTER TABLE sellable_item ADD COLUMN creator_connection_id uuid;
ALTER TABLE sellable_item ADD COLUMN provider_connection_id uuid;
ALTER TABLE sellable_item ADD CONSTRAINT sellable_creator_connection_fk
  FOREIGN KEY (creator_id, creator_connection_id)
  REFERENCES creator_connection(creator_id, id);
ALTER TABLE sellable_item ADD CONSTRAINT sellable_provider_connection_fk
  FOREIGN KEY (creator_id, provider_connection_id)
  REFERENCES provider_connection(creator_id, id);

ALTER TABLE commerce_order ADD COLUMN creator_connection_id uuid;
ALTER TABLE commerce_order ADD COLUMN provider_connection_id uuid;
ALTER TABLE commerce_order ADD CONSTRAINT commerce_order_creator_connection_fk
  FOREIGN KEY (creator_id, creator_connection_id)
  REFERENCES creator_connection(creator_id, id);
ALTER TABLE commerce_order ADD CONSTRAINT commerce_order_provider_connection_fk
  FOREIGN KEY (creator_id, provider_connection_id)
  REFERENCES provider_connection(creator_id, id);
ALTER TABLE provider_event ADD COLUMN provider_connection_id uuid;
ALTER TABLE provider_event ADD CONSTRAINT provider_event_provider_connection_fk
  FOREIGN KEY (creator_id, provider_connection_id)
  REFERENCES provider_connection(creator_id, id);

ALTER TABLE commerce_order ADD COLUMN confirmation_attempts integer NOT NULL DEFAULT 0
  CHECK (confirmation_attempts >= 0);
ALTER TABLE commerce_order ADD COLUMN confirmation_next_attempt_at timestamptz;
ALTER TABLE commerce_order ADD COLUMN confirmation_started_at timestamptz;
ALTER TABLE commerce_order ADD COLUMN confirmation_alerted_at timestamptz;
ALTER TABLE commerce_order ADD COLUMN confirmation_last_error text;

CREATE INDEX commerce_order_confirmation_retry_idx
  ON commerce_order (confirmation_next_attempt_at)
  WHERE payment_status = 'paid' AND fulfillment_status = 'pending_confirmation';

CREATE FUNCTION reject_connection_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is immutable', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER creator_connection_no_update_or_delete
  BEFORE UPDATE OR DELETE ON creator_connection
  FOR EACH ROW EXECUTE FUNCTION reject_connection_mutation();
CREATE TRIGGER provider_connection_no_update_or_delete
  BEFORE UPDATE OR DELETE ON provider_connection
  FOR EACH ROW EXECUTE FUNCTION reject_connection_mutation();
