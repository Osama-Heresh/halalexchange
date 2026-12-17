import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileUp,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { authFetch } from '../../lib/firebase.ts';
import { PHASE4_13_SECTIONS } from '../../shared/i18n/phase4Translations.ts';
import type {
  CertificateListingEligibilityResult,
  ListingApplicationRecord,
  ListingBeneficialOwnerRecord,
  ListingJurisdictionRecord,
  ListingSectionData,
  ListingTeamMemberRecord,
  LocaleCode,
} from '../../shared/types/domain.ts';

interface ApplicationWizard13Props {
  locale: LocaleCode;
  existingApplication?: ListingApplicationRecord | null;
  existingTeams?: ListingTeamMemberRecord[];
  existingUbos?: ListingBeneficialOwnerRecord[];
  existingJurisdictions?: ListingJurisdictionRecord[];
  existingDocs?: Array<{ id: string; originalFileName: string; sectionKey: string; sha256Digest: string }>;
  onBack: () => void;
  onSavedOrSubmitted: (appId: string) => Promise<void>;
}

async function computeSha256Hex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest('SHA-256', buf);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function ApplicationWizard13({
  locale,
  existingApplication,
  existingTeams = [],
  existingUbos = [],
  existingJurisdictions = [],
  existingDocs = [],
  onBack,
  onSavedOrSubmitted,
}: ApplicationWizard13Props) {
  const isAr = locale === 'ar';
  const [activeSection, setActiveSection] = useState(1);
  const [appId, setAppId] = useState<string | null>(existingApplication?.id ?? null);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; isError?: boolean; missing?: string[] } | null>(null);
  const [certResult, setCertResult] = useState<CertificateListingEligibilityResult | null>(null);
  const [checkingCert, setCheckingCert] = useState(false);

  const [core, setCore] = useState({
    projectName: existingApplication?.projectName ?? '',
    projectWebsite: existingApplication?.projectWebsite ?? '',
    projectSummary: existingApplication?.projectSummary ?? '',
    tokenName: existingApplication?.tokenName ?? '',
    assetSymbol: existingApplication?.assetSymbol ?? '',
    assetNameAr: existingApplication?.assetNameAr ?? '',
    networkStandard: existingApplication?.networkStandard ?? 'ERC-20',
    blockchainNetwork: existingApplication?.blockchainNetwork ?? 'Ethereum',
    contractAddress: existingApplication?.contractAddress ?? '',
    tokenType: existingApplication?.tokenType ?? 'TOKEN',
    decimals: existingApplication?.decimals ?? 18,
    totalSupply: existingApplication?.totalSupply ?? '',
    circulatingSupply: existingApplication?.circulatingSupply ?? '',
    externalCertNumber: existingApplication?.externalCertNumber ?? '',
    halalCertificateId: existingApplication?.halalCertificateId ?? '',
    accuracyDeclared: existingApplication?.accuracyDeclared ?? false,
    accuracyDeclarationName: existingApplication?.accuracyDeclarationName ?? '',
  });

  const [sec, setSec] = useState<ListingSectionData>(existingApplication?.sectionDataJson ?? {});

  // Sub-entity draft inputs
  const [teams, setTeams] = useState<ListingTeamMemberRecord[]>(existingTeams);
  const [newTeam, setNewTeam] = useState({ fullName: '', roleTitle: '', country: '', experienceSummary: '' });
  const [ubos, setUbos] = useState<ListingBeneficialOwnerRecord[]>(existingUbos);
  const [newUbo, setNewUbo] = useState({
    ownerName: '',
    ownershipPercentage: '25',
    nationality: '',
    residenceCountry: '',
    isPoliticallyExposed: false,
  });
  const [jurisdictions, setJurisdictions] = useState<ListingJurisdictionRecord[]>(existingJurisdictions);
  const [newJur, setNewJur] = useState<{
    jurisdictionCode: string;
    jurisdictionName: string;
    declarationType: 'OPERATING' | 'TARGET_MARKET' | 'RESTRICTED';
    regulatoryStatus: string;
  }>({
    jurisdictionCode: '',
    jurisdictionName: '',
    declarationType: 'OPERATING',
    regulatoryStatus: '',
  });
  const [docs, setDocs] = useState(existingDocs);
  const [docUploadRole, setDocUploadRole] = useState('LISTING_WHITEPAPER');
  const [uploadingDoc, setUploadingDoc] = useState(false);

  useEffect(() => {
    setTeams(existingTeams);
    setUbos(existingUbos);
    setJurisdictions(existingJurisdictions);
    setDocs(existingDocs);
  }, [existingTeams, existingUbos, existingJurisdictions, existingDocs]);

  async function ensureDraftExists(): Promise<string> {
    if (appId) {
      const res = await authFetch(`/api/v1/listings/applications/${appId}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...core, sectionDataJson: sec }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload?.error?.message ?? 'Failed to save draft changes.');
      }
      return appId;
    }

    if (!core.projectName.trim() || !core.assetSymbol.trim()) {
      throw new Error(
        isAr
          ? 'يرجى إدخال اسم المشروع ورمز الأصل أولاً لحفظ المسودة.'
          : 'Project Name and Asset Symbol are required before saving a draft.',
      );
    }

    const res = await authFetch('/api/v1/listings/applications', {
      method: 'POST',
      body: JSON.stringify({ ...core, sectionDataJson: sec, submitImmediately: false }),
    });
    const payload = await res.json();
    if (!res.ok || !payload.ok) {
      throw new Error(payload?.error?.message ?? 'Failed to initialize listing draft.');
    }
    const createdId = payload.data.application.id as string;
    setAppId(createdId);
    return createdId;
  }

  async function handleSaveDraft() {
    setSaving(true);
    setFeedback(null);
    try {
      const id = await ensureDraftExists();
      setFeedback({
        message: isAr ? 'تم حفظ المسودة في قاعدة بيانات PostgreSQL بنجاح.' : 'Draft saved securely to PostgreSQL.',
      });
      await onSavedOrSubmitted(id);
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    } finally {
      setSaving(false);
    }
  }

  async function handleVerifyCertificate() {
    setCheckingCert(true);
    setCertResult(null);
    try {
      const res = await fetch('/api/v1/listings/check-eligibility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          externalCertNumber: core.externalCertNumber.trim() || undefined,
          assetSymbol: core.assetSymbol.trim().toUpperCase() || undefined,
          blockchainNetwork: core.blockchainNetwork.trim() || undefined,
          contractAddress: core.contractAddress.trim() || undefined,
        }),
      });
      const payload = await res.json();
      if (res.ok && payload.ok) {
        setCertResult(payload.data);
        if (payload.data.certificate) {
          setCore((prev) => ({
            ...prev,
            halalCertificateId: payload.data.certificate.id,
            externalCertNumber: payload.data.certificate.externalCertNumber,
          }));
        }
      }
    } finally {
      setCheckingCert(false);
    }
  }

  async function handleAddTeamMember() {
    setFeedback(null);
    try {
      const id = await ensureDraftExists();
      const res = await authFetch(`/api/v1/listings/applications/${id}/team-members`, {
        method: 'POST',
        body: JSON.stringify(newTeam),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Failed to add team member');
      setTeams((prev) => [...prev, payload.data.teamMember]);
      setNewTeam({ fullName: '', roleTitle: '', country: '', experienceSummary: '' });
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleAddUbo() {
    setFeedback(null);
    try {
      const id = await ensureDraftExists();
      const res = await authFetch(`/api/v1/listings/applications/${id}/beneficial-owners`, {
        method: 'POST',
        body: JSON.stringify({
          ...newUbo,
          ownershipPercentage: Number(newUbo.ownershipPercentage),
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Failed to add beneficial owner');
      setUbos((prev) => [...prev, payload.data.beneficialOwner]);
      setNewUbo({ ownerName: '', ownershipPercentage: '25', nationality: '', residenceCountry: '', isPoliticallyExposed: false });
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleAddJurisdiction() {
    setFeedback(null);
    try {
      const id = await ensureDraftExists();
      const res = await authFetch(`/api/v1/listings/applications/${id}/jurisdictions`, {
        method: 'POST',
        body: JSON.stringify(newJur),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload?.error?.message ?? 'Failed to add jurisdiction');
      setJurisdictions((prev) => [...prev, payload.data.jurisdiction]);
      setNewJur({ jurisdictionCode: '', jurisdictionName: '', declarationType: 'OPERATING', regulatoryStatus: '' });
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    }
  }

  async function handleFileUpload(file: File | null) {
    if (!file) return;
    setUploadingDoc(true);
    setFeedback(null);
    try {
      const id = await ensureDraftExists();
      const sha256Digest = await computeSha256Hex(file);
      const intentRes = await authFetch('/api/v1/documents/upload-intent', {
        method: 'POST',
        body: JSON.stringify({
          domainCategory: docUploadRole,
          originalFileName: file.name,
          mimeType: file.type || 'application/pdf',
          fileSizeBytes: file.size,
          sha256Digest,
        }),
      });
      const intentPayload = await intentRes.json();
      if (!intentRes.ok || !intentPayload.ok) {
        throw new Error(intentPayload?.error?.message ?? 'Failed to register private document metadata');
      }

      const docMetaId = intentPayload.data.document.id as string;
      const attachRes = await authFetch(`/api/v1/listings/applications/${id}/documents`, {
        method: 'POST',
        body: JSON.stringify({
          documentMetadataId: docMetaId,
          sectionKey: PHASE4_13_SECTIONS[activeSection - 1]?.key ?? 'supporting_documentation',
          documentRole: docUploadRole,
        }),
      });
      const attachPayload = await attachRes.json();
      if (!attachRes.ok || !attachPayload.ok) {
        throw new Error(attachPayload?.error?.message ?? 'Failed to link document to application');
      }

      setDocs((prev) => [
        ...prev,
        {
          id: attachPayload.data.document.id,
          originalFileName: file.name,
          sectionKey: docUploadRole,
          sha256Digest,
        },
      ]);
      setFeedback({
        message: isAr
          ? `تم تسجيل البصمة الرقمية للمستند الخاص (${file.name}) وربطه بالطلب.`
          : `Private document metadata registered (${file.name}, SHA-256 ${sha256Digest.slice(0, 12)}…) and attached.`,
      });
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    } finally {
      setUploadingDoc(false);
    }
  }

  async function handleSubmitFinal() {
    setSubmitting(true);
    setFeedback(null);
    try {
      const id = await ensureDraftExists();
      const res = await authFetch(`/api/v1/listings/applications/${id}/submit`, {
        method: 'POST',
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        const missingFields = Array.isArray(payload?.error?.details?.missingFields)
          ? (payload.error.details.missingFields as string[])
          : undefined;
        setFeedback({
          message: payload?.error?.message ?? 'Submission blocked by server-side validation.',
          isError: true,
          missing: missingFields,
        });
        return;
      }

      setFeedback({
        message: isAr
          ? 'تم تقديم الطلب رسمياً واجتياز بوابة شهادة الحلال. الطلب الآن قيد الفحص الأولي.'
          : 'Listing application formally submitted and verified against the Phase 3 Halal Certificate Registry.',
      });
      await onSavedOrSubmitted(id);
    } catch (err) {
      setFeedback({ message: (err as Error).message, isError: true });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#102B46] border border-slate-300 bg-white hover:border-[#102B46] rounded-md"
          >
            <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
            <span>{isAr ? 'العودة للطلبات' : 'Back to Dashboard'}</span>
          </button>
          <div>
            <h2 className="text-lg font-bold text-[#102B46]">
              {appId
                ? `${isAr ? 'تحرير طلب الإدراج' : 'Edit Listing Application'} (${core.assetSymbol || 'DRAFT'})`
                : isAr
                  ? 'طلب إدراج مشروع جديد (13 قسماً)'
                  : 'New Project Listing Application (13 Sections)'}
            </h2>
            <p className="text-xs text-slate-500">
              {isAr
                ? 'تُحفظ المسودات في PostgreSQL وتُقفل الحقول تلقائياً بعد التقديم الرسمي.'
                : 'Drafts persist to PostgreSQL. Formal submission locks fields and validates Phase 3 Halal certification.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveDraft}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#102B46] bg-white border border-slate-300 hover:border-[#102B46] rounded-md disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? '...' : isAr ? 'حفظ المسودة' : 'Save Draft'}</span>
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmitFinal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#168B74] hover:bg-[#12735f] rounded-md disabled:opacity-50"
          >
            {submitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>{isAr ? 'التقديم الرسمي النهائي' : 'Submit Formally'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-lg border text-xs space-y-2 ${
            feedback.isError
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-start gap-2 font-semibold">
            {feedback.isError ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            )}
            <span>{feedback.message}</span>
          </div>
          {feedback.missing && feedback.missing.length > 0 && (
            <div className="ps-6 font-mono-tabular text-[11px]">
              Missing: {feedback.missing.join(', ')}
            </div>
          )}
        </div>
      )}

      {/* 13-Section Navigation Sidebar + Active Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-4 border border-slate-200 rounded-lg bg-white divide-y divide-slate-100">
          {PHASE4_13_SECTIONS.map((s) => {
            const isActive = activeSection === s.num;
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => setActiveSection(s.num)}
                className={`w-full text-start px-4 py-2.5 text-xs flex items-center justify-between transition-colors ${
                  isActive
                    ? 'bg-[#102B46] text-white font-semibold'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>{isAr ? s.ar : s.en}</span>
                <span className="font-mono-tabular text-[11px] opacity-80">{s.num}/13</span>
              </button>
            );
          })}
        </aside>

        <div className="lg:col-span-8 p-6 rounded-lg border border-slate-200 bg-white space-y-5 text-xs">
          <div className="border-b border-slate-100 pb-3 flex items-center justify-between">
            <h3 className="text-base font-bold text-[#102B46]">
              {isAr ? PHASE4_13_SECTIONS[activeSection - 1].ar : PHASE4_13_SECTIONS[activeSection - 1].en}
            </h3>
            <div className="flex gap-2">
              {activeSection > 1 && (
                <button
                  type="button"
                  onClick={() => setActiveSection((v) => v - 1)}
                  className="px-2.5 py-1 border border-slate-300 rounded text-[#102B46]"
                >
                  {isAr ? 'السابق' : 'Prev'}
                </button>
              )}
              {activeSection < 13 && (
                <button
                  type="button"
                  onClick={() => setActiveSection((v) => v + 1)}
                  className="px-2.5 py-1 bg-[#102B46] text-white rounded"
                >
                  {isAr ? 'التالي' : 'Next'}
                </button>
              )}
            </div>
          </div>

          {activeSection === 1 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'اسم المشروع*' : 'Project Name*'}
                </label>
                <input
                  value={core.projectName}
                  onChange={(e) => setCore({ ...core, projectName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'الموقع الإلكتروني الرسمي*' : 'Official Website URL*'}
                </label>
                <input
                  type="url"
                  placeholder="https://example.org"
                  value={core.projectWebsite}
                  onChange={(e) => setCore({ ...core, projectWebsite: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  dir="ltr"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'ملخص المشروع واستخداماته (20 حرفاً على الأقل)*' : 'Project Summary & Purpose (>= 20 chars)*'}
                </label>
                <textarea
                  rows={4}
                  value={core.projectSummary}
                  onChange={(e) => setCore({ ...core, projectSummary: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>
          )}

          {activeSection === 2 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'الاسم القانوني للشركة*' : 'Legal Entity Name*'}
                </label>
                <input
                  value={sec.legalEntityName ?? ''}
                  onChange={(e) => setSec({ ...sec, legalEntityName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'رقم السجل التجاري*' : 'Registration Number*'}
                </label>
                <input
                  value={sec.registrationNumber ?? ''}
                  onChange={(e) => setSec({ ...sec, registrationNumber: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono-tabular"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'دولة التأسيس*' : 'Country of Incorporation*'}
                </label>
                <input
                  value={sec.countryOfIncorporation ?? ''}
                  onChange={(e) => setSec({ ...sec, countryOfIncorporation: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'البريد الإلكتروني لجهة الاتصال*' : 'Primary Contact Email*'}
                </label>
                <input
                  type="email"
                  value={sec.primaryContactEmail ?? ''}
                  onChange={(e) => setSec({ ...sec, primaryContactEmail: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  dir="ltr"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'العنوان المسجل' : 'Registered Address'}
                </label>
                <input
                  value={sec.registeredAddress ?? ''}
                  onChange={(e) => setSec({ ...sec, registeredAddress: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>
          )}

          {activeSection === 3 && (
            <div className="space-y-5">
              <div className="space-y-2">
                <label className="block font-semibold text-[#102B46]">
                  {isAr ? 'ملخص هيكل الإدارة والحوكمة' : 'Governance & Management Structure Summary'}
                </label>
                <textarea
                  rows={2}
                  value={sec.governanceStructureSummary ?? ''}
                  onChange={(e) => setSec({ ...sec, governanceStructureSummary: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>

              {/* Team Members */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                <div className="font-semibold text-[#102B46]">
                  {isAr ? `أعضاء الفريق والقيادة (${teams.length})` : `Key Team & Management (${teams.length})`}
                </div>
                {teams.map((tm) => (
                  <div key={tm.id} className="text-xs text-slate-700 flex justify-between border-b border-slate-200 pb-1">
                    <span>
                      <strong>{tm.fullName}</strong> — {tm.roleTitle}
                    </span>
                    <span className="text-slate-500">{tm.country}</span>
                  </div>
                ))}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    placeholder={isAr ? 'الاسم الكامل' : 'Full Name'}
                    value={newTeam.fullName}
                    onChange={(e) => setNewTeam({ ...newTeam, fullName: e.target.value })}
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded"
                  />
                  <input
                    placeholder={isAr ? 'المنصب' : 'Role / Title'}
                    value={newTeam.roleTitle}
                    onChange={(e) => setNewTeam({ ...newTeam, roleTitle: e.target.value })}
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded"
                  />
                  <button
                    type="button"
                    onClick={handleAddTeamMember}
                    className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-[#102B46] text-white rounded font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إضافة عضو' : 'Add Member'}</span>
                  </button>
                </div>
              </div>

              {/* Beneficial Owners */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                <div className="font-semibold text-[#102B46]">
                  {isAr ? `الملاك المستفيدون النهائيون (${ubos.length})` : `Beneficial Owners / UBOs (${ubos.length})`}
                </div>
                {ubos.map((u) => (
                  <div key={u.id} className="text-xs text-slate-700 flex justify-between border-b border-slate-200 pb-1">
                    <span>
                      <strong>{u.ownerName}</strong> ({u.nationality})
                    </span>
                    <span className="font-mono-tabular font-semibold">{u.ownershipPercentage}%</span>
                  </div>
                ))}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    placeholder={isAr ? 'اسم المالك المستفيد' : 'Owner Name'}
                    value={newUbo.ownerName}
                    onChange={(e) => setNewUbo({ ...newUbo, ownerName: e.target.value })}
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded"
                  />
                  <input
                    type="number"
                    min="1"
                    max="100"
                    placeholder="%"
                    value={newUbo.ownershipPercentage}
                    onChange={(e) => setNewUbo({ ...newUbo, ownershipPercentage: e.target.value })}
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded font-mono-tabular"
                  />
                  <input
                    placeholder={isAr ? 'الجنسية' : 'Nationality'}
                    value={newUbo.nationality}
                    onChange={(e) => setNewUbo({ ...newUbo, nationality: e.target.value })}
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded"
                  />
                  <button
                    type="button"
                    onClick={handleAddUbo}
                    className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-[#102B46] text-white rounded font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إضافة مالك' : 'Add UBO'}</span>
                  </button>
                </div>
                <label className="inline-flex items-center gap-2 text-slate-700 pt-1">
                  <input
                    type="checkbox"
                    checked={Boolean(sec.uboAttestationConfirmed)}
                    onChange={(e) => setSec({ ...sec, uboAttestationConfirmed: e.target.checked })}
                  />
                  <span>
                    {isAr
                      ? 'أؤكد الإفصاح الكامل عن جميع الملاك المستفيدين (أو عدم وجود مالك بنسبة ≥ 25%).'
                      : 'I confirm full beneficial ownership disclosure (or attest no individual exceeds 25% threshold).'}
                  </span>
                </label>
              </div>
            </div>
          )}

          {activeSection === 4 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'اسم الرمز*' : 'Token Name*'}
                </label>
                <input
                  value={core.tokenName}
                  onChange={(e) => setCore({ ...core, tokenName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'رمز التداول (Ticker)*' : 'Asset Symbol*'}
                </label>
                <input
                  value={core.assetSymbol}
                  onChange={(e) => setCore({ ...core, assetSymbol: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md uppercase font-mono-tabular"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'الوظيفة الاقتصادية والاستخدام الفوري للرمز*' : 'Token Utility & Economic Function*'}
                </label>
                <textarea
                  rows={3}
                  value={sec.tokenUtility ?? ''}
                  onChange={(e) => setSec({ ...sec, tokenUtility: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <label className="sm:col-span-2 inline-flex items-center gap-2 font-medium text-[#102B46]">
                <input
                  type="checkbox"
                  checked={Boolean(sec.spotOnlyConfirmation)}
                  onChange={(e) => setSec({ ...sec, spotOnlyConfirmation: e.target.checked })}
                />
                <span>
                  {isAr
                    ? 'أؤكد أن الأصل مؤهل للتداول الفوري فقط (Spot-Only) دون رافعة أو مشتقات أو فوائد ربوية.*'
                    : 'Confirm asset is strictly eligible for Spot-Only scope (no leverage, derivatives, or interest-bearing yield).*'}
                </span>
              </label>
            </div>
          )}

          {activeSection === 5 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'شبكة البلوكشين*' : 'Blockchain Network*'}
                </label>
                <input
                  value={core.blockchainNetwork}
                  onChange={(e) => setCore({ ...core, blockchainNetwork: e.target.value, networkStandard: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'عنوان العقد الذكي (أو Native)*' : 'Contract Address (or Native)*'}
                </label>
                <input
                  value={core.contractAddress}
                  onChange={(e) => setCore({ ...core, contractAddress: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono-tabular"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'رابط مستكشف البلوكشين' : 'Block Explorer URL'}
                </label>
                <input
                  value={sec.explorerUrl ?? ''}
                  onChange={(e) => setSec({ ...sec, explorerUrl: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'مستودع الكود المصدري' : 'Source Code Repository'}
                </label>
                <input
                  value={sec.sourceCodeRepoUrl ?? ''}
                  onChange={(e) => setSec({ ...sec, sourceCodeRepoUrl: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  dir="ltr"
                />
              </div>
            </div>
          )}

          {activeSection === 6 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'إجمالي العرض (Total Supply)*' : 'Total Supply*'}
                </label>
                <input
                  value={core.totalSupply}
                  onChange={(e) => setCore({ ...core, totalSupply: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono-tabular"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'العرض المتداول (Circulating Supply)*' : 'Circulating Supply*'}
                </label>
                <input
                  value={core.circulatingSupply}
                  onChange={(e) => setCore({ ...core, circulatingSupply: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono-tabular"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'ملخص جداول الاستحقاق والتحرير وتخصيصات المؤسسين*' : 'Vesting, Unlock Schedule & Insider Allocations*'}
                </label>
                <textarea
                  rows={3}
                  value={sec.vestingScheduleSummary ?? ''}
                  onChange={(e) => setSec({ ...sec, vestingScheduleSummary: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>
          )}

          {activeSection === 7 && (
            <div className="space-y-4">
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'معيار العقد الذكي*' : 'Contract Standard*'}
                </label>
                <input
                  placeholder="ERC-20 / SPL / Native"
                  value={sec.contractStandard ?? ''}
                  onChange={(e) => setSec({ ...sec, contractStandard: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'نموذج الترقية وصلاحيات الإدارة*' : 'Upgradeability & Admin Privileges Model*'}
                </label>
                <textarea
                  rows={2}
                  value={sec.upgradeabilityModel ?? ''}
                  onChange={(e) => setSec({ ...sec, upgradeabilityModel: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'ضوابط السك والحرق والتجميد والإيقاف المؤقت*' : 'Mint / Burn / Freeze / Pause Controls*'}
                </label>
                <textarea
                  rows={2}
                  value={sec.mintBurnFreezePauseControls ?? ''}
                  onChange={(e) => setSec({ ...sec, mintBurnFreezePauseControls: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'الاعتماديات التقنية والقيود المعروفة' : 'Technical Dependencies & Known Limitations'}
                </label>
                <textarea
                  rows={2}
                  value={sec.technicalDependencies ?? ''}
                  onChange={(e) => setSec({ ...sec, technicalDependencies: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>
          )}

          {activeSection === 8 && (
            <div className="space-y-4">
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'حالة التدقيق الأمني المصرح بها*' : 'Declared Smart Contract Audit Status*'}
                </label>
                <select
                  value={sec.auditStatusDeclared ?? ''}
                  onChange={(e) =>
                    setSec({
                      ...sec,
                      auditStatusDeclared: (e.target.value || undefined) as ListingSectionData['auditStatusDeclared'],
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
                >
                  <option value="">{isAr ? 'اختر حالة التدقيق...' : 'Select audit status...'}</option>
                  <option value="AUDITED">{isAr ? 'مدقق أمنياً (مستندات مرفقة)' : 'Audited (Evidence Attached)'}</option>
                  <option value="IN_PROGRESS">{isAr ? 'التدقيق قيد التنفيذ' : 'Audit In Progress'}</option>
                  <option value="NO_AUDIT_PERFORMED">{isAr ? 'لم يتم إجراء تدقيق مستقل' : 'No Independent Audit Performed'}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'بنية إدارة المفاتيح والتحكم في التوقيع المتعدد*' : 'Key Management & Multi-Sig Architecture*'}
                </label>
                <textarea
                  rows={3}
                  value={sec.keyManagementArchitecture ?? ''}
                  onChange={(e) => setSec({ ...sec, keyManagementArchitecture: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'سجل الحوادث الأمنية وخطة استمرارية الأعمال' : 'Incident History & Business Continuity Plan'}
                </label>
                <textarea
                  rows={2}
                  value={sec.incidentHistorySummary ?? ''}
                  onChange={(e) => setSec({ ...sec, incidentHistorySummary: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>
          )}

          {activeSection === 9 && (
            <div className="space-y-4">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                <div className="font-semibold text-[#102B46]">
                  {isAr ? `إفصاحات الاختصاصات القضائية (${jurisdictions.length})` : `Jurisdiction Declarations (${jurisdictions.length})`}
                </div>
                {jurisdictions.map((j) => (
                  <div key={j.id} className="text-xs flex justify-between border-b border-slate-200 pb-1">
                    <span>
                      <strong>{j.jurisdictionCode}</strong> — {j.jurisdictionName} ({j.declarationType})
                    </span>
                    <span className="text-slate-500">{j.regulatoryStatus}</span>
                  </div>
                ))}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    placeholder="US / AE / SG"
                    value={newJur.jurisdictionCode}
                    onChange={(e) => setNewJur({ ...newJur, jurisdictionCode: e.target.value.toUpperCase() })}
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded font-mono-tabular"
                  />
                  <input
                    placeholder={isAr ? 'الدولة / الاختصاص' : 'Jurisdiction Name'}
                    value={newJur.jurisdictionName}
                    onChange={(e) => setNewJur({ ...newJur, jurisdictionName: e.target.value })}
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded"
                  />
                  <select
                    value={newJur.declarationType}
                    onChange={(e) =>
                      setNewJur({ ...newJur, declarationType: e.target.value as 'OPERATING' | 'TARGET_MARKET' | 'RESTRICTED' })
                    }
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded"
                  >
                    <option value="OPERATING">OPERATING</option>
                    <option value="TARGET_MARKET">TARGET_MARKET</option>
                    <option value="RESTRICTED">RESTRICTED</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddJurisdiction}
                    className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-[#102B46] text-white rounded font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إضافة اختصاص' : 'Add'}</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'التصريحات التنظيمية والتراخيص المطالب بها*' : 'Regulatory Authorizations & Licensing Disclosures*'}
                </label>
                <textarea
                  rows={2}
                  value={sec.regulatoryAuthorizationsClaimed ?? ''}
                  onChange={(e) => setSec({ ...sec, regulatoryAuthorizationsClaimed: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'إجراءات فحص العقوبات والأطراف المحظورة*' : 'Sanctions & Restricted-Party Screening Procedures*'}
                </label>
                <textarea
                  rows={2}
                  value={sec.sanctionsScreeningProcedures ?? ''}
                  onChange={(e) => setSec({ ...sec, sanctionsScreeningProcedures: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>
          )}

          {activeSection === 10 && (
            <div className="space-y-4">
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'أماكن التداول الحالية وإفصاحات السيولة*' : 'Existing Trading Venues & Liquidity Disclosures*'}
                </label>
                <textarea
                  rows={3}
                  value={sec.existingTradingVenues ?? ''}
                  onChange={(e) => setSec({ ...sec, existingTradingVenues: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'ملاحظات تركز المحافظ وصنّاع السوق*' : 'Holder Concentration & Market-Maker Arrangements*'}
                </label>
                <textarea
                  rows={3}
                  value={sec.holderConcentrationNotes ?? ''}
                  onChange={(e) => setSec({ ...sec, holderConcentrationNotes: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>
          )}

          {activeSection === 11 && (
            <div className="space-y-4">
              <div className="p-3 rounded bg-slate-50 border border-slate-200 text-slate-700">
                {isAr
                  ? 'يجب أن ترتبط الشهادة بسجل المرحلة الثالثة وأن تكون VERIFIED وسارية ونشطة ومطابقة للرمز والشبكة وعنوان العقد.'
                  : 'Certificate must exist in the Phase 3 Halal Certificate Registry with status VERIFIED, active validity, and exact asset/network/contract match.'}
              </div>
              <div className="flex gap-2">
                <input
                  placeholder="HCP-2026-BTC-0001"
                  value={core.externalCertNumber}
                  onChange={(e) => setCore({ ...core, externalCertNumber: e.target.value })}
                  className="flex-1 px-3 py-2 border border-slate-300 rounded-md font-mono-tabular"
                  dir="ltr"
                />
                <button
                  type="button"
                  disabled={checkingCert || !core.externalCertNumber.trim()}
                  onClick={handleVerifyCertificate}
                  className="px-4 py-2 font-semibold bg-[#102B46] text-white rounded-md disabled:opacity-50"
                >
                  {checkingCert ? '...' : isAr ? 'التحقق من السجل' : 'Verify Phase 3 Registry'}
                </button>
              </div>
              {certResult && (
                <div
                  className={`p-3 rounded border space-y-1 ${
                    certResult.eligible
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    {certResult.eligible ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-600" />
                    )}
                    <span>
                      {certResult.eligible
                        ? isAr
                          ? 'الشهادة مؤهلة ومطابقة للأصل'
                          : 'Certificate Eligible & Matched'
                        : isAr
                          ? 'الشهادة غير مؤهلة'
                          : 'Certificate Ineligible'}
                    </span>
                  </div>
                  {certResult.disqualificationReason && <p className="ps-6">{certResult.disqualificationReason}</p>}
                </div>
              )}
            </div>
          )}

          {activeSection === 12 && (
            <div className="space-y-4">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                <div className="font-semibold text-[#102B46]">
                  {isAr ? `تسجيل وثيقة خاصة (PDF / PNG / JPEG ≤ 10MB)` : 'Attach Private Document Metadata (PDF / PNG / JPEG ≤ 10MB)'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={docUploadRole}
                    onChange={(e) => setDocUploadRole(e.target.value)}
                    className="px-3 py-2 bg-white border border-slate-300 rounded-md"
                  >
                    <option value="LISTING_WHITEPAPER">Whitepaper / Technical Spec</option>
                    <option value="LISTING_CORPORATE">Corporate Registration & UBO</option>
                    <option value="LISTING_LEGAL">Legal Opinion & Licenses</option>
                    <option value="LISTING_SECURITY_AUDIT">Security Audit Report</option>
                    <option value="LISTING_LIQUIDITY">Liquidity & Tokenomics</option>
                  </select>
                  <label className="inline-flex items-center justify-center gap-2 px-3 py-2 bg-[#102B46] text-white rounded-md cursor-pointer font-semibold">
                    <FileUp className="w-4 h-4" />
                    <span>{uploadingDoc ? '...' : isAr ? 'اختيار ملف وحساب SHA-256' : 'Select File & Hash SHA-256'}</span>
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg"
                      disabled={uploadingDoc}
                      onChange={(e) => handleFileUpload(e.target.files?.[0] ?? null)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
              {docs.length > 0 && (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                  {docs.map((d) => (
                    <div key={d.id} className="p-3 flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#102B46]">{d.originalFileName}</span>
                      <span className="font-mono-tabular text-slate-500" dir="ltr">
                        {d.sha256Digest.slice(0, 16)}…
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'ملاحظات المستندات الداعمة' : 'Supporting Documentation Notes'}
                </label>
                <textarea
                  rows={2}
                  value={sec.documentationNotes ?? ''}
                  onChange={(e) => setSec({ ...sec, documentationNotes: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>
          )}

          {activeSection === 13 && (
            <div className="space-y-4">
              <div className="p-4 rounded-md bg-slate-50 border border-slate-200 space-y-2 text-slate-700">
                <div className="flex items-center gap-2 font-bold text-[#102B46]">
                  <ShieldCheck className="w-4 h-4 text-[#168B74]" />
                  <span>{isAr ? 'الإقرارات الإلزامية قبل التقديم' : 'Mandatory Institutional Declarations'}</span>
                </div>
                <p>
                  {isAr
                    ? 'لن تُقبل الطلبات غير المكتملة. التقديم لا يضمن الإدراج، والمنصة تعمل بالوضع التجريبي DEMO_ONLY فقط.'
                    : 'Incomplete applications are rejected server-side. Submission does not guarantee approval, and platform operates strictly in DEMO_ONLY mode.'}
                </p>
              </div>
              <div>
                <label className="block font-semibold text-[#102B46] mb-1">
                  {isAr ? 'الاسم الكامل للمفوض بالتوقيع*' : 'Authorized Signatory Full Name*'}
                </label>
                <input
                  value={core.accuracyDeclarationName}
                  onChange={(e) => setCore({ ...core, accuracyDeclarationName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <label className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={core.accuracyDeclared}
                  onChange={(e) => setCore({ ...core, accuracyDeclared: e.target.checked })}
                  className="mt-0.5"
                />
                <span>
                  {isAr
                    ? 'أقر بصحة ودقة واكتمال جميع المعلومات والوثائق المقدمة عبر الأقسام الـ 13.'
                    : 'I declare that all submitted information, disclosures, and documents across all 13 sections are accurate and complete.'}
                </span>
              </label>
              <label className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={Boolean(sec.nonGuaranteeAcknowledged)}
                  onChange={(e) => setSec({ ...sec, nonGuaranteeAcknowledged: e.target.checked })}
                  className="mt-0.5"
                />
                <span>
                  {isAr
                    ? 'أقر بأن شهادة الحلال أو تقديم الطلب لا يضمن الإدراج أو الموافقة أو السيولة.'
                    : 'I acknowledge that neither Halal certification nor application submission guarantees approval, listing, or liquidity.'}
                </span>
              </label>
              <label className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={Boolean(sec.demoModeAcknowledged)}
                  onChange={(e) => setSec({ ...sec, demoModeAcknowledged: e.target.checked })}
                  className="mt-0.5"
                />
                <span>
                  {isAr
                    ? 'أقر بأن المنصة تعمل بالوضع التجريبي DEMO_ONLY دون تداول حي أو حفظ للأصول.'
                    : 'I acknowledge that Halal Exchange operates strictly in DEMO_ONLY mode with no live trading or custody.'}
                </span>
              </label>
              <label className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={Boolean(sec.spotOnlyPolicyAcknowledged)}
                  onChange={(e) => setSec({ ...sec, spotOnlyPolicyAcknowledged: e.target.checked })}
                  className="mt-0.5"
                />
                <span>
                  {isAr
                    ? 'أقر بالالتزام الصارم بسياسة التداول الفوري فقط (Spot-Only) وحظر المشتقات والربا.'
                    : 'I acknowledge strict compliance with the Spot-Only policy prohibiting margin, leverage, derivatives, and interest.'}
                </span>
              </label>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
