import { AlertCircle, CheckCircle2, KeyRound, MailCheck, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  applyEmailVerificationCode,
  auth,
  confirmResetPassword,
  formatFirebaseAuthError,
  signInWithGoogle,
  verifyResetPasswordCode,
  type FormattedFirebaseAuthError,
  type ParsedAuthActionParams,
} from '../../lib/firebase.ts';
import type { LocaleCode } from '../../shared/types/domain.ts';
import type { SessionSyncResult } from './AuthModal.tsx';

interface AuthActionModalProps {
  locale: LocaleCode;
  actionParams: ParsedAuthActionParams | null;
  onClose: () => void;
  onAuthenticated: () => Promise<SessionSyncResult>;
  onOpenAuthModal: (mode: 'login' | 'reset', prefillEmail?: string) => void;
}

type ActionStage = 'verifying' | 'ready' | 'submitting' | 'success' | 'error';

interface CachedActionResult {
  key: string;
  promise: Promise<{ mode: ParsedAuthActionParams['mode']; email: string }>;
}

export function AuthActionModal({
  locale,
  actionParams,
  onClose,
  onAuthenticated,
  onOpenAuthModal,
}: AuthActionModalProps) {
  const [stage, setStage] = useState<ActionStage>('verifying');
  const [verifiedEmail, setVerifiedEmail] = useState<string>('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [actionError, setActionError] = useState<FormattedFirebaseAuthError | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);

  // Single-flight cache prevents StrictMode double-effects from verifying or consuming an oobCode twice
  const inFlightActionRef = useRef<CachedActionResult | null>(null);

  const isAr = locale === 'ar';

  useEffect(() => {
    if (!actionParams) return;

    const actionKey = `${actionParams.mode}:${actionParams.oobCode}`;
    if (!inFlightActionRef.current || inFlightActionRef.current.key !== actionKey) {
      const promise = (async () => {
        if (actionParams.mode === 'resetPassword') {
          // verifyPasswordResetCode validates the code and returns the email WITHOUT consuming it
          const email = await verifyResetPasswordCode(actionParams.oobCode);
          return { mode: actionParams.mode, email };
        }
        await applyEmailVerificationCode(actionParams.oobCode);
        if (auth.currentUser) {
          await auth.currentUser.reload();
          await auth.currentUser.getIdToken(true);
          await onAuthenticated();
        }
        return { mode: actionParams.mode, email: auth.currentUser?.email ?? '' };
      })();

      inFlightActionRef.current = { key: actionKey, promise };
    }

    let cancelled = false;
    setStage('verifying');
    setActionError(null);
    setVerifiedEmail('');
    setNewPassword('');
    setConfirmPassword('');

    inFlightActionRef.current.promise
      .then((result) => {
        if (cancelled) return;
        setVerifiedEmail(result.email);
        setStage(result.mode === 'resetPassword' ? 'ready' : 'success');
      })
      .catch((err) => {
        if (cancelled) return;
        setActionError(formatFirebaseAuthError(err, locale));
        setStage('error');
      });

    return () => {
      cancelled = true;
    };
  }, [actionParams, locale, onAuthenticated]);

  if (!actionParams) return null;

  async function handleConfirmReset(e: FormEvent) {
    e.preventDefault();
    if (!actionParams || stage === 'submitting') return;

    if (newPassword.length < 8) {
      setActionError({
        code: 'auth/weak-password',
        isPasswordLoginDisabled: false,
        message: isAr
          ? 'يجب أن تتكون كلمة المرور الجديدة من 8 أحرف على الأقل.'
          : 'New password must be at least 8 characters long.',
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      setActionError({
        code: 'auth/password-mismatch',
        isPasswordLoginDisabled: false,
        message: isAr
          ? 'كلمتا المرور غير متطابقتين. يرجى التحقق والمحاولة مرة أخرى.'
          : 'Passwords do not match. Please re-enter both fields.',
      });
      return;
    }

    setStage('submitting');
    setActionError(null);

    try {
      await confirmResetPassword(actionParams.oobCode, newPassword);
      setStage('success');
    } catch (err) {
      setActionError(formatFirebaseAuthError(err, locale));
      setStage('error');
    }
  }

  async function handleGoogleSignIn() {
    setGoogleBusy(true);
    setActionError(null);
    try {
      await signInWithGoogle();
      const syncResult = await onAuthenticated();
      if (!syncResult.ok) {
        setActionError({
          code: 'auth/session-sync-failed',
          isPasswordLoginDisabled: false,
          message: syncResult.errorMessage ?? 'Failed to synchronize session with PostgreSQL.',
        });
        return;
      }
      onClose();
    } catch (err) {
      setActionError(formatFirebaseAuthError(err, locale));
    } finally {
      setGoogleBusy(false);
    }
  }

  const isResetMode = actionParams.mode === 'resetPassword';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-action-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#102B46]/55 p-4"
    >
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            {isResetMode ? (
              <KeyRound className="w-5 h-5 text-[#168B74]" />
            ) : (
              <MailCheck className="w-5 h-5 text-[#168B74]" />
            )}
            <h2 id="auth-action-modal-title" className="text-lg font-bold text-[#102B46]">
              {isResetMode
                ? isAr
                  ? 'إكمال إعادة تعيين كلمة المرور'
                  : 'Complete Password Reset'
                : isAr
                  ? 'تأكيد البريد الإلكتروني'
                  : 'Verify Email Address'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق نافذة استعادة الحساب' : 'Close account action modal'}
            className="p-2 text-slate-400 hover:text-[#102B46] rounded-md"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {stage === 'verifying' && (
          <div className="py-6 text-center space-y-2">
            <p className="text-sm font-medium text-[#102B46]">
              {isAr ? 'جاري التحقق من صلاحية رمز الأمان...' : 'Verifying security action code...'}
            </p>
            <p className="text-xs text-slate-500">
              {isAr
                ? 'يتم التحقق عبر Firebase Authentication دون استهلاك الرمز قبل تأكيدك.'
                : 'Validating your Firebase action code securely before proceeding.'}
            </p>
          </div>
        )}

        {(stage === 'ready' || stage === 'submitting') && isResetMode && (
          <form onSubmit={handleConfirmReset} className="space-y-4">
            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700">
              <span className="text-slate-500">
                {isAr ? 'الحساب المستهدف: ' : 'Verified account: '}
              </span>
              <strong className="text-[#102B46]" dir="ltr">
                {verifiedEmail}
              </strong>
            </div>

            <div className="space-y-1">
              <label htmlFor="reset-new-password" className="block text-xs font-medium text-slate-600">
                {isAr ? 'كلمة المرور الجديدة' : 'New Password'}
              </label>
              <input
                id="reset-new-password"
                type="password"
                required
                minLength={8}
                dir="ltr"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#168B74]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="reset-confirm-password" className="block text-xs font-medium text-slate-600">
                {isAr ? 'تأكيد كلمة المرور الجديدة' : 'Confirm New Password'}
              </label>
              <input
                id="reset-confirm-password"
                type="password"
                required
                minLength={8}
                dir="ltr"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#168B74]"
              />
            </div>

            {actionError && (
              <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{actionError.message}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={stage === 'submitting'}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#168B74] hover:bg-[#12735f] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
            >
              {stage === 'submitting'
                ? isAr
                  ? 'جاري حفظ كلمة المرور...'
                  : 'Updating Password...'
                : isAr
                  ? 'تأكيد كلمة المرور الجديدة'
                  : 'Confirm New Password'}
            </button>
          </form>
        )}

        {stage === 'success' && (
          <div className="space-y-4">
            <div className="p-4 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-[#102B46] flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-[#168B74] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-sm">
                  {isResetMode
                    ? isAr
                      ? 'تم تحديث كلمة المرور بنجاح'
                      : 'Password Updated Successfully'
                    : isAr
                      ? 'تم تأكيد البريد الإلكتروني بنجاح'
                      : 'Email Address Verified'}
                </p>
                <p className="text-slate-700 leading-relaxed">
                  {isResetMode
                    ? isAr
                      ? 'يمكنك الآن تسجيل الدخول بكلمة المرور الجديدة ومزامنة صلاحيات حسابك في PostgreSQL.'
                      : 'You can now sign in with your new password. Your verified session will synchronize with PostgreSQL RBAC.'
                    : isAr
                      ? 'تم تأكيد بريدك الإلكتروني في Firebase Authentication وتحديث الجلسة.'
                      : 'Your email verification is complete and your account state has been refreshed.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              {actionParams.continueUrl && (
                <a
                  href={actionParams.continueUrl}
                  className="px-4 py-2 text-xs font-semibold text-[#102B46] border border-slate-300 hover:border-[#102B46] rounded-md whitespace-nowrap"
                >
                  {isAr ? 'متابعة' : 'Continue'}
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (isResetMode) {
                    onOpenAuthModal('login', verifiedEmail || undefined);
                  }
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#168B74] hover:bg-[#12735f] rounded-md whitespace-nowrap"
              >
                {isResetMode
                  ? isAr
                    ? 'تسجيل الدخول الآن'
                    : 'Sign In Now'
                  : isAr
                    ? 'العودة إلى المنصة'
                    : 'Return to Platform'}
              </button>
            </div>
          </div>
        )}

        {stage === 'error' && actionError && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              <div className="space-y-1.5 leading-relaxed">
                <p className="font-semibold">
                  {actionError.isPasswordLoginDisabled
                    ? isAr
                      ? 'خدمة كلمة المرور معطّلة في إعدادات Firebase'
                      : 'Email/Password Provider Disabled in Firebase'
                    : isAr
                      ? 'تعذر إكمال التحقق من الرابط'
                      : 'Unable to Complete Action Link'}
                </p>
                <p>{actionError.message}</p>
              </div>
            </div>

            <div className="space-y-2.5">
              {actionError.isPasswordLoginDisabled && (
                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={handleGoogleSignIn}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#102B46] hover:bg-[#183b5e] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
                >
                  {googleBusy
                    ? isAr
                      ? 'جاري تسجيل الدخول عبر Google...'
                      : 'Signing in with Google...'
                    : isAr
                      ? 'المتابعة عبر Google'
                      : 'Continue with Google'}
                </button>
              )}

              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuthModal('reset');
                  }}
                  className="flex-1 py-2 px-3 text-xs font-semibold text-[#102B46] border border-slate-300 hover:border-[#102B46] rounded-md whitespace-nowrap"
                >
                  {isAr ? 'طلب رابط استعادة جديد' : 'Request New Reset Link'}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="py-2 px-4 text-xs font-medium text-slate-600 hover:text-[#102B46] rounded-md whitespace-nowrap"
                >
                  {isAr ? 'إغلاق' : 'Close'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
