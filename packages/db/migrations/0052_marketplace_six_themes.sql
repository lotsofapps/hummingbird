-- The Marketplace storefront adds Pillow, Prompt and Stamp themes, three
-- closed toggles, and bundled theme art fallbacks. New toggle columns stay
-- null until a creator picks an explicit value; null resolves to the current
-- theme's default, so existing projects keep their look.

ALTER TABLE project DROP CONSTRAINT project_theme_check;
ALTER TABLE project DROP CONSTRAINT project_accent_check;

ALTER TABLE project
  ADD COLUMN list_layout text,
  ADD COLUMN cover_style text;

ALTER TABLE project ADD CONSTRAINT project_theme_check
  CHECK (theme IN ('slip', 'exhibit', 'index', 'pillow', 'prompt', 'stamp'));
ALTER TABLE project ADD CONSTRAINT project_accent_check
  CHECK (
    (theme = 'slip' AND accent IN ('rust', 'pine', 'navy')) OR
    (theme = 'exhibit' AND accent IN ('amber', 'sky', 'lime')) OR
    (theme = 'index' AND accent IN ('cobalt', 'green', 'plum')) OR
    (theme = 'pillow' AND accent IN ('bubblegum', 'grape', 'sea')) OR
    (theme = 'prompt' AND accent IN ('phosphor', 'ice', 'ember')) OR
    (theme = 'stamp' AND accent IN ('tomato', 'acid', 'bubblegum'))
  );
ALTER TABLE project ADD CONSTRAINT project_list_layout_check
  CHECK (list_layout IS NULL OR list_layout IN ('cards', 'rows'));
ALTER TABLE project ADD CONSTRAINT project_cover_style_check
  CHECK (cover_style IS NULL OR cover_style IN ('image', 'art', 'type'));

ALTER TABLE sellable_item ADD COLUMN gallery_layout text;
ALTER TABLE sellable_item ADD CONSTRAINT sellable_item_gallery_layout_check
  CHECK (gallery_layout IS NULL OR gallery_layout IN ('grid', 'large'));
