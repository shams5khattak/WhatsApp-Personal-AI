import { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { safeTrim } from '../utils/safeString';

interface AuthGateProps {
  unverifiedUser: User | null;
  onRefreshVerification: () => Promise<void>;
  onAuthAudit: (eventType: 'login' | 'register' | 'logout' | 'verify') => Promise<void>;
}

type AuthMode = 'login' | 'register' | 'reset';

function mapFirebaseAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: string }).code) : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes before retrying.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing authentication.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password). You can sign in immediately with Google below or enable Email/Password in Firebase Console.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}

export function AuthGate({
  unverifiedUser,
  onRefreshVerification,
  onAuthAudit,
}: AuthGateProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleGoogleLogin = async () => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await signInWithPopup(auth, googleProvider);
      await onAuthAudit('login');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    const trimmedEmail = safeTrim(email);
    const trimmedName = safeTrim(displayName);

    try {
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setNotice(
          'Password reset email sent. Check your inbox and return to sign in once updated.',
        );
      } else if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        if (trimmedName) {
          await updateProfile(cred.user, { displayName: trimmedName.slice(0, 80) });
        }
        await sendEmailVerification(cred.user);
        await onAuthAudit('register');
        setNotice('Account created and verification email sent.');
      } else {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
        await onAuthAudit('login');
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!unverifiedUser) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await sendEmailVerification(unverifiedUser);
      setNotice('Verification email sent. Click the link in your inbox, then press Refresh.');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckVerified = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await onRefreshVerification();
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    setSubmitting(true);
    try {
      await signOut(auth);
    } finally {
      setSubmitting(false);
    }
  };

  if (unverifiedUser) {
    return (
      <div className="min-h-screen flex items-center justify-center lux-canvas p-4">
        <div className="max-w-md w-full rounded-xl border lux-border lux-card p-6 space-y-5">
          <div className="flex items-start gap-3">
            <Mail className="h-5 w-5 lux-accent shrink-0 mt-0.5" />
            <div>
              <h1 className="font-display text-lg font-semibold lux-text">
                Verify Your Email Address
              </h1>
              <p className="text-sm lux-muted mt-1">
                Signed in as <strong>{unverifiedUser.email}</strong>. Firestore data isolation rules require a verified email before unlocking AI commands and persistent storage.
              </p>
            </div>
          </div>

          {error && (
            <div className="rounded-lg lux-alert-danger p-3 text-xs flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[var(--lux-danger)]" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="rounded-lg lux-alert-success p-3 text-xs flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[var(--lux-success)]" />
              <span>{notice}</span>
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleCheckVerified()}
              className="w-full inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg lux-btn-primary text-sm font-semibold disabled:opacity-60"
            >
              <RefreshCw className="h-4 w-4" />
              <span>I Have Verified — Continue</span>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleResendVerification()}
              className="w-full inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg lux-btn-secondary text-sm font-medium disabled:opacity-60"
            >
              <Mail className="h-4 w-4" />
              <span>Resend Verification Email</span>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSignOut()}
              className="w-full inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg text-sm font-medium lux-muted hover:text-[var(--lux-text)] hover:bg-[var(--lux-surface-interactive)] transition-colors"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center lux-canvas p-4">
      <div className="max-w-md w-full rounded-xl border lux-border lux-card p-6 sm:p-7 space-y-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 lux-accent">
            <ShieldCheck className="h-5 w-5" />
            <span className="text-xs font-mono uppercase tracking-wider">
              Phase 7 · Shared Account Auth
            </span>
          </div>
          <h1 className="font-display text-xl font-bold lux-text">
            WhatsApp Personal AI
          </h1>
          <p className="text-sm lux-muted">
            Sign in to access your isolated personal secretary, Firestore settings, and voice assistant. Supports English, Urdu, and Roman Urdu only.
          </p>
        </div>

        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleGoogleLogin()}
          className="w-full inline-flex items-center justify-center gap-2.5 h-11 px-4 rounded-lg lux-btn-primary text-sm font-semibold disabled:opacity-60"
        >
          <Lock className="h-4 w-4" />
          <span>Continue with Google</span>
        </button>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t lux-border" />
          <span className="mx-3 text-xs lux-muted">
            or email account
          </span>
          <div className="flex-grow border-t lux-border" />
        </div>

        <div className="flex items-center gap-1 p-1 lux-surface-elevated border lux-border rounded-lg">
          {(['login', 'register', 'reset'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setMode(tab);
                setError(null);
                setNotice(null);
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                mode === tab
                  ? 'lux-nav-active lux-accent shadow-xs'
                  : 'lux-muted hover:text-[var(--lux-text)]'
              }`}
            >
              {tab === 'login' ? 'Sign In' : tab === 'register' ? 'Create Account' : 'Reset'}
            </button>
          ))}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg lux-alert-danger p-3 text-xs flex items-start gap-2"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[var(--lux-danger)]" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="rounded-lg lux-alert-success p-3 text-xs flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[var(--lux-success)]" />
            <span>{notice}</span>
          </div>
        )}

        <form onSubmit={handleEmailSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <div className="space-y-1">
              <label
                htmlFor="auth-display-name"
                className="block text-xs font-medium lux-muted"
              >
                Full Name
              </label>
              <input
                id="auth-display-name"
                type="text"
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your name"
                className="w-full h-10 rounded-lg lux-input px-3 text-sm"
              />
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor="auth-email"
              className="block text-xs font-medium lux-muted"
            >
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              maxLength={160}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full h-10 rounded-lg lux-input px-3 text-sm"
            />
          </div>

          {mode !== 'reset' && (
            <div className="space-y-1">
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium lux-muted"
              >
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full h-10 rounded-lg lux-input px-3 text-sm"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg lux-btn-secondary text-sm font-medium disabled:opacity-60"
          >
            <KeyRound className="h-4 w-4" />
            <span>
              {submitting
                ? 'Processing...'
                : mode === 'login'
                  ? 'Sign In with Email'
                  : mode === 'register'
                    ? 'Create Account'
                    : 'Send Password Reset Email'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
