-- A creator's own endpoint and display name (spec scope-creator-endpoint).
--
-- The row keeps its creation time and gains the instant of the last change, so
-- the dashboard can say when an endpoint last moved and an operator can line the
-- row up with the audit row that recorded the change.
-- Backfilled by the default rather than an UPDATE: creator_connection carried a
-- reject-every-mutation trigger (0003), so a backfilling UPDATE aborts the
-- migration and the service dies at boot. Rows that predate this column read as
-- changed when it was added, which is true enough - nothing recorded otherwise.
ALTER TABLE creator_connection ADD COLUMN updated_at timestamptz;
UPDATE creator_connection SET updated_at = created_at;
ALTER TABLE creator_connection ALTER COLUMN updated_at SET NOT NULL;
ALTER TABLE creator_connection ALTER COLUMN updated_at SET DEFAULT now();

-- One display name per tenant, optional. A tenant without one is accepted and
-- the dashboard shows the tenant id rather than inventing a name.
ALTER TABLE creator ADD COLUMN display_name text;

-- An endpoint change can be made by the creator, so the audit row records which
-- kind of actor it was: operator_connection_audit was named for the only actor
-- V1 had. The KPI in the spec counts the creator rows, so the kind has to be a
-- column rather than a convention about the id's shape.
ALTER TABLE operator_connection_audit ADD COLUMN actor_kind text NOT NULL
  DEFAULT 'operator';
ALTER TABLE operator_connection_audit ADD CONSTRAINT operator_connection_audit_actor_kind_check
  CHECK (actor_kind IN ('operator', 'creator'));
