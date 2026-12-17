import crypto from 'crypto';
import { and, desc, eq, inArray, ne, notInArray, sql } from 'drizzle-orm';
import { getDb } from '../../db/index.ts';
import {
  applicantOrganizationMembers,
  applicantOrganizations,
  documentMetadata,
  listingApplicationDocuments,
  listingApplications,
  listingApplicationStatusHistory,
  listingApplicationVersions,
  listingBeneficialOwners,
  listingClarificationRequests,
  listingClarificationResponses,
  listingCommitteePolicies,
  listingCommitteeVotes,
  listingConflictsOfInterest,
  listingDecisions,
  listingJurisdictionDeclarations,
  listingPillarAssessments,
  listingPillarFindings,
  listingAssessmentEvidence,
  listingAssessmentHistory,
  listingRemediationActions,
  listingReviewerAssignments,
  listingRiskRegister,
  listingTeamMembers,
  users,
} from '../../db/schema.ts';
import type {
  ListingApplicationStatus,
  ListingPillarDomain,
  ListingSectionData,
  RoleCode,
} from '../../shared/types/domain.ts';
import type { SyncedAuthIdentity } from './userSyncService.ts';
import { appendAuditLog } from './auditService.ts';
import { evaluateListingEligibility } from './certificateService.ts';
import { cleanText, evaluateApplicationCompleteness, isValidEmail, isValidHttpUrl } from './listingValidation.ts';
import {
  evaluateApprovalGateBlockers,
  FIVE_PILLARS,
  isValidListingTransition,
  PILLAR_METADATA,
} from './listingWorkflowService.ts';
import { createNotification, notifyUsersByRoles } from './notificationService.ts';

export class ServiceError extends Error {
  statusCode: number;
  code: string;
  details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const INTERNAL_LISTING_ROLES: RoleCode[] = [
  'PLATFORM_OWNER',
  'SUPER_ADMINISTRATOR',
  'LISTING_ADMIN',
  'COMPLIANCE_OFFICER',
  'SHARIA_GOVERNANCE_REVIEWER',
  'LISTING_COMMITTEE_MEMBER',
  'LISTING_ANALYST',
  'SHARIA_REVIEWER',
  'TECHNICAL_REVIEWER',
  'LEGAL_REVIEWER',
  'SECURITY_REVIEWER',
  'MARKET_RISK_REVIEWER',
];

export const UBO_AUTHORIZED_INTERNAL_ROLES: RoleCode[] = [
  'PLATFORM_OWNER',
  'SUPER_ADMINISTRATOR',
  'LISTING_ADMIN',
  'COMPLIANCE_OFFICER',
  'LEGAL_REVIEWER',
  'LISTING_COMMITTEE_MEMBER',
  'LISTING_ANALYST',
];

export interface RequestMetadata {
  ipAddress?: string | null;
  correlationId: string;
}

export function isInternalListingStaff(ctx: SyncedAuthIdentity): boolean {
  return ctx.roles.some((r) => INTERNAL_LISTING_ROLES.includes(r));
}

export async function getUserOrganizationIds(userId: string): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .select({ organizationId: applicantOrganizationMembers.organizationId })
    .from(applicantOrganizationMembers)
    .where(eq(applicantOrganizationMembers.userId, userId));
  return rows.map((r) => r.organizationId);
}

export async function ensureApplicantOrganization(
  ctx: SyncedAuthIdentity,
  orgInput?: {
    organizationId?: string;
    legalName?: string;
    registrationNumber?: string;
    countryOfIncorporation?: string;
    website?: string;
    primaryContactName?: string;
    primaryContactEmail?: string;
  },
): Promise<string> {
  const db = getDb();

  if (orgInput?.organizationId) {
    const member = await db
      .select()
      .from(applicantOrganizationMembers)
      .where(
        and(
          eq(applicantOrganizationMembers.organizationId, orgInput.organizationId),
          eq(applicantOrganizationMembers.userId, ctx.user.id),
        ),
      )
      .limit(1);

    if (member.length === 0 && !ctx.roles.includes('LISTING_ADMIN') && !ctx.roles.includes('PLATFORM_OWNER')) {
      throw new ServiceError(403, 'RBAC_FORBIDDEN', 'You do not belong to the specified applicant organization.');
    }
    return orgInput.organizationId;
  }

  const existingMemberships = await db
    .select()
    .from(applicantOrganizationMembers)
    .where(eq(applicantOrganizationMembers.userId, ctx.user.id))
    .limit(1);

  if (existingMemberships.length > 0) {
    return existingMemberships[0].organizationId;
  }

  const legalName = cleanText(orgInput?.legalName, 200) || `${ctx.user.fullName || ctx.user.email} Organization`;
  const [createdOrg] = await db
    .insert(applicantOrganizations)
    .values({
      legalName,
      registrationNumber: cleanText(orgInput?.registrationNumber, 120),
      countryOfIncorporation: cleanText(orgInput?.countryOfIncorporation, 100),
      website: cleanText(orgInput?.website, 300),
      primaryContactName: cleanText(orgInput?.primaryContactName, 160) || ctx.user.fullName || '',
      primaryContactEmail: cleanText(orgInput?.primaryContactEmail, 255) || ctx.user.email,
      createdByUserId: ctx.user.id,
    })
    .returning();

  await db.insert(applicantOrganizationMembers).values({
    organizationId: createdOrg.id,
    userId: ctx.user.id,
    memberRole: 'OWNER',
  });

  return createdOrg.id;
}

export async function assertApplicationAccess(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  options?: { requireApplicantOrgWrite?: boolean },
) {
  const db = getDb();
  const rows = await db
    .select()
    .from(listingApplications)
    .where(eq(listingApplications.id, applicationId))
    .limit(1);

  if (rows.length === 0) {
    throw new ServiceError(404, 'APPLICATION_NOT_FOUND', 'Listing application not found.');
  }

  const app = rows[0];
  const isInternal = isInternalListingStaff(ctx);
  const userOrgIds = await getUserOrganizationIds(ctx.user.id);
  const isOrgMember =
    app.applicantUserId === ctx.user.id ||
    (app.organizationId !== null && userOrgIds.includes(app.organizationId));

  if (!isInternal && !isOrgMember) {
    throw new ServiceError(
      403,
      'RBAC_FORBIDDEN',
      'Organization isolation enforced: you cannot access another organization application.',
    );
  }

  if (options?.requireApplicantOrgWrite && !isOrgMember && !ctx.permissions.includes('listing:admin')) {
    throw new ServiceError(
      403,
      'RBAC_FORBIDDEN',
      'Only authorized members of the applicant organization or Listing Admin may modify application details.',
    );
  }

  return { app, isInternal, isOrgMember };
}

function generateReferenceNumber(): string {
  const year = new Date().getUTCFullYear();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `HX-LST-${year}-${rand}`;
}

function mapAppSummary(
  app: typeof listingApplications.$inferSelect,
  pillars: Array<typeof listingPillarAssessments.$inferSelect>,
) {
  const appPillars = pillars
    .filter((p) => p.applicationId === app.id)
    .map((p) => {
      const meta = PILLAR_METADATA[p.pillarDomain as ListingPillarDomain];
      return {
        pillar: p.pillarDomain as ListingPillarDomain,
        labelEn: meta?.labelEn ?? p.pillarDomain,
        labelAr: meta?.labelAr ?? p.pillarDomain,
        outcome: p.assessmentOutcome,
        assessmentStatus: p.assessmentStatus,
        riskClassification: p.riskClassification,
        reviewerRole: meta?.allowedRoles[0] ?? 'LISTING_COMMITTEE_MEMBER',
        reviewerUserId: p.reviewerUserId,
        findingsSummary: p.findingsSummary,
      };
    });

  return {
    ...app,
    sectionDataJson: (app.sectionDataJson ?? {}) as ListingSectionData,
    pillars: appPillars,
  };
}

export interface UpsertApplicationInput {
  organizationId?: string;
  projectName?: string;
  projectWebsite?: string;
  projectSummary?: string;
  tokenName?: string;
  assetSymbol?: string;
  assetNameAr?: string;
  networkStandard?: string;
  blockchainNetwork?: string;
  contractAddress?: string;
  tokenType?: string;
  decimals?: number;
  totalSupply?: string;
  circulatingSupply?: string;
  externalCertNumber?: string;
  halalCertificateId?: string;
  whitepaperDocId?: string | null;
  accuracyDeclared?: boolean;
  accuracyDeclarationName?: string;
  sectionDataJson?: ListingSectionData;
}

export async function listApplicationsForContext(
  ctx: SyncedAuthIdentity,
  filters?: { q?: string; status?: string },
) {
  const db = getDb();
  const isInternal = isInternalListingStaff(ctx);
  const userOrgIds = await getUserOrganizationIds(ctx.user.id);

  let apps = await db.select().from(listingApplications).orderBy(desc(listingApplications.updatedAt));

  if (!isInternal) {
    apps = apps.filter(
      (a) => a.applicantUserId === ctx.user.id || (a.organizationId && userOrgIds.includes(a.organizationId)),
    );
  }

  const q = cleanText(filters?.q, 120).toLowerCase();
  if (q) {
    apps = apps.filter(
      (a) =>
        a.projectName.toLowerCase().includes(q) ||
        a.assetSymbol.toLowerCase().includes(q) ||
        (a.referenceNumber ?? '').toLowerCase().includes(q) ||
        (a.externalCertNumber ?? '').toLowerCase().includes(q),
    );
  }

  if (filters?.status) {
    apps = apps.filter((a) => a.applicationStatus === filters.status);
  }

  const appIds = apps.map((a) => a.id);
  const pillars =
    appIds.length > 0
      ? await db
          .select()
          .from(listingPillarAssessments)
          .where(inArray(listingPillarAssessments.applicationId, appIds))
      : [];

  return {
    items: apps.map((a) => mapAppSummary(a, pillars)),
    isInternalView: isInternal,
  };
}

export async function createDraftApplication(
  ctx: SyncedAuthIdentity,
  input: UpsertApplicationInput,
  meta: RequestMetadata,
) {
  const db = getDb();
  const sectionData = input.sectionDataJson ?? {};
  const projectName = cleanText(input.projectName, 160);
  const assetSymbol = cleanText(input.assetSymbol, 24).toUpperCase();
  const blockchainNetwork = cleanText(input.blockchainNetwork || input.networkStandard, 64);
  const contractAddress = cleanText(input.contractAddress, 160);

  if (!projectName || !assetSymbol) {
    throw new ServiceError(400, 'INVALID_DRAFT_PAYLOAD', 'projectName and assetSymbol are required to initialize a draft.');
  }

  if (input.projectWebsite && !isValidHttpUrl(cleanText(input.projectWebsite, 300))) {
    throw new ServiceError(400, 'INVALID_URL', 'projectWebsite must be a valid HTTP or HTTPS URL.');
  }
  if (sectionData.primaryContactEmail && !isValidEmail(cleanText(sectionData.primaryContactEmail, 255))) {
    throw new ServiceError(400, 'INVALID_EMAIL', 'primaryContactEmail must be a valid email address.');
  }

  const organizationId = await ensureApplicantOrganization(ctx, {
    organizationId: input.organizationId,
    legalName: sectionData.legalEntityName,
    registrationNumber: sectionData.registrationNumber,
    countryOfIncorporation: sectionData.countryOfIncorporation,
    website: input.projectWebsite,
    primaryContactName: sectionData.primaryContactName,
    primaryContactEmail: sectionData.primaryContactEmail,
  });

  // Prevent duplicate active asset within organization if contractAddress provided
  if (blockchainNetwork && contractAddress) {
    const dup = await db
      .select({ id: listingApplications.id, referenceNumber: listingApplications.referenceNumber })
      .from(listingApplications)
      .where(
        and(
          eq(listingApplications.organizationId, organizationId),
          sql`lower(${listingApplications.blockchainNetwork}) = lower(${blockchainNetwork})`,
          sql`lower(${listingApplications.contractAddress}) = lower(${contractAddress})`,
          notInArray(listingApplications.applicationStatus, ['REJECTED', 'WITHDRAWN']),
        ),
      )
      .limit(1);

    if (dup.length > 0) {
      throw new ServiceError(
        409,
        'DUPLICATE_ACTIVE_APPLICATION',
        `An active listing application (${dup[0].referenceNumber ?? dup[0].id}) already exists in your organization for this network and contract address.`,
      );
    }
  }

  const completeness = evaluateApplicationCompleteness({
    projectName,
    projectWebsite: input.projectWebsite,
    projectSummary: input.projectSummary,
    tokenName: input.tokenName,
    assetSymbol,
    blockchainNetwork,
    contractAddress,
    totalSupply: input.totalSupply,
    circulatingSupply: input.circulatingSupply,
    externalCertNumber: input.externalCertNumber,
    accuracyDeclared: Boolean(input.accuracyDeclared),
    accuracyDeclarationName: input.accuracyDeclarationName,
    sectionData,
    teamCount: 0,
    uboCount: 0,
    jurisdictionCount: 0,
    documentCount: input.whitepaperDocId ? 1 : 0,
  });

  const referenceNumber = generateReferenceNumber();
  const created = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(listingApplications)
      .values({
        referenceNumber,
        organizationId,
        applicantUserId: ctx.user.id,
        halalCertificateId: input.halalCertificateId || null,
        projectName,
        projectWebsite: cleanText(input.projectWebsite, 300),
        projectSummary: cleanText(input.projectSummary, 4000),
        tokenName: cleanText(input.tokenName, 120),
        assetSymbol,
        assetNameAr: cleanText(input.assetNameAr, 120) || assetSymbol,
        networkStandard: cleanText(input.networkStandard || blockchainNetwork || 'Spot', 48),
        blockchainNetwork,
        contractAddress,
        tokenType: cleanText(input.tokenType, 48) || 'TOKEN',
        decimals: typeof input.decimals === 'number' ? input.decimals : 18,
        totalSupply: cleanText(input.totalSupply, 64),
        circulatingSupply: cleanText(input.circulatingSupply, 64),
        externalCertNumber: cleanText(input.externalCertNumber, 64),
        whitepaperDocId: input.whitepaperDocId || null,
        applicationStatus: 'DRAFT',
        applicationVersion: 1,
        amendmentCount: 0,
        completionPercentage: completeness.completionPercentage,
        accuracyDeclared: Boolean(input.accuracyDeclared),
        accuracyDeclarationName: cleanText(input.accuracyDeclarationName, 160),
        sectionDataJson: sectionData,
      })
      .returning();

    await tx.insert(listingApplicationVersions).values({
      applicationId: inserted.id,
      versionNumber: 1,
      changeType: 'DRAFT_CREATED',
      changeReason: 'Initial application draft created',
      snapshotJson: inserted,
      createdByUserId: ctx.user.id,
    });

    await tx.insert(listingApplicationStatusHistory).values({
      applicationId: inserted.id,
      previousStatus: null,
      newStatus: 'DRAFT',
      changedByUserId: ctx.user.id,
      reason: 'Draft initialized in Project Listing Portal',
    });

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'project-listing-portal',
        actionName: 'LISTING_DRAFT_CREATED',
        targetEntityType: 'listing_applications',
        targetEntityId: inserted.id,
        outcome: 'SUCCESS',
        justification: `Created listing draft ${referenceNumber} for ${projectName} (${assetSymbol})`,
        newValues: { referenceNumber, projectName, assetSymbol, organizationId },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return inserted;
  });

  return { application: created, completeness };
}

async function getSubEntityCounts(applicationId: string) {
  const db = getDb();
  const [teams, ubos, jurisdictions, docs] = await Promise.all([
    db.select({ id: listingTeamMembers.id }).from(listingTeamMembers).where(eq(listingTeamMembers.applicationId, applicationId)),
    db.select({ id: listingBeneficialOwners.id }).from(listingBeneficialOwners).where(eq(listingBeneficialOwners.applicationId, applicationId)),
    db.select({ id: listingJurisdictionDeclarations.id }).from(listingJurisdictionDeclarations).where(eq(listingJurisdictionDeclarations.applicationId, applicationId)),
    db.select({ id: listingApplicationDocuments.id }).from(listingApplicationDocuments).where(eq(listingApplicationDocuments.applicationId, applicationId)),
  ]);
  return {
    teamCount: teams.length,
    uboCount: ubos.length,
    jurisdictionCount: jurisdictions.length,
    documentCount: docs.length,
  };
}

export async function updateDraftApplication(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  input: UpsertApplicationInput,
  meta: RequestMetadata,
) {
  const db = getDb();
  const { app } = await assertApplicationAccess(ctx, applicationId, { requireApplicantOrgWrite: true });

  // Strict post-submission immutability lock
  if (!['DRAFT', 'INCOMPLETE'].includes(app.applicationStatus)) {
    throw new ServiceError(
      409,
      'APPLICATION_LOCKED_AFTER_SUBMISSION',
      `Application in status '${app.applicationStatus}' cannot be edited directly. Use the clarification response or formal amendment workflow.`,
    );
  }

  const mergedSectionData: ListingSectionData = {
    ...((app.sectionDataJson ?? {}) as ListingSectionData),
    ...(input.sectionDataJson ?? {}),
  };

  const nextWebsite = input.projectWebsite !== undefined ? cleanText(input.projectWebsite, 300) : app.projectWebsite;
  if (nextWebsite && !isValidHttpUrl(nextWebsite)) {
    throw new ServiceError(400, 'INVALID_URL', 'projectWebsite must be a valid HTTP or HTTPS URL.');
  }
  if (mergedSectionData.primaryContactEmail && !isValidEmail(cleanText(mergedSectionData.primaryContactEmail, 255))) {
    throw new ServiceError(400, 'INVALID_EMAIL', 'primaryContactEmail must be a valid email address.');
  }

  const nextProjectName = input.projectName !== undefined ? cleanText(input.projectName, 160) : app.projectName;
  const nextProjectSummary = input.projectSummary !== undefined ? cleanText(input.projectSummary, 4000) : app.projectSummary;
  const nextTokenName = input.tokenName !== undefined ? cleanText(input.tokenName, 120) : app.tokenName;
  const nextAssetSymbol = input.assetSymbol !== undefined ? cleanText(input.assetSymbol, 24).toUpperCase() : app.assetSymbol;
  const nextNetwork = input.blockchainNetwork !== undefined ? cleanText(input.blockchainNetwork, 64) : app.blockchainNetwork;
  const nextContract = input.contractAddress !== undefined ? cleanText(input.contractAddress, 160) : app.contractAddress;
  const nextTotalSupply = input.totalSupply !== undefined ? cleanText(input.totalSupply, 64) : app.totalSupply;
  const nextCirculatingSupply =
    input.circulatingSupply !== undefined ? cleanText(input.circulatingSupply, 64) : app.circulatingSupply;
  const nextExternalCertNumber =
    input.externalCertNumber !== undefined ? cleanText(input.externalCertNumber, 64) : app.externalCertNumber;
  const nextAccuracyDeclared =
    input.accuracyDeclared !== undefined ? Boolean(input.accuracyDeclared) : app.accuracyDeclared;
  const nextAccuracyName =
    input.accuracyDeclarationName !== undefined
      ? cleanText(input.accuracyDeclarationName, 160)
      : app.accuracyDeclarationName;

  const counts = await getSubEntityCounts(applicationId);
  const completeness = evaluateApplicationCompleteness({
    projectName: nextProjectName,
    projectWebsite: nextWebsite,
    projectSummary: nextProjectSummary,
    tokenName: nextTokenName,
    assetSymbol: nextAssetSymbol,
    blockchainNetwork: nextNetwork,
    contractAddress: nextContract,
    totalSupply: nextTotalSupply,
    circulatingSupply: nextCirculatingSupply,
    externalCertNumber: nextExternalCertNumber,
    accuracyDeclared: nextAccuracyDeclared,
    accuracyDeclarationName: nextAccuracyName,
    sectionData: mergedSectionData,
    ...counts,
    documentCount: counts.documentCount + (app.whitepaperDocId || input.whitepaperDocId ? 1 : 0),
  });

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(listingApplications)
      .set({
        projectName: nextProjectName || app.projectName,
        projectWebsite: nextWebsite,
        projectSummary: nextProjectSummary,
        tokenName: nextTokenName,
        assetSymbol: nextAssetSymbol || app.assetSymbol,
        assetNameAr: input.assetNameAr !== undefined ? cleanText(input.assetNameAr, 120) : app.assetNameAr,
        networkStandard:
          input.networkStandard !== undefined ? cleanText(input.networkStandard, 48) : nextNetwork || app.networkStandard,
        blockchainNetwork: nextNetwork,
        contractAddress: nextContract,
        tokenType: input.tokenType !== undefined ? cleanText(input.tokenType, 48) : app.tokenType,
        decimals: input.decimals !== undefined ? input.decimals : app.decimals,
        totalSupply: nextTotalSupply,
        circulatingSupply: nextCirculatingSupply,
        externalCertNumber: nextExternalCertNumber,
        halalCertificateId:
          input.halalCertificateId !== undefined ? input.halalCertificateId || null : app.halalCertificateId,
        whitepaperDocId: input.whitepaperDocId !== undefined ? input.whitepaperDocId : app.whitepaperDocId,
        completionPercentage: completeness.completionPercentage,
        accuracyDeclared: nextAccuracyDeclared,
        accuracyDeclarationName: nextAccuracyName,
        sectionDataJson: mergedSectionData,
        updatedAt: new Date(),
      })
      .where(eq(listingApplications.id, applicationId))
      .returning();

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'project-listing-portal',
        actionName: 'LISTING_DRAFT_UPDATED',
        targetEntityType: 'listing_applications',
        targetEntityId: applicationId,
        outcome: 'SUCCESS',
        newValues: { completionPercentage: completeness.completionPercentage },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return row;
  });

  return { application: updated, completeness };
}

export async function submitApplication(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  meta: RequestMetadata,
) {
  const db = getDb();
  const { app } = await assertApplicationAccess(ctx, applicationId, { requireApplicantOrgWrite: true });

  if (!['DRAFT', 'INCOMPLETE'].includes(app.applicationStatus)) {
    throw new ServiceError(
      409,
      'INVALID_SUBMISSION_STATE',
      `Application in status '${app.applicationStatus}' cannot be re-submitted directly.`,
    );
  }

  const sectionData = (app.sectionDataJson ?? {}) as ListingSectionData;
  const counts = await getSubEntityCounts(applicationId);
  const completeness = evaluateApplicationCompleteness({
    projectName: app.projectName,
    projectWebsite: app.projectWebsite,
    projectSummary: app.projectSummary,
    tokenName: app.tokenName,
    assetSymbol: app.assetSymbol,
    blockchainNetwork: app.blockchainNetwork || app.networkStandard,
    contractAddress: app.contractAddress,
    totalSupply: app.totalSupply,
    circulatingSupply: app.circulatingSupply,
    externalCertNumber: app.externalCertNumber,
    accuracyDeclared: app.accuracyDeclared,
    accuracyDeclarationName: app.accuracyDeclarationName,
    sectionData,
    ...counts,
    documentCount: counts.documentCount + (app.whitepaperDocId ? 1 : 0),
  });

  if (completeness.missingFields.length > 0) {
    throw new ServiceError(
      400,
      'INCOMPLETE_APPLICATION',
      `Application is incomplete (${completeness.completionPercentage}%). Missing required fields: ${completeness.missingFields.join(', ')}`,
      completeness,
    );
  }

  // Mandatory Phase 3 Sharia Certificate Gatekeeper
  const eligibility = await evaluateListingEligibility({
    certificateId: app.halalCertificateId ?? undefined,
    externalCertNumber: app.externalCertNumber || undefined,
    assetSymbol: app.assetSymbol,
    blockchainNetwork: app.blockchainNetwork || app.networkStandard,
    contractAddress: app.contractAddress || undefined,
  });

  if (!eligibility.eligible || !eligibility.certificate) {
    await appendAuditLog({
      actorUserId: ctx.user.id,
      actorFirebaseUid: ctx.user.firebaseUid,
      actorRoleCode: ctx.roles[0],
      moduleBoundary: 'project-listing-portal',
      actionName: 'LISTING_APPLICATION_REJECTED_SHARIA_GATE',
      targetEntityType: 'listing_applications',
      targetEntityId: applicationId,
      outcome: 'DENIED',
      justification: eligibility.disqualificationReason ?? 'Certificate ineligible',
      newValues: { certStatus: eligibility.status, externalCertNumber: app.externalCertNumber },
      ipAddress: meta.ipAddress ?? null,
      requestCorrelationId: meta.correlationId,
    });

    throw new ServiceError(
      422,
      'SHARIA_CERTIFICATE_INELIGIBLE',
      eligibility.disqualificationReason ?? 'Asset does not hold an eligible verified Halal certificate.',
      eligibility,
    );
  }

  const cert = eligibility.certificate;

  // Duplicate active application check for the same certificate or asset contract in the org
  if (app.organizationId) {
    const dupApps = await db
      .select({ id: listingApplications.id, referenceNumber: listingApplications.referenceNumber })
      .from(listingApplications)
      .where(
        and(
          eq(listingApplications.organizationId, app.organizationId),
          eq(listingApplications.halalCertificateId, cert.id),
          ne(listingApplications.id, applicationId),
          notInArray(listingApplications.applicationStatus, ['REJECTED', 'WITHDRAWN']),
        ),
      )
      .limit(1);

    if (dupApps.length > 0) {
      throw new ServiceError(
        409,
        'DUPLICATE_ACTIVE_APPLICATION',
        `Another active application (${dupApps[0].referenceNumber ?? dupApps[0].id}) is already linked to certificate ${cert.externalCertNumber}.`,
      );
    }
  }

  const now = new Date();
  const nextVersion = (app.applicationVersion ?? 1) + (app.submittedAt ? 1 : 0);

  const submitted = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(listingApplications)
      .set({
        halalCertificateId: cert.id,
        externalCertNumber: cert.externalCertNumber,
        certVersionSnapshot: cert.certificateVersion,
        methodologyVersionSnapshot: cert.methodologyVersion,
        certValidUntilSnapshot: new Date(cert.validUntil),
        certLastValidatedAt: now,
        certValidationState: 'VALID_VERIFIED',
        applicationStatus: 'SUBMITTED',
        applicationVersion: nextVersion,
        completionPercentage: 100,
        accuracyDeclaredAt: app.accuracyDeclaredAt ?? now,
        accuracyDeclaredById: app.accuracyDeclaredById ?? ctx.user.id,
        submittedAt: app.submittedAt ?? now,
        currentBlockerReason: null,
        updatedAt: now,
      })
      .where(eq(listingApplications.id, applicationId))
      .returning();

    // Preserve immutable submission snapshot
    if (app.submittedAt) {
      await tx.insert(listingApplicationVersions).values({
        applicationId: app.id,
        versionNumber: nextVersion,
        changeType: 'RESUBMISSION',
        changeReason: 'Formal resubmission following INCOMPLETE status',
        snapshotJson: updated,
        createdByUserId: ctx.user.id,
      });
    } else {
      await tx
        .insert(listingApplicationVersions)
        .values({
          applicationId: app.id,
          versionNumber: 2,
          changeType: 'FORMAL_SUBMISSION',
          changeReason: 'Initial formal listing application submission',
          snapshotJson: updated,
          createdByUserId: ctx.user.id,
        })
        .onConflictDoNothing();
      await tx
        .update(listingApplications)
        .set({ applicationVersion: 2 })
        .where(eq(listingApplications.id, app.id));
      updated.applicationVersion = 2;
    }

    // Ensure all 5 independent pillar assessments exist
    const existingPillars = await tx
      .select()
      .from(listingPillarAssessments)
      .where(eq(listingPillarAssessments.applicationId, applicationId));

    for (const pillar of FIVE_PILLARS) {
      if (!existingPillars.some((p) => p.pillarDomain === pillar)) {
        await tx.insert(listingPillarAssessments).values({
          applicationId,
          pillarDomain: pillar,
          assessmentOutcome: 'NOT_ASSESSED',
          assessmentStatus: 'UNASSIGNED',
          assessmentVersion: 1,
          riskClassification: 'MEDIUM',
          pillarDataJson:
            pillar === 'SHARIA'
              ? {
                  certificateId: cert.id,
                  externalCertNumber: cert.externalCertNumber,
                  certificateVersion: cert.certificateVersion,
                  methodologyVersion: cert.methodologyVersion,
                  validUntil: cert.validUntil,
                  shariaStandardRef: cert.shariaStandardRef,
                }
              : {},
          certificateValidatedAt: pillar === 'SHARIA' ? now : null,
        });
      }
    }

    await tx.insert(listingApplicationStatusHistory).values({
      applicationId,
      previousStatus: app.applicationStatus,
      newStatus: 'SUBMITTED',
      changedByUserId: ctx.user.id,
      reason: `Formal submission validated against Halal Certificate ${cert.externalCertNumber} (v${cert.certificateVersion})`,
    });

    await createNotification(
      {
        recipientUserId: ctx.user.id,
        applicationId,
        notificationType: 'APPLICATION_SUBMITTED',
        titleEn: `Application ${updated.referenceNumber ?? updated.assetSymbol} Submitted`,
        titleAr: `تم تقديم طلب الإدراج ${updated.referenceNumber ?? updated.assetSymbol}`,
        bodyEn: `Your listing application for ${updated.projectName} has been formally submitted and queued for initial screening.`,
        bodyAr: `تم تقديم طلب الإدراج لمشروع ${updated.projectName} وإحالته إلى الفحص الأولي.`,
      },
      tx,
    );

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'project-listing-portal',
        actionName: 'LISTING_APPLICATION_SUBMITTED',
        targetEntityType: 'listing_applications',
        targetEntityId: applicationId,
        outcome: 'SUCCESS',
        justification: `Submitted application ${updated.referenceNumber} linked to ${cert.externalCertNumber}`,
        previousValues: { applicationStatus: app.applicationStatus },
        newValues: { applicationStatus: 'SUBMITTED', halalCertificateId: cert.id, version: updated.applicationVersion },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return updated;
  });

  await notifyUsersByRoles(['LISTING_ADMIN', 'LISTING_ANALYST', 'SHARIA_REVIEWER'], {
    applicationId,
    notificationType: 'NEW_LISTING_SUBMISSION',
    titleEn: `New Listing Application Submitted: ${submitted.projectName} (${submitted.assetSymbol})`,
    titleAr: `طلب إدراج جديد: ${submitted.projectName} (${submitted.assetSymbol})`,
    bodyEn: `Reference ${submitted.referenceNumber} is ready for initial screening and 5-pillar reviewer assignment.`,
    bodyAr: `الطلب المرجعي ${submitted.referenceNumber} جاهز للفحص الأولي وتعيين مراجعي المحاور الخمسة.`,
  });

  return { application: submitted, shariaEligibility: eligibility };
}

export async function amendSubmittedApplication(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  input: UpsertApplicationInput & { changeReason?: string },
  meta: RequestMetadata,
) {
  const db = getDb();
  const { app } = await assertApplicationAccess(ctx, applicationId, { requireApplicantOrgWrite: true });

  if (['DRAFT', 'REJECTED', 'WITHDRAWN', 'APPROVED'].includes(app.applicationStatus)) {
    throw new ServiceError(
      400,
      'AMENDMENT_NOT_ALLOWED',
      `Formal amendments apply to submitted in-review applications. Current status: ${app.applicationStatus}.`,
    );
  }

  const changeReason = cleanText(input.changeReason, 1000);
  if (changeReason.length < 10) {
    throw new ServiceError(400, 'INVALID_AMENDMENT_REASON', 'Amendment reason (>= 10 chars) is required.');
  }

  const mergedSectionData: ListingSectionData = {
    ...((app.sectionDataJson ?? {}) as ListingSectionData),
    ...(input.sectionDataJson ?? {}),
  };

  const nextWebsite = input.projectWebsite !== undefined ? cleanText(input.projectWebsite, 300) : app.projectWebsite;
  if (nextWebsite && !isValidHttpUrl(nextWebsite)) {
    throw new ServiceError(400, 'INVALID_URL', 'projectWebsite must be a valid HTTP or HTTPS URL.');
  }

  const nextNetwork = input.blockchainNetwork !== undefined ? cleanText(input.blockchainNetwork, 64) : app.blockchainNetwork;
  const nextContract = input.contractAddress !== undefined ? cleanText(input.contractAddress, 160) : app.contractAddress;
  const nextCertNo = input.externalCertNumber !== undefined ? cleanText(input.externalCertNumber, 64) : app.externalCertNumber;

  const eligibility = await evaluateListingEligibility({
    certificateId: input.halalCertificateId ?? app.halalCertificateId ?? undefined,
    externalCertNumber: nextCertNo || undefined,
    assetSymbol: input.assetSymbol ? cleanText(input.assetSymbol, 24).toUpperCase() : app.assetSymbol,
    blockchainNetwork: nextNetwork || app.networkStandard,
    contractAddress: nextContract || undefined,
  });

  if (!eligibility.eligible || !eligibility.certificate) {
    throw new ServiceError(
      422,
      'SHARIA_CERTIFICATE_INELIGIBLE',
      eligibility.disqualificationReason ?? 'Amended asset details failed Phase 3 Sharia Certificate match.',
    );
  }

  const now = new Date();
  const nextVersion = (app.applicationVersion ?? 1) + 1;

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(listingApplications)
      .set({
        projectName: input.projectName !== undefined ? cleanText(input.projectName, 160) : app.projectName,
        projectWebsite: nextWebsite,
        projectSummary: input.projectSummary !== undefined ? cleanText(input.projectSummary, 4000) : app.projectSummary,
        tokenName: input.tokenName !== undefined ? cleanText(input.tokenName, 120) : app.tokenName,
        blockchainNetwork: nextNetwork,
        contractAddress: nextContract,
        totalSupply: input.totalSupply !== undefined ? cleanText(input.totalSupply, 64) : app.totalSupply,
        circulatingSupply:
          input.circulatingSupply !== undefined ? cleanText(input.circulatingSupply, 64) : app.circulatingSupply,
        externalCertNumber: eligibility.certificate!.externalCertNumber,
        halalCertificateId: eligibility.certificate!.id,
        certLastValidatedAt: now,
        certValidationState: 'VALID_VERIFIED',
        applicationVersion: nextVersion,
        amendmentCount: (app.amendmentCount ?? 0) + 1,
        sectionDataJson: mergedSectionData,
        updatedAt: now,
      })
      .where(eq(listingApplications.id, applicationId))
      .returning();

    await tx.insert(listingApplicationVersions).values({
      applicationId,
      versionNumber: nextVersion,
      changeType: 'AMENDMENT',
      changeReason,
      snapshotJson: row,
      createdByUserId: ctx.user.id,
    });

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'project-listing-portal',
        actionName: 'LISTING_APPLICATION_AMENDED',
        targetEntityType: 'listing_applications',
        targetEntityId: applicationId,
        outcome: 'SUCCESS',
        justification: changeReason,
        previousValues: { applicationVersion: app.applicationVersion },
        newValues: { applicationVersion: nextVersion, amendmentCount: row.amendmentCount },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return row;
  });

  await notifyUsersByRoles(['LISTING_ADMIN', 'LISTING_ANALYST'], {
    applicationId,
    notificationType: 'APPLICATION_AMENDED',
    titleEn: `Application Amended (v${nextVersion}): ${updated.projectName}`,
    titleAr: `تعديل رسمي على طلب الإدراج (إصدار ${nextVersion}): ${updated.projectName}`,
    bodyEn: changeReason,
    bodyAr: changeReason,
  });

  return updated;
}

export async function getApplicationDetailForContext(ctx: SyncedAuthIdentity, applicationId: string) {
  const db = getDb();
  const { app, isInternal, isOrgMember } = await assertApplicationAccess(ctx, applicationId);

  const canViewUbo = isOrgMember || ctx.roles.some((r) => UBO_AUTHORIZED_INTERNAL_ROLES.includes(r));

  const [
    versions,
    teamMembers,
    beneficialOwners,
    jurisdictions,
    appDocs,
    pillarAssessments,
    assessmentHistory,
    findings,
    evidence,
    assignments,
    clarifications,
    clarificationResponses,
    risks,
    remediations,
    conflicts,
    votes,
    decisions,
    statusHistory,
    policies,
  ] = await Promise.all([
    db
      .select()
      .from(listingApplicationVersions)
      .where(eq(listingApplicationVersions.applicationId, applicationId))
      .orderBy(desc(listingApplicationVersions.versionNumber)),
    db.select().from(listingTeamMembers).where(eq(listingTeamMembers.applicationId, applicationId)),
    canViewUbo
      ? db.select().from(listingBeneficialOwners).where(eq(listingBeneficialOwners.applicationId, applicationId))
      : Promise.resolve([]),
    db
      .select()
      .from(listingJurisdictionDeclarations)
      .where(eq(listingJurisdictionDeclarations.applicationId, applicationId)),
    db
      .select({
        id: listingApplicationDocuments.id,
        applicationId: listingApplicationDocuments.applicationId,
        documentMetadataId: listingApplicationDocuments.documentMetadataId,
        sectionKey: listingApplicationDocuments.sectionKey,
        pillarDomain: listingApplicationDocuments.pillarDomain,
        documentRole: listingApplicationDocuments.documentRole,
        isMandatory: listingApplicationDocuments.isMandatory,
        reviewStatus: listingApplicationDocuments.reviewStatus,
        notes: listingApplicationDocuments.notes,
        createdAt: listingApplicationDocuments.createdAt,
        originalFileName: documentMetadata.originalFileName,
        mimeType: documentMetadata.mimeType,
        fileSizeBytes: documentMetadata.fileSizeBytes,
        sha256Digest: documentMetadata.sha256Digest,
        domainCategory: documentMetadata.domainCategory,
        storageProviderState: documentMetadata.storageProviderState,
      })
      .from(listingApplicationDocuments)
      .innerJoin(documentMetadata, eq(listingApplicationDocuments.documentMetadataId, documentMetadata.id))
      .where(eq(listingApplicationDocuments.applicationId, applicationId))
      .orderBy(desc(listingApplicationDocuments.createdAt)),
    db
      .select()
      .from(listingPillarAssessments)
      .where(eq(listingPillarAssessments.applicationId, applicationId)),
    isInternal
      ? db
          .select()
          .from(listingAssessmentHistory)
          .where(eq(listingAssessmentHistory.applicationId, applicationId))
          .orderBy(desc(listingAssessmentHistory.recordedAt))
      : Promise.resolve([]),
    isInternal
      ? db
          .select()
          .from(listingPillarFindings)
          .where(eq(listingPillarFindings.applicationId, applicationId))
          .orderBy(desc(listingPillarFindings.createdAt))
      : Promise.resolve([]),
    isInternal
      ? db
          .select()
          .from(listingAssessmentEvidence)
          .where(eq(listingAssessmentEvidence.applicationId, applicationId))
          .orderBy(desc(listingAssessmentEvidence.createdAt))
      : Promise.resolve([]),
    isInternal
      ? db
          .select()
          .from(listingReviewerAssignments)
          .where(eq(listingReviewerAssignments.applicationId, applicationId))
          .orderBy(desc(listingReviewerAssignments.assignedAt))
      : Promise.resolve([]),
    db
      .select()
      .from(listingClarificationRequests)
      .where(eq(listingClarificationRequests.applicationId, applicationId))
      .orderBy(desc(listingClarificationRequests.createdAt)),
    db
      .select()
      .from(listingClarificationResponses)
      .where(eq(listingClarificationResponses.applicationId, applicationId))
      .orderBy(desc(listingClarificationResponses.createdAt)),
    isInternal
      ? db
          .select()
          .from(listingRiskRegister)
          .where(eq(listingRiskRegister.applicationId, applicationId))
          .orderBy(desc(listingRiskRegister.createdAt))
      : Promise.resolve([]),
    isInternal
      ? db
          .select()
          .from(listingRemediationActions)
          .where(eq(listingRemediationActions.applicationId, applicationId))
          .orderBy(desc(listingRemediationActions.createdAt))
      : Promise.resolve([]),
    isInternal
      ? db
          .select()
          .from(listingConflictsOfInterest)
          .where(eq(listingConflictsOfInterest.applicationId, applicationId))
      : Promise.resolve([]),
    isInternal
      ? db
          .select()
          .from(listingCommitteeVotes)
          .where(eq(listingCommitteeVotes.applicationId, applicationId))
      : Promise.resolve([]),
    db
      .select()
      .from(listingDecisions)
      .where(eq(listingDecisions.applicationId, applicationId))
      .orderBy(desc(listingDecisions.decisionVersion)),
    db
      .select()
      .from(listingApplicationStatusHistory)
      .where(eq(listingApplicationStatusHistory.applicationId, applicationId))
      .orderBy(desc(listingApplicationStatusHistory.changedAt)),
    db.select().from(listingCommitteePolicies).where(eq(listingCommitteePolicies.policyCode, 'DEFAULT_LISTING_POLICY')).limit(1),
  ]);

  const userIdsToResolve = Array.from(
    new Set(
      [
        ...pillarAssessments.map((p) => p.reviewerUserId).filter(Boolean),
        ...assignments.map((a) => a.reviewerUserId).filter(Boolean),
        ...conflicts.map((c) => c.userId).filter(Boolean),
        ...votes.map((v) => v.memberUserId).filter(Boolean),
      ] as string[],
    ),
  );

  const userDirectory =
    userIdsToResolve.length > 0 && isInternal
      ? await db
          .select({ id: users.id, email: users.email, fullName: users.fullName })
          .from(users)
          .where(inArray(users.id, userIdsToResolve))
      : [];

  const completeness = evaluateApplicationCompleteness({
    projectName: app.projectName,
    projectWebsite: app.projectWebsite,
    projectSummary: app.projectSummary,
    tokenName: app.tokenName,
    assetSymbol: app.assetSymbol,
    blockchainNetwork: app.blockchainNetwork || app.networkStandard,
    contractAddress: app.contractAddress,
    totalSupply: app.totalSupply,
    circulatingSupply: app.circulatingSupply,
    externalCertNumber: app.externalCertNumber,
    accuracyDeclared: app.accuracyDeclared,
    accuracyDeclarationName: app.accuracyDeclarationName,
    sectionData: (app.sectionDataJson ?? {}) as ListingSectionData,
    teamCount: teamMembers.length,
    uboCount: beneficialOwners.length,
    jurisdictionCount: jurisdictions.length,
    documentCount: appDocs.length + (app.whitepaperDocId ? 1 : 0),
  });

  const gateCheck = isInternal ? await evaluateApprovalGateBlockers(applicationId) : null;

  return {
    application: mapAppSummary(app, pillarAssessments),
    completeness,
    versions,
    teamMembers,
    beneficialOwners,
    uboAccessMasked: !canViewUbo,
    jurisdictions,
    documents: appDocs,
    pillarAssessments,
    assessmentHistory,
    findings,
    evidence,
    assignments,
    clarifications: clarifications.map((c) => ({
      ...c,
      responses: clarificationResponses.filter((r) => r.clarificationRequestId === c.id),
    })),
    risks,
    remediations,
    conflicts,
    votes,
    decisions,
    statusHistory,
    committeePolicy: policies[0] ?? null,
    approvalGateStatus: gateCheck,
    userDirectory,
    isInternalView: isInternal,
  };
}

export async function addTeamMember(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  input: { fullName: string; roleTitle: string; country?: string; experienceSummary?: string; profileReference?: string },
) {
  const db = getDb();
  const { app } = await assertApplicationAccess(ctx, applicationId, { requireApplicantOrgWrite: true });
  if (!['DRAFT', 'INCOMPLETE'].includes(app.applicationStatus)) {
    throw new ServiceError(409, 'APPLICATION_LOCKED_AFTER_SUBMISSION', 'Cannot edit team members after formal submission.');
  }
  const fullName = cleanText(input.fullName, 160);
  const roleTitle = cleanText(input.roleTitle, 120);
  if (!fullName || !roleTitle) {
    throw new ServiceError(400, 'INVALID_TEAM_MEMBER', 'fullName and roleTitle are required.');
  }
  const [inserted] = await db
    .insert(listingTeamMembers)
    .values({
      applicationId,
      fullName,
      roleTitle,
      country: cleanText(input.country, 100),
      experienceSummary: cleanText(input.experienceSummary, 2000),
      profileReference: cleanText(input.profileReference, 300),
    })
    .returning();
  return inserted;
}

export async function addBeneficialOwner(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  input: {
    ownerName: string;
    ownershipPercentage: number;
    nationality?: string;
    residenceCountry?: string;
    isPoliticallyExposed?: boolean;
  },
) {
  const db = getDb();
  const { app } = await assertApplicationAccess(ctx, applicationId, { requireApplicantOrgWrite: true });
  if (!['DRAFT', 'INCOMPLETE'].includes(app.applicationStatus)) {
    throw new ServiceError(409, 'APPLICATION_LOCKED_AFTER_SUBMISSION', 'Cannot edit beneficial owners after formal submission.');
  }
  const ownerName = cleanText(input.ownerName, 160);
  const pct = Number(input.ownershipPercentage);
  if (!ownerName || !Number.isFinite(pct) || pct <= 0 || pct > 100) {
    throw new ServiceError(400, 'INVALID_UBO', 'ownerName and ownershipPercentage (0..100] are required.');
  }
  const [inserted] = await db
    .insert(listingBeneficialOwners)
    .values({
      applicationId,
      ownerName,
      ownershipPercentage: pct.toFixed(2),
      nationality: cleanText(input.nationality, 100),
      residenceCountry: cleanText(input.residenceCountry, 100),
      isPoliticallyExposed: Boolean(input.isPoliticallyExposed),
    })
    .returning();
  return inserted;
}

export async function addJurisdictionDeclaration(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  input: {
    jurisdictionCode: string;
    jurisdictionName: string;
    declarationType: 'OPERATING' | 'TARGET_MARKET' | 'RESTRICTED';
    regulatoryStatus?: string;
    licenseReference?: string;
    restrictionNotes?: string;
  },
) {
  const db = getDb();
  const { app } = await assertApplicationAccess(ctx, applicationId, { requireApplicantOrgWrite: true });
  if (!['DRAFT', 'INCOMPLETE'].includes(app.applicationStatus)) {
    throw new ServiceError(409, 'APPLICATION_LOCKED_AFTER_SUBMISSION', 'Cannot edit jurisdictions after formal submission.');
  }
  const jurisdictionCode = cleanText(input.jurisdictionCode, 16).toUpperCase();
  const jurisdictionName = cleanText(input.jurisdictionName, 120);
  if (!jurisdictionCode || !jurisdictionName || !['OPERATING', 'TARGET_MARKET', 'RESTRICTED'].includes(input.declarationType)) {
    throw new ServiceError(400, 'INVALID_JURISDICTION', 'Valid jurisdictionCode, jurisdictionName, and declarationType are required.');
  }
  const [inserted] = await db
    .insert(listingJurisdictionDeclarations)
    .values({
      applicationId,
      jurisdictionCode,
      jurisdictionName,
      declarationType: input.declarationType,
      regulatoryStatus: cleanText(input.regulatoryStatus, 80),
      licenseReference: cleanText(input.licenseReference, 160),
      restrictionNotes: cleanText(input.restrictionNotes, 1000),
    })
    .returning();
  return inserted;
}

export async function attachApplicationDocument(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  input: {
    documentMetadataId: string;
    sectionKey?: string;
    pillarDomain?: ListingPillarDomain | null;
    documentRole?: string;
    notes?: string;
  },
  meta: RequestMetadata,
) {
  const db = getDb();
  const { app, isInternal } = await assertApplicationAccess(ctx, applicationId);

  if (!isInternal && !['DRAFT', 'INCOMPLETE', 'CLARIFICATION_REQUESTED', 'APPLICANT_RESPONSE_RECEIVED'].includes(app.applicationStatus)) {
    throw new ServiceError(409, 'APPLICATION_LOCKED_AFTER_SUBMISSION', 'Documents can only be attached in draft or active clarification workflow.');
  }

  const docs = await db
    .select()
    .from(documentMetadata)
    .where(eq(documentMetadata.id, input.documentMetadataId))
    .limit(1);

  if (docs.length === 0) {
    throw new ServiceError(404, 'DOCUMENT_NOT_FOUND', 'Referenced document metadata record does not exist.');
  }

  if (docs[0].ownerUserId !== ctx.user.id && !isInternal) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'You can only attach private documents registered by your own account.');
  }

  const [linked] = await db
    .insert(listingApplicationDocuments)
    .values({
      applicationId,
      documentMetadataId: input.documentMetadataId,
      sectionKey: cleanText(input.sectionKey, 64) || 'supporting_documentation',
      pillarDomain: input.pillarDomain ?? null,
      documentRole: cleanText(input.documentRole, 64) || 'SUPPORTING_DOC',
      uploadedByUserId: ctx.user.id,
      notes: cleanText(input.notes, 1000),
    })
    .returning();

  if (input.pillarDomain) {
    const existingPillar = await db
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
      await db
        .update(listingPillarAssessments)
        .set({ evidenceCount: (existingPillar[0].evidenceCount ?? 0) + 1, updatedAt: new Date() })
        .where(eq(listingPillarAssessments.id, existingPillar[0].id));
    }
  }

  await appendAuditLog({
    actorUserId: ctx.user.id,
    actorFirebaseUid: ctx.user.firebaseUid,
    actorRoleCode: ctx.roles[0],
    moduleBoundary: 'project-listing-portal',
    actionName: 'LISTING_DOCUMENT_ATTACHED',
    targetEntityType: 'listing_application_documents',
    targetEntityId: linked.id,
    outcome: 'SUCCESS',
    newValues: { applicationId, documentMetadataId: input.documentMetadataId, pillarDomain: input.pillarDomain ?? null },
    ipAddress: meta.ipAddress ?? null,
    requestCorrelationId: meta.correlationId,
  });

  return linked;
}

export async function transitionApplicationWorkflowStatus(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  targetStatus: ListingApplicationStatus,
  reason: string,
  meta: RequestMetadata,
) {
  const db = getDb();
  const { app, isInternal, isOrgMember } = await assertApplicationAccess(ctx, applicationId);
  const cleanReason = cleanText(reason, 1500);

  if (cleanReason.length < 10) {
    throw new ServiceError(400, 'INVALID_TRANSITION_REASON', 'Status transition reason (>= 10 chars) is required.');
  }

  // Final committee outcomes must go through committeeGovernanceService
  if (['APPROVED', 'CONDITIONALLY_APPROVED', 'REJECTED'].includes(targetStatus) && app.applicationStatus === 'COMMITTEE_REVIEW') {
    throw new ServiceError(
      400,
      'USE_COMMITTEE_DECISION_ENDPOINT',
      'Final committee outcomes (APPROVED, CONDITIONALLY_APPROVED, REJECTED) must be recorded via the Listing Committee Decision workflow.',
    );
  }

  if (targetStatus === 'APPROVED' || targetStatus === 'CONDITIONALLY_APPROVED') {
    throw new ServiceError(
      400,
      'USE_COMMITTEE_DECISION_ENDPOINT',
      'Approval cannot bypass the Listing Committee Decision workflow.',
    );
  }

  // Role authorization by target transition
  if (!isInternal) {
    if (!(isOrgMember && targetStatus === 'WITHDRAWN')) {
      throw new ServiceError(
        403,
        'RBAC_FORBIDDEN',
        'Applicants may only withdraw their own organization application; internal workflow transitions require authorized governance permissions.',
      );
    }
  } else {
    const canTransitionInternal =
      ctx.permissions.includes('listing:screen') ||
      ctx.permissions.includes('listing:admin') ||
      ctx.permissions.includes('listing:committee:review') ||
      ctx.permissions.includes('listing:committee:decide') ||
      ctx.permissions.some((p) => p.startsWith('listing:pillar:'));

    if (!canTransitionInternal) {
      throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Missing permission to transition listing workflow status.');
    }
  }

  const currentStatus = app.applicationStatus as ListingApplicationStatus;
  if (!isValidListingTransition(currentStatus, targetStatus)) {
    throw new ServiceError(
      400,
      'INVALID_STATUS_TRANSITION',
      `Transition from '${currentStatus}' to '${targetStatus}' is not permitted by the Phase 4 workflow state machine.`,
    );
  }

  // Gate checks when advancing into UNDER_DUE_DILIGENCE or COMMITTEE_REVIEW
  if (['UNDER_DUE_DILIGENCE', 'COMMITTEE_REVIEW'].includes(targetStatus)) {
    const eligibility = await evaluateListingEligibility({
      certificateId: app.halalCertificateId ?? undefined,
      externalCertNumber: app.externalCertNumber || undefined,
      assetSymbol: app.assetSymbol,
      blockchainNetwork: app.blockchainNetwork || app.networkStandard,
      contractAddress: app.contractAddress || undefined,
    });

    if (!eligibility.eligible) {
      throw new ServiceError(
        422,
        'SHARIA_CERTIFICATE_INELIGIBLE',
        eligibility.disqualificationReason ?? 'Invalid Halal certificate blocks workflow progression.',
      );
    }
  }

  if (targetStatus === 'COMMITTEE_REVIEW') {
    const gate = await evaluateApprovalGateBlockers(applicationId);
    if (!gate.canEnterCommittee) {
      throw new ServiceError(
        422,
        'COMMITTEE_GATE_BLOCKED',
        `Cannot advance to COMMITTEE_REVIEW: ${gate.blockers.join(' | ')}`,
        gate,
      );
    }
  }

  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(listingApplications)
      .set({
        applicationStatus: targetStatus,
        onHoldReason: targetStatus === 'ON_HOLD' ? cleanReason : app.onHoldReason,
        updatedAt: now,
      })
      .where(eq(listingApplications.id, applicationId))
      .returning();

    await tx.insert(listingApplicationStatusHistory).values({
      applicationId,
      previousStatus: currentStatus,
      newStatus: targetStatus,
      changedByUserId: ctx.user.id,
      reason: cleanReason,
    });

    await createNotification(
      {
        recipientUserId: app.applicantUserId,
        applicationId,
        notificationType: 'APPLICATION_STATUS_CHANGED',
        titleEn: `Application Status Updated: ${targetStatus}`,
        titleAr: `تحديث حالة طلب الإدراج: ${targetStatus}`,
        bodyEn: `${app.referenceNumber ?? app.projectName} moved from ${currentStatus} to ${targetStatus}. Note: ${cleanReason}`,
        bodyAr: `انتقل الطلب ${app.referenceNumber ?? app.projectName} من ${currentStatus} إلى ${targetStatus}. السبب: ${cleanReason}`,
      },
      tx,
    );

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'project-listing-portal',
        actionName: 'LISTING_STATUS_TRANSITION',
        targetEntityType: 'listing_applications',
        targetEntityId: applicationId,
        outcome: 'SUCCESS',
        justification: cleanReason,
        previousValues: { applicationStatus: currentStatus },
        newValues: { applicationStatus: targetStatus },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return row;
  });

  return updated;
}
