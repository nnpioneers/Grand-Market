'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { getSafeRedirectTarget } from '@/lib/cart-helpers';
import { useLocale } from '@/lib/i18n-context';

export default function CustomerLoginPage() {
  const router = useRouter();
  const { t } = useLocale();
  const { loginCustomer } = useAuth();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [redirectTarget, setRedirectTarget] = useState('/profile');

  useEffect(() => {
    setRedirectTarget(getSafeRedirectTarget(window.location.search, '/profile'));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await loginCustomer({ identifier, password });
      if (!res.success) {
        setError(res.error?.message ?? 'Unable to sign in');
        return;
      }
      router.push(redirectTarget);
    } catch {
      setError('Cannot reach authentication service');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
      <div className="mb-5 space-y-1.5">
        <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-800">
          <Lock className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{t.auth.loginTitle}</h1>
        <p className="text-xs text-slate-600 sm:text-sm">{t.auth.loginSubtitle}</p>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 sm:text-sm"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1">
          <label
            htmlFor="identifier"
            className="block text-xs font-semibold text-slate-700 sm:text-sm"
          >
            {t.auth.identifier}
          </label>
          <input
            id="identifier"
            type="text"
            required
            autoComplete="username"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-brand-700 focus:ring-2 focus:ring-brand-600/20"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="password"
              className="block text-xs font-semibold text-slate-700 sm:text-sm"
            >
              {t.auth.password}
            </label>
            <Link
              href="/forgot-password"
              className="text-xs font-medium text-brand-800 hover:underline"
            >
              {t.auth.forgotLink}
            </Link>
          </div>
          <input
            id="password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-brand-700 focus:ring-2 focus:ring-brand-600/20"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[44px] w-full rounded-xl bg-brand-800 px-4 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
        >
          {submitting ? t.auth.submitting : t.auth.signInButton}
        </button>
      </form>

      <p className="mt-5 text-center text-xs text-slate-600 sm:text-sm">
        {t.auth.noAccount}{' '}
        <Link
          href={
            redirectTarget !== '/profile'
              ? `/register?redirect=${encodeURIComponent(redirectTarget)}`
              : '/register'
          }
          className="font-semibold text-brand-800 hover:underline"
        >
          {t.nav.register}
        </Link>
      </p>
    </div>
  );
}
