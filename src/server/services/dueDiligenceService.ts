import crypto from 'crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { getDb } from '../../db/index.ts';
import {
  documentMetadata,
  listingApplicationDocuments,
  listingApplications,
  listingApplicationStatusHistory,
  listingAssessmentEvidence,
  listingAssessmentHistory,
  listingClarificationRequests,
  listingClarificationResponses,
  listingConflictsOfInterest,
  listingPillarAssessments,
  listingPillarFindings,
  listingRemediationActions,
  listingReviewerAssignments,
  listingRiskRegister,
  userRoles,
} from '../../db/schema.ts';
import type {
  ListingApplicationStatus,
  ListingPillarDomain,
  ListingSectionData,
  PillarAssessmentOutcome,
  PillarAssessmentStatus,
  RiskRegisterStatus,
  RiskSeverity,
} from '../../shared/types/domain.ts';
import type { SyncedAuthIdentity } from './userSyncService.ts';
import { appendAuditLog } from './auditService.ts';
import { evaluateListingEligibility } from './certificateService.ts';
import {
  assertApplicationAccess,
  isInternalListingStaff,
  ServiceError,
  type RequestMetadata,
} from './listingPortalService.ts';
import { cleanText } from './listingValidation.ts';
import { FIVE_PILLARS, PILLAR_METADATA } from './listingWorkflowService.ts';
import { createNotification, notifyUsersByRoles } from './notificationService.ts';
import { rolePermissions } from '../../db/schema.ts';

async function assertNoConflictRecusal(applicationId: string, userId: string): Promise<void> {
  const db = getDb();
  const rows = await db
    .select()
    .from(listingConflictsOfInterest)
    .where(
      and(
        eq(listingConflictsOfInterest.applicationId, applicationId),
        eq(listingConflictsOfInterest.userId, userId),
      ),
    )
    .limit(1);

  if (rows.length > 0 && rows[0].hasConflict && rows[0].recusalRequired) {
    throw new ServiceError(
      403,
      'CONFLICT_OF_INTEREST_RECUSAL',
      'Conflict of interest recusal is active for your account on this listing application.',
    );
  }
}

function assertPillarPermission(ctx: SyncedAuthIdentity, pillar: ListingPillarDomain): void {
  const meta = PILLAR_METADATA[pillar];
  if (!meta) {
    throw new ServiceError(400, 'INVALID_PILLAR_DOMAIN', `Unknown assessment pillar '${pillar}'.`);
  }
  if (!ctx.permissions.includes(meta.permissionCode)) {
    throw new ServiceError(
      403,
      'RBAC_FORBIDDEN',
      `Access denied: modifying ${pillar} pillar requires '${meta.permissionCode}' permission.`,
    );
  }
}

export async function assignPillarReviewer(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  input: {
    pillarDomain: ListingPillarDomain;
    reviewerUserId: string;
    notes?: string;
  },
  meta: RequestMetadata,
) {
  if (!ctx.permissions.includes('listing:assign') && !ctx.permissions.includes('listing:admin')) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Missing listing:assign permission to assign reviewers.');
  }
  if (!FIVE_PILLARS.includes(input.pillarDomain)) {
    throw new ServiceError(400, 'INVALID_PILLAR_DOMAIN', 'Valid pillarDomain is required.');
  }

  const db = getDb();
  const { app } = await assertApplicationAccess(ctx, applicationId);

  // Verify target user holds permission for this exact pillar
  const targetRoles = await db
    .select({ roleCode: userRoles.roleCode })
    .from(userRoles)
    .where(and(eq(userRoles.userId, input.reviewerUserId), isNull(userRoles.revokedAt)));

  const roleCodes = targetRoles.map((r) => r.roleCode);
  const perms =
    roleCodes.length > 0
      ? await db
          .select({ permissionCode: rolePermissions.permissionCode })
          .from(rolePermissions)
          .where(eq(rolePermissions.roleCode, roleCodes[0]))
      : [];

  let allTargetPerms: string[] = perms.map((p) => p.permissionCode);
  if (roleCodes.length > 1) {
    const allPermsRows = await db.select().from(rolePermissions);
    allTargetPerms = allPermsRows
      .filter((r) => roleCodes.includes(r.roleCode))
      .map((r) => r.permissionCode);
  }

  const requiredPerm = PILLAR_METADATA[input.pillarDomain].permissionCode;
  if (!allTargetPerms.includes(requiredPerm)) {
    throw new ServiceError(
      400,
      'REVIEWER_MISSING_PILLAR_PERMISSION',
      `Target user does not hold '${requiredPerm}' required for ${input.pillarDomain} pillar assessment.`,
    );
  }

  // Block assigning a reviewer who has declared a conflict of interest
  await assertNoConflictRecusal(applicationId, input.reviewerUserId);

  const now = new Date();
  const assignment = await db.transaction(async (tx) => {
    await tx
      .update(listingReviewerAssignments)
      .set({ assignmentStatus: 'REASSIGNED', unassignedAt: now })
      .where(
        and(
          eq(listingReviewerAssignments.applicationId, applicationId),
          eq(listingReviewerAssignments.pillarDomain, input.pillarDomain),
          eq(listingReviewerAssignments.assignmentStatus, 'ACTIVE'),
        ),
      );

    const [createdAssignment] = await tx
      .insert(listingReviewerAssignments)
      .values({
        applicationId,
        pillarDomain: input.pillarDomain,
        reviewerUserId: input.reviewerUserId,
        assignedByUserId: ctx.user.id,
        assignmentStatus: 'ACTIVE',
        notes: cleanText(input.notes, 1000),
      })
      .returning();

    const existingPillar = await tx
      .select()
      .from(listingPillarAssessments)
      .where(
        and(
          eq(listingPillarAssessments.applicationId, applicationId),
          eq(listingPillarAssessments.pillarDomain, input.pillarDomain),
        ),
      )
      .limit(1);

    if (existingPillar.length > 0) {
      await tx
        .update(listingPillarAssessments)
        .set({
          reviewerUserId: input.reviewerUserId,
          assessmentStatus:
            existingPillar[0].assessmentStatus === 'UNASSIGNED'
              ? 'IN_PROGRESS'
              : existingPillar[0].assessmentStatus,
          updatedAt: now,
        })
        .where(eq(listingPillarAssessments.id, existingPillar[0].id));
    } else {
      await tx.insert(listingPillarAssessments).values({
        applicationId,
        pillarDomain: input.pillarDomain,
        reviewerUserId: input.reviewerUserId,
        assessmentOutcome: 'NOT_ASSESSED',
        assessmentStatus: 'IN_PROGRESS',
        riskClassification: 'MEDIUM',
      });
    }

    await createNotification(
      {
        recipientUserId: input.reviewerUserId,
        applicationId,
        notificationType: 'PILLAR_REVIEW_ASSIGNED',
        titleEn: `Assigned ${input.pillarDomain} Review: ${app.projectName}`,
        titleAr: `تعيين لمراجعة محور ${input.pillarDomain}: ${app.projectName}`,
        bodyEn: `You have been assigned to conduct the ${input.pillarDomain} due diligence assessment for ${app.referenceNumber ?? app.assetSymbol}.`,
        bodyAr: `تم تعيينك لإجراء تقييم محور ${input.pillarDomain} لطلب الإدراج ${app.referenceNumber ?? app.assetSymbol}.`,
      },
      tx,
    );

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'project-listing-portal',
        actionName: 'PILLAR_REVIEWER_ASSIGNED',
        targetEntityType: 'listing_reviewer_assignments',
        targetEntityId: createdAssignment.id,
        outcome: 'SUCCESS',
        newValues: {
          applicationId,
          pillarDomain: input.pillarDomain,
          reviewerUserId: input.reviewerUserId,
        },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return createdAssignment;
  });

  return assignment;
}

export async function updatePillarAssessment(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  pillarDomain: ListingPillarDomain,
  input: {
    assessmentOutcome: PillarAssessmentOutcome;
    assessmentStatus?: PillarAssessmentStatus;
    riskClassification?: RiskSeverity;
    findingsSummary: string;
    requiredActions?: string;
    reviewerComments?: string;
    pillarDataJson?: Record<string, unknown>;
  },
  meta: RequestMetadata,
) {
  assertPillarPermission(ctx, pillarDomain);
  await assertNoConflictRecusal(applicationId, ctx.user.id);

  const db = getDb();
  const { app } = await assertApplicationAccess(ctx, applicationId);

  if (app.applicationStatus === 'DRAFT') {
    throw new ServiceError(400, 'APPLICATION_STILL_DRAFT', 'Cannot assess a draft application prior to formal submission.');
  }

  const validOutcomes: PillarAssessmentOutcome[] = [
    'NOT_ASSESSED',
    'PASS',
    'PASS_WITH_CONDITIONS',
    'NEEDS_MORE_INFORMATION',
    'FAIL',
  ];
  if (!validOutcomes.includes(input.assessmentOutcome)) {
    throw new ServiceError(400, 'INVALID_OUTCOME', 'Invalid assessmentOutcome value.');
  }

  const existingRows = await db
    .select()
    .from(listingPillarAssessments)
    .where(
      and(
        eq(listingPillarAssessments.applicationId, applicationId),
        eq(listingPillarAssessments.pillarDomain, pillarDomain),
      ),
    )
    .limit(1);

  const existing = existingRows[0];

  // Enforce assigned-reviewer rule: if another reviewer is specifically assigned to this pillar, disallow silent overwrite unless unassigned or same user
  if (
    existing?.reviewerUserId &&
    existing.reviewerUserId !== ctx.user.id &&
    !ctx.roles.includes('PLATFORM_OWNER') &&
    !ctx.roles.includes('LISTING_ADMIN')
  ) {
    throw new ServiceError(
      403,
      'NOT_ASSIGNED_TO_PILLAR',
      `Pillar ${pillarDomain} is assigned to another reviewer. Reassign reviewer first before modifying this assessment.`,
    );
  }

  // Count evidence linked specifically to this pillar
  const [pillarEvidenceRows, pillarAppDocs] = await Promise.all([
    db
      .select({ id: listingAssessmentEvidence.id })
      .from(listingAssessmentEvidence)
      .where(
        and(
          eq(listingAssessmentEvidence.applicationId, applicationId),
          eq(listingAssessmentEvidence.pillarDomain, pillarDomain),
        ),
      ),
    db
      .select({ id: listingApplicationDocuments.id })
      .from(listingApplicationDocuments)
      .where(
        and(
          eq(listingApplicationDocuments.applicationId, applicationId),
          eq(listingApplicationDocuments.pillarDomain, pillarDomain),
        ),
      ),
  ]);

  let totalEvidenceCount = pillarEvidenceRows.length + pillarAppDocs.length;
  let shariaCertValidatedAt: Date | null = existing?.certificateValidatedAt ?? null;

  // Pillar-specific rules
  if (pillarDomain === 'SHARIA') {
    const eligibility = await evaluateListingEligibility({
      certificateId: app.halalCertificateId ?? undefined,
      externalCertNumber: app.externalCertNumber || undefined,
      assetSymbol: app.assetSymbol,
      blockchainNetwork: app.blockchainNetwork || app.networkStandard,
      contractAddress: app.contractAddress || undefined,
    });

    if (
      (input.assessmentOutcome === 'PASS' || input.assessmentOutcome === 'PASS_WITH_CONDITIONS') &&
      !eligibility.eligible
    ) {
      throw new ServiceError(
        422,
        'SHARIA_CERTIFICATE_INELIGIBLE',
        `Cannot record Sharia PASS: ${eligibility.disqualificationReason ?? eligibility.status}`,
      );
    }

    if (eligibility.eligible) {
      shariaCertValidatedAt = new Date();
      // Phase 3 registry match itself counts as verified registry evidence when checked, plus explicit evidence
      totalEvidenceCount = Math.max(totalEvidenceCount, 1);
    }
  }

  // Missing evidence must never result in automatic PASS
  if (input.assessmentOutcome === 'PASS' && totalEvidenceCount === 0) {
    throw new ServiceError(
      400,
      'EVIDENCE_REQUIRED_FOR_PASS',
      `Missing evidence cannot result in PASS for ${pillarDomain}. Record assessment evidence or attach a pillar document before marking PASS.`,
    );
  }

  // Security rule: missing audit cannot be represented as passed without security evidence
  const secData = (app.sectionDataJson ?? {}) as ListingSectionData;
  if (
    pillarDomain === 'SECURITY' &&
    input.assessmentOutcome === 'PASS' &&
    secData.auditStatusDeclared === 'NO_AUDIT_PERFORMED' &&
    pillarEvidenceRows.length === 0
  ) {
    throw new ServiceError(
      400,
      'SECURITY_EVIDENCE_REQUIRED',
      'Applicant declared NO_AUDIT_PERFORMED; Security assessment cannot be marked PASS without recorded security evidence or PASS_WITH_CONDITIONS.',
    );
  }

  const findingsSummary = cleanText(input.findingsSummary, 4000);
  if (findingsSummary.length < 10) {
    throw new ServiceError(400, 'FINDINGS_SUMMARY_REQUIRED', 'Detailed findingsSummary (>= 10 chars) is required.');
  }

  const now = new Date();
  const nextVersion = (existing?.assessmentVersion ?? 0) + 1;
  const derivedStatus: PillarAssessmentStatus =
    input.assessmentStatus ??
    (['PASS', 'PASS_WITH_CONDITIONS', 'FAIL'].includes(input.assessmentOutcome) ? 'COMPLETED' : 'IN_PROGRESS');
  const riskClass: RiskSeverity = input.riskClassification ?? (existing?.riskClassification as RiskSeverity) ?? 'MEDIUM';

  const updated = await db.transaction(async (tx) => {
    let assessmentRow: typeof listingPillarAssessments.$inferSelect;

    if (existing) {
      const [row] = await tx
        .update(listingPillarAssessments)
        .set({
          reviewerUserId: existing.reviewerUserId ?? ctx.user.id,
          assessmentOutcome: input.assessmentOutcome,
          assessmentStatus: derivedStatus,
          assessmentVersion: nextVersion,
          riskClassification: riskClass,
          pillarDataJson: {
            ...((existing.pillarDataJson ?? {}) as Record<string, unknown>),
            ...(input.pillarDataJson ?? {}),
          },
          findingsSummary,
          requiredActions: cleanText(input.requiredActions, 2000),
          reviewerComments: cleanText(input.reviewerComments, 2000),
          evidenceCount: totalEvidenceCount,
          assessedAt: now,
          completedAt: derivedStatus === 'COMPLETED' ? now : existing.completedAt,
          approvedByUserId: derivedStatus === 'COMPLETED' ? ctx.user.id : existing.approvedByUserId,
          approvedAt: derivedStatus === 'COMPLETED' ? now : existing.approvedAt,
          certificateValidatedAt: shariaCertValidatedAt,
          updatedAt: now,
        })
        .where(eq(listingPillarAssessments.id, existing.id))
        .returning();
      assessmentRow = row;
    } else {
      const [row] = await tx
        .insert(listingPillarAssessments)
        .values({
          applicationId,
          pillarDomain,
          reviewerUserId: ctx.user.id,
          assessmentOutcome: input.assessmentOutcome,
          assessmentStatus: derivedStatus,
          assessmentVersion: 1,
          riskClassification: riskClass,
          pillarDataJson: input.pillarDataJson ?? {},
          findingsSummary,
          requiredActions: cleanText(input.requiredActions, 2000),
          reviewerComments: cleanText(input.reviewerComments, 2000),
          evidenceCount: totalEvidenceCount,
          assessedAt: now,
          completedAt: derivedStatus === 'COMPLETED' ? now : null,
          approvedByUserId: derivedStatus === 'COMPLETED' ? ctx.user.id : null,
          approvedAt: derivedStatus === 'COMPLETED' ? now : null,
          certificateValidatedAt: shariaCertValidatedAt,
        })
        .returning();
      assessmentRow = row;
    }

    // Preserve immutable assessment version history
    await tx.insert(listingAssessmentHistory).values({
      assessmentId: assessmentRow.id,
      applicationId,
      pillarDomain,
      assessmentVersion: assessmentRow.assessmentVersion,
      reviewerUserId: ctx.user.id,
      assessmentOutcome: assessmentRow.assessmentOutcome,
      assessmentStatus: assessmentRow.assessmentStatus,
      riskClassification: assessmentRow.riskClassification,
      findingsSummary: assessmentRow.findingsSummary,
      requiredActions: assessmentRow.requiredActions,
      reviewerComments: assessmentRow.reviewerComments,
      pillarDataJson: assessmentRow.pillarDataJson,
      recordedAt: now,
    });

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'project-listing-portal',
        actionName: `PILLAR_${pillarDomain}_ASSESSED`,
        targetEntityType: 'listing_pillar_assessments',
        targetEntityId: assessmentRow.id,
        outcome: 'SUCCESS',
        justification: findingsSummary,
        previousValues: existing
          ? { outcome: existing.assessmentOutcome, version: existing.assessmentVersion }
          : undefined,
        newValues: {
          pillarDomain,
          outcome: assessmentRow.assessmentOutcome,
          status: assessmentRow.assessmentStatus,
          version: assessmentRow.assessmentVersion,
          riskClassification: assessmentRow.riskClassification,
        },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return assessmentRow;
  });

  return updated;
}

export async function addPillarFinding(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  pillarDomain: ListingPillarDomain,
  input: {
    title: string;
    description: string;
    severity: RiskSeverity;
    evidenceRef?: string;
    mitigationRequirement?: string;
  },
  meta: RequestMetadata,
) {
  assertPillarPermission(ctx, pillarDomain);
  await assertNoConflictRecusal(applicationId, ctx.user.id);
  await assertApplicationAccess(ctx, applicationId);

  const validSeverities: RiskSeverity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL'];
  const title = cleanText(input.title, 200);
  const description = cleanText(input.description, 3000);
  if (!title || !description || !validSeverities.includes(input.severity)) {
    throw new ServiceError(400, 'INVALID_FINDING', 'title, description, and valid severity are required.');
  }

  const db = getDb();
  const [inserted] = await db
    .insert(listingPillarFindings)
    .values({
      applicationId,
      pillarDomain,
      title,
      description,
      severity: input.severity,
      evidenceRef: cleanText(input.evidenceRef, 1000),
      mitigationRequirement: cleanText(input.mitigationRequirement, 2000),
      findingStatus: 'OPEN',
      identifiedByUserId: ctx.user.id,
    })
    .returning();

  await appendAuditLog({
    actorUserId: ctx.user.id,
    actorFirebaseUid: ctx.user.firebaseUid,
    actorRoleCode: ctx.roles[0],
    moduleBoundary: 'project-listing-portal',
    actionName: 'PILLAR_FINDING_RECORDED',
    targetEntityType: 'listing_pillar_findings',
    targetEntityId: inserted.id,
    outcome: 'SUCCESS',
    newValues: { applicationId, pillarDomain, severity: input.severity, title },
    ipAddress: meta.ipAddress ?? null,
    requestCorrelationId: meta.correlationId,
  });

  return inserted;
}

export async function updatePillarFindingStatus(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  findingId: string,
  findingStatus: 'OPEN' | 'RESOLVED' | 'WAIVED',
  meta: RequestMetadata,
) {
  const db = getDb();
  const rows = await db
    .select()
    .from(listingPillarFindings)
    .where(and(eq(listingPillarFindings.id, findingId), eq(listingPillarFindings.applicationId, applicationId)))
    .limit(1);

  if (rows.length === 0) {
    throw new ServiceError(404, 'FINDING_NOT_FOUND', 'Finding not found.');
  }

  const finding = rows[0];
  assertPillarPermission(ctx, finding.pillarDomain as ListingPillarDomain);
  await assertNoConflictRecusal(applicationId, ctx.user.id);

  if (findingStatus === 'WAIVED' && !ctx.permissions.includes('listing:risk:accept_residual')) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Waiving a finding requires listing:risk:accept_residual permission.');
  }

  const [updated] = await db
    .update(listingPillarFindings)
    .set({ findingStatus, updatedAt: new Date() })
    .where(eq(listingPillarFindings.id, findingId))
    .returning();

  await appendAuditLog({
    actorUserId: ctx.user.id,
    actorFirebaseUid: ctx.user.firebaseUid,
    actorRoleCode: ctx.roles[0],
    moduleBoundary: 'project-listing-portal',
    actionName: 'PILLAR_FINDING_STATUS_UPDATED',
    targetEntityType: 'listing_pillar_findings',
    targetEntityId: findingId,
    outcome: 'SUCCESS',
    previousValues: { findingStatus: finding.findingStatus },
    newValues: { findingStatus },
    ipAddress: meta.ipAddress ?? null,
    requestCorrelationId: meta.correlationId,
  });

  return updated;
}

export async function addAssessmentEvidence(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  pillarDomain: ListingPillarDomain,
  input: {
    title: string;
    evidenceType: string;
    documentMetadataId?: string | null;
    referenceUri?: string;
    verificationState?: string;
    notes?: string;
  },
  meta: RequestMetadata,
) {
  assertPillarPermission(ctx, pillarDomain);
  await assertNoConflictRecusal(applicationId, ctx.user.id);
  await assertApplicationAccess(ctx, applicationId);

  const title = cleanText(input.title, 200);
  const evidenceType = cleanText(input.evidenceType, 32) || 'DOCUMENT';
  if (!title) {
    throw new ServiceError(400, 'INVALID_EVIDENCE', 'Evidence title is required.');
  }

  const db = getDb();
  if (input.documentMetadataId) {
    const docExists = await db
      .select({ id: documentMetadata.id })
      .from(documentMetadata)
      .where(eq(documentMetadata.id, input.documentMetadataId))
      .limit(1);
    if (docExists.length === 0) {
      throw new ServiceError(404, 'DOCUMENT_NOT_FOUND', 'Referenced document metadata does not exist.');
    }
  }

  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(listingAssessmentEvidence)
      .values({
        applicationId,
        pillarDomain,
        title,
        evidenceType,
        documentMetadataId: input.documentMetadataId || null,
        referenceUri: cleanText(input.referenceUri, 500),
        verificationState: cleanText(input.verificationState, 32) || 'REVIEWER_VERIFIED',
        notes: cleanText(input.notes, 2000),
        recordedByUserId: ctx.user.id,
      })
      .returning();

    const existing = await tx
      .select()
      .from(listingPillarAssessments)
      .where(
        and(
          eq(listingPillarAssessments.applicationId, applicationId),
          eq(listingPillarAssessments.pillarDomain, pillarDomain),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      await tx
        .update(listingPillarAssessments)
        .set({ evidenceCount: (existing[0].evidenceCount ?? 0) + 1, updatedAt: new Date() })
        .where(eq(listingPillarAssessments.id, existing[0].id));
    }

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'project-listing-portal',
        actionName: 'ASSESSMENT_EVIDENCE_RECORDED',
        targetEntityType: 'listing_assessment_evidence',
        targetEntityId: row.id,
        outcome: 'SUCCESS',
        newValues: { applicationId, pillarDomain, title, evidenceType },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return row;
  });

  return created;
}

export async function createClarificationRequest(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  input: {
    pillarDomain: ListingPillarDomain;
    subject: string;
    questionText: string;
    missingInfoExplanation?: string;
    requiredDocumentType?: string;
    isMandatory?: boolean;
    deadlineAt?: string | null;
  },
  meta: RequestMetadata,
) {
  if (
    !ctx.permissions.includes('listing:clarification:request') &&
    !ctx.permissions.some((p) => p.startsWith('listing:pillar:')) &&
    !ctx.permissions.includes('listing:admin')
  ) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Missing permission to issue clarification requests.');
  }
  await assertNoConflictRecusal(applicationId, ctx.user.id);
  const { app } = await assertApplicationAccess(ctx, applicationId);

  const subject = cleanText(input.subject, 200);
  const questionText = cleanText(input.questionText, 3000);
  if (!subject || !questionText || !FIVE_PILLARS.includes(input.pillarDomain)) {
    throw new ServiceError(400, 'INVALID_CLARIFICATION', 'pillarDomain, subject, and questionText are required.');
  }

  const deadlineAt = input.deadlineAt ? new Date(input.deadlineAt) : null;
  if (deadlineAt && Number.isNaN(deadlineAt.getTime())) {
    throw new ServiceError(400, 'INVALID_DEADLINE', 'Invalid clarification deadline timestamp.');
  }

  const db = getDb();
  const now = new Date();
  const created = await db.transaction(async (tx) => {
    const [reqRow] = await tx
      .insert(listingClarificationRequests)
      .values({
        applicationId,
        pillarDomain: input.pillarDomain,
        subject,
        questionText,
        missingInfoExplanation: cleanText(input.missingInfoExplanation, 2000),
        requiredDocumentType: cleanText(input.requiredDocumentType, 120),
        isMandatory: input.isMandatory !== false,
        deadlineAt,
        requestStatus: 'OPEN',
        requestedByUserId: ctx.user.id,
      })
      .returning();

    const movableStatuses: ListingApplicationStatus[] = [
      'INITIAL_SCREENING',
      'UNDER_DUE_DILIGENCE',
      'SHARIA_REVIEW',
      'TECHNICAL_REVIEW',
      'LEGAL_REVIEW',
      'SECURITY_REVIEW',
      'MARKET_RISK_REVIEW',
      'APPLICANT_RESPONSE_RECEIVED',
      'COMMITTEE_REVIEW',
    ];
    if (movableStatuses.includes(app.applicationStatus as ListingApplicationStatus)) {
      await tx
        .update(listingApplications)
        .set({ applicationStatus: 'CLARIFICATION_REQUESTED', updatedAt: now })
        .where(eq(listingApplications.id, applicationId));

      await tx.insert(listingApplicationStatusHistory).values({
        applicationId,
        previousStatus: app.applicationStatus,
        newStatus: 'CLARIFICATION_REQUESTED',
        changedByUserId: ctx.user.id,
        reason: `Clarification requested (${input.pillarDomain}): ${subject}`,
      });
    }

    await createNotification(
      {
        recipientUserId: app.applicantUserId,
        applicationId,
        notificationType: 'CLARIFICATION_REQUESTED',
        titleEn: `Clarification Requested (${input.pillarDomain}): ${subject}`,
        titleAr: `طلب استيضاح (${input.pillarDomain}): ${subject}`,
        bodyEn: questionText,
        bodyAr: questionText,
      },
      tx,
    );

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'project-listing-portal',
        actionName: 'CLARIFICATION_REQUEST_CREATED',
        targetEntityType: 'listing_clarification_requests',
        targetEntityId: reqRow.id,
        outcome: 'SUCCESS',
        newValues: { applicationId, pillarDomain: input.pillarDomain, subject },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return reqRow;
  });

  return created;
}

export async function respondToClarificationRequest(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  requestId: string,
  input: {
    responseText: string;
    attachedDocumentIds?: string[];
  },
  meta: RequestMetadata,
) {
  const { app } = await assertApplicationAccess(ctx, applicationId, { requireApplicantOrgWrite: true });
  const responseText = cleanText(input.responseText, 4000);
  if (responseText.length < 5) {
    throw new ServiceError(400, 'INVALID_CLARIFICATION_RESPONSE', 'responseText (>= 5 chars) is required.');
  }

  const db = getDb();
  const reqRows = await db
    .select()
    .from(listingClarificationRequests)
    .where(
      and(
        eq(listingClarificationRequests.id, requestId),
        eq(listingClarificationRequests.applicationId, applicationId),
      ),
    )
    .limit(1);

  if (reqRows.length === 0) {
    throw new ServiceError(404, 'CLARIFICATION_NOT_FOUND', 'Clarification request not found.');
  }

  const clarReq = reqRows[0];
  const now = new Date();
  const attachedIds = Array.isArray(input.attachedDocumentIds) ? input.attachedDocumentIds : [];

  const created = await db.transaction(async (tx) => {
    const [resp] = await tx
      .insert(listingClarificationResponses)
      .values({
        clarificationRequestId: requestId,
        applicationId,
        responseText,
        attachedDocumentIds: attachedIds,
        respondedByUserId: ctx.user.id,
      })
      .returning();

    await tx
      .update(listingClarificationRequests)
      .set({ requestStatus: 'RESPONDED', updatedAt: now })
      .where(eq(listingClarificationRequests.id, requestId));

    if (app.applicationStatus === 'CLARIFICATION_REQUESTED') {
      await tx
        .update(listingApplications)
        .set({ applicationStatus: 'APPLICANT_RESPONSE_RECEIVED', updatedAt: now })
        .where(eq(listingApplications.id, applicationId));

      await tx.insert(listingApplicationStatusHistory).values({
        applicationId,
        previousStatus: app.applicationStatus,
        newStatus: 'APPLICANT_RESPONSE_RECEIVED',
        changedByUserId: ctx.user.id,
        reason: `Applicant responded to clarification request: ${clarReq.subject}`,
      });
    }

    await createNotification(
      {
        recipientUserId: clarReq.requestedByUserId,
        applicationId,
        notificationType: 'CLARIFICATION_RESPONSE_RECEIVED',
        titleEn: `Applicant Responded: ${clarReq.subject}`,
        titleAr: `رد مقدم الطلب على الاستيضاح: ${clarReq.subject}`,
        bodyEn: responseText.slice(0, 300),
        bodyAr: responseText.slice(0, 300),
      },
      tx,
    );

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'project-listing-portal',
        actionName: 'CLARIFICATION_RESPONSE_SUBMITTED',
        targetEntityType: 'listing_clarification_responses',
        targetEntityId: resp.id,
        outcome: 'SUCCESS',
        newValues: { applicationId, requestId, attachedCount: attachedIds.length },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return resp;
  });

  return created;
}

export async function createRiskRecord(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  input: {
    pillarDomain: ListingPillarDomain;
    riskCategory: string;
    description: string;
    evidenceRef?: string;
    severity: RiskSeverity;
    mitigationRequirements?: string;
    responsibleParty?: string;
    targetCompletionDate?: string | null;
  },
  meta: RequestMetadata,
) {
  const canManageRisk =
    ctx.permissions.includes('listing:risk:manage') ||
    ctx.permissions.includes(PILLAR_METADATA[input.pillarDomain]?.permissionCode ?? '');

  if (!canManageRisk) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Missing permission to create risk register items.');
  }
  await assertNoConflictRecusal(applicationId, ctx.user.id);
  await assertApplicationAccess(ctx, applicationId);

  const validSeverities: RiskSeverity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL'];
  const riskCategory = cleanText(input.riskCategory, 80);
  const description = cleanText(input.description, 3000);
  if (!riskCategory || !description || !validSeverities.includes(input.severity) || !FIVE_PILLARS.includes(input.pillarDomain)) {
    throw new ServiceError(400, 'INVALID_RISK_PAYLOAD', 'pillarDomain, riskCategory, description, and valid severity are required.');
  }

  const targetDate = input.targetCompletionDate ? new Date(input.targetCompletionDate) : null;
  const riskCode = `RSK-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const db = getDb();
  const [created] = await db
    .insert(listingRiskRegister)
    .values({
      riskCode,
      applicationId,
      pillarDomain: input.pillarDomain,
      riskCategory,
      description,
      evidenceRef: cleanText(input.evidenceRef, 1000),
      severity: input.severity,
      identifiedByUserId: ctx.user.id,
      mitigationRequirements: cleanText(input.mitigationRequirements, 2000),
      responsibleParty: cleanText(input.responsibleParty, 120),
      targetCompletionDate: targetDate,
      riskStatus: input.severity === 'CRITICAL' ? 'MITIGATION_REQUIRED' : 'OPEN',
    })
    .returning();

  await appendAuditLog({
    actorUserId: ctx.user.id,
    actorFirebaseUid: ctx.user.firebaseUid,
    actorRoleCode: ctx.roles[0],
    moduleBoundary: 'project-listing-portal',
    actionName: 'RISK_REGISTER_ENTRY_CREATED',
    targetEntityType: 'listing_risk_register',
    targetEntityId: created.id,
    outcome: 'SUCCESS',
    newValues: { applicationId, riskCode, pillarDomain: input.pillarDomain, severity: input.severity },
    ipAddress: meta.ipAddress ?? null,
    requestCorrelationId: meta.correlationId,
  });

  return created;
}

export async function updateRiskRecord(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  riskId: string,
  input: {
    riskStatus: RiskRegisterStatus;
    resolutionEvidence?: string;
    residualAcceptanceRationale?: string;
  },
  meta: RequestMetadata,
) {
  const db = getDb();
  const rows = await db
    .select()
    .from(listingRiskRegister)
    .where(and(eq(listingRiskRegister.id, riskId), eq(listingRiskRegister.applicationId, applicationId)))
    .limit(1);

  if (rows.length === 0) {
    throw new ServiceError(404, 'RISK_NOT_FOUND', 'Risk register entry not found.');
  }

  const existing = rows[0];
  if (!isInternalListingStaff(ctx)) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Only authorized internal reviewers may update risk register status.');
  }
  await assertNoConflictRecusal(applicationId, ctx.user.id);

  // Strict governance gate on accepting residual risks
  if (input.riskStatus === 'ACCEPTED_BY_AUTHORIZED_COMMITTEE') {
    if (!ctx.permissions.includes('listing:risk:accept_residual')) {
      throw new ServiceError(
        403,
        'RBAC_FORBIDDEN',
        'Only authorized governance roles with listing:risk:accept_residual may accept residual risks.',
      );
    }

    const catUpper = existing.riskCategory.toUpperCase();
    if (catUpper.includes('SHARIA') || catUpper.includes('PROHIBITION') || catUpper.includes('SANCTIONS')) {
      throw new ServiceError(
        403,
        'MANDATORY_REQUIREMENT_NON_WAIVABLE',
        'No exception or residual acceptance may override a mandatory Sharia certificate requirement or legal prohibition.',
      );
    }

    if (cleanText(input.residualAcceptanceRationale, 2000).length < 15) {
      throw new ServiceError(
        400,
        'RATIONALE_REQUIRED',
        'Detailed residualAcceptanceRationale (>= 15 chars) is required to accept a residual risk.',
      );
    }
  } else {
    const canManage =
      ctx.permissions.includes('listing:risk:manage') ||
      ctx.permissions.includes(PILLAR_METADATA[existing.pillarDomain as ListingPillarDomain]?.permissionCode ?? '');
    if (!canManage) {
      throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Missing permission to update this risk record.');
    }
  }

  if (input.riskStatus === 'RESOLVED' && cleanText(input.resolutionEvidence || existing.resolutionEvidence, 2000).length < 5) {
    throw new ServiceError(400, 'RESOLUTION_EVIDENCE_REQUIRED', 'resolutionEvidence is required to mark a risk RESOLVED.');
  }

  const now = new Date();
  const [updated] = await db
    .update(listingRiskRegister)
    .set({
      riskStatus: input.riskStatus,
      resolutionEvidence:
        input.resolutionEvidence !== undefined ? cleanText(input.resolutionEvidence, 2000) : existing.resolutionEvidence,
      verifiedByUserId: input.riskStatus === 'RESOLVED' ? ctx.user.id : existing.verifiedByUserId,
      verifiedAt: input.riskStatus === 'RESOLVED' ? now : existing.verifiedAt,
      residualAcceptedById:
        input.riskStatus === 'ACCEPTED_BY_AUTHORIZED_COMMITTEE' ? ctx.user.id : existing.residualAcceptedById,
      residualAcceptanceRationale:
        input.residualAcceptanceRationale !== undefined
          ? cleanText(input.residualAcceptanceRationale, 2000)
          : existing.residualAcceptanceRationale,
      updatedAt: now,
    })
    .where(eq(listingRiskRegister.id, riskId))
    .returning();

  await appendAuditLog({
    actorUserId: ctx.user.id,
    actorFirebaseUid: ctx.user.firebaseUid,
    actorRoleCode: ctx.roles[0],
    moduleBoundary: 'project-listing-portal',
    actionName: 'RISK_REGISTER_UPDATED',
    targetEntityType: 'listing_risk_register',
    targetEntityId: riskId,
    outcome: 'SUCCESS',
    previousValues: { riskStatus: existing.riskStatus },
    newValues: { riskStatus: updated.riskStatus },
    ipAddress: meta.ipAddress ?? null,
    requestCorrelationId: meta.correlationId,
  });

  return updated;
}

export async function createRemediationAction(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  riskId: string,
  input: {
    actionTitle: string;
    actionDetails?: string;
    responsibleParty?: string;
    dueDate?: string | null;
  },
  meta: RequestMetadata,
) {
  if (!ctx.permissions.includes('listing:risk:manage') && !ctx.permissions.some((p) => p.startsWith('listing:pillar:'))) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Missing permission to create remediation actions.');
  }
  await assertNoConflictRecusal(applicationId, ctx.user.id);

  const title = cleanText(input.actionTitle, 200);
  if (!title) {
    throw new ServiceError(400, 'INVALID_REMEDIATION', 'actionTitle is required.');
  }

  const db = getDb();
  const [created] = await db
    .insert(listingRemediationActions)
    .values({
      riskId,
      applicationId,
      actionTitle: title,
      actionDetails: cleanText(input.actionDetails, 2000),
      responsibleParty: cleanText(input.responsibleParty, 120),
      dueDate: input.dueDate ? new Date(input.dueDate) : null,
      actionStatus: 'PENDING',
    })
    .returning();

  await appendAuditLog({
    actorUserId: ctx.user.id,
    actorFirebaseUid: ctx.user.firebaseUid,
    actorRoleCode: ctx.roles[0],
    moduleBoundary: 'project-listing-portal',
    actionName: 'REMEDIATION_ACTION_CREATED',
    targetEntityType: 'listing_remediation_actions',
    targetEntityId: created.id,
    outcome: 'SUCCESS',
    newValues: { applicationId, riskId, actionTitle: title },
    ipAddress: meta.ipAddress ?? null,
    requestCorrelationId: meta.correlationId,
  });

  return created;
}

export async function updateRemediationAction(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  remediationId: string,
  input: {
    actionStatus: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'VERIFIED';
    completionEvidence?: string;
  },
  meta: RequestMetadata,
) {
  const { isInternal, isOrgMember } = await assertApplicationAccess(ctx, applicationId);
  if (!isInternal && !isOrgMember) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Unauthorized.');
  }
  if (input.actionStatus === 'VERIFIED' && !isInternal) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Only internal reviewers can verify remediation completion.');
  }

  const db = getDb();
  const now = new Date();
  const [updated] = await db
    .update(listingRemediationActions)
    .set({
      actionStatus: input.actionStatus,
      completionEvidence:
        input.completionEvidence !== undefined ? cleanText(input.completionEvidence, 2000) : undefined,
      verifiedByUserId: input.actionStatus === 'VERIFIED' ? ctx.user.id : undefined,
      verifiedAt: input.actionStatus === 'VERIFIED' ? now : undefined,
      updatedAt: now,
    })
    .where(and(eq(listingRemediationActions.id, remediationId), eq(listingRemediationActions.applicationId, applicationId)))
    .returning();

  if (!updated) {
    throw new ServiceError(404, 'REMEDIATION_NOT_FOUND', 'Remediation action not found.');
  }

  await appendAuditLog({
    actorUserId: ctx.user.id,
    actorFirebaseUid: ctx.user.firebaseUid,
    actorRoleCode: ctx.roles[0],
    moduleBoundary: 'project-listing-portal',
    actionName: 'REMEDIATION_ACTION_UPDATED',
    targetEntityType: 'listing_remediation_actions',
    targetEntityId: remediationId,
    outcome: 'SUCCESS',
    newValues: { actionStatus: input.actionStatus },
    ipAddress: meta.ipAddress ?? null,
    requestCorrelationId: meta.correlationId,
  });

  return updated;
}
