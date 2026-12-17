-- ============================================================================
-- Migration: 0001_audit_immutability.sql
-- Must be executed as database table owner / SQL_ADMIN_USER (ai_studio_admin)
-- Enforces append-only audit_logs at both PostgreSQL privilege and trigger levels.
-- ============================================================================

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is strictly append-only; % is prohibited', TG_OP
    USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_log_mutation();

-- Replace/verify application role name (e.g., ai_studio_app_user)
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_logs FROM ai_studio_app_user;
