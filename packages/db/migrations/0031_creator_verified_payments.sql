-- The platform no longer receives or verifies provider webhooks. The creator
-- verifies the provider's notice on its own side, converts it with the creator
-- SDK and sends a paid notice with its creator credentials. So no connection
-- stores a provider webhook secret, and the only provider secret that remains
-- is the optional catalog read key for listing prices.

DELETE FROM provider_secret
WHERE purpose IN ('notification', 'transaction_read');

ALTER TABLE provider_secret DROP CONSTRAINT provider_secret_purpose_check;
ALTER TABLE provider_secret ADD CONSTRAINT provider_secret_purpose_check
  CHECK (purpose IN ('catalog_read'));

-- Dropping the column also drops the old credentials check that names it.
ALTER TABLE provider_connection DROP COLUMN webhook_secret_ciphertext;

ALTER TABLE provider_connection
  ADD CONSTRAINT provider_connection_credentials_check
  CHECK (
    (api_key_ciphertext IS NULL AND credentials_ciphertext IS NULL)
    OR (
      provider = 'stripe'
      AND api_key_ciphertext IS NOT NULL
      AND credentials_ciphertext IS NULL
    )
    OR (provider = 'paddle' AND api_key_ciphertext IS NULL)
    OR (
      provider = 'paypal'
      AND credentials_ciphertext IS NOT NULL
      AND api_key_ciphertext IS NULL
    )
  );
