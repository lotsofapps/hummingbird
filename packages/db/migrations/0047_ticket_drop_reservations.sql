-- Direct sale tickets no longer reserve a creator unit when minted or redeemed.
-- Existing ticket rows keep their other columns; the reservation columns and
-- the check that required one are dropped.
ALTER TABLE ticket
  DROP COLUMN reservation_id,
  DROP COLUMN reservation_expires_at;
