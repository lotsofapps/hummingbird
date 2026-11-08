CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE creator (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid()
);

CREATE TABLE creator_key (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES creator(id),
  key_hash text NOT NULL UNIQUE,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE plan_operation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES creator(id),
  name text NOT NULL,
  maximum_cost bigint NOT NULL CHECK (maximum_cost > 0),
  UNIQUE (creator_id, name),
  UNIQUE (creator_id, id)
);

CREATE TABLE entitlement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES creator(id),
  quota bigint NOT NULL CHECK (quota > 0),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  UNIQUE (creator_id, id)
);

CREATE TABLE entitlement_operation (
  creator_id uuid NOT NULL,
  entitlement_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  PRIMARY KEY (creator_id, entitlement_id, operation_id),
  FOREIGN KEY (creator_id, entitlement_id) REFERENCES entitlement(creator_id, id),
  FOREIGN KEY (creator_id, operation_id) REFERENCES plan_operation(creator_id, id)
);

CREATE TABLE budget_hold (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL,
  entitlement_id uuid NOT NULL,
  units bigint NOT NULL CHECK (units > 0),
  expires_at timestamptz NOT NULL,
  state text NOT NULL CHECK (state IN ('open', 'settled', 'released')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, entitlement_id, id),
  FOREIGN KEY (creator_id, entitlement_id) REFERENCES entitlement(creator_id, id)
);

CREATE INDEX budget_hold_expiry_idx ON budget_hold(expires_at) WHERE state = 'open';
CREATE INDEX budget_hold_entitlement_open_idx ON budget_hold(creator_id, entitlement_id) WHERE state = 'open';

CREATE TABLE ledger_entry (
  id bigserial PRIMARY KEY,
  creator_id uuid NOT NULL,
  entitlement_id uuid NOT NULL,
  hold_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('hold', 'settle', 'release', 'expire')),
  units bigint NOT NULL CHECK (units > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (creator_id, entitlement_id, hold_id)
    REFERENCES budget_hold(creator_id, entitlement_id, id)
);

CREATE UNIQUE INDEX ledger_entry_one_hold ON ledger_entry(hold_id) WHERE kind = 'hold';
CREATE UNIQUE INDEX ledger_entry_one_terminal ON ledger_entry(hold_id) WHERE kind IN ('release', 'expire');

CREATE FUNCTION reject_ledger_entry_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entry is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_entry_no_update_or_delete
  BEFORE UPDATE OR DELETE ON ledger_entry
  FOR EACH ROW EXECUTE FUNCTION reject_ledger_entry_mutation();

CREATE TABLE ledger_idempotency (
  creator_id uuid NOT NULL,
  entitlement_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('authorize', 'settle', 'release', 'expire')),
  key_hash text NOT NULL,
  payload_hash text NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (creator_id, entitlement_id, action, key_hash),
  FOREIGN KEY (creator_id, entitlement_id) REFERENCES entitlement(creator_id, id)
);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  creator_id uuid NOT NULL REFERENCES creator(id),
  entitlement_id uuid NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('creator_service', 'system')),
  actor_id text NOT NULL,
  entity_type text NOT NULL CHECK (entity_type IN ('entitlement', 'budget_hold')),
  entity_id uuid NOT NULL,
  action text NOT NULL,
  before_state jsonb NOT NULL,
  after_state jsonb NOT NULL,
  payload_hash text NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  idempotency_key_hash text NOT NULL CHECK (idempotency_key_hash ~ '^[0-9a-f]{64}$'),
  occurred_at timestamptz NOT NULL,
  FOREIGN KEY (creator_id, entitlement_id) REFERENCES entitlement(creator_id, id)
);

CREATE FUNCTION reject_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_no_update_or_delete
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();
