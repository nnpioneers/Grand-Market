'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import type { PosReceiptDto } from '@grand-market/shared';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { PosReceiptView } from '@/components/pos/PosReceiptView';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';
import { usePosSession } from '@/lib/pos-session-context';

export default function PosReceiptPage() {
  const params = useParams();
  const billId = String(params?.id ?? '');
  const { authFetch } = useAuth();
  const { locale, t } = useLocale();
  const { staff } = usePosSession();
  const posMsg = t.pos;

  const [receipt, setReceipt] = useState<PosReceiptDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReceipt = useCallback(async () => {
    if (!billId) return;
    setLoading(true);
    setError(null);
    try {
      const { body } = await authFetch<{ receipt: PosReceiptDto }>(`/pos/bills/${billId}/receipt`);
      if (!body.success || !body.data?.receipt) {
        setError(body.error?.message ?? posMsg.receiptLoadError);
        return;
      }
      setReceipt(body.data.receipt);
    } catch {
      setError(posMsg.receiptLoadError);
    } finally {
      setLoading(false);
    }
  }, [authFetch, billId, posMsg.receiptLoadError]);

  useEffect(() => {
    if (!staff) return;
    void loadReceipt();
  }, [staff, loadReceipt]);

  if (!staff) return null;

  if (loading) {
    return (
      <div className="mx-auto max-w-sm space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-6">
        <div className="h-6 animate-pulse rounded bg-slate-800" />
        <div className="h-40 animate-pulse rounded bg-slate-900" />
      </div>
    );
  }

  if (error || !receipt) {
    return (
      <div className="mx-auto max-w-md space-y-4 rounded-2xl border border-rose-800 bg-rose-950/50 p-6 text-center text-sm text-rose-200">
        <p className="font-semibold">{error ?? posMsg.receiptLoadError}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => void loadReceipt()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 text-xs font-bold text-white hover:bg-rose-600"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{posMsg.retryButton}</span>
          </button>
          <Link
            href="/pos"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 text-xs font-semibold text-slate-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{posMsg.backToBilling}</span>
          </Link>
        </div>
      </div>
    );
  }

  return <PosReceiptView receipt={receipt} locale={locale} posMsg={posMsg} authFetch={authFetch} />;
}
