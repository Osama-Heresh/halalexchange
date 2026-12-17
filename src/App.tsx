/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { onAuthStateChanged } from 'firebase/auth';
import { useCallback, useEffect, useState } from 'react';
import {
  auth,
  authFetch,
  logoutUser,
  parseAuthActionFromLocation,
  type ParsedAuthActionParams,
} from './lib/firebase.ts';
import { GovernanceBlueprintView } from './modules/admin-console/GovernanceBlueprintView.tsx';
import { AuthActionModal } from './modules/auth/AuthActionModal.tsx';
import { AuthModal } from './modules/auth/AuthModal.tsx';
import { CertificateRegistryView } from './modules/certificate-registry/CertificateRegistryView.tsx';
import { SpotDemoPortalView } from './modules/customer-portal/SpotDemoPortalView.tsx';
import { ProjectListingPortalView, type ListingRouteState } from './modules/project-listing-portal/ProjectListingPortalView.tsx';
import { PublicWebsiteView } from './modules/public-website/PublicWebsiteView.tsx';
import type {
  AuthenticatedSessionContext,
  LocaleCode,
  ModuleBoundaryId,
} from './shared/types/domain.ts';
import { InstitutionalShell } from './shared/ui/InstitutionalShell.tsx';

function parseListingSubRoute(path: string): ListingRouteState {
  if (path === '/portal/listings/new') {
    return { view: 'new' };
  }
  const suffix = path.slice('/portal/listings/'.length);
  if (!suffix) return { view: 'dashboard' };
  const parts = suffix.split('/').filter(Boolean);
  if (parts.length === 0) return { view: 'dashboard' };
  const applicationId = decodeURIComponent(parts[0]);
  if (parts[1] === 'documents') {
    return { view: 'detail', applicationId, subView: 'documents' };
  }
  if (parts[1] === 'responses') {
    return { view: 'detail', applicationId, subView: 'responses' };
  }
  return { view: 'detail', applicationId, subView: 'overview' };
}

function parseInitialRoute(): {
  module: ModuleBoundaryId;
  certId: string | null;
  listingRoute: ListingRouteState;
} {
  if (typeof window === 'undefined') {
    return { module: 'public-website', certId: null, listingRoute: { view: 'dashboard' } };
  }
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/certificates') {
    return { module: 'certificate-registry', certId: null, listingRoute: { view: 'dashboard' } };
  }
  if (path.startsWith('/certificates/')) {
    const id = decodeURIComponent(path.slice('/certificates/'.length));
    return { module: 'certificate-registry', certId: id || null, listingRoute: { view: 'dashboard' } };
  }
  if (path === '/portal/spot-demo') {
    return { module: 'customer-portal', certId: null, listingRoute: { view: 'dashboard' } };
  }
  if (path === '/portal/listings') {
    return { module: 'project-listing-portal', certId: null, listingRoute: { view: 'dashboard' } };
  }
  if (path.startsWith('/portal/listings/')) {
    return {
      module: 'project-listing-portal',
      certId: null,
      listingRoute: parseListingSubRoute(path),
    };
  }
  if (path === '/portal/governance') {
    return { module: 'admin-console', certId: null, listingRoute: { view: 'dashboard' } };
  }
  return { module: 'public-website', certId: null, listingRoute: { view: 'dashboard' } };
}

export default function App() {
  const initialRoute = parseInitialRoute();
  const [locale, setLocale] = useState<LocaleCode>('en');
  const [activeModule, setActiveModule] = useState<ModuleBoundaryId>(initialRoute.module);
  const [initialCertId, setInitialCertId] = useState<string | null>(initialRoute.certId);
  const [listingRouteState, setListingRouteState] = useState<ListingRouteState>(initialRoute.listingRoute);
  const [authSession, setAuthSession] = useState<AuthenticatedSessionContext | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | 'reset'>('login');
  const [authModalPrefillEmail, setAuthModalPrefillEmail] = useState('');
  const [authActionParams, setAuthActionParams] = useState<ParsedAuthActionParams | null>(() =>
    typeof window !== 'undefined' ? parseAuthActionFromLocation(window.location.search) : null,
  );

  const handleSelectModule = useCallback((id: ModuleBoundaryId) => {
    setActiveModule(id);
    if (id !== 'certificate-registry') {
      setInitialCertId(null);
    }
    if (id === 'project-listing-portal') {
      setListingRouteState({ view: 'dashboard' });
      if (typeof window !== 'undefined') {
        window.history.pushState({}, '', '/portal/listings');
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const parsed = parseInitialRoute();
      setActiveModule(parsed.module);
      setInitialCertId(parsed.certId);
      setListingRouteState(parsed.listingRoute);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  }, [locale]);

  // Capture action-code query params safely before cleaning them from the address bar
  useEffect(() => {
    if (!authActionParams || typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const hasActionQuery =
      url.searchParams.has('mode') ||
      url.searchParams.has('oobCode') ||
      url.searchParams.has('apiKey') ||
      url.searchParams.has('continueUrl');
    if (hasActionQuery) {
      url.searchParams.delete('mode');
      url.searchParams.delete('oobCode');
      url.searchParams.delete('apiKey');
      url.searchParams.delete('continueUrl');
      url.searchParams.delete('lang');
      const cleanedPath = `${url.pathname === '/auth/action' ? '/' : url.pathname}${url.search}${url.hash}`;
      window.history.replaceState({}, '', cleanedPath || '/');
    }
  }, [authActionParams]);

  const syncSessionFromServer = useCallback(async (): Promise<{ ok: boolean; errorMessage?: string }> => {
    if (!auth.currentUser) {
      setAuthSession(null);
      return { ok: false, errorMessage: 'No active Firebase user session.' };
    }
    try {
      const res = await authFetch('/api/v1/auth/me');
      const payload = await res.json();
      if (res.ok && payload.ok) {
        setAuthSession(payload.data);
        return { ok: true };
      }
      setAuthSession(null);
      return {
        ok: false,
        errorMessage: payload?.error?.message ?? 'Failed to synchronize session with PostgreSQL.',
      };
    } catch (err) {
      setAuthSession(null);
      return {
        ok: false,
        errorMessage: err instanceof Error ? err.message : 'Failed to reach authentication API.',
      };
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (firebaseUser) {
        void syncSessionFromServer();
      } else {
        setAuthSession(null);
      }
    });
    return () => unsubscribe();
  }, [syncSessionFromServer]);

  const handleToggleLocale = () => {
    setLocale((prev) => (prev === 'en' ? 'ar' : 'en'));
  };

  const handleLogout = async () => {
    await logoutUser();
    setAuthSession(null);
  };

  const openAuthModal = (mode: 'login' | 'register' | 'reset' = 'login', prefillEmail = '') => {
    setAuthModalMode(mode);
    setAuthModalPrefillEmail(prefillEmail);
    setAuthModalOpen(true);
  };

  return (
    <>
      <InstitutionalShell
        locale={locale}
        onToggleLocale={handleToggleLocale}
        activeModule={activeModule}
        onSelectModule={handleSelectModule}
        authSession={authSession}
        onOpenAuthModal={() => openAuthModal('login')}
        onLogout={handleLogout}
      >
        {activeModule === 'public-website' && (
          <PublicWebsiteView locale={locale} onNavigate={handleSelectModule} />
        )}
        {activeModule === 'certificate-registry' && (
          <CertificateRegistryView
            locale={locale}
            authSession={authSession}
            initialCertId={initialCertId}
          />
        )}
        {activeModule === 'customer-portal' && (
          <SpotDemoPortalView
            locale={locale}
            authSession={authSession}
            onOpenAuthModal={() => openAuthModal('login')}
          />
        )}
        {activeModule === 'project-listing-portal' && (
          <ProjectListingPortalView
            locale={locale}
            authSession={authSession}
            onOpenAuthModal={() => openAuthModal('login')}
            routeState={listingRouteState}
            onRouteStateChange={setListingRouteState}
          />
        )}
        {(activeModule === 'admin-console' || activeModule === 'compliance-audit') && (
          <GovernanceBlueprintView
            locale={locale}
            authSession={authSession}
            onOpenAuthModal={() => openAuthModal('login')}
          />
        )}
      </InstitutionalShell>

      <AuthModal
        locale={locale}
        isOpen={authModalOpen}
        initialMode={authModalMode}
        initialEmail={authModalPrefillEmail}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={syncSessionFromServer}
      />

      <AuthActionModal
        locale={locale}
        actionParams={authActionParams}
        onClose={() => setAuthActionParams(null)}
        onAuthenticated={syncSessionFromServer}
        onOpenAuthModal={(mode, prefillEmail) => openAuthModal(mode, prefillEmail)}
      />
    </>
  );
}
