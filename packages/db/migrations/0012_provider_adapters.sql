ALTER TABLE provider_connection
  DROP CONSTRAINT provider_connection_provider_check;

ALTER TABLE provider_connection
  ADD CONSTRAINT provider_connection_provider_check
  CHECK (provider IN ('stripe', 'paddle', 'paypal'));

ALTER TABLE provider_connection ADD COLUMN credentials_ciphertext text;

ALTER TABLE provider_connection ALTER COLUMN api_key_ciphertext DROP NOT NULL;
ALTER TABLE provider_connection ALTER COLUMN webhook_secret_ciphertext DROP NOT NULL;

ALTER TABLE provider_connection
  ADD CONSTRAINT provider_connection_credentials_check
  CHECK (
    (
      provider = 'stripe'
      AND api_key_ciphertext IS NOT NULL
      AND webhook_secret_ciphertext IS NOT NULL
      AND credentials_ciphertext IS NULL
    )
    OR (
      provider IN ('paddle', 'paypal')
      AND credentials_ciphertext IS NOT NULL
      AND api_key_ciphertext IS NULL
      AND webhook_secret_ciphertext IS NULL
    )
  );

ALTER TABLE operator_connection_audit
  DROP CONSTRAINT operator_connection_audit_connection_type_check;

ALTER TABLE operator_connection_audit
  ADD CONSTRAINT operator_connection_audit_connection_type_check
  CHECK (connection_type IN ('creator', 'stripe', 'paddle', 'paypal'));
