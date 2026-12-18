-- One project status word ties the lifecycle to the mode: sandbox, live or
-- archived. The old environment (mode) and stage columns collapse into it.
-- A published live project becomes live; archived stays archived; every other
-- project becomes sandbox. Unarchive therefore returns a project to sandbox,
-- and going live again is an explicit promote.

ALTER TABLE project ADD COLUMN status text;

UPDATE project
SET status = CASE
  WHEN stage = 'archived' THEN 'archived'
  WHEN environment = 'live' AND stage = 'published' THEN 'live'
  ELSE 'sandbox'
END;

ALTER TABLE project ALTER COLUMN status SET NOT NULL;
ALTER TABLE project ALTER COLUMN status SET DEFAULT 'sandbox';
ALTER TABLE project ADD CONSTRAINT project_status_check
  CHECK (status IN ('sandbox', 'live', 'archived'));

DROP INDEX project_live_order_idx;
ALTER TABLE project DROP COLUMN environment;
ALTER TABLE project DROP COLUMN stage;

CREATE INDEX project_live_order_idx
  ON project (creator_id, made_live_at, id)
  WHERE status = 'live';
