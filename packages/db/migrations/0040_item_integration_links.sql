-- Item-scoped integration links. An outside system calls the link for one
-- item only and never receives a creator server key. The token is a bearer
-- secret: only its SHA-256 hash is kept, and revocation is permanent.
CREATE TABLE item_integration_link (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL,
  project_id uuid NOT NULL,
  sellable_item_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE
    CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (revoked_at IS NULL OR revoked_at >= created_at),
  FOREIGN KEY (creator_id, project_id) REFERENCES project(creator_id, id),
  FOREIGN KEY (creator_id, sellable_item_id)
    REFERENCES sellable_item(creator_id, id)
);

CREATE INDEX item_integration_link_item_idx
  ON item_integration_link
    (creator_id, project_id, sellable_item_id, created_at DESC);

ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_entity_type_check
  CHECK (entity_type IN ('entitlement', 'budget_hold', 'order', 'claim',
    'checkout_session', 'reservation_attempt', 'provider_event', 'creator',
    'creator_key', 'plan_version', 'sellable_item', 'coupon',
    'coupon_redemption', 'provider_secret', 'project',
    'provider_price_link', 'payment_proof', 'paid_notice', 'offer_option',
    'project_service', 'ticket', 'integration_link'));
