-- Platform service-plan billing moves from Paddle to Waffo Pancake.
-- Existing plan, grace and pending state is kept. Stored Paddle ids remain in
-- the renamed column as historical data; Waffo subscriptions are identified by
-- their order id.
ALTER TABLE creator_service_plan
  RENAME COLUMN paddle_subscription_id TO waffo_order_id;

ALTER TABLE creator_service_plan
  DROP COLUMN paddle_customer_id;

ALTER TABLE creator_service_plan
  RENAME CONSTRAINT creator_service_plan_paddle_subscription_id_key
  TO creator_service_plan_waffo_order_id_key;

-- Waffo redelivers webhooks after newer events, so deduplicate on the
-- documented (eventType, eventId) pair rather than on a last-event timestamp.
CREATE TABLE creator_service_plan_webhook_event (
  event_type text NOT NULL,
  event_id text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_type, event_id)
);

-- Waffo subscriptions do not support quantities, so each Studio extra block is
-- its own add-on subscription. The plan's studio_extra_blocks value is the
-- count of these rows that are active, past due or canceling.
CREATE TABLE creator_service_plan_extra_block (
  order_id text PRIMARY KEY,
  creator_id uuid NOT NULL REFERENCES creator(id),
  status text NOT NULL CHECK (status IN ('active', 'past_due', 'canceling', 'canceled')),
  current_period_start timestamptz,
  current_period_end timestamptz,
  last_event_at timestamptz,
  last_event_id text,
  last_event_type text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX creator_service_plan_extra_block_creator_idx
  ON creator_service_plan_extra_block (creator_id, status);
