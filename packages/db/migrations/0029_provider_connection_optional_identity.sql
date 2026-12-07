-- A creator-owned connection may start empty. The provider account id, the
-- hosted checkout URL and the notification secret are all optional, so a
-- creator can attach the provider first and fill them in later. An empty
-- connection still sells: checkout hands the buyer to the platform purchase
-- page and the creator's paid notice confirms payment.

ALTER TABLE provider_connection
  ALTER COLUMN provider_account_id DROP NOT NULL;

-- Every creator-owned row may exist without credentials and without a
-- checkout URL. Legacy credential shapes stay valid for rows provisioned
-- before the creator-owned checkout path.
ALTER TABLE provider_connection
  DROP CONSTRAINT provider_connection_credentials_check;
ALTER TABLE provider_connection
  ADD CONSTRAINT provider_connection_credentials_check
  CHECK (
    (
      api_key_ciphertext IS NULL
      AND webhook_secret_ciphertext IS NULL
      AND credentials_ciphertext IS NULL
    )
    OR (
      provider = 'stripe'
      AND api_key_ciphertext IS NOT NULL
      AND webhook_secret_ciphertext IS NOT NULL
      AND credentials_ciphertext IS NULL
    )
    OR (
      provider = 'paddle'
      AND api_key_ciphertext IS NULL
      AND webhook_secret_ciphertext IS NULL
    )
    OR (
      provider = 'paypal'
      AND credentials_ciphertext IS NOT NULL
      AND api_key_ciphertext IS NULL
      AND webhook_secret_ciphertext IS NULL
    )
  );
