-- A paid buyer gets one direct link to the creator's service. The item may
-- name the HTTPS page the buyer opens; the access secret travels in the URL
-- fragment and is never sent to the platform. The fragment needs the page URL
-- to have no fragment or credentials of its own.
ALTER TABLE sellable_item ADD COLUMN service_url text;
ALTER TABLE sellable_item ADD CONSTRAINT sellable_item_service_url_check
  CHECK (
    service_url IS NULL
    OR (
      service_url LIKE 'https://%'
      AND service_url !~ '^https://[^/?#]*@'
      AND position('#' in service_url) = 0
    )
  );

-- The access secret hash stays for usage checks. An encrypted copy lets the
-- purchase page show the same use link again while the access is active. It is
-- never stored in plaintext, and revocation purges both copies.
ALTER TABLE entitlement ADD COLUMN access_secret_ciphertext text;

CREATE INDEX entitlement_access_secret_hash_idx
  ON entitlement (creator_id, access_secret_hash)
  WHERE access_secret_hash IS NOT NULL;
