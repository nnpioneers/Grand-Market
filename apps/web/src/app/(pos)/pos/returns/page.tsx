'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { PosReturnsWorkspace } from '@/components/pos/PosReturnsWorkspace';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';
import { usePosSession } from '@/lib/pos-session-context';

function PosReturnsPageInner() {
  const searchParams = useSearchParams();
  const billId = searchParams.get('billId');
  const invoiceNumber = searchParams.get('invoice');

  const { authFetch } = useAuth();
  const { locale, t } = useLocale();
  const { staff, refreshSession } = usePosSession();

  if (!staff) return null;

  return (
    <PosReturnsWorkspace
      staff={staff}
      locale={locale}
      posMsg={t.pos}
      authFetch={authFetch}
      initialBillId={billId}
      initialInvoiceNumber={invoiceNumber}
      onSessionRefresh={refreshSession}
    />
  );
}

export default function PosReturnsPage() {
  return (
    <Suspense fallback={<div className="h-32 animate-pulse rounded-2xl bg-slate-950" />}>
      <PosReturnsPageInner />
    </Suspense>
  );
}
