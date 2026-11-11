-- Support handle reissue is a state change, so it belongs in audit_log with
-- before and after handle state (ac-11). The dedicated table carried no
-- before/after values and nothing read it.
DROP TABLE support_recovery_audit;
DROP FUNCTION reject_support_recovery_audit_mutation();
