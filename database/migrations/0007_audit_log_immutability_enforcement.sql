-- Phase 8: Security Hardening & Audit Immutability Enforcement Migration

-- 1. Immutability trigger function for audit logs and history ledgers
CREATE OR REPLACE FUNCTION prevent_table_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Table % is strictly append-only; % operation is prohibited by security policy.', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

-- 2. Enforce immutable triggers on audit_logs and certificate_status_history
DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_table_mutation();

DROP TRIGGER IF EXISTS trg_cert_history_immutable ON certificate_status_history;
CREATE TRIGGER trg_cert_history_immutable
  BEFORE UPDATE OR DELETE ON certificate_status_history
  FOR EACH ROW
  EXECUTE FUNCTION prevent_table_mutation();

DROP TRIGGER IF EXISTS trg_portfolio_tx_immutable ON demo_portfolio_transactions;
CREATE TRIGGER trg_portfolio_tx_immutable
  BEFORE UPDATE OR DELETE ON demo_portfolio_transactions
  FOR EACH ROW
  EXECUTE FUNCTION prevent_table_mutation();

-- 3. Revoke destructive privileges from non-owner connection roles
DO $$
BEGIN
  BEGIN
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_logs FROM ai_studio_app_user;
  EXCEPTION WHEN undefined_object THEN
    -- Role might not exist in sandbox fallback
  END;
  BEGIN
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE certificate_status_history FROM ai_studio_app_user;
  EXCEPTION WHEN undefined_object THEN
  END;
  BEGIN
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE demo_portfolio_transactions FROM ai_studio_app_user;
  EXCEPTION WHEN undefined_object THEN
  END;
END $$;
