import { ArrowLeft } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiClientError } from '../services/api';
import type { AuthSession } from '../types/domain';

interface OwnerAuthScreenProps {
  initialMode?: 'login' | 'register';
  onBackHome?: () => void;
  onAuthenticated: (session: AuthSession, isNewAccount: boolean) => void;
}

export function OwnerAuthScreen({
  initialMode,
  onBackHome,
  onAuthenticated,
}: OwnerAuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode || 'register');
  const [hasUsers, setHasUsers] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getAuthStatus()
      .then((res) => {
        setHasUsers(res.hasUsers);
        if (!initialMode) {
          setMode(res.hasUsers ? 'login' : 'register');
        }
      })
      .catch(() => {});
  }, [initialMode]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (mode === 'register') {
        const session = await api.register({ name, email, password });
        onAuthenticated(session, true);
      } else {
        const session = await api.login({ email, password });
        onAuthenticated(session, false);
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Could not complete sign in. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8F9FA] text-stone-900">
      {/* Minimal Top Bar */}
      <header className="border-b border-stone-200/80 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={onBackHome}
            className="font-display text-lg font-bold tracking-tight text-stone-900 whitespace-nowrap shrink-0"
          >
            ReserveBridge
          </button>

          {onBackHome && (
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 transition-colors hover:text-stone-900 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to home
            </button>
          )}
        </div>
      </header>

      {/* Centered Clean Auth Form */}
      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full max-w-[420px]">
          <div className="rounded-xl border border-stone-200 bg-white p-7 sm:p-8">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-stone-900">
              {mode === 'register' ? 'Create owner account' : 'Sign in'}
            </h1>
            <p className="mt-1.5 text-sm text-stone-500">
              {mode === 'register'
                ? 'Set up your account first, then add your restaurant and tables.'
                : 'Access your restaurants, live tables, POS, and kitchen tickets.'}
            </p>

            {/* Mode Switch */}
            <div className="mt-6 flex items-center gap-1 rounded-lg bg-stone-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`flex-1 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-white text-stone-900 shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`flex-1 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-white text-stone-900 shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Create account
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
                >
                  {error}
                </div>
              )}

              {mode === 'register' && (
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-stone-700">Full name</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Rajesh Mehta"
                    required
                    minLength={2}
                    autoComplete="name"
                    className="w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 transition-colors focus:border-stone-900 focus:outline-none focus:ring-1 focus:ring-stone-900"
                  />
                </label>
              )}

              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-stone-700">Work email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@yourrestaurant.in"
                  required
                  autoComplete="email"
                  className="w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 transition-colors focus:border-stone-900 focus:outline-none focus:ring-1 focus:ring-stone-900"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-stone-700">Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter password'}
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  className="w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 transition-colors focus:border-stone-900 focus:outline-none focus:ring-1 focus:ring-stone-900"
                />
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 w-full rounded-lg bg-[#0F4C5C] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0B3A47] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting
                  ? mode === 'register'
                    ? 'Creating account…'
                    : 'Signing in…'
                  : mode === 'register'
                    ? 'Continue to add restaurant'
                    : 'Sign in'}
              </button>
            </form>
          </div>

          <p className="mt-5 text-center text-xs text-stone-500">
            {!hasUsers && mode === 'register'
              ? 'First time here? Create your owner login, then add your restaurant.'
              : 'Private owner workspace · Multi-restaurant · No guest login required'}
          </p>
        </div>
      </main>
    </div>
  );
}
