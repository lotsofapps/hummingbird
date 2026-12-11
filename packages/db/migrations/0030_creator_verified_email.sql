-- A creator account is keyed by the provider-verified email. One creator may
-- link several sign-in identities, and (issuer, subject) stays the identity
-- behind that account. Existing creators have no verified email yet; the
-- first verified sign-in binds one.
ALTER TABLE creator ADD COLUMN email_key text;
ALTER TABLE creator ADD COLUMN email_verified_at timestamptz;
CREATE UNIQUE INDEX creator_email_key_unique
  ON creator (email_key) WHERE email_key IS NOT NULL;

ALTER TABLE platform_user ADD COLUMN email_key text;
ALTER TABLE platform_user ADD COLUMN email_verified_at timestamptz;
CREATE INDEX platform_user_email_key_idx ON platform_user (email_key);

-- One creator now has many identities. An identity still belongs to at most
-- one creator, which the unique user_id keeps.
ALTER TABLE creator_user DROP CONSTRAINT creator_user_pkey;
ALTER TABLE creator_user ADD PRIMARY KEY (creator_id, user_id);
