import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  Download,
  FilePlus,
  History,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Vote,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { authFetch } from '../../lib/firebase.ts';
import {
  PHASE4_13_SECTIONS,
  PHASE4_DECISION_LABELS,
  PHASE4_OUTCOME_LABELS,
  PHASE4_PILLAR_LABELS,
  PHASE4_RISK_STATUS_LABELS,
  PHASE4_SEVERITY_LABELS,
  PHASE4_STATUS_LABELS,
} from '../../shared/i18n/phase4Translations.ts';
import type {
  AuthenticatedSessionContext,
  CertificateListingEligibilityResult,
  CommitteeDecisionType,
  ListingApplicationRecord,
  ListingApplicationStatus,
  ListingBeneficialOwnerRecord,
  ListingClarificationRequestRecord,
  ListingCommitteePolicyRecord,
  ListingDecisionRecord,
  ListingJurisdictionRecord,
  ListingPillarAssessmentDetail,
  ListingPillarDomain,
  ListingRiskRecord,
  ListingSectionData,
  ListingTeamMemberRecord,
  LocaleCode,
  PillarAssessmentOutcome,
  RiskRegisterStatus,
  RiskSeverity,
} from '../../shared/types/domain.ts';

export type ApplicationWorkspaceTab =
  | 'overview'
  | 'documents'
  | 'responses'
  | 'pillars'
  | 'risks'
  | 'committee'
  | 'advisory'
  | 'audit';

interface AdminUserDirectoryEntry {
  id: string;
  email: string;
  fullName: string;
  assignedRoles: string[];
}

interface ApplicationDetailPayload {
  application: ListingApplicationRecord;
  completeness: {
    completionPercentage: number;
    missingFields: string[];
    sectionStatuses?: Array<{ sectionNumber: number; sectionKey: string; complete: boolean; missingKeys: string[] }>;
  };
  versions: Array<{
    id: string;
    versionNumber: number;
    changeType: string;
    changeReason: string;
    snapshotJson: Record<string, unknown>;
    createdAt: string;
  }>;
  teamMembers: ListingTeamMemberRecord[];
  beneficialOwners: ListingBeneficialOwnerRecord[];
  uboAccessMasked: boolean;
  jurisdictions: ListingJurisdictionRecord[];
  documents: Array<{
    id: string;
    documentMetadataId: string;
    sectionKey: string;
    pillarDomain: ListingPillarDomain | null;
    documentRole: string;
    originalFileName: string;
    mimeType: string;
    fileSizeBytes: number;
    sha256Digest: string;
    storageProviderState: string;
    createdAt: string;
  }>;
  pillarAssessments: ListingPillarAssessmentDetail[];
  assessmentHistory: Array<{
    id: string;
    pillarDomain: ListingPillarDomain;
    assessmentVersion: number;
    assessmentOutcome: PillarAssessmentOutcome;
    assessmentStatus: string;
    riskClassification: RiskSeverity;
    findingsSummary: string;
    recordedAt: string;
  }>;
  findings: Array<{
    id: string;
    pillarDomain: ListingPillarDomain;
    title: string;
    description: string;
    severity: RiskSeverity;
    findingStatus: 'OPEN' | 'RESOLVED' | 'WAIVED';
    evidenceRef: string;
    mitigationRequirement: string;
    createdAt: string;
  }>;
  evidence: Array<{
    id: string;
    pillarDomain: ListingPillarDomain;
    title: string;
    evidenceType: string;
    referenceUri: string;
    verificationState: string;
    notes: string;
    createdAt: string;
  }>;
  assignments: Array<{
    id: string;
    pillarDomain: ListingPillarDomain;
    reviewerUserId: string;
    assignmentStatus: string;
    notes: string;
    assignedAt: string;
  }>;
  clarifications: ListingClarificationRequestRecord[];
  risks: ListingRiskRecord[];
  remediations: Array<{
    id: string;
    riskId: string;
    actionTitle: string;
    actionDetails: string;
    responsibleParty: string;
    dueDate: string | null;
    actionStatus: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'VERIFIED';
    completionEvidence: string;
    createdAt: string;
  }>;
  conflicts: Array<{
    id: string;
    userId: string;
    roleContext: string;
    hasConflict: boolean;
    conflictDetails: string;
    recusalRequired: boolean;
    declaredAt: string;
  }>;
  votes: Array<{
    id: string;
    decisionVersion: number;
    memberUserId: string;
    voteChoice: CommitteeDecisionType;
    rationale: string;
    recused: boolean;
    votedAt: string;
  }>;
  decisions: ListingDecisionRecord[];
  statusHistory: Array<{
    id: string;
    previousStatus: string | null;
    newStatus: string;
    changedByUserId: string;
    reason: string;
    changedAt: string;
  }>;
  committeePolicy: ListingCommitteePolicyRecord | null;
  approvalGateStatus: { canEnterCommittee: boolean; canApprove: boolean; blockers: string[] } | null;
  userDirectory: Array<{ id: string; email: string; fullName: string }>;
  isInternalView: boolean;
}

interface Phase4AdvisoryOutput {
  task: string;
  summary: string;
  extractedMetadata: string[];
  missingDocumentation: string[];
  inconsistencies: string[];
  pillarObservations: Array<{ pillar: string; observations: string[]; potentialRisks: string[] }>;
  draftClarificationQuestions: string[];
  versionComparisonNotes: string[];
  label: string;
  isAuthoritative: false;
  modelUsed: string;
  disclaimer: string;
}

interface ApplicationDetailWorkspaceProps {
  locale: LocaleCode;
  authSession: AuthenticatedSessionContext;
  applicationId: string;
  initialTab?: ApplicationWorkspaceTab;
  onTabChange?: (tab: ApplicationWorkspaceTab) => void;
  onBack: () => void;
  onResumeDraft: (detail: ApplicationDetailPayload) => void;
}

const FIVE_PILLARS: ListingPillarDomain[] = ['SHARIA', 'TECHNICAL', 'LEGAL', 'SECURITY', 'MARKET_RISK'];

const PILLAR_PERMISSION_MAP: Record<ListingPillarDomain, string> = {
  SHARIA: 'listing:pillar:sharia',
  TECHNICAL: 'listing:pillar:technical',
  LEGAL: 'listing:pillar:legal',
  SECURITY: 'listing:pillar:security',
  MARKET_RISK: 'listing:pillar:market_risk',
};

const ALL_STATUSES: ListingApplicationStatus[] = [
  'DRAFT',
  'SUBMITTED',
  'INITIAL_SCREENING',
  'INCOMPLETE',
  'UNDER_DUE_DILIGENCE',
  'SHARIA_REVIEW',
  'TECHNICAL_REVIEW',
  'LEGAL_REVIEW',
  'SECURITY_REVIEW',
  'MARKET_RISK_REVIEW',
  'CLARIFICATION_REQUESTED',
  'APPLICANT_RESPONSE_RECEIVED',
  'COMMITTEE_REVIEW',
  'CONDITIONALLY_APPROVED',
  'APPROVED',
  'REJECTED',
  'WITHDRAWN',
  'ON_HOLD',
];

async function computeFileSha256Hex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function ApplicationDetailWorkspace({
  locale,
  authSession,
  applicationId,
  initialTab = 'overview',
  onTabChange,
  onBack,
  onResumeDraft,
}: ApplicationDetailWorkspaceProps) {
  const isAr = locale === 'ar';
  const [activeTab, setActiveTab] = useState<ApplicationWorkspaceTab>(initialTab);
  const [detail, setDetail] = useState<ApplicationDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; isError?: boolean } | null>(null);
  const [adminUsers, setAdminUsers] = useState<AdminUserDirectoryEntry[]>([]);

  // Overview / Workflow / Amendment states
  const [targetTransitionStatus, setTargetTransitionStatus] = useState<ListingApplicationStatus>('INITIAL_SCREENING');
  const [transitionReason, setTransitionReason] = useState('');
  const [eligibilityLiveCheck, setEligibilityLiveCheck] = useState<CertificateListingEligibilityResult | null>(null);
  const [showAmendForm, setShowAmendForm] = useState(false);
  const [amendReason, setAmendReason] = useState('');
  const [amendTotalSupply, setAmendTotalSupply] = useState('');
  const [amendWebsite, setAmendWebsite] = useState('');

  // Documents upload
  const [docCategory, setDocCategory] = useState('LISTING_TECHNICAL');
  const [docPillar, setDocPillar] = useState<ListingPillarDomain | ''>('');
  const [docNotes, setDocNotes] = useState('');
  const [docUploading, setDocUploading] = useState(false);

  // Clarifications
  const [newClarPillar, setNewClarPillar] = useState<ListingPillarDomain>('TECHNICAL');
  const [newClarSubject, setNewClarSubject] = useState('');
  const [newClarQuestion, setNewClarQuestion] = useState('');
  const [newClarMissingInfo, setNewClarMissingInfo] = useState('');
  const [newClarRequiredDoc, setNewClarRequiredDoc] = useState('');
  const [newClarMandatory, setNewClarMandatory] = useState(true);
  const [responseDrafts, setResponseDrafts] = useState<Record<string, string>>({});

  // Five-Pillar Workspace
  const [selectedPillar, setSelectedPillar] = useState<ListingPillarDomain>('SHARIA');
  const [assignReviewerId, setAssignReviewerId] = useState('');
  const [assignNotes, setAssignNotes] = useState('');
  const [pillarOutcome, setPillarOutcome] = useState<PillarAssessmentOutcome>('PASS');
  const [pillarRiskSeverity, setPillarRiskSeverity] = useState<RiskSeverity>('MEDIUM');
  const [pillarFindingsSummary, setPillarFindingsSummary] = useState('');
  const [pillarRequiredActions, setPillarRequiredActions] = useState('');
  const [pillarComments, setPillarComments] = useState('');
  const [findingTitle, setFindingTitle] = useState('');
  const [findingDesc, setFindingDesc] = useState('');
  const [findingSeverity, setFindingSeverity] = useState<RiskSeverity>('HIGH');
  const [evidenceTitle, setEvidenceTitle] = useState('');
  const [evidenceUri, setEvidenceUri] = useState('');
  const [evidenceNotes, setEvidenceNotes] = useState('');

  // Risk & Remediation
  const [riskPillar, setRiskPillar] = useState<ListingPillarDomain>('SECURITY');
  const [riskCategory, setRiskCategory] = useState('SMART_CONTRACT_PRIVILEGES');
  const [riskSeverity, setRiskSeverity] = useState<RiskSeverity>('HIGH');
  const [riskDescription, setRiskDescription] = useState('');
  const [riskMitigation, setRiskMitigation] = useState('');
  const [riskUpdateRationale, setRiskUpdateRationale] = useState<Record<string, string>>({});
  const [remediationRiskId, setRemediationRiskId] = useState('');
  const [remediationTitle, setRemediationTitle] = useState('');
  const [remediationParty, setRemediationParty] = useState('Project Engineering Team');

  // Committee Governance
  const [coiHasConflict, setCoiHasConflict] = useState(false);
  const [coiDetails, setCoiDetails] = useState('');
  const [voteChoice, setVoteChoice] = useState<CommitteeDecisionType>('APPROVE');
  const [voteRationale, setVoteRationale] = useState('');
  const [decisionType, setDecisionType] = useState<CommitteeDecisionType>('APPROVE');
  const [decisionRationale, setDecisionRationale] = useState('');
  const [decisionEvidenceRefsText, setDecisionEvidenceRefsText] = useState('');
  const [conditionsRows, setConditionsRows] = useState<
    Array<{ condition: string; responsibleParty: string; deadline: string }>
  >([{ condition: '', responsibleParty: '', deadline: '' }]);

  // AI Advisory
  const [advisoryTask, setAdvisoryTask] = useState<
    | 'SUMMARIZE_AND_EXTRACT'
    | 'MISSING_INFO_AND_INCONSISTENCIES'
    | 'PILLAR_EVIDENCE_AND_RISKS'
    | 'REVIEWER_BRIEFING_AND_QUESTIONS'
    | 'VERSION_COMPARISON'
  >('SUMMARIZE_AND_EXTRACT');
  const [advisoryLoading, setAdvisoryLoading] = useState(false);
  const [advisoryOutput, setAdvisoryOutput] = useState<Phase4AdvisoryOutput | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}`);
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload?.error?.message ?? 'Unable to load listing application dossier.');
      }
      const data = payload.data as ApplicationDetailPayload;
      setDetail(data);
      setAmendWebsite(data.application.projectWebsite ?? '');
      setAmendTotalSupply(data.application.totalSupply ?? '');
      if (data.risks.length > 0 && !remediationRiskId) {
        setRemediationRiskId(data.risks[0].id);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [applicationId, remediationRiskId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (!authSession.permissions.includes('rbac:read')) return;
    authFetch('/api/v1/admin/rbac/matrix')
      .then((r) => r.json())
      .then((payload) => {
        if (payload.ok && Array.isArray(payload.data?.users)) {
          setAdminUsers(payload.data.users);
        }
      })
      .catch(() => {});
  }, [authSession.permissions]);

  // Sync pillar editor fields when selecting a pillar
  useEffect(() => {
    if (!detail) return;
    const p = detail.pillarAssessments.find((item) => item.pillarDomain === selectedPillar);
    if (p) {
      setPillarOutcome(p.assessmentOutcome);
      setPillarRiskSeverity(p.riskClassification);
      setPillarFindingsSummary(p.findingsSummary ?? '');
      setPillarRequiredActions(p.requiredActions ?? '');
      setPillarComments(p.reviewerComments ?? '');
    }
  }, [detail, selectedPillar]);

  function selectTab(nextTab: ApplicationWorkspaceTab) {
    setActiveTab(nextTab);
    onTabChange?.(nextTab);
  }

  function resolveUserLabel(userId: string | null | undefined): string {
    if (!userId) return isAr ? 'غير معيّن' : 'Unassigned';
    const match =
      detail?.userDirectory.find((u) => u.id === userId) ?? adminUsers.find((u) => u.id === userId);
    return match ? `${match.fullName || match.email} (${match.email})` : `${userId.slice(0, 8)}…`;
  }

  async function handleCheckLiveCertificate() {
    if (!detail) return;
    try {
      const res = await fetch('/api/v1/listings/check-eligibility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          externalCertNumber: detail.application.externalCertNumber || undefined,
          assetSymbol: detail.application.assetSymbol,
          blockchainNetwork: detail.application.blockchainNetwork || detail.application.networkStandard,
          contractAddress: detail.application.contractAddress || undefined,
        }),
      });
      const payload = await res.json();
      if (res.ok && payload.ok) {
        setEligibilityLiveCheck(payload.data);
      }
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleWorkflowTransition(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          targetStatus: targetTransitionStatus,
          reason: transitionReason,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload?.error?.message ?? 'Workflow transition blocked.');
      }
      setTransitionReason('');
      setFeedback({
        message: isAr
          ? `تم تحديث حالة الطلب إلى ${targetTransitionStatus}.`
          : `Application workflow transitioned to ${targetTransitionStatus}.`,
      });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleAmendApplication(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/amend`, {
        method: 'POST',
        body: JSON.stringify({
          projectWebsite: amendWebsite,
          totalSupply: amendTotalSupply,
          changeReason: amendReason,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload?.error?.message ?? 'Formal amendment failed.');
      }
      setShowAmendForm(false);
      setAmendReason('');
      setFeedback({
        message: isAr
          ? 'تم تسجيل التعديل الرسمي وحفظ نسخة الإصدار الجديد غير القابلة للتغيير.'
          : 'Formal amendment saved and new immutable application version snapshot created.',
      });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleUploadDocument(file: File | null) {
    if (!file) return;
    setDocUploading(true);
    setFeedback(null);
    try {
      const sha256Digest = await computeFileSha256Hex(file);
      const intentRes = await authFetch('/api/v1/documents/upload-intent', {
        method: 'POST',
        body: JSON.stringify({
          domainCategory: docCategory,
          originalFileName: file.name,
          mimeType: file.type || 'application/pdf',
          fileSizeBytes: file.size,
          sha256Digest,
        }),
      });
      const intentPayload = await intentRes.json();
      if (!intentRes.ok || !intentPayload.ok) {
        throw new Error(intentPayload?.error?.message ?? 'Upload intent failed.');
      }
      const docMetaId = intentPayload.data.document.id as string;
      const attachRes = await authFetch(`/api/v1/listings/applications/${applicationId}/documents`, {
        method: 'POST',
        body: JSON.stringify({
          documentMetadataId: docMetaId,
          sectionKey: 'supporting_documentation',
          pillarDomain: docPillar || null,
          documentRole: docCategory,
          notes: docNotes,
        }),
      });
      const attachPayload = await attachRes.json();
      if (!attachRes.ok || !attachPayload.ok) {
        throw new Error(attachPayload?.error?.message ?? 'Document attach failed.');
      }
      setDocNotes('');
      setFeedback({
        message: isAr
          ? `تم تسجيل وثيقة ${file.name} ببصمة SHA-256 وربطها بالطلب.`
          : `Document ${file.name} metadata (SHA-256) registered and linked to application.`,
      });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    } finally {
      setDocUploading(false);
    }
  }

  async function handleAuthorizeDownload(documentMetadataId: string) {
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/documents/${documentMetadataId}/authorize-download`);
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload?.error?.message ?? 'Download authorization denied.');
      }
      setFeedback({
        message: payload.data.signedDownloadUrl
          ? `Signed URL issued: ${payload.data.signedDownloadUrl}`
          : payload.data.notice ?? 'Authorized (object storage bucket unprovisioned).',
      });
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleCreateClarification(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/clarifications`, {
        method: 'POST',
        body: JSON.stringify({
          pillarDomain: newClarPillar,
          subject: newClarSubject,
          questionText: newClarQuestion,
          missingInfoExplanation: newClarMissingInfo,
          requiredDocumentType: newClarRequiredDoc,
          isMandatory: newClarMandatory,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Failed to issue clarification.');
      setNewClarSubject('');
      setNewClarQuestion('');
      setNewClarMissingInfo('');
      setNewClarRequiredDoc('');
      setFeedback({
        message: isAr ? 'تم إرسال طلب الاستيضاح وإشعار مقدم الطلب.' : 'Clarification request issued and applicant notified.',
      });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleRespondClarification(requestId: string) {
    setFeedback(null);
    try {
      const responseText = responseDrafts[requestId] ?? '';
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/clarifications/${requestId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ responseText, attachedDocumentIds: [] }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Failed to submit response.');
      setResponseDrafts((prev) => ({ ...prev, [requestId]: '' }));
      setFeedback({
        message: isAr ? 'تم إرسال الرد الرسمي وحفظه في سجل الاستيضاحات.' : 'Clarification response submitted and logged.',
      });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleAssignReviewer(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/assign-reviewer`, {
        method: 'POST',
        body: JSON.stringify({
          pillarDomain: selectedPillar,
          reviewerUserId: assignReviewerId,
          notes: assignNotes,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Reviewer assignment failed.');
      setAssignNotes('');
      setFeedback({ message: `Assigned reviewer to ${selectedPillar} pillar.` });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleSavePillarAssessment(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/pillars/${selectedPillar}`, {
        method: 'PATCH',
        body: JSON.stringify({
          assessmentOutcome: pillarOutcome,
          riskClassification: pillarRiskSeverity,
          findingsSummary: pillarFindingsSummary,
          requiredActions: pillarRequiredActions,
          reviewerComments: pillarComments,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Pillar assessment save failed.');
      setFeedback({
        message: isAr
          ? `تم حفظ تقييم محور ${selectedPillar} في سجل الإصدارات.`
          : `${selectedPillar} pillar assessment saved and versioned in assessment history.`,
      });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleAddFinding(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/pillars/${selectedPillar}/findings`, {
        method: 'POST',
        body: JSON.stringify({
          title: findingTitle,
          description: findingDesc,
          severity: findingSeverity,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Failed to add finding.');
      setFindingTitle('');
      setFindingDesc('');
      setFeedback({ message: `Finding added under ${selectedPillar}.` });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleResolveFinding(findingId: string, findingStatus: 'RESOLVED' | 'WAIVED') {
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/findings/${findingId}`, {
        method: 'PATCH',
        body: JSON.stringify({ findingStatus }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Failed to update finding status.');
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleAddEvidence(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/pillars/${selectedPillar}/evidence`, {
        method: 'POST',
        body: JSON.stringify({
          title: evidenceTitle,
          evidenceType: evidenceUri ? 'EXTERNAL_EXPLORER_OR_DOC' : 'REVIEWER_INSPECTION',
          referenceUri: evidenceUri,
          notes: evidenceNotes,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Failed to record evidence.');
      setEvidenceTitle('');
      setEvidenceUri('');
      setEvidenceNotes('');
      setFeedback({ message: `Verification evidence recorded for ${selectedPillar}.` });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleCreateRisk(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/risks`, {
        method: 'POST',
        body: JSON.stringify({
          pillarDomain: riskPillar,
          riskCategory,
          severity: riskSeverity,
          description: riskDescription,
          mitigationRequirements: riskMitigation,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Failed to record risk.');
      setRiskDescription('');
      setRiskMitigation('');
      setFeedback({ message: 'Risk register entry created.' });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleUpdateRiskStatus(riskId: string, riskStatus: RiskRegisterStatus) {
    setFeedback(null);
    const note = riskUpdateRationale[riskId] ?? '';
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/risks/${riskId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          riskStatus,
          resolutionEvidence: riskStatus === 'RESOLVED' ? note : undefined,
          residualAcceptanceRationale: riskStatus === 'ACCEPTED_BY_AUTHORIZED_COMMITTEE' ? note : undefined,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Failed to update risk status.');
      setFeedback({ message: `Risk status updated to ${riskStatus}.` });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleCreateRemediation(e: FormEvent) {
    e.preventDefault();
    if (!remediationRiskId) return;
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/risks/${remediationRiskId}/remediations`, {
        method: 'POST',
        body: JSON.stringify({
          actionTitle: remediationTitle,
          responsibleParty: remediationParty,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Failed to create remediation.');
      setRemediationTitle('');
      setFeedback({ message: 'Remediation action created.' });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleVerifyRemediation(remediationId: string, actionStatus: 'COMPLETED' | 'VERIFIED') {
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/remediations/${remediationId}`, {
        method: 'PATCH',
        body: JSON.stringify({ actionStatus, completionEvidence: `Updated to ${actionStatus} via governance workspace` }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Failed to update remediation.');
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleDeclareCoi(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/conflicts`, {
        method: 'POST',
        body: JSON.stringify({
          hasConflict: coiHasConflict,
          conflictDetails: coiHasConflict ? coiDetails : 'No conflict of interest declared',
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'COI declaration failed.');
      setFeedback({
        message: coiHasConflict
          ? 'Conflict of interest recorded — recusal active for this application.'
          : 'No-conflict attestation recorded.',
      });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleCastVote(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/committee/vote`, {
        method: 'POST',
        body: JSON.stringify({
          voteChoice,
          rationale: voteRationale,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Vote rejected.');
      setVoteRationale('');
      setFeedback({ message: 'Committee vote recorded.' });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleRecordDecision(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const refs = decisionEvidenceRefsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/committee/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decisionType,
          rationale: decisionRationale,
          evidenceRefs: refs,
          conditions:
            decisionType === 'APPROVE_WITH_CONDITIONS'
              ? conditionsRows.filter((c) => c.condition.trim() && c.responsibleParty.trim() && c.deadline.trim())
              : [],
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Committee decision blocked.');
      setDecisionRationale('');
      setFeedback({
        message:
          payload.data.demoOnlyNotice ??
          'Committee decision recorded immutably in PostgreSQL (DEMO_ONLY enforced).',
      });
      await loadDetail();
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleGenerateAdvisory() {
    setAdvisoryLoading(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/v1/listings/applications/${applicationId}/advisory`, {
        method: 'POST',
        body: JSON.stringify({ task: advisoryTask, locale }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'AI advisory request failed.');
      setAdvisoryOutput(payload.data);
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    } finally {
      setAdvisoryLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="p-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
        <RefreshCw className="w-4 h-4 animate-spin text-[#168B74]" />
        <span>{isAr ? 'جاري تحميل ملف طلب الإدراج...' : 'Loading Listing Application Dossier...'}</span>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#102B46] border border-slate-300 rounded-md"
        >
          <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
          <span>{isAr ? 'رجوع' : 'Back'}</span>
        </button>
        <div className="p-6 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-900">
          {error ?? 'Application not found.'}
        </div>
      </div>
    );
  }

  const app = detail.application;
  const st = app.applicationStatus as ListingApplicationStatus;
  const sec = (app.sectionDataJson ?? {}) as ListingSectionData;
  const isInternal = detail.isInternalView;

  const isDraftOrIncomplete = st === 'DRAFT' || st === 'INCOMPLETE';
  const canAmendSubmitted = !['DRAFT', 'REJECTED', 'WITHDRAWN', 'APPROVED'].includes(st);
  const canAssessSelectedPillar = authSession.permissions.includes(PILLAR_PERMISSION_MAP[selectedPillar]);
  const canAssignReviewers =
    authSession.permissions.includes('listing:assign') || authSession.permissions.includes('listing:admin');
  const canManageRisks =
    authSession.permissions.includes('listing:risk:manage') ||
    authSession.permissions.some((p) => p.startsWith('listing:pillar:'));
  const canAcceptResidualRisk = authSession.permissions.includes('listing:risk:accept_residual');
  const canVoteCommittee =
    authSession.permissions.includes('listing:committee:review') ||
    authSession.permissions.includes('listing:committee:decide');
  const canDecideCommittee = authSession.permissions.includes('listing:committee:decide');
  const canRequestClarification =
    authSession.permissions.includes('listing:clarification:request') ||
    authSession.permissions.some((p) => p.startsWith('listing:pillar:')) ||
    authSession.permissions.includes('listing:admin');

  const selectedPillarAssessment = detail.pillarAssessments.find((p) => p.pillarDomain === selectedPillar);
  const selectedPillarFindings = detail.findings.filter((f) => f.pillarDomain === selectedPillar);
  const selectedPillarEvidence = detail.evidence.filter((ev) => ev.pillarDomain === selectedPillar);

  const tabs: Array<{ key: ApplicationWorkspaceTab; label: string; hidden?: boolean }> = [
    { key: 'overview', label: isAr ? 'الملف الشامل (13 قسماً)' : 'Dossier Overview' },
    { key: 'documents', label: `${isAr ? 'المستندات' : 'Documents'} (${detail.documents.length})` },
    { key: 'responses', label: `${isAr ? 'الاستيضاحات والردود' : 'Clarifications'} (${detail.clarifications.length})` },
    { key: 'pillars', label: isAr ? 'تقييم المحاور الخمسة' : '5-Pillar Due Diligence' },
    { key: 'risks', label: `${isAr ? 'سجل المخاطر' : 'Risk Register'} (${detail.risks.length})`, hidden: !isInternal },
    { key: 'committee', label: isAr ? 'لجنة الإدراج والحوكمة' : 'Committee & Decisions' },
    { key: 'advisory', label: isAr ? 'المساعد الاستشاري (AI)' : 'AI Advisory Brief', hidden: !isInternal },
    { key: 'audit', label: isAr ? 'سجل الحالات والإصدارات' : 'Timeline & Versions' },
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#102B46] border border-slate-300 bg-white hover:border-[#102B46] rounded-md"
            >
              <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
              <span>{isAr ? 'جميع الطلبات' : 'All Applications'}</span>
            </button>
            <span className="font-mono-tabular text-xs font-semibold text-[#168B74]" dir="ltr">
              {app.referenceNumber ?? app.id.slice(0, 8)}
            </span>
            <span className="font-mono-tabular text-xs text-slate-500" dir="ltr">
              v{app.applicationVersion ?? 1} · {detail.completeness?.completionPercentage ?? app.completionPercentage ?? 0}%
            </span>
          </div>
          <h2 className="text-2xl font-bold text-[#102B46]">
            {app.projectName}{' '}
            <span className="font-mono-tabular text-base text-slate-500">({app.assetSymbol})</span>
          </h2>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <span>
              {isAr ? 'الشهادة:' : 'Certificate:'}{' '}
              <strong className="font-mono-tabular text-[#102B46]" dir="ltr">
                {app.externalCertNumber || 'Not Linked'}
              </strong>
            </span>
            <span>
              {isAr ? 'الشبكة / العقد:' : 'Network / Contract:'}{' '}
              <span className="font-mono-tabular" dir="ltr">
                {app.blockchainNetwork || app.networkStandard} · {app.contractAddress || 'N/A'}
              </span>
            </span>
          </div>
        </div>

        <div className="flex flex-col sm:items-end gap-2">
          <div className="px-3 py-1.5 rounded border border-slate-300 bg-slate-50 text-xs font-semibold text-[#102B46]">
            {PHASE4_STATUS_LABELS[st]?.[locale] ?? st}
          </div>
          <div className="flex flex-wrap gap-2">
            {isDraftOrIncomplete && (
              <button
                type="button"
                onClick={() => onResumeDraft(detail)}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#168B74] hover:bg-[#12735f] rounded-md"
              >
                {isAr ? 'تحرير وإكمال الـ 13 قسماً' : 'Edit & Complete 13-Section Draft'}
              </button>
            )}
            {canAmendSubmitted && (
              <button
                type="button"
                onClick={() => setShowAmendForm((v) => !v)}
                className="px-3 py-1.5 text-xs font-semibold text-[#102B46] border border-slate-300 bg-white hover:border-[#102B46] rounded-md"
              >
                {isAr ? 'تعديل رسمي (حفظ نسخة)' : 'Formal Amendment'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Mandatory DEMO_ONLY + Non-Guarantee Bar */}
      <div className="px-4 py-2.5 rounded-md border border-slate-200 bg-slate-50 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
        <span>
          {isAr
            ? 'حالة الموافقة تعني استيفاء مسار حوكمة المرحلة الرابعة فقط. الوضع التشغيلي: DEMO_ONLY — لا تداول حي ولا حفظ.'
            : 'DEMO_ONLY Safeguard: Listing governance approvals never activate live markets, custody, deposits, or withdrawals.'}
        </span>
        {app.currentBlockerReason && (
          <span className="font-semibold text-rose-700 inline-flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" />
            {app.currentBlockerReason}
          </span>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-md border text-xs flex items-center justify-between gap-3 ${
            feedback.isError
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <span>{feedback.message}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline text-[11px]">
            {isAr ? 'إغلاق' : 'Dismiss'}
          </button>
        </div>
      )}

      {/* Formal Amendment Drawer */}
      {showAmendForm && (
        <form onSubmit={handleAmendApplication} className="p-5 rounded-lg border border-slate-300 bg-slate-50 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-[#102B46]">
            {isAr
              ? 'تعديل رسمي محفوظ بالإصدارات (لا يُحذف التاريخ السابق)'
              : 'Submit Formal Versioned Amendment (Preserves Prior Snapshots)'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">{isAr ? 'الموقع الإلكتروني' : 'Project Website'}</label>
              <input
                value={amendWebsite}
                onChange={(e) => setAmendWebsite(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded"
                dir="ltr"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">{isAr ? 'إجمالي العرض' : 'Total Supply'}</label>
              <input
                value={amendTotalSupply}
                onChange={(e) => setAmendTotalSupply(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded font-mono-tabular"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold mb-1">
              {isAr ? 'سبب التعديل الرسمي (10 أحرف على الأقل)*' : 'Formal Amendment Reason (>= 10 chars)*'}
            </label>
            <input
              required
              minLength={10}
              value={amendReason}
              onChange={(e) => setAmendReason(e.target.value)}
              placeholder={isAr ? 'اشرح سبب التحديث الرسمي للطلب...' : 'Explain material change requiring formal versioned amendment...'}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowAmendForm(false)} className="px-3 py-1.5 border border-slate-300 bg-white rounded">
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button type="submit" className="px-4 py-1.5 bg-[#102B46] text-white font-semibold rounded">
              {isAr ? 'حفظ التعديل كإصدار جديد' : 'Commit New Application Version'}
            </button>
          </div>
        </form>
      )}

      {/* Workspace Segmented Navigation */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
        {tabs
          .filter((t) => !t.hidden)
          .map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => selectTab(t.key)}
              className={`px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                activeTab === t.key ? 'bg-white text-[#102B46] shadow-sm' : 'text-slate-600 hover:text-[#102B46]'
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {/* TAB 1: DOSSIER OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-5">
            {/* Completeness & Phase 3 Live Check */}
            <section className="p-5 rounded-lg border border-slate-200 bg-white space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-[#102B46]">
                  {isAr ? 'التحقق من شهادة الحلال الرسمية واكتمال الأقسام الـ 13' : 'Phase 3 Halal Certificate & 13-Section Completeness'}
                </h3>
                <button
                  type="button"
                  onClick={handleCheckLiveCertificate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#102B46] bg-slate-50 border border-slate-300 hover:border-[#102B46] rounded"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#168B74]" />
                  <span>{isAr ? 'فحص مباشر في سجل المرحلة 3' : 'Re-Check Phase 3 Certificate Live'}</span>
                </button>
              </div>
              {eligibilityLiveCheck && (
                <div
                  className={`p-3 rounded border ${
                    eligibilityLiveCheck.eligible
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  <strong>{eligibilityLiveCheck.eligible ? 'ELIGIBLE' : `BLOCKED (${eligibilityLiveCheck.status})`}</strong>
                  {eligibilityLiveCheck.disqualificationReason ? `: ${eligibilityLiveCheck.disqualificationReason}` : ''}
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {PHASE4_13_SECTIONS.map((s) => {
                  const done = Boolean(detail.completeness.sectionStatuses?.find((st) => st.sectionKey === s.key)?.complete);
                  return (
                    <div
                      key={s.key}
                      className={`px-2.5 py-2 rounded border text-[11px] flex items-center justify-between gap-1 ${
                        done ? 'bg-emerald-50/50 border-emerald-200 text-[#102B46]' : 'bg-slate-50 border-slate-200 text-slate-500'
                      }`}
                    >
                      <span className="truncate">{isAr ? s.ar : s.en}</span>
                      {done ? <CheckCircle2 className="w-3.5 h-3.5 text-[#168B74] shrink-0" /> : <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Key Sections Readout */}
            <section className="p-5 rounded-lg border border-slate-200 bg-white space-y-4 text-xs">
              <h3 className="text-sm font-bold text-[#102B46] border-b border-slate-100 pb-2">
                {isAr ? 'ملخص الإفصاحات المقدمة' : 'Submitted Institutional Disclosures'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="text-slate-500">{isAr ? 'الكيان القانوني' : 'Legal Entity'}</div>
                  <div className="font-semibold text-[#102B46]">
                    {sec.legalEntityName || '—'} ({sec.countryOfIncorporation || '—'})
                  </div>
                  <div className="text-slate-500 font-mono-tabular">Reg #: {sec.registrationNumber || '—'}</div>
                </div>
                <div>
                  <div className="text-slate-500">{isAr ? 'العرض والرمز' : 'Supply & Standard'}</div>
                  <div className="font-semibold font-mono-tabular text-[#102B46]">
                    Total: {app.totalSupply || '—'} · Circulating: {app.circulatingSupply || '—'}
                  </div>
                  <div className="text-slate-500">{sec.contractStandard || app.networkStandard}</div>
                </div>
                <div className="sm:col-span-2">
                  <div className="text-slate-500">{isAr ? 'وصف المشروع والوظيفة الاقتصادية' : 'Project & Token Utility'}</div>
                  <p className="text-slate-700 leading-relaxed mt-0.5">{app.projectSummary || sec.tokenUtility || '—'}</p>
                </div>
                <div>
                  <div className="text-slate-500">{isAr ? 'نموذج الترقية والصلاحيات' : 'Upgradeability & Mint/Burn/Pause'}</div>
                  <p className="text-slate-700 mt-0.5">
                    {sec.upgradeabilityModel || '—'} / {sec.mintBurnFreezePauseControls || '—'}
                  </p>
                </div>
                <div>
                  <div className="text-slate-500">{isAr ? 'حالة التدقيق الأمني المصرح بها' : 'Declared Audit & Keys'}</div>
                  <p className="text-slate-700 mt-0.5 font-mono-tabular">
                    {sec.auditStatusDeclared || 'NOT_DECLARED'} · {sec.keyManagementArchitecture || '—'}
                  </p>
                </div>
              </div>

              {/* Team & Beneficial Owners (with UBO RBAC mask notice) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-slate-100 pt-4">
                <div>
                  <div className="font-semibold text-[#102B46] mb-2">
                    {isAr ? `أعضاء الإدارة (${detail.teamMembers.length})` : `Management & Team (${detail.teamMembers.length})`}
                  </div>
                  {detail.teamMembers.map((tm) => (
                    <div key={tm.id} className="text-xs text-slate-700 py-1 border-b border-slate-100">
                      <strong>{tm.fullName}</strong> — {tm.roleTitle} ({tm.country || '—'})
                    </div>
                  ))}
                </div>
                <div>
                  <div className="font-semibold text-[#102B46] mb-2">
                    {isAr ? `الملاك المستفيدون (${detail.beneficialOwners.length})` : `Beneficial Owners / UBOs`}
                  </div>
                  {detail.uboAccessMasked ? (
                    <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-slate-500 inline-flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        {isAr
                          ? 'بيانات الملاك المستفيدين محجوبة وفق حد الصلاحيات الدنيا.'
                          : 'UBO personal details masked under least-privilege RBAC.'}
                      </span>
                    </div>
                  ) : detail.beneficialOwners.length === 0 ? (
                    <div className="text-slate-500">{isAr ? 'لا يوجد ملاك مسجلون.' : 'None recorded.'}</div>
                  ) : (
                    detail.beneficialOwners.map((u) => (
                      <div key={u.id} className="text-xs text-slate-700 py-1 border-b border-slate-100 flex justify-between">
                        <span>
                          <strong>{u.ownerName}</strong> ({u.nationality || '—'})
                        </span>
                        <span className="font-mono-tabular font-semibold">{u.ownershipPercentage}%</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Jurisdictions */}
              <div className="border-t border-slate-100 pt-3">
                <div className="font-semibold text-[#102B46] mb-1.5">
                  {isAr ? `الاختصاصات القضائية (${detail.jurisdictions.length})` : `Jurisdiction Declarations (${detail.jurisdictions.length})`}
                </div>
                <div className="flex flex-wrap gap-2">
                  {detail.jurisdictions.map((j) => (
                    <span key={j.id} className="px-2.5 py-1 rounded border border-slate-200 bg-slate-50 text-[11px] font-mono-tabular">
                      {j.jurisdictionCode} · {j.jurisdictionName} ({j.declarationType})
                    </span>
                  ))}
                </div>
              </div>
            </section>
          </div>

          {/* Right Column: Approval Blockers + Workflow Transition Controls */}
          <div className="lg:col-span-4 space-y-5">
            {detail.approvalGateStatus && (
              <section className="p-5 rounded-lg border border-slate-200 bg-white space-y-3 text-xs">
                <h3 className="text-sm font-bold text-[#102B46]">
                  {isAr ? 'بوابات جاهزية اللجنة والاعتماد' : 'Committee & Approval Gate Status'}
                </h3>
                {detail.approvalGateStatus.canApprove ? (
                  <div className="p-3 rounded border border-emerald-200 bg-emerald-50 text-emerald-900 font-semibold">
                    {isAr
                      ? 'جميع المحاور الخمسة وموانع المخاطر مستوفاة للقرار النهائي.'
                      : 'All 5 pillars, Phase 3 certificate, and risk gates satisfied.'}
                  </div>
                ) : (
                  <ul className="space-y-1.5 text-rose-800">
                    {detail.approvalGateStatus.blockers.map((b, idx) => (
                      <li key={idx} className="p-2 rounded bg-rose-50 border border-rose-200 flex items-start gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            <form onSubmit={handleWorkflowTransition} className="p-5 rounded-lg border border-slate-200 bg-slate-50 space-y-3 text-xs">
              <h3 className="text-sm font-bold text-[#102B46]">
                {isAr ? 'تحويل حالة سير العمل' : 'Workflow State Transition'}
              </h3>
              <p className="text-slate-600">
                {isAr
                  ? 'يفرض الخادم آلة الحالة المكونة من 18 حالة، ويُمنع تجاوز تصويت لجنة الإدراج للاعتماد.'
                  : 'Server enforces the 18-state machine. Direct APPROVED transitions bypassing the Committee are blocked.'}
              </p>
              <select
                value={targetTransitionStatus}
                onChange={(e) => setTargetTransitionStatus(e.target.value as ListingApplicationStatus)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded"
              >
                {ALL_STATUSES.filter((s) =>
                  isInternal ? !['APPROVED', 'CONDITIONALLY_APPROVED'].includes(s) : s === 'WITHDRAWN',
                ).map((s) => (
                  <option key={s} value={s}>
                    {s} — {PHASE4_STATUS_LABELS[s][locale]}
                  </option>
                ))}
              </select>
              <input
                required
                minLength={10}
                placeholder={isAr ? 'مبرر التحويل (10 أحرف على الأقل)*' : 'Mandatory transition reason (>= 10 chars)*'}
                value={transitionReason}
                onChange={(e) => setTransitionReason(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded"
              />
              <button
                type="submit"
                className="w-full py-2 bg-[#102B46] hover:bg-[#183b5e] text-white font-semibold rounded"
              >
                {isAr ? 'تنفيذ التحويل وتسجيله' : 'Execute Workflow Transition'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 2: DOCUMENTS (/portal/listings/:id/documents) */}
      {activeTab === 'documents' && (
        <div className="space-y-5 text-xs">
          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-bold text-[#102B46]">
                {isAr ? 'مخزن المستندات الخاصة والتحقق ببصمة SHA-256' : 'Private Application Documents (SHA-256 Integrity Metadata)'}
              </div>
              <p className="text-slate-600 mt-0.5">
                {isAr
                  ? 'التحميل الفعلي عبر الروابط الموقعة محكوم بتهيئة S3/GCS bucket (حالة الحالية: بيانات وصفية فقط غير مفعلة التخزين السحابي).'
                  : 'Access requires applicant org membership or internal reviewer authorization. Bucket status: METADATA_ONLY_UNPROVISIONED.'}
              </p>
            </div>
          </div>

          <div className="p-5 rounded-lg border border-slate-200 bg-white space-y-3">
            <h3 className="text-sm font-bold text-[#102B46]">
              {isAr ? 'إرفاق مستند داعم جديد' : 'Register & Link Private Supporting Document'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={docCategory}
                onChange={(e) => setDocCategory(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded bg-white"
              >
                <option value="LISTING_CORPORATE">LISTING_CORPORATE</option>
                <option value="LISTING_WHITEPAPER">LISTING_WHITEPAPER</option>
                <option value="LISTING_TECHNICAL">LISTING_TECHNICAL</option>
                <option value="LISTING_LEGAL">LISTING_LEGAL</option>
                <option value="LISTING_SECURITY_AUDIT">LISTING_SECURITY_AUDIT</option>
                <option value="LISTING_LIQUIDITY">LISTING_LIQUIDITY</option>
                <option value="LISTING_CLARIFICATION">LISTING_CLARIFICATION</option>
                <option value="LISTING_EVIDENCE">LISTING_EVIDENCE</option>
              </select>
              <select
                value={docPillar}
                onChange={(e) => setDocPillar((e.target.value || '') as ListingPillarDomain | '')}
                className="px-3 py-2 border border-slate-300 rounded bg-white"
              >
                <option value="">{isAr ? 'عام (غير مقيد بمحور)' : 'General (No Specific Pillar)'}</option>
                {FIVE_PILLARS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <input
                placeholder={isAr ? 'ملاحظات المستند' : 'Document notes'}
                value={docNotes}
                onChange={(e) => setDocNotes(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded"
              />
            </div>
            <label className="inline-flex items-center gap-2 px-4 py-2 bg-[#168B74] hover:bg-[#12735f] text-white font-semibold rounded cursor-pointer">
              <FilePlus className="w-4 h-4" />
              <span>{docUploading ? '...' : isAr ? 'اختيار ملف وحساب SHA-256' : 'Choose File & Register SHA-256'}</span>
              <input
                type="file"
                className="hidden"
                disabled={docUploading}
                onChange={(e) => void handleUploadDocument(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-2.5 px-3 text-start">{isAr ? 'اسم الملف' : 'File Name'}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? 'التصنيف / المحور' : 'Role / Pillar'}</th>
                  <th className="py-2.5 px-3 text-start">SHA-256</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? 'الحالة' : 'Storage State'}</th>
                  <th className="py-2.5 px-3 text-end">{isAr ? 'إجراء' : 'Authz Check'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {detail.documents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      {isAr ? 'لا توجد وثائق مرفقة بعد.' : 'No linked private documents recorded yet.'}
                    </td>
                  </tr>
                ) : (
                  detail.documents.map((doc) => (
                    <tr key={doc.id}>
                      <td className="py-2.5 px-3 font-semibold text-[#102B46]">{doc.originalFileName}</td>
                      <td className="py-2.5 px-3 font-mono-tabular">
                        {doc.documentRole} {doc.pillarDomain ? `· ${doc.pillarDomain}` : ''}
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-slate-500" dir="ltr">
                        {doc.sha256Digest.slice(0, 18)}…
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-slate-500">{doc.storageProviderState}</td>
                      <td className="py-2.5 px-3 text-end">
                        <button
                          type="button"
                          onClick={() => void handleAuthorizeDownload(doc.documentMetadataId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded hover:border-[#102B46]"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{isAr ? 'تفويض التحميل' : 'Authorize'}</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: CLARIFICATIONS & APPLICANT RESPONSES (/portal/listings/:id/responses) */}
      {activeTab === 'responses' && (
        <div className="space-y-6 text-xs">
          {canRequestClarification && (
            <form onSubmit={handleCreateClarification} className="p-5 rounded-lg border border-slate-200 bg-slate-50 space-y-3">
              <h3 className="text-sm font-bold text-[#102B46] flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#168B74]" />
                <span>{isAr ? 'إصدار طلب استيضاح رسمي لمقدم الطلب' : 'Issue Formal Clarification Request'}</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={newClarPillar}
                  onChange={(e) => setNewClarPillar(e.target.value as ListingPillarDomain)}
                  className="px-3 py-2 bg-white border border-slate-300 rounded"
                >
                  {FIVE_PILLARS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder={isAr ? 'عنوان الاستيضاح*' : 'Subject*'}
                  value={newClarSubject}
                  onChange={(e) => setNewClarSubject(e.target.value)}
                  className="px-3 py-2 bg-white border border-slate-300 rounded"
                />
                <input
                  placeholder={isAr ? 'نوع الوثيقة المطلوبة (اختياري)' : 'Required document type (optional)'}
                  value={newClarRequiredDoc}
                  onChange={(e) => setNewClarRequiredDoc(e.target.value)}
                  className="px-3 py-2 bg-white border border-slate-300 rounded"
                />
              </div>
              <textarea
                required
                rows={2}
                placeholder={isAr ? 'نص سؤال الاستيضاح الرسمي*' : 'Formal clarification question*'}
                value={newClarQuestion}
                onChange={(e) => setNewClarQuestion(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={newClarMandatory}
                    onChange={(e) => setNewClarMandatory(e.target.checked)}
                  />
                  <span>{isAr ? 'استيضاح إلزامي يوقف الاعتماد' : 'Mandatory Clarification (Blocks Approval Until Answered)'}</span>
                </label>
                <button type="submit" className="px-4 py-2 bg-[#102B46] text-white font-semibold rounded">
                  {isAr ? 'إرسال طلب الاستيضاح' : 'Issue Request'}
                </button>
              </div>
            </form>
          )}

          {detail.clarifications.length === 0 ? (
            <div className="p-8 rounded-lg border border-slate-200 bg-white text-center text-slate-500">
              {isAr ? 'لا توجد طلبات استيضاح مسجلة لهذا الطلب.' : 'No formal clarification requests recorded.'}
            </div>
          ) : (
            <div className="space-y-4">
              {detail.clarifications.map((c) => (
                <div key={c.id} className="p-5 rounded-lg border border-slate-200 bg-white space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div>
                      <span className="font-mono-tabular font-semibold text-[#168B74] me-2">{c.pillarDomain}</span>
                      <strong className="text-sm text-[#102B46]">{c.subject}</strong>
                    </div>
                    <span className="font-mono-tabular px-2 py-0.5 rounded border border-slate-200 bg-slate-50">
                      {c.requestStatus} · {c.isMandatory ? 'MANDATORY' : 'OPTIONAL'}
                    </span>
                  </div>
                  <p className="text-slate-700 leading-relaxed">{c.questionText}</p>
                  {c.missingInfoExplanation && <p className="text-slate-500">{c.missingInfoExplanation}</p>}

                  {/* Responses */}
                  {c.responses && c.responses.length > 0 && (
                    <div className="space-y-2 ps-4 border-s-2 border-[#168B74]">
                      {c.responses.map((r) => (
                        <div key={r.id} className="p-3 rounded bg-slate-50 border border-slate-200 space-y-1">
                          <div className="text-[11px] font-mono-tabular text-slate-500" dir="ltr">
                            {String(r.createdAt).slice(0, 19)}
                          </div>
                          <p className="text-slate-800">{r.responseText}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Applicant response composer */}
                  <div className="flex flex-col sm:flex-row gap-2 pt-2">
                    <input
                      value={responseDrafts[c.id] ?? ''}
                      onChange={(e) => setResponseDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))}
                      placeholder={isAr ? 'أدخل الرد الرسمي على هذا الاستيضاح...' : 'Enter formal applicant response (>= 5 chars)...'}
                      className="flex-1 px-3 py-2 border border-slate-300 rounded"
                    />
                    <button
                      type="button"
                      onClick={() => void handleRespondClarification(c.id)}
                      className="px-4 py-2 bg-[#168B74] hover:bg-[#12735f] text-white font-semibold rounded whitespace-nowrap"
                    >
                      {isAr ? 'إرسال الرد' : 'Submit Response'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: FIVE-PILLAR DUE DILIGENCE ENGINE */}
      {activeTab === 'pillars' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start text-xs">
          {/* Left Pillar Selector */}
          <aside className="lg:col-span-4 border border-slate-200 rounded-lg bg-white divide-y divide-slate-100">
            {FIVE_PILLARS.map((dom) => {
              const p = detail.pillarAssessments.find((item) => item.pillarDomain === dom);
              const isSelected = selectedPillar === dom;
              return (
                <button
                  key={dom}
                  type="button"
                  onClick={() => setSelectedPillar(dom)}
                  className={`w-full text-start p-4 space-y-1 transition-colors ${
                    isSelected ? 'bg-[#102B46] text-white' : 'hover:bg-slate-50 text-[#102B46]'
                  }`}
                >
                  <div className="font-bold">{PHASE4_PILLAR_LABELS[dom][locale]}</div>
                  <div className={`text-[11px] flex justify-between ${isSelected ? 'text-slate-200' : 'text-slate-500'}`}>
                    <span>{PHASE4_OUTCOME_LABELS[p?.assessmentOutcome ?? 'NOT_ASSESSED'][locale]}</span>
                    <span className="font-mono-tabular">Evid: {p?.evidenceCount ?? 0}</span>
                  </div>
                </button>
              );
            })}
          </aside>

          {/* Right Selected Pillar Detail & Reviewer Controls */}
          <div className="lg:col-span-8 space-y-5">
            <section className="p-5 rounded-lg border border-slate-200 bg-white space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-[#102B46]">{PHASE4_PILLAR_LABELS[selectedPillar][locale]}</h3>
                  <p className="text-slate-600 mt-0.5">
                    {isAr ? PHASE4_PILLAR_LABELS[selectedPillar].descAr : PHASE4_PILLAR_LABELS[selectedPillar].descEn}
                  </p>
                </div>
                <div className="text-end font-mono-tabular">
                  <div className="font-semibold text-[#168B74]">
                    {selectedPillarAssessment?.assessmentOutcome ?? 'NOT_ASSESSED'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    v{selectedPillarAssessment?.assessmentVersion ?? 1} · {resolveUserLabel(selectedPillarAssessment?.reviewerUserId)}
                  </div>
                </div>
              </div>

              {selectedPillarAssessment?.findingsSummary && (
                <div className="p-3 rounded bg-slate-50 border border-slate-200 space-y-1">
                  <div className="font-semibold text-[#102B46]">{isAr ? 'ملخص الملاحظات المسجل:' : 'Recorded Findings Summary:'}</div>
                  <p className="text-slate-700 leading-relaxed">{selectedPillarAssessment.findingsSummary}</p>
                </div>
              )}
            </section>

            {/* Assign Specialist Reviewer (Listing Admin / Analyst) */}
            {isInternal && canAssignReviewers && (
              <form onSubmit={handleAssignReviewer} className="p-5 rounded-lg border border-slate-200 bg-slate-50 space-y-3">
                <h4 className="font-bold text-[#102B46] flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-[#168B74]" />
                  <span>{isAr ? `تعيين مراجع متخصص لمحور ${selectedPillar}` : `Assign Authorized ${selectedPillar} Reviewer`}</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    required
                    value={assignReviewerId}
                    onChange={(e) => setAssignReviewerId(e.target.value)}
                    className="px-3 py-2 bg-white border border-slate-300 rounded sm:col-span-2"
                  >
                    <option value="">{isAr ? 'اختر مراجعاً يحمل الصلاحية...' : 'Select authorized staff member...'}</option>
                    {adminUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.email} ({u.assignedRoles.join(', ')})
                      </option>
                    ))}
                  </select>
                  <button type="submit" className="px-3 py-2 bg-[#102B46] text-white font-semibold rounded">
                    {isAr ? 'تعيين المراجع' : 'Assign Reviewer'}
                  </button>
                </div>
              </form>
            )}

            {/* Pillar Assessment Editor (Enforces exact listing:pillar:* permission on server & UI) */}
            {isInternal && canAssessSelectedPillar && (
              <form onSubmit={handleSavePillarAssessment} className="p-5 rounded-lg border border-slate-200 bg-white space-y-3">
                <h4 className="font-bold text-[#102B46]">
                  {isAr ? `تحديث تقييم ${selectedPillar}` : `Record ${selectedPillar} Assessment Outcome`}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold mb-1">{isAr ? 'النتيجة' : 'Assessment Outcome'}</label>
                    <select
                      value={pillarOutcome}
                      onChange={(e) => setPillarOutcome(e.target.value as PillarAssessmentOutcome)}
                      className="w-full px-3 py-2 border border-slate-300 rounded bg-white"
                    >
                      {(Object.keys(PHASE4_OUTCOME_LABELS) as PillarAssessmentOutcome[]).map((o) => (
                        <option key={o} value={o}>
                          {o} — {PHASE4_OUTCOME_LABELS[o][locale]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">{isAr ? 'تصنيف المخاطر' : 'Risk Classification'}</label>
                    <select
                      value={pillarRiskSeverity}
                      onChange={(e) => setPillarRiskSeverity(e.target.value as RiskSeverity)}
                      className="w-full px-3 py-2 border border-slate-300 rounded bg-white"
                    >
                      {(Object.keys(PHASE4_SEVERITY_LABELS) as RiskSeverity[]).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block font-semibold mb-1">
                    {isAr ? 'ملخص التقييم والأدلة (10 أحرف على الأقل)*' : 'Findings Summary (>= 10 chars)*'}
                  </label>
                  <textarea
                    required
                    minLength={10}
                    rows={3}
                    value={pillarFindingsSummary}
                    onChange={(e) => setPillarFindingsSummary(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    placeholder={isAr ? 'إجراءات مطلوبة (اختياري)' : 'Required actions (optional)'}
                    value={pillarRequiredActions}
                    onChange={(e) => setPillarRequiredActions(e.target.value)}
                    className="px-3 py-2 border border-slate-300 rounded"
                  />
                  <input
                    placeholder={isAr ? 'ملاحظات المراجع الداخلية' : 'Internal reviewer comments'}
                    value={pillarComments}
                    onChange={(e) => setPillarComments(e.target.value)}
                    className="px-3 py-2 border border-slate-300 rounded"
                  />
                </div>
                <button type="submit" className="px-4 py-2 bg-[#168B74] hover:bg-[#12735f] text-white font-semibold rounded">
                  {isAr ? 'حفظ التقييم وإنشاء نسخة' : 'Save Assessment & Snapshot'}
                </button>
              </form>
            )}

            {/* Pillar Evidence & Findings (Internal) */}
            {isInternal && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="p-4 rounded-lg border border-slate-200 bg-white space-y-3">
                  <div className="font-bold text-[#102B46]">
                    {isAr ? `أدلة التحقق (${selectedPillarEvidence.length})` : `Verification Evidence (${selectedPillarEvidence.length})`}
                  </div>
                  {selectedPillarEvidence.map((ev) => (
                    <div key={ev.id} className="p-2.5 rounded bg-slate-50 border border-slate-200 space-y-0.5">
                      <div className="font-semibold text-[#102B46]">{ev.title}</div>
                      {ev.referenceUri && (
                        <div className="text-[11px] font-mono-tabular text-[#168B74] truncate" dir="ltr">
                          {ev.referenceUri}
                        </div>
                      )}
                    </div>
                  ))}
                  {canAssessSelectedPillar && (
                    <form onSubmit={handleAddEvidence} className="space-y-2 border-t border-slate-100 pt-2">
                      <input
                        required
                        placeholder={isAr ? 'عنوان الدليل*' : 'Evidence title*'}
                        value={evidenceTitle}
                        onChange={(e) => setEvidenceTitle(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                      />
                      <input
                        placeholder={isAr ? 'المرجع / الرابط' : 'Reference URI / hash'}
                        value={evidenceUri}
                        onChange={(e) => setEvidenceUri(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                        dir="ltr"
                      />
                      <button type="submit" className="w-full py-1.5 bg-[#102B46] text-white font-semibold rounded">
                        {isAr ? 'تسجيل دليل' : 'Record Evidence'}
                      </button>
                    </form>
                  )}
                </div>

                <div className="p-4 rounded-lg border border-slate-200 bg-white space-y-3">
                  <div className="font-bold text-[#102B46]">
                    {isAr ? `الملاحظات والمكتشفات (${selectedPillarFindings.length})` : `Pillar Findings (${selectedPillarFindings.length})`}
                  </div>
                  {selectedPillarFindings.map((f) => (
                    <div key={f.id} className="p-2.5 rounded bg-slate-50 border border-slate-200 space-y-1">
                      <div className="flex justify-between font-semibold">
                        <span>{f.title}</span>
                        <span className="font-mono-tabular">{f.severity} · {f.findingStatus}</span>
                      </div>
                      <p className="text-slate-600">{f.description}</p>
                      {f.findingStatus === 'OPEN' && canAssessSelectedPillar && (
                        <button
                          type="button"
                          onClick={() => void handleResolveFinding(f.id, 'RESOLVED')}
                          className="text-[11px] font-semibold text-[#168B74] underline"
                        >
                          {isAr ? 'تحديد كمحلول' : 'Mark Resolved'}
                        </button>
                      )}
                    </div>
                  ))}
                  {canAssessSelectedPillar && (
                    <form onSubmit={handleAddFinding} className="space-y-2 border-t border-slate-100 pt-2">
                      <div className="flex gap-2">
                        <input
                          required
                          placeholder={isAr ? 'عنوان الملاحظة*' : 'Finding title*'}
                          value={findingTitle}
                          onChange={(e) => setFindingTitle(e.target.value)}
                          className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded"
                        />
                        <select
                          value={findingSeverity}
                          onChange={(e) => setFindingSeverity(e.target.value as RiskSeverity)}
                          className="px-2 py-1.5 border border-slate-300 rounded bg-white"
                        >
                          <option value="CRITICAL">CRITICAL</option>
                          <option value="HIGH">HIGH</option>
                          <option value="MEDIUM">MEDIUM</option>
                          <option value="LOW">LOW</option>
                        </select>
                      </div>
                      <input
                        required
                        placeholder={isAr ? 'وصف الملاحظة*' : 'Description*'}
                        value={findingDesc}
                        onChange={(e) => setFindingDesc(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                      />
                      <button type="submit" className="w-full py-1.5 bg-[#102B46] text-white font-semibold rounded">
                        {isAr ? 'إضافة ملاحظة' : 'Add Finding'}
                      </button>
                    </form>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: RISK REGISTER & REMEDIATION TRACKER */}
      {activeTab === 'risks' && isInternal && (
        <div className="space-y-6 text-xs">
          {canManageRisks && (
            <form onSubmit={handleCreateRisk} className="p-5 rounded-lg border border-slate-200 bg-slate-50 space-y-3">
              <h3 className="text-sm font-bold text-[#102B46]">{isAr ? 'تسجيل خطر جديد في سجل المخاطر' : 'Log Risk Register Entry'}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select value={riskPillar} onChange={(e) => setRiskPillar(e.target.value as ListingPillarDomain)} className="px-3 py-2 bg-white border border-slate-300 rounded">
                  {FIVE_PILLARS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={riskCategory}
                  onChange={(e) => setRiskCategory(e.target.value)}
                  placeholder="Risk Category"
                  className="px-3 py-2 bg-white border border-slate-300 rounded font-mono-tabular"
                />
                <select value={riskSeverity} onChange={(e) => setRiskSeverity(e.target.value as RiskSeverity)} className="px-3 py-2 bg-white border border-slate-300 rounded">
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                </select>
              </div>
              <textarea
                required
                rows={2}
                placeholder={isAr ? 'وصف الخطر والأثر*' : 'Risk description*'}
                value={riskDescription}
                onChange={(e) => setRiskDescription(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded"
              />
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  placeholder={isAr ? 'متطلبات التخفيف والمعالجة' : 'Mitigation requirements'}
                  value={riskMitigation}
                  onChange={(e) => setRiskMitigation(e.target.value)}
                  className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded"
                />
                <button type="submit" className="px-4 py-2 bg-[#102B46] text-white font-semibold rounded">
                  {isAr ? 'تسجيل الخطر' : 'Create Risk Entry'}
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {detail.risks.map((r) => (
              <div key={r.id} className="p-4 rounded-lg border border-slate-200 bg-white space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tabular font-bold text-[#102B46]">{r.riskCode}</span>
                    <span className="font-mono-tabular text-[#168B74]">{r.pillarDomain}</span>
                    <span className="font-mono-tabular font-semibold">{r.riskCategory}</span>
                  </div>
                  <div className="font-mono-tabular font-semibold">
                    {PHASE4_SEVERITY_LABELS[r.severity][locale]} · {PHASE4_RISK_STATUS_LABELS[r.riskStatus][locale]}
                  </div>
                </div>
                <p className="text-slate-700">{r.description}</p>
                {r.mitigationRequirements && <p className="text-slate-500">Mitigation: {r.mitigationRequirements}</p>}

                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    placeholder={isAr ? 'دليل الحل أو مبرر القبول المتبقي (15 حرفاً للقبول)' : 'Resolution evidence or residual acceptance rationale (>= 15 chars)'}
                    value={riskUpdateRationale[r.id] ?? ''}
                    onChange={(e) => setRiskUpdateRationale((prev) => ({ ...prev, [r.id]: e.target.value }))}
                    className="flex-1 px-3 py-1.5 border border-slate-300 rounded"
                  />
                  <button
                    type="button"
                    onClick={() => void handleUpdateRiskStatus(r.id, 'RESOLVED')}
                    className="px-3 py-1.5 bg-[#168B74] text-white font-semibold rounded"
                  >
                    {isAr ? 'حل الخطر' : 'Mark Resolved'}
                  </button>
                  {canAcceptResidualRisk && (
                    <button
                      type="button"
                      onClick={() => void handleUpdateRiskStatus(r.id, 'ACCEPTED_BY_AUTHORIZED_COMMITTEE')}
                      className="px-3 py-1.5 border border-amber-400 bg-amber-50 text-amber-900 font-semibold rounded"
                    >
                      {isAr ? 'قبول الخطر المتبقي (لجنة)' : 'Accept Residual Risk'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {detail.risks.length > 0 && (
            <div className="p-5 rounded-lg border border-slate-200 bg-white space-y-3">
              <h3 className="text-sm font-bold text-[#102B46]">{isAr ? 'خطة إجراءات المعالجة' : 'Remediation Actions'}</h3>
              {canManageRisks && (
                <form onSubmit={handleCreateRemediation} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <select
                    value={remediationRiskId}
                    onChange={(e) => setRemediationRiskId(e.target.value)}
                    className="px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  >
                    {detail.risks.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.riskCode}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    placeholder={isAr ? 'عنوان الإجراء*' : 'Remediation action title*'}
                    value={remediationTitle}
                    onChange={(e) => setRemediationTitle(e.target.value)}
                    className="px-2.5 py-1.5 border border-slate-300 rounded sm:col-span-2"
                  />
                  <button type="submit" className="px-3 py-1.5 bg-[#102B46] text-white font-semibold rounded">
                    {isAr ? 'إضافة إجراء' : 'Add Remediation'}
                  </button>
                </form>
              )}
              {detail.remediations.map((rem) => (
                <div key={rem.id} className="p-3 rounded bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[#102B46]">{rem.actionTitle}</div>
                    <div className="text-slate-500">
                      {rem.responsibleParty} · <span className="font-mono-tabular">{rem.actionStatus}</span>
                    </div>
                  </div>
                  {rem.actionStatus !== 'VERIFIED' && (
                    <button
                      type="button"
                      onClick={() => void handleVerifyRemediation(rem.id, 'VERIFIED')}
                      className="px-3 py-1 border border-emerald-300 bg-emerald-50 text-emerald-900 font-semibold rounded"
                    >
                      {isAr ? 'تأكيد التحقق' : 'Verify Completion'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: COMMITTEE GOVERNANCE, COI, VOTING & DECISIONS */}
      {activeTab === 'committee' && (
        <div className="space-y-6 text-xs">
          {detail.committeePolicy && (
            <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-semibold text-[#102B46]">
                <Scale className="w-4 h-4 text-[#168B74]" />
                <span>{isAr ? 'سياسة لجنة الإدراج النشطة:' : 'Active Committee Governance Policy:'}</span>
              </div>
              <div className="font-mono-tabular text-slate-700 flex flex-wrap gap-4">
                <span>Min Quorum: {detail.committeePolicy.minQuorumCount}</span>
                <span>Approval Threshold: {detail.committeePolicy.requiredApprovalPct}%</span>
                <span>COI Recusal: {detail.committeePolicy.requireConflictRecusal ? 'ENFORCED' : 'OPTIONAL'}</span>
                <span>5 Pillars Mandatory: {detail.committeePolicy.requireAllFivePillarsPass ? 'ENFORCED' : 'OPTIONAL'}</span>
              </div>
            </div>
          )}

          {/* Decision History (Always visible cleanly) */}
          <section className="p-5 rounded-lg border border-slate-200 bg-white space-y-3">
            <h3 className="text-sm font-bold text-[#102B46]">
              {isAr ? 'سجل قرارات لجنة الإدراج غير القابلة للاستبدال' : 'Immutable Committee Decision History'}
            </h3>
            {detail.decisions.length === 0 ? (
              <p className="text-slate-500">
                {isAr ? 'لم يصدر أي قرار من لجنة الإدراج بعد.' : 'No formal Listing Committee decision has been issued yet.'}
              </p>
            ) : (
              <div className="space-y-3">
                {detail.decisions.map((d) => (
                  <div key={d.id} className="p-4 rounded bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex flex-wrap justify-between gap-2 font-semibold">
                      <span className="text-[#102B46]">
                        v{d.decisionVersion} · {PHASE4_DECISION_LABELS[d.decisionType]?.[locale] ?? d.decisionType}
                      </span>
                      <span className="font-mono-tabular text-slate-500" dir="ltr">
                        Quorum {d.quorumPresent}/{d.quorumRequired} · {String(d.decidedAt).slice(0, 19)}
                      </span>
                    </div>
                    <p className="text-slate-700 leading-relaxed">{d.rationale}</p>
                    {d.conditionsJson && d.conditionsJson.length > 0 && (
                      <div className="space-y-1 pt-1">
                        <div className="font-semibold text-amber-900">{isAr ? 'شروط الموافقة:' : 'Attached Conditions:'}</div>
                        {d.conditionsJson.map((c, idx) => (
                          <div key={idx} className="text-slate-700 ps-3 border-s-2 border-amber-400">
                            {c.condition} — <strong>{c.responsibleParty}</strong> ({c.deadline})
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {isInternal && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* COI + Voting */}
              <div className="space-y-5">
                <form onSubmit={handleDeclareCoi} className="p-5 rounded-lg border border-slate-200 bg-white space-y-3">
                  <h4 className="font-bold text-[#102B46]">{isAr ? 'الإفصاح عن تعارض المصالح (COI)' : 'Conflict of Interest Declaration'}</h4>
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={coiHasConflict} onChange={(e) => setCoiHasConflict(e.target.checked)} />
                    <span>
                      {isAr
                        ? 'أصرّح بوجود تعارض مصالح (يُفعّل التنحي الإلزامي تلقائياً)'
                        : 'I declare a conflict of interest (enforces mandatory recusal)'}
                    </span>
                  </label>
                  {coiHasConflict && (
                    <input
                      required
                      placeholder="Conflict details*"
                      value={coiDetails}
                      onChange={(e) => setCoiDetails(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded"
                    />
                  )}
                  <button type="submit" className="block px-4 py-2 bg-[#102B46] text-white font-semibold rounded">
                    {isAr ? 'تسجيل إفصاح تعارض المصالح' : 'Record COI Declaration'}
                  </button>
                </form>

                {canVoteCommittee && (
                  <form onSubmit={handleCastVote} className="p-5 rounded-lg border border-slate-200 bg-white space-y-3">
                    <h4 className="font-bold text-[#102B46] flex items-center gap-1.5">
                      <Vote className="w-4 h-4 text-[#168B74]" />
                      <span>{isAr ? 'التصويت الفردي لعضو اللجنة' : 'Cast Individual Committee Member Vote'}</span>
                    </h4>
                    <select
                      value={voteChoice}
                      onChange={(e) => setVoteChoice(e.target.value as CommitteeDecisionType)}
                      className="w-full px-3 py-2 border border-slate-300 rounded bg-white"
                    >
                      {(Object.keys(PHASE4_DECISION_LABELS) as CommitteeDecisionType[]).map((c) => (
                        <option key={c} value={c}>
                          {c} — {PHASE4_DECISION_LABELS[c][locale]}
                        </option>
                      ))}
                    </select>
                    <textarea
                      required
                      minLength={10}
                      rows={2}
                      placeholder={isAr ? 'مبرر التصويت (10 أحرف على الأقل)*' : 'Vote rationale (>= 10 chars)*'}
                      value={voteRationale}
                      onChange={(e) => setVoteRationale(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded"
                    />
                    <button type="submit" className="px-4 py-2 bg-[#168B74] text-white font-semibold rounded">
                      {isAr ? 'تسجيل التصويت' : 'Submit Vote'}
                    </button>

                    {detail.votes.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 space-y-1">
                        <div className="font-semibold text-slate-600">Recorded Votes ({detail.votes.length}):</div>
                        {detail.votes.map((v) => (
                          <div key={v.id} className="flex justify-between text-[11px] font-mono-tabular">
                            <span>{resolveUserLabel(v.memberUserId)}</span>
                            <span className="font-bold">v{v.decisionVersion} · {v.voteChoice}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </form>
                )}
              </div>

              {/* Record Formal Committee Decision */}
              {canDecideCommittee && (
                <form onSubmit={handleRecordDecision} className="p-5 rounded-lg border border-slate-200 bg-slate-50 space-y-3">
                  <h4 className="font-bold text-[#102B46] text-sm">
                    {isAr ? 'إصدار القرار الرسمي للجنة الإدراج' : 'Record Formal Committee Decision'}
                  </h4>
                  <p className="text-slate-600">
                    {isAr
                      ? 'يتطلب اكتمال النصاب وعدم وجود تعارض مصالح واجتياز المحاور الخمسة للموافقة.'
                      : 'Requires configured quorum, non-conflicted votes, all 5 pillars passed, and zero critical open blockers for approval.'}
                  </p>
                  <select
                    value={decisionType}
                    onChange={(e) => setDecisionType(e.target.value as CommitteeDecisionType)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded"
                  >
                    {(Object.keys(PHASE4_DECISION_LABELS) as CommitteeDecisionType[]).map((c) => (
                      <option key={c} value={c}>
                        {c} — {PHASE4_DECISION_LABELS[c][locale]}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    placeholder={isAr ? 'مراجع الأدلة الداعمة (مفصولة بفاصلة)*' : 'Supporting evidence refs (comma-separated, e.g. CERT-HCP, SEC-01)*'}
                    value={decisionEvidenceRefsText}
                    onChange={(e) => setDecisionEvidenceRefsText(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded"
                    dir="ltr"
                  />
                  <textarea
                    required
                    minLength={15}
                    rows={3}
                    placeholder={isAr ? 'حيثيات ومبررات القرار الرسمي (15 حرفاً على الأقل)*' : 'Formal decision rationale (>= 15 chars)*'}
                    value={decisionRationale}
                    onChange={(e) => setDecisionRationale(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded"
                  />

                  {decisionType === 'APPROVE_WITH_CONDITIONS' && (
                    <div className="space-y-2 p-3 rounded border border-amber-200 bg-white">
                      <div className="font-semibold text-amber-900">
                        {isAr ? 'الشروط الإلزامية للموافقة المشروطة' : 'Mandatory Conditions (Condition, Owner, Deadline)'}
                      </div>
                      {conditionsRows.map((row, idx) => (
                        <div key={idx} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            placeholder="Condition"
                            value={row.condition}
                            onChange={(e) => {
                              const next = [...conditionsRows];
                              next[idx] = { ...row, condition: e.target.value };
                              setConditionsRows(next);
                            }}
                            className="px-2 py-1.5 border border-slate-300 rounded"
                          />
                          <input
                            placeholder="Responsible Party"
                            value={row.responsibleParty}
                            onChange={(e) => {
                              const next = [...conditionsRows];
                              next[idx] = { ...row, responsibleParty: e.target.value };
                              setConditionsRows(next);
                            }}
                            className="px-2 py-1.5 border border-slate-300 rounded"
                          />
                          <input
                            placeholder="YYYY-MM-DD"
                            value={row.deadline}
                            onChange={(e) => {
                              const next = [...conditionsRows];
                              next[idx] = { ...row, deadline: e.target.value };
                              setConditionsRows(next);
                            }}
                            className="px-2 py-1.5 border border-slate-300 rounded font-mono-tabular"
                          />
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => setConditionsRows((p) => [...p, { condition: '', responsibleParty: '', deadline: '' }])}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#102B46]"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Condition Row
                      </button>
                    </div>
                  )}

                  <button type="submit" className="w-full py-2 bg-[#102B46] hover:bg-[#183b5e] text-white font-semibold rounded">
                    {isAr ? 'تسجيل قرار اللجنة في PostgreSQL' : 'Record Official Committee Decision'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 7: NON-AUTHORITATIVE AI ADVISORY */}
      {activeTab === 'advisory' && isInternal && (
        <div className="p-6 rounded-lg border border-slate-200 bg-white space-y-4 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-bold text-[#102B46] flex items-center gap-2">
                <Bot className="w-4 h-4 text-[#168B74]" />
                <span>
                  {isAr
                    ? 'مساعد Gemini الاستشاري للعناية الواجبة (غير ملزم وغير موثق)'
                    : 'Server-Side Gemini Due Diligence Advisory (Non-Authoritative)'}
                </span>
              </h3>
              <p className="text-slate-600 mt-1">
                {isAr
                  ? 'للمساعدة في التلخيص واكتشاف الفجوات فقط. لا يصدر فتوى ولا يعتمد إدراجاً ولا يفترض وجود تدقيق غير مثبت.'
                  : 'Assists internal reviewers only. Cannot approve listings, certify Sharia compliance, or fabricate audit evidence.'}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <select
              value={advisoryTask}
              onChange={(e) => setAdvisoryTask(e.target.value as typeof advisoryTask)}
              className="flex-1 px-3 py-2 border border-slate-300 rounded bg-white"
            >
              <option value="SUMMARIZE_AND_EXTRACT">1. Summarize & Extract Application Metadata</option>
              <option value="MISSING_INFO_AND_INCONSISTENCIES">2. Identify Missing Docs & Inconsistencies</option>
              <option value="PILLAR_EVIDENCE_AND_RISKS">3. Summarize Pillar Evidence & Risks</option>
              <option value="REVIEWER_BRIEFING_AND_QUESTIONS">4. Generate Reviewer Briefing & Draft Clarifications</option>
              <option value="VERSION_COMPARISON">5. Compare Submitted Versions / Amendments</option>
            </select>
            <button
              type="button"
              disabled={advisoryLoading}
              onClick={() => void handleGenerateAdvisory()}
              className="px-4 py-2 bg-[#168B74] hover:bg-[#12735f] text-white font-semibold rounded disabled:opacity-50"
            >
              {advisoryLoading ? '...' : isAr ? 'توليد الموجز الاستشاري' : 'Generate Advisory Brief'}
            </button>
          </div>

          {advisoryOutput && (
            <div className="p-5 rounded-lg border border-amber-300 bg-amber-50/40 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 pb-2">
                <strong className="text-amber-900">{advisoryOutput.label}</strong>
                <span className="font-mono-tabular text-[11px] text-slate-600">
                  {advisoryOutput.modelUsed} · isAuthoritative: {String(advisoryOutput.isAuthoritative)}
                </span>
              </div>
              <p className="text-slate-800 leading-relaxed">{advisoryOutput.summary}</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <div className="font-bold text-[#102B46] mb-1">Missing Info / Inconsistencies</div>
                  <ul className="list-disc ps-4 space-y-0.5 text-slate-700">
                    {[...advisoryOutput.missingDocumentation, ...advisoryOutput.inconsistencies].map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="font-bold text-[#102B46] mb-1">Draft Clarification Questions (Review Required)</div>
                  <ul className="list-disc ps-4 space-y-0.5 text-slate-700">
                    {advisoryOutput.draftClarificationQuestions.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <div className="text-[11px] font-medium text-amber-900">{advisoryOutput.disclaimer}</div>
            </div>
          )}
        </div>
      )}

      {/* TAB 8: TIMELINE & VERSION HISTORY */}
      {activeTab === 'audit' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          <section className="p-5 rounded-lg border border-slate-200 bg-white space-y-3">
            <h3 className="text-sm font-bold text-[#102B46] flex items-center gap-2">
              <History className="w-4 h-4 text-[#168B74]" />
              <span>{isAr ? 'سجل تحولات حالة الطلب' : 'Workflow Status Transition History'}</span>
            </h3>
            <div className="space-y-2">
              {detail.statusHistory.map((h) => (
                <div key={h.id} className="p-3 rounded bg-slate-50 border border-slate-200 space-y-1">
                  <div className="flex justify-between font-mono-tabular font-semibold text-[#102B46]">
                    <span>
                      {h.previousStatus ?? 'INIT'} → {h.newStatus}
                    </span>
                    <span className="text-slate-500" dir="ltr">
                      {String(h.changedAt).slice(0, 19)}
                    </span>
                  </div>
                  <p className="text-slate-600">{h.reason}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="p-5 rounded-lg border border-slate-200 bg-white space-y-3">
            <h3 className="text-sm font-bold text-[#102B46]">
              {isAr ? 'سجل نسخ الطلب غير القابلة للتعديل' : 'Immutable Application Version Snapshots'}
            </h3>
            <div className="space-y-2">
              {detail.versions.map((v) => (
                <div key={v.id} className="p-3 rounded bg-slate-50 border border-slate-200 space-y-1">
                  <div className="flex justify-between font-mono-tabular font-semibold text-[#102B46]">
                    <span>
                      v{v.versionNumber} · {v.changeType}
                    </span>
                    <span className="text-slate-500" dir="ltr">
                      {String(v.createdAt).slice(0, 19)}
                    </span>
                  </div>
                  <p className="text-slate-600">{v.changeReason}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
