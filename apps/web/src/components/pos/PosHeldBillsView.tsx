'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  formatINR,
  POS_HELD_BILL_STATUSES,
  type AppLocale,
  type PosHeldBillDto,
  type PosHeldBillStatus,
  type PosResumeHeldBillResponseDto,
} from '@grand-market/shared';
import { AlertTriangle, ArrowLeft, PauseCircle, Play, RefreshCw, Trash2 } from 'lucide-react';
import { formatOrderDateTime } from '@/lib/checkout-helpers';
import { formatPosHeldBillStatusLabel, type PosMessages } from '@/lib/pos-helpers';
import { formatStorefrontTemplate, type PublicAuthFetchFn } from '@/lib/storefront-helpers';

export interface PosHeldBillsViewProps {
  locale: AppLocale;
  posMsg: PosMessages;
  authFetch: PublicAuthFetchFn;
  onResumeBill: (resumed: PosResumeHeldBillResponseDto) => void;
  onHeldChanged: () => Promise<void>;
}

export function PosHeldBillsView({
  locale,
  posMsg,
  authFetch,
  onResumeBill,
  onHeldChanged,
}: PosHeldBillsViewProps) {
  const [statusFilter, setStatusFilter] = useState<PosHeldBillStatus | ''>('HELD');
  const [heldBills, setHeldBills] = useState<PosHeldBillDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [resumingId, setResumingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [submittingCancel, setSubmittingCancel] = useState(false);

  const loadHeldBills = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: '1', limit: '30' });
      if (statusFilter) qs.set('status', statusFilter);

      const { body } = await authFetch<PosHeldBillDto[]>(`/pos/held-bills?${qs.toString()}`);
      if (!body.success || !Array.isArray(body.data)) {
        setError(body.error?.message ?? posMsg.historyError);
        return;
      }
      setHeldBills(body.data);
    } catch {
      setError(posMsg.networkError);
    } finally {
      setLoading(false);
    }
  }, [authFetch, statusFilter, posMsg.historyError, posMsg.networkError]);

  useEffect(() => {
    void loadHeldBills();
  }, [loadHeldBills]);

  const handleResume = async (bill: PosHeldBillDto) => {
    setError(null);
    setResumingId(bill.id);
    try {
      const { body } = await authFetch<PosResumeHeldBillResponseDto>(
        `/pos/held-bills/${bill.id}/resume`,
        {
          method: 'POST',
          body: JSON.stringify({ expectedVersion: bill.version }),
        },
      );
      if (!body.success || !body.data?.heldBill) {
        setError(body.error?.message ?? posMsg.historyError);
        await loadHeldBills();
        return;
      }
      await onHeldChanged();
      onResumeBill(body.data);
    } catch {
      setError(posMsg.networkError);
    } finally {
      setResumingId(null);
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent, bill: PosHeldBillDto) => {
    e.preventDefault();
    setError(null);
    setSubmittingCancel(true);
    try {
      const { body } = await authFetch<{ heldBill: PosHeldBillDto }>(
        `/pos/held-bills/${bill.id}/cancel`,
        {
          method: 'POST',
          body: JSON.stringify({
            expectedVersion: bill.version,
            reason: cancelReason.trim(),
          }),
        },
      );
      if (!body.success) {
        setError(body.error?.message ?? posMsg.historyError);
        await loadHeldBills();
        return;
      }
      setCancellingId(null);
      setCancelReason('');
      await onHeldChanged();
      await loadHeldBills();
    } catch {
      setError(posMsg.networkError);
    } finally {
      setSubmittingCancel(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-white sm:text-2xl">{posMsg.heldTitle}</h1>
          <p className="text-xs text-slate-400 sm:text-sm">{posMsg.heldSubtitle}</p>
        </div>

        <Link
          href="/pos"
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{posMsg.backToBilling}</span>
        </Link>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950 p-3.5">
        <select
          id="pos-held-status-filter"
          name="status"
          aria-label={posMsg.colStatus}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as PosHeldBillStatus | '')}
          className="min-h-[40px] rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-white outline-none focus:border-brand-500 sm:text-sm"
        >
          <option value="">{posMsg.heldStatusAll}</option>
          {POS_HELD_BILL_STATUSES.map((st) => (
            <option key={st} value={st}>
              {formatPosHeldBillStatusLabel(st, posMsg)}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => void loadHeldBills()}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 px-3 text-xs font-semibold text-slate-300 hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{posMsg.refreshButton}</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-rose-800 bg-rose-950/60 p-4 text-xs text-rose-200 sm:text-sm"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          <div className="h-24 animate-pulse rounded-2xl border border-slate-800 bg-slate-950" />
          <div className="h-24 animate-pulse rounded-2xl border border-slate-800 bg-slate-950" />
        </div>
      ) : heldBills.length === 0 ? (
        <section className="rounded-2xl border border-slate-800 bg-slate-950 px-4 py-12 text-center">
          <PauseCircle className="mx-auto h-11 w-11 text-amber-400" aria-hidden="true" />
          <h2 className="mt-3 text-base font-bold text-white sm:text-lg">
            {posMsg.heldBillsEmptyTitle}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-300 sm:text-sm">
            {posMsg.heldBillsEmptyBody}
          </p>
        </section>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {heldBills.map((bill) => {
            const isCancellingThis = cancellingId === bill.id;
            return (
              <article
                key={bill.id}
                className="flex flex-col justify-between space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white">{bill.holdNumber}</p>
                      <p className="text-xs text-slate-400">
                        {bill.label || posMsg.unassignedCounter} •{' '}
                        {bill.counterName ?? posMsg.unassignedCounter}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-slate-400">
                        {formatStorefrontTemplate(posMsg.heldVersionLabel, {
                          version: bill.version,
                        })}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          bill.status === 'HELD'
                            ? 'border border-amber-700 bg-amber-950/70 text-amber-300'
                            : bill.status === 'RESUMED'
                              ? 'border border-emerald-700 bg-emerald-950/70 text-emerald-300'
                              : 'border border-slate-700 bg-slate-900 text-slate-400'
                        }`}
                      >
                        {formatPosHeldBillStatusLabel(bill.status, posMsg)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-3 text-xs text-slate-300">
                    <span>
                      {posMsg.colItems}: <strong className="text-white">{bill.itemCount}</strong>
                    </span>
                    <span>
                      {posMsg.colDateTime}:{' '}
                      <strong>{formatOrderDateTime(bill.updatedAt, locale)}</strong>
                    </span>
                    {bill.discount.type !== 'NONE' && (
                      <span className="text-emerald-300">
                        {bill.discount.type === 'PERCENT'
                          ? `${bill.discount.value}%`
                          : formatINR(bill.discount.value)}
                      </span>
                    )}
                  </div>

                  {bill.cancelReason && (
                    <p className="rounded-lg bg-slate-900/70 px-2.5 py-1.5 text-xs text-slate-400">
                      {bill.cancelReason}
                    </p>
                  )}
                </div>

                {bill.status === 'HELD' && !isCancellingThis && (
                  <div className="flex flex-wrap gap-2 border-t border-slate-800 pt-3">
                    <button
                      type="button"
                      disabled={resumingId === bill.id}
                      onClick={() => void handleResume(bill)}
                      className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-3 text-xs font-bold text-white hover:bg-brand-500 disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {resumingId === bill.id ? posMsg.resumingBill : posMsg.resumeBillButton}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setCancellingId(bill.id);
                        setCancelReason('');
                      }}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-rose-800/80 bg-rose-950/40 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-950"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{posMsg.cancelHeldButton}</span>
                    </button>
                  </div>
                )}

                {isCancellingThis && (
                  <form
                    onSubmit={(e) => void handleConfirmCancel(e, bill)}
                    className="space-y-2 border-t border-slate-800 pt-3"
                  >
                    <input
                      id={`pos-cancel-reason-${bill.id}`}
                      name="cancelReason"
                      type="text"
                      required
                      minLength={3}
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder={posMsg.cancelReasonPlaceholder}
                      aria-label={posMsg.cancelReasonLabel}
                      className="min-h-[38px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-white outline-none focus:border-rose-500"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={submittingCancel}
                        className="inline-flex min-h-[36px] flex-1 items-center justify-center rounded-xl bg-rose-700 px-3 text-xs font-bold text-white hover:bg-rose-600 disabled:opacity-50"
                      >
                        {submittingCancel ? posMsg.cancellingHeld : posMsg.confirmCancelHeldButton}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCancellingId(null)}
                        className="inline-flex min-h-[36px] items-center justify-center rounded-xl border border-slate-700 px-3 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                      >
                        {posMsg.keepHeldButton}
                      </button>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
