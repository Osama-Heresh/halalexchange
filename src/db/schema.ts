import {
  bigserial,
  boolean,
  char,
  check,
  index,
  inet,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// ----------------------------------------------------------------------------
// 0. VERSIONED MIGRATION LEDGER
// ----------------------------------------------------------------------------
export const schemaMigrations = pgTable('schema_migrations', {
  version: varchar('version', { length: 64 }).primaryKey(),
  name: varchar('name', { length: 160 }).notNull(),
  checksum: char('checksum', { length: 64 }).notNull(),
  appliedAt: timestamp('applied_at', { withTimezone: true }).notNull().defaultNow(),
});

// ----------------------------------------------------------------------------
// 1. RBAC & IDENTITY BOUNDARY (Firebase Auth UID -> PostgreSQL Authoritative Roles)
// ----------------------------------------------------------------------------
export const roles = pgTable('roles', {
  roleCode: varchar('role_code', { length: 48 }).primaryKey(),
  displayNameEn: varchar('display_name_en', { length: 100 }).notNull(),
  displayNameAr: varchar('display_name_ar', { length: 100 }).notNull(),
  hierarchyTier: smallint('hierarchy_tier').notNull(),
  isInternal: boolean('is_internal').notNull().default(false),
  description: text('description').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const permissions = pgTable('permissions', {
  permissionCode: varchar('permission_code', { length: 96 }).primaryKey(),
  moduleBoundary: varchar('module_boundary', { length: 48 }).notNull(),
  actionType: varchar('action_type', { length: 24 }).notNull(),
  description: text('description').notNull(),
});

export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleCode: varchar('role_code', { length: 48 })
      .notNull()
      .references(() => roles.roleCode, { onDelete: 'cascade' }),
    permissionCode: varchar('permission_code', { length: 96 })
      .notNull()
      .references(() => permissions.permissionCode, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.roleCode, table.permissionCode] })],
);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    firebaseUid: varchar('firebase_uid', { length: 128 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    emailVerified: boolean('email_verified').notNull().default(false),
    fullName: varchar('full_name', { length: 160 }).notNull().default(''),
    preferredLocale: varchar('preferred_locale', { length: 5 }).notNull().default('en'),
    accountStatus: varchar('account_status', { length: 24 }).notNull().default('ACTIVE'),
    jurisdictionCode: char('jurisdiction_code', { length: 2 }),
    mfaEnrolled: boolean('mfa_enrolled').notNull().default(false),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_users_firebase_uid').on(table.firebaseUid),
    uniqueIndex('uq_users_email').on(table.email),
  ],
);

export const userRoles = pgTable(
  'user_roles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleCode: varchar('role_code', { length: 48 })
      .notNull()
      .references(() => roles.roleCode),
    grantedByUserId: uuid('granted_by_user_id').references(() => users.id),
    grantReason: text('grant_reason').notNull(),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedByUserId: uuid('revoked_by_user_id').references(() => users.id),
  },
  (table) => [
    uniqueIndex('uq_user_roles_user_role').on(table.userId, table.roleCode),
    index('idx_user_roles_user_active').on(table.userId, table.revokedAt),
  ],
);

// ----------------------------------------------------------------------------
// 2. PRIVATE OBJECT STORAGE METADATA (No public URLs)
// ----------------------------------------------------------------------------
export const documentMetadata = pgTable(
  'document_metadata',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    domainCategory: varchar('domain_category', { length: 48 }).notNull(),
    storageObjectKey: text('storage_object_key').notNull(),
    originalFileName: varchar('original_file_name', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 120 }).notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull(),
    sha256Digest: char('sha256_digest', { length: 64 }).notNull(),
    storageProviderState: varchar('storage_provider_state', { length: 32 }).notNull().default('METADATA_ONLY_UNPROVISIONED'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_document_object_key').on(table.storageObjectKey),
    index('idx_document_owner').on(table.ownerUserId, table.createdAt),
    check('chk_doc_size', sql`${table.fileSizeBytes} > 0 AND ${table.fileSizeBytes} <= 10485760`),
  ],
);

// ----------------------------------------------------------------------------
// 3. MANUAL HALAL CERTIFICATE REGISTRY & STATUS HISTORY
// ----------------------------------------------------------------------------
export const halalCertificates = pgTable(
  'halal_certificates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    externalCertNumber: varchar('external_cert_number', { length: 64 }).notNull(),
    issuerPlatform: varchar('issuer_platform', { length: 64 })
      .notNull()
      .default('HALAL_CERTIFICATION_PLATFORM'),
    certificateTitle: varchar('certificate_title', { length: 200 }).notNull().default(''),
    certificateVersion: smallint('certificate_version').notNull().default(1),
    methodologyVersion: varchar('methodology_version', { length: 64 }).notNull().default('AAOIFI-2026.1'),
    projectName: varchar('project_name', { length: 160 }).notNull(),
    projectWebsite: varchar('project_website', { length: 300 }).notNull().default(''),
    projectDescription: text('project_description').notNull().default(''),
    countryOfIncorporation: varchar('country_of_incorporation', { length: 100 }).notNull().default(''),
    contactInfo: varchar('contact_info', { length: 255 }).notNull().default(''),
    assetSymbol: varchar('asset_symbol', { length: 24 }).notNull(),
    assetNameEn: varchar('asset_name_en', { length: 120 }).notNull(),
    assetNameAr: varchar('asset_name_ar', { length: 120 }).notNull(),
    blockchainNetwork: varchar('blockchain_network', { length: 64 }).notNull(),
    contractAddress: varchar('contract_address', { length: 128 }).notNull(),
    tokenType: varchar('token_type', { length: 48 }).notNull().default('TOKEN'),
    decimals: smallint('decimals').default(18),
    conditionsRestrictions: text('conditions_restrictions').notNull().default(''),
    shariaStandardRef: varchar('sharia_standard_ref', { length: 128 }).notNull(),
    certStatus: varchar('cert_status', { length: 32 }).notNull().default('PENDING_VERIFICATION'),
    humanVerificationStatus: varchar('human_verification_status', { length: 32 })
      .notNull()
      .default('PENDING_REVIEW'),
    verificationMethod: varchar('verification_method', { length: 64 })
      .notNull()
      .default('MANUAL_ISSUER_RECORD_CHECK'),
    supportingEvidenceRef: text('supporting_evidence_ref').notNull().default(''),
    internalReviewNotes: text('internal_review_notes').notNull().default(''),
    certificateSourceRef: varchar('certificate_source_ref', { length: 255 }).notNull().default(''),
    verificationProcedureNote: text('verification_procedure_note')
      .notNull()
      .default('Manual human verification required against Halal Certification Platform records; SHA-256 digest verifies file bytes only and is not proof of issuer authenticity.'),
    documentMetadataId: uuid('document_metadata_id').references(() => documentMetadata.id),
    documentSha256Digest: char('document_sha256_digest', { length: 64 }).notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
    effectiveDate: timestamp('effective_date', { withTimezone: true }),
    validUntil: timestamp('valid_until', { withTimezone: true }).notNull(),
    nextReviewAt: timestamp('next_review_at', { withTimezone: true }),
    lastVerificationAt: timestamp('last_verification_at', { withTimezone: true }),
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    suspensionReason: text('suspension_reason'),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    withdrawalReason: text('withdrawal_reason'),
    expiredAt: timestamp('expired_at', { withTimezone: true }),
    renewalPriorCertId: uuid('renewal_prior_cert_id'),
    renewalNotes: text('renewal_notes'),
    registeredByUserId: uuid('registered_by_user_id')
      .notNull()
      .references(() => users.id),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    lastUpdatedByUserId: uuid('last_updated_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_halal_cert_number').on(table.externalCertNumber),
    index('idx_halal_cert_symbol').on(table.assetSymbol),
    index('idx_halal_cert_status').on(table.certStatus),
    index('idx_halal_cert_network_contract').on(table.blockchainNetwork, table.contractAddress),
    check('chk_issuer_platform', sql`${table.issuerPlatform} = 'HALAL_CERTIFICATION_PLATFORM'`),
    check(
      'chk_cert_status_enum',
      sql`${table.certStatus} IN ('PENDING_VERIFICATION', 'VERIFIED', 'REQUIRES_REVIEW', 'EXPIRED', 'SUSPENDED', 'WITHDRAWN', 'REJECTED')`,
    ),
  ],
);

export const certificateStatusHistory = pgTable(
  'certificate_status_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    certificateId: uuid('certificate_id')
      .notNull()
      .references(() => halalCertificates.id, { onDelete: 'cascade' }),
    previousStatus: varchar('previous_status', { length: 32 }),
    newStatus: varchar('new_status', { length: 32 }).notNull(),
    previousVerificationStatus: varchar('previous_verification_status', { length: 32 }),
    newVerificationStatus: varchar('new_verification_status', { length: 32 }).notNull(),
    actionName: varchar('action_name', { length: 48 }).notNull().default('STATUS_TRANSITION'),
    changedByUserId: uuid('changed_by_user_id')
      .notNull()
      .references(() => users.id),
    reason: text('reason').notNull(),
    metadataJson: jsonb('metadata_json'),
    changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_cert_history_cert').on(table.certificateId, table.changedAt)],
);

// ----------------------------------------------------------------------------
// 4. CUSTOMER ELIGIBILITY & HUMAN-APPROVED KYC
// ----------------------------------------------------------------------------
export const kycVerifications = pgTable(
  'kyc_verifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    verificationType: varchar('verification_type', { length: 16 }).notNull(),
    status: varchar('status', { length: 32 }).notNull().default('SUBMITTED'),
    jurisdictionCode: char('jurisdiction_code', { length: 2 }).notNull(),
    sanctionsScreenStatus: varchar('sanctions_screen_status', { length: 24 }).notNull().default('PENDING'),
    documentMetadataId: uuid('document_metadata_id').references(() => documentMetadata.id),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
    decisionNotes: text('decision_notes'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_kyc_user').on(table.userId),
    check(
      'chk_kyc_human_reviewer',
      sql`${table.status} IN ('SUBMITTED', 'UNDER_REVIEW') OR ${table.reviewedByUserId} IS NOT NULL`,
    ),
  ],
);

// ----------------------------------------------------------------------------
// 5. PHASE 4: PROJECT LISTING PORTAL, 5-PILLAR DUE DILIGENCE & GOVERNANCE
// ----------------------------------------------------------------------------
export const applicantOrganizations = pgTable(
  'applicant_organizations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    legalName: varchar('legal_name', { length: 200 }).notNull(),
    registrationNumber: varchar('registration_number', { length: 120 }).notNull().default(''),
    countryOfIncorporation: varchar('country_of_incorporation', { length: 100 }).notNull().default(''),
    website: varchar('website', { length: 300 }).notNull().default(''),
    primaryContactName: varchar('primary_contact_name', { length: 160 }).notNull().default(''),
    primaryContactEmail: varchar('primary_contact_email', { length: 255 }).notNull().default(''),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_applicant_orgs_creator').on(table.createdByUserId)],
);

export const applicantOrganizationMembers = pgTable(
  'applicant_organization_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => applicantOrganizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    memberRole: varchar('member_role', { length: 32 }).notNull().default('OWNER'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_org_member').on(table.organizationId, table.userId),
    index('idx_org_member_user').on(table.userId),
  ],
);

export const listingApplications = pgTable(
  'listing_applications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    referenceNumber: varchar('reference_number', { length: 48 }),
    organizationId: uuid('organization_id').references(() => applicantOrganizations.id),
    applicantUserId: uuid('applicant_user_id')
      .notNull()
      .references(() => users.id),
    halalCertificateId: uuid('halal_certificate_id').references(() => halalCertificates.id),
    projectName: varchar('project_name', { length: 160 }).notNull(),
    projectWebsite: varchar('project_website', { length: 300 }).notNull().default(''),
    projectSummary: text('project_summary').notNull().default(''),
    tokenName: varchar('token_name', { length: 120 }).notNull().default(''),
    assetSymbol: varchar('asset_symbol', { length: 24 }).notNull(),
    assetNameAr: varchar('asset_name_ar', { length: 120 }).notNull().default(''),
    networkStandard: varchar('network_standard', { length: 48 }).notNull(),
    blockchainNetwork: varchar('blockchain_network', { length: 64 }).notNull().default(''),
    contractAddress: varchar('contract_address', { length: 160 }).notNull().default(''),
    tokenType: varchar('token_type', { length: 48 }).notNull().default('TOKEN'),
    decimals: smallint('decimals').default(18),
    totalSupply: varchar('total_supply', { length: 64 }).notNull().default(''),
    circulatingSupply: varchar('circulating_supply', { length: 64 }).notNull().default(''),
    externalCertNumber: varchar('external_cert_number', { length: 64 }).notNull().default(''),
    certVersionSnapshot: smallint('cert_version_snapshot'),
    methodologyVersionSnapshot: varchar('methodology_version_snapshot', { length: 64 }),
    certValidUntilSnapshot: timestamp('cert_valid_until_snapshot', { withTimezone: true }),
    certLastValidatedAt: timestamp('cert_last_validated_at', { withTimezone: true }),
    certValidationState: varchar('cert_validation_state', { length: 32 }).notNull().default('PENDING_CHECK'),
    whitepaperDocId: uuid('whitepaper_doc_id').references(() => documentMetadata.id),
    applicationStatus: varchar('application_status', { length: 40 }).notNull().default('DRAFT'),
    applicationVersion: integer('application_version').notNull().default(1),
    amendmentCount: integer('amendment_count').notNull().default(0),
    completionPercentage: smallint('completion_percentage').notNull().default(0),
    accuracyDeclared: boolean('accuracy_declared').notNull().default(false),
    accuracyDeclaredAt: timestamp('accuracy_declared_at', { withTimezone: true }),
    accuracyDeclaredById: uuid('accuracy_declared_by_id').references(() => users.id),
    accuracyDeclarationName: varchar('accuracy_declaration_name', { length: 160 }).notNull().default(''),
    sectionDataJson: jsonb('section_data_json').notNull().default({}),
    currentBlockerReason: text('current_blocker_reason'),
    onHoldReason: text('on_hold_reason'),
    conditionalApprovalNotes: text('conditional_approval_notes'),
    decisionVersion: integer('decision_version').notNull().default(0),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    finalDecisionById: uuid('final_decision_by_id').references(() => users.id),
    finalDecisionAt: timestamp('final_decision_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_listing_ref_number').on(table.referenceNumber),
    index('idx_listing_apps_status').on(table.applicationStatus),
    index('idx_listing_apps_org').on(table.organizationId),
    index('idx_listing_apps_cert').on(table.halalCertificateId),
    check(
      'chk_listing_status_enum',
      sql`${table.applicationStatus} IN ('DRAFT', 'SUBMITTED', 'INITIAL_SCREENING', 'INCOMPLETE', 'UNDER_DUE_DILIGENCE', 'SHARIA_REVIEW', 'TECHNICAL_REVIEW', 'LEGAL_REVIEW', 'SECURITY_REVIEW', 'MARKET_RISK_REVIEW', 'CLARIFICATION_REQUESTED', 'APPLICANT_RESPONSE_RECEIVED', 'COMMITTEE_REVIEW', 'CONDITIONALLY_APPROVED', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'ON_HOLD')`,
    ),
    check(
      'chk_listing_cert_required_after_draft',
      sql`${table.applicationStatus} = 'DRAFT' OR ${table.halalCertificateId} IS NOT NULL`,
    ),
  ],
);

export const listingApplicationVersions = pgTable(
  'listing_application_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    changeType: varchar('change_type', { length: 32 }).notNull(),
    changeReason: text('change_reason').notNull().default(''),
    snapshotJson: jsonb('snapshot_json').notNull(),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('uq_listing_app_version').on(table.applicationId, table.versionNumber)],
);

export const listingTeamMembers = pgTable(
  'listing_team_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    fullName: varchar('full_name', { length: 160 }).notNull(),
    roleTitle: varchar('role_title', { length: 120 }).notNull(),
    country: varchar('country', { length: 100 }).notNull().default(''),
    experienceSummary: text('experience_summary').notNull().default(''),
    profileReference: varchar('profile_reference', { length: 300 }).notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_team_members_app').on(table.applicationId)],
);

export const listingBeneficialOwners = pgTable(
  'listing_beneficial_owners',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    ownerName: varchar('owner_name', { length: 160 }).notNull(),
    ownershipPercentage: numeric('ownership_percentage', { precision: 5, scale: 2 }).notNull(),
    nationality: varchar('nationality', { length: 100 }).notNull().default(''),
    residenceCountry: varchar('residence_country', { length: 100 }).notNull().default(''),
    isPoliticallyExposed: boolean('is_politically_exposed').notNull().default(false),
    verificationDocId: uuid('verification_doc_id').references(() => documentMetadata.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_beneficial_owners_app').on(table.applicationId)],
);

export const listingJurisdictionDeclarations = pgTable(
  'listing_jurisdiction_declarations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    jurisdictionCode: varchar('jurisdiction_code', { length: 16 }).notNull(),
    jurisdictionName: varchar('jurisdiction_name', { length: 120 }).notNull(),
    declarationType: varchar('declaration_type', { length: 32 }).notNull(),
    regulatoryStatus: varchar('regulatory_status', { length: 80 }).notNull().default(''),
    licenseReference: varchar('license_reference', { length: 160 }).notNull().default(''),
    restrictionNotes: text('restriction_notes').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_jurisdictions_app').on(table.applicationId)],
);

export const listingApplicationDocuments = pgTable(
  'listing_application_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    documentMetadataId: uuid('document_metadata_id')
      .notNull()
      .references(() => documentMetadata.id, { onDelete: 'restrict' }),
    sectionKey: varchar('section_key', { length: 64 }).notNull().default('supporting_documentation'),
    pillarDomain: varchar('pillar_domain', { length: 24 }),
    documentRole: varchar('document_role', { length: 64 }).notNull().default('SUPPORTING_DOC'),
    isMandatory: boolean('is_mandatory').notNull().default(false),
    uploadedByUserId: uuid('uploaded_by_user_id')
      .notNull()
      .references(() => users.id),
    reviewStatus: varchar('review_status', { length: 24 }).notNull().default('UPLOADED'),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_app_docs_app').on(table.applicationId)],
);

export const listingReviewerAssignments = pgTable(
  'listing_reviewer_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    pillarDomain: varchar('pillar_domain', { length: 24 }).notNull(),
    reviewerUserId: uuid('reviewer_user_id')
      .notNull()
      .references(() => users.id),
    assignedByUserId: uuid('assigned_by_user_id')
      .notNull()
      .references(() => users.id),
    assignmentStatus: varchar('assignment_status', { length: 24 }).notNull().default('ACTIVE'),
    notes: text('notes').notNull().default(''),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
    unassignedAt: timestamp('unassigned_at', { withTimezone: true }),
  },
  (table) => [index('idx_reviewer_assignments_app').on(table.applicationId, table.pillarDomain, table.assignmentStatus)],
);

export const listingPillarAssessments = pgTable(
  'listing_pillar_assessments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    pillarDomain: varchar('pillar_domain', { length: 24 }).notNull(),
    reviewerUserId: uuid('reviewer_user_id').references(() => users.id),
    assessmentOutcome: varchar('assessment_outcome', { length: 32 }).notNull().default('NOT_ASSESSED'),
    assessmentStatus: varchar('assessment_status', { length: 32 }).notNull().default('UNASSIGNED'),
    assessmentVersion: integer('assessment_version').notNull().default(1),
    riskClassification: varchar('risk_classification', { length: 24 }).notNull().default('MEDIUM'),
    pillarDataJson: jsonb('pillar_data_json').notNull().default({}),
    findingsSummary: text('findings_summary').notNull().default(''),
    requiredActions: text('required_actions').notNull().default(''),
    reviewerComments: text('reviewer_comments').notNull().default(''),
    evidenceCount: integer('evidence_count').notNull().default(0),
    assessedAt: timestamp('assessed_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    certificateValidatedAt: timestamp('certificate_validated_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_listing_pillar').on(table.applicationId, table.pillarDomain),
    check(
      'chk_pillar_domain_enum',
      sql`${table.pillarDomain} IN ('SHARIA', 'TECHNICAL', 'LEGAL', 'SECURITY', 'MARKET_RISK')`,
    ),
    check(
      'chk_pillar_outcome_enum',
      sql`${table.assessmentOutcome} IN ('NOT_ASSESSED', 'PASS', 'PASS_WITH_CONDITIONS', 'NEEDS_MORE_INFORMATION', 'FAIL')`,
    ),
  ],
);

export const listingAssessmentHistory = pgTable(
  'listing_assessment_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => listingPillarAssessments.id, { onDelete: 'cascade' }),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    pillarDomain: varchar('pillar_domain', { length: 24 }).notNull(),
    assessmentVersion: integer('assessment_version').notNull(),
    reviewerUserId: uuid('reviewer_user_id').references(() => users.id),
    assessmentOutcome: varchar('assessment_outcome', { length: 32 }).notNull(),
    assessmentStatus: varchar('assessment_status', { length: 32 }).notNull(),
    riskClassification: varchar('risk_classification', { length: 24 }).notNull(),
    findingsSummary: text('findings_summary').notNull().default(''),
    requiredActions: text('required_actions').notNull().default(''),
    reviewerComments: text('reviewer_comments').notNull().default(''),
    pillarDataJson: jsonb('pillar_data_json').notNull().default({}),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_assessment_history_app').on(table.applicationId, table.pillarDomain)],
);

export const listingPillarFindings = pgTable(
  'listing_pillar_findings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    pillarDomain: varchar('pillar_domain', { length: 24 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description').notNull(),
    severity: varchar('severity', { length: 24 }).notNull(),
    evidenceRef: text('evidence_ref').notNull().default(''),
    mitigationRequirement: text('mitigation_requirement').notNull().default(''),
    findingStatus: varchar('finding_status', { length: 24 }).notNull().default('OPEN'),
    identifiedByUserId: uuid('identified_by_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_pillar_findings_app').on(table.applicationId, table.pillarDomain),
    check('chk_finding_severity', sql`${table.severity} IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL')`),
  ],
);

export const listingAssessmentEvidence = pgTable(
  'listing_assessment_evidence',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    pillarDomain: varchar('pillar_domain', { length: 24 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    evidenceType: varchar('evidence_type', { length: 32 }).notNull(),
    documentMetadataId: uuid('document_metadata_id').references(() => documentMetadata.id),
    referenceUri: text('reference_uri').notNull().default(''),
    verificationState: varchar('verification_state', { length: 32 }).notNull().default('APPLICANT_PROVIDED'),
    notes: text('notes').notNull().default(''),
    recordedByUserId: uuid('recorded_by_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_assessment_evidence_app').on(table.applicationId, table.pillarDomain)],
);

export const listingClarificationRequests = pgTable(
  'listing_clarification_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    pillarDomain: varchar('pillar_domain', { length: 24 }).notNull(),
    subject: varchar('subject', { length: 200 }).notNull(),
    questionText: text('question_text').notNull(),
    missingInfoExplanation: text('missing_info_explanation').notNull().default(''),
    requiredDocumentType: varchar('required_document_type', { length: 120 }).notNull().default(''),
    isMandatory: boolean('is_mandatory').notNull().default(true),
    deadlineAt: timestamp('deadline_at', { withTimezone: true }),
    requestStatus: varchar('request_status', { length: 24 }).notNull().default('OPEN'),
    requestedByUserId: uuid('requested_by_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_clarifications_app').on(table.applicationId, table.requestStatus)],
);

export const listingClarificationResponses = pgTable(
  'listing_clarification_responses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clarificationRequestId: uuid('clarification_request_id')
      .notNull()
      .references(() => listingClarificationRequests.id, { onDelete: 'cascade' }),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    responseText: text('response_text').notNull(),
    attachedDocumentIds: jsonb('attached_document_ids').notNull().default([]),
    respondedByUserId: uuid('responded_by_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_clarification_responses_req').on(table.clarificationRequestId)],
);

export const listingRiskRegister = pgTable(
  'listing_risk_register',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    riskCode: varchar('risk_code', { length: 32 }).notNull(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    pillarDomain: varchar('pillar_domain', { length: 24 }).notNull(),
    riskCategory: varchar('risk_category', { length: 80 }).notNull(),
    description: text('description').notNull(),
    evidenceRef: text('evidence_ref').notNull().default(''),
    severity: varchar('severity', { length: 24 }).notNull(),
    identifiedByUserId: uuid('identified_by_user_id')
      .notNull()
      .references(() => users.id),
    identifiedAt: timestamp('identified_at', { withTimezone: true }).notNull().defaultNow(),
    mitigationRequirements: text('mitigation_requirements').notNull().default(''),
    responsibleParty: varchar('responsible_party', { length: 120 }).notNull().default(''),
    targetCompletionDate: timestamp('target_completion_date', { withTimezone: true }),
    riskStatus: varchar('risk_status', { length: 40 }).notNull().default('OPEN'),
    resolutionEvidence: text('resolution_evidence').notNull().default(''),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    residualAcceptedById: uuid('residual_accepted_by_id').references(() => users.id),
    residualAcceptanceRationale: text('residual_acceptance_rationale'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_risk_register_app').on(table.applicationId, table.riskStatus),
    check('chk_risk_severity', sql`${table.severity} IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL')`),
    check(
      'chk_risk_status',
      sql`${table.riskStatus} IN ('OPEN', 'MITIGATION_REQUIRED', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'RESOLVED', 'ACCEPTED_BY_AUTHORIZED_COMMITTEE', 'REJECTED')`,
    ),
  ],
);

export const listingRemediationActions = pgTable(
  'listing_remediation_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    riskId: uuid('risk_id')
      .notNull()
      .references(() => listingRiskRegister.id, { onDelete: 'cascade' }),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    actionTitle: varchar('action_title', { length: 200 }).notNull(),
    actionDetails: text('action_details').notNull().default(''),
    responsibleParty: varchar('responsible_party', { length: 120 }).notNull().default(''),
    dueDate: timestamp('due_date', { withTimezone: true }),
    actionStatus: varchar('action_status', { length: 32 }).notNull().default('PENDING'),
    completionEvidence: text('completion_evidence').notNull().default(''),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_remediation_risk').on(table.riskId, table.applicationId)],
);

export const listingCommitteePolicies = pgTable('listing_committee_policies', {
  id: uuid('id').primaryKey().defaultRandom(),
  policyCode: varchar('policy_code', { length: 48 }).notNull().unique(),
  minQuorumCount: integer('min_quorum_count').notNull(),
  requiredApprovalPct: integer('required_approval_pct').notNull(),
  allowConditionalApproval: boolean('allow_conditional_approval').notNull().default(true),
  requireConflictRecusal: boolean('require_conflict_recusal').notNull().default(true),
  requireAllFivePillarsPass: boolean('require_all_five_pillars_pass').notNull().default(true),
  updatedByUserId: uuid('updated_by_user_id').references(() => users.id),
  updateReason: text('update_reason').notNull().default('Configured institutional listing governance policy'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const listingConflictsOfInterest = pgTable(
  'listing_conflicts_of_interest',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    roleContext: varchar('role_context', { length: 48 }).notNull(),
    hasConflict: boolean('has_conflict').notNull().default(false),
    conflictDetails: text('conflict_details').notNull().default(''),
    recusalRequired: boolean('recusal_required').notNull().default(false),
    declaredAt: timestamp('declared_at', { withTimezone: true }).notNull().defaultNow(),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('uq_coi_app_user').on(table.applicationId, table.userId)],
);

export const listingCommitteeVotes = pgTable(
  'listing_committee_votes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    decisionVersion: integer('decision_version').notNull().default(1),
    memberUserId: uuid('member_user_id')
      .notNull()
      .references(() => users.id),
    voteChoice: varchar('vote_choice', { length: 32 }).notNull(),
    rationale: text('rationale').notNull(),
    evidenceRefsJson: jsonb('evidence_refs_json').notNull().default([]),
    conditionsText: text('conditions_text').notNull().default(''),
    recused: boolean('recused').notNull().default(false),
    votedAt: timestamp('voted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_committee_vote').on(table.applicationId, table.decisionVersion, table.memberUserId),
    check(
      'chk_committee_vote_choice',
      sql`${table.voteChoice} IN ('APPROVE', 'APPROVE_WITH_CONDITIONS', 'REJECT', 'DEFER', 'REQUEST_MORE_INFORMATION')`,
    ),
  ],
);

export const listingDecisions = pgTable(
  'listing_decisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    decisionVersion: integer('decision_version').notNull(),
    decisionType: varchar('decision_type', { length: 32 }).notNull(),
    rationale: text('rationale').notNull(),
    evidenceRefsJson: jsonb('evidence_refs_json').notNull().default([]),
    conditionsJson: jsonb('conditions_json').notNull().default([]),
    quorumRequired: integer('quorum_required').notNull(),
    quorumPresent: integer('quorum_present').notNull(),
    voteSummaryJson: jsonb('vote_summary_json').notNull(),
    decidedByUserId: uuid('decided_by_user_id')
      .notNull()
      .references(() => users.id),
    supersedesDecisionId: uuid('supersedes_decision_id'),
    decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_listing_decision_version').on(table.applicationId, table.decisionVersion),
    check(
      'chk_listing_decision_type',
      sql`${table.decisionType} IN ('APPROVE', 'APPROVE_WITH_CONDITIONS', 'REJECT', 'DEFER', 'REQUEST_MORE_INFORMATION')`,
    ),
  ],
);

export const listingApplicationStatusHistory = pgTable(
  'listing_application_status_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => listingApplications.id, { onDelete: 'cascade' }),
    previousStatus: varchar('previous_status', { length: 40 }),
    newStatus: varchar('new_status', { length: 40 }).notNull(),
    changedByUserId: uuid('changed_by_user_id').references(() => users.id),
    reason: text('reason').notNull(),
    metadataJson: jsonb('metadata_json'),
    changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_app_status_history').on(table.applicationId, table.changedAt)],
);

export const appNotifications = pgTable(
  'app_notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recipientUserId: uuid('recipient_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    applicationId: uuid('application_id').references(() => listingApplications.id, { onDelete: 'cascade' }),
    notificationType: varchar('notification_type', { length: 48 }).notNull(),
    titleEn: varchar('title_en', { length: 200 }).notNull(),
    titleAr: varchar('title_ar', { length: 200 }).notNull(),
    bodyEn: text('body_en').notNull(),
    bodyAr: text('body_ar').notNull(),
    deliveryChannel: varchar('delivery_channel', { length: 32 }).notNull().default('IN_APP_ONLY'),
    emailConfigured: boolean('email_configured').notNull().default(false),
    isRead: boolean('is_read').notNull().default(false),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_app_notifications_recipient').on(table.recipientUserId, table.isRead, table.createdAt)],
);

// ----------------------------------------------------------------------------
// 6. SPOT-ONLY MARKETS, DEMO SPOT ORDERS & PHASE 5 CUSTOMER PORTFOLIO (DEMO_ONLY ISOLATED)
// ----------------------------------------------------------------------------
export const spotMarkets = pgTable(
  'spot_markets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    symbolPair: varchar('symbol_pair', { length: 24 }).notNull(),
    baseAssetSymbol: varchar('base_asset_symbol', { length: 16 }).notNull(),
    quoteAssetSymbol: varchar('quote_asset_symbol', { length: 16 }).notNull(),
    halalCertificateId: uuid('halal_certificate_id')
      .notNull()
      .references(() => halalCertificates.id),
    listingApplicationId: uuid('listing_application_id').references(() => listingApplications.id),
    marketMode: varchar('market_mode', { length: 24 }).notNull().default('DEMO_ONLY'),
    productType: varchar('product_type', { length: 16 }).notNull().default('SPOT'),
    activationStatus: varchar('activation_status', { length: 32 }).notNull().default('PENDING_ACTIVATION'),
    activatedByUserId: uuid('activated_by_user_id').references(() => users.id),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    activationNotes: text('activation_notes').notNull().default(''),
    isSimulatedBenchmark: boolean('is_simulated_benchmark').notNull().default(true),
    marketDataSource: varchar('market_data_source', { length: 64 }).notNull().default('SIMULATED_DEMO_REFERENCE'),
    referencePrice: numeric('reference_price', { precision: 24, scale: 8 }).notNull(),
    change24hPct: numeric('change_24h_pct', { precision: 10, scale: 4 }).notNull().default('0'),
    demoVolume24h: numeric('demo_volume_24h', { precision: 24, scale: 8 }).notNull().default('0'),
    high24h: numeric('high_24h', { precision: 24, scale: 8 }).notNull().default('0'),
    low24h: numeric('low_24h', { precision: 24, scale: 8 }).notNull().default('0'),
    priceSeriesJson: jsonb('price_series_json').notNull().default([]),
    minOrderQty: numeric('min_order_qty', { precision: 24, scale: 8 }).notNull(),
    priceTickSize: numeric('price_tick_size', { precision: 24, scale: 8 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_spot_markets_pair').on(table.symbolPair),
    index('idx_spot_markets_activation').on(table.activationStatus, table.marketMode),
    check('chk_spot_markets_type', sql`${table.productType} = 'SPOT'`),
    check('chk_spot_markets_demo_only', sql`${table.marketMode} = 'DEMO_ONLY'`),
    check(
      'chk_spot_markets_activation_status',
      sql`${table.activationStatus} IN ('PENDING_ACTIVATION', 'DEMO_ACTIVE', 'PAUSED', 'SUSPENDED', 'DELISTED')`,
    ),
    check('chk_spot_markets_simulated_flag', sql`${table.isSimulatedBenchmark} = TRUE`),
  ],
);

export const demoSpotOrders = pgTable(
  'demo_spot_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    spotMarketId: uuid('spot_market_id')
      .notNull()
      .references(() => spotMarkets.id),
    isDemo: boolean('is_demo').notNull().default(true),
    productType: varchar('product_type', { length: 16 }).notNull().default('SPOT'),
    side: varchar('side', { length: 4 }).notNull(),
    orderType: varchar('order_type', { length: 8 }).notNull(),
    limitPrice: numeric('limit_price', { precision: 24, scale: 8 }),
    executionPrice: numeric('execution_price', { precision: 24, scale: 8 }).notNull(),
    quantity: numeric('quantity', { precision: 24, scale: 8 }).notNull(),
    filledQuantity: numeric('filled_quantity', { precision: 24, scale: 8 }).notNull().default('0'),
    notionalDemoValue: numeric('notional_demo_value', { precision: 24, scale: 8 }).notNull(),
    reservedNotionalDemo: numeric('reserved_notional_demo', { precision: 24, scale: 8 }).notNull().default('0'),
    reservedBaseQty: numeric('reserved_base_qty', { precision: 24, scale: 8 }).notNull().default('0'),
    demoStatus: varchar('demo_status', { length: 24 }).notNull().default('DEMO_ACCEPTED'),
    filledAt: timestamp('filled_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancellationReason: text('cancellation_reason').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_demo_orders_user').on(table.userId, table.createdAt),
    index('idx_demo_orders_user_status').on(table.userId, table.demoStatus, table.createdAt),
    check('chk_demo_order_is_demo', sql`${table.isDemo} = TRUE`),
    check('chk_demo_order_spot_only', sql`${table.productType} = 'SPOT'`),
    check('chk_demo_order_qty_pos', sql`${table.quantity} > 0`),
    check(
      'chk_demo_order_status_enum',
      sql`${table.demoStatus} IN ('DEMO_OPEN', 'DEMO_ACCEPTED', 'DEMO_FILLED', 'DEMO_CANCELLED', 'DEMO_REJECTED')`,
    ),
  ],
);

export const demoAccountBalances = pgTable(
  'demo_account_balances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    assetSymbol: varchar('asset_symbol', { length: 24 }).notNull(),
    availableBalance: numeric('available_balance', { precision: 24, scale: 8 }).notNull().default('0'),
    reservedBalance: numeric('reserved_balance', { precision: 24, scale: 8 }).notNull().default('0'),
    isSimulated: boolean('is_simulated').notNull().default(true),
    balanceLabel: varchar('balance_label', { length: 48 }).notNull().default('SIMULATED_DEMO_ONLY'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_demo_balance_user_asset').on(table.userId, table.assetSymbol),
    index('idx_demo_balances_user').on(table.userId),
    check('chk_demo_balance_simulated', sql`${table.isSimulated} = TRUE`),
    check('chk_demo_balance_nonneg', sql`${table.availableBalance} >= 0 AND ${table.reservedBalance} >= 0`),
  ],
);

export const demoPortfolioTransactions = pgTable(
  'demo_portfolio_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    spotMarketId: uuid('spot_market_id').references(() => spotMarkets.id),
    demoOrderId: uuid('demo_order_id').references(() => demoSpotOrders.id),
    txType: varchar('tx_type', { length: 36 }).notNull(),
    assetSymbol: varchar('asset_symbol', { length: 24 }).notNull(),
    amount: numeric('amount', { precision: 24, scale: 8 }).notNull(),
    balanceAfter: numeric('balance_after', { precision: 24, scale: 8 }).notNull(),
    isSimulated: boolean('is_simulated').notNull().default(true),
    referenceNote: text('reference_note').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_demo_portfolio_tx_user').on(table.userId, table.createdAt),
    check('chk_demo_tx_simulated', sql`${table.isSimulated} = TRUE`),
    check(
      'chk_demo_tx_type',
      sql`${table.txType} IN ('SIMULATED_INITIAL_CREDIT', 'SIMULATED_RESET_CREDIT', 'ORDER_RESERVE', 'ORDER_CANCEL_RELEASE', 'ORDER_FILL_DEBIT', 'ORDER_FILL_CREDIT')`,
    ),
  ],
);

export const customerWatchlists = pgTable(
  'customer_watchlists',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    spotMarketId: uuid('spot_market_id')
      .notNull()
      .references(() => spotMarkets.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_customer_watchlist_user_market').on(table.userId, table.spotMarketId),
    index('idx_customer_watchlists_user').on(table.userId),
  ],
);

export const customerProfilesPreferences = pgTable('customer_profiles_preferences', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  defaultQuoteCurrency: varchar('default_quote_currency', { length: 16 }).notNull().default('USDC'),
  orderFillNotifications: boolean('order_fill_notifications').notNull().default(true),
  certificateStatusAlerts: boolean('certificate_status_alerts').notNull().default(true),
  securityAlerts: boolean('security_alerts').notNull().default(true),
  demoAcknowledgedAt: timestamp('demo_acknowledged_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ----------------------------------------------------------------------------
// 7. AI ADVISORY LOGS (STRICTLY NON-AUTHORITATIVE)
// ----------------------------------------------------------------------------
export const aiAdvisoryLogs = pgTable(
  'ai_advisory_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestedByUserId: uuid('requested_by_user_id')
      .notNull()
      .references(() => users.id),
    domainContext: varchar('domain_context', { length: 48 }).notNull(),
    modelIdentifier: varchar('model_identifier', { length: 64 }).notNull(),
    promptDigest: char('prompt_digest', { length: 64 }).notNull(),
    advisoryOutput: text('advisory_output').notNull(),
    isAuthoritative: boolean('is_authoritative').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('chk_ai_non_authoritative', sql`${table.isAuthoritative} = FALSE`)],
);

// ----------------------------------------------------------------------------
// 8. APPEND-ONLY IMMUTABLE AUDIT LOGS
// ----------------------------------------------------------------------------
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    eventUuid: uuid('event_uuid').notNull().defaultRandom(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    actorFirebaseUid: varchar('actor_firebase_uid', { length: 128 }),
    actorRoleCode: varchar('actor_role_code', { length: 48 }).notNull(),
    moduleBoundary: varchar('module_boundary', { length: 48 }).notNull(),
    actionName: varchar('action_name', { length: 96 }).notNull(),
    targetEntityType: varchar('target_entity_type', { length: 48 }).notNull(),
    targetEntityId: varchar('target_entity_id', { length: 128 }).notNull(),
    outcome: varchar('outcome', { length: 16 }).notNull(),
    justification: text('justification'),
    previousValues: jsonb('previous_values'),
    newValues: jsonb('new_values'),
    ipAddress: inet('ip_address'),
    requestCorrelationId: uuid('request_correlation_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_audit_event_uuid').on(table.eventUuid),
    index('idx_audit_actor').on(table.actorUserId, table.createdAt),
    index('idx_audit_entity').on(table.targetEntityType, table.targetEntityId),
  ],
);

// ----------------------------------------------------------------------------
// 9. PHASE 2 PUBLIC LEAD CAPTURE & INQUIRY WORKFLOWS
// ----------------------------------------------------------------------------
export const generalInquiries = pgTable(
  'general_inquiries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    category: varchar('category', { length: 48 }).notNull(),
    fullName: varchar('full_name', { length: 160 }).notNull(),
    businessEmail: varchar('business_email', { length: 255 }).notNull(),
    organizationName: varchar('organization_name', { length: 160 }).notNull().default(''),
    country: varchar('country', { length: 100 }).notNull(),
    subject: varchar('subject', { length: 200 }).notNull(),
    message: text('message').notNull(),
    privacyConsent: boolean('privacy_consent').notNull(),
    locale: varchar('locale', { length: 5 }).notNull().default('en'),
    reviewStatus: varchar('review_status', { length: 32 }).notNull().default('SUBMITTED'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
    reviewNotes: text('review_notes'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    requestCorrelationId: uuid('request_correlation_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_general_inquiries_status_created').on(table.reviewStatus, table.createdAt),
    check('chk_general_inquiry_consent', sql`${table.privacyConsent} = TRUE`),
    check(
      'chk_general_inquiry_category',
      sql`${table.category} IN ('GENERAL', 'PROJECT_LISTING', 'INSTITUTIONAL_PARTNERSHIP', 'LIQUIDITY_TECH', 'MEDIA_OTHER')`,
    ),
    check(
      'chk_general_inquiry_status',
      sql`${table.reviewStatus} IN ('SUBMITTED', 'UNDER_REVIEW', 'RESPONDED', 'ARCHIVED')`,
    ),
  ],
);

export const projectInterestInquiries = pgTable(
  'project_interest_inquiries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectLegalName: varchar('project_legal_name', { length: 200 }).notNull(),
    projectWebsite: varchar('project_website', { length: 300 }).notNull(),
    contactPersonName: varchar('contact_person_name', { length: 160 }).notNull(),
    businessEmail: varchar('business_email', { length: 255 }).notNull(),
    countryOfIncorporation: varchar('country_of_incorporation', { length: 100 }).notNull(),
    projectDescription: text('project_description').notNull(),
    tokenName: varchar('token_name', { length: 120 }).notNull(),
    tokenSymbol: varchar('token_symbol', { length: 24 }).notNull(),
    blockchainNetwork: varchar('blockchain_network', { length: 80 }).notNull(),
    tokenContractAddress: varchar('token_contract_address', { length: 160 }).notNull(),
    halalCertificateStatus: varchar('halal_certificate_status', { length: 48 }).notNull(),
    certificateId: varchar('certificate_id', { length: 80 }).notNull().default(''),
    additionalInformation: text('additional_information').notNull().default(''),
    privacyConsent: boolean('privacy_consent').notNull(),
    locale: varchar('locale', { length: 5 }).notNull().default('en'),
    reviewStatus: varchar('review_status', { length: 32 }).notNull().default('SUBMITTED'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
    reviewNotes: text('review_notes'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    requestCorrelationId: uuid('request_correlation_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_project_interest_status_created').on(table.reviewStatus, table.createdAt),
    check('chk_project_interest_consent', sql`${table.privacyConsent} = TRUE`),
    check(
      'chk_project_interest_cert_status',
      sql`${table.halalCertificateStatus} IN ('CERTIFIED_ACTIVE', 'APPLICATION_IN_PROGRESS', 'NOT_YET_APPLIED', 'EXPIRED_OR_PENDING_RENEWAL')`,
    ),
    check(
      'chk_project_interest_review_status',
      sql`${table.reviewStatus} IN ('SUBMITTED', 'UNDER_REVIEW', 'RESPONDED', 'ARCHIVED')`,
    ),
  ],
);

export const institutionalPartnershipInquiries = pgTable(
  'institutional_partnership_inquiries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationName: varchar('organization_name', { length: 200 }).notNull(),
    contactName: varchar('contact_name', { length: 160 }).notNull(),
    businessEmail: varchar('business_email', { length: 255 }).notNull(),
    country: varchar('country', { length: 100 }).notNull(),
    organizationType: varchar('organization_type', { length: 64 }).notNull(),
    partnershipInterest: varchar('partnership_interest', { length: 80 }).notNull(),
    message: text('message').notNull(),
    privacyConsent: boolean('privacy_consent').notNull(),
    locale: varchar('locale', { length: 5 }).notNull().default('en'),
    reviewStatus: varchar('review_status', { length: 32 }).notNull().default('SUBMITTED'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
    reviewNotes: text('review_notes'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    requestCorrelationId: uuid('request_correlation_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_institutional_inquiries_status_created').on(table.reviewStatus, table.createdAt),
    check('chk_institutional_inquiry_consent', sql`${table.privacyConsent} = TRUE`),
    check(
      'chk_institutional_inquiry_org_type',
      sql`${table.organizationType} IN ('LIQUIDITY_PROVIDER', 'CUSTODY_INFRASTRUCTURE', 'FINANCIAL_INSTITUTION', 'TECHNOLOGY_VENDOR', 'RESEARCH_EDUCATION', 'OTHER')`,
    ),
    check(
      'chk_institutional_inquiry_interest',
      sql`${table.partnershipInterest} IN ('LIQUIDITY_PARTNERSHIP', 'INFRASTRUCTURE_TECHNOLOGY', 'INSTITUTIONAL_ONBOARDING', 'ECOSYSTEM_RESEARCH', 'OTHER')`,
    ),
    check(
      'chk_institutional_inquiry_status',
      sql`${table.reviewStatus} IN ('SUBMITTED', 'UNDER_REVIEW', 'RESPONDED', 'ARCHIVED')`,
    ),
  ],
);

// ----------------------------------------------------------------------------
// PHASE 7: EXTERNAL PROVIDER INTEGRATIONS & WEBHOOKS
// ----------------------------------------------------------------------------
export const providerIntegrationsConfig = pgTable(
  'provider_integrations_config',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    providerKey: varchar('provider_key', { length: 64 }).notNull().unique(),
    providerName: varchar('provider_name', { length: 128 }).notNull(),
    category: varchar('category', { length: 32 }).notNull(),
    environment: varchar('environment', { length: 16 }).notNull().default('SANDBOX'),
    isEnabled: boolean('is_enabled').notNull().default(false),
    isConfigured: boolean('is_configured').notNull().default(false),
    baseUrl: varchar('base_url', { length: 255 }),
    rateLimitPerMinute: integer('rate_limit_per_minute').notNull().default(60),
    timeoutMs: integer('timeout_ms').notNull().default(5000),
    lastHealthStatus: varchar('last_health_status', { length: 32 }).default('UNTESTED'),
    lastTestedAt: timestamp('last_tested_at', { withTimezone: true }),
    lastErrorMessage: text('last_error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_provider_key').on(table.providerKey),
    index('idx_provider_category').on(table.category),
  ],
);

export const providerIntegrationEvents = pgTable(
  'provider_integration_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    providerKey: varchar('provider_key', { length: 64 }).notNull(),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    status: varchar('status', { length: 32 }).notNull(),
    latencyMs: integer('latency_ms').default(0),
    requestPayload: jsonb('request_payload'),
    responsePayload: jsonb('response_payload'),
    errorMessage: text('error_message'),
    correlationId: varchar('correlation_id', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_provider_events_key_created').on(table.providerKey, table.createdAt),
  ],
);

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    providerKey: varchar('provider_key', { length: 64 }).notNull(),
    endpointUrl: varchar('endpoint_url', { length: 255 }).notNull(),
    eventTopic: varchar('event_topic', { length: 64 }).notNull(),
    payloadJson: jsonb('payload_json').notNull(),
    signatureHeader: varchar('signature_header', { length: 128 }),
    deliveryStatus: varchar('delivery_status', { length: 32 }).notNull().default('PENDING'),
    attempts: integer('attempts').notNull().default(0),
    lastResponseCode: integer('last_response_code'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_webhook_deliveries_status').on(table.deliveryStatus, table.createdAt),
  ],
);

// ----------------------------------------------------------------------------
// PHASE 9: PILOT DEFECTS & OPERATIONAL GOVERNANCE
// ----------------------------------------------------------------------------
export const pilotDefectsIncidents = pgTable(
  'pilot_defects_incidents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    issueReference: varchar('issue_reference', { length: 32 }).notNull().unique(),
    title: varchar('title', { length: 200 }).notNull(),
    severity: varchar('severity', { length: 16 }).notNull(), // 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'
    status: varchar('status', { length: 24 }).notNull().default('RESOLVED'), // 'OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'
    affectedComponent: varchar('affected_component', { length: 64 }).notNull(),
    affectedWorkflow: varchar('affected_workflow', { length: 64 }).notNull(),
    reproductionSteps: text('reproduction_steps').notNull(),
    remediationNotes: text('remediation_notes').notNull(),
    assignedOwner: varchar('assigned_owner', { length: 100 }).notNull(),
    retestingEvidence: text('retesting_evidence').notNull(),
    isPilotBlocker: boolean('is_pilot_blocker').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_pilot_issue_reference').on(table.issueReference),
    index('idx_pilot_defect_severity').on(table.severity, table.status),
  ],
);



