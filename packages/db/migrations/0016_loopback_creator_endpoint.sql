-- Local development may point a creator connection at a loopback stub over plain
-- HTTP. Every other host still requires HTTPS in the database, and the Creator
-- API additionally refuses a loopback endpoint unless the exact origin is named
-- in CREATOR_ENDPOINT_ALLOWLIST.
ALTER TABLE creator_connection
  DROP CONSTRAINT creator_connection_endpoint_url_check;
ALTER TABLE creator_connection
  ADD CONSTRAINT creator_connection_endpoint_url_check
  CHECK (
    endpoint_url LIKE 'https://%'
    OR endpoint_url ~ '^http://(\[::1\]|127\.0\.0\.1|localhost)(:[0-9]{1,5})?(/|$)'
  );

ALTER TABLE sellable_item
  DROP CONSTRAINT sellable_item_endpoint_url_check;
ALTER TABLE sellable_item
  ADD CONSTRAINT sellable_item_endpoint_url_check
  CHECK (
    endpoint_url LIKE 'https://%'
    OR endpoint_url ~ '^http://(\[::1\]|127\.0\.0\.1|localhost)(:[0-9]{1,5})?(/|$)'
  );
