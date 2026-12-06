'use client';

import { useState } from 'react';
import Link from 'next/link';
import { KeyRound } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { useLocale } from '@/lib/i18n-context';

export default function ForgotPasswordPage() {
  const { t } = useLocale();
  const [identifier, setIdentifier] = useState('');
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    setSubmitting(true);

    try {
      const { body } = await apiFetch<{ message: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ identifier }),
      });

      if (body.success && body.data) {
        setStatusMessage({ type: 'success', text: body.data.message });
      } else {
        setStatusMessage({
          type: 'error',
          text: body.error?.message ?? 'Password reset service is currently unavailable.',
        });
      }
    } catch {
      setStatusMessage({ type: 'error', text: 'Cannot reach authentication service.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
      <div className="mb-5 space-y-1.5">
        <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-800">
          <KeyRound className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{t.auth.forgotTitle}</h1>
        <p className="text-xs text-slate-600 sm:text-sm">{t.auth.forgotSubtitle}</p>
      </div>

      {statusMessage && (
        <div
          role="alert"
          className={`mb-4 rounded-xl border px-3.5 py-2.5 text-xs font-medium sm:text-sm ${
            statusMessage.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-amber-200 bg-amber-50 text-amber-900'
          }`}
        >
          {statusMessage.text}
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
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700 focus:ring-2 focus:ring-brand-600/20"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[44px] w-full rounded-xl bg-brand-800 px-4 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
        >
          {submitting ? t.auth.submitting : t.auth.requestResetButton}
        </button>
      </form>

      <p className="mt-5 text-center text-xs text-slate-600 sm:text-sm">
        <Link href="/login" className="font-semibold text-brand-800 hover:underline">
          {t.auth.backToLogin}
        </Link>
      </p>
    </div>
  );
}
