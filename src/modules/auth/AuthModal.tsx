import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  formatFirebaseAuthError,
  loginWithEmailPassword,
  registerWithEmailPassword,
  requestPasswordReset,
  signInWithGoogle,
} from '../../lib/firebase.ts';
import type { LocaleCode } from '../../shared/types/domain.ts';

export interface SessionSyncResult {
  ok: boolean;
  errorMessage?: string;
}

interface AuthModalProps {
  locale: LocaleCode;
  isOpen: boolean;
  initialMode?: 'login' | 'register' | 'reset';
  initialEmail?: string;
  onClose: () => void;
  onAuthenticated: () => Promise<SessionSyncResult>;
}

export function AuthModal({
  locale,
  isOpen,
  initialMode = 'login',
  initialEmail = '',
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      if (initialEmail) {
        setEmail(initialEmail);
      }
      setError(null);
      setSuccessMsg(null);
    }
  }, [isOpen, initialMode, initialEmail]);

  if (!isOpen) return null;

  const isAr = locale === 'ar';

  async function handleGoogleSignIn() {
    setGoogleLoading(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await signInWithGoogle();
      const syncResult = await onAuthenticated();
      if (!syncResult.ok) {
        setError(syncResult.errorMessage ?? 'Failed to synchronize session.');
        return;
      }
      onClose();
    } catch (err) {
      setError(formatFirebaseAuthError(err, locale).message);
    } finally {
      setGoogleLoading(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccessMsg(null);

    try {
      if (mode === 'login') {
        await loginWithEmailPassword(email, password);
        const syncResult = await onAuthenticated();
        if (!syncResult.ok) {
          setError(syncResult.errorMessage ?? 'Failed to synchronize session.');
          return;
        }
        onClose();
      } else if (mode === 'register') {
        await registerWithEmailPassword(email, password, fullName);
        setSuccessMsg(
          isAr
            ? 'تم إنشاء الحساب وإرسال رابط التحقق إلى بريدك الإلكتروني.'
            : 'Account created and verification email dispatched. Syncing session...',
        );
        const syncResult = await onAuthenticated();
        if (!syncResult.ok) {
          setError(syncResult.errorMessage ?? 'Failed to synchronize session.');
        }
      } else {
        await requestPasswordReset(email);
        setSuccessMsg(
          isAr
            ? 'تم إرسال طلب إعادة تعيين كلمة المرور إلى بريدك الإلكتروني. ملاحظة: يتطلب إتمام الاستعادة بكلمة مرور تفعيل موفّر Email/Password في Firebase Console، أو يمكنك الدخول مباشرة عبر Google إذا كان البريد مرتبطاً بحساب Google.'
            : 'Password reset link dispatched if the account supports password recovery. Note: completing a password reset requires Email/Password sign-in to be enabled in Firebase Console; Google-linked accounts can sign in directly above with "Continue with Google".',
        );
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err, locale).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#102B46]/50 p-4"
    >
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 id="auth-modal-title" className="text-lg font-bold text-[#102B46]">
            {mode === 'login'
              ? isAr
                ? 'تسجيل الدخول المؤسسي'
                : 'Institutional Sign In'
              : mode === 'register'
                ? isAr
                  ? 'تسجيل حساب جديد'
                  : 'Create Verified Account'
                : isAr
                  ? 'إعادة تعيين كلمة المرور'
                  : 'Reset Password'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="p-2 text-slate-400 hover:text-[#102B46] rounded-md"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Google Sign-In (Active provisioned OAuth provider) */}
        <button
          type="button"
          disabled={googleLoading || loading}
          onClick={handleGoogleSignIn}
          className="w-full py-2.5 px-4 text-sm font-semibold text-[#102B46] bg-white border border-slate-300 hover:border-[#102B46] hover:bg-slate-50 disabled:opacity-50 rounded-md transition-colors flex items-center justify-center gap-2.5 whitespace-nowrap"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="w-4 h-4 shrink-0">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
          <span>
            {googleLoading
              ? isAr
                ? 'جاري الاتصال بـ Google...'
                : 'Connecting to Google...'
              : isAr
                ? 'المتابعة عبر Google'
                : 'Continue with Google'}
          </span>
        </button>

        <div className="relative flex items-center">
          <div className="grow border-t border-slate-200" />
          <span className="shrink px-3 text-[11px] font-medium text-slate-500">
            {isAr ? 'أو بالبريد الإلكتروني وكلمة المرور' : 'or use email & password'}
          </span>
          <div className="grow border-t border-slate-200" />
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
              setSuccessMsg(null);
            }}
            className={`py-1.5 rounded whitespace-nowrap ${mode === 'login' ? 'bg-white text-[#102B46] shadow-sm' : 'text-slate-600'}`}
          >
            {isAr ? 'دخول' : 'Sign In'}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
              setSuccessMsg(null);
            }}
            className={`py-1.5 rounded whitespace-nowrap ${mode === 'register' ? 'bg-white text-[#102B46] shadow-sm' : 'text-slate-600'}`}
          >
            {isAr ? 'تسجيل' : 'Register'}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('reset');
              setError(null);
              setSuccessMsg(null);
            }}
            className={`py-1.5 rounded whitespace-nowrap ${mode === 'reset' ? 'bg-white text-[#102B46] shadow-sm' : 'text-slate-600'}`}
          >
            {isAr ? 'استعادة' : 'Reset'}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div className="space-y-1">
              <label htmlFor="auth-full-name" className="block text-xs font-medium text-slate-600">
                {isAr ? 'الاسم الكامل' : 'Full Name'}
              </label>
              <input
                id="auth-full-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#168B74]"
              />
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="auth-email" className="block text-xs font-medium text-slate-600">
              {isAr ? 'البريد الإلكتروني' : 'Email Address'}
            </label>
            <input
              id="auth-email"
              type="email"
              required
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#168B74]"
            />
          </div>

          {mode !== 'reset' && (
            <div className="space-y-1">
              <label htmlFor="auth-password" className="block text-xs font-medium text-slate-600">
                {isAr ? 'كلمة المرور' : 'Password'}
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={8}
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#168B74]"
              />
            </div>
          )}

          {error && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-[#102B46] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#168B74] shrink-0 mt-0.5" />
              <span className="leading-relaxed">{successMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || googleLoading}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#168B74] hover:bg-[#12735f] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
          >
            {loading
              ? isAr
                ? 'جاري التنفيذ...'
                : 'Processing...'
              : mode === 'login'
                ? isAr
                  ? 'تسجيل الدخول'
                  : 'Sign In'
                : mode === 'register'
                  ? isAr
                    ? 'إنشاء الحساب'
                    : 'Register Account'
                  : isAr
                    ? 'إرسال رابط الاستعادة'
                    : 'Send Reset Email'}
          </button>
        </form>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          {isAr
            ? 'يتم التحقق من الجلسات عبر Firebase Authentication وتُستمد الأدوار حصراً من قاعدة بيانات PostgreSQL.'
            : 'Sessions are verified via Firebase ID tokens. Roles and permissions are enforced exclusively by PostgreSQL RBAC.'}
        </p>
      </div>
    </div>
  );
}
