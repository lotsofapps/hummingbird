-- Unpaid checkout orders close after a 30-minute payment window. The order
-- keeps payment_status = 'pending' and moves fulfillment_status to 'expired'.
ALTER TABLE commerce_order
  DROP CONSTRAINT commerce_order_fulfillment_status_check;

ALTER TABLE commerce_order
  ADD CONSTRAINT commerce_order_fulfillment_status_check
  CHECK (fulfillment_status IN (
    'awaiting_reservation',
    'awaiting_payment',
    'pending_confirmation',
    'fulfilled',
    'resolution_required',
    'expired'
  ));

ALTER TABLE commerce_order ADD COLUMN payment_due_at timestamptz;

-- Existing platform checkouts get the same 30-minute window measured from
-- their creation time, so unpaid rows close on the first sweep.
UPDATE commerce_order
SET payment_due_at = created_at + interval '30 minutes'
WHERE source = 'platform_checkout' AND payment_due_at IS NULL;

CREATE INDEX commerce_order_payment_due_idx
  ON commerce_order (payment_due_at)
  WHERE payment_status = 'pending' AND fulfillment_status = 'awaiting_payment';
