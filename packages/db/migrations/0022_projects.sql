-- A project is one AI service: a row-scoped boundary inside the creator tenant
-- (architecture choice-project). It owns creator endpoints, Plans/versions and
-- sellable items; orders, claims and entitlements copy their item's project so
-- a project-scoped read never depends on a join whose parent can move.
--
-- Existing resources are not left behind. One "Default" project is created per
-- creator that has any endpoint, Plan version or item, and every existing row
-- is assigned in this same transaction (cross-migrations). A creator with no
-- resources gets no project. plan_version is immutable by trigger, so the
-- backfill disables that trigger for its own transaction only.

CREATE TABLE project (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES creator(id),
  name text NOT NULL CHECK (length(name) > 0 AND length(name) <= 200),
  state text NOT NULL DEFAULT 'live' CHECK (state IN ('live', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, name),
  UNIQUE (creator_id, id)
);

ALTER TABLE creator_connection ADD COLUMN project_id uuid;
ALTER TABLE plan_version ADD COLUMN project_id uuid;
ALTER TABLE sellable_item ADD COLUMN project_id uuid;
ALTER TABLE commerce_order ADD COLUMN project_id uuid;
ALTER TABLE entitlement ADD COLUMN project_id uuid;
ALTER TABLE audit_log ADD COLUMN project_id uuid;

INSERT INTO project (creator_id, name)
SELECT resource.creator_id, 'Default'
FROM (
  SELECT creator_id FROM creator_connection
  UNION
  SELECT creator_id FROM plan_version
  UNION
  SELECT creator_id FROM sellable_item
) AS resource;

UPDATE creator_connection AS connection
SET project_id = project.id
FROM project
WHERE project.creator_id = connection.creator_id
  AND project.name = 'Default';

ALTER TABLE plan_version DISABLE TRIGGER plan_version_no_update_or_delete;
UPDATE plan_version AS version
SET project_id = project.id
FROM project
WHERE project.creator_id = version.creator_id
  AND project.name = 'Default';
ALTER TABLE plan_version ENABLE TRIGGER plan_version_no_update_or_delete;

UPDATE sellable_item AS item
SET project_id = project.id
FROM project
WHERE project.creator_id = item.creator_id
  AND project.name = 'Default';

UPDATE commerce_order AS order_row
SET project_id = item.project_id
FROM sellable_item AS item
WHERE item.creator_id = order_row.creator_id
  AND item.id = order_row.sellable_item_id;

UPDATE entitlement
SET project_id = order_row.project_id
FROM commerce_order AS order_row
WHERE order_row.creator_id = entitlement.creator_id
  AND order_row.id = entitlement.order_id;

ALTER TABLE creator_connection ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE plan_version ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE sellable_item ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE commerce_order ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE entitlement ALTER COLUMN project_id SET NOT NULL;

ALTER TABLE creator_connection
  ADD CONSTRAINT creator_connection_project_fk
  FOREIGN KEY (creator_id, project_id) REFERENCES project(creator_id, id);
ALTER TABLE plan_version
  ADD CONSTRAINT plan_version_project_fk
  FOREIGN KEY (creator_id, project_id) REFERENCES project(creator_id, id);
ALTER TABLE sellable_item
  ADD CONSTRAINT sellable_item_project_fk
  FOREIGN KEY (creator_id, project_id) REFERENCES project(creator_id, id);
ALTER TABLE commerce_order
  ADD CONSTRAINT commerce_order_project_fk
  FOREIGN KEY (creator_id, project_id) REFERENCES project(creator_id, id);
ALTER TABLE entitlement
  ADD CONSTRAINT entitlement_project_fk
  FOREIGN KEY (creator_id, project_id) REFERENCES project(creator_id, id);

-- A Plan name is unique inside its project, and a version made current is a
-- version of that project's Plan.
ALTER TABLE plan_version
  DROP CONSTRAINT plan_version_creator_id_name_version_key;
ALTER TABLE plan_version
  ADD CONSTRAINT plan_version_project_name_version_key
  UNIQUE (creator_id, project_id, name, version);
ALTER TABLE plan_version
  ADD CONSTRAINT plan_version_project_id_key
  UNIQUE (creator_id, project_id, id);

ALTER TABLE creator_connection
  ADD CONSTRAINT creator_connection_project_id_key
  UNIQUE (creator_id, project_id, id);

ALTER TABLE sellable_item
  ADD CONSTRAINT sellable_item_project_id_key
  UNIQUE (creator_id, project_id, id);

ALTER TABLE commerce_order
  ADD CONSTRAINT commerce_order_project_id_key
  UNIQUE (creator_id, project_id, id);

-- plan_current was keyed by (creator_id, name); the project makes the same name
-- legal in two projects.
ALTER TABLE plan_current ADD COLUMN project_id uuid;
UPDATE plan_current AS pointer
SET project_id = version.project_id
FROM plan_version AS version
WHERE version.creator_id = pointer.creator_id
  AND version.id = pointer.plan_version_id;
ALTER TABLE plan_current ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE plan_current DROP CONSTRAINT plan_current_pkey;
ALTER TABLE plan_current
  ADD CONSTRAINT plan_current_pkey PRIMARY KEY (creator_id, project_id, name);
ALTER TABLE plan_current
  ADD CONSTRAINT plan_current_project_fk
  FOREIGN KEY (creator_id, project_id) REFERENCES project(creator_id, id);
ALTER TABLE plan_current
  ADD CONSTRAINT plan_current_project_version_fk
  FOREIGN KEY (creator_id, project_id, plan_version_id)
  REFERENCES plan_version(creator_id, project_id, id);

-- Same-project links: an item may name only a Plan version and a creator
-- endpoint from its own project, and an order/entitlement keeps the project it
-- was copied from.
ALTER TABLE sellable_item
  ADD CONSTRAINT sellable_item_project_plan_fk
  FOREIGN KEY (creator_id, project_id, plan_version_id)
  REFERENCES plan_version(creator_id, project_id, id);
ALTER TABLE sellable_item
  ADD CONSTRAINT sellable_item_project_connection_fk
  FOREIGN KEY (creator_id, project_id, creator_connection_id)
  REFERENCES creator_connection(creator_id, project_id, id);
ALTER TABLE commerce_order
  ADD CONSTRAINT commerce_order_project_item_fk
  FOREIGN KEY (creator_id, project_id, sellable_item_id)
  REFERENCES sellable_item(creator_id, project_id, id);
ALTER TABLE entitlement
  ADD CONSTRAINT entitlement_project_order_fk
  FOREIGN KEY (creator_id, project_id, order_id)
  REFERENCES commerce_order(creator_id, project_id, id);

CREATE INDEX creator_connection_project_idx
  ON creator_connection (creator_id, project_id);
CREATE INDEX plan_version_project_idx ON plan_version (creator_id, project_id);
CREATE INDEX plan_current_project_idx ON plan_current (creator_id, project_id);
CREATE INDEX sellable_item_project_idx ON sellable_item (creator_id, project_id);
CREATE INDEX commerce_order_project_idx ON commerce_order (creator_id, project_id);
CREATE INDEX entitlement_project_idx ON entitlement (creator_id, project_id);
CREATE INDEX audit_log_project_idx ON audit_log (creator_id, project_id);

ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_entity_type_check
  CHECK (entity_type IN ('entitlement', 'budget_hold', 'order', 'claim',
    'checkout_session', 'reservation_attempt', 'provider_event', 'creator',
    'creator_key', 'plan_version', 'sellable_item', 'coupon',
    'coupon_redemption', 'provider_secret', 'project'));
