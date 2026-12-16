-- Account-bound service plan and project environments.
ALTER TABLE project
  ADD COLUMN environment text NOT NULL DEFAULT 'sandbox'
    CHECK (environment IN ('sandbox', 'live')),
  ADD COLUMN made_live_at timestamptz;

-- Projects that exist at launch stay live under the launch grace.
UPDATE project SET environment = 'live', made_live_at = created_at;
CREATE INDEX project_live_order_idx
  ON project (creator_id, made_live_at, id)
  WHERE environment = 'live' AND state = 'live';

CREATE TABLE creator_service_plan (
  creator_id uuid PRIMARY KEY REFERENCES creator(id),
  paddle_subscription_id text UNIQUE,
  paddle_customer_id text UNIQUE,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'past_due', 'restricted', 'canceled')),
  paid_live_slots integer NOT NULL DEFAULT 0 CHECK (paid_live_slots >= 0),
  pending_live_slots integer CHECK (pending_live_slots > 0),
  current_period_end timestamptz,
  grace_ends_at timestamptz,
  last_event_at timestamptz,
  last_event_id text,
  launch_grace_ends_at timestamptz,
  launch_grace_notified_at timestamptz,
  launch_grace_closed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Existing live projects keep serving for the launch grace to buy slots.
INSERT INTO creator_service_plan (creator_id, launch_grace_ends_at)
SELECT DISTINCT creator_id, now() + (
  current_setting('hummingbird.launch_grace_ms')::double precision
  * interval '1 millisecond'
)
FROM project
WHERE environment = 'live'
ON CONFLICT (creator_id) DO NOTHING;

ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_entity_type_check
  CHECK (entity_type IN ('entitlement', 'budget_hold', 'order', 'claim',
    'checkout_session', 'reservation_attempt', 'provider_event', 'creator',
    'creator_key', 'plan_version', 'sellable_item', 'coupon',
    'coupon_redemption', 'provider_secret', 'project',
    'provider_price_link', 'payment_proof', 'paid_notice', 'offer_option',
    'project_service', 'ticket', 'integration_link', 'service_plan'));
