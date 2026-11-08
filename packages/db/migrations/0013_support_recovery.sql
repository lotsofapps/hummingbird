CREATE TABLE support_recovery_audit (
  id bigserial PRIMARY KEY,
  creator_id uuid NOT NULL,
  order_id uuid NOT NULL,
  actor_id text NOT NULL CHECK (length(actor_id) > 0),
  reason text NOT NULL CHECK (length(reason) > 0),
  occurred_at timestamptz NOT NULL,
  FOREIGN KEY (creator_id, order_id) REFERENCES commerce_order(creator_id, id)
);

CREATE INDEX support_recovery_audit_order_idx
  ON support_recovery_audit (order_id, occurred_at);

CREATE FUNCTION reject_support_recovery_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'support_recovery_audit is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER support_recovery_audit_no_update_or_delete
  BEFORE UPDATE OR DELETE ON support_recovery_audit
  FOR EACH ROW EXECUTE FUNCTION reject_support_recovery_audit_mutation();
