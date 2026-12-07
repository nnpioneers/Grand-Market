'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  calculateShiftVariance,
  formatINR,
  toDecimal,
  type AppLocale,
  type PaginationMetaDto,
  type PosCashMovementType,
  type PosShiftDetailDto,
  type PosShiftSummaryDto,
  type PosStaffSessionDto,
} from '@grand-market/shared';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowLeft,
  ArrowUpCircle,
  Banknote,
  CheckCircle2,
  Clock,
  Lock,
  Play,
  RefreshCw,
} from 'lucide-react';
import { formatOrderDateTime } from '@/lib/checkout-helpers';
import { formatPosShiftStatusLabel, type PosMessages } from '@/lib/pos-helpers';
import { formatStorefrontTemplate, type PublicAuthFetchFn } from '@/lib/storefront-helpers';

export interface PosShiftManagerProps {
  staff: PosStaffSessionDto;
  locale: AppLocale;
  posMsg: PosMessages;
  authFetch: PublicAuthFetchFn;
  onShiftChanged: () => Promise<void>;
}

export function PosShiftManager({
  staff,
  locale,
  posMsg,
  authFetch,
  onShiftChanged,
}: PosShiftManagerProps) {
  const defaultCounter = staff.employeeProfile?.assignedCounter ?? 'Main Counter';

  // Open Shift state
  const [counterName, setCounterName] = useState(defaultCounter);
  const [openingCash, setOpeningCash] = useState('1000.00');
  const [openingShift, setOpeningShift] = useState(false);

  // Cash Movement state
  const [movementType, setMovementType] = useState<PosCashMovementType>('CASH_IN');
  const [movementAmount, setMovementAmount] = useState('');
  const [movementReason, setMovementReason] = useState('');
  const [recordingMovement, setRecordingMovement] = useState(false);

  // Close Shift state
  const [countedCash, setCountedCash] = useState('');
  const [closingNote, setClosingNote] = useState('');
  const [closingShift, setClosingShift] = useState(false);
  const [lastClosedShift, setLastClosedShift] = useState<PosShiftSummaryDto | null>(null);

  // Active shift details (with movements) + shift history
  const [activeDetail, setActiveDetail] = useState<PosShiftDetailDto | null>(null);
  const [shiftsHistory, setShiftsHistory] = useState<PosShiftSummaryDto[]>([]);
  const [historyMeta, setHistoryMeta] = useState<PaginationMetaDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const loadShiftsData = useCallback(
    async (explicitActiveShiftId?: string | null) => {
      setLoading(true);
      const targetShiftId =
        explicitActiveShiftId !== undefined
          ? explicitActiveShiftId
          : (staff.activeShift?.id ?? null);
      try {
        const promises: Promise<unknown>[] = [
          authFetch<PosShiftSummaryDto[]>('/pos/shifts?page=1&limit=10').then(({ body }) => {
            if (body.success && Array.isArray(body.data)) {
              setShiftsHistory(body.data);
              if (body.meta) setHistoryMeta(body.meta);
            }
          }),
        ];

        if (targetShiftId) {
          promises.push(
            authFetch<{ shift: PosShiftDetailDto }>(`/pos/shifts/${targetShiftId}`).then(
              ({ body }) => {
                if (body.success && body.data?.shift && body.data.shift.status === 'OPEN') {
                  setActiveDetail(body.data.shift);
                } else {
                  setActiveDetail(null);
                }
              },
            ),
          );
        } else {
          setActiveDetail(null);
        }

        await Promise.all(promises);
      } finally {
        setLoading(false);
      }
    },
    [authFetch, staff.activeShift?.id],
  );

  useEffect(() => {
    if (!staff.activeShift) {
      setActiveDetail(null);
    }
    void loadShiftsData();
  }, [loadShiftsData, staff.activeShift]);

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setActionSuccess(null);
    setOpeningShift(true);
    try {
      const { body } = await authFetch<{ shift: PosShiftSummaryDto }>('/pos/shifts/open', {
        method: 'POST',
        body: JSON.stringify({
          counterName: counterName.trim() || undefined,
          openingCash: openingCash.trim(),
        }),
      });
      if (!body.success || !body.data?.shift) {
        setActionError(body.error?.message ?? posMsg.historyError);
        return;
      }
      setLastClosedShift(null);
      setActionSuccess(`${posMsg.activeShiftHeading}: ${body.data.shift.counterName}`);
      await onShiftChanged();
      await loadShiftsData(body.data.shift.id);
    } catch {
      setActionError(posMsg.networkError);
    } finally {
      setOpeningShift(false);
    }
  };

  const handleRecordMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staff.activeShift) return;
    setActionError(null);
    setActionSuccess(null);
    setRecordingMovement(true);
    try {
      const { body } = await authFetch<{ shift: PosShiftSummaryDto }>(
        `/pos/shifts/${staff.activeShift.id}/cash-movements`,
        {
          method: 'POST',
          body: JSON.stringify({
            type: movementType,
            amount: movementAmount.trim(),
            reason: movementReason.trim(),
          }),
        },
      );
      if (!body.success || !body.data?.shift) {
        setActionError(body.error?.message ?? posMsg.historyError);
        return;
      }
      setMovementAmount('');
      setMovementReason('');
      setActionSuccess(posMsg.cashMovementsHeading);
      await onShiftChanged();
      await loadShiftsData();
    } catch {
      setActionError(posMsg.networkError);
    } finally {
      setRecordingMovement(false);
    }
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staff.activeShift) return;
    setActionError(null);
    setActionSuccess(null);
    setClosingShift(true);
    try {
      const { body } = await authFetch<{ shift: PosShiftSummaryDto }>(
        `/pos/shifts/${staff.activeShift.id}/close`,
        {
          method: 'POST',
          body: JSON.stringify({
            countedCash: countedCash.trim(),
            closingNote: closingNote.trim() || undefined,
          }),
        },
      );
      if (!body.success || !body.data?.shift) {
        setActionError(body.error?.message ?? posMsg.historyError);
        return;
      }
      setLastClosedShift(body.data.shift);
      setActiveDetail(null);
      setCountedCash('');
      setClosingNote('');
      setActionSuccess(
        `${posMsg.shiftStatusClosed} — ${posMsg.varianceLabel}: ${formatINR(body.data.shift.variance ?? '0.00')}`,
      );
      await onShiftChanged();
      await loadShiftsData(null);
    } catch {
      setActionError(posMsg.networkError);
    } finally {
      setClosingShift(false);
    }
  };

  const liveShift = staff.activeShift ? (activeDetail ?? staff.activeShift) : null;
  let livePreviewVariance: string | null = null;
  if (liveShift && /^\d+(\.\d{1,2})?$/.test(countedCash.trim())) {
    livePreviewVariance = calculateShiftVariance(liveShift.currentExpectedCash, countedCash.trim());
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-white sm:text-2xl">{posMsg.shiftsTitle}</h1>
          <p className="text-xs text-slate-400 sm:text-sm">{posMsg.shiftsSubtitle}</p>
        </div>

        <Link
          href="/pos"
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{posMsg.backToBilling}</span>
        </Link>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-rose-800 bg-rose-950/60 p-4 text-xs font-medium text-rose-200 sm:text-sm"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {actionSuccess && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-2xl border border-emerald-800 bg-emerald-950/50 p-4 text-xs font-semibold text-emerald-200 sm:text-sm"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {lastClosedShift && !staff.activeShift && (
        <section className="space-y-3 rounded-2xl border border-emerald-800/70 bg-emerald-950/30 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-emerald-300 sm:text-base">
              {lastClosedShift.counterName} — {posMsg.shiftStatusClosed}
            </h2>
            <span className="text-xs text-slate-300">
              {lastClosedShift.closedAt
                ? formatOrderDateTime(lastClosedShift.closedAt, locale)
                : ''}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4 sm:text-sm">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <p className="text-slate-400">{posMsg.openingCashLabel}</p>
              <p className="mt-1 font-bold text-white tabular-nums-inr">
                {formatINR(lastClosedShift.openingCash)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <p className="text-slate-400">{posMsg.expectedCashLabel}</p>
              <p className="mt-1 font-bold text-white tabular-nums-inr">
                {formatINR(lastClosedShift.expectedCash ?? '0.00')}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <p className="text-slate-400">{posMsg.countedCashLabel}</p>
              <p className="mt-1 font-bold text-white tabular-nums-inr">
                {formatINR(lastClosedShift.countedCash ?? '0.00')}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <p className="text-slate-400">{posMsg.varianceLabel}</p>
              <p
                className={`mt-1 font-extrabold tabular-nums-inr ${
                  toDecimal(lastClosedShift.variance ?? '0.00').isNegative()
                    ? 'text-rose-300'
                    : 'text-emerald-300'
                }`}
              >
                {formatINR(lastClosedShift.variance ?? '0.00')}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Open Shift Card OR Active Shift Workspace */}
      {!liveShift ? (
        <section className="rounded-2xl border border-slate-800 bg-slate-950 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-600/20 text-brand-400">
              <Clock className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-white sm:text-lg">
                {posMsg.shiftsUpcomingTitle}
              </h2>
              <p className="mt-0.5 text-xs text-slate-400 sm:text-sm">
                {posMsg.shiftsUpcomingBody}
              </p>
            </div>
          </div>

          <form onSubmit={handleOpenShift} className="mt-5 grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="pos-shift-counter"
                className="block text-xs font-semibold text-slate-300"
              >
                {posMsg.counterInputLabel}
              </label>
              <input
                id="pos-shift-counter"
                name="counterName"
                type="text"
                value={counterName}
                onChange={(e) => setCounterName(e.target.value)}
                required
                className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-white outline-none focus:border-brand-500"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="pos-opening-cash"
                className="block text-xs font-semibold text-slate-300"
              >
                {posMsg.openingCashInputLabel}
              </label>
              <input
                id="pos-opening-cash"
                name="openingCash"
                type="text"
                inputMode="decimal"
                value={openingCash}
                onChange={(e) => setOpeningCash(e.target.value)}
                required
                placeholder="1000.00"
                className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm font-bold text-white outline-none focus:border-brand-500 tabular-nums-inr"
              />
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={openingShift}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-bold text-white transition hover:bg-brand-500 disabled:opacity-60"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>{openingShift ? posMsg.openingShift : posMsg.openShiftButton}</span>
              </button>
            </div>
          </form>
        </section>
      ) : (
        <div className="space-y-5">
          {/* Live Drawer Snapshot */}
          <section className="space-y-4 rounded-2xl border border-emerald-800/70 bg-slate-950 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-emerald-300 sm:text-lg">
                  {posMsg.activeShiftHeading} — {liveShift.counterName}
                </h2>
                <p className="text-xs text-slate-400">
                  {posMsg.openedAtLabel}: {formatOrderDateTime(liveShift.openedAt, locale)} •{' '}
                  {posMsg.colItems}: {liveShift.salesCount}
                </p>
              </div>
              <span className="rounded-full border border-emerald-700 bg-emerald-950 px-3 py-1 text-xs font-bold text-emerald-300">
                {posMsg.shiftOpenBadge}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4 lg:grid-cols-7 sm:text-sm">
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-slate-400">{posMsg.openingCashLabel}</p>
                <p className="mt-1 font-bold text-white tabular-nums-inr">
                  {formatINR(liveShift.openingCash)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-slate-400">{posMsg.cashSalesLabel}</p>
                <p className="mt-1 font-bold text-emerald-300 tabular-nums-inr">
                  +{formatINR(liveShift.cashSalesTotal)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-slate-400">{posMsg.nonCashSalesLabel}</p>
                <p className="mt-1 font-bold text-sky-300 tabular-nums-inr">
                  {formatINR(liveShift.nonCashSalesTotal)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-slate-400">{posMsg.cashInTotalLabel}</p>
                <p className="mt-1 font-bold text-emerald-300 tabular-nums-inr">
                  +{formatINR(liveShift.cashInTotal)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-slate-400">{posMsg.cashOutTotalLabel}</p>
                <p className="mt-1 font-bold text-amber-300 tabular-nums-inr">
                  -{formatINR(liveShift.cashOutTotal)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-slate-400">{posMsg.refundsTotalLabel}</p>
                <p className="mt-1 font-bold text-rose-300 tabular-nums-inr">
                  -{formatINR(liveShift.refundsTotal)}
                </p>
              </div>
              <div className="rounded-xl border border-emerald-700/70 bg-emerald-950/40 p-3">
                <p className="font-semibold text-emerald-200">{posMsg.expectedCashLabel}</p>
                <p className="mt-1 text-base font-extrabold text-emerald-300 tabular-nums-inr">
                  {formatINR(liveShift.currentExpectedCash)}
                </p>
              </div>
            </div>
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            {/* Record Cash Movement */}
            <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950 p-4 sm:p-5">
              <div className="flex items-center gap-2">
                <Banknote className="h-5 w-5 text-brand-400" aria-hidden="true" />
                <h3 className="text-sm font-bold text-white sm:text-base">
                  {posMsg.cashMovementsHeading}
                </h3>
              </div>

              <form onSubmit={handleRecordMovement} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMovementType('CASH_IN')}
                    className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
                      movementType === 'CASH_IN'
                        ? 'border-emerald-500 bg-emerald-700 text-white'
                        : 'border-slate-700 bg-slate-900 text-slate-300'
                    }`}
                  >
                    <ArrowDownCircle className="h-4 w-4" aria-hidden="true" />
                    <span>{posMsg.cashInOption}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMovementType('CASH_OUT')}
                    className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
                      movementType === 'CASH_OUT'
                        ? 'border-amber-500 bg-amber-700 text-white'
                        : 'border-slate-700 bg-slate-900 text-slate-300'
                    }`}
                  >
                    <ArrowUpCircle className="h-4 w-4" aria-hidden="true" />
                    <span>{posMsg.cashOutOption}</span>
                  </button>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="pos-movement-amount"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    {posMsg.movementAmountLabel}
                  </label>
                  <input
                    id="pos-movement-amount"
                    type="text"
                    inputMode="decimal"
                    value={movementAmount}
                    onChange={(e) => setMovementAmount(e.target.value)}
                    required
                    placeholder="250.00"
                    className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm font-bold text-white outline-none focus:border-brand-500 tabular-nums-inr"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="pos-movement-reason"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    {posMsg.movementReasonLabel}
                  </label>
                  <input
                    id="pos-movement-reason"
                    type="text"
                    value={movementReason}
                    onChange={(e) => setMovementReason(e.target.value)}
                    required
                    minLength={3}
                    placeholder={posMsg.movementReasonPlaceholder}
                    className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-white outline-none focus:border-brand-500 sm:text-sm"
                  />
                </div>

                <button
                  type="submit"
                  disabled={recordingMovement}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-slate-800 px-4 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-50"
                >
                  {recordingMovement ? posMsg.recordingMovement : posMsg.recordMovementButton}
                </button>
              </form>

              {/* Recent Movements */}
              <div className="space-y-2 border-t border-slate-800 pt-3">
                {!activeDetail || activeDetail.movements.length === 0 ? (
                  <p className="text-xs text-slate-400">{posMsg.noMovementsYet}</p>
                ) : (
                  activeDetail.movements.map((mv) => (
                    <div
                      key={mv.id}
                      className="flex items-start justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-white">{mv.reason}</p>
                        <p className="text-[11px] text-slate-400">
                          {formatOrderDateTime(mv.createdAt, locale)}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 font-bold tabular-nums-inr ${
                          mv.type === 'CASH_IN' ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        {mv.type === 'CASH_IN' ? '+' : '-'}
                        {formatINR(mv.amount)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Close Shift & Variance */}
            <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950 p-4 sm:p-5">
              <div className="flex items-center gap-2">
                <Lock className="h-5 w-5 text-amber-400" aria-hidden="true" />
                <h3 className="text-sm font-bold text-white sm:text-base">
                  {posMsg.closeShiftHeading}
                </h3>
              </div>

              {liveShift.heldBillsCount > 0 && (
                <div
                  role="alert"
                  className="space-y-2 rounded-xl border border-amber-700 bg-amber-950/60 p-3 text-xs text-amber-200"
                >
                  <p className="font-semibold">
                    {formatStorefrontTemplate(posMsg.heldBillsBlockingCloseWarning, {
                      count: liveShift.heldBillsCount,
                    })}
                  </p>
                  <Link
                    href="/pos/held"
                    className="inline-flex min-h-[34px] items-center rounded-lg bg-amber-600 px-3 text-xs font-bold text-white hover:bg-amber-500"
                  >
                    {posMsg.manageHeldLink}
                  </Link>
                </div>
              )}

              <form onSubmit={handleCloseShift} className="space-y-3">
                <div className="space-y-1">
                  <label
                    htmlFor="pos-counted-cash"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    {posMsg.countedCashLabel}
                  </label>
                  <input
                    id="pos-counted-cash"
                    type="text"
                    inputMode="decimal"
                    value={countedCash}
                    onChange={(e) => setCountedCash(e.target.value)}
                    required
                    placeholder={liveShift.currentExpectedCash}
                    className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm font-bold text-white outline-none focus:border-brand-500 tabular-nums-inr"
                  />
                </div>

                {livePreviewVariance !== null && (
                  <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs">
                    <span className="text-slate-400">{posMsg.varianceLabel}</span>
                    <span
                      className={`font-extrabold tabular-nums-inr ${
                        toDecimal(livePreviewVariance).isNegative()
                          ? 'text-rose-300'
                          : 'text-emerald-300'
                      }`}
                    >
                      {formatINR(livePreviewVariance)}
                    </span>
                  </div>
                )}

                <div className="space-y-1">
                  <label
                    htmlFor="pos-closing-note"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    {posMsg.closingNoteLabel}
                  </label>
                  <textarea
                    id="pos-closing-note"
                    rows={2}
                    value={closingNote}
                    onChange={(e) => setClosingNote(e.target.value)}
                    placeholder={posMsg.closingNotePlaceholder}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white outline-none focus:border-brand-500 sm:text-sm"
                  />
                </div>

                <button
                  type="submit"
                  disabled={closingShift || liveShift.heldBillsCount > 0}
                  className="inline-flex min-h-[42px] w-full items-center justify-center rounded-xl bg-amber-600 px-4 text-xs font-bold text-white transition hover:bg-amber-500 disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm"
                >
                  {closingShift ? posMsg.closingShift : posMsg.closeShiftButton}
                </button>
              </form>
            </section>
          </div>
        </div>
      )}

      {/* Shift History */}
      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-white sm:text-base">
            {posMsg.shiftHistoryHeading}
          </h2>
          <button
            type="button"
            onClick={() => void loadShiftsData()}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-slate-700 px-3 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{posMsg.refreshButton}</span>
          </button>
        </div>

        {loading && shiftsHistory.length === 0 ? (
          <div className="h-16 animate-pulse rounded-xl bg-slate-900" />
        ) : shiftsHistory.length === 0 ? (
          <p className="text-xs text-slate-400">{posMsg.shiftsEmptyHistory}</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
              <thead className="bg-slate-900 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="px-3 py-2.5">{posMsg.counterLabel}</th>
                  <th className="px-3 py-2.5">{posMsg.colCashier}</th>
                  <th className="px-3 py-2.5">{posMsg.openingCashLabel}</th>
                  <th className="px-3 py-2.5">{posMsg.cashSalesLabel}</th>
                  <th className="px-3 py-2.5">{posMsg.expectedCashLabel}</th>
                  <th className="px-3 py-2.5">{posMsg.varianceLabel}</th>
                  <th className="px-3 py-2.5">{posMsg.colStatus}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-200">
                {shiftsHistory.map((sh) => (
                  <tr key={sh.id} className="hover:bg-slate-900/50">
                    <td className="px-3 py-2.5 font-semibold text-white">
                      {sh.counterName}
                      <div className="text-[11px] font-normal text-slate-400">
                        {formatOrderDateTime(sh.openedAt, locale)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">{sh.cashierName ?? '—'}</td>
                    <td className="px-3 py-2.5 tabular-nums-inr">{formatINR(sh.openingCash)}</td>
                    <td className="px-3 py-2.5 text-emerald-300 tabular-nums-inr">
                      {formatINR(sh.cashSalesTotal)}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums-inr">
                      {formatINR(sh.expectedCash ?? sh.currentExpectedCash)}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums-inr">
                      {sh.variance !== null ? formatINR(sh.variance) : '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          sh.status === 'OPEN'
                            ? 'bg-emerald-950 text-emerald-300'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {formatPosShiftStatusLabel(sh.status, posMsg)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {historyMeta && historyMeta.totalItems > shiftsHistory.length && (
          <p className="text-[11px] text-slate-400">
            Showing {shiftsHistory.length} / {historyMeta.totalItems} shifts
          </p>
        )}
      </section>
    </div>
  );
}
