ALTER TABLE commerce_order ADD COLUMN recovery_email_ciphertext text;
ALTER TABLE commerce_order ADD COLUMN recovery_email_hash text;
ALTER TABLE commerce_order ADD COLUMN recovery_email_delete_at timestamptz;

ALTER TABLE commerce_order ADD CONSTRAINT commerce_order_recovery_email_check
  CHECK (
    (recovery_email_ciphertext IS NULL) =
    (recovery_email_hash IS NULL AND recovery_email_delete_at IS NULL)
  );
ALTER TABLE commerce_order ADD CONSTRAINT commerce_order_recovery_email_hash_check
  CHECK (
    recovery_email_hash IS NULL OR recovery_email_hash ~ '^[0-9a-f]{64}$'
  );

CREATE INDEX commerce_order_recovery_email_idx
  ON commerce_order (recovery_email_hash)
  WHERE recovery_email_hash IS NOT NULL;

CREATE TABLE recovery_challenge (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_hash text NOT NULL CHECK (email_hash ~ '^[0-9a-f]{64}$'),
  code_hash text NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  client_hash text NOT NULL CHECK (client_hash ~ '^[0-9a-f]{64}$'),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL
);

CREATE INDEX recovery_challenge_email_idx
  ON recovery_challenge (email_hash, created_at DESC);

CREATE TABLE recovery_session (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  email_hash text NOT NULL CHECK (email_hash ~ '^[0-9a-f]{64}$'),
  order_ids uuid[] NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE TABLE recovery_attempt (
  id bigserial PRIMARY KEY,
  client_hash text NOT NULL CHECK (client_hash ~ '^[0-9a-f]{64}$'),
  email_hash text NOT NULL CHECK (email_hash ~ '^[0-9a-f]{64}$'),
  kind text NOT NULL CHECK (kind IN ('request', 'verify')),
  outcome text NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE INDEX recovery_attempt_email_idx
  ON recovery_attempt (email_hash, kind, created_at);
CREATE INDEX recovery_attempt_client_idx
  ON recovery_attempt (client_hash, kind, created_at);
