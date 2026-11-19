-- A plan has versions the way a document has revisions: one version is
-- current, the rest are history. plan_version stays immutable; this table
-- holds the pointer, so a rollback moves the pointer without editing a
-- version.
CREATE TABLE plan_current (
  creator_id uuid NOT NULL,
  name text NOT NULL,
  plan_version_id uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (creator_id, name),
  FOREIGN KEY (creator_id, plan_version_id) REFERENCES plan_version(creator_id, id)
);

-- Backfill to the highest version of each existing (creator_id, name).
INSERT INTO plan_current (creator_id, name, plan_version_id, updated_at)
SELECT version.creator_id, version.name, version.id, version.created_at
FROM plan_version AS version
WHERE version.version = (
  SELECT MAX(latest.version) FROM plan_version AS latest
  WHERE latest.creator_id = version.creator_id AND latest.name = version.name
);
