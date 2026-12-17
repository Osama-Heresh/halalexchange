import { Lock, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { authFetch } from '../../lib/firebase.ts';
import { TRANSLATIONS } from '../../shared/i18n/translations.ts';
import type {
  AppNotificationRecord,
  AuthenticatedSessionContext,
  ListingApplicationRecord,
  ListingBeneficialOwnerRecord,
  ListingJurisdictionRecord,
  ListingTeamMemberRecord,
  LocaleCode,
} from '../../shared/types/domain.ts';
import { ApplicantDashboard } from './ApplicantDashboard.tsx';
import {
  ApplicationDetailWorkspace,
  type ApplicationWorkspaceTab,
} from './ApplicationDetailWorkspace.tsx';
import { ApplicationWizard13 } from './ApplicationWizard13.tsx';

export interface ListingRouteState {
  view: 'dashboard' | 'new' | 'detail';
  applicationId?: string;
  subView?: 'overview' | 'documents' | 'responses';
}

interface ProjectListingPortalViewProps {
  locale: LocaleCode;
  authSession: AuthenticatedSessionContext | null;
  onOpenAuthModal: () => void;
  routeState?: ListingRouteState;
  onRouteStateChange?: (next: ListingRouteState) => void;
}

export function ProjectListingPortalView({
  locale,
  authSession,
  onOpenAuthModal,
  routeState,
  onRouteStateChange,
}: ProjectListingPortalViewProps) {
  const t = TRANSLATIONS[locale];
  const isAr = locale === 'ar';

  const [internalRoute, setInternalRoute] = useState<ListingRouteState>(
    routeState ?? { view: 'dashboard' },
  );
  const currentRoute = routeState ?? internalRoute;

  const navigateListingRoute = useCallback(
    (next: ListingRouteState) => {
      setInternalRoute(next);
      onRouteStateChange?.(next);
      if (typeof window !== 'undefined') {
        let nextPath = '/portal/listings';
        if (next.view === 'new') {
          nextPath = '/portal/listings/new';
        } else if (next.view === 'detail' && next.applicationId) {
          if (next.subView === 'documents') {
            nextPath = `/portal/listings/${encodeURIComponent(next.applicationId)}/documents`;
          } else if (next.subView === 'responses') {
            nextPath = `/portal/listings/${encodeURIComponent(next.applicationId)}/responses`;
          } else {
            nextPath = `/portal/listings/${encodeURIComponent(next.applicationId)}`;
          }
        }
        if (window.location.pathname !== nextPath) {
          window.history.pushState({}, '', nextPath);
        }
      }
    },
    [onRouteStateChange],
  );

  const [applications, setApplications] = useState<ListingApplicationRecord[]>([]);
  const [notifications, setNotifications] = useState<AppNotificationRecord[]>([]);
  const [isInternalView, setIsInternalView] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Resume draft context when switching from Detail -> Wizard
  const [draftSeed, setDraftSeed] = useState<{
    application: ListingApplicationRecord;
    teamMembers: ListingTeamMemberRecord[];
    beneficialOwners: ListingBeneficialOwnerRecord[];
    jurisdictions: ListingJurisdictionRecord[];
    documents: Array<{ id: string; originalFileName: string; sectionKey: string; sha256Digest: string }>;
  } | null>(null);

  const isAuthorized = Boolean(
    authSession &&
      (authSession.permissions.includes('listing:read') ||
        authSession.permissions.includes('listing:create') ||
        authSession.permissions.includes('listing:submit') ||
        authSession.permissions.includes('listing:admin') ||
        authSession.permissions.includes('listing:screen') ||
        authSession.permissions.includes('listing:committee:review') ||
        authSession.permissions.includes('listing:committee:decide') ||
        authSession.permissions.some((p) => p.startsWith('listing:pillar:'))),
  );

  const loadPortalData = useCallback(async () => {
    if (!authSession || !isAuthorized) return;
    setLoading(true);
    setError(null);
    try {
      const [appsRes, notifRes] = await Promise.all([
        authFetch('/api/v1/listings/applications'),
        authFetch('/api/v1/notifications'),
      ]);
      const [appsPayload, notifPayload] = await Promise.all([appsRes.json(), notifRes.json()]);

      if (!appsRes.ok || !appsPayload.ok) {
        throw new Error(appsPayload?.error?.message ?? 'Unable to load listing applications.');
      }
      setApplications(appsPayload.data.items ?? []);
      setIsInternalView(Boolean(appsPayload.data.isInternalView));
      if (notifRes.ok && notifPayload.ok) {
        setNotifications(notifPayload.data.items ?? []);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [authSession, isAuthorized]);

  useEffect(() => {
    if (!authSession || !isAuthorized) {
      setApplications([]);
      setNotifications([]);
      return;
    }
    void loadPortalData();
  }, [authSession, isAuthorized, loadPortalData]);

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Phase 4 Institutional Portal Header */}
      <div className="space-y-2 max-w-4xl">
        <div className="text-xs font-semibold text-[#168B74]">
          {isAr
            ? 'المرحلة 4 · حوكمة إدراج الأصول الرقمية · الوضع التجريبي DEMO_ONLY'
            : 'Phase 4 · Five-Pillar Due Diligence & Listing Governance · DEMO_ONLY'}
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#102B46]">
          {t.listingsHeading}
        </h1>
        <p className="text-sm sm:text-base text-slate-600 leading-relaxed">{t.listingsLead}</p>
        <p className="text-xs font-medium text-[#168B74] pt-0.5">{t.listingsRuleNote}</p>
      </div>

      {!authSession ? (
        <div className="p-8 rounded-lg border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <Lock className="w-5 h-5 text-[#102B46] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[#102B46]">
                {isAr ? 'مطلوب تسجيل الدخول الموثق' : 'Verified Authentication Required'}
              </h2>
              <p className="text-sm text-slate-600">
                {isAr
                  ? 'يرجى تسجيل الدخول بحساب مقدم طلب مشروع أو مراجع معتمد للوصول إلى بوابة الإدراج والعناية الواجبة.'
                  : 'Sign in with a verified project applicant or internal reviewer account to access organization-isolated applications and 5-pillar due diligence.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#168B74] hover:bg-[#12735f] rounded-md whitespace-nowrap self-start sm:self-auto"
          >
            {isAr ? 'تسجيل الدخول' : 'Sign In'}
          </button>
        </div>
      ) : !isAuthorized ? (
        <div className="p-8 rounded-lg border border-slate-200 bg-slate-50 flex items-start gap-4">
          <Lock className="w-5 h-5 text-[#102B46] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#102B46]">{t.accessRestrictedTitle}</h2>
            <p className="text-sm text-slate-600">{t.accessRestrictedBody}</p>
          </div>
        </div>
      ) : error ? (
        <div className="p-4 rounded-md border border-red-200 bg-red-50 text-sm text-red-800">{error}</div>
      ) : loading && currentRoute.view === 'dashboard' && applications.length === 0 ? (
        <div className="p-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-[#168B74]" />
          <span>{isAr ? 'جاري تحميل بوابة طلبات الإدراج...' : 'Loading listing applications...'}</span>
        </div>
      ) : currentRoute.view === 'new' ? (
        <ApplicationWizard13
          locale={locale}
          existingApplication={draftSeed?.application ?? null}
          existingTeams={draftSeed?.teamMembers ?? []}
          existingUbos={draftSeed?.beneficialOwners ?? []}
          existingJurisdictions={draftSeed?.jurisdictions ?? []}
          existingDocs={draftSeed?.documents ?? []}
          onBack={() => {
            setDraftSeed(null);
            navigateListingRoute({ view: 'dashboard' });
          }}
          onSavedOrSubmitted={async (savedAppId) => {
            await loadPortalData();
            setDraftSeed(null);
            navigateListingRoute({ view: 'detail', applicationId: savedAppId, subView: 'overview' });
          }}
        />
      ) : currentRoute.view === 'detail' && currentRoute.applicationId ? (
        <ApplicationDetailWorkspace
          locale={locale}
          authSession={authSession}
          applicationId={currentRoute.applicationId}
          initialTab={currentRoute.subView ?? 'overview'}
          onTabChange={(tab: ApplicationWorkspaceTab) => {
            if (tab === 'overview' || tab === 'documents' || tab === 'responses') {
              navigateListingRoute({
                view: 'detail',
                applicationId: currentRoute.applicationId,
                subView: tab,
              });
            }
          }}
          onBack={() => {
            void loadPortalData();
            navigateListingRoute({ view: 'dashboard' });
          }}
          onResumeDraft={(detailPayload) => {
            setDraftSeed({
              application: detailPayload.application,
              teamMembers: detailPayload.teamMembers,
              beneficialOwners: detailPayload.beneficialOwners,
              jurisdictions: detailPayload.jurisdictions,
              documents: detailPayload.documents,
            });
            navigateListingRoute({ view: 'new' });
          }}
        />
      ) : (
        <ApplicantDashboard
          locale={locale}
          authSession={authSession}
          applications={applications}
          notifications={notifications}
          isInternalView={isInternalView}
          onRefresh={loadPortalData}
          onCreateNew={() => {
            setDraftSeed(null);
            navigateListingRoute({ view: 'new' });
          }}
          onOpenApplication={(appId, subView = 'overview') => {
            navigateListingRoute({ view: 'detail', applicationId: appId, subView });
          }}
        />
      )}
    </div>
  );
}
