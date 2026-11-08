ALTER TABLE entitlement ADD COLUMN order_id uuid;
ALTER TABLE entitlement ADD COLUMN plan_version_id uuid;
ALTER TABLE entitlement ADD COLUMN access_secret_hash text;
ALTER TABLE entitlement ADD COLUMN created_at timestamptz;

ALTER TABLE entitlement ADD CONSTRAINT entitlement_access_secret_hash_check
  CHECK (access_secret_hash IS NULL OR access_secret_hash ~ '^[0-9a-f]{64}$');

ALTER TABLE entitlement ADD CONSTRAINT entitlement_order_fk
  FOREIGN KEY (creator_id, order_id) REFERENCES commerce_order(creator_id, id);
ALTER TABLE entitlement ADD CONSTRAINT entitlement_plan_version_fk
  FOREIGN KEY (creator_id, plan_version_id) REFERENCES plan_version(creator_id, id);

CREATE UNIQUE INDEX entitlement_order_unique
  ON entitlement (creator_id, order_id)
  WHERE order_id IS NOT NULL;

CREATE TABLE claim_attempt (
  id bigserial PRIMARY KEY,
  creator_id uuid REFERENCES creator(id),
  code_hash text NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  client_hash text CHECK (client_hash IS NULL OR client_hash ~ '^[0-9a-f]{64}$'),
  outcome text NOT NULL CHECK (outcome IN ('success', 'invalid', 'redeemed', 'locked')),
  attempted_at timestamptz NOT NULL
);

CREATE INDEX claim_attempt_code_idx ON claim_attempt (code_hash, attempted_at);
CREATE INDEX claim_attempt_client_idx ON claim_attempt (client_hash, attempted_at);
CREATE INDEX claim_attempt_creator_idx ON claim_attempt (creator_id, attempted_at);
