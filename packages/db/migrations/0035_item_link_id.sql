-- A public buy link names a random id, never the item's slug. The slug stays
-- the human name inside the console, so two creators may choose the same one.
ALTER TABLE sellable_item ADD COLUMN link_id text;

-- Backfill each existing item with 12 base64url characters from 9 random
-- bytes. base64 encodes 9 bytes as 12 characters with no padding.
UPDATE sellable_item
SET link_id = translate(encode(gen_random_bytes(9), 'base64'), '+/', '-_');

ALTER TABLE sellable_item ALTER COLUMN link_id SET NOT NULL;
-- A row inserted without a link id still gets a valid one. The application
-- supplies it in normal use; this is the database's fallback.
ALTER TABLE sellable_item ALTER COLUMN link_id
  SET DEFAULT translate(encode(gen_random_bytes(9), 'base64'), '+/', '-_');
ALTER TABLE sellable_item ADD CONSTRAINT sellable_item_link_id_key
  UNIQUE (link_id);
ALTER TABLE sellable_item ADD CONSTRAINT sellable_item_link_id_check
  CHECK (link_id ~ '^[A-Za-z0-9_-]{12}$');

ALTER TABLE sellable_item DROP CONSTRAINT sellable_item_slug_key;
ALTER TABLE sellable_item ADD CONSTRAINT sellable_item_creator_slug_key
  UNIQUE (creator_id, slug);
