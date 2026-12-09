import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowRight, BookOpen, CheckCircle2, KeyRound, Loader2 } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { getErrorMessage } from '../lib/format';
import { useToast } from './Toast';
import type { UserRole } from '../types/database';

type AuthMode = 'login' | 'signup' | 'forgot' | 'recovery';

interface AuthScreenProps {
  initialMode?: AuthMode;
  onPasswordRecovered?: () => void;
}

interface PublicLibraryOption {
  id: string;
  name: string;
  city: string;
}

export function AuthScreen({ initialMode = 'login', onPasswordRecovered }: AuthScreenProps) {
  const { showToast } = useToast();

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('librarian');
  const [libraryName, setLibraryName] = useState('');
  const [libraryCity, setLibraryCity] = useState('');
  const [selectedLibraryId, setSelectedLibraryId] = useState('');

  const [librariesList, setLibrariesList] = useState<PublicLibraryOption[]>([]);
  const [loadingLibraries, setLoadingLibraries] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmationSentEmail, setConfirmationSentEmail] = useState<string | null>(null);
  const [resetSentEmail, setResetSentEmail] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (!supabase || mode !== 'signup' || role !== 'member') return;
    let cancelled = false;

    const loadLibraries = async () => {
      setLoadingLibraries(true);
      try {
        const { data, error } = await supabase!.rpc('list_libraries_public');
        if (cancelled) return;
        if (!error && Array.isArray(data)) {
          const list = data as PublicLibraryOption[];
          setLibrariesList(list);
          if (list.length === 1) {
            setSelectedLibraryId(list[0].id);
          }
        }
      } finally {
        if (!cancelled) setLoadingLibraries(false);
      }
    };

    loadLibraries();

    return () => {
      cancelled = true;
    };
  }, [mode, role]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setFormError(null);
    setConfirmationSentEmail(null);
    setResetSentEmail(null);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!supabase) {
      setFormError('Supabase environment variables are not configured.');
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setFormError('Please enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) {
        setFormError(error.message);
        return;
      }
      showToast('success', 'Signed in', 'Welcome back to FolioDesk.');
    } catch (err) {
      setFormError(getErrorMessage(err, 'Unable to sign in.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!supabase) {
      setFormError('Supabase environment variables are not configured.');
      return;
    }

    const cleanName = fullName.trim();
    const cleanEmail = email.trim();

    if (!cleanName) {
      setFormError('Full name is required.');
      return;
    }
    if (!cleanEmail) {
      setFormError('Email address is required.');
      return;
    }
    if (password.length < 6) {
      setFormError('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }

    const joiningExisting = role === 'member';
    if (joiningExisting) {
      if (!selectedLibraryId) {
        setFormError('Please select a library.');
        return;
      }
    } else {
      if (!libraryName.trim()) {
        setFormError('Please enter your library name.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const metadata: Record<string, string> = {
        full_name: cleanName,
        role,
      };

      if (joiningExisting) {
        metadata.library_id = selectedLibraryId;
      } else {
        metadata.library_name = libraryName.trim();
        metadata.library_city = libraryCity.trim();
      }

      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          emailRedirectTo: window.location.origin,
          data: metadata,
        },
      });

      if (error) {
        setFormError(error.message);
        return;
      }

      if (data.session) {
        showToast('success', 'Account created', 'Your library workspace is ready.');
      } else {
        setConfirmationSentEmail(cleanEmail);
        showToast(
          'info',
          'Verification email sent',
          'Check your inbox to confirm your account before signing in.'
        );
      }
    } catch (err) {
      setFormError(getErrorMessage(err, 'Unable to create account.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!supabase) {
      setFormError('Supabase environment variables are not configured.');
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setFormError('Enter your registered email address.');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: window.location.origin,
      });
      if (error) {
        setFormError(error.message);
        return;
      }
      setResetSentEmail(cleanEmail);
      showToast('success', 'Reset link sent', `Recovery instructions sent to ${cleanEmail}.`);
    } catch (err) {
      setFormError(getErrorMessage(err, 'Failed to send reset link.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!supabase) return;
    if (password.length < 6) {
      setFormError('New password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setFormError(error.message);
        return;
      }
      showToast('success', 'Password updated', 'You are now signed in with your new password.');
      onPasswordRecovered?.();
    } catch (err) {
      setFormError(getErrorMessage(err, 'Could not update password.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-12">
      {/* Left editorial workspace overview */}
      <div className="flex flex-col justify-between border-b border-slate-200 bg-white px-6 py-8 lg:col-span-5 lg:border-r lg:border-b-0 lg:px-12 lg:py-12">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-700 text-white">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
            </div>
            <span className="text-lg font-bold tracking-tight text-slate-900">FolioDesk</span>
          </div>

          <div className="mt-10 max-w-md lg:mt-16">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Structured circulation and catalog management for modern libraries.
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-slate-600">
              Manage your library inventory, member borrowing limits, 14-day issue and return
              transactions, and overdue fines in one isolated workspace per library.
            </p>

            <dl className="mt-8 space-y-4 border-t border-slate-200 pt-6 text-sm">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="font-medium text-slate-900">Multi-library isolation</dt>
                <dd className="text-right text-slate-500">Strict row-level separation</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-t border-slate-100 pt-4">
                <dt className="font-medium text-slate-900">Automated fine ledger</dt>
                <dd className="font-mono text-right text-xs text-slate-500 tabular-nums">
                  ₹5 / overdue day
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-t border-slate-100 pt-4">
                <dt className="font-medium text-slate-900">Role-based portals</dt>
                <dd className="text-right text-slate-500">Librarian & Member access</dd>
              </div>
            </dl>
          </div>
        </div>

        <p className="mt-8 hidden text-xs text-slate-400 lg:block">
          Powered by Supabase PostgreSQL & Row Level Security
        </p>
      </div>

      {/* Right authentication panel */}
      <div className="flex items-center justify-center px-4 py-10 sm:px-8 lg:col-span-7 lg:px-16">
        <div className="w-full max-w-md">
          {!isSupabaseConfigured ? (
            <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <p className="font-semibold">Supabase connection required</p>
                  <p className="mt-1 text-xs leading-relaxed text-amber-800">
                    Set <code className="font-mono font-medium">VITE_SUPABASE_URL</code> and{' '}
                    <code className="font-mono font-medium">VITE_SUPABASE_ANON_KEY</code> in your
                    environment variables, and run <code className="font-mono">supabase_schema.sql</code>{' '}
                    in your Supabase SQL Editor.
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
            {mode !== 'recovery' ? (
              <div className="mb-6 grid grid-cols-2 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    mode === 'login' || mode === 'forgot'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    mode === 'signup'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Create Account
                </button>
              </div>
            ) : (
              <div className="mb-6 flex items-center gap-2 text-slate-900">
                <KeyRound className="h-5 w-5 text-blue-700" />
                <h2 className="text-lg font-bold">Set a new password</h2>
              </div>
            )}

            {formError ? (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{formError}</span>
              </div>
            ) : null}

            {confirmationSentEmail ? (
              <div className="space-y-4 py-2">
                <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                  <div>
                    <p className="font-semibold">Confirm your email address</p>
                    <p className="mt-1 text-xs leading-relaxed text-emerald-800">
                      We sent a verification link to{' '}
                      <span className="font-medium">{confirmationSentEmail}</span>. Once confirmed,
                      return here to sign in.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800"
                >
                  Back to Sign In
                </button>
              </div>
            ) : null}

            {!confirmationSentEmail && mode === 'login' ? (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Sign in to your library</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Enter your registered email and password.
                  </p>
                </div>

                <div>
                  <label htmlFor="login-email" className="block text-xs font-medium text-slate-700">
                    Email address
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="librarian@example.com"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-medium text-blue-700 hover:text-blue-800 hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || !isSupabaseConfigured}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <span>Sign In</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>
            ) : null}

            {!confirmationSentEmail && mode === 'signup' ? (
              <form onSubmit={handleSignUp} className="space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Create your account</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Register a new library workspace or join an existing one.
                  </p>
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-700">Account role</span>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setRole('librarian')}
                      className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                        role === 'librarian'
                          ? 'border-blue-600 bg-blue-50 text-blue-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="block font-semibold">Librarian</span>
                      <span className="mt-0.5 block text-[11px] text-slate-500">
                        Manage catalog & loans
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRole('member')}
                      className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                        role === 'member'
                          ? 'border-blue-600 bg-blue-50 text-blue-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="block font-semibold">Member</span>
                      <span className="mt-0.5 block text-[11px] text-slate-500">
                        Browse & track loans
                      </span>
                    </button>
                  </div>
                </div>

                {role === 'librarian' ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="library-name"
                        className="block text-xs font-medium text-slate-700"
                      >
                        Library name
                      </label>
                      <input
                        id="library-name"
                        type="text"
                        required
                        value={libraryName}
                        onChange={(e) => setLibraryName(e.target.value)}
                        placeholder="Central City Library"
                        className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="library-city"
                        className="block text-xs font-medium text-slate-700"
                      >
                        City
                      </label>
                      <input
                        id="library-city"
                        type="text"
                        value={libraryCity}
                        onChange={(e) => setLibraryCity(e.target.value)}
                        placeholder="Pune"
                        className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor="library-select"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Select library
                    </label>
                    <select
                      id="library-select"
                      required
                      value={selectedLibraryId}
                      onChange={(e) => setSelectedLibraryId(e.target.value)}
                      disabled={loadingLibraries}
                      className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none disabled:opacity-60"
                    >
                      <option value="">
                        {loadingLibraries ? 'Loading libraries...' : 'Choose your library...'}
                      </option>
                      {librariesList.map((lib) => (
                        <option key={lib.id} value={lib.id}>
                          {lib.name}
                          {lib.city ? ` · ${lib.city}` : ''}
                        </option>
                      ))}
                    </select>
                    {!loadingLibraries && librariesList.length === 0 ? (
                      <p className="mt-1.5 text-[11px] text-slate-500">
                        No libraries available yet. A librarian must register a library first.
                      </p>
                    ) : null}
                  </div>
                )}

                <div>
                  <label htmlFor="signup-name" className="block text-xs font-medium text-slate-700">
                    Full name
                  </label>
                  <input
                    id="signup-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ananya Deshmukh"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="signup-email" className="block text-xs font-medium text-slate-700">
                    Email address
                  </label>
                  <input
                    id="signup-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ananya@example.com"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="signup-password"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Password
                    </label>
                    <input
                      id="signup-password"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="signup-confirm"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Confirm password
                    </label>
                    <input
                      id="signup-confirm"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat password"
                      className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !isSupabaseConfigured}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <span>Create Account</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>
            ) : null}

            {!confirmationSentEmail && mode === 'forgot' ? (
              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Reset your password</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Enter your email address and we will send you a password recovery link.
                  </p>
                </div>

                {resetSentEmail ? (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs leading-relaxed text-emerald-900">
                    Recovery link sent to <span className="font-semibold">{resetSentEmail}</span>.
                    Open the link in your email to set a new password.
                  </div>
                ) : null}

                <div>
                  <label htmlFor="forgot-email" className="block text-xs font-medium text-slate-700">
                    Email address
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !isSupabaseConfigured}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Send Reset Link'}
                  </button>
                </div>
              </form>
            ) : null}

            {mode === 'recovery' ? (
              <form onSubmit={handleUpdatePassword} className="space-y-4">
                <p className="text-xs text-slate-500">
                  Choose a new password for your FolioDesk account.
                </p>

                <div>
                  <label htmlFor="new-password" className="block text-xs font-medium text-slate-700">
                    New password
                  </label>
                  <input
                    id="new-password"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min 6 characters"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="confirm-new-password"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Confirm new password
                  </label>
                  <input
                    id="confirm-new-password"
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat new password"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Update Password'}
                </button>
              </form>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
