'use client';

import { PosBillingWorkspace } from '@/components/pos/PosBillingWorkspace';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';
import { usePosSession } from '@/lib/pos-session-context';

export default function PosHomePage() {
  const { authFetch } = useAuth();
  const { locale, t } = useLocale();
  const { staff, error, refreshSession, pendingResumedBill, clearPendingResumedBill } =
    usePosSession();

  if (error || !staff) {
    return (
      <div className="rounded-2xl border border-rose-800 bg-rose-950/50 p-5 text-sm text-rose-200">
        <p className="font-semibold">{error ?? t.pos.verifyingSession}</p>
        <button
          type="button"
          onClick={() => void refreshSession()}
          className="mt-3 rounded-xl bg-rose-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-600"
        >
          {t.pos.retryButton}
        </button>
      </div>
    );
  }

  return (
    <PosBillingWorkspace
      staff={staff}
      locale={locale}
      posMsg={t.pos}
      authFetch={authFetch}
      pendingResumedBill={pendingResumedBill}
      onClearPendingResumedBill={clearPendingResumedBill}
      onSessionRefresh={refreshSession}
    />
  );
}
