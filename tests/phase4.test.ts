import 'dotenv/config';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { getDb, getPool } from '../src/db/index.ts';
import {
  aiAdvisoryLogs,
  applicantOrganizations,
  auditLogs,
  certificateStatusHistory,
  documentMetadata,
  halalCertificates,
  listingApplications,
  listingCommitteePolicies,
  listingDecisions,
  rolePermissions,
  spotMarkets,
  userRoles,
  users,
} from '../src/db/schema.ts';
import { evaluateListingEligibility } from '../src/server/services/certificateService.ts';
import {
  castCommitteeVote,
  declareConflictOfInterest,
  getDefaultCommitteePolicy,
  recordCommitteeDecision,
} from '../src/server/services/committeeGovernanceService.ts';
import {
  addAssessmentEvidence,
  addPillarFinding,
  assignPillarReviewer,
  createClarificationRequest,
  createRiskRecord,
  respondToClarificationRequest,
  updatePillarAssessment,
  updatePillarFindingStatus,
  updateRiskRecord,
} from '../src/server/services/dueDiligenceService.ts';
import { generatePhase4ApplicationAdvisory } from '../src/server/services/geminiAdvisory.ts';
import {
  addBeneficialOwner,
  addJurisdictionDeclaration,
  addTeamMember,
  amendSubmittedApplication,
  assertApplicationAccess,
  attachApplicationDocument,
  createDraftApplication,
  getApplicationDetailForContext,
  ServiceError,
  submitApplication,
  transitionApplicationWorkflowStatus,
  updateDraftApplication,
} from '../src/server/services/listingPortalService.ts';
import { revalidateApplicationsForCertificate } from '../src/server/services/listingWorkflowService.ts';
import { buildPrivateObjectKey, validateDocumentMetadataInput } from '../src/server/services/objectStorage.ts';
import type { SyncedAuthIdentity } from '../src/server/services/userSyncService.ts';
import type { RoleCode } from '../src/shared/types/domain.ts';

async function loadRolePermissions(roleCodes: RoleCode[]): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .select({ permissionCode: rolePermissions.permissionCode })
    .from(rolePermissions)
    .where(inArray(rolePermissions.roleCode, roleCodes));
  return Array.from(new Set(rows.map((r) => r.permissionCode)));
}

async function createSyntheticUser(emailPrefix: string, roleCodes: RoleCode[]): Promise<SyncedAuthIdentity> {
  const db = getDb();
  const suffix = crypto.randomBytes(4).toString('hex');
  const email = `${emailPrefix}.${suffix}@test.halalexchange.local`;
  const firebaseUid = `test_uid_${suffix}_${Date.now()}`;
  const [userRow] = await db
    .insert(users)
    .values({
      firebaseUid,
      email,
      emailVerified: true,
      fullName: `Test ${emailPrefix}`,
      preferredLocale: 'en',
      accountStatus: 'ACTIVE',
    })
    .returning();

  for (const rc of roleCodes) {
    await db.insert(userRoles).values({
      userId: userRow.id,
      roleCode: rc,
      grantReason: 'Automated Phase 4 test user fixture',
    });
  }

  const permissions = await loadRolePermissions(roleCodes);
  return {
    user: {
      id: userRow.id,
      firebaseUid: userRow.firebaseUid,
      email: userRow.email,
      emailVerified: true,
      fullName: userRow.fullName,
      preferredLocale: 'en',
      accountStatus: 'ACTIVE',
    },
    roles: roleCodes,
    permissions,
    isNewRegistration: false,
  };
}

const META = { ipAddress: '127.0.0.1', correlationId: crypto.randomUUID() };

async function runTests() {
  const db = getDb();
  const pool = getPool();

  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdCertIds: string[] = [];
  const createdAppIds: string[] = [];
  const createdDocIds: string[] = [];

  const initialSpotMarkets = await db.select({ id: spotMarkets.id }).from(spotMarkets);

  console.log('--- Phase 4 Automated Test Suite Starting ---');

  try {
    // Provision isolated test users per role (never modifying production users!)
    const applicantA = await createSyntheticUser('applicant_a', ['PROJECT_APPLICANT']);
    const applicantB = await createSyntheticUser('applicant_b', ['PROJECT_APPLICANT']);
    const listingAdmin = await createSyntheticUser('listing_admin', ['LISTING_ADMIN']);
    const shariaRev = await createSyntheticUser('sharia_rev', ['SHARIA_REVIEWER']);
    const techRev = await createSyntheticUser('tech_rev', ['TECHNICAL_REVIEWER']);
    const legalRev = await createSyntheticUser('legal_rev', ['LEGAL_REVIEWER']);
    const secRev = await createSyntheticUser('sec_rev', ['SECURITY_REVIEWER']);
    const mktRev = await createSyntheticUser('mkt_rev', ['MARKET_RISK_REVIEWER']);
    const committee1 = await createSyntheticUser('committee_1', ['LISTING_COMMITTEE_MEMBER']);
    const committee2 = await createSyntheticUser('committee_2', ['LISTING_COMMITTEE_MEMBER']);

    createdUserIds.push(
      applicantA.user.id,
      applicantB.user.id,
      listingAdmin.user.id,
      shariaRev.user.id,
      techRev.user.id,
      legalRev.user.id,
      secRev.user.id,
      mktRev.user.id,
      committee1.user.id,
      committee2.user.id,
    );

    const testSymbol = `TKN${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const validContract = `0x${crypto.randomBytes(20).toString('hex')}`;
    const now = new Date();
    const nextYear = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    const lastMonth = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    // 1. Seed verified platform cert, external cert, and expired cert
    const [validCert] = await db
      .insert(halalCertificates)
      .values({
        externalCertNumber: `HCP-P4TEST-${testSymbol}`,
        issuerPlatform: 'HALAL_CERTIFICATION_PLATFORM',
        certificateTitle: `${testSymbol} Sharia Certificate`,
        certificateVersion: 1,
        methodologyVersion: 'SHARIA-STD-2026-V1',
        projectName: `${testSymbol} Protocol`,
        projectWebsite: 'https://protocol.example.org',
        projectDescription: 'Sharia-certified spot utility protocol for Phase 4 tests.',
        countryOfIncorporation: 'United Arab Emirates',
        contactInfo: 'compliance@protocol.example.org',
        assetSymbol: testSymbol,
        assetNameEn: `${testSymbol} Token`,
        assetNameAr: testSymbol,
        blockchainNetwork: 'Ethereum',
        contractAddress: validContract,
        tokenType: 'ERC-20',
        decimals: 18,
        shariaStandardRef: 'AAOIFI-CRYPTO-01',
        certStatus: 'VERIFIED',
        humanVerificationStatus: 'VERIFIED_GENUINE',
        documentSha256Digest: crypto.createHash('sha256').update(testSymbol).digest('hex'),
        issuedAt: now,
        validUntil: nextYear,
        registeredByUserId: listingAdmin.user.id,
        verifiedByUserId: shariaRev.user.id,
        verifiedAt: now,
      })
      .returning();
    createdCertIds.push(validCert.id);

    // DB CHECK constraint enforces HALAL_CERTIFICATION_PLATFORM exclusively
    await assert.rejects(
      () =>
        db.insert(halalCertificates).values({
          externalCertNumber: `EXT-THIRD-${testSymbol}`,
          issuerPlatform: 'EXTERNAL_UNRECOGNIZED',
          certificateTitle: 'External Cert',
          projectName: `${testSymbol} External`,
          assetSymbol: `${testSymbol}X`,
          assetNameEn: `${testSymbol} External`,
          assetNameAr: `${testSymbol}`,
          blockchainNetwork: 'Ethereum',
          contractAddress: validContract,
          shariaStandardRef: 'EXT-01',
          certStatus: 'VERIFIED',
          humanVerificationStatus: 'VERIFIED_GENUINE',
          documentSha256Digest: crypto.createHash('sha256').update('ext').digest('hex'),
          issuedAt: now,
          validUntil: nextYear,
          registeredByUserId: listingAdmin.user.id,
        }),
      (err: unknown) => {
        const cause = (err as { cause?: { constraint?: string; message?: string } })?.cause;
        return (
          cause?.constraint === 'chk_issuer_platform' ||
          /chk_issuer_platform|check constraint/i.test(String(cause?.message ?? err))
        );
      },
      'DB check constraint must reject external issuer certificates',
    );

    const [expiredCert] = await db
      .insert(halalCertificates)
      .values({
        externalCertNumber: `HCP-EXP-${testSymbol}`,
        issuerPlatform: 'HALAL_CERTIFICATION_PLATFORM',
        certificateTitle: 'Expired Cert',
        projectName: `${testSymbol} Expired`,
        assetSymbol: `${testSymbol}E`,
        assetNameEn: `${testSymbol} Expired`,
        assetNameAr: `${testSymbol}`,
        blockchainNetwork: 'Ethereum',
        contractAddress: validContract,
        shariaStandardRef: 'AAOIFI-01',
        certStatus: 'VERIFIED',
        humanVerificationStatus: 'VERIFIED_GENUINE',
        documentSha256Digest: crypto.createHash('sha256').update('exp').digest('hex'),
        issuedAt: lastMonth,
        validUntil: lastMonth,
        registeredByUserId: listingAdmin.user.id,
      })
      .returning();
    createdCertIds.push(expiredCert.id);

    // CERTIFICATE TESTS
    const elValid = await evaluateListingEligibility({
      externalCertNumber: validCert.externalCertNumber,
      assetSymbol: testSymbol,
      blockchainNetwork: 'Ethereum',
      contractAddress: validContract,
    });
    assert.equal(elValid.eligible, true, 'Platform verified cert should pass eligibility');

    const elExt = await evaluateListingEligibility({
      externalCertNumber: `EXT-THIRD-${testSymbol}`,
      assetSymbol: `${testSymbol}X`,
    });
    assert.equal(elExt.eligible, false, 'External/unregistered certificate must be rejected');

    const elWrongContract = await evaluateListingEligibility({
      externalCertNumber: validCert.externalCertNumber,
      assetSymbol: testSymbol,
      blockchainNetwork: 'Ethereum',
      contractAddress: '0x000000000000000000000000000000000000dead',
    });
    assert.equal(elWrongContract.eligible, false, 'Wrong contract address must be rejected');

    const elWrongNet = await evaluateListingEligibility({
      externalCertNumber: validCert.externalCertNumber,
      assetSymbol: testSymbol,
      blockchainNetwork: 'Solana',
      contractAddress: validContract,
    });
    assert.equal(elWrongNet.eligible, false, 'Wrong network must be rejected');

    const elExpired = await evaluateListingEligibility({
      externalCertNumber: expiredCert.externalCertNumber,
      assetSymbol: `${testSymbol}E`,
    });
    assert.equal(elExpired.eligible, false, 'Expired certificate must be blocked');
    console.log('[PASS] Certificate Eligibility & Phase 3 Gatekeeper Checks');

    // APPLICATION DRAFT, INCOMPLETE REJECTION & SUBMISSION TESTS
    const draftRes = await createDraftApplication(
      applicantA,
      {
        projectName: `${testSymbol} Protocol`,
        assetSymbol: testSymbol,
        blockchainNetwork: 'Ethereum',
        contractAddress: validContract,
        externalCertNumber: validCert.externalCertNumber,
      },
      META,
    );
    const appId = draftRes.application.id;
    createdAppIds.push(appId);
    if (draftRes.application.organizationId) createdOrgIds.push(draftRes.application.organizationId);
    assert.equal(draftRes.application.applicationStatus, 'DRAFT');

    // Organization Isolation / IDOR Check (applicantB must get 403)
    await assert.rejects(
      () => assertApplicationAccess(applicantB, appId),
      (err: unknown) => err instanceof ServiceError && err.statusCode === 403,
      'Unrelated organization must be blocked by org isolation',
    );

    // Incomplete submission must reject
    await assert.rejects(
      () => submitApplication(applicantA, appId, META),
      (err: unknown) => err instanceof ServiceError && err.code === 'INCOMPLETE_APPLICATION',
      'Incomplete 13-section application must fail formal submission',
    );

    // Complete all 13 sections, team, UBO, jurisdiction, and private document
    await addTeamMember(applicantA, appId, {
      fullName: 'Dr. Omar Tariq',
      roleTitle: 'Chief Executive Officer',
      country: 'UAE',
    });
    await addBeneficialOwner(applicantA, appId, {
      ownerName: 'Omar Tariq',
      ownershipPercentage: 51,
      nationality: 'UAE',
    });
    await addJurisdictionDeclaration(applicantA, appId, {
      jurisdictionCode: 'AE',
      jurisdictionName: 'United Arab Emirates',
      declarationType: 'OPERATING',
      regulatoryStatus: 'VARA Pre-Application',
    });

    const digest = crypto.createHash('sha256').update('pdf-bytes').digest('hex');
    const docCheck = validateDocumentMetadataInput({
      domainCategory: 'LISTING_WHITEPAPER',
      originalFileName: `${testSymbol}-whitepaper.pdf`,
      mimeType: 'application/pdf',
      fileSizeBytes: 20480,
      sha256Digest: digest,
    });
    assert.equal(docCheck.valid, true);

    const [docMeta] = await db
      .insert(documentMetadata)
      .values({
        ownerUserId: applicantA.user.id,
        domainCategory: 'LISTING_WHITEPAPER',
        originalFileName: docCheck.sanitizedFileName!,
        mimeType: 'application/pdf',
        fileSizeBytes: 20480,
        sha256Digest: digest,
        storageObjectKey: buildPrivateObjectKey('LISTING_WHITEPAPER', applicantA.user.id, docCheck.sanitizedFileName!),
        storageProviderState: 'METADATA_ONLY_UNPROVISIONED',
      })
      .returning();
    createdDocIds.push(docMeta.id);

    await attachApplicationDocument(
      applicantA,
      appId,
      {
        documentMetadataId: docMeta.id,
        sectionKey: 'supporting_documentation',
        documentRole: 'LISTING_WHITEPAPER',
      },
      META,
    );

    // Verify document ownership / cross-org block (applicantB rejected 403)
    await assert.rejects(
      () =>
        attachApplicationDocument(
          applicantB,
          appId,
          { documentMetadataId: docMeta.id, sectionKey: 'supporting_documentation' },
          META,
        ),
      (err: unknown) => err instanceof ServiceError && err.statusCode === 403,
      'Unrelated applicant cannot access or link another org document',
    );

    await updateDraftApplication(
      applicantA,
      appId,
      {
        projectWebsite: 'https://protocol.example.org',
        projectSummary: 'Institutional compliant spot asset protocol verified under AAOIFI standards.',
        tokenName: `${testSymbol} Utility Token`,
        totalSupply: '100000000',
        circulatingSupply: '25000000',
        accuracyDeclared: true,
        accuracyDeclarationName: 'Omar Tariq',
        sectionDataJson: {
          legalEntityName: `${testSymbol} Foundation Ltd`,
          registrationNumber: 'REG-2026-9910',
          countryOfIncorporation: 'United Arab Emirates',
          primaryContactEmail: 'legal@protocol.example.org',
          tokenUtility: 'Spot settlement and governance utility without lending or interest.',
          spotOnlyConfirmation: true,
          vestingScheduleSummary: '4-year linear team unlock with 1-year cliff.',
          contractStandard: 'ERC-20',
          upgradeabilityModel: 'Non-upgradeable immutable contract',
          mintBurnFreezePauseControls: 'Supply fixed at genesis; zero mint or freeze functions.',
          auditStatusDeclared: 'NO_AUDIT_PERFORMED',
          keyManagementArchitecture: '3-of-5 hardware multi-sig',
          regulatoryAuthorizationsClaimed: 'Exempt utility classification legal memo attached.',
          sanctionsScreeningProcedures: 'Automated OFAC & UN sanctions wallet screening.',
          existingTradingVenues: 'Spot DEX reference pool',
          holderConcentrationNotes: 'Top 10 wallets hold < 18% supply.',
          nonGuaranteeAcknowledged: true,
          demoModeAcknowledged: true,
          spotOnlyPolicyAcknowledged: true,
        },
      },
      META,
    );

    const submitted = await submitApplication(applicantA, appId, META);
    assert.equal(submitted.application.applicationStatus, 'SUBMITTED');
    assert.equal(submitted.application.applicationVersion, 2);

    // Post-submission silent edit lock check
    await assert.rejects(
      () => updateDraftApplication(applicantA, appId, { totalSupply: '999' }, META),
      (err: unknown) => err instanceof ServiceError && err.statusCode === 409,
      'Submitted application must reject silent edits',
    );

    // Formal amendment preserves prior snapshot (v3)
    const amended = await amendSubmittedApplication(
      applicantA,
      appId,
      { totalSupply: '100000000', changeReason: 'Confirming circulating figure formatting' },
      META,
    );
    assert.equal(amended.applicationVersion, 3);
    console.log('[PASS] 13-Section Draft/Submit, Org Isolation, Lock, Document Authz & Amendment');

    // WORKFLOW TRANSITIONS & INVALID TRANSITION TESTS
    await assert.rejects(
      () =>
        transitionApplicationWorkflowStatus(
          listingAdmin,
          appId,
          'APPROVED',
          'Attempt bypassing committee decision endpoint',
          META,
        ),
      (err: unknown) => err instanceof ServiceError && err.code === 'USE_COMMITTEE_DECISION_ENDPOINT',
      'Direct transition to APPROVED must be blocked',
    );

    await assert.rejects(
      () =>
        transitionApplicationWorkflowStatus(
          listingAdmin,
          appId,
          'COMMITTEE_REVIEW',
          'Invalid skip from SUBMITTED directly to COMMITTEE_REVIEW',
          META,
        ),
      (err: unknown) => err instanceof ServiceError && err.code === 'INVALID_STATUS_TRANSITION',
      'Invalid workflow state transition must reject',
    );

    await transitionApplicationWorkflowStatus(
      listingAdmin,
      appId,
      'INITIAL_SCREENING',
      'Initial screening started by listing administration',
      META,
    );
    await transitionApplicationWorkflowStatus(
      listingAdmin,
      appId,
      'UNDER_DUE_DILIGENCE',
      'Completeness check passed; advancing to five-pillar due diligence',
      META,
    );

    // Clarification two-way loop
    const clar = await createClarificationRequest(
      techRev,
      appId,
      {
        pillarDomain: 'TECHNICAL',
        subject: 'Confirm genesis owner renouncement',
        questionText: 'Please provide tx hash confirming admin owner privileges are renounced.',
        isMandatory: true,
      },
      META,
    );
    await respondToClarificationRequest(
      applicantA,
      appId,
      clar.id,
      { responseText: 'Confirmed ownership renounced in genesis block tx 0xabc123.' },
      META,
    );
    await transitionApplicationWorkflowStatus(
      listingAdmin,
      appId,
      'UNDER_DUE_DILIGENCE',
      'Applicant clarification response received; resuming pillar review',
      META,
    );
    console.log('[PASS] Workflow State Machine & Two-Way Clarification Flow');

    // FIVE-PILLAR ASSESSMENTS, CROSS-PILLAR RBAC, MISSING EVIDENCE & RISK GATES
    // UBO masking check: TECHNICAL_REVIEWER must have uboAccessMasked = true
    const detailAsTech = await getApplicationDetailForContext(techRev, appId);
    assert.equal(detailAsTech.uboAccessMasked, true, 'Technical reviewer must not view sensitive UBO records');
    const detailAsLegal = await getApplicationDetailForContext(legalRev, appId);
    assert.equal(detailAsLegal.uboAccessMasked, false, 'Legal reviewer has authorized UBO visibility');

    // Cross-pillar rejection check: techRev cannot edit SHARIA or LEGAL
    await assert.rejects(
      () =>
        updatePillarAssessment(
          techRev,
          appId,
          'LEGAL',
          { assessmentOutcome: 'PASS', findingsSummary: 'Unauthorized legal override attempt' },
          META,
        ),
      (err: unknown) => err instanceof ServiceError && err.statusCode === 403,
      'Cross-pillar modification must fail with 403 RBAC_FORBIDDEN',
    );

    // Assign reviewers & test missing evidence blocks PASS
    await assignPillarReviewer(listingAdmin, appId, { pillarDomain: 'SHARIA', reviewerUserId: shariaRev.user.id }, META);
    await assignPillarReviewer(listingAdmin, appId, { pillarDomain: 'TECHNICAL', reviewerUserId: techRev.user.id }, META);
    await assignPillarReviewer(listingAdmin, appId, { pillarDomain: 'LEGAL', reviewerUserId: legalRev.user.id }, META);
    await assignPillarReviewer(listingAdmin, appId, { pillarDomain: 'SECURITY', reviewerUserId: secRev.user.id }, META);
    await assignPillarReviewer(listingAdmin, appId, { pillarDomain: 'MARKET_RISK', reviewerUserId: mktRev.user.id }, META);

    await assert.rejects(
      () =>
        updatePillarAssessment(
          techRev,
          appId,
          'TECHNICAL',
          { assessmentOutcome: 'PASS', findingsSummary: 'Attempt passing technical pillar with zero evidence' },
          META,
        ),
      (err: unknown) => err instanceof ServiceError && err.code === 'EVIDENCE_REQUIRED_FOR_PASS',
      'Missing evidence cannot result in PASS',
    );

    // Also test Security NO_AUDIT_PERFORMED guard blocks PASS when no security evidence
    await assert.rejects(
      () =>
        updatePillarAssessment(
          secRev,
          appId,
          'SECURITY',
          { assessmentOutcome: 'PASS', findingsSummary: 'Attempt passing security without evidence when NO_AUDIT_PERFORMED' },
          META,
        ),
      (err: unknown) => err instanceof ServiceError && err.code === 'EVIDENCE_REQUIRED_FOR_PASS',
      'Security PASS blocked without recorded security evidence',
    );

    // Record real evidence for all pillars
    await addAssessmentEvidence(techRev, appId, 'TECHNICAL', { title: 'Bytecode Match', evidenceType: 'EXPLORER' }, META);
    await addAssessmentEvidence(legalRev, appId, 'LEGAL', { title: 'UAE Incorporation Extract', evidenceType: 'LEGAL' }, META);
    await addAssessmentEvidence(secRev, appId, 'SECURITY', { title: 'Manual Security Review & Multi-Sig Check', evidenceType: 'SECURITY' }, META);
    await addAssessmentEvidence(mktRev, appId, 'MARKET_RISK', { title: 'Liquidity Depth Snapshot', evidenceType: 'MARKET_DATA' }, META);

    // Add CRITICAL finding & CRITICAL risk and verify COMMITTEE_REVIEW entry is blocked
    const critFinding = await addPillarFinding(
      secRev,
      appId,
      'SECURITY',
      { title: 'Critical Signer Verification Pending', description: 'Verify hardware key custodians', severity: 'CRITICAL' },
      META,
    );
    const critRisk = await createRiskRecord(
      secRev,
      appId,
      {
        pillarDomain: 'SECURITY',
        riskCategory: 'SIGNER_CONTROLS',
        description: 'Hardware key quorum signers awaiting attestation',
        severity: 'CRITICAL',
        mitigationRequirements: 'Obtain multi-sig threshold attestation',
      },
      META,
    );

    // Mandatory Sharia risk cannot be waived via residual acceptance
    const shariaRisk = await createRiskRecord(
      shariaRev,
      appId,
      {
        pillarDomain: 'SHARIA',
        riskCategory: 'SHARIA_CERT_MONITORING',
        description: 'Monitor continuous Sharia compliance status',
        severity: 'LOW',
      },
      META,
    );
    // Verify separation of duties: LISTING_ADMIN cannot accept residual risk without listing:risk:accept_residual
    await assert.rejects(
      () =>
        updateRiskRecord(
          listingAdmin,
          appId,
          shariaRisk.id,
          {
            riskStatus: 'ACCEPTED_BY_AUTHORIZED_COMMITTEE',
            residualAcceptanceRationale: 'Trying residual acceptance without committee residual permission',
          },
          META,
        ),
      (err: unknown) => err instanceof ServiceError && err.code === 'RBAC_FORBIDDEN',
      'LISTING_ADMIN without listing:risk:accept_residual must receive RBAC_FORBIDDEN',
    );
    // Mandatory Sharia risk cannot be waived even by an authorized committee member
    await assert.rejects(
      () =>
        updateRiskRecord(
          committee2,
          appId,
          shariaRisk.id,
          {
            riskStatus: 'ACCEPTED_BY_AUTHORIZED_COMMITTEE',
            residualAcceptanceRationale: 'Trying to accept mandatory Sharia rule as residual exception',
          },
          META,
        ),
      (err: unknown) => err instanceof ServiceError && err.code === 'MANDATORY_REQUIREMENT_NON_WAIVABLE',
      'Mandatory Sharia requirements cannot be waived',
    );
    await updateRiskRecord(shariaRev, appId, shariaRisk.id, { riskStatus: 'RESOLVED', resolutionEvidence: 'Active cert verified' }, META);

    // Pass all 5 pillars cleanly
    await updatePillarAssessment(shariaRev, appId, 'SHARIA', { assessmentOutcome: 'PASS', findingsSummary: 'Verified active HCP cert and exact contract match' }, META);
    await updatePillarAssessment(techRev, appId, 'TECHNICAL', { assessmentOutcome: 'PASS', findingsSummary: 'Non-upgradeable ERC-20 validated' }, META);
    await updatePillarAssessment(legalRev, appId, 'LEGAL', { assessmentOutcome: 'PASS', findingsSummary: 'Legal entity, UBOs, and sanctions screening verified' }, META);
    await updatePillarAssessment(secRev, appId, 'SECURITY', { assessmentOutcome: 'PASS_WITH_CONDITIONS', findingsSummary: 'No external audit; verified multi-sig compensating controls' }, META);
    await updatePillarAssessment(mktRev, appId, 'MARKET_RISK', { assessmentOutcome: 'PASS', findingsSummary: 'Healthy supply dispersion verified' }, META);

    // Verify critical blockers prevent advancing to COMMITTEE_REVIEW
    await assert.rejects(
      () =>
        transitionApplicationWorkflowStatus(
          listingAdmin,
          appId,
          'COMMITTEE_REVIEW',
          'Attempt entering committee while CRITICAL blockers remain',
          META,
        ),
      (err: unknown) => err instanceof ServiceError && err.code === 'COMMITTEE_GATE_BLOCKED',
      'Open CRITICAL finding/risk must block entering COMMITTEE_REVIEW',
    );

    // Resolve critical finding & risk, then advance cleanly
    await updatePillarFindingStatus(secRev, appId, critFinding.id, 'RESOLVED', META);
    await updateRiskRecord(secRev, appId, critRisk.id, { riskStatus: 'RESOLVED', resolutionEvidence: 'Multi-sig signers verified' }, META);

    // Certificate suspension revalidation hook test!
    await revalidateApplicationsForCertificate({
      certificateId: validCert.id,
      newCertStatus: 'SUSPENDED',
      reason: 'Phase 4 test: simulating upstream certificate suspension',
      actorUserId: shariaRev.user.id,
    });
    const detailAfterSuspend = await getApplicationDetailForContext(listingAdmin, appId);
    assert.equal(detailAfterSuspend.application.applicationStatus, 'ON_HOLD');
    const shariaPillarAfterSuspend = detailAfterSuspend.pillarAssessments.find((p) => p.pillarDomain === 'SHARIA');
    assert.equal(shariaPillarAfterSuspend?.assessmentStatus, 'REQUIRES_REVALIDATION');

    // Restore Sharia PASS + advance into COMMITTEE_REVIEW
    await transitionApplicationWorkflowStatus(listingAdmin, appId, 'UNDER_DUE_DILIGENCE', 'Certificate restored in registry; resuming review', META);
    await updatePillarAssessment(shariaRev, appId, 'SHARIA', { assessmentOutcome: 'PASS', findingsSummary: 'Revalidated active HCP cert after restoration' }, META);
    await transitionApplicationWorkflowStatus(
      listingAdmin,
      appId,
      'COMMITTEE_REVIEW',
      'All five pillars completed and critical risks cleared for committee review',
      META,
    );
    console.log('[PASS] Five-Pillar Engine, UBO Masking, Risk Gates & Certificate Revalidation');

    // COMMITTEE GOVERNANCE: COI RECUSAL, QUORUM, CONDITIONS & IMMUTABLE DECISIONS
    await declareConflictOfInterest(committee1, appId, { hasConflict: true, conflictDetails: 'Advisory stake in ecosystem' }, META);
    await assert.rejects(
      () => castCommitteeVote(committee1, appId, { voteChoice: 'APPROVE', rationale: 'Conflicted vote attempt' }, META),
      (err: unknown) => err instanceof ServiceError && err.code === 'CONFLICT_OF_INTEREST_RECUSAL',
      'Recused committee member must be blocked from voting',
    );
    await assert.rejects(
      () =>
        recordCommitteeDecision(
          committee1,
          appId,
          { decisionType: 'APPROVE', rationale: 'Conflicted decision attempt', evidenceRefs: ['CERT-1'] },
          META,
        ),
      (err: unknown) => err instanceof ServiceError && err.code === 'CONFLICT_OF_INTEREST_RECUSAL',
      'Recused committee member must be blocked from deciding',
    );

    // Non-committee user cannot record committee decision
    await assert.rejects(
      () =>
        recordCommitteeDecision(
          applicantA,
          appId,
          { decisionType: 'APPROVE', rationale: 'Unauthorized applicant decision attempt', evidenceRefs: ['CERT-1'] },
          META,
        ),
      (err: unknown) => err instanceof ServiceError && err.statusCode === 403,
      'Applicant cannot decide own application',
    );

    // Separation of duties: LISTING_ADMIN cannot record formal committee decision
    await assert.rejects(
      () =>
        recordCommitteeDecision(
          listingAdmin,
          appId,
          {
            decisionType: 'APPROVE',
            rationale: 'Listing admin attempting to override committee decision authority',
            evidenceRefs: ['CERT-HCP'],
          },
          META,
        ),
      (err: unknown) => err instanceof ServiceError && err.code === 'RBAC_FORBIDDEN',
      'LISTING_ADMIN cannot unilaterally record formal committee decision',
    );

    // Cast valid votes meeting quorum (default policy minQuorumCount = 2)
    await declareConflictOfInterest(committee2, appId, { hasConflict: false }, META);
    await castCommitteeVote(committee2, appId, { voteChoice: 'APPROVE_WITH_CONDITIONS', rationale: 'Approve pending 60-day security audit delivery' }, META);

    // Also verify quorum block when only 1 non-conflicted vote exists (default quorum = 2)
    await assert.rejects(
      () =>
        recordCommitteeDecision(
          committee2,
          appId,
          {
            decisionType: 'APPROVE_WITH_CONDITIONS',
            rationale: 'Attempt issuing decision before quorum of 2 is met',
            evidenceRefs: ['CERT-HCP'],
            conditions: [{ condition: 'Complete audit', responsibleParty: 'Project', deadline: '2026-06-01' }],
          },
          META,
        ),
      (err: unknown) => err instanceof ServiceError && err.code === 'COMMITTEE_QUORUM_NOT_MET',
      'Committee decision must fail if quorum not met',
    );

    // Add second committee member & vote cleanly
    const committee3 = await createSyntheticUser('committee_3', ['LISTING_COMMITTEE_MEMBER']);
    createdUserIds.push(committee3.user.id);
    await castCommitteeVote(committee3, appId, { voteChoice: 'APPROVE', rationale: 'All five pillars verified satisfactory for conditional governance' }, META);

    // Conditional approval without explicit conditions fails
    await assert.rejects(
      () =>
        recordCommitteeDecision(
          committee2,
          appId,
          {
            decisionType: 'APPROVE_WITH_CONDITIONS',
            rationale: 'Conditional approval without conditions list should reject',
            evidenceRefs: ['CERT-HCP'],
            conditions: [],
          },
          META,
        ),
      (err: unknown) => err instanceof ServiceError && err.code === 'CONDITIONS_REQUIRED',
      'APPROVE_WITH_CONDITIONS must enforce explicit conditions',
    );

    // Issue Decision v1: APPROVE_WITH_CONDITIONS
    const dec1 = await recordCommitteeDecision(
      committee2,
      appId,
      {
        decisionType: 'APPROVE_WITH_CONDITIONS',
        rationale: 'Approved with post-governance security audit delivery condition.',
        evidenceRefs: ['HCP-CERT', 'SEC-01'],
        conditions: [{ condition: 'Submit independent smart contract audit report', responsibleParty: `${testSymbol} Engineering`, deadline: '2027-01-31' }],
      },
      META,
    );
    assert.equal(dec1.decisionVersion, 1);

    // Transition back to COMMITTEE_REVIEW for round v2 final APPROVED vote & decision (preserving supersedesDecisionId -> dec1.id)
    await transitionApplicationWorkflowStatus(listingAdmin, appId, 'COMMITTEE_REVIEW', 'Opening round v2 committee vote for final APPROVED determination', META);
    await castCommitteeVote(committee2, appId, { voteChoice: 'APPROVE', rationale: 'Round v2 vote in favor of full Phase 4 governance approval' }, META);
    await castCommitteeVote(committee3, appId, { voteChoice: 'APPROVE', rationale: 'Round v2 vote confirming full 5-pillar satisfaction' }, META);

    const dec2 = await recordCommitteeDecision(
      committee2,
      appId,
      {
        decisionType: 'APPROVE',
        rationale: 'Full Phase 4 governance approval recorded under strict DEMO_ONLY safeguards.',
        evidenceRefs: ['HCP-CERT', 'TECH-01', 'LEGAL-01', 'SEC-01', 'MKT-01'],
      },
      META,
    );
    assert.equal(dec2.decisionVersion, 2);
    assert.equal(dec2.supersedesDecisionId, dec1.id);

    // Verify AI Advisory works & strictly marks non-authoritative
    const detailFinal = await getApplicationDetailForContext(listingAdmin, appId);
    const adv = await generatePhase4ApplicationAdvisory({
      task: 'SUMMARIZE_AND_EXTRACT',
      locale: 'en',
      applicationSummary: { projectName: detailFinal.application.projectName, assetSymbol: testSymbol },
      completeness: detailFinal.completeness,
      documentsCount: detailFinal.documents.length,
      pillarsSummary: detailFinal.pillarAssessments.map((p) => ({
        pillarDomain: p.pillarDomain,
        outcome: p.assessmentOutcome,
        riskClassification: p.riskClassification,
        evidenceCount: p.evidenceCount,
      })),
    });
    assert.equal(adv.isAuthoritative, false, 'AI advisory must always set isAuthoritative = false');

    // Verify DEMO_ONLY: zero live spot_markets rows were created by APPROVED!
    const finalSpotMarkets = await db.select({ id: spotMarkets.id }).from(spotMarkets);
    assert.equal(
      finalSpotMarkets.length,
      initialSpotMarkets.length,
      'Committee APPROVED must NEVER create spot_markets or activate live trading',
    );
    const policy = await getDefaultCommitteePolicy();
    assert.ok(policy.minQuorumCount >= 1);
    console.log('[PASS] Committee Governance, COI Recusal, Decision History, AI Advisory & DEMO_ONLY Boundary');
    console.log('ALL PHASE 4 TESTS PASSED!');
  } finally {
    // Clean up all synthetic test records safely (never touching real users or seeded certs)
    try {
      const testUserSubquery = `SELECT id FROM users WHERE email LIKE '%@test.halalexchange.local'`;
      await pool.query(`DELETE FROM app_notifications WHERE recipient_user_id IN (${testUserSubquery})`);
      await pool.query(`DELETE FROM listing_applications WHERE applicant_user_id IN (${testUserSubquery})`);
      await pool.query(`DELETE FROM listing_applications WHERE organization_id IN (SELECT id FROM applicant_organizations WHERE created_by_user_id IN (${testUserSubquery}))`);
      await pool.query(`DELETE FROM applicant_organizations WHERE created_by_user_id IN (${testUserSubquery})`);
      await pool.query(`DELETE FROM certificate_status_history WHERE certificate_id IN (SELECT id FROM halal_certificates WHERE external_cert_number LIKE 'HCP-P4TEST-%' OR external_cert_number LIKE 'HCP-EXP-%')`);
      await pool.query(`DELETE FROM halal_certificates WHERE external_cert_number LIKE 'HCP-P4TEST-%' OR external_cert_number LIKE 'HCP-EXP-%'`);
      await pool.query(`DELETE FROM document_metadata WHERE owner_user_id IN (${testUserSubquery})`);
      await pool.query(`DELETE FROM audit_logs WHERE actor_user_id IN (${testUserSubquery})`);
      await pool.query(`DELETE FROM ai_advisory_logs WHERE requested_by_user_id IN (${testUserSubquery})`);
      await pool.query(`DELETE FROM user_roles WHERE user_id IN (${testUserSubquery})`);
      await pool.query(`DELETE FROM users WHERE email LIKE '%@test.halalexchange.local'`);
    } catch (cleanupErr) {
      // Non-critical: audit_logs and certificate_status_history are append-only protected by Phase 8 triggers
    }
  }
}

runTests()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('PHASE 4 TEST SUITE FAILED:', err);
    process.exit(1);
  });
