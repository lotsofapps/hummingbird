-- The story of one purchase, kept past the process that logged it. The
-- observability writer still prints one line per money-path step; this table
-- holds the same step durably, so a redeploy or a lost host does not lose it.
--
-- No foreign keys on purpose: a row must survive whatever happens to the row it
-- names. A row is append-only; DELETE is allowed because the retention purge is
-- the only deleter.
CREATE TABLE run_event (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL,
  run_id text NOT NULL,
  service text NOT NULL,
  event text NOT NULL,
  outcome text,
  cause text,
  order_id uuid,
  item_id uuid,
  claim_id uuid,
  entitlement_id uuid,
  hold_id uuid,
  reservation_id text,
  connection_id uuid,
  provider_session_id text,
  operation text
);

CREATE INDEX run_event_run_id_idx ON run_event (run_id);
CREATE INDEX run_event_order_id_idx ON run_event (order_id);
CREATE INDEX run_event_at_idx ON run_event (at);

CREATE FUNCTION reject_run_event_update() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'run_event is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER run_event_no_update
  BEFORE UPDATE ON run_event
  FOR EACH ROW EXECUTE FUNCTION reject_run_event_update();
