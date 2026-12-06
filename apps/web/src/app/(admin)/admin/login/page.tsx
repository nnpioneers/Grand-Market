'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Globe, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';

export default function AdminLoginPage() {
  const router = useRouter();
  const { loginAdmin } = useAuth();
  const { t, toggleLocale } = useLocale();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await loginAdmin({ identifier, password });
      if (!res.success) {
        setError(res.error?.message ?? t.admin.loginError);
        return;
      }
      router.push('/admin');
    } catch {
      setError(t.admin.networkError);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
      <div className="mb-5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-900 text-white">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <button
            type="button"
            onClick={toggleLocale}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-brand-600"
            aria-label="Switch language"
          >
            <Globe className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <span>{t.nav.language}</span>
          </button>
        </div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{t.admin.portalTitle}</h1>
        <p className="text-xs text-slate-600 sm:text-sm">{t.admin.loginSubtitle}</p>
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
          <label htmlFor="adm-id" className="block text-xs font-semibold text-slate-700 sm:text-sm">
            {t.admin.loginIdentifier}
          </label>
          <input
            id="adm-id"
            type="text"
            required
            autoComplete="username"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="adm-pw" className="block text-xs font-semibold text-slate-700 sm:text-sm">
            {t.admin.loginPassword}
          </label>
          <input
            id="adm-pw"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[44px] w-full rounded-xl bg-brand-900 px-4 text-sm font-semibold text-white transition hover:bg-brand-800 disabled:opacity-60"
        >
          {submitting ? t.admin.loggingIn : t.admin.loginButton}
        </button>
      </form>
    </div>
  );
}
