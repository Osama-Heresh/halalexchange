import crypto from 'crypto';
import { desc } from 'drizzle-orm';
import express, { type Response } from 'express';
import { getDb, isPostgresConfigured } from '../../db/index.ts';
import {
  aiAdvisoryLogs,
  listingApplications,
  listingPillarAssessments,
  listingRiskRegister,
} from '../../db/schema.ts';
import type {
  CommitteeDecisionType,
  ListingApplicationStatus,
  ListingPillarDomain,
  LocaleCode,
  PillarAssessmentOutcome,
  PillarAssessmentStatus,
  RiskRegisterStatus,
  RiskSeverity,
} from '../../shared/types/domain.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { appendAuditLog } from '../services/auditService.ts';
import {
  castCommitteeVote,
  declareConflictOfInterest,
  getDefaultCommitteePolicy,
  recordCommitteeDecision,
  updateCommitteePolicy,
} from '../services/committeeGovernanceService.ts';
import {
  addAssessmentEvidence,
  addPillarFinding,
  assignPillarReviewer,
  createClarificationRequest,
  createRemediationAction,
  createRiskRecord,
  respondToClarificationRequest,
  updatePillarAssessment,
  updatePillarFindingStatus,
  updateRemediationAction,
  updateRiskRecord,
} from '../services/dueDiligenceService.ts';
import {
  generatePhase4ApplicationAdvisory,
  type Phase4AdvisoryTask,
} from '../services/geminiAdvisory.ts';
import {
  addBeneficialOwner,
  addJurisdictionDeclaration,
  addTeamMember,
  amendSubmittedApplication,
  assertApplicationAccess,
  attachApplicationDocument,
  createDraftApplication,
  getApplicationDetailForContext,
  isInternalListingStaff,
  listApplicationsForContext,
  ServiceError,
  submitApplication,
  transitionApplicationWorkflowStatus,
  updateDraftApplication,
} from '../services/listingPortalService.ts';
import { listUserNotifications, markNotificationRead } from '../services/notificationService.ts';

function handleRouteError(req: AuthenticatedRequest, res: Response, err: unknown, fallbackCode: string) {
  if (err instanceof ServiceError) {
    res.status(err.statusCode).json({
      ok: false,
      error: { code: err.code, message: err.message, details: err.details },
      meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
    });
    return;
  }
  console.error(`[${fallbackCode}]`, err);
  res.status(500).json({
    ok: false,
    error: { code: fallbackCode, message: err instanceof Error ? err.message : 'Unexpected server error.' },
    meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
  });
}

function getReqMeta(req: AuthenticatedRequest) {
  return {
    ipAddress: req.ip || req.socket.remoteAddress || null,
    correlationId: req.correlationId ?? crypto.randomUUID(),
  };
}

export function createListingRouter(): express.Router {
  const router = express.Router();

  // --------------------------------------------------------------------------
  // Notifications (In-App Only — Email NOT configured)
  // --------------------------------------------------------------------------
  router.get('/notifications', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const items = await listUserNotifications(req.authContext!.user.id);
      res.json({
        ok: true,
        data: { items, deliveryChannel: 'IN_APP_ONLY', emailConfigured: false },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      handleRouteError(req, res, err, 'NOTIFICATIONS_FETCH_FAILED');
    }
  });

  router.patch('/notifications/:id/read', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const updated = await markNotificationRead(req.authContext!.user.id, req.params.id);
      if (!updated) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Notification not found.' } });
        return;
      }
      res.json({
        ok: true,
        data: { notification: updated },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      handleRouteError(req, res, err, 'NOTIFICATION_UPDATE_FAILED');
    }
  });

  // --------------------------------------------------------------------------
  // Committee Policy Configuration
  // --------------------------------------------------------------------------
  router.get('/listings/committee/policy', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const policy = await getDefaultCommitteePolicy();
      res.json({
        ok: true,
        data: { policy },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      handleRouteError(req, res, err, 'POLICY_FETCH_FAILED');
    }
  });

  router.patch('/listings/committee/policy', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const updated = await updateCommitteePolicy(req.authContext!, req.body, getReqMeta(req));
      res.json({
        ok: true,
        data: { policy: updated },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      handleRouteError(req, res, err, 'POLICY_UPDATE_FAILED');
    }
  });

  // --------------------------------------------------------------------------
  // Admin Overview & Export
  // --------------------------------------------------------------------------
  router.get('/listings/admin/overview', requireAuth, async (req: AuthenticatedRequest, res) => {
    const ctx = req.authContext!;
    if (!isInternalListingStaff(ctx) && !ctx.permissions.includes('listing:admin')) {
      res.status(403).json({
        ok: false,
        error: { code: 'RBAC_FORBIDDEN', message: 'Internal listing staff or admin permissions required.' },
      });
      return;
    }

    try {
      const db = getDb();
      const [apps, assessments, risks] = await Promise.all([
        db.select().from(listingApplications).orderBy(desc(listingApplications.updatedAt)),
        db.select().from(listingPillarAssessments),
        db.select().from(listingRiskRegister),
      ]);

      const byStatus: Record<string, number> = {};
      for (const a of apps) {
        byStatus[a.applicationStatus] = (byStatus[a.applicationStatus] ?? 0) + 1;
      }

      const openCriticalRisks = risks.filter(
        (r) => r.severity === 'CRITICAL' && !['RESOLVED', 'ACCEPTED_BY_AUTHORIZED_COMMITTEE'].includes(r.riskStatus),
      ).length;

      res.json({
        ok: true,
        data: {
          totalApplications: apps.length,
          byStatus,
          totalPillarAssessments: assessments.length,
          openCriticalRisks,
          canExport: ctx.permissions.includes('listing:export'),
          demoOnlyNotice: 'DEMO_ONLY governance pipeline; approved listings never activate live markets or trading.',
        },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      handleRouteError(req, res, err, 'ADMIN_OVERVIEW_FAILED');
    }
  });

  // --------------------------------------------------------------------------
  // Applications Collection (Org-Isolated List & Create Draft / Submit)
  // --------------------------------------------------------------------------
  router.get('/listings/applications', requireAuth, async (req: AuthenticatedRequest, res) => {
    const ctx = req.authContext!;
    const canList =
      ctx.permissions.includes('listing:read') ||
      ctx.permissions.includes('listing:create') ||
      ctx.permissions.includes('listing:submit') ||
      isInternalListingStaff(ctx);

    if (!canList) {
      res.status(403).json({
        ok: false,
        error: { code: 'RBAC_FORBIDDEN', message: 'Access denied: missing listing:read or applicant permissions.' },
      });
      return;
    }

    if (!isPostgresConfigured()) {
      res.status(503).json({ ok: false, error: { code: 'DATABASE_NOT_CONFIGURED', message: 'PostgreSQL required.' } });
      return;
    }

    try {
      const result = await listApplicationsForContext(ctx, {
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
      });
      res.json({
        ok: true,
        data: result,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      handleRouteError(req, res, err, 'LISTING_QUERY_FAILED');
    }
  });

  router.post('/listings/applications', requireAuth, async (req: AuthenticatedRequest, res) => {
    const ctx = req.authContext!;
    const canCreate =
      ctx.permissions.includes('listing:create') ||
      ctx.permissions.includes('listing:submit') ||
      ctx.permissions.includes('listing:apply');

    if (!canCreate) {
      await appendAuditLog({
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0] ?? 'NONE',
        moduleBoundary: 'project-listing-portal',
        actionName: 'UNAUTHORIZED_LISTING_CREATE_ATTEMPT',
        targetEntityType: 'listing_applications',
        targetEntityId: 'NEW',
        outcome: 'DENIED',
        justification: 'Missing listing:create or listing:submit permission.',
        ipAddress: req.ip || req.socket.remoteAddress || null,
        requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
      });
      res.status(403).json({
        ok: false,
        error: { code: 'RBAC_FORBIDDEN', message: 'Missing listing:create permission to initiate a listing application.' },
      });
      return;
    }

    try {
      const body = req.body as Record<string, unknown>;
      const submitImmediately = body.submitImmediately === true;
      const result = await createDraftApplication(ctx, body, getReqMeta(req));

      if (submitImmediately) {
        const submitted = await submitApplication(ctx, result.application.id, getReqMeta(req));
        res.status(201).json({
          ok: true,
          data: submitted,
          meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
        });
        return;
      }

      res.status(201).json({
        ok: true,
        data: result,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      handleRouteError(req, res, err, 'LISTING_CREATE_FAILED');
    }
  });

  // --------------------------------------------------------------------------
  // Single Application Detail, Draft Update, Submit, Amend, Transitions
  // --------------------------------------------------------------------------
  router.get('/listings/applications/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const detail = await getApplicationDetailForContext(req.authContext!, req.params.id);
      res.json({
        ok: true,
        data: detail,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      handleRouteError(req, res, err, 'LISTING_DETAIL_FAILED');
    }
  });

  router.patch('/listings/applications/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const updated = await updateDraftApplication(req.authContext!, req.params.id, req.body, getReqMeta(req));
      res.json({
        ok: true,
        data: updated,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      handleRouteError(req, res, err, 'LISTING_DRAFT_UPDATE_FAILED');
    }
  });

  router.post('/listings/applications/:id/submit', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const submitted = await submitApplication(req.authContext!, req.params.id, getReqMeta(req));
      res.json({
        ok: true,
        data: submitted,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      handleRouteError(req, res, err, 'LISTING_SUBMIT_FAILED');
    }
  });

  router.post('/listings/applications/:id/amend', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const amended = await amendSubmittedApplication(req.authContext!, req.params.id, req.body, getReqMeta(req));
      res.json({
        ok: true,
        data: { application: amended },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      handleRouteError(req, res, err, 'LISTING_AMEND_FAILED');
    }
  });

  router.post('/listings/applications/:id/transition', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as { targetStatus?: ListingApplicationStatus; reason?: string };
      if (!body.targetStatus) {
        res.status(400).json({ ok: false, error: { code: 'MISSING_TARGET_STATUS', message: 'targetStatus is required.' } });
        return;
      }
      const updated = await transitionApplicationWorkflowStatus(
        req.authContext!,
        req.params.id,
        body.targetStatus,
        String(body.reason ?? ''),
        getReqMeta(req),
      );
      res.json({
        ok: true,
        data: { application: updated },
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      handleRouteError(req, res, err, 'LISTING_TRANSITION_FAILED');
    }
  });

  // --------------------------------------------------------------------------
  // Application Normalized Sections (Team, UBOs, Jurisdictions, Documents)
  // --------------------------------------------------------------------------
  router.post('/listings/applications/:id/team-members', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const created = await addTeamMember(req.authContext!, req.params.id, req.body);
      res.status(201).json({ ok: true, data: { teamMember: created } });
    } catch (err) {
      handleRouteError(req, res, err, 'TEAM_MEMBER_ADD_FAILED');
    }
  });

  router.post('/listings/applications/:id/beneficial-owners', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const created = await addBeneficialOwner(req.authContext!, req.params.id, req.body);
      res.status(201).json({ ok: true, data: { beneficialOwner: created } });
    } catch (err) {
      handleRouteError(req, res, err, 'UBO_ADD_FAILED');
    }
  });

  router.post('/listings/applications/:id/jurisdictions', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const created = await addJurisdictionDeclaration(req.authContext!, req.params.id, req.body);
      res.status(201).json({ ok: true, data: { jurisdiction: created } });
    } catch (err) {
      handleRouteError(req, res, err, 'JURISDICTION_ADD_FAILED');
    }
  });

  router.post('/listings/applications/:id/documents', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const linked = await attachApplicationDocument(req.authContext!, req.params.id, req.body, getReqMeta(req));
      res.status(201).json({ ok: true, data: { document: linked } });
    } catch (err) {
      handleRouteError(req, res, err, 'DOC_ATTACH_FAILED');
    }
  });

  // --------------------------------------------------------------------------
  // Five-Pillar Due Diligence Engine
  // --------------------------------------------------------------------------
  router.post('/listings/applications/:id/assign-reviewer', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const created = await assignPillarReviewer(req.authContext!, req.params.id, req.body, getReqMeta(req));
      res.status(201).json({ ok: true, data: { assignment: created } });
    } catch (err) {
      handleRouteError(req, res, err, 'REVIEWER_ASSIGN_FAILED');
    }
  });

  router.patch('/listings/applications/:id/pillars/:pillar', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const pillar = req.params.pillar.toUpperCase() as ListingPillarDomain;
      const body = req.body as {
        assessmentOutcome: PillarAssessmentOutcome;
        assessmentStatus?: PillarAssessmentStatus;
        riskClassification?: RiskSeverity;
        findingsSummary: string;
        requiredActions?: string;
        reviewerComments?: string;
        pillarDataJson?: Record<string, unknown>;
      };
      const updated = await updatePillarAssessment(req.authContext!, req.params.id, pillar, body, getReqMeta(req));
      res.json({ ok: true, data: { assessment: updated } });
    } catch (err) {
      handleRouteError(req, res, err, 'PILLAR_ASSESSMENT_FAILED');
    }
  });

  router.post('/listings/applications/:id/pillars/:pillar/findings', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const pillar = req.params.pillar.toUpperCase() as ListingPillarDomain;
      const created = await addPillarFinding(req.authContext!, req.params.id, pillar, req.body, getReqMeta(req));
      res.status(201).json({ ok: true, data: { finding: created } });
    } catch (err) {
      handleRouteError(req, res, err, 'FINDING_CREATE_FAILED');
    }
  });

  router.patch('/listings/applications/:id/findings/:findingId', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const updated = await updatePillarFindingStatus(
        req.authContext!,
        req.params.id,
        req.params.findingId,
        req.body.findingStatus,
        getReqMeta(req),
      );
      res.json({ ok: true, data: { finding: updated } });
    } catch (err) {
      handleRouteError(req, res, err, 'FINDING_UPDATE_FAILED');
    }
  });

  router.post('/listings/applications/:id/pillars/:pillar/evidence', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const pillar = req.params.pillar.toUpperCase() as ListingPillarDomain;
      const created = await addAssessmentEvidence(req.authContext!, req.params.id, pillar, req.body, getReqMeta(req));
      res.status(201).json({ ok: true, data: { evidence: created } });
    } catch (err) {
      handleRouteError(req, res, err, 'EVIDENCE_CREATE_FAILED');
    }
  });

  // --------------------------------------------------------------------------
  // Clarifications & Applicant Responses
  // --------------------------------------------------------------------------
  router.post('/listings/applications/:id/clarifications', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const created = await createClarificationRequest(req.authContext!, req.params.id, req.body, getReqMeta(req));
      res.status(201).json({ ok: true, data: { clarification: created } });
    } catch (err) {
      handleRouteError(req, res, err, 'CLARIFICATION_CREATE_FAILED');
    }
  });

  router.post(
    '/listings/applications/:id/clarifications/:requestId/respond',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const created = await respondToClarificationRequest(
          req.authContext!,
          req.params.id,
          req.params.requestId,
          req.body,
          getReqMeta(req),
        );
        res.status(201).json({ ok: true, data: { response: created } });
      } catch (err) {
        handleRouteError(req, res, err, 'CLARIFICATION_RESPONSE_FAILED');
      }
    },
  );

  // --------------------------------------------------------------------------
  // Risk Register & Remediation
  // --------------------------------------------------------------------------
  router.post('/listings/applications/:id/risks', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const created = await createRiskRecord(req.authContext!, req.params.id, req.body, getReqMeta(req));
      res.status(201).json({ ok: true, data: { risk: created } });
    } catch (err) {
      handleRouteError(req, res, err, 'RISK_CREATE_FAILED');
    }
  });

  router.patch('/listings/applications/:id/risks/:riskId', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        riskStatus: RiskRegisterStatus;
        resolutionEvidence?: string;
        residualAcceptanceRationale?: string;
      };
      const updated = await updateRiskRecord(req.authContext!, req.params.id, req.params.riskId, body, getReqMeta(req));
      res.json({ ok: true, data: { risk: updated } });
    } catch (err) {
      handleRouteError(req, res, err, 'RISK_UPDATE_FAILED');
    }
  });

  router.post('/listings/applications/:id/risks/:riskId/remediations', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const created = await createRemediationAction(
        req.authContext!,
        req.params.id,
        req.params.riskId,
        req.body,
        getReqMeta(req),
      );
      res.status(201).json({ ok: true, data: { remediation: created } });
    } catch (err) {
      handleRouteError(req, res, err, 'REMEDIATION_CREATE_FAILED');
    }
  });

  router.patch(
    '/listings/applications/:id/remediations/:remediationId',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const updated = await updateRemediationAction(
          req.authContext!,
          req.params.id,
          req.params.remediationId,
          req.body,
          getReqMeta(req),
        );
        res.json({ ok: true, data: { remediation: updated } });
      } catch (err) {
        handleRouteError(req, res, err, 'REMEDIATION_UPDATE_FAILED');
      }
    },
  );

  // --------------------------------------------------------------------------
  // Committee Governance, COI Recusal, Voting & Decisions
  // --------------------------------------------------------------------------
  router.post('/listings/applications/:id/conflicts', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const coi = await declareConflictOfInterest(req.authContext!, req.params.id, req.body, getReqMeta(req));
      res.status(201).json({ ok: true, data: { conflict: coi } });
    } catch (err) {
      handleRouteError(req, res, err, 'COI_DECLARE_FAILED');
    }
  });

  router.post('/listings/applications/:id/committee/vote', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const vote = await castCommitteeVote(
        req.authContext!,
        req.params.id,
        req.body as { voteChoice: CommitteeDecisionType; rationale: string; evidenceRefs?: string[]; conditionsText?: string },
        getReqMeta(req),
      );
      res.status(201).json({ ok: true, data: { vote } });
    } catch (err) {
      handleRouteError(req, res, err, 'COMMITTEE_VOTE_FAILED');
    }
  });

  router.post('/listings/applications/:id/committee/decision', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const decision = await recordCommitteeDecision(
        req.authContext!,
        req.params.id,
        req.body as {
          decisionType: CommitteeDecisionType;
          rationale: string;
          evidenceRefs: string[];
          conditions?: Array<{ condition: string; responsibleParty: string; deadline: string }>;
        },
        getReqMeta(req),
      );
      res.status(201).json({
        ok: true,
        data: {
          decision,
          demoOnlyNotice:
            'Governance decision recorded in PostgreSQL. Execution mode remains DEMO_ONLY; no live spot market or trading has been activated.',
        },
      });
    } catch (err) {
      handleRouteError(req, res, err, 'COMMITTEE_DECISION_FAILED');
    }
  });

  // --------------------------------------------------------------------------
  // Phase 4 Server-Side AI Advisory (Strictly Non-Authoritative)
  // --------------------------------------------------------------------------
  router.post('/listings/applications/:id/advisory', requireAuth, async (req: AuthenticatedRequest, res) => {
    const ctx = req.authContext!;
    if (!isInternalListingStaff(ctx) && !ctx.permissions.includes('ai_advisory:request')) {
      res.status(403).json({
        ok: false,
        error: { code: 'RBAC_FORBIDDEN', message: 'Internal reviewer or ai_advisory:request permission required.' },
      });
      return;
    }

    try {
      await assertApplicationAccess(ctx, req.params.id);
      const detail = await getApplicationDetailForContext(ctx, req.params.id);
      const body = req.body as { task?: Phase4AdvisoryTask; locale?: LocaleCode };
      const task: Phase4AdvisoryTask = body.task ?? 'SUMMARIZE_AND_EXTRACT';
      const locale: LocaleCode = body.locale === 'ar' ? 'ar' : 'en';

      const prevVersion = detail.versions.length > 1 ? (detail.versions[1].snapshotJson as Record<string, unknown>) : null;
      const advisory = await generatePhase4ApplicationAdvisory({
        task,
        locale,
        applicationSummary: {
          referenceNumber: detail.application.referenceNumber,
          projectName: detail.application.projectName,
          assetSymbol: detail.application.assetSymbol,
          blockchainNetwork: detail.application.blockchainNetwork,
          contractAddress: detail.application.contractAddress,
          externalCertNumber: detail.application.externalCertNumber,
          certValidationState: detail.application.certValidationState,
          applicationStatus: detail.application.applicationStatus,
          sectionDataJson: detail.application.sectionDataJson,
        },
        completeness: detail.completeness,
        documentsCount: detail.documents.length,
        pillarsSummary: detail.pillarAssessments.map((p) => ({
          pillarDomain: p.pillarDomain,
          outcome: p.assessmentOutcome,
          riskClassification: p.riskClassification,
          evidenceCount: p.evidenceCount,
        })),
        previousVersionSnapshot: prevVersion,
      });

      const db = getDb();
      const promptDigest = crypto
        .createHash('sha256')
        .update(`${req.params.id}:${task}:${locale}:${detail.application.applicationVersion}`)
        .digest('hex');

      await db.insert(aiAdvisoryLogs).values({
        requestedByUserId: ctx.user.id,
        domainContext: `LISTING_${task}`.slice(0, 48),
        modelIdentifier: advisory.modelUsed,
        promptDigest,
        advisoryOutput: JSON.stringify(advisory),
        isAuthoritative: false,
      });

      await appendAuditLog({
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'project-listing-portal',
        actionName: 'PHASE4_AI_ADVISORY_GENERATED',
        targetEntityType: 'listing_applications',
        targetEntityId: req.params.id,
        outcome: 'SUCCESS',
        newValues: { task, modelUsed: advisory.modelUsed, isAuthoritative: false },
        ipAddress: req.ip || req.socket.remoteAddress || null,
        requestCorrelationId: req.correlationId ?? crypto.randomUUID(),
      });

      res.json({
        ok: true,
        data: advisory,
        meta: { executionMode: 'DEMO_ONLY', correlationId: req.correlationId, timestamp: new Date().toISOString() },
      });
    } catch (err) {
      handleRouteError(req, res, err, 'PHASE4_ADVISORY_FAILED');
    }
  });

  return router;
}
