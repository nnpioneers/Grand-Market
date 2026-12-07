'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { AppLocale } from '@grand-market/shared';
import { UserPlus } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { getSafeRedirectTarget } from '@/lib/cart-helpers';
import { useLocale } from '@/lib/i18n-context';

export default function CustomerRegisterPage() {
  const router = useRouter();
  const { t, locale, setLocale } = useLocale();
  const { registerCustomer } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [preferredLocale, setPreferredLocale] = useState<AppLocale>(locale);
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
      const res = await registerCustomer({
        fullName,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        password,
        preferredLocale,
      });

      if (!res.success) {
        const firstDetail =
          Array.isArray(res.error?.details) && res.error.details[0]?.message
            ? String(res.error.details[0].message)
            : null;
        setError(firstDetail ?? res.error?.message ?? 'Registration failed');
        return;
      }

      setLocale(preferredLocale);
      router.push(redirectTarget);
    } catch {
      setError('Cannot reach registration service');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
      <div className="mb-5 space-y-1.5">
        <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-800">
          <UserPlus className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{t.auth.registerTitle}</h1>
        <p className="text-xs text-slate-600 sm:text-sm">{t.auth.registerSubtitle}</p>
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
            htmlFor="fullName"
            className="block text-xs font-semibold text-slate-700 sm:text-sm"
          >
            {t.auth.fullName}
          </label>
          <input
            id="fullName"
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700 focus:ring-2 focus:ring-brand-600/20"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="email" className="block text-xs font-semibold text-slate-700 sm:text-sm">
            {t.auth.email}
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700 focus:ring-2 focus:ring-brand-600/20"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="phone" className="block text-xs font-semibold text-slate-700 sm:text-sm">
            {t.auth.phone}
          </label>
          <input
            id="phone"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700 focus:ring-2 focus:ring-brand-600/20"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="password"
            className="block text-xs font-semibold text-slate-700 sm:text-sm"
          >
            {t.auth.password}
          </label>
          <input
            id="password"
            type="password"
            required
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700 focus:ring-2 focus:ring-brand-600/20"
          />
          <p className="text-[11px] text-slate-500">{t.auth.passwordHint}</p>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="preferredLocale"
            className="block text-xs font-semibold text-slate-700 sm:text-sm"
          >
            {t.auth.preferredLanguage}
          </label>
          <select
            id="preferredLocale"
            value={preferredLocale}
            onChange={(e) => setPreferredLocale(e.target.value as AppLocale)}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-700"
          >
            <option value="en">English</option>
            <option value="ta">தமிழ் (Tamil)</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[44px] w-full rounded-xl bg-brand-800 px-4 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
        >
          {submitting ? t.auth.submitting : t.auth.registerButton}
        </button>
      </form>

      <p className="mt-5 text-center text-xs text-slate-600 sm:text-sm">
        {t.auth.haveAccount}{' '}
        <Link
          href={
            redirectTarget !== '/profile'
              ? `/login?redirect=${encodeURIComponent(redirectTarget)}`
              : '/login'
          }
          className="font-semibold text-brand-800 hover:underline"
        >
          {t.nav.signIn}
        </Link>
      </p>
    </div>
  );
}
