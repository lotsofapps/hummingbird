CREATE TABLE commerce_alert (
  creator_id uuid NOT NULL,
  order_id uuid NOT NULL,
  type text NOT NULL
    CHECK (type IN ('confirmation_pending', 'replacement_unavailable')),
  created_at timestamptz NOT NULL,
  next_attempt_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  delivered_at timestamptz,
  last_error text,
  PRIMARY KEY (creator_id, order_id, type),
  FOREIGN KEY (creator_id, order_id) REFERENCES commerce_order(creator_id, id)
);

CREATE INDEX commerce_alert_due_idx ON commerce_alert (next_attempt_at)
  WHERE delivered_at IS NULL;
