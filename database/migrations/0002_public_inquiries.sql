-- ============================================================================
-- Migration: 0002_public_inquiries.sql
-- Phase 2 Public Website Lead Capture & Administrative Inquiry Review Tables
-- ============================================================================

CREATE TABLE IF NOT EXISTS general_inquiries (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category                VARCHAR(48) NOT NULL
                            CHECK (category IN ('GENERAL', 'PROJECT_LISTING', 'INSTITUTIONAL_PARTNERSHIP', 'LIQUIDITY_TECH', 'MEDIA_OTHER')),
    full_name               VARCHAR(160) NOT NULL,
    business_email          VARCHAR(255) NOT NULL,
    organization_name       VARCHAR(160) NOT NULL DEFAULT '',
    country                 VARCHAR(100) NOT NULL,
    subject                 VARCHAR(200) NOT NULL,
    message                 TEXT NOT NULL,
    privacy_consent         BOOLEAN NOT NULL CHECK (privacy_consent = TRUE),
    locale                  VARCHAR(5) NOT NULL DEFAULT 'en',
    review_status           VARCHAR(32) NOT NULL DEFAULT 'SUBMITTED'
                            CHECK (review_status IN ('SUBMITTED', 'UNDER_REVIEW', 'RESPONDED', 'ARCHIVED')),
    reviewed_by_user_id     UUID REFERENCES users(id),
    review_notes            TEXT,
    reviewed_at             TIMESTAMPTZ,
    request_correlation_id  UUID NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_interest_inquiries (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_legal_name          VARCHAR(200) NOT NULL,
    project_website             VARCHAR(300) NOT NULL,
    contact_person_name         VARCHAR(160) NOT NULL,
    business_email              VARCHAR(255) NOT NULL,
    country_of_incorporation    VARCHAR(100) NOT NULL,
    project_description         TEXT NOT NULL,
    token_name                  VARCHAR(120) NOT NULL,
    token_symbol                VARCHAR(24) NOT NULL,
    blockchain_network          VARCHAR(80) NOT NULL,
    token_contract_address      VARCHAR(160) NOT NULL,
    halal_certificate_status    VARCHAR(48) NOT NULL
                                CHECK (halal_certificate_status IN ('CERTIFIED_ACTIVE', 'APPLICATION_IN_PROGRESS', 'NOT_YET_APPLIED', 'EXPIRED_OR_PENDING_RENEWAL')),
    certificate_id              VARCHAR(80) NOT NULL DEFAULT '',
    additional_information      TEXT NOT NULL DEFAULT '',
    privacy_consent             BOOLEAN NOT NULL CHECK (privacy_consent = TRUE),
    locale                      VARCHAR(5) NOT NULL DEFAULT 'en',
    review_status               VARCHAR(32) NOT NULL DEFAULT 'SUBMITTED'
                                CHECK (review_status IN ('SUBMITTED', 'UNDER_REVIEW', 'RESPONDED', 'ARCHIVED')),
    reviewed_by_user_id         UUID REFERENCES users(id),
    review_notes                TEXT,
    reviewed_at                 TIMESTAMPTZ,
    request_correlation_id      UUID NOT NULL,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS institutional_partnership_inquiries (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_name       VARCHAR(200) NOT NULL,
    contact_name            VARCHAR(160) NOT NULL,
    business_email          VARCHAR(255) NOT NULL,
    country                 VARCHAR(100) NOT NULL,
    organization_type       VARCHAR(64) NOT NULL
                            CHECK (organization_type IN ('LIQUIDITY_PROVIDER', 'CUSTODY_INFRASTRUCTURE', 'FINANCIAL_INSTITUTION', 'TECHNOLOGY_VENDOR', 'RESEARCH_EDUCATION', 'OTHER')),
    partnership_interest    VARCHAR(80) NOT NULL
                            CHECK (partnership_interest IN ('LIQUIDITY_PARTNERSHIP', 'INFRASTRUCTURE_TECHNOLOGY', 'INSTITUTIONAL_ONBOARDING', 'ECOSYSTEM_RESEARCH', 'OTHER')),
    message                 TEXT NOT NULL,
    privacy_consent         BOOLEAN NOT NULL CHECK (privacy_consent = TRUE),
    locale                  VARCHAR(5) NOT NULL DEFAULT 'en',
    review_status           VARCHAR(32) NOT NULL DEFAULT 'SUBMITTED'
                            CHECK (review_status IN ('SUBMITTED', 'UNDER_REVIEW', 'RESPONDED', 'ARCHIVED')),
    reviewed_by_user_id     UUID REFERENCES users(id),
    review_notes            TEXT,
    reviewed_at             TIMESTAMPTZ,
    request_correlation_id  UUID NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_general_inquiries_status_created ON general_inquiries(review_status, created_at);
CREATE INDEX IF NOT EXISTS idx_project_interest_status_created ON project_interest_inquiries(review_status, created_at);
CREATE INDEX IF NOT EXISTS idx_institutional_inquiries_status_created ON institutional_partnership_inquiries(review_status, created_at);
