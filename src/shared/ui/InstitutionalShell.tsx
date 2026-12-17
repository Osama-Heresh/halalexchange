import { LogIn, LogOut, MailWarning, Menu, ShieldAlert, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { resendVerificationEmail } from '../../lib/firebase.ts';
import { ROLE_LABELS, TRANSLATIONS } from '../i18n/translations.ts';
import type {
  AuthenticatedSessionContext,
  LocaleCode,
  ModuleBoundaryId,
} from '../types/domain.ts';

interface InstitutionalShellProps {
  locale: LocaleCode;
  onToggleLocale: () => void;
  activeModule: ModuleBoundaryId;
  onSelectModule: (id: ModuleBoundaryId) => void;
  authSession: AuthenticatedSessionContext | null;
  onOpenAuthModal: () => void;
  onLogout: () => void;
  children: ReactNode;
}

export function InstitutionalShell({
  locale,
  onToggleLocale,
  activeModule,
  onSelectModule,
  authSession,
  onOpenAuthModal,
  onLogout,
  children,
}: InstitutionalShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  const t = TRANSLATIONS[locale];
  const isAr = locale === 'ar';

  async function handleResendVerification() {
    try {
      await resendVerificationEmail();
      setVerificationSent(true);
    } catch {
      setVerificationSent(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#102B46]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onSelectModule('public-website')}
            className="text-lg font-bold tracking-tight text-[#102B46] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168B74]"
          >
            {t.brandName}
          </button>

          <nav aria-label="Primary" className="hidden md:flex items-center gap-6">
            {t.navItems.map((item) => {
              const isActive = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectModule(item.id)}
                  className={`py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                    isActive
                      ? 'text-[#102B46] border-[#168B74]'
                      : 'text-slate-600 border-transparent hover:text-[#102B46] hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onToggleLocale}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#102B46] hover:bg-[#183b5e] rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168B74]"
            >
              {t.switchLanguageLabel}
            </button>
            <button
              type="button"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 text-[#102B46] border border-slate-200 rounded-md"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav className="md:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-1">
            {t.navItems.map((item) => {
              const isActive = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectModule(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`block w-full text-start px-3 py-2.5 text-sm font-medium rounded-md ${
                    isActive ? 'bg-slate-100 text-[#102B46] font-semibold' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        )}
      </header>

      {/* DEMO Mode Notice + Authenticated Session Toolbar (Zero Role-Preview Selector) */}
      <div className="bg-slate-50 border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 text-xs text-slate-700">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
            <p className="leading-relaxed">
              <strong className="font-semibold text-[#102B46]">{t.demoBannerTitle}:</strong>{' '}
              <span>{t.demoBannerBody}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0 text-xs">
            {authSession ? (
              <>
                <span className="text-slate-600" dir="ltr">
                  {authSession.user.email}
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="font-semibold text-[#168B74]">
                  {authSession.roles.map((r) => ROLE_LABELS[r]?.[locale] ?? r).join(', ')}
                </span>
                {!authSession.user.emailVerified && (
                  <button
                    type="button"
                    onClick={handleResendVerification}
                    className="inline-flex items-center gap-1 text-amber-800 hover:underline font-medium"
                  >
                    <MailWarning className="w-3.5 h-3.5" />
                    <span>
                      {verificationSent
                        ? isAr
                          ? 'تم إرسال التحقق'
                          : 'Verification Sent'
                        : isAr
                          ? 'تأكيد البريد'
                          : 'Verify Email'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white hover:border-[#102B46] text-[#102B46] font-medium rounded-md whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{isAr ? 'خروج' : 'Sign Out'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onOpenAuthModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#168B74] hover:bg-[#12735f] text-white font-semibold rounded-md whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{isAr ? 'تسجيل الدخول / حساب جديد' : 'Sign In / Register'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-slate-200 bg-white mt-16">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <p>{t.footerLegal}</p>
          <p className="font-medium text-slate-600">{t.footerScope}</p>
        </div>
      </footer>
    </div>
  );
}
