CREATE TABLE platform_user (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issuer text NOT NULL,
  subject text NOT NULL,
  created_at timestamptz NOT NULL,
  UNIQUE (issuer, subject)
);

CREATE TABLE creator_user (
  creator_id uuid PRIMARY KEY REFERENCES creator(id),
  user_id uuid NOT NULL UNIQUE REFERENCES platform_user(id),
  created_at timestamptz NOT NULL
);

CREATE TABLE operator_provisioning_audit (
  id bigserial PRIMARY KEY,
  creator_id uuid NOT NULL REFERENCES creator(id),
  user_id uuid NOT NULL REFERENCES platform_user(id),
  actor_id text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION reject_operator_provisioning_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'operator_provisioning_audit is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER operator_provisioning_audit_no_update_or_delete
  BEFORE UPDATE OR DELETE ON operator_provisioning_audit
  FOR EACH ROW EXECUTE FUNCTION reject_operator_provisioning_audit_mutation();

ALTER TABLE audit_log DROP CONSTRAINT audit_log_actor_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_actor_type_check
  CHECK (actor_type IN ('creator_service', 'system', 'provider', 'buyer', 'operator'));

ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_entity_type_check
  CHECK (entity_type IN ('entitlement', 'budget_hold', 'order', 'claim',
    'checkout_session', 'reservation_attempt', 'provider_event', 'creator',
    'creator_key', 'plan_version', 'sellable_item'));
