-- Service plan tiers with Studio extra blocks. Existing subscriptions are reset
-- to the Free plan; launch grace timestamps stay so launch grace still ends.
ALTER TABLE creator_service_plan
  ADD COLUMN tier text NOT NULL DEFAULT 'free'
    CHECK (tier IN ('free', 'starter', 'builder', 'studio')),
  ADD COLUMN studio_extra_blocks integer NOT NULL DEFAULT 0
    CHECK (studio_extra_blocks >= 0),
  ADD COLUMN pending_tier text
    CHECK (pending_tier IN ('starter', 'builder', 'studio')),
  ADD COLUMN pending_studio_extra_blocks integer
    CHECK (pending_studio_extra_blocks >= 0),
  ADD COLUMN pending_effective_at timestamptz,
  ADD COLUMN current_period_start timestamptz;

UPDATE creator_service_plan
SET status = 'active',
    tier = 'free',
    studio_extra_blocks = 0,
    pending_tier = NULL,
    pending_studio_extra_blocks = NULL,
    pending_effective_at = NULL,
    paddle_subscription_id = NULL,
    paddle_customer_id = NULL,
    current_period_start = NULL,
    current_period_end = NULL,
    grace_ends_at = NULL,
    last_event_at = NULL,
    last_event_id = NULL,
    updated_at = now();

ALTER TABLE creator_service_plan
  ADD CONSTRAINT creator_service_plan_studio_blocks_check
    CHECK (tier = 'studio' OR studio_extra_blocks = 0),
  ADD CONSTRAINT creator_service_plan_pending_blocks_check
    CHECK (pending_tier = 'studio' OR pending_studio_extra_blocks IS NULL OR pending_studio_extra_blocks = 0),
  ADD CONSTRAINT creator_service_plan_pending_change_check
    CHECK (
      (pending_tier IS NULL AND pending_studio_extra_blocks IS NULL AND pending_effective_at IS NULL)
      OR (pending_tier IS NOT NULL AND pending_studio_extra_blocks IS NOT NULL)
    );

ALTER TABLE creator_service_plan
  DROP COLUMN paid_live_slots,
  DROP COLUMN pending_live_slots;

-- Project services store a path and its normalized form. The absolute URL is
-- resolved against the project's current Creator endpoint when read or sold.
ALTER TABLE project_service
  ADD COLUMN path text,
  ADD COLUMN normalized_path text;

-- Match the shared path normalization: collapse dot segments, strip trailing
-- slashes except root, and keep the query string.
CREATE OR REPLACE FUNCTION pg_temp.normalize_service_path_sql(raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  qpos integer := strpos(raw, '?');
  pathname text;
  search text := '';
  parts text[];
  stack text[] := ARRAY[]::text[];
  seg text;
BEGIN
  IF qpos > 0 THEN
    pathname := substring(raw FROM 1 FOR qpos - 1);
    search := substring(raw FROM qpos);
  ELSE
    pathname := raw;
  END IF;
  IF pathname = '' OR pathname = '/' THEN
    RETURN '/' || search;
  END IF;
  parts := COALESCE(
    string_to_array(substring(pathname FROM 2), '/'),
    ARRAY[]::text[]
  );
  FOREACH seg IN ARRAY parts LOOP
    IF lower(seg) IN ('.', '%2e') THEN
      CONTINUE;
    ELSIF lower(seg) IN ('..', '.%2e', '%2e.', '%2e%2e') THEN
      IF array_length(stack, 1) IS NOT NULL THEN
        stack := stack[1:array_length(stack, 1) - 1];
      END IF;
    ELSE
      stack := array_append(stack, seg);
    END IF;
  END LOOP;
  pathname := '/' || array_to_string(stack, '/');
  IF length(pathname) > 1 THEN
    pathname := rtrim(pathname, '/');
    IF pathname = '' THEN
      pathname := '/';
    END IF;
  END IF;
  RETURN pathname || search;
END;
$$;

WITH derived AS (
  SELECT
    id,
    COALESCE(
      NULLIF(regexp_replace(service_url, '^https://[^/]+', ''), ''),
      '/'
    ) AS raw
  FROM project_service
), parts AS (
  SELECT
    id,
    raw,
    split_part(raw, '?', 1) AS path_part,
    CASE
      WHEN strpos(raw, '?') > 0 THEN substring(raw FROM strpos(raw, '?'))
      ELSE ''
    END AS query_part
  FROM derived
)
UPDATE project_service AS service
SET path = CASE
      WHEN parts.path_part = '' THEN '/' || parts.query_part
      ELSE parts.raw
    END,
    normalized_path = pg_temp.normalize_service_path_sql(
      CASE
        WHEN parts.path_part = '' THEN '/' || parts.query_part
        ELSE parts.raw
      END
    )
FROM parts
WHERE parts.id = service.id;

-- Duplicate paths in one project merge into the oldest service row.
DELETE FROM project_service AS duplicate
USING project_service AS keeper
WHERE duplicate.creator_id = keeper.creator_id
  AND duplicate.project_id = keeper.project_id
  AND duplicate.normalized_path = keeper.normalized_path
  AND (keeper.created_at, keeper.id) < (duplicate.created_at, duplicate.id);

ALTER TABLE project_service
  ALTER COLUMN path SET NOT NULL,
  ALTER COLUMN normalized_path SET NOT NULL,
  ADD CONSTRAINT project_service_path_check
    CHECK (path LIKE '/%' AND length(path) <= 2000),
  ADD CONSTRAINT project_service_normalized_path_check
    CHECK (normalized_path LIKE '/%' AND length(normalized_path) <= 2000),
  ADD CONSTRAINT project_service_project_normalized_path_key
    UNIQUE (creator_id, project_id, normalized_path),
  ADD CONSTRAINT project_service_project_id_key
    UNIQUE (creator_id, project_id, id);

-- Offers link to a service instead of storing a snapshot URL. Legacy items with
-- a service_url are matched by normalized path in the same project; unmatched
-- non-archived items create an imported service. Archived items link when a
-- matching service exists and otherwise keep a null link.
ALTER TABLE sellable_item ADD COLUMN service_id uuid;

WITH item_paths AS (
  SELECT
    id,
    creator_id,
    project_id,
    stage,
    created_at,
    service_url,
    COALESCE(
      NULLIF(regexp_replace(service_url, '^https://[^/]+', ''), ''),
      '/'
    ) AS raw
  FROM sellable_item
  WHERE service_url IS NOT NULL
), item_parts AS (
  SELECT
    id,
    creator_id,
    project_id,
    stage,
    created_at,
    service_url,
    raw,
    split_part(raw, '?', 1) AS path_part,
    CASE
      WHEN strpos(raw, '?') > 0 THEN substring(raw FROM strpos(raw, '?'))
      ELSE ''
    END AS query_part
  FROM item_paths
), item_normalized AS (
  SELECT
    id,
    creator_id,
    project_id,
    stage,
    created_at,
    service_url,
    CASE
      WHEN path_part = '' THEN '/' || query_part
      ELSE raw
    END AS path,
    pg_temp.normalize_service_path_sql(
      CASE
        WHEN path_part = '' THEN '/' || query_part
        ELSE raw
      END
    ) AS normalized_path
  FROM item_parts
), unmatched AS (
  SELECT DISTINCT ON (item.creator_id, item.project_id, item.normalized_path)
    item.creator_id,
    item.project_id,
    item.normalized_path,
    item.path,
    item.service_url,
    item.created_at
  FROM item_normalized AS item
  WHERE item.stage <> 'archived'
    AND NOT EXISTS (
      SELECT 1 FROM project_service AS service
      WHERE service.creator_id = item.creator_id
        AND service.project_id = item.project_id
        AND service.normalized_path = item.normalized_path
    )
  ORDER BY item.creator_id, item.project_id, item.normalized_path, item.created_at, item.id
), ranked AS (
  SELECT
    unmatched.*,
    row_number() OVER (
      PARTITION BY unmatched.creator_id, unmatched.project_id
      ORDER BY unmatched.normalized_path
    ) AS rank
  FROM unmatched
), existing_imported AS (
  SELECT creator_id, project_id, count(*)::int AS count
  FROM project_service
  WHERE name LIKE 'Imported service%'
  GROUP BY creator_id, project_id
)
INSERT INTO project_service
  (id, creator_id, project_id, name, service_url, path, normalized_path, created_at, updated_at)
SELECT
  gen_random_uuid(),
  ranked.creator_id,
  ranked.project_id,
  'Imported service' || CASE
    WHEN COALESCE(existing_imported.count, 0) + ranked.rank = 1 THEN ''
    ELSE ' ' || (COALESCE(existing_imported.count, 0) + ranked.rank)
  END,
  ranked.service_url,
  ranked.path,
  ranked.normalized_path,
  ranked.created_at,
  ranked.created_at
FROM ranked
LEFT JOIN existing_imported
  ON existing_imported.creator_id = ranked.creator_id
 AND existing_imported.project_id = ranked.project_id;

WITH item_paths AS (
  SELECT
    id,
    creator_id,
    project_id,
    COALESCE(
      NULLIF(regexp_replace(service_url, '^https://[^/]+', ''), ''),
      '/'
    ) AS raw
  FROM sellable_item
  WHERE service_url IS NOT NULL
), item_normalized AS (
  SELECT
    id,
    creator_id,
    project_id,
    pg_temp.normalize_service_path_sql(
      CASE
        WHEN split_part(raw, '?', 1) = '' THEN '/' || CASE
          WHEN strpos(raw, '?') > 0 THEN substring(raw FROM strpos(raw, '?'))
          ELSE ''
        END
        ELSE raw
      END
    ) AS normalized_path
  FROM item_paths
)
UPDATE sellable_item AS item
SET service_id = service.id
FROM item_normalized AS normalized
JOIN project_service AS service
  ON service.creator_id = normalized.creator_id
 AND service.project_id = normalized.project_id
 AND service.normalized_path = normalized.normalized_path
WHERE item.id = normalized.id;

ALTER TABLE sellable_item
  ADD CONSTRAINT sellable_item_service_fk
    FOREIGN KEY (creator_id, project_id, service_id)
    REFERENCES project_service(creator_id, project_id, id)
    ON DELETE SET NULL (service_id);

-- Buyer access keeps the service URL resolved at sale time in the order
-- snapshot, separate from the project mode config URL used for creator calls.
UPDATE commerce_order AS order_row
SET snapshot = jsonb_set(
  order_row.snapshot,
  '{offerServiceUrl}',
  to_jsonb(item.service_url),
  true
)
FROM sellable_item AS item
WHERE item.creator_id = order_row.creator_id
  AND item.id = order_row.sellable_item_id
  AND item.service_url IS NOT NULL
  AND NOT (order_row.snapshot ? 'offerServiceUrl');

ALTER TABLE sellable_item DROP CONSTRAINT sellable_item_service_url_check;
ALTER TABLE sellable_item DROP COLUMN service_url;
ALTER TABLE project_service DROP CONSTRAINT project_service_service_url_check;
ALTER TABLE project_service DROP COLUMN service_url;

DROP FUNCTION pg_temp.normalize_service_path_sql(text);
