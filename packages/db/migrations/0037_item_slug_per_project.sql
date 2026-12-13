-- The item slug names an item inside its project, not across the creator. Two
-- projects may each have an item with the same name; the public buy link still
-- resolves by the platform-unique link id, never the slug.
ALTER TABLE sellable_item DROP CONSTRAINT sellable_item_creator_slug_key;
ALTER TABLE sellable_item ADD CONSTRAINT sellable_item_project_slug_key
  UNIQUE (project_id, slug);
