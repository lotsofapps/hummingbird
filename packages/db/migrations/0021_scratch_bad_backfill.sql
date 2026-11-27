-- FALSIFICATION ONLY. Reverted in the next commit: this proves the guard in
-- migrations-on-data.integration.test.ts fails when a migration mutates rows the
-- database refuses to have mutated.
UPDATE creator_connection SET created_at = created_at;
