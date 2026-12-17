import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Filter,
  Info,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { authFetch } from '../../lib/firebase.ts';
import { TRANSLATIONS } from '../../shared/i18n/translations.ts';
import type {
  AuthenticatedSessionContext,
  CertificateLifecycleAction,
  CertificateListingEligibilityResult,
  CertificateRegistryStats,
  CertificateStatus,
  HalalCertificateRecord,
  LocaleCode,
} from '../../shared/types/domain.ts';

interface CertificateRegistryViewProps {
  locale: LocaleCode;
  authSession: AuthenticatedSessionContext | null;
  initialCertId?: string | null;
}

interface GeminiAdvisoryState {
  loading: boolean;
  data: {
    summary: string;
    consistencyFindings: string[];
    missingFields: string[];
    riskObservations: string[];
    disclaimer: string;
  } | null;
  error: string | null;
}

export function CertificateRegistryView({ locale, authSession, initialCertId }: CertificateRegistryViewProps) {
  const t = TRANSLATIONS[locale];
  const dict = t.certRegistryV3;
  const isAr = locale === 'ar';

  // Navigation tab for view mode
  const [activeTab, setActiveTab] = useState<'registry' | 'queue' | 'checker'>('registry');

  // Search and filter states
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [networkFilter, setNetworkFilter] = useState('');

  // Data states
  const [items, setItems] = useState<HalalCertificateRecord[]>([]);
  const [stats, setStats] = useState<CertificateRegistryStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{ message: string; isError?: boolean } | null>(null);

  // Modals & drawers
  const [selectedCert, setSelectedCert] = useState<HalalCertificateRecord | null>(null);
  const [historyItems, setHistoryItems] = useState<Array<{
    id: string;
    newStatus: string;
    previousStatus: string | null;
    actionName: string;
    reason: string;
    changedAt: string;
  }>>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Lifecycle action modal
  const [lifecycleModal, setLifecycleModal] = useState<{
    cert: HalalCertificateRecord;
    action: CertificateLifecycleAction;
  } | null>(null);
  const [lifecycleReason, setLifecycleReason] = useState('');
  const [lifecycleNotes, setLifecycleNotes] = useState('');
  const [lifecycleConditions, setLifecycleConditions] = useState('');
  const [lifecycleSubmitting, setLifecycleSubmitting] = useState(false);

  // Gemini advisory assist
  const [geminiState, setGeminiState] = useState<GeminiAdvisoryState>({
    loading: false,
    data: null,
    error: null,
  });

  // New certificate registration modal
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [registerForm, setRegisterForm] = useState({
    externalCertNumber: '',
    certificateTitle: '',
    certificateVersion: 1,
    methodologyVersion: '1.0',
    projectName: '',
    projectWebsite: '',
    projectDescription: '',
    countryOfIncorporation: '',
    contactInfo: '',
    assetSymbol: '',
    assetNameEn: '',
    assetNameAr: '',
    blockchainNetwork: 'Ethereum',
    contractAddress: '',
    tokenType: 'TOKEN',
    decimals: 18,
    shariaStandardRef: 'AAOIFI Sharia Standard No. 59 (Sale of Debt & Digital Assets)',
    conditionsRestrictions: '',
    documentSha256Digest: '',
    issuedAt: new Date().toISOString().slice(0, 10),
    validUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  });
  const [registerSubmitting, setRegisterSubmitting] = useState(false);

  // Interactive eligibility checker widget
  const [checkerInput, setCheckerInput] = useState({
    certNumber: '',
    symbol: '',
    network: 'Ethereum',
    contractAddress: '',
  });
  const [checkerLoading, setCheckerLoading] = useState(false);
  const [checkerResult, setCheckerResult] = useState<CertificateListingEligibilityResult | null>(null);

  // Permissions & Staff Role checks
  const isStaff =
    authSession?.roles.some((r) =>
      [
        'PLATFORM_OWNER',
        'SUPER_ADMINISTRATOR',
        'COMPLIANCE_OFFICER',
        'SHARIA_GOVERNANCE_REVIEWER',
        'LISTING_COMMITTEE_MEMBER',
      ].includes(r),
    ) ?? false;

  const canRegister = authSession?.permissions.includes('certificate:register') ?? false;
  const canVerifyHuman = authSession?.permissions.includes('certificate:verify_human') ?? false;
  const canSuspend = (authSession?.permissions.includes('certificate:suspend') || authSession?.permissions.includes('certificate:admin')) ?? false;
  const canWithdraw = (authSession?.permissions.includes('certificate:withdraw') || authSession?.permissions.includes('certificate:admin')) ?? false;
  const canReview = authSession?.permissions.includes('certificate:review') ?? false;

  // Load certificates from API
  async function loadCertificates(signal?: AbortSignal) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (networkFilter) params.set('network', networkFilter);

      const url = `/api/v1/certificates?${params.toString()}`;
      const res = authSession ? await authFetch(url, { signal }) : await fetch(url, { signal });
      const payload = await res.json();

      if (!res.ok || !payload.ok) {
        throw new Error(payload?.error?.message ?? 'Failed to load certificate registry');
      }

      setItems(payload.data.items ?? []);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError((err as Error).message);
      }
    } finally {
      setLoading(false);
    }
  }

  // Load registry statistics
  async function loadStats() {
    if (!isStaff) return;
    try {
      const res = await authFetch('/api/v1/admin/certificates/stats');
      const payload = await res.json();
      if (res.ok && payload.ok) {
        setStats(payload.data);
      }
    } catch (err) {
      console.error('Failed to load certificate stats:', err);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      loadCertificates(controller.signal);
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, statusFilter, networkFilter, authSession]);

  useEffect(() => {
    if (isStaff) {
      loadStats();
    }
  }, [isStaff, authSession]);

  useEffect(() => {
    if (!initialCertId) return;
    let active = true;
    async function loadDeepLinkedCert() {
      try {
        const url = `/api/v1/certificates/${encodeURIComponent(initialCertId!)}`;
        const res = authSession ? await authFetch(url) : await fetch(url);
        const payload = await res.json();
        if (active && res.ok && payload.ok && payload.data?.certificate) {
          setSelectedCert(payload.data.certificate);
          if (authSession) {
            void loadCertHistory(payload.data.certificate.id);
          }
        }
      } catch (err) {
        console.error('Failed to load deep-linked certificate:', err);
      }
    }
    void loadDeepLinkedCert();
    return () => {
      active = false;
    };
  }, [initialCertId, authSession]);

  // Load history when a certificate is opened
  async function loadCertHistory(certId: string) {
    if (!authSession) return;
    setLoadingHistory(true);
    try {
      const res = await authFetch(`/api/v1/certificates/${certId}/history`);
      const payload = await res.json();
      if (res.ok && payload.ok) {
        setHistoryItems(payload.data.items ?? []);
      }
    } catch (err) {
      console.error('Failed to load certificate history:', err);
    } finally {
      setLoadingHistory(false);
    }
  }

  // Copy helper
  function handleCopy(text: string, key: string) {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  // Handle Certificate Registration
  async function handleRegisterSubmit(e: FormEvent) {
    e.preventDefault();
    setRegisterSubmitting(true);
    setActionFeedback(null);

    try {
      const res = await authFetch('/api/v1/certificates', {
        method: 'POST',
        body: JSON.stringify(registerForm),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload?.error?.message ?? 'Certificate registration failed');
      }

      setActionFeedback({
        message: isAr
          ? `تم تسجيل الشهادة ${payload.data.certificate.externalCertNumber} بنجاح. أُحيلت لطابور الفحص البشري المستقل.`
          : `Certificate ${payload.data.certificate.externalCertNumber} registered successfully. Queued for human verification.`,
      });
      setShowRegisterModal(false);
      await loadCertificates();
      if (isStaff) await loadStats();
    } catch (err) {
      setActionFeedback({ message: (err as Error).message, isError: true });
    } finally {
      setRegisterSubmitting(false);
    }
  }

  // Handle Lifecycle Action (Verify, Suspend, Withdraw, Review, Reject)
  async function handleLifecycleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!lifecycleModal) return;

    if (lifecycleReason.trim().length < 10) {
      setActionFeedback({
        message: isAr
          ? 'السبب والمسوغ الإلزامي يجب أن يكون 10 أحرف على الأقل.'
          : 'Detailed justification reason must be at least 10 characters.',
        isError: true,
      });
      return;
    }

    setLifecycleSubmitting(true);
    setActionFeedback(null);

    try {
      const res = await authFetch(`/api/v1/certificates/${lifecycleModal.cert.id}/lifecycle`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: lifecycleModal.action,
          reason: lifecycleReason.trim(),
          internalReviewNotes: lifecycleNotes.trim() || undefined,
          conditionsRestrictions: lifecycleConditions.trim() || undefined,
        }),
      });

      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload?.error?.message ?? 'Lifecycle action failed');
      }

      setActionFeedback({
        message: isAr
          ? `تم تنفيذ الإجراء (${lifecycleModal.action}) وتوثيقه في سجل التدقيق غير القابل للتعديل.`
          : `Lifecycle action (${lifecycleModal.action}) committed successfully and recorded in immutable audit log.`,
      });

      setLifecycleModal(null);
      setLifecycleReason('');
      setLifecycleNotes('');
      setLifecycleConditions('');

      if (selectedCert && selectedCert.id === lifecycleModal.cert.id) {
        setSelectedCert(payload.data.certificate);
        await loadCertHistory(payload.data.certificate.id);
      }

      await loadCertificates();
      if (isStaff) await loadStats();
    } catch (err) {
      setActionFeedback({ message: (err as Error).message, isError: true });
    } finally {
      setLifecycleSubmitting(false);
    }
  }

  // Run Gemini Advisory Document Review
  async function runGeminiAdvisory(cert: HalalCertificateRecord) {
    setGeminiState({ loading: true, data: null, error: null });
    try {
      const res = await authFetch(`/api/v1/certificates/${cert.id}/advisory-review`, {
        method: 'POST',
        body: JSON.stringify({ locale }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload?.error?.message ?? 'Failed to generate advisory analysis');
      }
      setGeminiState({ loading: false, data: payload.data, error: null });
    } catch (err) {
      setGeminiState({ loading: false, data: null, error: (err as Error).message });
    }
  }

  // Interactive Listing Eligibility Check
  async function handleCheckEligibility(e: FormEvent) {
    e.preventDefault();
    setCheckerLoading(true);
    setCheckerResult(null);
    try {
      const res = await fetch('/api/v1/listings/check-eligibility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          externalCertNumber: checkerInput.certNumber.trim() || undefined,
          assetSymbol: checkerInput.symbol.trim().toUpperCase() || undefined,
          blockchainNetwork: checkerInput.network.trim() || undefined,
          contractAddress: checkerInput.contractAddress.trim() || undefined,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload?.error?.message ?? 'Eligibility evaluation failed');
      }
      setCheckerResult(payload.data);
    } catch (err) {
      setCheckerResult({
        eligible: false,
        status: 'CHECK_FAILED',
        disqualificationReason: (err as Error).message,
      });
    } finally {
      setCheckerLoading(false);
    }
  }

  // Status Badge Rendering Helper
  function renderStatusBadge(status: CertificateStatus) {
    switch (status) {
      case 'VERIFIED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{dict.statusLabels[status] ?? status}</span>
          </span>
        );
      case 'PENDING_VERIFICATION':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-full bg-blue-50 text-blue-700 border border-blue-200">
            <Clock className="w-3.5 h-3.5" />
            <span>{dict.statusLabels[status] ?? status}</span>
          </span>
        );
      case 'REQUIRES_REVIEW':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-full bg-purple-50 text-purple-700 border border-purple-200">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>{dict.statusLabels[status] ?? status}</span>
          </span>
        );
      case 'SUSPENDED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-full bg-amber-50 text-amber-700 border border-amber-200">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{dict.statusLabels[status] ?? status}</span>
          </span>
        );
      case 'EXPIRED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-full bg-slate-100 text-slate-700 border border-slate-300">
            <Clock className="w-3.5 h-3.5" />
            <span>{dict.statusLabels[status] ?? status}</span>
          </span>
        );
      case 'WITHDRAWN':
      case 'REJECTED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-full bg-rose-50 text-rose-700 border border-rose-200">
            <XCircle className="w-3.5 h-3.5" />
            <span>{dict.statusLabels[status] ?? status}</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-full bg-slate-50 text-slate-600 border border-slate-200">
            <span>{status}</span>
          </span>
        );
    }
  }

  // Queue filtered items
  const queueItems = items.filter(
    (item) => item.certStatus === 'PENDING_VERIFICATION' || item.certStatus === 'REQUIRES_REVIEW',
  );

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* 1. Header Section */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-6 border-b border-slate-200">
        <div className="max-w-3xl space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 text-xs font-semibold text-[#168B74] bg-[#168B74]/10 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{isAr ? 'منصة الاعتماد الحلال · المرجع الحصري المعتمد' : 'Halal Certification Platform · Exclusive Reference'}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#102B46]">
            {dict.officialRegistryTitle}
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            {dict.officialRegistrySubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('checker')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#102B46] bg-white border border-slate-300 hover:border-slate-400 hover:bg-slate-50 rounded-md transition-colors shadow-sm"
          >
            <Shield className="w-4 h-4 text-[#168B74]" />
            <span>{dict.checkEligibilityBtn}</span>
          </button>

          {canRegister && (
            <button
              type="button"
              onClick={() => setShowRegisterModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#168B74] hover:bg-[#12735f] rounded-md transition-colors shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>{dict.registerCertBtn}</span>
            </button>
          )}
        </div>
      </div>

      {/* Action / Error Banner */}
      {actionFeedback && (
        <div
          className={`p-4 rounded-lg border flex items-center justify-between text-xs font-medium ${
            actionFeedback.isError
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {actionFeedback.isError ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{actionFeedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-slate-400 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2. Mandatory Institutional Sharia Disclaimers */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 flex items-start gap-3 text-xs text-slate-700">
          <Info className="w-4 h-4 text-[#102B46] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <span className="font-semibold text-[#102B46] block">
              {isAr ? 'فصل سلطة الاعتماد عن قرار الإدراج' : 'Separation of Certification and Listing Decision'}
            </span>
            <p className="leading-relaxed">{dict.disclaimerBanner}</p>
          </div>
        </div>

        <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 flex items-start gap-3 text-xs text-slate-700">
          <Lock className="w-4 h-4 text-[#168B74] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <span className="font-semibold text-[#102B46] block">
              {isAr ? 'إجراء التحقق البشري المستقل' : 'Human Verification & Document Integrity'}
            </span>
            <p className="leading-relaxed">{dict.verificationDisclaimer}</p>
          </div>
        </div>
      </div>

      {/* 3. Internal Statistics Bar (Staff view) */}
      {isStaff && stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          <div className="p-3 bg-white border border-slate-200 rounded-lg shadow-xs">
            <div className="text-[11px] font-medium text-slate-500 truncate">{dict.statsTotal}</div>
            <div className="text-xl font-bold text-[#102B46] mt-1">{stats.totalCount}</div>
          </div>
          <div className="p-3 bg-white border border-emerald-100 rounded-lg shadow-xs">
            <div className="text-[11px] font-medium text-emerald-700 truncate">{dict.statsVerified}</div>
            <div className="text-xl font-bold text-emerald-700 mt-1">{stats.verifiedCount}</div>
          </div>
          <div className="p-3 bg-white border border-blue-100 rounded-lg shadow-xs">
            <div className="text-[11px] font-medium text-blue-700 truncate">{dict.statsPendingQueue}</div>
            <div className="text-xl font-bold text-blue-700 mt-1">{stats.pendingCount}</div>
          </div>
          <div className="p-3 bg-white border border-purple-100 rounded-lg shadow-xs">
            <div className="text-[11px] font-medium text-purple-700 truncate">{dict.statsRequiresReview}</div>
            <div className="text-xl font-bold text-purple-700 mt-1">{stats.requiresReviewCount}</div>
          </div>
          <div className="p-3 bg-white border border-slate-200 rounded-lg shadow-xs">
            <div className="text-[11px] font-medium text-slate-500 truncate">{dict.statsExpired}</div>
            <div className="text-xl font-bold text-slate-600 mt-1">{stats.expiredCount}</div>
          </div>
          <div className="p-3 bg-white border border-amber-100 rounded-lg shadow-xs">
            <div className="text-[11px] font-medium text-amber-700 truncate">{dict.statsSuspended}</div>
            <div className="text-xl font-bold text-amber-700 mt-1">{stats.suspendedCount}</div>
          </div>
          <div className="p-3 bg-white border border-rose-100 rounded-lg shadow-xs">
            <div className="text-[11px] font-medium text-rose-700 truncate">{dict.statsWithdrawn}</div>
            <div className="text-xl font-bold text-rose-700 mt-1">{stats.withdrawnCount}</div>
          </div>
          <div className="p-3 bg-white border border-amber-200 rounded-lg shadow-xs bg-amber-50/40">
            <div className="text-[11px] font-medium text-amber-800 truncate">{dict.statsUpcomingExpirations}</div>
            <div className="text-xl font-bold text-amber-800 mt-1">{stats.upcomingExpirationsCount}</div>
          </div>
        </div>
      )}

      {/* 4. Navigation View Tabs */}
      <div className="flex border-b border-slate-200 gap-6 text-sm">
        <button
          type="button"
          onClick={() => setActiveTab('registry')}
          className={`pb-3 font-semibold transition-colors flex items-center gap-2 border-b-2 -mb-px ${
            activeTab === 'registry'
              ? 'border-[#168B74] text-[#102B46]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>{dict.tabPublicRegistry}</span>
          <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-normal">
            {items.length}
          </span>
        </button>

        {isStaff && (
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`pb-3 font-semibold transition-colors flex items-center gap-2 border-b-2 -mb-px ${
              activeTab === 'queue'
                ? 'border-[#168B74] text-[#102B46]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Clock className="w-4 h-4 text-blue-600" />
            <span>{dict.tabVerificationQueue}</span>
            {queueItems.length > 0 && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-semibold">
                {queueItems.length}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('checker')}
          className={`pb-3 font-semibold transition-colors flex items-center gap-2 border-b-2 -mb-px ${
            activeTab === 'checker'
              ? 'border-[#168B74] text-[#102B46]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <ShieldCheck className="w-4 h-4 text-[#168B74]" />
          <span>{dict.tabEligibilityChecker}</span>
        </button>
      </div>

      {/* Tab 1 & 2: Search, Filters, and Table */}
      {(activeTab === 'registry' || activeTab === 'queue') && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1 relative">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.searchCertPlaceholder}
                className="w-full ps-10 pe-4 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#168B74]"
              />
            </div>

            <div className="flex gap-2">
              {activeTab === 'registry' && (
                <div className="relative">
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#168B74] text-slate-700"
                  >
                    <option value="">{dict.filterAllStatuses}</option>
                    <option value="VERIFIED">{dict.statusLabels.VERIFIED}</option>
                    {isStaff && (
                      <>
                        <option value="PENDING_VERIFICATION">{dict.statusLabels.PENDING_VERIFICATION}</option>
                        <option value="REQUIRES_REVIEW">{dict.statusLabels.REQUIRES_REVIEW}</option>
                      </>
                    )}
                    <option value="EXPIRED">{dict.statusLabels.EXPIRED}</option>
                    <option value="SUSPENDED">{dict.statusLabels.SUSPENDED}</option>
                    <option value="WITHDRAWN">{dict.statusLabels.WITHDRAWN}</option>
                  </select>
                </div>
              )}

              <div className="relative">
                <select
                  value={networkFilter}
                  onChange={(e) => setNetworkFilter(e.target.value)}
                  className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#168B74] text-slate-700"
                >
                  <option value="">{dict.filterAllNetworks}</option>
                  <option value="Ethereum">Ethereum</option>
                  <option value="BNB Chain">BNB Chain</option>
                  <option value="Polygon">Polygon</option>
                  <option value="Avalanche">Avalanche</option>
                  <option value="Arbitrum">Arbitrum</option>
                  <option value="Solana">Solana</option>
                  <option value="Native">Native</option>
                </select>
              </div>

              {(query || statusFilter || networkFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setStatusFilter('');
                    setNetworkFilter('');
                  }}
                  className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md bg-slate-50"
                >
                  {isAr ? 'إعادة ضبط' : 'Reset'}
                </button>
              )}
            </div>
          </div>

          {error && (
            <div className="p-4 rounded-md border border-red-200 bg-red-50 text-sm text-red-800">{error}</div>
          )}

          {/* Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white shadow-xs">
            <table className="w-full text-sm text-start border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3.5 px-4 text-start">{t.certTableHeaders.certNumber}</th>
                  <th className="py-3.5 px-4 text-start">{t.certTableHeaders.asset}</th>
                  <th className="py-3.5 px-4 text-start">{isAr ? 'الشبكة والعقد' : 'Network & Contract'}</th>
                  <th className="py-3.5 px-4 text-start">{t.certTableHeaders.certStatus}</th>
                  <th className="py-3.5 px-4 text-start">{t.certTableHeaders.validUntil}</th>
                  <th className="py-3.5 px-4 text-start">{t.certTableHeaders.digest}</th>
                  <th className="py-3.5 px-4 text-center">{isAr ? 'الإجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-12 px-4 text-center text-slate-500">
                      <div className="inline-flex items-center gap-2 text-xs">
                        <RefreshCw className="w-4 h-4 animate-spin text-[#168B74]" />
                        <span>{isAr ? 'جاري الاستعلام من قاعدة بيانات السجل...' : 'Querying PostgreSQL certificate registry...'}</span>
                      </div>
                    </td>
                  </tr>
                ) : (activeTab === 'queue' ? queueItems : items).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 px-4 text-center text-slate-500">
                      <div className="max-w-md mx-auto space-y-2">
                        <Shield className="w-8 h-8 text-slate-300 mx-auto" />
                        <p className="text-xs font-medium text-slate-600">
                          {activeTab === 'queue'
                            ? (isAr ? 'طابور المراجعة والتحقق فارغ حالياً.' : 'Verification queue is currently clear.')
                            : (isAr ? 'لم يتم العثور على شهادات مطابقة لخيارات البحث.' : 'No certificates found matching criteria.')}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  (activeTab === 'queue' ? queueItems : items).map((cert) => (
                    <tr key={cert.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 font-mono-tabular text-xs font-semibold text-[#102B46]" dir="ltr">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCert(cert);
                            loadCertHistory(cert.id);
                          }}
                          className="hover:text-[#168B74] hover:underline text-start"
                        >
                          {cert.externalCertNumber}
                        </button>
                        <div className="text-[10px] text-slate-400 font-normal">v{cert.certificateVersion ?? 1} · HCP</div>
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#102B46] text-xs">
                          {cert.assetSymbol} · {cert.projectName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {isAr ? cert.assetNameAr : cert.assetNameEn}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-xs text-slate-600" dir="ltr">
                        <div className="font-medium text-slate-700">{cert.blockchainNetwork}</div>
                        <div className="font-mono-tabular text-[11px] text-slate-500 truncate max-w-[140px]" title={cert.contractAddress}>
                          {cert.contractAddress}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        {renderStatusBadge(cert.certStatus)}
                      </td>

                      <td className="py-3 px-4 font-mono-tabular text-xs text-slate-600" dir="ltr">
                        <div>{String(cert.validUntil).slice(0, 10)}</div>
                        <div className="text-[10px] text-slate-400">
                          {new Date(cert.validUntil).getTime() < Date.now() ? (
                            <span className="text-rose-600 font-semibold">{isAr ? 'منتهية' : 'Expired'}</span>
                          ) : (
                            <span>{Math.ceil((new Date(cert.validUntil).getTime() - Date.now()) / (1000 * 60 * 60 * 24))} {isAr ? 'يوم متبقٍ' : 'days left'}</span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 font-mono-tabular text-xs text-slate-500" dir="ltr">
                        <div className="flex items-center gap-1.5">
                          <span>{cert.documentSha256Digest.slice(0, 10)}...</span>
                          <button
                            type="button"
                            onClick={() => handleCopy(cert.documentSha256Digest, cert.id)}
                            className="text-slate-400 hover:text-slate-700 p-0.5"
                            title="Copy SHA-256 Digest"
                          >
                            {copiedKey === cert.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-center">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCert(cert);
                              loadCertHistory(cert.id);
                            }}
                            className="p-1.5 text-slate-500 hover:text-[#102B46] hover:bg-slate-100 rounded transition-colors"
                            title={isAr ? 'عرض التفاصيل' : 'View Details'}
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {isStaff && (
                            <>
                              {canVerifyHuman && (cert.certStatus === 'PENDING_VERIFICATION' || cert.certStatus === 'REQUIRES_REVIEW' || cert.certStatus === 'SUSPENDED') && (
                                <button
                                  type="button"
                                  onClick={() => setLifecycleModal({ cert, action: 'VERIFY' })}
                                  className="px-2 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded transition-colors"
                                >
                                  {isAr ? 'اعتماد' : 'Verify'}
                                </button>
                              )}

                              {canReview && cert.certStatus === 'VERIFIED' && (
                                <button
                                  type="button"
                                  onClick={() => setLifecycleModal({ cert, action: 'REQUEST_REVIEW' })}
                                  className="px-2 py-1 text-[11px] font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded transition-colors"
                                >
                                  {isAr ? 'مراجعة' : 'Review'}
                                </button>
                              )}

                              {canSuspend && cert.certStatus === 'VERIFIED' && (
                                <button
                                  type="button"
                                  onClick={() => setLifecycleModal({ cert, action: 'SUSPEND' })}
                                  className="px-2 py-1 text-[11px] font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded transition-colors"
                                >
                                  {isAr ? 'إيقاف' : 'Suspend'}
                                </button>
                              )}

                              {canWithdraw && (cert.certStatus === 'VERIFIED' || cert.certStatus === 'SUSPENDED') && (
                                <button
                                  type="button"
                                  onClick={() => setLifecycleModal({ cert, action: 'WITHDRAW' })}
                                  className="px-2 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded transition-colors"
                                >
                                  {isAr ? 'سحب' : 'Withdraw'}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Interactive Eligibility Checker Widget */}
      {activeTab === 'checker' && (
        <div className="max-w-3xl mx-auto space-y-6 bg-white p-6 sm:p-8 rounded-xl border border-slate-200 shadow-sm">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 text-xs font-semibold text-[#168B74] bg-[#168B74]/10 rounded-full">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{isAr ? 'بوابة التحقق الفوري من أهلية الإدراج' : 'Live Sharia Listing Gatekeeper'}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-[#102B46]">
              {dict.modalEligibilityTitle}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {isAr
                ? 'استعلم فورياً عن صلاحية شهادة المطابقة الشرعية لأي أصل قبل تقديم طلب الإدراج التجاري في منصة حلال إكسشينج. لا يُقبل أي أصل لا يحمل شهادة معتمدة وسارية من منصة الاعتماد الحلال.'
                : 'Test digital asset Sharia eligibility against the authoritative registry prior to commercial listing application. Only assets backed by verified, active certificates issued by the Halal Certification Platform qualify.'}
            </p>
          </div>

          <form onSubmit={handleCheckEligibility} className="space-y-4 pt-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isAr ? 'رقم الشهادة (إن وجد)' : 'Certificate Number (e.g. HCP-2026-BTC-0001)'}
                </label>
                <input
                  type="text"
                  value={checkerInput.certNumber}
                  onChange={(e) => setCheckerInput({ ...checkerInput, certNumber: e.target.value })}
                  placeholder="HCP-2026-ETH-0002"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md font-mono-tabular"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isAr ? 'رمز الأصل (Symbol)' : 'Token Symbol'}
                </label>
                <input
                  type="text"
                  value={checkerInput.symbol}
                  onChange={(e) => setCheckerInput({ ...checkerInput, symbol: e.target.value })}
                  placeholder="ETH"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md uppercase"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isAr ? 'الشبكة (Blockchain Network)' : 'Blockchain Network'}
                </label>
                <select
                  value={checkerInput.network}
                  onChange={(e) => setCheckerInput({ ...checkerInput, network: e.target.value })}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-800"
                >
                  <option value="Ethereum">Ethereum</option>
                  <option value="BNB Chain">BNB Chain</option>
                  <option value="Polygon">Polygon</option>
                  <option value="Avalanche">Avalanche</option>
                  <option value="Arbitrum">Arbitrum</option>
                  <option value="Solana">Solana</option>
                  <option value="Native">Native Blockchain</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isAr ? 'عنوان العقد الذكي' : 'Contract Address'}
                </label>
                <input
                  type="text"
                  value={checkerInput.contractAddress}
                  onChange={(e) => setCheckerInput({ ...checkerInput, contractAddress: e.target.value })}
                  placeholder="0x..."
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md font-mono-tabular"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={checkerLoading}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#102B46] hover:bg-[#183b5e] disabled:opacity-50 rounded-md transition-colors"
              >
                {checkerLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isAr ? 'تقييم أهلية الإدراج الآن' : 'Evaluate Sharia Eligibility Now'}</span>
              </button>
            </div>
          </form>

          {/* Checker Result Display */}
          {checkerResult && (
            <div
              className={`p-5 rounded-lg border space-y-3 ${
                checkerResult.eligible
                  ? 'bg-emerald-50/70 border-emerald-300 text-emerald-900'
                  : 'bg-rose-50/70 border-rose-300 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {checkerResult.eligible ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                ) : (
                  <XCircle className="w-5 h-5 text-rose-600 shrink-0" />
                )}
                <span className="font-bold text-sm tracking-wide">
                  {checkerResult.eligible
                    ? (isAr ? 'الأصل مؤهل شرعياً للتقدم بطلب الإدراج' : 'SHARIA ELIGIBLE FOR LISTING APPLICATION')
                    : (isAr ? 'غير مؤهل للإدراج التجاري في حلال إكسشينج' : 'DISQUALIFIED / NOT ELIGIBLE FOR LISTING')}
                </span>
              </div>

              {checkerResult.disqualificationReason && (
                <p className="text-xs leading-relaxed ps-7">
                  {checkerResult.disqualificationReason}
                </p>
              )}

              {checkerResult.certificate && (
                <div className="ps-7 pt-2 border-t border-emerald-200/60 text-xs space-y-1">
                  <div>
                    <span className="font-medium text-emerald-800">{isAr ? 'رقم الشهادة المعتمدة: ' : 'Matched Certificate: '}</span>
                    <span className="font-mono-tabular font-semibold">{checkerResult.certificate.externalCertNumber}</span>
                  </div>
                  <div>
                    <span className="font-medium text-emerald-800">{isAr ? 'الأصل والمشروع: ' : 'Asset & Project: '}</span>
                    <span>{checkerResult.certificate.assetSymbol} ({checkerResult.certificate.projectName})</span>
                  </div>
                  <div>
                    <span className="font-medium text-emerald-800">{isAr ? 'صالحة حتى: ' : 'Valid Until: '}</span>
                    <span className="font-mono-tabular">{String(checkerResult.certificate.validUntil).slice(0, 10)}</span>
                  </div>
                  {checkerResult.certificate.conditionsRestrictions && (
                    <div className="text-[11px] text-emerald-700 bg-white/70 p-2 rounded border border-emerald-200 mt-2">
                      <span className="font-semibold">{isAr ? 'الشروط والقيود الشرعية: ' : 'Sharia Conditions: '}</span>
                      <span>{checkerResult.certificate.conditionsRestrictions}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 5. Detail Modal */}
      {selectedCert && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-2xl w-full border border-slate-200 shadow-xl overflow-hidden my-8">
            <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#168B74]" />
                <div>
                  <h3 className="text-sm font-bold text-[#102B46]">{dict.modalDetailsTitle}</h3>
                  <p className="text-[11px] text-slate-500 font-mono-tabular" dir="ltr">{selectedCert.externalCertNumber}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCert(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto text-xs">
              {/* Header Card */}
              <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between">
                <div>
                  <div className="text-base font-bold text-[#102B46]">
                    {selectedCert.assetSymbol} · {selectedCert.projectName}
                  </div>
                  <div className="text-slate-600">
                    {isAr ? selectedCert.assetNameAr : selectedCert.assetNameEn}
                  </div>
                </div>
                <div>{renderStatusBadge(selectedCert.certStatus)}</div>
              </div>

              {/* Identification details */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <span className="text-slate-500 block mb-0.5">{isAr ? 'جهة الإصدار المعتمدة' : 'Issuer Platform'}</span>
                  <span className="font-semibold text-[#102B46]">{selectedCert.issuerPlatform}</span>
                </div>
                <div>
                  <span className="text-slate-500 block mb-0.5">{isAr ? 'إصدار المنهجية' : 'Methodology Version'}</span>
                  <span className="font-semibold text-[#102B46]">v{selectedCert.methodologyVersion ?? '1.0'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block mb-0.5">{isAr ? 'الشبكة البلوكشين' : 'Blockchain Network'}</span>
                  <span className="font-semibold text-[#102B46]">{selectedCert.blockchainNetwork}</span>
                </div>
                <div>
                  <span className="text-slate-500 block mb-0.5">{isAr ? 'نوع الرمز' : 'Token Type'}</span>
                  <span className="font-semibold text-[#102B46]">{selectedCert.tokenType ?? 'TOKEN'}</span>
                </div>
                <div className="col-span-2">
                  <span className="text-slate-500 block mb-0.5">{isAr ? 'عنوان العقد الذكي' : 'Contract Address'}</span>
                  <div className="font-mono-tabular text-slate-800 bg-slate-100 p-2 rounded break-all" dir="ltr">
                    {selectedCert.contractAddress}
                  </div>
                </div>
              </div>

              {/* Sharia standard & conditions */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div>
                  <span className="text-slate-500 block mb-0.5">{isAr ? 'المعيار الشرعي المرجعي' : 'Sharia Standard Reference'}</span>
                  <p className="font-medium text-[#102B46]">{selectedCert.shariaStandardRef}</p>
                </div>
                <div>
                  <span className="text-slate-500 block mb-0.5">{isAr ? 'الضوابط والقيود الشرعية' : 'Conditions & Restrictions'}</span>
                  <p className="text-slate-700 bg-amber-50/50 p-3 rounded border border-amber-200">
                    {selectedCert.conditionsRestrictions || (isAr ? 'لا توجد قيود استثنائية مسجلة.' : 'No active restrictive conditions recorded.')}
                  </p>
                </div>
              </div>

              {/* SHA-256 Digest */}
              <div className="space-y-1.5 pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between text-slate-500">
                  <span>{isAr ? 'بصمة الوثيقة (SHA-256 Digest)' : 'Document SHA-256 Digest'}</span>
                  <button
                    type="button"
                    onClick={() => handleCopy(selectedCert.documentSha256Digest, 'modal-digest')}
                    className="inline-flex items-center gap-1 text-[#168B74] hover:underline"
                  >
                    {copiedKey === 'modal-digest' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{isAr ? 'نسخ البصمة' : 'Copy'}</span>
                  </button>
                </div>
                <div className="font-mono-tabular text-[11px] bg-slate-100 p-2.5 rounded text-slate-700 break-all" dir="ltr">
                  {selectedCert.documentSha256Digest}
                </div>
              </div>

              {/* Gemini Advisory Panel (Reviewers) */}
              {isStaff && (
                <div className="p-4 rounded-lg border border-purple-200 bg-purple-50/30 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-purple-900 font-semibold">
                      <Sparkles className="w-4 h-4 text-purple-600" />
                      <span>{dict.geminiAdvisoryTitle}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => runGeminiAdvisory(selectedCert)}
                      disabled={geminiState.loading}
                      className="px-3 py-1.5 text-[11px] font-semibold text-white bg-purple-700 hover:bg-purple-800 disabled:opacity-50 rounded transition-colors inline-flex items-center gap-1.5"
                    >
                      {geminiState.loading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                      <span>{dict.geminiAdvisoryBtn}</span>
                    </button>
                  </div>

                  <p className="text-[11px] text-purple-800/80 leading-relaxed">
                    {dict.geminiAdvisoryDisclaimer}
                  </p>

                  {geminiState.error && (
                    <div className="text-rose-700 text-[11px]">{geminiState.error}</div>
                  )}

                  {geminiState.data && (
                    <div className="bg-white p-3 rounded border border-purple-200 space-y-2 text-slate-800 text-[11px]">
                      <div>
                        <span className="font-semibold text-purple-900 block">{isAr ? 'الملخص الاستشاري:' : 'Executive Advisory Summary:'}</span>
                        <p className="mt-0.5 leading-relaxed">{geminiState.data.summary}</p>
                      </div>
                      {geminiState.data.consistencyFindings.length > 0 && (
                        <div>
                          <span className="font-semibold text-purple-900 block">{isAr ? 'نتائج المطابقة:' : 'Consistency Findings:'}</span>
                          <ul className="list-disc list-inside mt-0.5 space-y-0.5 text-slate-600">
                            {geminiState.data.consistencyFindings.map((f, i) => (
                              <li key={i}>{f}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {geminiState.data.riskObservations.length > 0 && (
                        <div>
                          <span className="font-semibold text-amber-900 block">{isAr ? 'ملاحظات تدقيقية:' : 'Review Observations:'}</span>
                          <ul className="list-disc list-inside mt-0.5 space-y-0.5 text-amber-800">
                            {geminiState.data.riskObservations.map((r, i) => (
                              <li key={i}>{r}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* History Timeline */}
              {authSession && (
                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <span className="font-semibold text-[#102B46] block">{isAr ? 'سجل التدقيق ودورة الحياة' : 'Status History & Audit Timeline'}</span>
                  {loadingHistory ? (
                    <div className="text-slate-400 py-2">{isAr ? 'جاري تحميل السجل...' : 'Loading history...'}</div>
                  ) : historyItems.length === 0 ? (
                    <div className="text-slate-500 py-1">{isAr ? 'لا يوجد سجل انتقالات سابق.' : 'No prior status transitions.'}</div>
                  ) : (
                    <div className="space-y-2">
                      {historyItems.map((h) => (
                        <div key={h.id} className="p-2.5 rounded bg-slate-50 border border-slate-200 text-[11px] space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-[#102B46]">{h.actionName}</span>
                            <span className="text-slate-400 font-mono-tabular">{new Date(h.changedAt).toLocaleString()}</span>
                          </div>
                          <div className="text-slate-600">
                            {h.previousStatus ? `${h.previousStatus} → ` : ''}
                            <span className="font-semibold text-[#168B74]">{h.newStatus}</span>
                          </div>
                          <p className="text-slate-500 italic">"{h.reason}"</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Non-investment legal disclaimer */}
              <div className="p-3 bg-slate-50 rounded border border-slate-200 text-[11px] text-slate-500 leading-relaxed">
                {dict.nonInvestmentNotice}
              </div>
            </div>

            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedCert(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
              >
                {isAr ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. Lifecycle Action Modal */}
      {lifecycleModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleLifecycleSubmit}
            className="bg-white rounded-xl max-w-lg w-full border border-slate-200 shadow-xl overflow-hidden space-y-4"
          >
            <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-amber-600" />
                <h3 className="text-sm font-bold text-[#102B46]">
                  {dict.lifecycleActionLabels[lifecycleModal.action] ?? lifecycleModal.action}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLifecycleModal(null)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="p-3 bg-slate-50 rounded border border-slate-200">
                <span className="text-slate-500 block mb-0.5">{isAr ? 'الشهادة المستهدفة' : 'Target Certificate'}</span>
                <span className="font-semibold text-[#102B46] font-mono-tabular">
                  {lifecycleModal.cert.externalCertNumber} ({lifecycleModal.cert.assetSymbol})
                </span>
                <div className="text-slate-500 mt-0.5">
                  {isAr ? 'الحالة الحالية: ' : 'Current Status: '}
                  <span className="font-semibold">{lifecycleModal.cert.certStatus}</span>
                </div>
              </div>

              {/* Separation of duties warning */}
              {lifecycleModal.action === 'VERIFY' && lifecycleModal.cert.registeredByUserId === authSession?.user.id && (
                <div className="p-3 rounded bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                  <span className="font-bold block">{isAr ? 'حظر الفصل بين المهام (Separation of Duties)' : 'Separation of Duties Violation'}</span>
                  {isAr
                    ? 'أنت مسجل هذه الشهادة. تمنع قواعد الحوكمة الصارمة مسجل الشهادة من اعتمادها بنفسه. يجب أن يقوم مراجع حوكمة مستقل آخر بالاعتماد.'
                    : 'You registered this certificate. Architectural governance rules prohibit the registrant from verifying their own certificate.'}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isAr ? 'المسوغ والسبب التفصيلي (إلزامي، 10 أحرف كحد أدنى)*' : 'Justification & Rationale (Mandatory, >= 10 chars)*'}
                </label>
                <textarea
                  required
                  rows={3}
                  value={lifecycleReason}
                  onChange={(e) => setLifecycleReason(e.target.value)}
                  placeholder={
                    isAr
                      ? 'وضح الأساس الشرعي والمستندي لهذا الإجراء بالتفصيل لتسجيله في سجل التدقيق...'
                      : 'Provide comprehensive regulatory justification for this lifecycle transition...'
                  }
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#168B74]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isAr ? 'ملاحظات المراجعة الداخلية (اختياري)' : 'Internal Review Notes (Optional)'}
                </label>
                <input
                  type="text"
                  value={lifecycleNotes}
                  onChange={(e) => setLifecycleNotes(e.target.value)}
                  placeholder={isAr ? 'ملاحظات للمراجعين الداخليين...' : 'Internal notes for governance team...'}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
                />
              </div>

              {(lifecycleModal.action === 'VERIFY' || lifecycleModal.action === 'REQUEST_REVIEW') && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {isAr ? 'تحديث القيود والشروط الشرعية (إن وجدت)' : 'Update Conditions & Restrictions'}
                  </label>
                  <input
                    type="text"
                    value={lifecycleConditions}
                    onChange={(e) => setLifecycleConditions(e.target.value)}
                    placeholder={isAr ? 'أي قيود شرعية ملزمة...' : 'Any mandatory Sharia conditions...'}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
                  />
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setLifecycleModal(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={
                  lifecycleSubmitting ||
                  lifecycleReason.trim().length < 10 ||
                  (lifecycleModal.action === 'VERIFY' && lifecycleModal.cert.registeredByUserId === authSession?.user.id)
                }
                className="px-4 py-2 text-xs font-semibold text-white bg-[#102B46] hover:bg-[#183b5e] disabled:opacity-50 rounded-md inline-flex items-center gap-1.5"
              >
                {lifecycleSubmitting && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isAr ? 'تأكيد وحفظ الإجراء' : 'Commit Transition'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 7. New Certificate Registration Modal */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleRegisterSubmit}
            className="bg-white rounded-xl max-w-3xl w-full border border-slate-200 shadow-xl overflow-hidden my-8"
          >
            <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileCheck2 className="w-5 h-5 text-[#168B74]" />
                <h3 className="text-sm font-bold text-[#102B46]">{dict.modalRegisterTitle}</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRegisterModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
              <div className="p-3 bg-blue-50/60 rounded border border-blue-200 text-blue-900">
                <span className="font-semibold block">{isAr ? 'تسجيل شهادة في سجل الحلال الرسمي' : 'Official Halal Registry Entry'}</span>
                {isAr
                  ? 'يتم إدراج الشهادة أولاً بحالة قيد التحقق البشري (PENDING_VERIFICATION). يتطلب اعتمادها فحصاً مستقلاً من مراجع حوكمة شرعية مختلف عن المسجل.'
                  : 'Certificates are created in PENDING_VERIFICATION status. Independent human verification by a separate reviewer is mandatory prior to listing eligibility.'}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'رقم الشهادة الرسمي*' : 'Official Certificate Number*'}
                  </label>
                  <input
                    required
                    placeholder="HCP-2026-ETH-0015"
                    value={registerForm.externalCertNumber}
                    onChange={(e) => setRegisterForm({ ...registerForm, externalCertNumber: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'عنوان الشهادة' : 'Certificate Title'}
                  </label>
                  <input
                    placeholder="ETH Sharia Certification"
                    value={registerForm.certificateTitle}
                    onChange={(e) => setRegisterForm({ ...registerForm, certificateTitle: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'إصدار المنهجية' : 'Methodology Version'}
                  </label>
                  <input
                    placeholder="1.0"
                    value={registerForm.methodologyVersion}
                    onChange={(e) => setRegisterForm({ ...registerForm, methodologyVersion: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'اسم المشروع*' : 'Project Name*'}
                  </label>
                  <input
                    required
                    placeholder="Ethereum Foundation"
                    value={registerForm.projectName}
                    onChange={(e) => setRegisterForm({ ...registerForm, projectName: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'موقع المشروع' : 'Project Website'}
                  </label>
                  <input
                    type="url"
                    placeholder="https://ethereum.org"
                    value={registerForm.projectWebsite}
                    onChange={(e) => setRegisterForm({ ...registerForm, projectWebsite: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'دولة التأسيس' : 'Country of Incorporation'}
                  </label>
                  <input
                    placeholder="Switzerland"
                    value={registerForm.countryOfIncorporation}
                    onChange={(e) => setRegisterForm({ ...registerForm, countryOfIncorporation: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'رمز الأصل (Symbol)*' : 'Token Symbol*'}
                  </label>
                  <input
                    required
                    placeholder="ETH"
                    value={registerForm.assetSymbol}
                    onChange={(e) => setRegisterForm({ ...registerForm, assetSymbol: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md uppercase"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'اسم الأصل بالإنجليزية*' : 'Asset English Name*'}
                  </label>
                  <input
                    required
                    placeholder="Ethereum"
                    value={registerForm.assetNameEn}
                    onChange={(e) => setRegisterForm({ ...registerForm, assetNameEn: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'اسم الأصل بالعربية' : 'Asset Arabic Name'}
                  </label>
                  <input
                    placeholder="إيثيريوم"
                    value={registerForm.assetNameAr}
                    onChange={(e) => setRegisterForm({ ...registerForm, assetNameAr: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'الشبكة (Blockchain)*' : 'Blockchain Network*'}
                  </label>
                  <select
                    value={registerForm.blockchainNetwork}
                    onChange={(e) => setRegisterForm({ ...registerForm, blockchainNetwork: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                  >
                    <option value="Ethereum">Ethereum</option>
                    <option value="BNB Chain">BNB Chain</option>
                    <option value="Polygon">Polygon</option>
                    <option value="Avalanche">Avalanche</option>
                    <option value="Arbitrum">Arbitrum</option>
                    <option value="Solana">Solana</option>
                    <option value="Native">Native</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'عنوان العقد الذكي (أو Native)*' : 'Contract Address (or Native)*'}
                  </label>
                  <input
                    required
                    placeholder="0x... or Native"
                    value={registerForm.contractAddress}
                    onChange={(e) => setRegisterForm({ ...registerForm, contractAddress: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md font-mono-tabular"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'المعيار الشرعي المرجعي*' : 'Sharia Standard Reference*'}
                  </label>
                  <input
                    required
                    value={registerForm.shariaStandardRef}
                    onChange={(e) => setRegisterForm({ ...registerForm, shariaStandardRef: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'الضوابط والقيود الشرعية' : 'Conditions & Restrictions'}
                  </label>
                  <input
                    placeholder="Spot transactions only; prohibition of interest and lending."
                    value={registerForm.conditionsRestrictions}
                    onChange={(e) => setRegisterForm({ ...registerForm, conditionsRestrictions: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'بصمة الوثيقة (64 حرفاً سداسي عشري)*' : 'Document SHA-256 Digest (64 hex characters)*'}
                  </label>
                  <input
                    required
                    pattern="[a-fA-F0-9]{64}"
                    placeholder="e.g. 5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8"
                    value={registerForm.documentSha256Digest}
                    onChange={(e) => setRegisterForm({ ...registerForm, documentSha256Digest: e.target.value.toLowerCase() })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'تاريخ الإصدار*' : 'Issued Date*'}
                  </label>
                  <input
                    type="date"
                    required
                    value={registerForm.issuedAt}
                    onChange={(e) => setRegisterForm({ ...registerForm, issuedAt: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    {isAr ? 'صالحة حتى*' : 'Valid Until*'}
                  </label>
                  <input
                    type="date"
                    required
                    value={registerForm.validUntil}
                    onChange={(e) => setRegisterForm({ ...registerForm, validUntil: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                  />
                </div>
              </div>
            </div>

            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowRegisterModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={registerSubmitting}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#102B46] hover:bg-[#183b5e] disabled:opacity-50 rounded-md inline-flex items-center gap-1.5"
              >
                {registerSubmitting && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isAr ? 'تسجيل الشهادة' : 'Register Certificate'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
