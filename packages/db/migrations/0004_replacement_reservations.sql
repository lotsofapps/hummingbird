ALTER TABLE reservation_attempt
  ADD COLUMN kind text NOT NULL DEFAULT 'initial'
  CHECK (kind IN ('initial', 'replacement'));

CREATE UNIQUE INDEX reservation_attempt_one_replacement_idx
  ON reservation_attempt (creator_id, order_id)
  WHERE kind = 'replacement';

ALTER TABLE reservation_attempt
  ADD COLUMN confirmation_key text,
  ADD CONSTRAINT reservation_attempt_confirmation_key_check
    CHECK (kind <> 'replacement' OR confirmation_key IS NOT NULL);

ALTER TABLE commerce_order
  ADD COLUMN replacement_attempt_key text,
  ADD COLUMN replacement_confirmation_key text;
