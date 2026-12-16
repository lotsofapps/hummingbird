-- A project lists the services it provides so an offer picks one instead of
-- typing its service URL again. An item still stores its own service_url
-- snapshot, so later edits or removal of a service never change existing offers.
CREATE TABLE project_service (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES creator(id),
  project_id uuid NOT NULL,
  name text NOT NULL CHECK (
    length(btrim(name)) > 0 AND length(btrim(name)) <= 200
  ),
  service_url text NOT NULL CHECK (
    service_url LIKE 'https://%'
    AND service_url !~ '^https://[^/?#]*@'
    AND position('#' in service_url) = 0
    AND length(service_url) <= 2000
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_service_project_name_key
    UNIQUE (creator_id, project_id, name),
  CONSTRAINT project_service_project_fk
    FOREIGN KEY (creator_id, project_id)
    REFERENCES project(creator_id, id) ON DELETE CASCADE
);

ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_entity_type_check
  CHECK (entity_type IN ('entitlement', 'budget_hold', 'order', 'claim',
    'checkout_session', 'reservation_attempt', 'provider_event', 'creator',
    'creator_key', 'plan_version', 'sellable_item', 'coupon',
    'coupon_redemption', 'provider_secret', 'project',
    'provider_price_link', 'payment_proof', 'paid_notice', 'offer_option',
    'project_service', 'ticket', 'integration_link'));
