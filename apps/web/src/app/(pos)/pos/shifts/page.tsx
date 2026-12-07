'use client';

import { PosShiftManager } from '@/components/pos/PosShiftManager';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';
import { usePosSession } from '@/lib/pos-session-context';

export default function PosShiftsPage() {
  const { authFetch } = useAuth();
  const { locale, t } = useLocale();
  const { staff, refreshSession } = usePosSession();

  if (!staff) return null;

  return (
    <PosShiftManager
      staff={staff}
      locale={locale}
      posMsg={t.pos}
      authFetch={authFetch}
      onShiftChanged={refreshSession}
    />
  );
}
