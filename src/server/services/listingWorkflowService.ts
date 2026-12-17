import crypto from 'crypto';
import { and, eq, inArray, notInArray } from 'drizzle-orm';
import { getDb, isPostgresConfigured } from '../../db/index.ts';
import {
  listingApplications,
  listingApplicationStatusHistory,
  listingAssessmentHistory,
  listingPillarAssessments,
  listingPillarFindings,
  listingRiskRegister,
} from '../../db/schema.ts';
import type {
  CertificateStatus,
  ListingApplicationStatus,
  ListingPillarDomain,
  PillarAssessmentOutcome,
  RoleCode,
} from '../../shared/types/domain.ts';
import { appendAuditLog } from './auditService.ts';
import { evaluateListingEligibility } from './certificateService.ts';
import { createNotification, notifyUsersByRoles } from './notificationService.ts';

export const FIVE_PILLARS: ListingPillarDomain[] = [
  'SHARIA',
  'TECHNICAL',
  'LEGAL',
  'SECURITY',
  'MARKET_RISK',
];

export const PILLAR_METADATA: Record<
  ListingPillarDomain,
  {
    labelEn: string;
    labelAr: string;
    permissionCode: string;
    allowedRoles: RoleCode[];
  }
> = {
  SHARIA: {
    labelEn: 'Pillar 1: Sharia Eligibility',
    labelAr: 'المحور 1: الأهلية الشرعية',
    permissionCode: 'listing:pillar:sharia',
    allowedRoles: ['SHARIA_REVIEWER', 'SHARIA_GOVERNANCE_REVIEWER'],
  },
  TECHNICAL: {
    labelEn: 'Pillar 2: Technical Assessment',
    labelAr: 'المحور 2: التقييم التقني',
    permissionCode: 'listing:pillar:technical',
    allowedRoles: ['TECHNICAL_REVIEWER', 'LISTING_COMMITTEE_MEMBER'],
  },
  LEGAL: {
    labelEn: 'Pillar 3: Legal & Regulatory',
    labelAr: 'المحور 3: التقييم القانوني والتنظيمي',
    permissionCode: 'listing:pillar:legal',
    allowedRoles: ['LEGAL_REVIEWER', 'COMPLIANCE_OFFICER', 'LISTING_COMMITTEE_MEMBER'],
  },
  SECURITY: {
    labelEn: 'Pillar 4: Security Assessment',
    labelAr: 'المحور 4: التقييم الأمني',
    permissionCode: 'listing:pillar:security',
    allowedRoles: ['SECURITY_REVIEWER', 'LISTING_COMMITTEE_MEMBER'],
  },
  MARKET_RISK: {
    labelEn: 'Pillar 5: Liquidity & Market Risk',
    labelAr: 'المحور 5: السيولة ومخاطر السوق',
    permissionCode: 'listing:pillar:market_risk',
    allowedRoles: ['MARKET_RISK_REVIEWER', 'COMPLIANCE_OFFICER', 'LISTING_COMMITTEE_MEMBER'],
  },
};

/**
 * Authoritative 18-State Workflow State Machine
 */
export const ALLOWED_LISTING_TRANSITIONS: Record<ListingApplicationStatus, ListingApplicationStatus[]> = {
  DRAFT: ['SUBMITTED', 'WITHDRAWN'],
  SUBMITTED: ['INITIAL_SCREENING', 'INCOMPLETE', 'ON_HOLD', 'WITHDRAWN'],
  INITIAL_SCREENING: [
    'INCOMPLETE',
    'UNDER_DUE_DILIGENCE',
    'CLARIFICATION_REQUESTED',
    'ON_HOLD',
    'REJECTED',
    'WITHDRAWN',
  ],
  INCOMPLETE: ['SUBMITTED', 'INITIAL_SCREENING', 'WITHDRAWN', 'REJECTED'],
  UNDER_DUE_DILIGENCE: [
    'SHARIA_REVIEW',
    'TECHNICAL_REVIEW',
    'LEGAL_REVIEW',
    'SECURITY_REVIEW',
    'MARKET_RISK_REVIEW',
    'CLARIFICATION_REQUESTED',
    'COMMITTEE_REVIEW',
    'ON_HOLD',
    'REJECTED',
    'WITHDRAWN',
  ],
  SHARIA_REVIEW: ['UNDER_DUE_DILIGENCE', 'CLARIFICATION_REQUESTED', 'COMMITTEE_REVIEW', 'ON_HOLD', 'REJECTED', 'WITHDRAWN'],
  TECHNICAL_REVIEW: ['UNDER_DUE_DILIGENCE', 'CLARIFICATION_REQUESTED', 'COMMITTEE_REVIEW', 'ON_HOLD', 'REJECTED', 'WITHDRAWN'],
  LEGAL_REVIEW: ['UNDER_DUE_DILIGENCE', 'CLARIFICATION_REQUESTED', 'COMMITTEE_REVIEW', 'ON_HOLD', 'REJECTED', 'WITHDRAWN'],
  SECURITY_REVIEW: ['UNDER_DUE_DILIGENCE', 'CLARIFICATION_REQUESTED', 'COMMITTEE_REVIEW', 'ON_HOLD', 'REJECTED', 'WITHDRAWN'],
  MARKET_RISK_REVIEW: ['UNDER_DUE_DILIGENCE', 'CLARIFICATION_REQUESTED', 'COMMITTEE_REVIEW', 'ON_HOLD', 'REJECTED', 'WITHDRAWN'],
  CLARIFICATION_REQUESTED: ['APPLICANT_RESPONSE_RECEIVED', 'ON_HOLD', 'WITHDRAWN', 'REJECTED'],
  APPLICANT_RESPONSE_RECEIVED: [
    'INITIAL_SCREENING',
    'UNDER_DUE_DILIGENCE',
    'SHARIA_REVIEW',
    'TECHNICAL_REVIEW',
    'LEGAL_REVIEW',
    'SECURITY_REVIEW',
    'MARKET_RISK_REVIEW',
    'CLARIFICATION_REQUESTED',
    'COMMITTEE_REVIEW',
    'ON_HOLD',
    'WITHDRAWN',
  ],
  COMMITTEE_REVIEW: [
    'CONDITIONALLY_APPROVED',
    'APPROVED',
    'REJECTED',
    'ON_HOLD',
    'CLARIFICATION_REQUESTED',
    'UNDER_DUE_DILIGENCE',
  ],
  CONDITIONALLY_APPROVED: ['APPROVED', 'ON_HOLD', 'REJECTED', 'COMMITTEE_REVIEW', 'WITHDRAWN'],
  APPROVED: ['ON_HOLD', 'WITHDRAWN'], // Note: APPROVED never activates trading/market; remains DEMO_ONLY governance milestone
  REJECTED: [], // Terminal
  WITHDRAWN: [], // Terminal
  ON_HOLD: [
    'INITIAL_SCREENING',
    'UNDER_DUE_DILIGENCE',
    'CLARIFICATION_REQUESTED',
    'COMMITTEE_REVIEW',
    'REJECTED',
    'WITHDRAWN',
  ],
};

export function isValidListingTransition(
  current: ListingApplicationStatus,
  target: ListingApplicationStatus,
): boolean {
  if (current === target) return true;
  return (ALLOWED_LISTING_TRANSITIONS[current] ?? []).includes(target);
}

/**
 * Evaluates all server-side blockers preventing advancement to COMMITTEE_REVIEW or APPROVAL.
 */
export async function evaluateApprovalGateBlockers(applicationId: string): Promise<{
  canEnterCommittee: boolean;
  canApprove: boolean;
  blockers: string[];
}> {
  const db = getDb();
  const blockers: string[] = [];

  const appRows = await db
    .select()
    .from(listingApplications)
    .where(eq(listingApplications.id, applicationId))
    .limit(1);

  if (appRows.length === 0) {
    return { canEnterCommittee: false, canApprove: false, blockers: ['Application not found.'] };
  }

  const app = appRows[0];

  // 1. Mandatory accuracy declaration
  if (!app.accuracyDeclared) {
    blockers.push('Applicant accuracy declaration has not been signed.');
  }

  // 2. Live Phase 3 Sharia Certificate Revalidation
  const eligibility = await evaluateListingEligibility({
    certificateId: app.halalCertificateId ?? undefined,
    externalCertNumber: app.externalCertNumber || undefined,
    assetSymbol: app.assetSymbol,
    blockchainNetwork: app.blockchainNetwork || app.networkStandard,
    contractAddress: app.contractAddress || undefined,
  });

  if (!eligibility.eligible) {
    blockers.push(
      `Phase 3 Sharia Certificate Blocker: ${eligibility.disqualificationReason ?? eligibility.status}`,
    );
  }

  // 3. Five Independent Pillars Check
  const assessments = await db
    .select()
    .from(listingPillarAssessments)
    .where(eq(listingPillarAssessments.applicationId, applicationId));

  const missingOrIncompletePillars: string[] = [];
  const failingPillars: string[] = [];

  for (const pillar of FIVE_PILLARS) {
    const row = assessments.find((a) => a.pillarDomain === pillar);
    if (!row || row.assessmentOutcome === 'NOT_ASSESSED' || row.assessmentStatus === 'REQUIRES_REVALIDATION') {
      missingOrIncompletePillars.push(pillar);
    } else if (row.assessmentOutcome === 'FAIL') {
      failingPillars.push(pillar);
    } else if (row.assessmentOutcome === 'NEEDS_MORE_INFORMATION') {
      missingOrIncompletePillars.push(pillar);
    }
  }

  if (missingOrIncompletePillars.length > 0) {
    blockers.push(
      `Incomplete pillar assessments: ${missingOrIncompletePillars.join(', ')}. All five pillars must be assessed.`,
    );
  }

  if (failingPillars.length > 0) {
    blockers.push(`Failing pillar assessments: ${failingPillars.join(', ')}. Cannot approve listing.`);
  }

  // 4. Unresolved CRITICAL findings block approval
  const criticalFindings = await db
    .select()
    .from(listingPillarFindings)
    .where(
      and(
        eq(listingPillarFindings.applicationId, applicationId),
        eq(listingPillarFindings.severity, 'CRITICAL'),
        eq(listingPillarFindings.findingStatus, 'OPEN'),
      ),
    );

  if (criticalFindings.length > 0) {
    blockers.push(
      `${criticalFindings.length} unresolved CRITICAL pillar finding(s) block listing approval.`,
    );
  }

  // 5. Unresolved CRITICAL risks in Risk Register block approval
  const criticalRisks = await db
    .select()
    .from(listingRiskRegister)
    .where(
      and(
        eq(listingRiskRegister.applicationId, applicationId),
        eq(listingRiskRegister.severity, 'CRITICAL'),
        notInArray(listingRiskRegister.riskStatus, ['RESOLVED', 'ACCEPTED_BY_AUTHORIZED_COMMITTEE']),
      ),
    );

  if (criticalRisks.length > 0) {
    blockers.push(
      `${criticalRisks.length} unresolved CRITICAL risk(s) in risk register block approval.`,
    );
  }

  const canEnterCommittee =
    eligibility.eligible && missingOrIncompletePillars.length === 0 && blockers.length === 0;
  const canApprove = blockers.length === 0;

  return { canEnterCommittee, canApprove, blockers };
}

/**
 * Phase 3 Certificate Lifecycle -> Phase 4 Revalidation Hook
 * Automatically triggered when a Halal Certificate is suspended, withdrawn, expired, flagged for review, or rejected.
 */
export async function revalidateApplicationsForCertificate(params: {
  certificateId: string;
  newCertStatus: CertificateStatus;
  reason: string;
  actorUserId?: string | null;
}): Promise<number> {
  if (!isPostgresConfigured()) return 0;
  const db = getDb();

  // Only non-verified certificate states cause invalidation/revalidation
  if (params.newCertStatus === 'VERIFIED') {
    return 0;
  }

  const activeApps = await db
    .select()
    .from(listingApplications)
    .where(
      and(
        eq(listingApplications.halalCertificateId, params.certificateId),
        notInArray(listingApplications.applicationStatus, ['DRAFT', 'REJECTED', 'WITHDRAWN']),
      ),
    );

  if (activeApps.length === 0) return 0;

  const now = new Date();
  let impactedCount = 0;

  for (const app of activeApps) {
    const isHardInvalid = ['EXPIRED', 'SUSPENDED', 'WITHDRAWN', 'REJECTED'].includes(params.newCertStatus);
    const nextOutcome: PillarAssessmentOutcome = isHardInvalid ? 'FAIL' : 'NEEDS_MORE_INFORMATION';
    const blockerText = `Phase 3 Certificate ${app.externalCertNumber} transitioned to ${params.newCertStatus}: ${params.reason}`;

    await db.transaction(async (tx) => {
      // 1. Update application blocker & move active pipeline applications ON_HOLD
      const shouldMoveOnHold = !['ON_HOLD', 'REJECTED', 'WITHDRAWN'].includes(app.applicationStatus);
      await tx
        .update(listingApplications)
        .set({
          certValidationState: `INVALID_${params.newCertStatus}`,
          certLastValidatedAt: now,
          currentBlockerReason: blockerText,
          onHoldReason: shouldMoveOnHold ? blockerText : app.onHoldReason,
          applicationStatus: shouldMoveOnHold ? 'ON_HOLD' : app.applicationStatus,
          updatedAt: now,
        })
        .where(eq(listingApplications.id, app.id));

      if (shouldMoveOnHold) {
        await tx.insert(listingApplicationStatusHistory).values({
          applicationId: app.id,
          previousStatus: app.applicationStatus,
          newStatus: 'ON_HOLD',
          changedByUserId: params.actorUserId ?? null,
          reason: blockerText,
          metadataJson: { trigger: 'PHASE3_CERTIFICATE_REVALIDATION', certStatus: params.newCertStatus },
          changedAt: now,
        });
      }

      // 2. Mark SHARIA pillar as REQUIRES_REVALIDATION while preserving history
      const existingSharia = await tx
        .select()
        .from(listingPillarAssessments)
        .where(
          and(
            eq(listingPillarAssessments.applicationId, app.id),
            eq(listingPillarAssessments.pillarDomain, 'SHARIA'),
          ),
        )
        .limit(1);

      if (existingSharia.length > 0) {
        const s = existingSharia[0];
        const nextVersion = (s.assessmentVersion ?? 1) + 1;

        await tx
          .update(listingPillarAssessments)
          .set({
            assessmentOutcome: nextOutcome,
            assessmentStatus: 'REQUIRES_REVALIDATION',
            assessmentVersion: nextVersion,
            riskClassification: isHardInvalid ? 'CRITICAL' : 'HIGH',
            requiredActions: blockerText,
            certificateValidatedAt: now,
            updatedAt: now,
          })
          .where(eq(listingPillarAssessments.id, s.id));

        await tx.insert(listingAssessmentHistory).values({
          assessmentId: s.id,
          applicationId: app.id,
          pillarDomain: 'SHARIA',
          assessmentVersion: nextVersion,
          reviewerUserId: params.actorUserId ?? s.reviewerUserId,
          assessmentOutcome: nextOutcome,
          assessmentStatus: 'REQUIRES_REVALIDATION',
          riskClassification: isHardInvalid ? 'CRITICAL' : 'HIGH',
          findingsSummary: s.findingsSummary,
          requiredActions: blockerText,
          reviewerComments: `Automated Phase 3 certificate revalidation: ${blockerText}`,
          pillarDataJson: s.pillarDataJson,
          recordedAt: now,
        });
      }

      // 3. Notify applicant + Sharia & Listing reviewers (in-app)
      await createNotification(
        {
          recipientUserId: app.applicantUserId,
          applicationId: app.id,
          notificationType: 'CERTIFICATE_REVALIDATION_REQUIRED',
          titleEn: `Listing Application Placed On Hold: Certificate ${params.newCertStatus}`,
          titleAr: `تعليق طلب الإدراج: تغيرت حالة الشهادة الشرعية إلى ${params.newCertStatus}`,
          bodyEn: blockerText,
          bodyAr: `تم إيقاف التقدم في طلب الإدراج ${app.referenceNumber ?? app.assetSymbol} لحين معالجة حالة الشهادة: ${params.reason}`,
        },
        tx,
      );

      await appendAuditLog(
        {
          actorUserId: params.actorUserId ?? null,
          actorFirebaseUid: null,
          actorRoleCode: params.actorUserId ? 'GOVERNANCE_REVALIDATION' : 'SYSTEM_SCHEDULER',
          moduleBoundary: 'project-listing-portal',
          actionName: 'LISTING_REVALIDATED_ON_CERT_CHANGE',
          targetEntityType: 'listing_applications',
          targetEntityId: app.id,
          outcome: 'SUCCESS',
          justification: blockerText,
          previousValues: { applicationStatus: app.applicationStatus },
          newValues: {
            applicationStatus: shouldMoveOnHold ? 'ON_HOLD' : app.applicationStatus,
            certStatus: params.newCertStatus,
            shariaOutcome: nextOutcome,
          },
          requestCorrelationId: crypto.randomUUID(),
        },
        tx,
      );
    });

    await notifyUsersByRoles(
      ['SHARIA_REVIEWER', 'SHARIA_GOVERNANCE_REVIEWER', 'LISTING_ADMIN', 'LISTING_COMMITTEE_MEMBER'],
      {
        applicationId: app.id,
        notificationType: 'SHARIA_REVALIDATION_ALERT',
        titleEn: `Sharia Revalidation Triggered for ${app.projectName} (${app.assetSymbol})`,
        titleAr: `تنبيه إعادة تحقق شرعي للمشروع ${app.projectName} (${app.assetSymbol})`,
        bodyEn: blockerText,
        bodyAr: blockerText,
      },
    );

    impactedCount++;
  }

  return impactedCount;
}
