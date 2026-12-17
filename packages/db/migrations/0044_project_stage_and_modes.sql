-- Project stage, per-mode config, offer stage, and mode on orders, claims and
-- tickets. Existing project state live becomes stage published; archived stays
-- archived. environment is unchanged and is exposed as the project mode. A set
-- checkout_url becomes Provider checkout in the live config; a null one leaves
-- no payment path chosen (Direct sale is never auto-picked). Offer stage comes
-- from published_at. Existing orders, claims and tickets are live rows.

ALTER TABLE project
  ADD COLUMN stage text NOT NULL DEFAULT 'draft'
    CHECK (stage IN ('draft', 'published', 'archived')),
  ADD COLUMN config jsonb NOT NULL DEFAULT
    '{"sandbox":{"service_url":null,"payment_path":null,"checkout_url":null,"params":{}},"live":{"service_url":null,"payment_path":null,"checkout_url":null,"params":{}}}'::jsonb;

UPDATE project
SET stage = CASE state
  WHEN 'live' THEN 'published'
  WHEN 'archived' THEN 'archived'
END;

UPDATE project
SET config = jsonb_set(
  config,
  '{live}',
  jsonb_build_object(
    'service_url', NULL,
    'payment_path',
      CASE WHEN checkout_url IS NOT NULL THEN 'provider_checkout' ELSE NULL END,
    'checkout_url', checkout_url,
    'params', '{}'::jsonb
  )
);

ALTER TABLE project DROP CONSTRAINT project_checkout_url_check;
DROP INDEX project_live_order_idx;
ALTER TABLE project DROP COLUMN checkout_url;
ALTER TABLE project DROP COLUMN state;

CREATE INDEX project_live_order_idx
  ON project (creator_id, made_live_at, id)
  WHERE environment = 'live' AND stage <> 'archived';

ALTER TABLE sellable_item
  ADD COLUMN stage text NOT NULL DEFAULT 'draft'
    CHECK (stage IN ('draft', 'published', 'archived'));

UPDATE sellable_item
SET stage = CASE WHEN published_at IS NOT NULL THEN 'published' ELSE 'draft' END;

ALTER TABLE commerce_order
  ADD COLUMN mode text NOT NULL DEFAULT 'live'
    CHECK (mode IN ('sandbox', 'live'));

ALTER TABLE claim_code
  ADD COLUMN mode text NOT NULL DEFAULT 'live'
    CHECK (mode IN ('sandbox', 'live'));

ALTER TABLE ticket
  ADD COLUMN mode text NOT NULL DEFAULT 'live'
    CHECK (mode IN ('sandbox', 'live'));

ALTER TABLE commerce_order DROP CONSTRAINT commerce_order_source_check;
UPDATE commerce_order SET source = 'direct_sale' WHERE source = 'off_platform';
ALTER TABLE commerce_order ADD CONSTRAINT commerce_order_source_check
  CHECK (source IN ('platform_checkout', 'direct_sale'));
