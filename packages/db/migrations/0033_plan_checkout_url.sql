-- A creator may host more than one checkout page, so a Plan version can name
-- its own page. The item's checkout handoff uses the Plan's URL when set, else
-- the provider connection's. Existing Plan versions keep no URL and fall back.
ALTER TABLE plan_version ADD COLUMN checkout_url text;
ALTER TABLE plan_version ADD CONSTRAINT plan_version_checkout_url_check
  CHECK (checkout_url IS NULL OR checkout_url LIKE 'https://%');
