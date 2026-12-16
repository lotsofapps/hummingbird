-- Record what the provider actually charged when an order becomes paid.
-- The order snapshot keeps the expected price and currency; the paid
-- actuals may differ, for example after provider currency conversion.
ALTER TABLE commerce_order
  ADD COLUMN paid_amount_minor bigint,
  ADD COLUMN paid_currency text;

ALTER TABLE commerce_order
  ADD CONSTRAINT commerce_order_paid_actuals_check
  CHECK (
    (paid_amount_minor IS NULL AND paid_currency IS NULL)
    OR (
      paid_amount_minor IS NOT NULL AND paid_amount_minor > 0
      AND paid_currency IS NOT NULL AND paid_currency ~ '^[A-Z]{3}$'
    )
  );

-- Existing paid orders had only the snapshot; record it as their actuals.
UPDATE commerce_order
SET paid_amount_minor = (snapshot->>'priceMinor')::bigint,
    paid_currency = snapshot->>'currency'
WHERE payment_status = 'paid'
  AND paid_amount_minor IS NULL
  AND snapshot->>'priceMinor' ~ '^[0-9]+$'
  AND (snapshot->>'priceMinor')::bigint > 0
  AND snapshot->>'currency' ~ '^[A-Z]{3}$';
