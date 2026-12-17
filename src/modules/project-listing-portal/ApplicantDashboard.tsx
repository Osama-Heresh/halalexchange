import {
  AlertCircle,
  Bell,
  CheckCheck,
  FileText,
  FolderOpen,
  MessageSquare,
  Plus,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import { authFetch } from '../../lib/firebase.ts';
import {
  PHASE4_OUTCOME_LABELS,
  PHASE4_PILLAR_LABELS,
  PHASE4_STATUS_LABELS,
} from '../../shared/i18n/phase4Translations.ts';
import type {
  AppNotificationRecord,
  AuthenticatedSessionContext,
  ListingApplicationRecord,
  ListingApplicationStatus,
  ListingPillarDomain,
  LocaleCode,
  PillarAssessmentOutcome,
} from '../../shared/types/domain.ts';

interface ApplicantDashboardProps {
  locale: LocaleCode;
  authSession: AuthenticatedSessionContext;
  applications: ListingApplicationRecord[];
  notifications: AppNotificationRecord[];
  isInternalView: boolean;
  onRefresh: () => Promise<void>;
  onCreateNew: () => void;
  onOpenApplication: (appId: string, subView?: 'overview' | 'documents' | 'responses') => void;
}

export function ApplicantDashboard({
  locale,
  authSession,
  applications,
  notifications,
  isInternalView,
  onRefresh,
  onCreateNew,
  onOpenApplication,
}: ApplicantDashboardProps) {
  const isAr = locale === 'ar';
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [showNotifications, setShowNotifications] = useState(false);

  const canCreate =
    authSession.permissions.includes('listing:create') ||
    authSession.permissions.includes('listing:submit') ||
    authSession.permissions.includes('listing:apply');

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const filteredApps = applications.filter((app) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      app.projectName.toLowerCase().includes(q) ||
      app.assetSymbol.toLowerCase().includes(q) ||
      (app.referenceNumber ?? '').toLowerCase().includes(q) ||
      (app.externalCertNumber ?? '').toLowerCase().includes(q);
    const matchesStatus = !statusFilter || app.applicationStatus === statusFilter;
    return matchesSearch && matchesStatus;
  });

  async function handleMarkRead(notifId: string) {
    try {
      await authFetch(`/api/v1/notifications/${notifId}/read`, { method: 'PATCH' });
      await onRefresh();
    } catch (err) {
      console.error('Mark notification read failed:', err);
    }
  }

  const stats = {
    total: applications.length,
    inReview: applications.filter((a) =>
      [
        'SUBMITTED',
        'INITIAL_SCREENING',
        'UNDER_DUE_DILIGENCE',
        'SHARIA_REVIEW',
        'TECHNICAL_REVIEW',
        'LEGAL_REVIEW',
        'SECURITY_REVIEW',
        'MARKET_RISK_REVIEW',
        'COMMITTEE_REVIEW',
      ].includes(a.applicationStatus),
    ).length,
    clarifications: applications.filter((a) => a.applicationStatus === 'CLARIFICATION_REQUESTED').length,
    approvedGovernance: applications.filter((a) =>
      ['APPROVED', 'CONDITIONALLY_APPROVED'].includes(a.applicationStatus),
    ).length,
  };

  return (
    <div className="space-y-6">
      {/* Action Header & In-App Notification Bell */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-[#168B74]">
            {isInternalView
              ? isAr
                ? 'طابور مراجعة الإدراج والعناية الواجبة (داخلي)'
                : 'Internal Listing & Five-Pillar Due Diligence Queue'
              : isAr
                ? 'بوابة مقدم الطلب المعزولة مؤسسياً'
                : 'Organization-Isolated Project Applicant Dashboard'}
          </div>
          <h2 className="text-xl font-bold text-[#102B46]">
            {isInternalView
              ? isAr
                ? 'طلبات إدراج الأصول الرقمية'
                : 'Digital Asset Listing Applications'
              : isAr
                ? 'طلبات الإدراج الخاصة بمؤسستك'
                : 'Your Organization Listing Applications'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setShowNotifications((v) => !v)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#102B46] bg-white border border-slate-300 hover:border-[#102B46] rounded-md"
          >
            <Bell className="w-4 h-4 text-[#168B74]" />
            <span>{isAr ? 'الإشعارات' : 'Notifications'}</span>
            <span className="font-mono-tabular px-1.5 py-0.5 text-[11px] bg-slate-100 text-[#102B46] rounded">
              {unreadCount}
            </span>
          </button>

          {canCreate && (
            <button
              type="button"
              onClick={onCreateNew}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#168B74] hover:bg-[#12735f] rounded-md transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{isAr ? 'إنشاء طلب إدراج جديد' : 'New Listing Application'}</span>
            </button>
          )}
        </div>
      </div>

      {/* In-App Notifications Drawer (Honest IN_APP_ONLY disclosure) */}
      {showNotifications && (
        <section className="p-5 rounded-lg border border-slate-200 bg-slate-50 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#102B46]">
              {isAr ? 'مركز الإشعارات الرسمية داخل التطبيق' : 'Official In-App Notification Center'}
            </h3>
            <span className="text-[11px] font-mono-tabular text-slate-500">
              {isAr
                ? 'القناة: داخل التطبيق فقط (خدمة البريد الإلكتروني غير مفعلة)'
                : 'Channel: IN_APP_ONLY (External email delivery not provisioned)'}
            </span>
          </div>
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-500">
              {isAr ? 'لا توجد إشعارات مسجلة حالياً.' : 'No notifications recorded for your account yet.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-md">
              {notifications.slice(0, 8).map((n) => (
                <div key={n.id} className="p-3.5 flex items-start justify-between gap-4 text-xs">
                  <div className="space-y-1">
                    <div className="font-semibold text-[#102B46]">{isAr ? n.titleAr : n.titleEn}</div>
                    <p className="text-slate-600 leading-relaxed">{isAr ? n.bodyAr : n.bodyEn}</p>
                    <div className="text-[11px] font-mono-tabular text-slate-400" dir="ltr">
                      {String(n.createdAt).slice(0, 19)} · {n.deliveryChannel}
                    </div>
                  </div>
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={() => handleMarkRead(n.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#168B74] border border-emerald-300 bg-emerald-50 rounded hover:bg-emerald-100 shrink-0"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      <span>{isAr ? 'تحديد كمقروء' : 'Mark Read'}</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: isAr ? 'إجمالي الطلبات' : 'Total Applications', value: stats.total },
          { label: isAr ? 'قيد المراجعة واللجنة' : 'Active Review / Committee', value: stats.inReview },
          { label: isAr ? 'تتطلب استيضاحاً' : 'Clarifications Open', value: stats.clarifications },
          { label: isAr ? 'معتمدة حوكمة (تجريبي)' : 'Governance Approved (DEMO)', value: stats.approvedGovernance },
        ].map((kpi) => (
          <div key={kpi.label} className="p-4 rounded-lg border border-slate-200 bg-white space-y-1">
            <div className="text-xs text-slate-500">{kpi.label}</div>
            <div className="text-2xl font-bold font-mono-tabular text-[#102B46]">{kpi.value}</div>
          </div>
        ))}
      </div>

      {/* Search & Status Filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              isAr
                ? 'بحث برقم المرجع (HX-LST-...) أو اسم المشروع أو الرمز أو الشهادة...'
                : 'Search by reference #, project name, symbol, or certificate #...'
            }
            className="w-full ps-9 pe-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#168B74]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
        >
          <option value="">{isAr ? 'جميع الحالات (18)' : 'All Workflow Statuses (18)'}</option>
          {(Object.keys(PHASE4_STATUS_LABELS) as ListingApplicationStatus[]).map((st) => (
            <option key={st} value={st}>
              {PHASE4_STATUS_LABELS[st][locale]}
            </option>
          ))}
        </select>
      </div>

      {/* Applications List */}
      {filteredApps.length === 0 ? (
        <div className="p-10 rounded-lg border border-slate-200 bg-slate-50 text-center space-y-3">
          <FolderOpen className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-sm font-semibold text-[#102B46]">
            {isAr ? 'لا توجد طلبات إدراج مطابقة' : 'No Listing Applications Found'}
          </div>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            {canCreate
              ? isAr
                ? 'ابدأ بإنشاء مسودة طلب إدراج جديدة مكوّنة من 13 قسماً مع التحقق المسبق من شهادة الحلال.'
                : 'Create a new 13-section listing application draft backed by an active Halal Certification Platform certificate.'
              : isAr
                ? 'لا توجد طلبات متاحة ضمن صلاحياتك الحالية.'
                : 'No applications currently exist in this review queue.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredApps.map((app) => {
            const st = app.applicationStatus as ListingApplicationStatus;
            const stLabel = PHASE4_STATUS_LABELS[st]?.[locale] ?? app.applicationStatus;
            const isActionNeeded = st === 'CLARIFICATION_REQUESTED' || st === 'INCOMPLETE' || st === 'ON_HOLD';

            const completedPillars = (app.pillars ?? []).filter((p) =>
              ['PASS', 'PASS_WITH_CONDITIONS'].includes(p.outcome),
            ).length;

            return (
              <article
                key={app.id}
                className="p-5 rounded-lg border border-slate-200 bg-white hover:border-slate-300 transition-colors space-y-4"
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono-tabular font-semibold text-[#168B74]" dir="ltr">
                        {app.referenceNumber ?? app.id.slice(0, 8)}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono-tabular font-bold text-[#102B46]">{app.assetSymbol}</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-500 font-mono-tabular" dir="ltr">
                        v{app.applicationVersion ?? 1}
                      </span>
                      {app.externalCertNumber && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span className="inline-flex items-center gap-1 text-slate-600 font-mono-tabular" dir="ltr">
                            <ShieldCheck className="w-3.5 h-3.5 text-[#168B74]" />
                            {app.externalCertNumber}
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-lg font-bold text-[#102B46]">{app.projectName}</h3>
                    <div className="text-xs text-slate-500 flex flex-wrap gap-3">
                      <span>
                        {isAr ? 'تاريخ التقديم:' : 'Submitted:'}{' '}
                        <span className="font-mono-tabular" dir="ltr">
                          {app.submittedAt ? String(app.submittedAt).slice(0, 10) : isAr ? 'مسودة غير مقدمة' : 'Unsubmitted Draft'}
                        </span>
                      </span>
                      <span>
                        {isAr ? 'نسبة الاكتمال:' : 'Completeness:'}{' '}
                        <span className="font-mono-tabular font-semibold text-[#102B46]">
                          {app.completionPercentage ?? 0}%
                        </span>
                      </span>
                      <span>
                        {isAr ? 'تقدم المحاور الخمسة:' : '5-Pillar Progress:'}{' '}
                        <span className="font-mono-tabular font-semibold text-[#168B74]">{completedPillars}/5</span>
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col sm:items-end gap-2">
                    <div
                      className={`text-xs font-semibold px-2.5 py-1 rounded border ${
                        st === 'APPROVED' || st === 'CONDITIONALLY_APPROVED'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : st === 'REJECTED' || st === 'ON_HOLD'
                            ? 'bg-rose-50 border-rose-200 text-rose-800'
                            : isActionNeeded
                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                              : 'bg-slate-50 border-slate-200 text-[#102B46]'
                      }`}
                    >
                      {stLabel}
                    </div>
                    {app.currentBlockerReason && (
                      <div className="flex items-start gap-1.5 text-[11px] text-rose-700 max-w-md">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{app.currentBlockerReason}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Five Pillar Snapshot */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  {(['SHARIA', 'TECHNICAL', 'LEGAL', 'SECURITY', 'MARKET_RISK'] as ListingPillarDomain[]).map((dom) => {
                    const pRow = app.pillars?.find((p) => p.pillar === dom);
                    const outcome = (pRow?.outcome ?? 'NOT_ASSESSED') as PillarAssessmentOutcome;
                    const pLabel = PHASE4_PILLAR_LABELS[dom][locale];
                    const oLabel = PHASE4_OUTCOME_LABELS[outcome]?.[locale] ?? outcome;
                    return (
                      <div key={dom} className="p-3 rounded-md bg-slate-50 border border-slate-200 space-y-1">
                        <div className="text-[11px] font-semibold text-[#102B46]">{pLabel}</div>
                        <div
                          className={`text-xs font-mono-tabular font-semibold ${
                            outcome === 'PASS'
                              ? 'text-[#168B74]'
                              : outcome === 'FAIL'
                                ? 'text-rose-700'
                                : outcome === 'PASS_WITH_CONDITIONS' || outcome === 'NEEDS_MORE_INFORMATION'
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                          }`}
                        >
                          {oLabel}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Action Links */}
                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenApplication(app.id, 'documents')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#102B46] bg-white border border-slate-300 hover:border-[#102B46] rounded-md"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{isAr ? 'المستندات' : 'Documents'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenApplication(app.id, 'responses')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#102B46] bg-white border border-slate-300 hover:border-[#102B46] rounded-md"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>{isAr ? 'الاستيضاحات والردود' : 'Clarifications & Responses'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenApplication(app.id, 'overview')}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#102B46] hover:bg-[#183b5e] rounded-md"
                  >
                    {isInternalView
                      ? isAr
                        ? 'فتح مساحة التقييم واللجنة'
                        : 'Open Review & Committee Workspace'
                      : st === 'DRAFT' || st === 'INCOMPLETE'
                        ? isAr
                          ? 'متابعة التعديل / التقديم'
                          : 'Resume Draft / Submit'
                        : isAr
                          ? 'عرض ملف الطلب الكامل'
                          : 'View Application Dossier'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
