-- Durable state for a mint in progress. A mint claims its idempotency key in a
-- short transaction, releases that connection, reserves at the creator, then
-- writes the order and ticket in one transaction that also deletes the claim.
-- A concurrent repeat sees the claim, waits for the ticket, and never issues a
-- second reservation. The expiry lets a crash-bound claim be taken over.
CREATE TABLE ticket_mint (
  creator_id uuid NOT NULL REFERENCES creator (id) ON DELETE CASCADE,
  idempotency_key_hash text NOT NULL
    CHECK (idempotency_key_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (creator_id, idempotency_key_hash)
);
