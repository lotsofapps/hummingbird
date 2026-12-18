-- A plan keeps immutable version terms, but its name can change and an
-- unreferenced plan can be removed. The name is updated on every version and
-- on plan_current, while every other plan_version column stays immutable.
-- Deleting a plan still has to pass the foreign keys from items, orders,
-- entitlements, provider price links and plan_current.

CREATE OR REPLACE FUNCTION reject_plan_version_mutation() RETURNS trigger AS $$
BEGIN
  IF (to_jsonb(NEW) - 'name') IS DISTINCT FROM (to_jsonb(OLD) - 'name') THEN
    RAISE EXCEPTION 'plan_version is immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER plan_version_no_update_or_delete ON plan_version;

CREATE TRIGGER plan_version_no_mutation_except_name
  BEFORE UPDATE ON plan_version
  FOR EACH ROW EXECUTE FUNCTION reject_plan_version_mutation();
