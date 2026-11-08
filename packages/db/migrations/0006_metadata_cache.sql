CREATE TABLE metadata_cache (
  creator_id uuid NOT NULL,
  sellable_item_id uuid NOT NULL,
  product_ref text NOT NULL,
  name text NOT NULL,
  description text NOT NULL,
  image_url text NOT NULL,
  fetched_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > fetched_at),
  PRIMARY KEY (creator_id, sellable_item_id),
  FOREIGN KEY (creator_id, sellable_item_id)
    REFERENCES sellable_item(creator_id, id)
);
