ALTER TABLE commerce_alert DROP CONSTRAINT commerce_alert_type_check;
ALTER TABLE commerce_alert ADD CONSTRAINT commerce_alert_type_check
  CHECK (type IN ('confirmation_pending', 'replacement_unavailable', 'resolution_required'));
