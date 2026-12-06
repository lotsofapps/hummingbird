-- Replace the encrypted copy of the ticket token with a token derived from a
-- persisted nonce. The spec permits a ticket token stored hashed or derived
-- from a persisted nonce, never a recoverable copy.
--
-- A ticket minted under the encrypted-copy scheme cannot be re-derived, so any
-- active one is expired and its token hash purged here; the link was minted
-- before this migration and is only valid on a pre-release environment.

DROP TRIGGER ticket_state_only ON ticket;
DROP FUNCTION reject_ticket_mutation();

ALTER TABLE ticket ADD COLUMN token_nonce text;

-- Drop the encrypted copy and the check that guards it before the expiry
-- UPDATE runs. An active ticket carries a non-null ciphertext, so expiring it
-- while the check still exists would abort the migration.
ALTER TABLE ticket DROP COLUMN token_ciphertext;

UPDATE ticket
SET state = 'expired', token_hash = NULL
WHERE state = 'active';

ALTER TABLE ticket ADD CONSTRAINT ticket_token_nonce_check
  CHECK (token_nonce IS NULL OR token_nonce ~ '^[A-Za-z0-9_-]{32,128}$');
ALTER TABLE ticket ADD CONSTRAINT ticket_token_nonce_state
  CHECK ((state = 'active') = (token_nonce IS NOT NULL));

-- A ticket is a financial record. Only the one-time state and the token that
-- dies with it may change; the attestation and the reservation stay put.
CREATE FUNCTION reject_ticket_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (to_jsonb(NEW) - 'state' - 'spend_kind' - 'spent_at'
          - 'token_hash' - 'token_nonce')
       = (to_jsonb(OLD) - 'state' - 'spend_kind' - 'spent_at'
          - 'token_hash' - 'token_nonce') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'ticket row is immutable except for its one-time state';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ticket_state_only
  BEFORE UPDATE OR DELETE ON ticket
  FOR EACH ROW EXECUTE FUNCTION reject_ticket_mutation();
