-- One checkout URL per project, shared by every offer in the project.
-- Existing plan-version values backfill each project from its newest non-null
-- plan version: latest created_at, then highest version, then id. Plan
-- versions stay unchanged because published plan versions are immutable; the
-- legacy column remains in place, no longer read or written.
ALTER TABLE project ADD COLUMN checkout_url text;
ALTER TABLE project ADD CONSTRAINT project_checkout_url_check
  CHECK (
    checkout_url IS NULL
    OR (
      checkout_url LIKE 'https://%'
      AND checkout_url !~ '^https://[^/?#]*@'
    )
  );

UPDATE project
SET checkout_url = picked.checkout_url
FROM (
  SELECT DISTINCT ON (creator_id, project_id)
    creator_id, project_id, checkout_url
  FROM plan_version
  WHERE checkout_url IS NOT NULL
  ORDER BY creator_id, project_id, created_at DESC, version DESC, id DESC
) AS picked
WHERE project.creator_id = picked.creator_id
  AND project.id = picked.project_id;
