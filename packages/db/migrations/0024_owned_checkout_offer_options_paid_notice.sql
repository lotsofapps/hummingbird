-- Creator-owned checkout for every provider, per-project offer options, and
-- the creator's paid notice. A filled checkout page is the handoff for every
-- provider, so no platform write key exists to store.

-- A provider connection starts pending: the first matching paid notice (or a
-- signed provider callback) makes it verified. A creator may retire a row, but
-- the row itself is a record and is never deleted.
ALTER TABLE provider_connection
  ADD COLUMN retired_at timestamptz,
  ALTER COLUMN verification_state SET DEFAULT 'pending';

-- A rotation keeps the same provider account: the old row is retired and the
-- replacement becomes the one active row, so identity is no longer unique by
-- itself. The partial index below is the live-row rule.
ALTER TABLE provider_connection
  DROP CONSTRAINT provider_connection_creator_id_provider_provider_account_id_key;

-- Keep one active row per provider. Older rows are retired rather than lost.
UPDATE provider_connection AS older
SET retired_at = now()
WHERE older.retired_at IS NULL
  AND EXISTS (
    SELECT 1 FROM provider_connection AS newer
    WHERE newer.creator_id = older.creator_id
      AND newer.provider = older.provider
      AND (newer.created_at, newer.id) > (older.created_at, older.id)
  );

CREATE UNIQUE INDEX provider_connection_one_active
  ON provider_connection (creator_id, provider)
  WHERE retired_at IS NULL;

-- Every provider may now be creator-owned: no write credential, an HTTPS
-- checkout page, and a notification secret held in provider_secret. The legacy
-- credential shapes stay valid for rows provisioned before this change.
ALTER TABLE provider_connection
  DROP CONSTRAINT provider_connection_credentials_check;
ALTER TABLE provider_connection
  ADD CONSTRAINT provider_connection_credentials_check
  CHECK (
    (
      api_key_ciphertext IS NULL
      AND credentials_ciphertext IS NULL
      AND checkout_url IS NOT NULL
    )
    OR (
      provider = 'stripe'
      AND api_key_ciphertext IS NOT NULL
      AND webhook_secret_ciphertext IS NOT NULL
      AND credentials_ciphertext IS NULL
    )
    OR (
      provider = 'paddle'
      AND api_key_ciphertext IS NULL
      AND webhook_secret_ciphertext IS NULL
    )
    OR (
      provider = 'paypal'
      AND credentials_ciphertext IS NOT NULL
      AND api_key_ciphertext IS NULL
      AND webhook_secret_ciphertext IS NULL
    )
  );

-- Retirement is a fact that moves, like verification; nothing else may change.
CREATE OR REPLACE FUNCTION reject_provider_connection_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (to_jsonb(NEW) - 'verification_state' - 'verified_at' - 'retired_at')
       = (to_jsonb(OLD) - 'verification_state' - 'verified_at' - 'retired_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'provider_connection is immutable';
END;
$$ LANGUAGE plpgsql;

-- Offer options are the short lists the plan editor draws. One set per
-- project, seeded from the platform template so a new project is never empty.
CREATE TABLE offer_option (
  creator_id uuid NOT NULL,
  project_id uuid NOT NULL,
  currencies text[] NOT NULL CHECK (cardinality(currencies) > 0),
  quota_units text[] NOT NULL CHECK (cardinality(quota_units) > 0),
  validity_presets bigint[] NOT NULL CHECK (cardinality(validity_presets) > 0),
  operation_names text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id),
  FOREIGN KEY (creator_id, project_id)
    REFERENCES project(creator_id, id) ON DELETE CASCADE
);

INSERT INTO offer_option
  (creator_id, project_id, currencies, quota_units, validity_presets, operation_names)
SELECT creator_id, id,
       ARRAY['USD', 'EUR', 'GBP'],
       ARRAY['credits', 'requests', 'tokens', 'minutes'],
       ARRAY[2592000, 7776000, 31536000],
       ARRAY['generate', 'analyze', 'render']
FROM project
ON CONFLICT (project_id) DO NOTHING;

-- The creator's own word that a checkout finished. The key hash proves the
-- notice names this order; the amount and currency must match the order.
CREATE TABLE paid_notice (
  id bigserial PRIMARY KEY,
  creator_id uuid NOT NULL,
  order_id uuid NOT NULL,
  actor_id text NOT NULL CHECK (length(actor_id) > 0),
  source text NOT NULL CHECK (source IN ('service', 'dashboard')),
  received_at timestamptz NOT NULL,
  UNIQUE (creator_id, order_id),
  FOREIGN KEY (creator_id, order_id)
    REFERENCES commerce_order(creator_id, id)
);

ALTER TABLE commerce_order
  ADD COLUMN paid_notice_actor_id text,
  ADD COLUMN paid_notice_at timestamptz;

ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_entity_type_check
  CHECK (entity_type IN ('entitlement', 'budget_hold', 'order', 'claim',
    'checkout_session', 'reservation_attempt', 'provider_event', 'creator',
    'creator_key', 'plan_version', 'sellable_item', 'coupon',
    'coupon_redemption', 'provider_secret', 'project',
    'provider_price_link', 'payment_proof', 'paid_notice', 'offer_option'));
