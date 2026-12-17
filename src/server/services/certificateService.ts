import { and, desc, eq, gt, ilike, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { getDb, isPostgresConfigured } from '../../db/index.ts';
import { certificateStatusHistory, halalCertificates, users } from '../../db/schema.ts';
import type {
  CertificateLifecycleAction,
  CertificateListingEligibilityResult,
  CertificateRegistryStats,
  CertificateStatus,
  HalalCertificateRecord,
  HumanVerificationStatus,
  LocaleCode,
  PublicHalalCertificateRecord,
} from '../../shared/types/domain.ts';
import { appendAuditLog } from './auditService.ts';

/**
 * Authoritative Server-Side State Machine for Halal Certificate Status Transitions
 */
export const ALLOWED_STATUS_TRANSITIONS: Record<CertificateStatus, CertificateStatus[]> = {
  PENDING_VERIFICATION: ['VERIFIED', 'REQUIRES_REVIEW', 'REJECTED'],
  VERIFIED: ['REQUIRES_REVIEW', 'SUSPENDED', 'WITHDRAWN', 'EXPIRED'],
  REQUIRES_REVIEW: ['VERIFIED', 'SUSPENDED', 'WITHDRAWN', 'REJECTED'],
  SUSPENDED: ['REQUIRES_REVIEW', 'WITHDRAWN', 'VERIFIED'],
  EXPIRED: ['REQUIRES_REVIEW'], // Note: Full renewal creates a versioned certificate
  WITHDRAWN: [], // Terminal
  REJECTED: [], // Terminal
};

export function isValidStatusTransition(
  current: CertificateStatus,
  target: CertificateStatus,
): boolean {
  if (current === target) return true;
  const allowed = ALLOWED_STATUS_TRANSITIONS[current] ?? [];
  return allowed.includes(target);
}

export function normalizeAddress(addr: string): string {
  return addr.trim().toLowerCase();
}

export function normalizeNetwork(net: string): string {
  return net.trim().toLowerCase();
}

/**
 * Filter sensitive internal data for public presentation
 */
export function toPublicCertificateRecord(
  cert: HalalCertificateRecord,
): PublicHalalCertificateRecord {
  return {
    id: cert.id,
    externalCertNumber: cert.externalCertNumber,
    issuerPlatform: cert.issuerPlatform,
    certificateTitle: cert.certificateTitle || `${cert.assetSymbol} Sharia Certification`,
    certificateVersion: cert.certificateVersion,
    methodologyVersion: cert.methodologyVersion,
    projectName: cert.projectName,
    projectWebsite: cert.projectWebsite,
    assetSymbol: cert.assetSymbol,
    assetNameEn: cert.assetNameEn,
    assetNameAr: cert.assetNameAr,
    blockchainNetwork: cert.blockchainNetwork,
    contractAddress: cert.contractAddress,
    tokenType: cert.tokenType,
    shariaStandardRef: cert.shariaStandardRef,
    certStatus: cert.certStatus,
    humanVerificationStatus: cert.humanVerificationStatus,
    conditionsRestrictions: cert.conditionsRestrictions,
    documentSha256Digest: cert.documentSha256Digest,
    issuedAt: typeof cert.issuedAt === 'string' ? cert.issuedAt : new Date(cert.issuedAt).toISOString(),
    validUntil: typeof cert.validUntil === 'string' ? cert.validUntil : new Date(cert.validUntil).toISOString(),
    verifiedAt: cert.verifiedAt ? (typeof cert.verifiedAt === 'string' ? cert.verifiedAt : new Date(cert.verifiedAt).toISOString()) : null,
  };
}

/**
 * Duplicate Certificate Number Check
 */
export async function checkDuplicateCertificateNumber(
  certNumber: string,
  excludeId?: string,
): Promise<boolean> {
  const db = getDb();
  const trimmed = certNumber.trim();
  const conditions = [ilike(halalCertificates.externalCertNumber, trimmed)];
  if (excludeId) {
    conditions.push(ne(halalCertificates.id, excludeId));
  }
  const existing = await db
    .select({ id: halalCertificates.id })
    .from(halalCertificates)
    .where(and(...conditions))
    .limit(1);
  return existing.length > 0;
}

/**
 * Duplicate Active Asset Check (Blockchain Network + Contract Address)
 * Prevents multiple active certificates claiming the identical on-chain contract
 */
export async function checkDuplicateActiveAsset(
  network: string,
  contractAddress: string,
  excludeId?: string,
): Promise<{ isDuplicate: boolean; conflictingCert?: HalalCertificateRecord | null }> {
  const db = getDb();
  const normNet = normalizeNetwork(network);
  const normAddr = normalizeAddress(contractAddress);

  // If it's a native token with no contract (e.g. "NATIVE"), check symbol instead
  const isNative = normAddr === 'native' || normAddr === '0x0' || normAddr.length < 5;

  const rows = await db
    .select()
    .from(halalCertificates)
    .where(
      and(
        inArray(halalCertificates.certStatus, ['VERIFIED', 'PENDING_VERIFICATION', 'REQUIRES_REVIEW']),
        excludeId ? ne(halalCertificates.id, excludeId) : sql`TRUE`,
      ),
    );

  for (const row of rows) {
    if (normalizeNetwork(row.blockchainNetwork) === normNet) {
      if (isNative) {
        if (row.assetSymbol.toLowerCase() === network.toLowerCase()) {
          return { isDuplicate: true, conflictingCert: row as unknown as HalalCertificateRecord };
        }
      } else if (normalizeAddress(row.contractAddress) === normAddr) {
        return { isDuplicate: true, conflictingCert: row as unknown as HalalCertificateRecord };
      }
    }
  }

  return { isDuplicate: false, conflictingCert: null };
}

/**
 * Automatic Expiration Detection Scanner
 * Immediately marks certificates past validUntil as EXPIRED and writes immutable audit logs
 */
export async function scanAndMarkExpiredCertificates(): Promise<number> {
  if (!isPostgresConfigured()) return 0;
  const db = getDb();
  const now = new Date();

  const expiredCandidates = await db
    .select()
    .from(halalCertificates)
    .where(
      and(
        lt(halalCertificates.validUntil, now),
        inArray(halalCertificates.certStatus, ['VERIFIED', 'REQUIRES_REVIEW']),
      ),
    );

  let updatedCount = 0;

  for (const cert of expiredCandidates) {
    try {
      await db.transaction(async (tx) => {
        await tx
          .update(halalCertificates)
          .set({
            certStatus: 'EXPIRED',
            expiredAt: now,
            updatedAt: now,
          })
          .where(eq(halalCertificates.id, cert.id));

        await tx.insert(certificateStatusHistory).values({
          certificateId: cert.id,
          previousStatus: cert.certStatus,
          newStatus: 'EXPIRED',
          previousVerificationStatus: cert.humanVerificationStatus,
          newVerificationStatus: cert.humanVerificationStatus,
          actionName: 'AUTOMATIC_EXPIRATION_DETECTED',
          changedByUserId: cert.registeredByUserId,
          reason: `Automatic expiration trigger: validUntil (${new Date(cert.validUntil).toISOString()}) lapsed.`,
          changedAt: now,
        });

        await appendAuditLog(
          {
            actorUserId: null,
            actorFirebaseUid: null,
            actorRoleCode: 'SYSTEM_SCHEDULER',
            moduleBoundary: 'certificate-registry',
            actionName: 'CERTIFICATE_AUTOMATICALLY_EXPIRED',
            targetEntityType: 'halal_certificates',
            targetEntityId: cert.id,
            outcome: 'SUCCESS',
            justification: `Certificate ${cert.externalCertNumber} automatically marked EXPIRED after validity deadline.`,
            previousValues: { certStatus: cert.certStatus },
            newValues: { certStatus: 'EXPIRED' },
            requestCorrelationId: crypto.randomUUID(),
          },
          tx,
        );
      });
      try {
        const { revalidateApplicationsForCertificate } = await import('./listingWorkflowService.ts');
        await revalidateApplicationsForCertificate({
          certificateId: cert.id,
          newCertStatus: 'EXPIRED',
          reason: `Automatic expiration trigger: validUntil (${new Date(cert.validUntil).toISOString()}) lapsed.`,
          actorUserId: null,
        });
      } catch (revalErr) {
        console.error(`Failed to revalidate listing applications for expired cert ${cert.id}:`, revalErr);
      }
      updatedCount++;
    } catch (err) {
      console.error(`Failed to expire certificate ${cert.id}:`, err);
    }
  }

  return updatedCount;
}

/**
 * Authoritative Server-Side Sharia Eligibility Evaluation Engine
 * Non-negotiable gate for Phase 2 / Phase 3 project listing and trading admission
 */
export async function evaluateListingEligibility(params: {
  externalCertNumber?: string;
  certificateId?: string;
  assetSymbol?: string;
  blockchainNetwork?: string;
  contractAddress?: string;
}): Promise<CertificateListingEligibilityResult> {
  if (!isPostgresConfigured()) {
    return {
      eligible: false,
      status: 'NOT_FOUND',
      disqualificationReason: 'PostgreSQL database is not configured.',
    };
  }

  const db = getDb();
  let certRow: HalalCertificateRecord | null = null;

  if (params.certificateId) {
    const rows = await db
      .select()
      .from(halalCertificates)
      .where(eq(halalCertificates.id, params.certificateId))
      .limit(1);
    if (rows.length > 0) certRow = rows[0] as unknown as HalalCertificateRecord;
  } else if (params.externalCertNumber) {
    const rows = await db
      .select()
      .from(halalCertificates)
      .where(ilike(halalCertificates.externalCertNumber, params.externalCertNumber.trim()))
      .limit(1);
    if (rows.length > 0) certRow = rows[0] as unknown as HalalCertificateRecord;
  }

  if (!certRow) {
    return {
      eligible: false,
      status: 'NOT_FOUND',
      disqualificationReason:
        'No certificate record found in the authoritative Halal Certificate Registry. Only certificates issued by our Halal Certification Platform qualify for listing consideration.',
    };
  }

  const publicCert = toPublicCertificateRecord(certRow);

  // 1. Issuer Platform Check
  if (certRow.issuerPlatform !== 'HALAL_CERTIFICATION_PLATFORM') {
    return {
      eligible: false,
      status: certRow.certStatus,
      certificate: publicCert,
      disqualificationReason:
        'Disqualified: Halal Exchange only recognizes certificates issued by the Halal Certification Platform.',
    };
  }

  // 2. Status Check
  if (certRow.certStatus !== 'VERIFIED') {
    const statusReasons: Record<string, string> = {
      PENDING_VERIFICATION: 'Certificate is currently pending human verification by a Sharia Governance Reviewer.',
      REQUIRES_REVIEW: 'Certificate has been flagged for periodic or compliance review and is temporarily ineligible.',
      EXPIRED: 'Certificate has expired. Project must undergo Sharia renewal prior to listing eligibility.',
      SUSPENDED: 'Certificate is suspended. Commercial listing applications are halted.',
      WITHDRAWN: 'Certificate has been revoked/withdrawn by Sharia Governance.',
      REJECTED: 'Certificate was rejected during verification screening.',
    };
    return {
      eligible: false,
      status: certRow.certStatus,
      certificate: publicCert,
      disqualificationReason:
        statusReasons[certRow.certStatus] ?? `Certificate status '${certRow.certStatus}' does not qualify for listing.`,
    };
  }

  // 3. Expiration Check
  const now = new Date();
  if (new Date(certRow.validUntil) <= now) {
    return {
      eligible: false,
      status: 'EXPIRED',
      certificate: publicCert,
      disqualificationReason: `Certificate expired on ${new Date(certRow.validUntil).toISOString().slice(0, 10)}. Renewal required.`,
    };
  }

  // 4. Exact Asset Match Verification (Symbol, Network, and Contract Address)
  if (params.assetSymbol && certRow.assetSymbol.toUpperCase() !== params.assetSymbol.trim().toUpperCase()) {
    return {
      eligible: false,
      status: certRow.certStatus,
      certificate: publicCert,
      disqualificationReason: `Asset symbol mismatch: Certificate is for '${certRow.assetSymbol}', but application specified '${params.assetSymbol}'.`,
    };
  }

  if (
    params.blockchainNetwork &&
    normalizeNetwork(certRow.blockchainNetwork) !== normalizeNetwork(params.blockchainNetwork)
  ) {
    return {
      eligible: false,
      status: certRow.certStatus,
      certificate: publicCert,
      disqualificationReason: `Blockchain network mismatch: Certificate is registered for '${certRow.blockchainNetwork}', application specified '${params.blockchainNetwork}'.`,
    };
  }

  if (
    params.contractAddress &&
    normalizeAddress(certRow.contractAddress) !== normalizeAddress(params.contractAddress)
  ) {
    return {
      eligible: false,
      status: certRow.certStatus,
      certificate: publicCert,
      disqualificationReason: `Contract address mismatch: Certificate specifies '${certRow.contractAddress}', application specified '${params.contractAddress}'.`,
    };
  }

  // 5. Conditions and Restrictions Check
  const restrictionsLower = (certRow.conditionsRestrictions || '').toLowerCase();
  if (
    restrictionsLower.includes('prohibit_listing') ||
    restrictionsLower.includes('listing_blocked') ||
    restrictionsLower.includes('revocation_pending')
  ) {
    return {
      eligible: false,
      status: certRow.certStatus,
      certificate: publicCert,
      disqualificationReason: `Certificate contains active disqualifying restriction: ${certRow.conditionsRestrictions}`,
    };
  }

  return {
    eligible: true,
    status: 'VERIFIED',
    certificate: publicCert,
  };
}

/**
 * Fetch Registry Dashboard Statistics
 */
export async function getCertificateRegistryStats(): Promise<CertificateRegistryStats> {
  if (!isPostgresConfigured()) {
    return {
      totalCount: 0,
      verifiedCount: 0,
      pendingCount: 0,
      requiresReviewCount: 0,
      expiredCount: 0,
      suspendedCount: 0,
      withdrawnCount: 0,
      rejectedCount: 0,
      upcomingExpirationsCount: 0,
    };
  }

  const db = getDb();
  const rows = await db.select({ certStatus: halalCertificates.certStatus, validUntil: halalCertificates.validUntil }).from(halalCertificates);

  const now = Date.now();
  const in30Days = now + 30 * 24 * 60 * 60 * 1000;

  const stats: CertificateRegistryStats = {
    totalCount: rows.length,
    verifiedCount: 0,
    pendingCount: 0,
    requiresReviewCount: 0,
    expiredCount: 0,
    suspendedCount: 0,
    withdrawnCount: 0,
    rejectedCount: 0,
    upcomingExpirationsCount: 0,
  };

  for (const r of rows) {
    switch (r.certStatus) {
      case 'VERIFIED':
        stats.verifiedCount++;
        break;
      case 'PENDING_VERIFICATION':
        stats.pendingCount++;
        break;
      case 'REQUIRES_REVIEW':
        stats.requiresReviewCount++;
        break;
      case 'EXPIRED':
        stats.expiredCount++;
        break;
      case 'SUSPENDED':
        stats.suspendedCount++;
        break;
      case 'WITHDRAWN':
        stats.withdrawnCount++;
        break;
      case 'REJECTED':
        stats.rejectedCount++;
        break;
    }

    if (r.certStatus === 'VERIFIED') {
      const vTime = new Date(r.validUntil).getTime();
      if (vTime > now && vTime <= in30Days) {
        stats.upcomingExpirationsCount++;
      }
    }
  }

  return stats;
}
