-- A money-path step writes one run log line and one audit row. The run id goes
-- in both, so a line and its row can be joined. Existing rows keep NULL.
ALTER TABLE audit_log ADD COLUMN correlation_id text NULL;
