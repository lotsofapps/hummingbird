-- A sellable item carries the creator's buyer-page presentation choice: one of
-- three layouts and the creator's own image URLs. The platform hosts no image,
-- and the application layer validates the shape before it is written. An empty
-- object means the classic layout with no icon, no explicit hero and no gallery.
ALTER TABLE sellable_item
  ADD COLUMN presentation jsonb NOT NULL DEFAULT '{}';
