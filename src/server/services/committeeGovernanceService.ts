import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../../db/index.ts';
import {
  listingApplications,
  listingApplicationStatusHistory,
  listingCommitteePolicies,
  listingCommitteeVotes,
  listingConflictsOfInterest,
  listingDecisions,
} from '../../db/schema.ts';
import type { CommitteeDecisionType, ListingApplicationStatus } from '../../shared/types/domain.ts';
import type { SyncedAuthIdentity } from './userSyncService.ts';
import { appendAuditLog } from './auditService.ts';
import { assertApplicationAccess, ServiceError, type RequestMetadata } from './listingPortalService.ts';
import { cleanText } from './listingValidation.ts';
import { evaluateApprovalGateBlockers } from './listingWorkflowService.ts';
import { createNotification } from './notificationService.ts';

export async function getDefaultCommitteePolicy() {
  const db = getDb();
  const rows = await db
    .select()
    .from(listingCommitteePolicies)
    .where(eq(listingCommitteePolicies.policyCode, 'DEFAULT_LISTING_POLICY'))
    .limit(1);

  if (rows.length > 0) return rows[0];

  const [created] = await db
    .insert(listingCommitteePolicies)
    .values({
      policyCode: 'DEFAULT_LISTING_POLICY',
      minQuorumCount: 2,
      requiredApprovalPct: 67,
      allowConditionalApproval: true,
      requireConflictRecusal: true,
      requireAllFivePillarsPass: true,
      updateReason: 'Initial configurable listing governance policy',
    })
    .returning();

  return created;
}

export async function updateCommitteePolicy(
  ctx: SyncedAuthIdentity,
  input: {
    minQuorumCount: number;
    requiredApprovalPct: number;
    allowConditionalApproval?: boolean;
    requireConflictRecusal?: boolean;
    requireAllFivePillarsPass?: boolean;
    updateReason: string;
  },
  meta: RequestMetadata,
) {
  if (!ctx.permissions.includes('listing:committee:decide') && !ctx.permissions.includes('listing:admin')) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Only authorized governance administrators may update committee policy.');
  }

  const minQuorumCount = Number(input.minQuorumCount);
  const requiredApprovalPct = Number(input.requiredApprovalPct);
  const updateReason = cleanText(input.updateReason, 1000);

  if (
    !Number.isInteger(minQuorumCount) ||
    minQuorumCount < 1 ||
    minQuorumCount > 25 ||
    !Number.isInteger(requiredApprovalPct) ||
    requiredApprovalPct < 50 ||
    requiredApprovalPct > 100 ||
    updateReason.length < 10
  ) {
    throw new ServiceError(
      400,
      'INVALID_COMMITTEE_POLICY',
      'minQuorumCount (1..25), requiredApprovalPct (50..100), and updateReason (>= 10 chars) are required.',
    );
  }

  const current = await getDefaultCommitteePolicy();
  const db = getDb();
  const [updated] = await db
    .update(listingCommitteePolicies)
    .set({
      minQuorumCount,
      requiredApprovalPct,
      allowConditionalApproval: input.allowConditionalApproval ?? current.allowConditionalApproval,
      requireConflictRecusal: input.requireConflictRecusal ?? current.requireConflictRecusal,
      requireAllFivePillarsPass: input.requireAllFivePillarsPass ?? current.requireAllFivePillarsPass,
      updatedByUserId: ctx.user.id,
      updateReason,
      updatedAt: new Date(),
    })
    .where(eq(listingCommitteePolicies.id, current.id))
    .returning();

  await appendAuditLog({
    actorUserId: ctx.user.id,
    actorFirebaseUid: ctx.user.firebaseUid,
    actorRoleCode: ctx.roles[0],
    moduleBoundary: 'admin-console',
    actionName: 'LISTING_COMMITTEE_POLICY_UPDATED',
    targetEntityType: 'listing_committee_policies',
    targetEntityId: updated.id,
    outcome: 'SUCCESS',
    justification: updateReason,
    previousValues: {
      minQuorumCount: current.minQuorumCount,
      requiredApprovalPct: current.requiredApprovalPct,
      requireConflictRecusal: current.requireConflictRecusal,
    },
    newValues: {
      minQuorumCount: updated.minQuorumCount,
      requiredApprovalPct: updated.requiredApprovalPct,
      requireConflictRecusal: updated.requireConflictRecusal,
    },
    ipAddress: meta.ipAddress ?? null,
    requestCorrelationId: meta.correlationId,
  });

  return updated;
}

export async function declareConflictOfInterest(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  input: {
    hasConflict: boolean;
    conflictDetails?: string;
    roleContext?: string;
  },
  meta: RequestMetadata,
) {
  await assertApplicationAccess(ctx, applicationId);
  const db = getDb();

  const hasConflict = Boolean(input.hasConflict);
  const conflictDetails = cleanText(input.conflictDetails, 2000);
  if (hasConflict && conflictDetails.length < 5) {
    throw new ServiceError(400, 'CONFLICT_DETAILS_REQUIRED', 'Please provide conflictDetails when declaring a conflict of interest.');
  }

  const now = new Date();
  const [record] = await db
    .insert(listingConflictsOfInterest)
    .values({
      applicationId,
      userId: ctx.user.id,
      roleContext: cleanText(input.roleContext, 48) || ctx.roles[0],
      hasConflict,
      conflictDetails,
      recusalRequired: hasConflict,
      declaredAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [listingConflictsOfInterest.applicationId, listingConflictsOfInterest.userId],
      set: {
        roleContext: cleanText(input.roleContext, 48) || ctx.roles[0],
        hasConflict,
        conflictDetails,
        recusalRequired: hasConflict,
        updatedAt: now,
      },
    })
    .returning();

  await appendAuditLog({
    actorUserId: ctx.user.id,
    actorFirebaseUid: ctx.user.firebaseUid,
    actorRoleCode: ctx.roles[0],
    moduleBoundary: 'project-listing-portal',
    actionName: 'CONFLICT_OF_INTEREST_DECLARED',
    targetEntityType: 'listing_conflicts_of_interest',
    targetEntityId: record.id,
    outcome: 'SUCCESS',
    newValues: { applicationId, hasConflict, recusalRequired: hasConflict },
    ipAddress: meta.ipAddress ?? null,
    requestCorrelationId: meta.correlationId,
  });

  return record;
}

export async function castCommitteeVote(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  input: {
    voteChoice: CommitteeDecisionType;
    rationale: string;
    evidenceRefs?: string[];
    conditionsText?: string;
  },
  meta: RequestMetadata,
) {
  if (!ctx.permissions.includes('listing:committee:review') && !ctx.permissions.includes('listing:committee:decide')) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Missing listing:committee:review permission to cast committee vote.');
  }

  const validChoices: CommitteeDecisionType[] = [
    'APPROVE',
    'APPROVE_WITH_CONDITIONS',
    'REJECT',
    'DEFER',
    'REQUEST_MORE_INFORMATION',
  ];
  const rationale = cleanText(input.rationale, 3000);
  if (!validChoices.includes(input.voteChoice) || rationale.length < 10) {
    throw new ServiceError(400, 'INVALID_VOTE', 'Valid voteChoice and rationale (>= 10 chars) are required.');
  }

  const { app } = await assertApplicationAccess(ctx, applicationId);
  if (app.applicationStatus !== 'COMMITTEE_REVIEW') {
    throw new ServiceError(
      400,
      'NOT_IN_COMMITTEE_REVIEW',
      `Committee voting is only permitted when status is COMMITTEE_REVIEW (current: ${app.applicationStatus}).`,
    );
  }

  const policy = await getDefaultCommitteePolicy();
  const db = getDb();

  // Conflict of interest recusal enforcement
  if (policy.requireConflictRecusal) {
    const coiRows = await db
      .select()
      .from(listingConflictsOfInterest)
      .where(
        and(
          eq(listingConflictsOfInterest.applicationId, applicationId),
          eq(listingConflictsOfInterest.userId, ctx.user.id),
        ),
      )
      .limit(1);

    if (coiRows.length > 0 && coiRows[0].hasConflict && coiRows[0].recusalRequired) {
      await appendAuditLog({
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'project-listing-portal',
        actionName: 'COMMITTEE_VOTE_BLOCKED_COI_RECUSAL',
        targetEntityType: 'listing_applications',
        targetEntityId: applicationId,
        outcome: 'DENIED',
        justification: 'Committee member recused due to declared conflict of interest.',
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      });

      throw new ServiceError(
        403,
        'CONFLICT_OF_INTEREST_RECUSAL',
        'You have a declared conflict of interest on this application and are recused from voting.',
      );
    }
  }

  const activeRoundVersion = (app.decisionVersion ?? 0) + 1;
  const evidenceRefs = Array.isArray(input.evidenceRefs) ? input.evidenceRefs.map(String) : [];

  const [vote] = await db
    .insert(listingCommitteeVotes)
    .values({
      applicationId,
      decisionVersion: activeRoundVersion,
      memberUserId: ctx.user.id,
      voteChoice: input.voteChoice,
      rationale,
      evidenceRefsJson: evidenceRefs,
      conditionsText: cleanText(input.conditionsText, 2000),
      recused: false,
      votedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [
        listingCommitteeVotes.applicationId,
        listingCommitteeVotes.decisionVersion,
        listingCommitteeVotes.memberUserId,
      ],
      set: {
        voteChoice: input.voteChoice,
        rationale,
        evidenceRefsJson: evidenceRefs,
        conditionsText: cleanText(input.conditionsText, 2000),
        votedAt: new Date(),
      },
    })
    .returning();

  await appendAuditLog({
    actorUserId: ctx.user.id,
    actorFirebaseUid: ctx.user.firebaseUid,
    actorRoleCode: ctx.roles[0],
    moduleBoundary: 'project-listing-portal',
    actionName: 'LISTING_COMMITTEE_VOTE_CAST',
    targetEntityType: 'listing_committee_votes',
    targetEntityId: vote.id,
    outcome: 'SUCCESS',
    newValues: { applicationId, decisionVersion: activeRoundVersion, voteChoice: input.voteChoice },
    ipAddress: meta.ipAddress ?? null,
    requestCorrelationId: meta.correlationId,
  });

  return vote;
}

export async function recordCommitteeDecision(
  ctx: SyncedAuthIdentity,
  applicationId: string,
  input: {
    decisionType: CommitteeDecisionType;
    rationale: string;
    evidenceRefs: string[];
    conditions?: Array<{ condition: string; responsibleParty: string; deadline: string }>;
  },
  meta: RequestMetadata,
) {
  if (!ctx.permissions.includes('listing:committee:decide')) {
    throw new ServiceError(
      403,
      'RBAC_FORBIDDEN',
      'Missing listing:committee:decide permission to record formal listing decisions.',
    );
  }

  const validDecisions: CommitteeDecisionType[] = [
    'APPROVE',
    'APPROVE_WITH_CONDITIONS',
    'REJECT',
    'DEFER',
    'REQUEST_MORE_INFORMATION',
  ];
  const rationale = cleanText(input.rationale, 4000);
  const evidenceRefs = Array.isArray(input.evidenceRefs) ? input.evidenceRefs.map(String).filter(Boolean) : [];

  if (!validDecisions.includes(input.decisionType) || rationale.length < 15) {
    throw new ServiceError(
      400,
      'INVALID_DECISION_PAYLOAD',
      'Valid decisionType and rationale (>= 15 chars) are required.',
    );
  }

  if (evidenceRefs.length === 0) {
    throw new ServiceError(
      400,
      'EVIDENCE_REFS_REQUIRED',
      'At least one supporting evidence reference is required to record a formal committee decision.',
    );
  }

  const db = getDb();
  const { app } = await assertApplicationAccess(ctx, applicationId);
  const policy = await getDefaultCommitteePolicy();

  if (
    app.applicationStatus !== 'COMMITTEE_REVIEW' &&
    app.applicationStatus !== 'CONDITIONALLY_APPROVED'
  ) {
    throw new ServiceError(
      400,
      'NOT_IN_COMMITTEE_REVIEW',
      `Committee decisions require status COMMITTEE_REVIEW or CONDITIONALLY_APPROVED (current: ${app.applicationStatus}).`,
    );
  }

  // Conflict of interest recusal enforcement on decision maker
  if (policy.requireConflictRecusal) {
    const coiRows = await db
      .select()
      .from(listingConflictsOfInterest)
      .where(
        and(
          eq(listingConflictsOfInterest.applicationId, applicationId),
          eq(listingConflictsOfInterest.userId, ctx.user.id),
        ),
      )
      .limit(1);

    if (coiRows.length > 0 && coiRows[0].hasConflict && coiRows[0].recusalRequired) {
      throw new ServiceError(
        403,
        'CONFLICT_OF_INTEREST_RECUSAL',
        'You have a declared conflict of interest and are recused from issuing the committee decision.',
      );
    }
  }

  const nextDecisionVersion = (app.decisionVersion ?? 0) + 1;

  // Gather active committee votes for this decision version
  const roundVotes = await db
    .select()
    .from(listingCommitteeVotes)
    .where(
      and(
        eq(listingCommitteeVotes.applicationId, applicationId),
        eq(listingCommitteeVotes.decisionVersion, nextDecisionVersion),
        eq(listingCommitteeVotes.recused, false),
      ),
    );

  // Exclude any voter who subsequently declared a conflict of interest
  const activeConflicts = await db
    .select()
    .from(listingConflictsOfInterest)
    .where(
      and(
        eq(listingConflictsOfInterest.applicationId, applicationId),
        eq(listingConflictsOfInterest.hasConflict, true),
        eq(listingConflictsOfInterest.recusalRequired, true),
      ),
    );
  const conflictedIds = new Set(activeConflicts.map((c) => c.userId));
  const validVotes = policy.requireConflictRecusal
    ? roundVotes.filter((v) => !conflictedIds.has(v.memberUserId))
    : roundVotes;

  const quorumPresent = validVotes.length;
  if (quorumPresent < policy.minQuorumCount) {
    throw new ServiceError(
      400,
      'COMMITTEE_QUORUM_NOT_MET',
      `Configured committee quorum requires at least ${policy.minQuorumCount} non-conflicted vote(s); currently ${quorumPresent} recorded for decision round v${nextDecisionVersion}.`,
    );
  }

  const voteCounts: Record<string, number> = {
    APPROVE: 0,
    APPROVE_WITH_CONDITIONS: 0,
    REJECT: 0,
    DEFER: 0,
    REQUEST_MORE_INFORMATION: 0,
  };
  for (const v of validVotes) {
    voteCounts[v.voteChoice] = (voteCounts[v.voteChoice] ?? 0) + 1;
  }

  // Conditional approval validation
  const conditions = Array.isArray(input.conditions) ? input.conditions : [];
  if (input.decisionType === 'APPROVE_WITH_CONDITIONS') {
    if (!policy.allowConditionalApproval) {
      throw new ServiceError(400, 'CONDITIONAL_APPROVAL_DISABLED', 'Conditional approval is disabled by active committee policy.');
    }
    const validConditions = conditions.filter(
      (c) =>
        cleanText(c.condition, 500).length > 3 &&
        cleanText(c.responsibleParty, 120).length > 1 &&
        cleanText(c.deadline, 40).length >= 4,
    );
    if (validConditions.length === 0) {
      throw new ServiceError(
        400,
        'CONDITIONS_REQUIRED',
        'APPROVE_WITH_CONDITIONS requires explicit conditions with responsibleParty and deadline.',
      );
    }
  }

  // Approval threshold & mandatory 5-pillar + Phase 3 certificate + critical blocker check
  if (input.decisionType === 'APPROVE' || input.decisionType === 'APPROVE_WITH_CONDITIONS') {
    const favorableVotes =
      input.decisionType === 'APPROVE'
        ? voteCounts.APPROVE
        : voteCounts.APPROVE + voteCounts.APPROVE_WITH_CONDITIONS;
    const approvalPct = Math.round((favorableVotes / quorumPresent) * 100);

    if (approvalPct < policy.requiredApprovalPct) {
      throw new ServiceError(
        400,
        'APPROVAL_THRESHOLD_NOT_MET',
        `Favorable vote ratio is ${approvalPct}%, below the configured ${policy.requiredApprovalPct}% threshold.`,
      );
    }

    const blockersResult = await evaluateApprovalGateBlockers(applicationId);
    if (!blockersResult.canApprove) {
      throw new ServiceError(
        422,
        'APPROVAL_BLOCKERS_ACTIVE',
        `Approval blocked by governance gates: ${blockersResult.blockers.join(' | ')}`,
        blockersResult,
      );
    }
  }

  const targetStatusMap: Record<CommitteeDecisionType, ListingApplicationStatus> = {
    APPROVE: 'APPROVED',
    APPROVE_WITH_CONDITIONS: 'CONDITIONALLY_APPROVED',
    REJECT: 'REJECTED',
    DEFER: 'ON_HOLD',
    REQUEST_MORE_INFORMATION: 'CLARIFICATION_REQUESTED',
  };
  const nextStatus = targetStatusMap[input.decisionType];

  // Fetch previous decision to link supersedes_decision_id (never silently overwrite!)
  const priorDecisions = await db
    .select({ id: listingDecisions.id })
    .from(listingDecisions)
    .where(eq(listingDecisions.applicationId, applicationId))
    .orderBy(desc(listingDecisions.decisionVersion))
    .limit(1);

  const now = new Date();
  const decisionRecord = await db.transaction(async (tx) => {
    const [insertedDecision] = await tx
      .insert(listingDecisions)
      .values({
        applicationId,
        decisionVersion: nextDecisionVersion,
        decisionType: input.decisionType,
        rationale,
        evidenceRefsJson: evidenceRefs,
        conditionsJson: conditions.map((c) => ({
          condition: cleanText(c.condition, 500),
          responsibleParty: cleanText(c.responsibleParty, 120),
          deadline: cleanText(c.deadline, 40),
          satisfied: false,
        })),
        quorumRequired: policy.minQuorumCount,
        quorumPresent,
        voteSummaryJson: voteCounts,
        decidedByUserId: ctx.user.id,
        supersedesDecisionId: priorDecisions[0]?.id ?? null,
        decidedAt: now,
      })
      .returning();

    // Note: APPROVED / CONDITIONALLY_APPROVED is strictly a DEMO_ONLY governance milestone; NEVER creates spot_markets or enables trading!
    await tx
      .update(listingApplications)
      .set({
        applicationStatus: nextStatus,
        decisionVersion: nextDecisionVersion,
        finalDecisionById: ctx.user.id,
        finalDecisionAt: now,
        conditionalApprovalNotes:
          input.decisionType === 'APPROVE_WITH_CONDITIONS'
            ? conditions.map((c) => `${c.condition} (${c.responsibleParty} · ${c.deadline})`).join('; ')
            : app.conditionalApprovalNotes,
        onHoldReason: input.decisionType === 'DEFER' ? rationale : app.onHoldReason,
        updatedAt: now,
      })
      .where(eq(listingApplications.id, applicationId));

    await tx.insert(listingApplicationStatusHistory).values({
      applicationId,
      previousStatus: app.applicationStatus,
      newStatus: nextStatus,
      changedByUserId: ctx.user.id,
      reason: `Committee Decision v${nextDecisionVersion} (${input.decisionType}): ${rationale}`,
      metadataJson: {
        decisionId: insertedDecision.id,
        quorumPresent,
        quorumRequired: policy.minQuorumCount,
        demoOnlyNoLiveTradingActivation: true,
      },
    });

    await createNotification(
      {
        recipientUserId: app.applicantUserId,
        applicationId,
        notificationType: 'COMMITTEE_DECISION_ISSUED',
        titleEn: `Listing Committee Decision (v${nextDecisionVersion}): ${input.decisionType}`,
        titleAr: `قرار لجنة الإدراج (إصدار ${nextDecisionVersion}): ${input.decisionType}`,
        bodyEn: `${rationale} (Note: Platform operates strictly in DEMO_ONLY mode; governance approval does not activate live trading.)`,
        bodyAr: `${rationale} (ملاحظة: المنصة تعمل بالوضع التجريبي DEMO_ONLY فقط ولا يترتب على قرار اللجنة تفعيل تداول حي.)`,
      },
      tx,
    );

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'project-listing-portal',
        actionName: 'LISTING_COMMITTEE_DECISION_RECORDED',
        targetEntityType: 'listing_decisions',
        targetEntityId: insertedDecision.id,
        outcome: 'SUCCESS',
        justification: rationale,
        previousValues: { applicationStatus: app.applicationStatus, decisionVersion: app.decisionVersion },
        newValues: {
          applicationStatus: nextStatus,
          decisionVersion: nextDecisionVersion,
          decisionType: input.decisionType,
          quorumPresent,
          demoOnlyEnforced: true,
        },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return insertedDecision;
  });

  return decisionRecord;
}
