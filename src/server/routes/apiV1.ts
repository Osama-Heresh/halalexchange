import crypto from 'crypto';
import { and, desc, eq, ilike, inArray, isNull, or } from 'drizzle-orm';
import express from 'express';
import { checkPostgresConnectivity, getDb, isPostgresConfigured } from '../../db/index.ts';
import {
  aiAdvisoryLogs,
  certificateStatusHistory,
  demoSpotOrders,
  documentMetadata,
  generalInquiries,
  halalCertificates,
  institutionalPartnershipInquiries,
  listingApplications,
  listingPillarAssessments,
  projectInterestInquiries,
  spotMarkets,
  userRoles,
  users,
} from '../../db/schema.ts';
import type {
  CertificateLifecycleAction,
  CertificateStatus,
  DemoSpotOrderRequest,
  HalalCertificateRecord,
  LocaleCode,
  RoleCode,
} from '../../shared/types/domain.ts';
import { getServerConfig } from '../config/env.ts';
import {
  optionalAuth,
  requireAnyRole,
  requireAuth,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { appendAuditLog, queryAuditLogs } from '../services/auditService.ts';
import {
  checkDuplicateActiveAsset,
  checkDuplicateCertificateNumber,
  evaluateListingEligibility,
  getCertificateRegistryStats,
  isValidStatusTransition,
  scanAndMarkExpiredCertificates,
  toPublicCertificateRecord,
} from '../services/certificateService.ts';
import {
  API_ENDPOINTS,
  DATABASE_TABLES,
  DEMO_SPOT_MARKETS,
  RBAC_MATRIX,
  ROLES,
  SAMPLE_LISTING_APPLICATIONS,
} from '../services/foundationData.ts';
import {
  generateCertificateReviewAdvisory,
  generateGovernanceAdvisory,
} from '../services/geminiAdvisory.ts';
import {
  ALLOWED_DOCUMENT_CATEGORIES,
  buildPrivateObjectKey,
  getObjectStorageStatus,
  validateDocumentMetadataInput,
  type DocumentDomainCategory,
} from '../services/objectStorage.ts';
import {
  checkRedisConnectivity,
  createRateLimiter,
  deleteCachedValue,
  getCachedValue,
  setCachedValue,
} from '../services/redisClient.ts';
import {
  VALID_INQUIRY_REVIEW_STATUSES,
  sanitizeText,
  validateGeneralInquiryInput,
  validateInstitutionalInquiryInput,
  validateProjectInterestInput,
} from '../services/inquiryValidation.ts';
import { revalidateApplicationsForCertificate } from '../services/listingWorkflowService.ts';
import { createListingRouter } from './listingRoutes.ts';
import {
  activateOrUpdateDemoSpotMarket,
  cancelDemoSpotOrder,
  decideCustomerKycAdmin,
  getCustomerAccountOverview,
  getCustomerDemoPortfolio,
  getMarketDetailWithOrderBook,
  listAdminExchangeOperations,
  listCustomerDemoOrders,
  listMarketsWithLiveRevalidation,
  placeDemoSpotOrder,
  previewDemoSpotOrder,
  resetCustomerDemoPortfolio,
  simulateFillOpenDemoOrder,
  submitCustomerKycRequest,
  toggleCustomerWatchlist,
  updateCustomerAccountSettings,
  getExecutiveDashboardStats,
  updateUserAccountStatusAdmin,
} from '../services/exchangeService.ts';
import {
  listProviderIntegrations,
  testProviderConnection,
  toggleProviderConfig,
} from '../services/providerIntegrationService.ts';
import {
  getControlledPilotAcceptanceReport,
  getControlledPilotStatus,
  listPilotDefects,
  PILOT_WORKFLOW_SCENARIOS,
} from '../services/pilotGovernanceService.ts';

const VALID_ROLES: RoleCode[] = [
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
  'CUSTOMER_SUPPORT',
  'PROJECT_APPLICANT',
  'INDIVIDUAL_CUSTOMER',
];

const INTERNAL_DOC_AUDIT_ROLES: RoleCode[] = [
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

export function createApiV1Router(): express.Router {
  const router = express.Router();

  // Apply rate limiting across API v1 (Redis when connected, documented in-memory dev fallback otherwise)
  router.use(createRateLimiter({ windowSeconds: 60, maxRequests: 120, keyPrefix: 'api_v1' }));

  // --------------------------------------------------------------------------
  // 1. INFRASTRUCTURE HEALTH & READINESS (Honest Connectivity Reporting)
  // --------------------------------------------------------------------------
  router.get('/health', async (req: AuthenticatedRequest, res) => {
    const config = getServerConfig();
    const pgStatus = await checkPostgresConnectivity();

    res.status(pgStatus.connected || !pgStatus.configured ? 200 : 503).json({
      ok: pgStatus.connected,
      data: {
        service: 'halal-exchange-phase1-api',
        legalOwner: 'Heresh Technologies USA LLC (Proposed Wyoming LLC)',
        executionMode: config.executionMode,
        custodyEnabled: config.custodyEnabled,
        marginEnabled: config.marginEnabled,
        postgres: pgStatus,
      },
      meta: {
        executionMode: config.executionMode,
        correlationId: req.correlationId,
        timestamp: new Date().toISOString(),
      },
    });
  });

  router.get('/ready', async (req: AuthenticatedRequest, res) => {
    const config = getServerConfig();
    const [pgStatus, redisStatus] = await Promise.all([
      checkPostgresConnectivity(),
      checkRedisConnectivity(),
    ]);
    const storageStatus = getObjectStorageStatus();

    const isProduction = config.nodeEnv === 'production';
    const ready = pgStatus.configured && pgStatus.connected && (!isProduction || redisStatus.connected);

    res.status(ready ? 200 : 503).json({
      ok: ready,
      data: {
        executionMode: config.executionMode,
        services: {
          postgresql: pgStatus,
          firebaseAuth: { configured: true, mode: 'operational_verifier' },
          redis: redisStatus,
          objectStorage: storageStatus,
          geminiAdvisory: {
            configured: config.geminiConfigured,
            authoritative: false,
          },
          halalCertPlatformLiveSync: {
            configured: false,
            mode: 'manual_registry_with_human_verification_phase1',
          },
        },
      },
      meta: {
        executionMode: config.executionMode,
        correlationId: req.correlationId,
        timestamp: new Date().toISOString(),
      },
    });
  });

  router.get('/architecture/overview', (req: AuthenticatedRequest, res) => {
    res.json({
      ok: true,
      data: {
        ecosystem: ['Halal Certification Platform', 'ExchangeMatch', 'Halal Exchange'],
        databaseTables: DATABASE_TABLES,
        apiEndpoints: API_ENDPOINTS,
      },
      meta: {
        executionMode: 'DEMO_ONLY',
        correlationId: req.correlationId,
        timestamp: new Date().toISOString(),
      },
    });
  });

  // --------------------------------------------------------------------------
  // 2. AUTHENTICATED USER PROFILE & SYNCED RBAC CONTEXT
  // --------------------------------------------------------------------------
  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({
      ok: true,
      data: req.authContext,
      meta: {
        executionMode: 'DEMO_ONLY',
        correlationId: req.correlationId,
        timestamp: new Date().toISOString(),
      },
    });
  });

  // --------------------------------------------------------------------------
  // 3. AUTHORITATIVE HALAL CERTIFICATE REGISTRY & LIFECYCLE MANAGEMENT
  // --------------------------------------------------------------------------

  // GET /certificates (Public search & listing with role-based internal masking)
  router.get('/certificates', optionalAuth, async (req: AuthenticatedRequest, res) => {
    if (!isPostgresConfigured()) {
      res.status(503).json({
        ok: false,
        error: { code: 'DATABASE_NOT_CONFIGURED', message: 'PostgreSQL is not configured.' },
      });
      return;
    }

    // Auto-expire certificates past validUntil deadline
    await scanAndMarkExpiredCertificates();

    const isStaff =
      req.authContext?.roles.some((r) =>
        [
          'PLATFORM_OWNER',
          'SUPER_ADMINISTRATOR',
          'COMPLIANCE_OFFICER',
          'SHARIA_GOVERNANCE_REVIEWER',
          'LISTING_COMMITTEE_MEMBER',
        ].includes(r),
      ) ?? false;

    const query = String(req.query.q ?? '').trim();
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const networkFilter = typeof req.query.network === 'string' ? req.query.network.trim() : '';

    const cacheKey = `certs:v3:${isStaff ? 'staff' : 'pub'}:${query.toLowerCase()}:${statusFilter}:${networkFilter}`;
    const cached = await getCachedValue(cacheKey);
    if (cached) {
      res.json(JSON.parse(cached));
      return;
    }

    try {
      const db = getDb();
      const conditions = [];

      // Public visitors cannot see PENDING_VERIFICATION or REJECTED certificates
      if (!isStaff) {
        conditions.push(inArray(halalCertificates.certStatus, ['VERIFIED', 'EXPIRED', 'SUSPENDED', 'WITHDRAWN']));
      }

      if (statusFilter) {
        if (!isStaff && (statusFilter === 'PENDING_VERIFICATION' || statusFilter === 'REJECTED')) {
          res.json({
            ok: true,
            data: {
              sourcePlatform: 'Halal Certification Platform (Authoritative Internal Registry)',
              integrityDisclaimer:
                'SHA-256 document digests verify uploaded file bytes only and are NOT proof of issuer authenticity. Only certificates issued by our Halal Certification Platform qualify for Halal Exchange listing consideration.',
              items: [],
            },
            meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
          });
          return;
        }
        conditions.push(eq(halalCertificates.certStatus, statusFilter as CertificateStatus));
      }

      if (networkFilter) {
        conditions.push(ilike(halalCertificates.blockchainNetwork, networkFilter));
      }

      if (query) {
        conditions.push(
          or(
            ilike(halalCertificates.externalCertNumber, `%${query}%`),
            ilike(halalCertificates.assetSymbol, `%${query}%`),
            ilike(halalCertificates.projectName, `%${query}%`),
            ilike(halalCertificates.assetNameEn, `%${query}%`),
            ilike(halalCertificates.contractAddress, `%${query}%`),
          ),
        );
      }

      const rows =
        conditions.length > 0
          ? await db
              .select()
              .from(halalCertificates)
              .where(and(...conditions))
              .orderBy(desc(halalCertificates.createdAt))
          : await db.select().from(halalCertificates).orderBy(desc(halalCertificates.createdAt));

      // Public receives masked records; Staff receives complete records
      const items = isStaff ? rows : (rows as unknown as HalalCertificateRecord[]).map(toPublicCertificateRecord);

      const responsePayload = {
        ok: true,
        data: {
          sourcePlatform: 'Halal Certification Platform (Authoritative Internal Registry)',
          integrityDisclaimer:
            'SHA-256 document digests verify uploaded file bytes only and are NOT proof of issuer authenticity. Only certificates issued by our Halal Certification Platform qualify for Halal Exchange listing consideration.',
          items,
          isStaffView: isStaff,
        },
        meta: {
          executionMode: 'DEMO_ONLY',
          correlationId: req.correlationId,
          timestamp: new Date().toISOString(),
        },
      };

      await setCachedValue(cacheKey, JSON.stringify(responsePayload), 15);
      res.json(responsePayload);
    } catch (err) {
      console.error('Certificate query error:', err);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to query certificate registry.' },
      });
    }
  });

  // GET /certificates/:id (Detail with public masking)
  router.get('/certificates/:id', optionalAuth, async (req: AuthenticatedRequest, res) => {
    if (!isPostgresConfigured()) {
      res.status(503).json({
        ok: false,
        error: { code: 'DATABASE_NOT_CONFIGURED', message: 'PostgreSQL is not configured.' },
      });
      return;
    }

    const idOrNumber = req.params.id.trim();
    const isStaff =
      req.authContext?.roles.some((r) =>
        [
          'PLATFORM_OWNER',
          'SUPER_ADMINISTRATOR',
          'COMPLIANCE_OFFICER',
          'SHARIA_GOVERNANCE_REVIEWER',
          'LISTING_COMMITTEE_MEMBER',
        ].includes(r),
      ) ?? false;

    try {
      const db = getDb();
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrNumber);
      const rows = await db
        .select()
        .from(halalCertificates)
        .where(
          isUuid
            ? or(
                eq(halalCertificates.id, idOrNumber),
                ilike(halalCertificates.externalCertNumber, idOrNumber),
              )
            : ilike(halalCertificates.externalCertNumber, idOrNumber),
        )
        .limit(1);

      if (rows.length === 0) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Certificate not found.' } });
        return;
      }

      const cert = rows[0];

      // Hide unapproved certificates from public viewers
      if (!isStaff && (cert.certStatus === 'PENDING_VERIFICATION' || cert.certStatus === 'REJECTED')) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Certificate not found or not published.' } });
        return;
      }

      const responseCert = isStaff ? cert : toPublicCertificateRecord(cert as unknown as HalalCertificateRecord);

      res.json({
        ok: true,
        data: {
          certificate: responseCert,
          isStaffView: isStaff,
          nonInvestmentDisclaimer:
            'A Sharia certificate does not constitute an endorsement, financial advice, or investment recommendation. Digital asset markets carry substantial risks.',
        },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      console.error('Certificate detail error:', err);
      res.status(500).json({ ok: false, error: { code: 'DATABASE_ERROR', message: 'Failed to fetch certificate.' } });
    }
  });

  // GET /certificates/:id/history (Lifecycle and verification history)
  router.get('/certificates/:id/history', requireAuth, async (req: AuthenticatedRequest, res) => {
    const certId = req.params.id;
    try {
      const db = getDb();
      const history = await db
        .select()
        .from(certificateStatusHistory)
        .where(eq(certificateStatusHistory.certificateId, certId))
        .orderBy(desc(certificateStatusHistory.changedAt));

      res.json({
        ok: true,
        data: { items: history },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      console.error('Certificate history error:', err);
      res.status(500).json({
        ok: false,
        error: { code: 'DATABASE_ERROR', message: 'Failed to fetch certificate status history.' },
      });
    }
  });

  // POST /certificates (Internal certificate registration with full Phase 3 metadata and duplicate checks)
  router.post(
    '/certificates',
    requireAuth,
    requirePermission('certificate:register', 'certificate-registry'),
    async (req: AuthenticatedRequest, res) => {
      const ctx = req.authContext!;
      const body = req.body as Record<string, unknown>;

      const externalCertNumber = String(body.externalCertNumber ?? '').trim();
      const certificateTitle = String(body.certificateTitle ?? '').trim();
      const certificateVersion = typeof body.certificateVersion === 'number' ? body.certificateVersion : 1;
      const methodologyVersion = String(body.methodologyVersion ?? '1.0').trim();

      const projectName = String(body.projectName ?? '').trim();
      const projectWebsite = body.projectWebsite ? String(body.projectWebsite).trim() : null;
      const projectDescription = body.projectDescription ? String(body.projectDescription).trim() : null;
      const countryOfIncorporation = body.countryOfIncorporation ? String(body.countryOfIncorporation).trim() : null;
      const contactInfo = body.contactInfo ? String(body.contactInfo).trim() : null;

      const assetSymbol = String(body.assetSymbol ?? '').trim().toUpperCase();
      const assetNameEn = String(body.assetNameEn ?? '').trim();
      const assetNameAr = String(body.assetNameAr ?? assetNameEn).trim();
      const blockchainNetwork = String(body.blockchainNetwork ?? '').trim();
      const contractAddress = String(body.contractAddress ?? '').trim();
      const tokenType = String(body.tokenType ?? 'TOKEN').trim();
      const decimals = typeof body.decimals === 'number' ? body.decimals : 18;

      const shariaStandardRef = String(body.shariaStandardRef ?? '').trim();
      const conditionsRestrictions = body.conditionsRestrictions ? String(body.conditionsRestrictions).trim() : null;
      const documentSha256Digest = String(body.documentSha256Digest ?? '').trim().toLowerCase();
      const documentMetadataId = typeof body.documentMetadataId === 'string' && body.documentMetadataId.trim() ? body.documentMetadataId.trim() : null;
      const certificateSourceRef = body.certificateSourceRef ? String(body.certificateSourceRef).trim() : null;

      const issuedAt = new Date(String(body.issuedAt ?? ''));
      const validUntil = new Date(String(body.validUntil ?? ''));

      // Validate core required fields
      if (
        !externalCertNumber ||
        !projectName ||
        !assetSymbol ||
        !assetNameEn ||
        !blockchainNetwork ||
        !contractAddress ||
        !shariaStandardRef ||
        !/^[a-f0-9]{64}$/.test(documentSha256Digest) ||
        Number.isNaN(issuedAt.getTime()) ||
        Number.isNaN(validUntil.getTime()) ||
        validUntil <= issuedAt
      ) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'INVALID_CERTIFICATE_PAYLOAD',
            message:
              'Required: externalCertNumber, projectName, assetSymbol, assetNameEn, blockchainNetwork, contractAddress, shariaStandardRef, 64-char hex SHA-256 digest, and valid issuedAt/validUntil (validUntil must be after issuedAt).',
          },
        });
        return;
      }

      // 1. Check duplicate external certificate number
      const isDuplicateNumber = await checkDuplicateCertificateNumber(externalCertNumber);
      if (isDuplicateNumber) {
        res.status(409).json({
          ok: false,
          error: {
            code: 'DUPLICATE_CERTIFICATE_NUMBER',
            message: `Certificate number '${externalCertNumber}' already exists in the registry.`,
          },
        });
        return;
      }

      // 2. Check duplicate active asset (Network + Contract Address)
      const assetCheck = await checkDuplicateActiveAsset(blockchainNetwork, contractAddress);
      if (assetCheck.isDuplicate) {
        res.status(409).json({
          ok: false,
          error: {
            code: 'DUPLICATE_ACTIVE_ASSET',
            message: `Another active certificate (${assetCheck.conflictingCert?.externalCertNumber} - ${assetCheck.conflictingCert?.assetSymbol}) is already registered for network '${blockchainNetwork}' and contract '${contractAddress}'.`,
          },
        });
        return;
      }

      try {
        const db = getDb();
        const created = await db.transaction(async (tx) => {
          const inserted = await tx
            .insert(halalCertificates)
            .values({
              externalCertNumber,
              issuerPlatform: 'HALAL_CERTIFICATION_PLATFORM',
              certificateTitle: certificateTitle || `${assetSymbol} Sharia Certification`,
              certificateVersion,
              methodologyVersion: methodologyVersion || '1.0',
              projectName,
              projectWebsite: projectWebsite || '',
              projectDescription: projectDescription || '',
              countryOfIncorporation: countryOfIncorporation || '',
              contactInfo: contactInfo || '',
              assetSymbol,
              assetNameEn,
              assetNameAr,
              blockchainNetwork,
              contractAddress,
              tokenType: tokenType || 'TOKEN',
              decimals: decimals ?? 18,
              shariaStandardRef,
              certStatus: 'PENDING_VERIFICATION',
              humanVerificationStatus: 'PENDING_REVIEW',
              conditionsRestrictions: conditionsRestrictions || '',
              documentMetadataId,
              documentSha256Digest,
              certificateSourceRef: certificateSourceRef || '',
              issuedAt,
              validUntil,
              registeredByUserId: ctx.user.id,
              lastUpdatedByUserId: ctx.user.id,
            })
            .returning();

          const cert = inserted[0];

          await tx.insert(certificateStatusHistory).values({
            certificateId: cert.id,
            previousStatus: null,
            newStatus: cert.certStatus,
            previousVerificationStatus: null,
            newVerificationStatus: cert.humanVerificationStatus,
            actionName: 'INITIAL_REGISTRATION',
            changedByUserId: ctx.user.id,
            reason: 'Initial certificate registration in Phase 3 registry awaiting human verification.',
          });

          await appendAuditLog(
            {
              actorUserId: ctx.user.id,
              actorFirebaseUid: ctx.user.firebaseUid,
              actorRoleCode: ctx.roles[0],
              moduleBoundary: 'certificate-registry',
              actionName: 'CERTIFICATE_REGISTERED_MANUAL',
              targetEntityType: 'halal_certificates',
              targetEntityId: cert.id,
              outcome: 'SUCCESS',
              justification: `Registered certificate ${externalCertNumber} for asset ${assetSymbol}`,
              newValues: { externalCertNumber, assetSymbol, blockchainNetwork, contractAddress, documentSha256Digest },
              ipAddress: req.ip || req.socket.remoteAddress || null,
              requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
            },
            tx,
          );

          return cert;
        });

        await deleteCachedValue('certs:v3:all');
        res.status(201).json({
          ok: true,
          data: { certificate: created },
          meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Certificate registration error:', err);
        res.status(500).json({
          ok: false,
          error: { code: 'CERTIFICATE_REGISTRATION_FAILED', message: 'Failed to register certificate.' },
        });
      }
    },
  );

  // PATCH /certificates/:id/lifecycle (Unified Phase 3 Lifecycle State Machine)
  router.patch(
    '/certificates/:id/lifecycle',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const ctx = req.authContext!;
      const certId = req.params.id;
      const body = req.body as {
        action?: CertificateLifecycleAction;
        targetStatus?: CertificateStatus;
        reason?: string;
        conditionsRestrictions?: string;
        internalReviewNotes?: string;
        supportingEvidenceRef?: string;
      };

      const action = body.action;
      const reason = String(body.reason ?? '').trim();
      const internalReviewNotes = body.internalReviewNotes ? String(body.internalReviewNotes).trim() : undefined;
      const conditionsRestrictions = body.conditionsRestrictions !== undefined ? String(body.conditionsRestrictions).trim() : undefined;
      const supportingEvidenceRef = body.supportingEvidenceRef ? String(body.supportingEvidenceRef).trim() : undefined;

      if (!action || reason.length < 10) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'INVALID_LIFECYCLE_REQUEST',
            message: 'Lifecycle action and detailed justification reason (>= 10 chars) are required.',
          },
        });
        return;
      }

      // Permission mapping per action
      const actionPermissions: Record<CertificateLifecycleAction, string[]> = {
        VERIFY: ['certificate:verify_human'],
        FLAG_REVIEW: ['certificate:review', 'certificate:verify_human'],
        REQUEST_REVIEW: ['certificate:review', 'certificate:verify_human'],
        SUSPEND: ['certificate:suspend', 'certificate:admin'],
        WITHDRAW: ['certificate:withdraw', 'certificate:admin'],
        REJECT: ['certificate:verify_human'],
        RENEW: ['certificate:register', 'certificate:verify_human'],
      };

      const requiredPerms = actionPermissions[action] ?? ['certificate:admin'];
      const hasPermission = ctx.permissions.some((p) => requiredPerms.includes(p));
      if (!hasPermission) {
        await appendAuditLog({
          actorUserId: ctx.user.id,
          actorFirebaseUid: ctx.user.firebaseUid,
          actorRoleCode: ctx.roles[0],
          moduleBoundary: 'certificate-registry',
          actionName: 'UNAUTHORIZED_LIFECYCLE_ATTEMPT',
          targetEntityType: 'halal_certificates',
          targetEntityId: certId,
          outcome: 'DENIED',
          justification: `Missing required permission (${requiredPerms.join(' or ')}) for action ${action}`,
          ipAddress: req.ip || req.socket.remoteAddress || null,
          requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
        });

        res.status(403).json({
          ok: false,
          error: {
            code: 'RBAC_FORBIDDEN',
            message: `Missing required permission to perform '${action}'.`,
          },
        });
        return;
      }

      try {
        const db = getDb();
        const existingRows = await db
          .select()
          .from(halalCertificates)
          .where(eq(halalCertificates.id, certId))
          .limit(1);

        if (existingRows.length === 0) {
          res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Certificate not found.' } });
          return;
        }

        const existing = existingRows[0];

        // Separation of duties: registrant cannot self-verify
        if (action === 'VERIFY' && existing.registeredByUserId === ctx.user.id) {
          await appendAuditLog({
            actorUserId: ctx.user.id,
            actorFirebaseUid: ctx.user.firebaseUid,
            actorRoleCode: ctx.roles[0],
            moduleBoundary: 'certificate-registry',
            actionName: 'CERTIFICATE_SELF_VERIFY_BLOCKED',
            targetEntityType: 'halal_certificates',
            targetEntityId: certId,
            outcome: 'DENIED',
            justification: 'Separation of duties: Certificate registrant cannot verify the same certificate.',
            ipAddress: req.ip || req.socket.remoteAddress || null,
            requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
          });

          res.status(403).json({
            ok: false,
            error: {
              code: 'SEPARATION_OF_DUTIES_VIOLATION',
              message: 'Certificate registrant cannot verify the same certificate.',
            },
          });
          return;
        }

        // Determine target status
        let targetStatus: CertificateStatus = 'VERIFIED';
        switch (action) {
          case 'VERIFY':
            targetStatus = 'VERIFIED';
            break;
          case 'SUSPEND':
            targetStatus = 'SUSPENDED';
            break;
          case 'WITHDRAW':
            targetStatus = 'WITHDRAWN';
            break;
          case 'FLAG_REVIEW':
          case 'REQUEST_REVIEW':
            targetStatus = 'REQUIRES_REVIEW';
            break;
          case 'REJECT':
            targetStatus = 'REJECTED';
            break;
          case 'RENEW':
            targetStatus = 'VERIFIED';
            break;
        }

        // State machine transition validation
        if (!isValidStatusTransition(existing.certStatus as CertificateStatus, targetStatus)) {
          res.status(400).json({
            ok: false,
            error: {
              code: 'INVALID_STATUS_TRANSITION',
              message: `Cannot transition certificate status from '${existing.certStatus}' to '${targetStatus}'.`,
            },
          });
          return;
        }

        const now = new Date();
        const updateFields: Record<string, unknown> = {
          certStatus: targetStatus,
          lastUpdatedByUserId: ctx.user.id,
          updatedAt: now,
        };

        if (internalReviewNotes !== undefined) updateFields.internalReviewNotes = internalReviewNotes;
        if (conditionsRestrictions !== undefined) updateFields.conditionsRestrictions = conditionsRestrictions;
        if (supportingEvidenceRef !== undefined) updateFields.supportingEvidenceRef = supportingEvidenceRef;

        let newVerificationStatus = existing.humanVerificationStatus;

        if (action === 'VERIFY') {
          updateFields.verifiedByUserId = ctx.user.id;
          updateFields.verifiedAt = now;
          updateFields.lastVerificationAt = now;
          updateFields.humanVerificationStatus = 'VERIFIED_HUMAN';
          newVerificationStatus = 'VERIFIED_HUMAN';
        } else if (action === 'SUSPEND') {
          updateFields.suspendedAt = now;
          updateFields.suspensionReason = reason;
          updateFields.humanVerificationStatus = 'SUSPENDED';
          newVerificationStatus = 'SUSPENDED';
        } else if (action === 'WITHDRAW') {
          updateFields.withdrawnAt = now;
          updateFields.withdrawalReason = reason;
          updateFields.humanVerificationStatus = 'REVOKED';
          newVerificationStatus = 'REVOKED';
        } else if (action === 'REQUEST_REVIEW' || action === 'FLAG_REVIEW') {
          updateFields.humanVerificationStatus = 'REQUIRES_REVIEW';
          newVerificationStatus = 'REQUIRES_REVIEW';
        } else if (action === 'REJECT') {
          updateFields.humanVerificationStatus = 'REJECTED';
          newVerificationStatus = 'REJECTED';
        }

        const updated = await db.transaction(async (tx) => {
          const rows = await tx
            .update(halalCertificates)
            .set(updateFields)
            .where(eq(halalCertificates.id, certId))
            .returning();

          await tx.insert(certificateStatusHistory).values({
            certificateId: certId,
            previousStatus: existing.certStatus,
            newStatus: targetStatus,
            previousVerificationStatus: existing.humanVerificationStatus,
            newVerificationStatus,
            actionName: `LIFECYCLE_${action}`,
            changedByUserId: ctx.user.id,
            reason,
          });

          await appendAuditLog(
            {
              actorUserId: ctx.user.id,
              actorFirebaseUid: ctx.user.firebaseUid,
              actorRoleCode: ctx.roles[0],
              moduleBoundary: 'certificate-registry',
              actionName: `CERTIFICATE_${action}`,
              targetEntityType: 'halal_certificates',
              targetEntityId: certId,
              outcome: 'SUCCESS',
              justification: reason,
              previousValues: {
                certStatus: existing.certStatus,
                humanVerificationStatus: existing.humanVerificationStatus,
              },
              newValues: {
                certStatus: targetStatus,
                humanVerificationStatus: newVerificationStatus,
              },
              ipAddress: req.ip || req.socket.remoteAddress || null,
              requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
            },
            tx,
          );

          return rows[0];
        });

        let impactedListingApplications = 0;
        if (targetStatus !== 'VERIFIED') {
          impactedListingApplications = await revalidateApplicationsForCertificate({
            certificateId: certId,
            newCertStatus: targetStatus,
            reason,
            actorUserId: ctx.user.id,
          });
        }

        await deleteCachedValue('certs:v3:all');
        res.json({
          ok: true,
          data: { certificate: updated, impactedListingApplications },
          meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Certificate lifecycle error:', err);
        res.status(500).json({
          ok: false,
          error: { code: 'LIFECYCLE_ACTION_FAILED', message: 'Failed to execute certificate lifecycle transition.' },
        });
      }
    },
  );

  // Backward-compatible verification endpoint
  router.patch(
    '/certificates/:id/verify',
    requireAuth,
    requirePermission('certificate:verify_human', 'certificate-registry'),
    async (req: AuthenticatedRequest, res) => {
      const decision = req.body?.decision;
      const reason = String(req.body?.reason ?? '').trim();
      let action: CertificateLifecycleAction = 'VERIFY';
      if (decision === 'SUSPENDED') action = 'SUSPEND';
      else if (decision === 'REVOKED') action = 'WITHDRAW';
      else if (decision === 'REJECTED') action = 'REJECT';

      const ctx = req.authContext!;
      const certId = req.params.id;

      try {
        const db = getDb();
        const existingRows = await db
          .select()
          .from(halalCertificates)
          .where(eq(halalCertificates.id, certId))
          .limit(1);

        if (existingRows.length === 0) {
          res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Certificate not found.' } });
          return;
        }

        const existing = existingRows[0];
        if (action === 'VERIFY' && existing.registeredByUserId === ctx.user.id) {
          res.status(403).json({
            ok: false,
            error: {
              code: 'SEPARATION_OF_DUTIES_VIOLATION',
              message: 'Certificate registrant cannot verify the same certificate.',
            },
          });
          return;
        }

        const targetStatus: CertificateStatus =
          decision === 'VERIFIED'
            ? 'VERIFIED'
            : decision === 'SUSPENDED'
              ? 'SUSPENDED'
              : decision === 'REVOKED'
                ? 'WITHDRAWN'
                : 'REJECTED';
        const now = new Date();
        const updated = await db.transaction(async (tx) => {
          const rows = await tx
            .update(halalCertificates)
            .set({
              certStatus: targetStatus,
              humanVerificationStatus: targetStatus === 'VERIFIED' ? 'VERIFIED_HUMAN' : targetStatus,
              verifiedByUserId: ctx.user.id,
              verifiedAt: now,
              lastVerificationAt: now,
              updatedAt: now,
            })
            .where(eq(halalCertificates.id, certId))
            .returning();

          await tx.insert(certificateStatusHistory).values({
            certificateId: certId,
            previousStatus: existing.certStatus,
            newStatus: targetStatus,
            previousVerificationStatus: existing.humanVerificationStatus,
            newVerificationStatus: targetStatus === 'VERIFIED' ? 'VERIFIED_HUMAN' : targetStatus,
            actionName: `LIFECYCLE_${action}`,
            changedByUserId: ctx.user.id,
            reason: reason || `Updated via verification endpoint: ${decision}`,
          });

          await appendAuditLog(
            {
              actorUserId: ctx.user.id,
              actorFirebaseUid: ctx.user.firebaseUid,
              actorRoleCode: ctx.roles[0],
              moduleBoundary: 'certificate-registry',
              actionName: `CERTIFICATE_${action}`,
              targetEntityType: 'halal_certificates',
              targetEntityId: certId,
              outcome: 'SUCCESS',
              justification: reason || `Updated via verification endpoint: ${decision}`,
              newValues: { certStatus: targetStatus },
              ipAddress: req.ip || req.socket.remoteAddress || null,
              requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
            },
            tx,
          );

          return rows[0];
        });

        let impactedListingApplications = 0;
        if (targetStatus !== 'VERIFIED') {
          impactedListingApplications = await revalidateApplicationsForCertificate({
            certificateId: certId,
            newCertStatus: targetStatus,
            reason: reason || `Updated via verification endpoint: ${decision}`,
            actorUserId: ctx.user.id,
          });
        }

        await deleteCachedValue('certs:v3:all');
        res.json({
          ok: true,
          data: { certificate: updated, impactedListingApplications },
          meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Verify error:', err);
        res.status(500).json({ ok: false, error: { code: 'VERIFICATION_FAILED', message: 'Verification failed.' } });
      }
    },
  );

  // POST /certificates/:id/advisory-review (Non-authoritative Gemini review assist)
  router.post(
    '/certificates/:id/advisory-review',
    requireAuth,
    requireAnyRole(
      ['PLATFORM_OWNER', 'SUPER_ADMINISTRATOR', 'COMPLIANCE_OFFICER', 'SHARIA_GOVERNANCE_REVIEWER', 'LISTING_COMMITTEE_MEMBER'],
      'certificate-registry',
    ),
    async (req: AuthenticatedRequest, res) => {
      const ctx = req.authContext!;
      const certId = req.params.id;
      const locale = (req.body?.locale === 'ar' ? 'ar' : 'en') as LocaleCode;

      try {
        const db = getDb();
        const rows = await db
          .select()
          .from(halalCertificates)
          .where(eq(halalCertificates.id, certId))
          .limit(1);

        if (rows.length === 0) {
          res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Certificate not found.' } });
          return;
        }

        const cert = rows[0];
        const advisory = await generateCertificateReviewAdvisory(
          {
            externalCertNumber: cert.externalCertNumber,
            projectName: cert.projectName,
            assetSymbol: cert.assetSymbol,
            blockchainNetwork: cert.blockchainNetwork,
            contractAddress: cert.contractAddress,
            shariaStandardRef: cert.shariaStandardRef,
            conditionsRestrictions: cert.conditionsRestrictions || undefined,
          },
          locale,
        );

        // Record advisory execution in database
        const promptDigest = crypto
          .createHash('sha256')
          .update(`${cert.id}:${cert.externalCertNumber}:${locale}`)
          .digest('hex');

        await db.insert(aiAdvisoryLogs).values({
          requestedByUserId: ctx.user.id,
          domainContext: 'CERTIFICATE_REVIEW',
          modelIdentifier: advisory.modelUsed,
          promptDigest,
          advisoryOutput: JSON.stringify(advisory),
          isAuthoritative: false,
        });

        await appendAuditLog({
          actorUserId: ctx.user.id,
          actorFirebaseUid: ctx.user.firebaseUid,
          actorRoleCode: ctx.roles[0],
          moduleBoundary: 'certificate-registry',
          actionName: 'CERTIFICATE_ADVISORY_REVIEW_GENERATED',
          targetEntityType: 'halal_certificates',
          targetEntityId: cert.id,
          outcome: 'SUCCESS',
          justification: 'Generated non-authoritative AI advisory review for certificate',
          newValues: { modelUsed: advisory.modelUsed, isAuthoritative: false },
          ipAddress: req.ip || req.socket.remoteAddress || null,
          requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
        });

        res.json({
          ok: true,
          data: advisory,
          meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Certificate advisory review error:', err);
        res.status(500).json({
          ok: false,
          error: { code: 'ADVISORY_FAILED', message: 'Failed to generate certificate advisory analysis.' },
        });
      }
    },
  );

  // GET /admin/certificates/stats (Dashboard statistics for certificate registry)
  router.get(
    '/admin/certificates/stats',
    requireAuth,
    requireAnyRole(
      ['PLATFORM_OWNER', 'SUPER_ADMINISTRATOR', 'COMPLIANCE_OFFICER', 'SHARIA_GOVERNANCE_REVIEWER', 'LISTING_COMMITTEE_MEMBER'],
      'admin-console',
    ),
    async (req: AuthenticatedRequest, res) => {
      try {
        await scanAndMarkExpiredCertificates();
        const stats = await getCertificateRegistryStats();
        res.json({
          ok: true,
          data: stats,
          meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Certificate stats error:', err);
        res.status(500).json({
          ok: false,
          error: { code: 'DATABASE_ERROR', message: 'Failed to load certificate stats.' },
        });
      }
    },
  );

  // POST /listings/check-eligibility (Authoritative Sharia Eligibility Gatekeeper)
  router.post('/listings/check-eligibility', optionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        externalCertNumber?: string;
        certificateId?: string;
        assetSymbol?: string;
        blockchainNetwork?: string;
        contractAddress?: string;
      };

      const result = await evaluateListingEligibility(body);
      res.json({
        ok: true,
        data: result,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      console.error('Listing eligibility check error:', err);
      res.status(500).json({
        ok: false,
        error: { code: 'CHECK_FAILED', message: 'Failed to evaluate listing eligibility.' },
      });
    }
  });

  // --------------------------------------------------------------------------
  // 4. PHASE 5: SPOT-ONLY DEMO MARKETS, PORTFOLIO & EXCHANGE OPERATIONS
  // --------------------------------------------------------------------------
  router.get('/exchange/markets', optionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const search = typeof req.query.q === 'string' ? req.query.q : undefined;
      const includeIneligible = req.query.includeIneligible === 'true';
      const onlyWatchlisted = req.query.onlyWatchlisted === 'true';
      const userId = req.authContext?.user.id;

      const markets = await listMarketsWithLiveRevalidation({
        userId,
        includeIneligible,
        search,
        onlyWatchlisted,
      });

      res.json({
        ok: true,
        data: {
          banner: 'DEMO_ONLY — Simulated Spot Market Data. No Real Customer Funds, Custody, or Live Execution.',
          markets,
        },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Exchange markets error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'MARKET_QUERY_FAILED', message: err.message || 'Failed to fetch exchange markets.' },
      });
    }
  });

  router.get('/exchange/markets/:symbolOrId', optionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const target = req.params.symbolOrId;
      const userId = req.authContext?.user.id;
      const detail = await getMarketDetailWithOrderBook(target, userId);

      res.json({
        ok: true,
        data: detail,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Market detail error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'MARKET_DETAIL_FAILED', message: err.message || 'Failed to fetch market details.' },
      });
    }
  });

  router.get('/exchange/portfolio', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const portfolio = await getCustomerDemoPortfolio(ctx);
      res.json({
        ok: true,
        data: portfolio,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Portfolio error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'PORTFOLIO_FAILED', message: err.message || 'Failed to fetch customer portfolio.' },
      });
    }
  });

  router.post('/exchange/portfolio/reset', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const portfolio = await resetCustomerDemoPortfolio(ctx, {
        ipAddress: req.ip || req.socket.remoteAddress || null,
        correlationId: req.correlationId ?? crypto.randomUUID(),
      });
      res.json({
        ok: true,
        data: portfolio,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Portfolio reset error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'PORTFOLIO_RESET_FAILED', message: err.message || 'Failed to reset portfolio.' },
      });
    }
  });

  router.post('/exchange/orders/preview', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const preview = await previewDemoSpotOrder(ctx, req.body);
      res.json({
        ok: true,
        data: preview,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Order preview error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'ORDER_PREVIEW_FAILED', message: err.message || 'Failed to preview order.' },
      });
    }
  });

  router.post('/exchange/orders', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const order = await placeDemoSpotOrder(ctx, req.body, {
        ipAddress: req.ip || req.socket.remoteAddress || null,
        correlationId: req.correlationId ?? crypto.randomUUID(),
      });
      res.status(201).json({
        ok: true,
        data: { order },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Place order error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'ORDER_PLACEMENT_FAILED', message: err.message || 'Failed to place demo spot order.' },
      });
    }
  });

  router.get('/exchange/orders', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const statusFilter = typeof req.query.status === 'string' ? req.query.status : undefined;
      const orders = await listCustomerDemoOrders(ctx.user.id, statusFilter);
      res.json({
        ok: true,
        data: { items: orders },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('List orders error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'ORDERS_QUERY_FAILED', message: err.message || 'Failed to list demo orders.' },
      });
    }
  });

  router.post('/exchange/orders/:id/cancel', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const orderId = req.params.id;
      const reason = String(req.body?.reason ?? 'Cancelled by customer');
      const order = await cancelDemoSpotOrder(ctx, orderId, reason, {
        ipAddress: req.ip || req.socket.remoteAddress || null,
        correlationId: req.correlationId ?? crypto.randomUUID(),
      });
      res.json({
        ok: true,
        data: { order },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Cancel order error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'ORDER_CANCELLATION_FAILED', message: err.message || 'Failed to cancel demo order.' },
      });
    }
  });

  router.post('/exchange/orders/:id/simulate-fill', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const orderId = req.params.id;
      const order = await simulateFillOpenDemoOrder(ctx, orderId, {
        ipAddress: req.ip || req.socket.remoteAddress || null,
        correlationId: req.correlationId ?? crypto.randomUUID(),
      });
      res.json({
        ok: true,
        data: { order },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Simulate fill error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'SIMULATE_FILL_FAILED', message: err.message || 'Failed to simulate order fill.' },
      });
    }
  });

  router.post('/exchange/watchlist', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const spotMarketId = String(req.body?.spotMarketId ?? '');
      const add = Boolean(req.body?.add ?? true);
      const result = await toggleCustomerWatchlist(ctx, spotMarketId, add);
      res.json({
        ok: true,
        data: result,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Watchlist error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'WATCHLIST_FAILED', message: err.message || 'Failed to update watchlist.' },
      });
    }
  });

  router.get('/exchange/account/overview', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const overview = await getCustomerAccountOverview(ctx);
      res.json({
        ok: true,
        data: overview,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Account overview error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'ACCOUNT_OVERVIEW_FAILED', message: err.message || 'Failed to load account overview.' },
      });
    }
  });

  router.patch('/exchange/account/preferences', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const updated = await updateCustomerAccountSettings(ctx, req.body, {
        ipAddress: req.ip || req.socket.remoteAddress || null,
        correlationId: req.correlationId ?? crypto.randomUUID(),
      });
      res.json({
        ok: true,
        data: updated,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Account settings error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'ACCOUNT_SETTINGS_FAILED', message: err.message || 'Failed to update account settings.' },
      });
    }
  });

  router.post('/exchange/kyc/submit', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const result = await submitCustomerKycRequest(ctx, req.body, {
        ipAddress: req.ip || req.socket.remoteAddress || null,
        correlationId: req.correlationId ?? crypto.randomUUID(),
      });
      res.status(201).json({
        ok: true,
        data: result,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('KYC submit error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'KYC_SUBMIT_FAILED', message: err.message || 'Failed to submit KYC verification.' },
      });
    }
  });

  // Admin Exchange Operations
  router.get('/admin/exchange/operations', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const data = await listAdminExchangeOperations(ctx);
      res.json({
        ok: true,
        data,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Admin exchange ops error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'ADMIN_OPS_FAILED', message: err.message || 'Failed to load exchange admin operations.' },
      });
    }
  });

  router.post('/admin/exchange/markets/activate', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const market = await activateOrUpdateDemoSpotMarket(ctx, req.body, {
        ipAddress: req.ip || req.socket.remoteAddress || null,
        correlationId: req.correlationId ?? crypto.randomUUID(),
      });
      res.json({
        ok: true,
        data: { market },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Admin activate market error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'MARKET_ACTIVATION_FAILED', message: err.message || 'Failed to activate spot market.' },
      });
    }
  });

  router.post('/admin/customer/kyc/:id/decide', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const kycId = req.params.id;
      const { decision, decisionNotes } = req.body;
      const result = await decideCustomerKycAdmin(ctx, kycId, decision, decisionNotes, {
        ipAddress: req.ip || req.socket.remoteAddress || null,
        correlationId: req.correlationId ?? crypto.randomUUID(),
      });
      res.json({
        ok: true,
        data: result,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Admin KYC decide error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'KYC_DECIDE_FAILED', message: err.message || 'Failed to decide KYC verification.' },
      });
    }
  });

  // --------------------------------------------------------------------------
  // 5. PRIVATE OBJECT STORAGE METADATA & AUTHORIZATION (Zero Public URLs)
  // --------------------------------------------------------------------------
  router.get('/documents', requireAuth, async (req: AuthenticatedRequest, res) => {
    const ctx = req.authContext!;
    try {
      const db = getDb();
      const canInspectAll = ctx.roles.some((r) => INTERNAL_DOC_AUDIT_ROLES.includes(r));
      const rows = canInspectAll
        ? await db.select().from(documentMetadata).orderBy(desc(documentMetadata.createdAt)).limit(50)
        : await db
            .select()
            .from(documentMetadata)
            .where(eq(documentMetadata.ownerUserId, ctx.user.id))
            .orderBy(desc(documentMetadata.createdAt))
            .limit(50);

      res.json({
        ok: true,
        data: {
          storage: getObjectStorageStatus(),
          items: rows,
        },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      console.error('Document list error:', err);
      res.status(500).json({ ok: false, error: { code: 'DATABASE_ERROR', message: 'Failed to query documents.' } });
    }
  });

  router.post(
    '/documents/upload-intent',
    requireAuth,
    requirePermission('document:upload', 'object-storage'),
    async (req: AuthenticatedRequest, res) => {
      const ctx = req.authContext!;
      const body = req.body as {
        domainCategory?: DocumentDomainCategory;
        originalFileName?: string;
        mimeType?: string;
        fileSizeBytes?: number;
        sha256Digest?: string;
      };

      const requestedCategory: DocumentDomainCategory =
        body.domainCategory && ALLOWED_DOCUMENT_CATEGORIES.includes(body.domainCategory)
          ? body.domainCategory
          : 'LISTING_WHITEPAPER';

      const validation = validateDocumentMetadataInput({
        domainCategory: requestedCategory,
        originalFileName: String(body.originalFileName ?? ''),
        mimeType: String(body.mimeType ?? ''),
        fileSizeBytes: Number(body.fileSizeBytes ?? 0),
        sha256Digest: String(body.sha256Digest ?? ''),
      });

      if (!validation.valid || !validation.sanitizedFileName) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_DOCUMENT_METADATA', message: validation.error },
        });
        return;
      }

      const storageStatus = getObjectStorageStatus();
      const objectKey = buildPrivateObjectKey(
        body.domainCategory!,
        ctx.user.id,
        validation.sanitizedFileName,
      );

      try {
        const db = getDb();
        const created = await db.transaction(async (tx) => {
          const rows = await tx
            .insert(documentMetadata)
            .values({
              ownerUserId: ctx.user.id,
              domainCategory: body.domainCategory!,
              storageObjectKey: objectKey,
              originalFileName: validation.sanitizedFileName!,
              mimeType: body.mimeType!,
              fileSizeBytes: Number(body.fileSizeBytes),
              sha256Digest: body.sha256Digest!.toLowerCase(),
              storageProviderState: storageStatus.configured
                ? 'AWAITING_SIGNED_UPLOAD'
                : 'METADATA_ONLY_UNPROVISIONED',
            })
            .returning();

          await appendAuditLog(
            {
              actorUserId: ctx.user.id,
              actorFirebaseUid: ctx.user.firebaseUid,
              actorRoleCode: ctx.roles[0],
              moduleBoundary: 'object-storage',
              actionName: 'DOCUMENT_UPLOAD_INTENT_REGISTERED',
              targetEntityType: 'document_metadata',
              targetEntityId: rows[0].id,
              outcome: 'SUCCESS',
              newValues: {
                domainCategory: body.domainCategory,
                mimeType: body.mimeType,
                fileSizeBytes: body.fileSizeBytes,
                storageProviderState: rows[0].storageProviderState,
              },
              ipAddress: req.ip || req.socket.remoteAddress || null,
              requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
            },
            tx,
          );

          return rows[0];
        });

        res.status(201).json({
          ok: true,
          data: {
            document: created,
            storage: storageStatus,
            signedUploadUrl: null,
          },
          meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Upload intent error:', err);
        res.status(500).json({
          ok: false,
          error: { code: 'DOCUMENT_METADATA_FAILED', message: 'Failed to register private document metadata.' },
        });
      }
    },
  );

  router.get(
    '/documents/:id/authorize-download',
    requireAuth,
    requirePermission('document:download', 'object-storage'),
    async (req: AuthenticatedRequest, res) => {
      const ctx = req.authContext!;
      const docId = req.params.id;
      try {
        const db = getDb();
        const rows = await db
          .select()
          .from(documentMetadata)
          .where(eq(documentMetadata.id, docId))
          .limit(1);

        if (rows.length === 0) {
          res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Document metadata not found.' } });
          return;
        }

        const doc = rows[0];
        const isOwner = doc.ownerUserId === ctx.user.id;
        const isAuthorizedReviewer = ctx.roles.some((r) => INTERNAL_DOC_AUDIT_ROLES.includes(r));

        if (!isOwner && !isAuthorizedReviewer) {
          await appendAuditLog({
            actorUserId: ctx.user.id,
            actorFirebaseUid: ctx.user.firebaseUid,
            actorRoleCode: ctx.roles[0],
            moduleBoundary: 'object-storage',
            actionName: 'DOCUMENT_DOWNLOAD_DENIED',
            targetEntityType: 'document_metadata',
            targetEntityId: doc.id,
            outcome: 'DENIED',
            justification: 'Caller is neither document owner nor authorized compliance/governance reviewer.',
            ipAddress: req.ip || req.socket.remoteAddress || null,
            requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
          });

          res.status(403).json({
            ok: false,
            error: { code: 'RBAC_FORBIDDEN', message: 'Not authorized to access this private document.' },
          });
          return;
        }

        const storageStatus = getObjectStorageStatus();
        await appendAuditLog({
          actorUserId: ctx.user.id,
          actorFirebaseUid: ctx.user.firebaseUid,
          actorRoleCode: ctx.roles[0],
          moduleBoundary: 'object-storage',
          actionName: 'DOCUMENT_DOWNLOAD_AUTHORIZED',
          targetEntityType: 'document_metadata',
          targetEntityId: doc.id,
          outcome: 'SUCCESS',
          ipAddress: req.ip || req.socket.remoteAddress || null,
          requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
        });

        res.json({
          ok: true,
          data: {
            document: doc,
            storage: storageStatus,
            signedDownloadUrl: null,
          },
          meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Document download authorization error:', err);
        res.status(500).json({ ok: false, error: { code: 'DATABASE_ERROR', message: 'Document check failed.' } });
      }
    },
  );

  // --------------------------------------------------------------------------
  // 6. PROJECT LISTING PORTAL, 5-PILLAR DUE DILIGENCE & GOVERNANCE (Phase 4)
  // --------------------------------------------------------------------------
  router.use(createListingRouter());

  // --------------------------------------------------------------------------
  // 7. ADMIN RBAC GOVERNANCE & ROLE ASSIGNMENT (With Strict Separation of Duties)
  // --------------------------------------------------------------------------
  router.get(
    '/admin/rbac/matrix',
    requireAuth,
    requireAnyRole(
      ['PLATFORM_OWNER', 'SUPER_ADMINISTRATOR', 'COMPLIANCE_OFFICER', 'SHARIA_GOVERNANCE_REVIEWER', 'LISTING_COMMITTEE_MEMBER'],
      'admin-console',
    ),
    async (req: AuthenticatedRequest, res) => {
      try {
        const db = getDb();
        const dbUsers = await db
          .select({
            id: users.id,
            email: users.email,
            fullName: users.fullName,
            emailVerified: users.emailVerified,
            accountStatus: users.accountStatus,
            createdAt: users.createdAt,
          })
          .from(users)
          .orderBy(desc(users.createdAt))
          .limit(50);

        const activeAssignments = await db
          .select()
          .from(userRoles)
          .where(isNull(userRoles.revokedAt));

        res.json({
          ok: true,
          data: {
            roles: ROLES,
            matrix: RBAC_MATRIX,
            users: dbUsers.map((u) => ({
              ...u,
              assignedRoles: activeAssignments
                .filter((a) => a.userId === u.id)
                .map((a) => a.roleCode),
            })),
          },
          meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('RBAC matrix load error:', err);
        res.status(500).json({ ok: false, error: { code: 'DATABASE_ERROR', message: 'Failed to load RBAC matrix.' } });
      }
    },
  );

  router.post(
    '/admin/roles/assign',
    requireAuth,
    requirePermission('rbac:assign', 'admin-console'),
    async (req: AuthenticatedRequest, res) => {
      const ctx = req.authContext!;
      const body = req.body as {
        targetUserId?: string;
        roleCode?: RoleCode;
        reason?: string;
      };

      const targetUserId = String(body.targetUserId ?? '').trim();
      const roleCode = body.roleCode;
      const reason = String(body.reason ?? '').trim();

      if (!targetUserId || !roleCode || !VALID_ROLES.includes(roleCode) || reason.length < 10) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'INVALID_ROLE_ASSIGNMENT',
            message: 'targetUserId, valid roleCode, and justification reason (>= 10 chars) are required.',
          },
        });
        return;
      }

      // Prohibition: users cannot assign roles to themselves
      if (targetUserId === ctx.user.id) {
        await appendAuditLog({
          actorUserId: ctx.user.id,
          actorFirebaseUid: ctx.user.firebaseUid,
          actorRoleCode: ctx.roles[0],
          moduleBoundary: 'admin-console',
          actionName: 'SELF_ROLE_ASSIGNMENT_BLOCKED',
          targetEntityType: 'user_roles',
          targetEntityId: targetUserId,
          outcome: 'DENIED',
          justification: `Blocked self-assignment attempt for role ${roleCode}`,
          ipAddress: req.ip || req.socket.remoteAddress || null,
          requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
        });

        res.status(403).json({
          ok: false,
          error: {
            code: 'SELF_ROLE_ASSIGNMENT_FORBIDDEN',
            message: 'Users cannot assign roles to themselves.',
          },
        });
        return;
      }

      // Separation of duties: only PLATFORM_OWNER may grant PLATFORM_OWNER or SUPER_ADMINISTRATOR
      if (
        (roleCode === 'PLATFORM_OWNER' || roleCode === 'SUPER_ADMINISTRATOR') &&
        !ctx.roles.includes('PLATFORM_OWNER')
      ) {
        await appendAuditLog({
          actorUserId: ctx.user.id,
          actorFirebaseUid: ctx.user.firebaseUid,
          actorRoleCode: ctx.roles[0],
          moduleBoundary: 'admin-console',
          actionName: 'PRIVILEGE_ESCALATION_BLOCKED',
          targetEntityType: 'user_roles',
          targetEntityId: targetUserId,
          outcome: 'DENIED',
          justification: `Only PLATFORM_OWNER may assign ${roleCode}`,
          ipAddress: req.ip || req.socket.remoteAddress || null,
          requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
        });

        res.status(403).json({
          ok: false,
          error: {
            code: 'SEPARATION_OF_DUTIES_VIOLATION',
            message: `Only PLATFORM_OWNER may assign ${roleCode}.`,
          },
        });
        return;
      }

      try {
        const db = getDb();
        const targetUsers = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
        if (targetUsers.length === 0) {
          res.status(404).json({ ok: false, error: { code: 'USER_NOT_FOUND', message: 'Target user not found.' } });
          return;
        }

        await db.transaction(async (tx) => {
          const prevRoles = await tx
            .select({ roleCode: userRoles.roleCode })
            .from(userRoles)
            .where(and(eq(userRoles.userId, targetUserId), isNull(userRoles.revokedAt)));

          await tx
            .insert(userRoles)
            .values({
              userId: targetUserId,
              roleCode,
              grantedByUserId: ctx.user.id,
              grantReason: reason,
            })
            .onConflictDoUpdate({
              target: [userRoles.userId, userRoles.roleCode],
              set: {
                revokedAt: null,
                revokedByUserId: null,
                grantedByUserId: ctx.user.id,
                grantReason: reason,
                grantedAt: new Date(),
              },
            });

          await appendAuditLog(
            {
              actorUserId: ctx.user.id,
              actorFirebaseUid: ctx.user.firebaseUid,
              actorRoleCode: ctx.roles[0],
              moduleBoundary: 'admin-console',
              actionName: 'ROLE_ASSIGNED',
              targetEntityType: 'user_roles',
              targetEntityId: targetUserId,
              outcome: 'SUCCESS',
              justification: reason,
              previousValues: { roles: prevRoles.map((r) => r.roleCode) },
              newValues: { grantedRole: roleCode },
              ipAddress: req.ip || req.socket.remoteAddress || null,
              requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
            },
            tx,
          );
        });

        res.status(201).json({
          ok: true,
          data: { targetUserId, assignedRole: roleCode },
          meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Role assignment error:', err);
        res.status(500).json({ ok: false, error: { code: 'ROLE_ASSIGN_FAILED', message: 'Failed to assign role.' } });
      }
    },
  );

  // --------------------------------------------------------------------------
  // 8. APPEND-ONLY AUDIT LOGS & NON-AUTHORITATIVE GEMINI ADVISORY
  // --------------------------------------------------------------------------
  router.get(
    '/audit/logs',
    requireAuth,
    requirePermission('audit:read', 'compliance-audit'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const limit = Number.parseInt(String(req.query.limit ?? '50'), 10);
        const actionName = typeof req.query.action === 'string' ? req.query.action.trim() : undefined;
        const rows = await queryAuditLogs({ limit, actionName });
        res.json({
          ok: true,
          data: { items: rows },
          meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Audit log read error:', err);
        res.status(500).json({ ok: false, error: { code: 'DATABASE_ERROR', message: 'Failed to read audit logs.' } });
      }
    },
  );

  router.post(
    '/governance/advisory',
    requireAuth,
    requirePermission('ai_advisory:request', 'compliance-audit'),
    async (req: AuthenticatedRequest, res) => {
      const ctx = req.authContext!;
      try {
        const body = req.body as { topic?: string; locale?: LocaleCode };
        const topic =
          typeof body.topic === 'string' && body.topic.trim().length > 0
            ? body.topic.trim()
            : 'Spot Listing & Sharia Governance Boundary';
        const locale: LocaleCode = body.locale === 'ar' ? 'ar' : 'en';
        const result = await generateGovernanceAdvisory(topic, locale);

        const db = getDb();
        const promptDigest = crypto.createHash('sha256').update(topic).digest('hex');
        await db.insert(aiAdvisoryLogs).values({
          requestedByUserId: ctx.user.id,
          domainContext: 'COMPLIANCE_SUMMARY',
          modelIdentifier: result.modelUsed,
          promptDigest,
          advisoryOutput: result.advisoryText,
          isAuthoritative: false,
        });

        await appendAuditLog({
          actorUserId: ctx.user.id,
          actorFirebaseUid: ctx.user.firebaseUid,
          actorRoleCode: ctx.roles[0],
          moduleBoundary: 'compliance-audit',
          actionName: 'AI_ADVISORY_GENERATED',
          targetEntityType: 'ai_advisory_logs',
          targetEntityId: promptDigest,
          outcome: 'SUCCESS',
          newValues: { modelUsed: result.modelUsed, isAuthoritative: false },
          ipAddress: req.ip || req.socket.remoteAddress || null,
          requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
        });

        res.json({
          ok: true,
          data: result,
          meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Advisory generation error:', err);
        res.status(500).json({
          ok: false,
          error: { code: 'ADVISORY_UNAVAILABLE', message: 'Unable to generate non-authoritative governance brief.' },
        });
      }
    },
  );

  // --------------------------------------------------------------------------
  // 9. PHASE 2 PUBLIC INQUIRY CAPTURE & RBAC ADMIN REVIEW QUEUE
  // --------------------------------------------------------------------------
  const publicInquiryLimiter = createRateLimiter({
    windowSeconds: 600,
    maxRequests: 15,
    keyPrefix: 'public_inquiries',
  });

  const INQUIRY_REVIEW_ROLES: RoleCode[] = [
    'PLATFORM_OWNER',
    'SUPER_ADMINISTRATOR',
    'COMPLIANCE_OFFICER',
    'LISTING_COMMITTEE_MEMBER',
  ];

  router.post('/public/inquiries/general', publicInquiryLimiter, async (req: AuthenticatedRequest, res) => {
    if (!isPostgresConfigured()) {
      res.status(503).json({
        ok: false,
        error: { code: 'DATABASE_NOT_CONFIGURED', message: 'PostgreSQL is not configured.' },
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const validation = validateGeneralInquiryInput(body);
    if (validation.ok === false) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: validation.message,
          fieldErrors: validation.fieldErrors,
        },
      });
      return;
    }

    try {
      const db = getDb();
      const correlationId = req.correlationId ?? crypto.randomUUID();
      const [inserted] = await db
        .insert(generalInquiries)
        .values({
          ...validation.data,
          requestCorrelationId: correlationId,
        })
        .returning({
          id: generalInquiries.id,
          category: generalInquiries.category,
          reviewStatus: generalInquiries.reviewStatus,
          createdAt: generalInquiries.createdAt,
        });

      await appendAuditLog({
        actorUserId: null,
        actorFirebaseUid: null,
        actorRoleCode: 'PUBLIC_VISITOR',
        moduleBoundary: 'public-website',
        actionName: 'GENERAL_INQUIRY_SUBMITTED',
        targetEntityType: 'general_inquiries',
        targetEntityId: inserted.id,
        outcome: 'SUCCESS',
        newValues: { category: inserted.category, locale: validation.data.locale },
        ipAddress: req.ip || req.socket.remoteAddress || null,
        requestCorrelationId: correlationId,
      });

      res.status(201).json({
        ok: true,
        data: {
          referenceId: inserted.id,
          inquiryType: 'general',
          reviewStatus: inserted.reviewStatus,
          recordedForAdminReview: true,
          emailDeliveryConfigured: false,
          createdAt: inserted.createdAt,
        },
        meta: { executionMode: 'DEMO_ONLY', correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      console.error('General inquiry submission error:', err);
      res.status(500).json({
        ok: false,
        error: { code: 'INQUIRY_PERSIST_FAILED', message: 'Unable to persist contact inquiry.' },
      });
    }
  });

  router.post(
    '/public/inquiries/project-interest',
    publicInquiryLimiter,
    async (req: AuthenticatedRequest, res) => {
      if (!isPostgresConfigured()) {
        res.status(503).json({
          ok: false,
          error: { code: 'DATABASE_NOT_CONFIGURED', message: 'PostgreSQL is not configured.' },
        });
        return;
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const validation = validateProjectInterestInput(body);
      if (validation.ok === false) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: validation.message,
            fieldErrors: validation.fieldErrors,
          },
        });
        return;
      }

      try {
        const db = getDb();
        const correlationId = req.correlationId ?? crypto.randomUUID();
        const [inserted] = await db
          .insert(projectInterestInquiries)
          .values({
            ...validation.data,
            requestCorrelationId: correlationId,
          })
          .returning({
            id: projectInterestInquiries.id,
            tokenSymbol: projectInterestInquiries.tokenSymbol,
            halalCertificateStatus: projectInterestInquiries.halalCertificateStatus,
            reviewStatus: projectInterestInquiries.reviewStatus,
            createdAt: projectInterestInquiries.createdAt,
          });

        await appendAuditLog({
          actorUserId: null,
          actorFirebaseUid: null,
          actorRoleCode: 'PUBLIC_VISITOR',
          moduleBoundary: 'public-website',
          actionName: 'PROJECT_INTEREST_INQUIRY_SUBMITTED',
          targetEntityType: 'project_interest_inquiries',
          targetEntityId: inserted.id,
          outcome: 'SUCCESS',
          newValues: {
            tokenSymbol: inserted.tokenSymbol,
            halalCertificateStatus: inserted.halalCertificateStatus,
            locale: validation.data.locale,
          },
          ipAddress: req.ip || req.socket.remoteAddress || null,
          requestCorrelationId: correlationId,
        });

        res.status(201).json({
          ok: true,
          data: {
            referenceId: inserted.id,
            inquiryType: 'project-interest',
            reviewStatus: inserted.reviewStatus,
            recordedForAdminReview: true,
            emailDeliveryConfigured: false,
            nonGuaranteeNotice:
              'Submission records project interest for preliminary review only and does not guarantee Sharia certification or exchange listing.',
            createdAt: inserted.createdAt,
          },
          meta: { executionMode: 'DEMO_ONLY', correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Project interest submission error:', err);
        res.status(500).json({
          ok: false,
          error: { code: 'INQUIRY_PERSIST_FAILED', message: 'Unable to persist project interest inquiry.' },
        });
      }
    },
  );

  router.post(
    '/public/inquiries/institutional',
    publicInquiryLimiter,
    async (req: AuthenticatedRequest, res) => {
      if (!isPostgresConfigured()) {
        res.status(503).json({
          ok: false,
          error: { code: 'DATABASE_NOT_CONFIGURED', message: 'PostgreSQL is not configured.' },
        });
        return;
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const validation = validateInstitutionalInquiryInput(body);
      if (validation.ok === false) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: validation.message,
            fieldErrors: validation.fieldErrors,
          },
        });
        return;
      }

      try {
        const db = getDb();
        const correlationId = req.correlationId ?? crypto.randomUUID();
        const [inserted] = await db
          .insert(institutionalPartnershipInquiries)
          .values({
            ...validation.data,
            requestCorrelationId: correlationId,
          })
          .returning({
            id: institutionalPartnershipInquiries.id,
            organizationType: institutionalPartnershipInquiries.organizationType,
            partnershipInterest: institutionalPartnershipInquiries.partnershipInterest,
            reviewStatus: institutionalPartnershipInquiries.reviewStatus,
            createdAt: institutionalPartnershipInquiries.createdAt,
          });

        await appendAuditLog({
          actorUserId: null,
          actorFirebaseUid: null,
          actorRoleCode: 'PUBLIC_VISITOR',
          moduleBoundary: 'public-website',
          actionName: 'INSTITUTIONAL_INQUIRY_SUBMITTED',
          targetEntityType: 'institutional_partnership_inquiries',
          targetEntityId: inserted.id,
          outcome: 'SUCCESS',
          newValues: {
            organizationType: inserted.organizationType,
            partnershipInterest: inserted.partnershipInterest,
            locale: validation.data.locale,
          },
          ipAddress: req.ip || req.socket.remoteAddress || null,
          requestCorrelationId: correlationId,
        });

        res.status(201).json({
          ok: true,
          data: {
            referenceId: inserted.id,
            inquiryType: 'institutional',
            reviewStatus: inserted.reviewStatus,
            recordedForAdminReview: true,
            emailDeliveryConfigured: false,
            createdAt: inserted.createdAt,
          },
          meta: { executionMode: 'DEMO_ONLY', correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Institutional inquiry submission error:', err);
        res.status(500).json({
          ok: false,
          error: { code: 'INQUIRY_PERSIST_FAILED', message: 'Unable to persist institutional inquiry.' },
        });
      }
    },
  );

  router.get(
    '/admin/inquiries',
    requireAuth,
    requireAnyRole(INQUIRY_REVIEW_ROLES, 'admin-console'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const db = getDb();
        const [generalRows, projectRows, institutionalRows] = await Promise.all([
          db.select().from(generalInquiries).orderBy(desc(generalInquiries.createdAt)).limit(100),
          db.select().from(projectInterestInquiries).orderBy(desc(projectInterestInquiries.createdAt)).limit(100),
          db
            .select()
            .from(institutionalPartnershipInquiries)
            .orderBy(desc(institutionalPartnershipInquiries.createdAt))
            .limit(100),
        ]);

        res.json({
          ok: true,
          data: {
            general: generalRows,
            projectInterest: projectRows,
            institutional: institutionalRows,
          },
          meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Admin inquiry list error:', err);
        res.status(500).json({ ok: false, error: { code: 'DATABASE_ERROR', message: 'Failed to load inquiries.' } });
      }
    },
  );

  router.patch(
    '/admin/inquiries/:inquiryType/:id/review',
    requireAuth,
    requireAnyRole(INQUIRY_REVIEW_ROLES, 'admin-console'),
    async (req: AuthenticatedRequest, res) => {
      const ctx = req.authContext!;
      const inquiryType = String(req.params.inquiryType ?? '');
      const inquiryId = String(req.params.id ?? '').trim();
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        reviewStatus?: string;
        reviewNotes?: string;
      };

      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(inquiryId)) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'Valid inquiry UUID is required.' } });
        return;
      }

      const nextStatus = String(body.reviewStatus ?? '').trim();
      if (!VALID_INQUIRY_REVIEW_STATUSES.includes(nextStatus as typeof VALID_INQUIRY_REVIEW_STATUSES[number])) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_STATUS', message: 'Valid reviewStatus is required.' },
        });
        return;
      }

      const notes = sanitizeText(body.reviewNotes ?? '', 2000);
      const tableMap = {
        general: generalInquiries,
        project_interest: projectInterestInquiries,
        institutional: institutionalPartnershipInquiries,
      } as const;

      if (!(inquiryType in tableMap)) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_INQUIRY_TYPE', message: 'Unsupported inquiry type.' },
        });
        return;
      }

      const targetTable = tableMap[inquiryType as keyof typeof tableMap];

      try {
        const db = getDb();
        const updated = await db.transaction(async (tx) => {
          const existing = await tx
            .select({ id: targetTable.id, reviewStatus: targetTable.reviewStatus })
            .from(targetTable)
            .where(eq(targetTable.id, inquiryId))
            .limit(1);

          if (existing.length === 0) {
            return null;
          }

          const [row] = await tx
            .update(targetTable)
            .set({
              reviewStatus: nextStatus,
              reviewNotes: notes,
              reviewedByUserId: ctx.user.id,
              reviewedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(targetTable.id, inquiryId))
            .returning();

          await appendAuditLog(
            {
              actorUserId: ctx.user.id,
              actorFirebaseUid: ctx.user.firebaseUid,
              actorRoleCode: ctx.roles[0],
              moduleBoundary: 'admin-console',
              actionName: 'INQUIRY_REVIEW_UPDATED',
              targetEntityType: inquiryType,
              targetEntityId: inquiryId,
              outcome: 'SUCCESS',
              justification: notes || `Updated inquiry review status to ${nextStatus}`,
              previousValues: { reviewStatus: existing[0].reviewStatus },
              newValues: { reviewStatus: nextStatus },
              ipAddress: req.ip || req.socket.remoteAddress || null,
              requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
            },
            tx,
          );

          return row;
        });

        if (!updated) {
          res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Inquiry not found.' } });
          return;
        }

        res.json({
          ok: true,
          data: updated,
          meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
        });
      } catch (err) {
        console.error('Admin inquiry review update error:', err);
        res.status(500).json({ ok: false, error: { code: 'DATABASE_ERROR', message: 'Failed to update inquiry.' } });
      }
    },
  );

  router.get('/admin/executive/dashboard', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const data = await getExecutiveDashboardStats(ctx);
      res.json({
        ok: true,
        data,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Executive dashboard error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'EXECUTIVE_DASHBOARD_FAILED', message: err.message || 'Failed to load executive dashboard.' },
      });
    }
  });

  router.patch('/admin/users/:id/status', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const targetUserId = req.params.id;
      const { status: newStatus, reason } = req.body;
      const user = await updateUserAccountStatusAdmin(ctx, targetUserId, newStatus, reason, {
        ipAddress: req.ip || req.socket.remoteAddress || null,
        correlationId: req.correlationId ?? crypto.randomUUID(),
      });
      res.json({
        ok: true,
        data: { user },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Update user status error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'USER_STATUS_UPDATE_FAILED', message: err.message || 'Failed to update user status.' },
      });
    }
  });

  router.get('/admin/providers', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const data = await listProviderIntegrations(ctx);
      res.json({
        ok: true,
        data,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('List providers error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'PROVIDERS_LIST_FAILED', message: err.message || 'Failed to list provider integrations.' },
      });
    }
  });

  router.post('/admin/providers/:key/test', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const providerKey = req.params.key;
      const result = await testProviderConnection(ctx, providerKey, {
        ipAddress: req.ip || req.socket.remoteAddress || null,
        correlationId: req.correlationId ?? crypto.randomUUID(),
      });
      res.json({
        ok: true,
        data: result,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Test provider connection error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'PROVIDER_TEST_FAILED', message: err.message || 'Failed to test provider connection.' },
      });
    }
  });

  router.patch('/admin/providers/:key/config', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const providerKey = req.params.key;
      const { isEnabled } = req.body;
      const config = await toggleProviderConfig(ctx, providerKey, Boolean(isEnabled), {
        ipAddress: req.ip || req.socket.remoteAddress || null,
        correlationId: req.correlationId ?? crypto.randomUUID(),
      });
      res.json({
        ok: true,
        data: { config },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Toggle provider config error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'PROVIDER_CONFIG_FAILED', message: err.message || 'Failed to configure provider.' },
      });
    }
  });

  // --------------------------------------------------------------------------
  // PHASE 9: CONTROLLED PILOT, VALIDATION & OPERATIONAL ACCEPTANCE
  // --------------------------------------------------------------------------
  router.get('/pilot/status', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const data = await getControlledPilotStatus(ctx);
      res.json({
        ok: true,
        data,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Pilot status error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'PILOT_STATUS_FAILED', message: err.message || 'Failed to load pilot status.' },
      });
    }
  });

  router.get('/pilot/scenarios', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      res.json({
        ok: true,
        data: { scenarios: PILOT_WORKFLOW_SCENARIOS },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Pilot scenarios error:', err);
      res.status(500).json({ ok: false, error: { code: 'PILOT_SCENARIOS_FAILED', message: 'Failed to load scenarios.' } });
    }
  });

  router.get('/pilot/defects', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const defects = await listPilotDefects(ctx);
      res.json({
        ok: true,
        data: { defects },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Pilot defects error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'PILOT_DEFECTS_FAILED', message: err.message || 'Failed to list pilot defects.' },
      });
    }
  });

  router.get('/pilot/acceptance-report', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.authContext!;
      const report = await getControlledPilotAcceptanceReport(ctx);
      res.json({
        ok: true,
        data: { report },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err: any) {
      console.error('Pilot report error:', err);
      const status = err.statusCode || 500;
      res.status(status).json({
        ok: false,
        error: { code: err.code || 'PILOT_REPORT_FAILED', message: err.message || 'Failed to generate acceptance report.' },
      });
    }
  });

  return router;
}
