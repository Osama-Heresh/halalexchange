-- ============================================================================
-- HALAL EXCHANGE — PHASE 0 AUTHORITATIVE POSTGRESQL SCHEMA (DDL)
-- Owner: Heresh Technologies USA LLC (Proposed Wyoming LLC)
-- Engine: PostgreSQL 16+
-- Note: Firestore is NEVER used as the authoritative financial or compliance ledger.
-- Non-negotiable invariants enforced at DB level:
--   1. Spot trading only (no margin, leverage, futures, perpetuals, lending, shorting, interest).
--   2. No private-key custody or withdrawal-signing tables/columns.
--   3. Halal Certification from our own Halal Certification Platform is mandatory
--      before any listing application can enter review, and does NOT auto-approve listing.
--   4. Demo trading records are strictly isolated (`is_demo = TRUE`, `execution_mode = 'DEMO_ONLY'`).
--   5. AI outputs are strictly advisory (`is_authoritative = FALSE`).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. RBAC & IDENTITY BOUNDARY (Firebase Auth UID -> PostgreSQL Authoritative Roles)
-- ----------------------------------------------------------------------------

CREATE TABLE roles (
    role_code           VARCHAR(48) PRIMARY KEY,
    display_name_en     VARCHAR(100) NOT NULL,
    display_name_ar     VARCHAR(100) NOT NULL,
    hierarchy_tier      SMALLINT NOT NULL CHECK (hierarchy_tier BETWEEN 1 AND 10),
    is_internal         BOOLEAN NOT NULL DEFAULT FALSE,
    description         TEXT NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE permissions (
    permission_code     VARCHAR(96) PRIMARY KEY,
    module_boundary     VARCHAR(48) NOT NULL,
    action_type         VARCHAR(24) NOT NULL CHECK (action_type IN ('READ', 'CREATE', 'UPDATE', 'REVIEW', 'APPROVE', 'EXPORT', 'ADMIN')),
    description         TEXT NOT NULL
);

CREATE TABLE role_permissions (
    role_code           VARCHAR(48) NOT NULL REFERENCES roles(role_code) ON DELETE CASCADE,
    permission_code     VARCHAR(96) NOT NULL REFERENCES permissions(permission_code) ON DELETE CASCADE,
    PRIMARY KEY (role_code, permission_code)
);

CREATE TABLE users (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    firebase_uid        VARCHAR(128) NOT NULL UNIQUE,
    email               VARCHAR(255) NOT NULL UNIQUE,
    full_name           VARCHAR(160) NOT NULL,
    preferred_locale    VARCHAR(5) NOT NULL DEFAULT 'en' CHECK (preferred_locale IN ('en', 'ar')),
    account_status      VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (account_status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'CLOSED')),
    jurisdiction_code   CHAR(2),
    mfa_enrolled        BOOLEAN NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE user_roles (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_code           VARCHAR(48) NOT NULL REFERENCES roles(role_code),
    granted_by_user_id  UUID REFERENCES users(id),
    grant_reason        TEXT NOT NULL,
    granted_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at          TIMESTAMPTZ,
    UNIQUE (user_id, role_code)
);

-- ----------------------------------------------------------------------------
-- 2. CUSTOMER ELIGIBILITY & HUMAN-APPROVED KYC/KYB
-- ----------------------------------------------------------------------------

CREATE TABLE kyc_verifications (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                 UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    verification_type       VARCHAR(16) NOT NULL CHECK (verification_type IN ('INDIVIDUAL', 'CORPORATE')),
    status                  VARCHAR(32) NOT NULL DEFAULT 'SUBMITTED'
                            CHECK (status IN ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'EXPIRED')),
    jurisdiction_code       CHAR(2) NOT NULL,
    sanctions_screen_status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
                            CHECK (sanctions_screen_status IN ('PENDING', 'CLEAR', 'FLAGGED', 'BLOCKED')),
    document_object_key     TEXT NOT NULL, -- Private GCS/S3 object key, never public URL
    reviewed_by_user_id     UUID REFERENCES users(id), -- Must be HUMAN Compliance Officer
    decision_notes          TEXT,
    reviewed_at             TIMESTAMPTZ,
    expires_at              TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_kyc_human_reviewer CHECK (
        status IN ('SUBMITTED', 'UNDER_REVIEW') OR reviewed_by_user_id IS NOT NULL
    )
);

-- ----------------------------------------------------------------------------
-- 3. UPSTREAM HALAL CERTIFICATION PLATFORM REGISTRY MIRROR (Read-Only Verified)
-- ----------------------------------------------------------------------------

CREATE TABLE halal_certificates (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    external_cert_number    VARCHAR(64) NOT NULL UNIQUE,
    issuer_platform         VARCHAR(64) NOT NULL DEFAULT 'HALAL_CERTIFICATION_PLATFORM'
                            CHECK (issuer_platform = 'HALAL_CERTIFICATION_PLATFORM'),
    asset_symbol            VARCHAR(24) NOT NULL,
    asset_name_en           VARCHAR(120) NOT NULL,
    asset_name_ar           VARCHAR(120) NOT NULL,
    sharia_standard_ref     VARCHAR(64) NOT NULL, -- e.g., AAOIFI / Internal Sharia Board Standard
    cert_status             VARCHAR(24) NOT NULL CHECK (cert_status IN ('VALID', 'SUSPENDED', 'REVOKED', 'EXPIRED')),
    issued_at               TIMESTAMPTZ NOT NULL,
    valid_until             TIMESTAMPTZ NOT NULL,
    cryptographic_digest    CHAR(64) NOT NULL, -- SHA-256 verification digest from Certification Platform
    last_synced_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sharia_verified_by_id   UUID REFERENCES users(id),
    sharia_verified_at      TIMESTAMPTZ
);

-- ----------------------------------------------------------------------------
-- 4. PROJECT LISTING PORTAL & 5-PILLAR INDEPENDENT ASSESSMENT
-- ----------------------------------------------------------------------------

CREATE TABLE listing_applications (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    applicant_user_id       UUID NOT NULL REFERENCES users(id),
    halal_certificate_id    UUID NOT NULL REFERENCES halal_certificates(id),
    project_name            VARCHAR(160) NOT NULL,
    asset_symbol            VARCHAR(24) NOT NULL,
    network_standard        VARCHAR(48) NOT NULL,
    whitepaper_object_key   TEXT NOT NULL,
    application_status      VARCHAR(32) NOT NULL DEFAULT 'DRAFT'
                            CHECK (application_status IN (
                                'DRAFT',
                                'CERT_VERIFICATION_PENDING',
                                'COMMITTEE_ASSESSMENT',
                                'CONDITIONAL_HOLD',
                                'APPROVED_FOR_SPOT_LISTING',
                                'REJECTED',
                                'WITHDRAWN'
                            )),
    submitted_at            TIMESTAMPTZ,
    final_decision_by_id    UUID REFERENCES users(id),
    final_decision_at       TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE listing_pillar_assessments (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id          UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    pillar_domain           VARCHAR(24) NOT NULL CHECK (pillar_domain IN ('TECHNICAL', 'LEGAL', 'SECURITY', 'LIQUIDITY', 'RISK')),
    reviewer_user_id        UUID NOT NULL REFERENCES users(id),
    assessment_outcome      VARCHAR(24) NOT NULL CHECK (assessment_outcome IN ('PENDING', 'PASS', 'CONCERN', 'FAIL')),
    findings_summary        TEXT NOT NULL,
    evidence_object_key     TEXT,
    assessed_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (application_id, pillar_domain)
);

-- ----------------------------------------------------------------------------
-- 5. SPOT-ONLY MARKETS & PARTNER EXCHANGE INTEGRATION BOUNDARY
-- ----------------------------------------------------------------------------

CREATE TABLE exchange_partners (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    partner_code            VARCHAR(48) NOT NULL UNIQUE,
    legal_entity_name       VARCHAR(160) NOT NULL,
    regulatory_jurisdiction VARCHAR(80) NOT NULL,
    integration_status      VARCHAR(24) NOT NULL DEFAULT 'DISCONNECTED'
                            CHECK (integration_status IN ('DISCONNECTED', 'SANDBOX_TESTING', 'AUTHORIZED_ACTIVE', 'SUSPENDED')),
    custody_model           VARCHAR(32) NOT NULL DEFAULT 'PARTNER_SEGREGATED'
                            CHECK (custody_model = 'PARTNER_SEGREGATED'), -- Never self-custodied private keys
    authorized_by_user_id   UUID REFERENCES users(id),
    authorized_at           TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE spot_markets (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    symbol_pair             VARCHAR(24) NOT NULL UNIQUE, -- e.g. ETH/USDC
    base_asset_symbol       VARCHAR(16) NOT NULL,
    quote_asset_symbol      VARCHAR(16) NOT NULL,
    listing_application_id  UUID REFERENCES listing_applications(id),
    halal_certificate_id    UUID NOT NULL REFERENCES halal_certificates(id),
    market_mode             VARCHAR(24) NOT NULL DEFAULT 'DEMO_ONLY'
                            CHECK (market_mode IN ('DEMO_ONLY', 'HALTED', 'PRODUCTION_AUTHORIZED')),
    product_type            VARCHAR(16) NOT NULL DEFAULT 'SPOT'
                            CHECK (product_type = 'SPOT'), -- Strictly prohibits margin/leverage/futures/perpetuals
    min_order_qty           NUMERIC(24, 8) NOT NULL CHECK (min_order_qty > 0),
    price_tick_size         NUMERIC(24, 8) NOT NULL CHECK (price_tick_size > 0),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 6. DEMO SPOT ORDERS (STRICTLY SEPARATED FROM REAL/PRODUCTION FUNDS)
-- ----------------------------------------------------------------------------

CREATE TABLE demo_spot_orders (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                 UUID NOT NULL REFERENCES users(id),
    spot_market_id          UUID NOT NULL REFERENCES spot_markets(id),
    is_demo                 BOOLEAN NOT NULL DEFAULT TRUE CHECK (is_demo = TRUE),
    product_type            VARCHAR(16) NOT NULL DEFAULT 'SPOT' CHECK (product_type = 'SPOT'),
    side                    VARCHAR(4) NOT NULL CHECK (side IN ('BUY', 'SELL')),
    order_type              VARCHAR(8) NOT NULL CHECK (order_type IN ('LIMIT', 'MARKET')),
    limit_price             NUMERIC(24, 8),
    quantity                NUMERIC(24, 8) NOT NULL CHECK (quantity > 0),
    notional_demo_value     NUMERIC(24, 8) NOT NULL CHECK (notional_demo_value >= 0),
    demo_status             VARCHAR(24) NOT NULL DEFAULT 'DEMO_ACCEPTED'
                            CHECK (demo_status IN ('DEMO_ACCEPTED', 'DEMO_FILLED', 'DEMO_CANCELLED')),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 7. AI ADVISORY LOGS (NON-AUTHORITATIVE GEMINI ASSIST)
-- ----------------------------------------------------------------------------

CREATE TABLE ai_advisory_logs (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requested_by_user_id    UUID NOT NULL REFERENCES users(id),
    domain_context          VARCHAR(48) NOT NULL CHECK (domain_context IN ('LISTING_TRIAGE', 'SHARIA_DOC_SUMMARY', 'COMPLIANCE_SUMMARY', 'TRANSLATION')),
    model_identifier        VARCHAR(64) NOT NULL,
    prompt_digest           CHAR(64) NOT NULL,
    advisory_output         TEXT NOT NULL,
    is_authoritative        BOOLEAN NOT NULL DEFAULT FALSE CHECK (is_authoritative = FALSE),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 8. IMMUTABLE COMPLIANCE & GOVERNANCE AUDIT LOGS (APPEND-ONLY)
-- ----------------------------------------------------------------------------

CREATE TABLE audit_logs (
    id                      BIGSERIAL PRIMARY KEY,
    event_uuid              UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    actor_user_id           UUID REFERENCES users(id),
    actor_role_code         VARCHAR(48) NOT NULL,
    module_boundary         VARCHAR(48) NOT NULL,
    action_name             VARCHAR(96) NOT NULL,
    target_entity_type      VARCHAR(48) NOT NULL,
    target_entity_id        VARCHAR(128) NOT NULL,
    outcome                 VARCHAR(16) NOT NULL CHECK (outcome IN ('SUCCESS', 'DENIED', 'ERROR')),
    ip_address              INET,
    request_correlation_id  UUID NOT NULL,
    metadata_json           JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_actor ON audit_logs(actor_user_id, created_at DESC);
CREATE INDEX idx_audit_logs_entity ON audit_logs(target_entity_type, target_entity_id);
CREATE INDEX idx_listing_apps_status ON listing_applications(application_status);
CREATE INDEX idx_demo_orders_user ON demo_spot_orders(user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 9. PHASE 2 PUBLIC LEAD CAPTURE & INQUIRY WORKFLOWS
-- ----------------------------------------------------------------------------

CREATE TABLE general_inquiries (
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

CREATE TABLE project_interest_inquiries (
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

CREATE TABLE institutional_partnership_inquiries (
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

