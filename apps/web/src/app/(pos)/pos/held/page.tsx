'use client';

import { useRouter } from 'next/navigation';
import type { PosResumeHeldBillResponseDto } from '@grand-market/shared';
import { PosHeldBillsView } from '@/components/pos/PosHeldBillsView';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';
import { usePosSession } from '@/lib/pos-session-context';

export default function PosHeldBillsPage() {
  const router = useRouter();
  const { authFetch } = useAuth();
  const { locale, t } = useLocale();
  const { staff, refreshSession, setPendingResumedBill } = usePosSession();

  if (!staff) return null;

  const handleResumeBill = (resumed: PosResumeHeldBillResponseDto) => {
    setPendingResumedBill(resumed);
    router.push('/pos');
  };

  return (
    <PosHeldBillsView
      locale={locale}
      posMsg={t.pos}
      authFetch={authFetch}
      onResumeBill={handleResumeBill}
      onHeldChanged={refreshSession}
    />
  );
}
