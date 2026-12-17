import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  applyActionCode,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  verifyPasswordResetCode,
  type ActionCodeSettings,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { LocaleCode } from '../shared/types/domain.ts';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({
  prompt: 'select_account',
});

export type SupportedAuthActionMode = 'resetPassword' | 'verifyEmail' | 'recoverEmail';

export interface ParsedAuthActionParams {
  mode: SupportedAuthActionMode;
  oobCode: string;
  continueUrl: string | null;
}

export interface FormattedFirebaseAuthError {
  code: string;
  message: string;
  isPasswordLoginDisabled: boolean;
}

function buildActionCodeSettings(): ActionCodeSettings | undefined {
  if (typeof window === 'undefined') return undefined;
  const origin = window.location.origin;
  if (!origin || origin === 'null') return undefined;
  return {
    url: `${origin}/`,
    handleCodeInApp: false,
  };
}

export function validateSafeContinueUrl(rawUrl: string | null): string | null {
  if (!rawUrl || typeof window === 'undefined') return null;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const allowedHosts = new Set<string>([
      window.location.hostname,
      firebaseConfig.authDomain,
      `${firebaseConfig.projectId}.web.app`,
      `${firebaseConfig.projectId}.firebaseapp.com`,
    ]);
    if (!allowedHosts.has(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function parseAuthActionFromLocation(searchString: string): ParsedAuthActionParams | null {
  if (!searchString) return null;
  const params = new URLSearchParams(searchString);
  const mode = params.get('mode');
  const oobCode = params.get('oobCode')?.trim() ?? '';
  if (!oobCode) return null;
  if (mode !== 'resetPassword' && mode !== 'verifyEmail' && mode !== 'recoverEmail') {
    return null;
  }
  return {
    mode,
    oobCode,
    continueUrl: validateSafeContinueUrl(params.get('continueUrl')),
  };
}

export function extractFirebaseErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && code.trim()) {
      return code.trim();
    }
  }
  if (err instanceof Error) {
    const match = err.message.match(/\((auth\/[a-z0-9-]+)\)/i);
    if (match?.[1]) return match[1];
    if (err.message.includes('PASSWORD_LOGIN_DISABLED')) return 'auth/operation-not-allowed';
  }
  return 'auth/unknown';
}

export function formatFirebaseAuthError(
  err: unknown,
  locale: LocaleCode,
): FormattedFirebaseAuthError {
  const isAr = locale === 'ar';
  const code = extractFirebaseErrorCode(err);

  switch (code) {
    case 'auth/operation-not-allowed':
      return {
        code,
        isPasswordLoginDisabled: true,
        message: isAr
          ? 'تسجيل الدخول وإعادة تعيين كلمة المرور بالبريد الإلكتروني غير مفعّلين حالياً في إعدادات مشروع Firebase. استخدم "المتابعة عبر Google" للحسابات المرتبطة بـ Google، أو فعّل موفّر Email/Password في Firebase Console.'
          : 'Email/Password sign-in and password reset are currently disabled in Firebase Authentication for this project. Use "Continue with Google" to sign in, or enable the Email/Password provider in Firebase Console (Authentication -> Sign-in method).',
      };
    case 'auth/expired-action-code':
      return {
        code,
        isPasswordLoginDisabled: false,
        message: isAr
          ? 'انتهت صلاحية رابط إعادة تعيين كلمة المرور. يرجى طلب رابط جديد.'
          : 'This password reset link has expired. Please request a new reset email.',
      };
    case 'auth/invalid-action-code':
      return {
        code,
        isPasswordLoginDisabled: false,
        message: isAr
          ? 'رابط التحقق أو إعادة التعيين غير صالح أو تم استخدامه مسبقاً. يرجى طلب رابط جديد.'
          : 'This action link is invalid or has already been used. Please request a new reset email.',
      };
    case 'auth/email-already-in-use':
      return {
        code,
        isPasswordLoginDisabled: false,
        message: isAr
          ? 'هذا البريد الإلكتروني مسجل مسبقاً. جرّب المتابعة عبر Google أو تسجيل الدخول.'
          : 'This email address is already registered. Try signing in with Google or using Sign In.',
      };
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        code,
        isPasswordLoginDisabled: false,
        message: isAr
          ? 'بيانات الدخول غير صحيحة أو أن الحساب مرتبط بتسجيل الدخول عبر Google.'
          : 'Invalid email or password, or this account signs in via Google.',
      };
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return {
        code,
        isPasswordLoginDisabled: false,
        message: isAr
          ? 'كلمة المرور ضعيفة جداً. يجب أن تكون 8 أحرف على الأقل وتستوفي متطلبات الأمان.'
          : 'Password is too weak. Use at least 8 characters meeting security requirements.',
      };
    case 'auth/popup-closed-by-user':
      return {
        code,
        isPasswordLoginDisabled: false,
        message: isAr
          ? 'تم إغلاق نافذة تسجيل الدخول عبر Google قبل إتمام العملية.'
          : 'Google sign-in popup was closed before completing authentication.',
      };
    case 'auth/popup-blocked':
      return {
        code,
        isPasswordLoginDisabled: false,
        message: isAr
          ? 'قام المتصفح بحظر نافذة تسجيل الدخول المنبثقة. يرجى السماح بالنوافذ المنبثقة والمحاولة مرة أخرى.'
          : 'Sign-in popup was blocked by the browser. Please allow popups for this site and retry.',
      };
    case 'auth/too-many-requests':
      return {
        code,
        isPasswordLoginDisabled: false,
        message: isAr
          ? 'تم إرسال عدد كبير من الطلبات. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.'
          : 'Too many authentication attempts. Please wait a few minutes and try again.',
      };
    case 'auth/user-disabled':
      return {
        code,
        isPasswordLoginDisabled: false,
        message: isAr
          ? 'تم تعطيل هذا الحساب. يرجى التواصل مع إدارة المنصة.'
          : 'This account has been disabled. Please contact platform administration.',
      };
    default:
      return {
        code,
        isPasswordLoginDisabled: false,
        message:
          err instanceof Error
            ? err.message
            : isAr
              ? 'فشلت عملية المصادقة.'
              : 'Authentication failed.',
      };
  }
}

export async function signInWithGoogle() {
  const credential = await signInWithPopup(auth, googleAuthProvider);
  return credential.user;
}

export async function registerWithEmailPassword(email: string, password: string, fullName: string) {
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (fullName.trim()) {
    await updateProfile(credential.user, { displayName: fullName.trim() });
  }
  await sendEmailVerification(credential.user, buildActionCodeSettings());
  return credential.user;
}

export async function loginWithEmailPassword(email: string, password: string) {
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  return credential.user;
}

export async function resendVerificationEmail() {
  const user = auth.currentUser;
  if (!user) throw new Error('No authenticated user session.');
  await sendEmailVerification(user, buildActionCodeSettings());
}

export async function requestPasswordReset(email: string) {
  await sendPasswordResetEmail(auth, email.trim(), buildActionCodeSettings());
}

export async function verifyResetPasswordCode(oobCode: string): Promise<string> {
  return verifyPasswordResetCode(auth, oobCode.trim());
}

export async function confirmResetPassword(oobCode: string, newPassword: string): Promise<void> {
  await confirmPasswordReset(auth, oobCode.trim(), newPassword);
}

export async function applyEmailVerificationCode(oobCode: string): Promise<void> {
  await applyActionCode(auth, oobCode.trim());
}

export async function logoutUser() {
  await signOut(auth);
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required. Please sign in.');
  }
  // Fetch fresh short-lived Firebase ID token on demand (auto-refreshed by Firebase SDK; never stored in localStorage)
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
