-- The Marketplace storefront gives every project one unlisted public link,
-- one buyer theme with one of three accent choices, project media, and offer
-- media. Old per-offer layouts and icon/hero slots retire; existing values are
-- carried into the new slots before the presentation column is dropped.

ALTER TABLE project ADD COLUMN public_id text;

-- 9 random bytes encode as 12 base64url characters with no padding, like an
-- offer link id. Existing live projects keep this id once minted.
UPDATE project
SET public_id = translate(encode(gen_random_bytes(9), 'base64'), '+/', '-_');

ALTER TABLE project ALTER COLUMN public_id SET NOT NULL;
ALTER TABLE project ALTER COLUMN public_id
  SET DEFAULT translate(encode(gen_random_bytes(9), 'base64'), '+/', '-_');
ALTER TABLE project ADD CONSTRAINT project_public_id_key UNIQUE (public_id);
ALTER TABLE project ADD CONSTRAINT project_public_id_check
  CHECK (public_id ~ '^[A-Za-z0-9_-]{12}$');

ALTER TABLE project
  ADD COLUMN theme text NOT NULL DEFAULT 'slip',
  ADD COLUMN accent text NOT NULL DEFAULT 'rust',
  ADD COLUMN mark_url text,
  ADD COLUMN cover_url text,
  ADD COLUMN intro_video_url text;

ALTER TABLE project ADD CONSTRAINT project_theme_check
  CHECK (theme IN ('slip', 'exhibit', 'index'));
ALTER TABLE project ADD CONSTRAINT project_accent_check
  CHECK (
    (theme = 'slip' AND accent IN ('rust', 'pine', 'navy')) OR
    (theme = 'exhibit' AND accent IN ('amber', 'sky', 'lime')) OR
    (theme = 'index' AND accent IN ('cobalt', 'green', 'plum'))
  );
ALTER TABLE project ADD CONSTRAINT project_mark_url_length_check
  CHECK (mark_url IS NULL OR length(mark_url) <= 2000);
ALTER TABLE project ADD CONSTRAINT project_cover_url_length_check
  CHECK (cover_url IS NULL OR length(cover_url) <= 2000);
ALTER TABLE project ADD CONSTRAINT project_intro_video_url_length_check
  CHECK (intro_video_url IS NULL OR length(intro_video_url) <= 2000);

ALTER TABLE sellable_item
  ADD COLUMN cover_url text,
  ADD COLUMN video_url text,
  ADD COLUMN gallery_urls jsonb NOT NULL DEFAULT '[]'::jsonb;

-- hero_url becomes the offer cover; when hero is empty, a pasted icon becomes
-- the offer cover. An icon that did not become an offer cover fills a project
-- with no cover yet. Gallery URLs move as-is; layout is dropped.
UPDATE sellable_item
SET cover_url = COALESCE(
      NULLIF(BTRIM(presentation->>'hero_url'), ''),
      NULLIF(BTRIM(presentation->>'icon_url'), '')
    ),
    gallery_urls = CASE
      WHEN jsonb_typeof(presentation->'gallery_urls') = 'array'
        THEN presentation->'gallery_urls'
      ELSE '[]'::jsonb
    END
WHERE presentation IS NOT NULL AND presentation <> '{}'::jsonb;

WITH picked AS (
  SELECT DISTINCT ON (item.project_id)
    item.project_id,
    NULLIF(BTRIM(item.presentation->>'icon_url'), '') AS icon_url
  FROM sellable_item AS item
  WHERE NULLIF(BTRIM(item.presentation->>'hero_url'), '') IS NOT NULL
    AND NULLIF(BTRIM(item.presentation->>'icon_url'), '') IS NOT NULL
  ORDER BY item.project_id, item.created_at, item.id
)
UPDATE project AS target
SET cover_url = picked.icon_url
FROM picked
WHERE target.id = picked.project_id
  AND target.cover_url IS NULL;

ALTER TABLE sellable_item ADD CONSTRAINT sellable_item_cover_url_length_check
  CHECK (cover_url IS NULL OR length(cover_url) <= 2000);
ALTER TABLE sellable_item ADD CONSTRAINT sellable_item_video_url_length_check
  CHECK (video_url IS NULL OR length(video_url) <= 2000);

CREATE FUNCTION marketplace_gallery_urls_valid(urls jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN jsonb_typeof(urls) = 'array' THEN NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(urls) AS element
      WHERE jsonb_typeof(element) <> 'string'
        OR length(element #>> '{}') > 2000
    )
    ELSE false
  END;
$$;

ALTER TABLE sellable_item ADD CONSTRAINT sellable_item_gallery_urls_check
  CHECK (marketplace_gallery_urls_valid(gallery_urls));

ALTER TABLE sellable_item DROP COLUMN presentation;
