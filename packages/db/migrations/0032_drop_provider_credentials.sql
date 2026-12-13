-- The platform stores nothing about a provider: no webhook secret, no API key,
-- no read key. A connection keeps only what the creator supplied and what
-- routes a paid notice: provider, account id, hosted checkout URL and
-- verification state. Drop every stored provider credential.

DROP TABLE provider_secret;

-- Dropping the columns would drop this check too; name it so the intent is
-- explicit and the migration fails loudly if the constraint is already gone.
ALTER TABLE provider_connection
  DROP CONSTRAINT provider_connection_credentials_check;
ALTER TABLE provider_connection
  DROP COLUMN api_key_ciphertext,
  DROP COLUMN credentials_ciphertext;
