-- ============================================================================
-- Migration: 0003_certificate_lifecycle.sql
-- Phase 3 Official Halal Certificate Registry, Verification & Lifecycle Schema
-- ============================================================================

ALTER TABLE halal_certificates
  ADD COLUMN IF NOT EXISTS certificate_title VARCHAR(200) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS certificate_version SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS methodology_version VARCHAR(64) NOT NULL DEFAULT 'AAOIFI-2026.1',
  ADD COLUMN IF NOT EXISTS project_website VARCHAR(300) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS project_description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS country_of_incorporation VARCHAR(100) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS contact_info VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS token_type VARCHAR(48) NOT NULL DEFAULT 'TOKEN',
  ADD COLUMN IF NOT EXISTS decimals SMALLINT DEFAULT 18,
  ADD COLUMN IF NOT EXISTS conditions_restrictions TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS verification_method VARCHAR(64) NOT NULL DEFAULT 'MANUAL_ISSUER_RECORD_CHECK',
  ADD COLUMN IF NOT EXISTS supporting_evidence_ref TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS internal_review_notes TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS certificate_source_ref VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS effective_date TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_verification_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suspension_reason TEXT,
  ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS withdrawal_reason TEXT,
  ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS renewal_prior_cert_id UUID,
  ADD COLUMN IF NOT EXISTS renewal_notes TEXT,
  ADD COLUMN IF NOT EXISTS last_updated_by_user_id UUID REFERENCES users(id);

ALTER TABLE certificate_status_history
  ADD COLUMN IF NOT EXISTS action_name VARCHAR(48) NOT NULL DEFAULT 'STATUS_TRANSITION',
  ADD COLUMN IF NOT EXISTS metadata_json JSONB;

CREATE INDEX IF NOT EXISTS idx_halal_cert_status ON halal_certificates(cert_status);
CREATE INDEX IF NOT EXISTS idx_halal_cert_network_contract ON halal_certificates(blockchain_network, contract_address);
