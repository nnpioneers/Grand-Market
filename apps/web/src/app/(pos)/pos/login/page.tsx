'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ScanBarcode } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';

export default function PosLoginPage() {
  const router = useRouter();
  const { t } = useLocale();
  const { loginPos } = useAuth();
  const posMsg = t.pos;

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await loginPos({ identifier, password });
      if (!res.success) {
        setError(res.error?.message ?? posMsg.loginError);
        return;
      }
      router.push('/pos');
    } catch {
      setError(posMsg.networkError);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto mt-4 max-w-md rounded-2xl border border-slate-800 bg-slate-950 p-5 shadow-lg sm:p-7">
      <div className="mb-5 space-y-1.5">
        <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600/20 text-brand-500">
          <ScanBarcode className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="text-xl font-bold text-white sm:text-2xl">{posMsg.loginTitle}</h1>
        <p className="text-xs text-slate-400 sm:text-sm">{posMsg.loginSubtitle}</p>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-rose-800 bg-rose-950/70 px-3.5 py-2.5 text-xs font-medium text-rose-200 sm:text-sm"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1">
          <label htmlFor="pos-id" className="block text-xs font-semibold text-slate-300 sm:text-sm">
            {posMsg.loginIdentifier}
          </label>
          <input
            id="pos-id"
            type="text"
            required
            autoComplete="username"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-white outline-none focus:border-brand-500"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="pos-pw" className="block text-xs font-semibold text-slate-300 sm:text-sm">
            {posMsg.loginPassword}
          </label>
          <input
            id="pos-pw"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-white outline-none focus:border-brand-500"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[44px] w-full rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-500 disabled:opacity-60"
        >
          {submitting ? posMsg.loggingIn : posMsg.loginButton}
        </button>
      </form>
    </div>
  );
}
