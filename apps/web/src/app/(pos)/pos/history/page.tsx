'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  formatINR,
  POS_PAYMENT_METHODS,
  POS_SALE_STATUSES,
  type PaginationMetaDto,
  type PosPaymentMethod,
  type PosSaleStatus,
  type PosSaleSummaryDto,
} from '@grand-market/shared';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  History,
  Printer,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { formatOrderDateTime } from '@/lib/checkout-helpers';
import { useLocale } from '@/lib/i18n-context';
import {
  buildPosHistoryQueryString,
  canViewAllPosBills,
  formatPosPaymentMethodLabel,
  formatPosPaymentStatusLabel,
  formatPosSaleStatusLabel,
} from '@/lib/pos-helpers';
import { usePosSession } from '@/lib/pos-session-context';
import { formatStorefrontTemplate } from '@/lib/storefront-helpers';

const PAGE_LIMIT = 15;

export default function PosBillingHistoryPage() {
  const { locale, t } = useLocale();
  const { authFetch } = useAuth();
  const { staff } = usePosSession();

  const posMsg = t.pos;
  const storeMsg = t.storefront;

  const [invoiceQuery, setInvoiceQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<PosSaleStatus | ''>('');
  const [paymentFilter, setPaymentFilter] = useState<PosPaymentMethod | ''>('');
  const [page, setPage] = useState(1);

  const [bills, setBills] = useState<PosSaleSummaryDto[]>([]);
  const [meta, setMeta] = useState<PaginationMetaDto>({
    page: 1,
    limit: PAGE_LIMIT,
    totalItems: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadBills = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildPosHistoryQueryString({
        page,
        limit: PAGE_LIMIT,
        invoiceNumber: invoiceQuery,
        status: statusFilter || undefined,
        paymentMethod: paymentFilter || undefined,
      });

      const { body } = await authFetch<PosSaleSummaryDto[]>(`/pos/bills?${qs}`);
      if (!body.success || !Array.isArray(body.data)) {
        setError(body.error?.message ?? posMsg.historyError);
        return;
      }
      setBills(body.data);
      if (body.meta) setMeta(body.meta);
    } catch {
      setError(posMsg.historyError);
    } finally {
      setLoading(false);
    }
  }, [authFetch, page, invoiceQuery, statusFilter, paymentFilter, posMsg.historyError]);

  useEffect(() => {
    if (!staff) return;
    void loadBills();
  }, [staff, loadBills]);

  if (!staff) return null;

  const hasAllScope = canViewAllPosBills(staff.permissions);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-white sm:text-2xl">{posMsg.historyTitle}</h1>
          <p className="text-xs text-slate-400 sm:text-sm">{posMsg.historySubtitle}</p>
          <p className="text-xs font-medium text-emerald-300">
            {hasAllScope ? posMsg.viewAllScopeNote : posMsg.ownScopeNote}
          </p>
        </div>

        <Link
          href="/pos"
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{posMsg.backToBilling}</span>
        </Link>
      </div>

      {/* Filters */}
      <div className="grid gap-2.5 rounded-2xl border border-slate-800 bg-slate-950 p-3.5 sm:grid-cols-3">
        <input
          type="search"
          value={invoiceQuery}
          onChange={(e) => {
            setInvoiceQuery(e.target.value);
            setPage(1);
          }}
          placeholder={posMsg.invoiceSearchPlaceholder}
          aria-label={posMsg.invoiceSearchPlaceholder}
          className="min-h-[40px] rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-white outline-none focus:border-brand-500 sm:text-sm"
        />

        <select
          aria-label={posMsg.colStatus}
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as PosSaleStatus | '');
            setPage(1);
          }}
          className="min-h-[40px] rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-white outline-none focus:border-brand-500 sm:text-sm"
        >
          <option value="">{posMsg.allStatuses}</option>
          {POS_SALE_STATUSES.map((st) => (
            <option key={st} value={st}>
              {formatPosSaleStatusLabel(st, posMsg)}
            </option>
          ))}
        </select>

        <select
          aria-label={posMsg.colPayment}
          value={paymentFilter}
          onChange={(e) => {
            setPaymentFilter(e.target.value as PosPaymentMethod | '');
            setPage(1);
          }}
          className="min-h-[40px] rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-white outline-none focus:border-brand-500 sm:text-sm"
        >
          <option value="">{posMsg.allPayments}</option>
          {POS_PAYMENT_METHODS.map((pm) => (
            <option key={pm} value={pm}>
              {formatPosPaymentMethodLabel(pm, posMsg)}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-800 bg-rose-950/60 p-4 text-xs text-rose-200 sm:text-sm"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadBills()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-600"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{posMsg.retryButton}</span>
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-2.5">
          <div className="h-16 animate-pulse rounded-2xl border border-slate-800 bg-slate-950" />
          <div className="h-16 animate-pulse rounded-2xl border border-slate-800 bg-slate-950" />
        </div>
      ) : bills.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-950 px-4 py-12 text-center">
          <History className="mx-auto h-10 w-10 text-slate-600" aria-hidden="true" />
          <h2 className="mt-3 text-base font-bold text-white">{posMsg.historyEmptyTitle}</h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-400 sm:text-sm">
            {posMsg.historyEmptyBody}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950">
          <table className="min-w-full divide-y divide-slate-800 text-left text-xs sm:text-sm">
            <thead className="bg-slate-900/80 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">{posMsg.colInvoice}</th>
                <th className="px-4 py-3">{posMsg.colDateTime}</th>
                <th className="px-4 py-3">{posMsg.colCashier}</th>
                <th className="px-4 py-3">{posMsg.colItems}</th>
                <th className="px-4 py-3">{posMsg.colPayment}</th>
                <th className="px-4 py-3">{posMsg.colTotal}</th>
                <th className="px-4 py-3">{posMsg.colStatus}</th>
                <th className="px-4 py-3 text-right">{posMsg.colActions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-200">
              {bills.map((bill) => (
                <tr key={bill.id} className="hover:bg-slate-900/40">
                  <td className="px-4 py-3 font-bold text-white">{bill.invoiceNumber}</td>
                  <td className="px-4 py-3 text-slate-400">
                    {formatOrderDateTime(bill.createdAt, locale)}
                  </td>
                  <td className="px-4 py-3">
                    {bill.cashierName ?? '—'} ({bill.counterName ?? posMsg.unassignedCounter})
                  </td>
                  <td className="px-4 py-3 tabular-nums-inr">{bill.itemCount}</td>
                  <td className="px-4 py-3">
                    <div>{formatPosPaymentMethodLabel(bill.paymentMethod, posMsg)}</div>
                    <div className="text-[11px] text-slate-400">
                      {formatPosPaymentStatusLabel(bill.paymentStatus, posMsg)}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-bold text-emerald-300 tabular-nums-inr">
                    {formatINR(bill.totalAmount)}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-xs font-semibold">
                      {formatPosSaleStatusLabel(bill.status, posMsg)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <Link
                        href={`/pos/receipts/${bill.id}`}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                      >
                        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{posMsg.viewReceiptLink}</span>
                      </Link>
                      {bill.status === 'COMPLETED' && (
                        <Link
                          href={`/pos/returns?billId=${bill.id}`}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-amber-700/70 bg-amber-950/40 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-950"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{posMsg.returnActionLink}</span>
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {meta.totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950 px-4 py-3 text-xs text-slate-400">
          <span>
            {formatStorefrontTemplate(storeMsg.paginationSummary, {
              page: meta.page,
              totalPages: meta.totalPages,
              totalItems: meta.totalItems,
            })}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={meta.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-700 px-3 text-slate-200 hover:bg-slate-800 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              <span>{storeMsg.previousPage}</span>
            </button>
            <button
              type="button"
              disabled={meta.page >= meta.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-700 px-3 text-slate-200 hover:bg-slate-800 disabled:opacity-40"
            >
              <span>{storeMsg.nextPage}</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
