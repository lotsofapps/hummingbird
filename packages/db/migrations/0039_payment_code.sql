-- The external payment reference the creator received elsewhere. It binds an
-- off-platform sale and its claim code to that payment without replacing the
-- idempotency key, so retries stay safe and the reference stays visible.
ALTER TABLE commerce_order
  ADD COLUMN payment_code text
    CHECK (payment_code IS NULL OR length(payment_code) > 0);
ALTER TABLE ticket
  ADD COLUMN payment_code text
    CHECK (payment_code IS NULL OR length(payment_code) > 0);
