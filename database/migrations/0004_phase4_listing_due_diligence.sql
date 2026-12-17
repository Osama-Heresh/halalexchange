-- ============================================================================
-- Migration: 0004_phase4_listing_due_diligence.sql
-- Phase 4: Project Listing Portal, Five-Pillar Due Diligence & Governance
-- Preserves all Phase 1-3 tables and data. Keeps DEMO_ONLY & PostgreSQL authoritative.
-- ============================================================================

-- 1. Applicant Organizations & Membership (Organization-Level Isolation)
CREATE TABLE IF NOT EXISTS applicant_organizations (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    legal_name              VARCHAR(200) NOT NULL,
    registration_number     VARCHAR(120) NOT NULL DEFAULT '',
    country_of_incorporation VARCHAR(100) NOT NULL DEFAULT '',
    website                 VARCHAR(300) NOT NULL DEFAULT '',
    primary_contact_name    VARCHAR(160) NOT NULL DEFAULT '',
    primary_contact_email   VARCHAR(255) NOT NULL DEFAULT '',
    created_by_user_id      UUID NOT NULL REFERENCES users(id),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS applicant_organization_members (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id         UUID NOT NULL REFERENCES applicant_organizations(id) ON DELETE CASCADE,
    user_id                 UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    member_role             VARCHAR(32) NOT NULL DEFAULT 'OWNER',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, user_id)
);

-- 2. Extend listing_applications safely for Phase 4 13-section & 18-state workflow
ALTER TABLE listing_applications
    ALTER COLUMN halal_certificate_id DROP NOT NULL,
    ALTER COLUMN application_status TYPE VARCHAR(40);

ALTER TABLE listing_applications
    ADD COLUMN IF NOT EXISTS reference_number VARCHAR(48),
    ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES applicant_organizations(id),
    ADD COLUMN IF NOT EXISTS project_website VARCHAR(300) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS project_summary TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS token_name VARCHAR(120) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS asset_name_ar VARCHAR(120) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS blockchain_network VARCHAR(64) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS contract_address VARCHAR(160) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS token_type VARCHAR(48) NOT NULL DEFAULT 'TOKEN',
    ADD COLUMN IF NOT EXISTS decimals SMALLINT DEFAULT 18,
    ADD COLUMN IF NOT EXISTS total_supply VARCHAR(64) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS circulating_supply VARCHAR(64) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS external_cert_number VARCHAR(64) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS cert_version_snapshot SMALLINT,
    ADD COLUMN IF NOT EXISTS methodology_version_snapshot VARCHAR(64),
    ADD COLUMN IF NOT EXISTS cert_valid_until_snapshot TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cert_last_validated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cert_validation_state VARCHAR(32) NOT NULL DEFAULT 'PENDING_CHECK',
    ADD COLUMN IF NOT EXISTS application_version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS amendment_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS completion_percentage SMALLINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS accuracy_declared BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS accuracy_declared_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS accuracy_declared_by_id UUID REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS accuracy_declaration_name VARCHAR(160) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS section_data_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS current_blocker_reason TEXT,
    ADD COLUMN IF NOT EXISTS on_hold_reason TEXT,
    ADD COLUMN IF NOT EXISTS conditional_approval_notes TEXT,
    ADD COLUMN IF NOT EXISTS decision_version INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS uq_listing_ref_number ON listing_applications(reference_number) WHERE reference_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_listing_apps_org ON listing_applications(organization_id);
CREATE INDEX IF NOT EXISTS idx_listing_apps_cert ON listing_applications(halal_certificate_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_listing_active_asset_org
    ON listing_applications(organization_id, lower(blockchain_network), lower(contract_address))
    WHERE organization_id IS NOT NULL
      AND contract_address <> ''
      AND application_status NOT IN ('REJECTED', 'WITHDRAWN');

-- 3. Immutable Application Versions
CREATE TABLE IF NOT EXISTS listing_application_versions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id      UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    version_number      INTEGER NOT NULL,
    change_type         VARCHAR(32) NOT NULL,
    change_reason       TEXT NOT NULL DEFAULT '',
    snapshot_json       JSONB NOT NULL,
    created_by_user_id  UUID NOT NULL REFERENCES users(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (application_id, version_number)
);

-- 4. Team, Beneficial Owners, Jurisdictions & Documents
CREATE TABLE IF NOT EXISTS listing_team_members (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id      UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    full_name           VARCHAR(160) NOT NULL,
    role_title          VARCHAR(120) NOT NULL,
    country             VARCHAR(100) NOT NULL DEFAULT '',
    experience_summary  TEXT NOT NULL DEFAULT '',
    profile_reference   VARCHAR(300) NOT NULL DEFAULT '',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS listing_beneficial_owners (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id          UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    owner_name              VARCHAR(160) NOT NULL,
    ownership_percentage    NUMERIC(5, 2) NOT NULL,
    nationality             VARCHAR(100) NOT NULL DEFAULT '',
    residence_country       VARCHAR(100) NOT NULL DEFAULT '',
    is_politically_exposed  BOOLEAN NOT NULL DEFAULT FALSE,
    verification_doc_id     UUID REFERENCES document_metadata(id),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS listing_jurisdiction_declarations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id      UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    jurisdiction_code   VARCHAR(16) NOT NULL,
    jurisdiction_name   VARCHAR(120) NOT NULL,
    declaration_type    VARCHAR(32) NOT NULL,
    regulatory_status   VARCHAR(80) NOT NULL DEFAULT '',
    license_reference   VARCHAR(160) NOT NULL DEFAULT '',
    restriction_notes   TEXT NOT NULL DEFAULT '',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS listing_application_documents (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id          UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    document_metadata_id    UUID NOT NULL REFERENCES document_metadata(id) ON DELETE RESTRICT,
    section_key             VARCHAR(64) NOT NULL DEFAULT 'supporting_documentation',
    pillar_domain           VARCHAR(24),
    document_role           VARCHAR(64) NOT NULL DEFAULT 'SUPPORTING_DOC',
    is_mandatory            BOOLEAN NOT NULL DEFAULT FALSE,
    uploaded_by_user_id     UUID NOT NULL REFERENCES users(id),
    review_status           VARCHAR(24) NOT NULL DEFAULT 'UPLOADED',
    notes                   TEXT NOT NULL DEFAULT '',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Reviewer Assignments & Extended 5-Pillar Assessments + History
CREATE TABLE IF NOT EXISTS listing_reviewer_assignments (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id      UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    pillar_domain       VARCHAR(24) NOT NULL,
    reviewer_user_id    UUID NOT NULL REFERENCES users(id),
    assigned_by_user_id UUID NOT NULL REFERENCES users(id),
    assignment_status   VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    notes               TEXT NOT NULL DEFAULT '',
    assigned_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    unassigned_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_reviewer_assignments_app ON listing_reviewer_assignments(application_id, pillar_domain, assignment_status);

ALTER TABLE listing_pillar_assessments
    ALTER COLUMN reviewer_user_id DROP NOT NULL,
    ALTER COLUMN assessment_outcome SET DEFAULT 'NOT_ASSESSED',
    ALTER COLUMN findings_summary SET DEFAULT '';

ALTER TABLE listing_pillar_assessments
    ADD COLUMN IF NOT EXISTS assessment_status VARCHAR(32) NOT NULL DEFAULT 'UNASSIGNED',
    ADD COLUMN IF NOT EXISTS assessment_version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS risk_classification VARCHAR(24) NOT NULL DEFAULT 'MEDIUM',
    ADD COLUMN IF NOT EXISTS pillar_data_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS required_actions TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS reviewer_comments TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS evidence_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS approved_by_user_id UUID REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS certificate_validated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS listing_assessment_history (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    assessment_id       UUID NOT NULL REFERENCES listing_pillar_assessments(id) ON DELETE CASCADE,
    application_id      UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    pillar_domain       VARCHAR(24) NOT NULL,
    assessment_version  INTEGER NOT NULL,
    reviewer_user_id    UUID REFERENCES users(id),
    assessment_outcome  VARCHAR(32) NOT NULL,
    assessment_status   VARCHAR(32) NOT NULL,
    risk_classification VARCHAR(24) NOT NULL,
    findings_summary    TEXT NOT NULL DEFAULT '',
    required_actions    TEXT NOT NULL DEFAULT '',
    reviewer_comments   TEXT NOT NULL DEFAULT '',
    pillar_data_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    recorded_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS listing_pillar_findings (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id          UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    pillar_domain           VARCHAR(24) NOT NULL,
    title                   VARCHAR(200) NOT NULL,
    description             TEXT NOT NULL,
    severity                VARCHAR(24) NOT NULL,
    evidence_ref            TEXT NOT NULL DEFAULT '',
    mitigation_requirement  TEXT NOT NULL DEFAULT '',
    finding_status          VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    identified_by_user_id   UUID NOT NULL REFERENCES users(id),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS listing_assessment_evidence (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id          UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    pillar_domain           VARCHAR(24) NOT NULL,
    title                   VARCHAR(200) NOT NULL,
    evidence_type           VARCHAR(32) NOT NULL,
    document_metadata_id    UUID REFERENCES document_metadata(id),
    reference_uri           TEXT NOT NULL DEFAULT '',
    verification_state      VARCHAR(32) NOT NULL DEFAULT 'APPLICANT_PROVIDED',
    notes                   TEXT NOT NULL DEFAULT '',
    recorded_by_user_id     UUID NOT NULL REFERENCES users(id),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Clarifications, Risk Register & Remediation
CREATE TABLE IF NOT EXISTS listing_clarification_requests (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id              UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    pillar_domain               VARCHAR(24) NOT NULL,
    subject                     VARCHAR(200) NOT NULL,
    question_text               TEXT NOT NULL,
    missing_info_explanation    TEXT NOT NULL DEFAULT '',
    required_document_type      VARCHAR(120) NOT NULL DEFAULT '',
    is_mandatory                BOOLEAN NOT NULL DEFAULT TRUE,
    deadline_at                 TIMESTAMPTZ,
    request_status              VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    requested_by_user_id        UUID NOT NULL REFERENCES users(id),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS listing_clarification_responses (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clarification_request_id    UUID NOT NULL REFERENCES listing_clarification_requests(id) ON DELETE CASCADE,
    application_id              UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    response_text               TEXT NOT NULL,
    attached_document_ids       JSONB NOT NULL DEFAULT '[]'::jsonb,
    responded_by_user_id        UUID NOT NULL REFERENCES users(id),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS listing_risk_register (
    id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    risk_code                       VARCHAR(32) NOT NULL,
    application_id                  UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    pillar_domain                   VARCHAR(24) NOT NULL,
    risk_category                   VARCHAR(80) NOT NULL,
    description                     TEXT NOT NULL,
    evidence_ref                    TEXT NOT NULL DEFAULT '',
    severity                        VARCHAR(24) NOT NULL,
    identified_by_user_id           UUID NOT NULL REFERENCES users(id),
    identified_at                   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    mitigation_requirements         TEXT NOT NULL DEFAULT '',
    responsible_party               VARCHAR(120) NOT NULL DEFAULT '',
    target_completion_date          TIMESTAMPTZ,
    risk_status                     VARCHAR(40) NOT NULL DEFAULT 'OPEN',
    resolution_evidence             TEXT NOT NULL DEFAULT '',
    verified_by_user_id             UUID REFERENCES users(id),
    verified_at                     TIMESTAMPTZ,
    residual_accepted_by_id         UUID REFERENCES users(id),
    residual_acceptance_rationale   TEXT,
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS listing_remediation_actions (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    risk_id                 UUID NOT NULL REFERENCES listing_risk_register(id) ON DELETE CASCADE,
    application_id          UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    action_title            VARCHAR(200) NOT NULL,
    action_details          TEXT NOT NULL DEFAULT '',
    responsible_party       VARCHAR(120) NOT NULL DEFAULT '',
    due_date                TIMESTAMPTZ,
    action_status           VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    completion_evidence     TEXT NOT NULL DEFAULT '',
    verified_by_user_id     UUID REFERENCES users(id),
    verified_at             TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Listing Committee Policies, Conflicts of Interest, Votes & Immutable Decisions
CREATE TABLE IF NOT EXISTS listing_committee_policies (
    id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    policy_code                     VARCHAR(48) NOT NULL UNIQUE,
    min_quorum_count                INTEGER NOT NULL,
    required_approval_pct           INTEGER NOT NULL,
    allow_conditional_approval      BOOLEAN NOT NULL DEFAULT TRUE,
    require_conflict_recusal        BOOLEAN NOT NULL DEFAULT TRUE,
    require_all_five_pillars_pass   BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by_user_id              UUID REFERENCES users(id),
    update_reason                   TEXT NOT NULL DEFAULT 'Configured institutional listing governance policy',
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS listing_conflicts_of_interest (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id      UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES users(id),
    role_context        VARCHAR(48) NOT NULL,
    has_conflict        BOOLEAN NOT NULL DEFAULT FALSE,
    conflict_details    TEXT NOT NULL DEFAULT '',
    recusal_required    BOOLEAN NOT NULL DEFAULT FALSE,
    declared_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_by_user_id UUID REFERENCES users(id),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (application_id, user_id)
);

CREATE TABLE IF NOT EXISTS listing_committee_votes (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id      UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    decision_version    INTEGER NOT NULL DEFAULT 1,
    member_user_id      UUID NOT NULL REFERENCES users(id),
    vote_choice         VARCHAR(32) NOT NULL,
    rationale           TEXT NOT NULL,
    evidence_refs_json  JSONB NOT NULL DEFAULT '[]'::jsonb,
    conditions_text     TEXT NOT NULL DEFAULT '',
    recused             BOOLEAN NOT NULL DEFAULT FALSE,
    voted_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (application_id, decision_version, member_user_id)
);

CREATE TABLE IF NOT EXISTS listing_decisions (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id          UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    decision_version        INTEGER NOT NULL,
    decision_type           VARCHAR(32) NOT NULL,
    rationale               TEXT NOT NULL,
    evidence_refs_json      JSONB NOT NULL DEFAULT '[]'::jsonb,
    conditions_json         JSONB NOT NULL DEFAULT '[]'::jsonb,
    quorum_required         INTEGER NOT NULL,
    quorum_present          INTEGER NOT NULL,
    vote_summary_json       JSONB NOT NULL,
    decided_by_user_id      UUID NOT NULL REFERENCES users(id),
    supersedes_decision_id  UUID,
    decided_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (application_id, decision_version)
);

-- 8. Application Status History & In-App Notifications
CREATE TABLE IF NOT EXISTS listing_application_status_history (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id      UUID NOT NULL REFERENCES listing_applications(id) ON DELETE CASCADE,
    previous_status     VARCHAR(40),
    new_status          VARCHAR(40) NOT NULL,
    changed_by_user_id  UUID REFERENCES users(id),
    reason              TEXT NOT NULL,
    metadata_json       JSONB,
    changed_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_notifications (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    application_id      UUID REFERENCES listing_applications(id) ON DELETE CASCADE,
    notification_type   VARCHAR(48) NOT NULL,
    title_en            VARCHAR(200) NOT NULL,
    title_ar            VARCHAR(200) NOT NULL,
    body_en             TEXT NOT NULL,
    body_ar             TEXT NOT NULL,
    delivery_channel    VARCHAR(32) NOT NULL DEFAULT 'IN_APP_ONLY',
    email_configured    BOOLEAN NOT NULL DEFAULT FALSE,
    is_read             BOOLEAN NOT NULL DEFAULT FALSE,
    read_at             TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_notifications_recipient ON app_notifications(recipient_user_id, is_read, created_at DESC);
