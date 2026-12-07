'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  formatINR,
  POS_RETURN_DISPOSITIONS,
  POS_SETTLEMENT_PAYMENT_METHODS,
  toDecimal,
  type AppLocale,
  type PaginationMetaDto,
  type PosBillEligibilityDto,
  type PosPaymentMethod,
  type PosReturnDisposition,
  type PosReturnDto,
  type PosReturnPreviewDto,
  type PosReturnSummaryDto,
  type PosSaleDto,
  type PosSaleSummaryDto,
  type PosStaffSessionDto,
  type PosVoidBillResponseDto,
} from '@grand-market/shared';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { formatOrderDateTime } from '@/lib/checkout-helpers';
import {
  buildPosReturnHistoryQueryString,
  canOverridePosRefund,
  canVoidPosBills,
  formatPosPaymentMethodLabel,
  formatPosPaymentStatusLabel,
  formatPosRefundStatusLabel,
  formatPosReturnDispositionLabel,
  formatPosSaleStatusLabel,
  generatePosReturnIdempotencyKey,
  type PosMessages,
} from '@/lib/pos-helpers';
import { formatStorefrontTemplate, type PublicAuthFetchFn } from '@/lib/storefront-helpers';

export interface PosReturnsWorkspaceProps {
  staff: PosStaffSessionDto;
  locale: AppLocale;
  posMsg: PosMessages;
  authFetch: PublicAuthFetchFn;
  initialBillId?: string | null;
  initialInvoiceNumber?: string | null;
  onSessionRefresh?: () => Promise<void>;
}

interface ReturnSelectionState {
  selected: boolean;
  quantity: string;
  disposition: PosReturnDisposition;
  dispositionNote: string;
}

export function PosReturnsWorkspace({
  staff,
  locale,
  posMsg,
  authFetch,
  initialBillId = null,
  initialInvoiceNumber = null,
  onSessionRefresh,
}: PosReturnsWorkspaceProps) {
  const canVoid = canVoidPosBills(staff.permissions);
  const canOverrideRefund = canOverridePosRefund(staff.permissions);

  // Bill lookup + quick-pick recent completed bills
  const [invoiceSearch, setInvoiceSearch] = useState(initialInvoiceNumber ?? '');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [recentBills, setRecentBills] = useState<PosSaleSummaryDto[]>([]);

  // Active bill eligibility snapshot
  const [eligibility, setEligibility] = useState<PosBillEligibilityDto | null>(null);
  const [selections, setSelections] = useState<Record<string, ReturnSelectionState>>({});

  // Return form state
  const [returnReason, setReturnReason] = useState('');
  const [refundMethod, setRefundMethod] = useState<'CASH' | 'CARD' | 'UPI'>('CASH');
  const [adminOverride, setAdminOverride] = useState(false);
  const [preview, setPreview] = useState<PosReturnPreviewDto | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [confirmingReturn, setConfirmingReturn] = useState(false);
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdReturn, setCreatedReturn] = useState<PosReturnDto | null>(null);
  const returnKeyRef = useRef<string | null>(null);

  // Void form state (Admin only)
  const [voidReason, setVoidReason] = useState('');
  const [confirmingVoid, setConfirmingVoid] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voidSuccessSale, setVoidSuccessSale] = useState<PosSaleDto | null>(null);

  // Return history filters
  const [historyReturnQuery, setHistoryReturnQuery] = useState('');
  const [historyInvoiceQuery, setHistoryInvoiceQuery] = useState('');
  const [historyDisposition, setHistoryDisposition] = useState<PosReturnDisposition | ''>('');
  const [historyFromDate, setHistoryFromDate] = useState('');
  const [historyToDate, setHistoryToDate] = useState('');
  const [historyPage, setHistoryPage] = useState(1);
  const [returnsHistory, setReturnsHistory] = useState<PosReturnSummaryDto[]>([]);
  const [historyMeta, setHistoryMeta] = useState<PaginationMetaDto>({
    page: 1,
    limit: 10,
    totalItems: 0,
    totalPages: 1,
  });
  const [loadingHistory, setLoadingHistory] = useState(true);

  const hydrateEligibility = useCallback((nextElig: PosBillEligibilityDto) => {
    setEligibility(nextElig);
    setConfirmingReturn(false);
    setConfirmingVoid(false);
    setSubmitError(null);
    setVoidError(null);
    returnKeyRef.current = null;

    const origPm = nextElig.sale.paymentMethod;
    setRefundMethod(origPm === 'CARD' ? 'CARD' : origPm === 'UPI' ? 'UPI' : 'CASH');
    setAdminOverride(false);

    const initMap: Record<string, ReturnSelectionState> = {};
    for (const item of nextElig.items) {
      initMap[item.posSaleItemId] = {
        selected: false,
        quantity: item.remainingQty,
        disposition: 'SELLABLE',
        dispositionNote: '',
      };
    }
    setSelections(initMap);
  }, []);

  const fetchEligibilityById = useCallback(
    async (billId: string) => {
      setLookingUp(true);
      setLookupError(null);
      setCreatedReturn(null);
      setVoidSuccessSale(null);
      try {
        const { body } = await authFetch<{ eligibility: PosBillEligibilityDto }>(
          `/pos/bills/${billId}/return-eligibility`,
        );
        if (!body.success || !body.data?.eligibility) {
          setLookupError(body.error?.message ?? posMsg.historyError);
          return;
        }
        setInvoiceSearch(body.data.eligibility.sale.invoiceNumber);
        hydrateEligibility(body.data.eligibility);
      } catch {
        setLookupError(posMsg.networkError);
      } finally {
        setLookingUp(false);
      }
    },
    [authFetch, hydrateEligibility, posMsg.historyError, posMsg.networkError],
  );

  const handleLookupByInvoice = useCallback(
    async (e?: React.FormEvent, explicitInvoice?: string) => {
      if (e) e.preventDefault();
      const q = (explicitInvoice ?? invoiceSearch).trim();
      if (!q) return;
      setLookingUp(true);
      setLookupError(null);
      setCreatedReturn(null);
      setVoidSuccessSale(null);
      try {
        const { body } = await authFetch<{ eligibility: PosBillEligibilityDto }>(
          `/pos/bills/lookup?invoiceNumber=${encodeURIComponent(q)}`,
        );
        if (!body.success || !body.data?.eligibility) {
          setEligibility(null);
          setLookupError(body.error?.message ?? posMsg.historyError);
          return;
        }
        hydrateEligibility(body.data.eligibility);
      } catch {
        setLookupError(posMsg.networkError);
      } finally {
        setLookingUp(false);
      }
    },
    [authFetch, hydrateEligibility, invoiceSearch, posMsg.historyError, posMsg.networkError],
  );

  const loadRecentBills = useCallback(async () => {
    try {
      const { body } = await authFetch<PosSaleSummaryDto[]>('/pos/bills?page=1&limit=8');
      if (body.success && Array.isArray(body.data)) {
        setRecentBills(body.data);
      }
    } catch {
      // Non-blocking quick-pick fetch
    }
  }, [authFetch]);

  const loadReturnHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const qs = buildPosReturnHistoryQueryString({
        page: historyPage,
        limit: 10,
        returnNumber: historyReturnQuery,
        invoiceNumber: historyInvoiceQuery,
        disposition: historyDisposition || undefined,
        fromDate: historyFromDate || undefined,
        toDate: historyToDate || undefined,
      });
      const { body } = await authFetch<PosReturnSummaryDto[]>(`/pos/returns?${qs}`);
      if (body.success && Array.isArray(body.data)) {
        setReturnsHistory(body.data);
        if (body.meta) setHistoryMeta(body.meta);
      }
    } finally {
      setLoadingHistory(false);
    }
  }, [
    authFetch,
    historyPage,
    historyReturnQuery,
    historyInvoiceQuery,
    historyDisposition,
    historyFromDate,
    historyToDate,
  ]);

  useEffect(() => {
    void loadRecentBills();
  }, [loadRecentBills]);

  useEffect(() => {
    void loadReturnHistory();
  }, [loadReturnHistory]);

  useEffect(() => {
    if (initialBillId) {
      void fetchEligibilityById(initialBillId);
    } else if (initialInvoiceNumber) {
      void handleLookupByInvoice(undefined, initialInvoiceNumber);
    }
  }, [initialBillId, initialInvoiceNumber, fetchEligibilityById, handleLookupByInvoice]);

  const selectedItemsPayload = eligibility
    ? eligibility.items
        .filter((item) => {
          const sel = selections[item.posSaleItemId];
          return (
            sel?.selected &&
            toDecimal(item.remainingQty).gt(0) &&
            /^\d+(\.\d{1,3})?$/.test(sel.quantity.trim()) &&
            Number(sel.quantity.trim()) > 0
          );
        })
        .map((item) => {
          const sel = selections[item.posSaleItemId]!;
          return {
            posSaleItemId: item.posSaleItemId,
            quantity: sel.quantity.trim(),
            disposition: sel.disposition,
            ...(sel.dispositionNote.trim() ? { dispositionNote: sel.dispositionNote.trim() } : {}),
          };
        })
    : [];

  const selectedItemsJson = JSON.stringify(selectedItemsPayload);

  // Reset idempotency key when selection changes
  useEffect(() => {
    returnKeyRef.current = null;
  }, [selections, returnReason, refundMethod, adminOverride, eligibility?.sale.id]);

  // Live server-calculated return preview
  useEffect(() => {
    const parsedItems = JSON.parse(selectedItemsJson) as typeof selectedItemsPayload;
    if (!eligibility || !eligibility.isEligibleForReturn || parsedItems.length === 0) {
      setPreview(null);
      setPreviewError(null);
      return;
    }

    let active = true;
    const timer = setTimeout(async () => {
      setPreviewing(true);
      setPreviewError(null);
      try {
        const { body } = await authFetch<{ preview: PosReturnPreviewDto }>(
          `/pos/bills/${eligibility.sale.id}/returns/preview`,
          {
            method: 'POST',
            body: JSON.stringify({
              items: parsedItems,
              refundMethod,
              adminOverride,
            }),
          },
        );
        if (!active) return;
        if (!body.success || !body.data?.preview) {
          setPreview(null);
          setPreviewError(body.error?.message ?? posMsg.previewError);
          return;
        }
        setPreview(body.data.preview);
      } catch {
        if (active) setPreviewError(posMsg.networkError);
      } finally {
        if (active) setPreviewing(false);
      }
    }, 150);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    authFetch,
    eligibility,
    selectedItemsJson,
    refundMethod,
    adminOverride,
    posMsg.previewError,
    posMsg.networkError,
  ]);

  const handleSubmitReturn = async () => {
    if (!eligibility || selectedItemsPayload.length === 0 || returnReason.trim().length < 3) return;
    setSubmittingReturn(true);
    setSubmitError(null);
    if (!returnKeyRef.current) {
      returnKeyRef.current = generatePosReturnIdempotencyKey();
    }
    try {
      const { body } = await authFetch<{ posReturn: PosReturnDto }>(
        `/pos/bills/${eligibility.sale.id}/returns`,
        {
          method: 'POST',
          body: JSON.stringify({
            idempotencyKey: returnKeyRef.current,
            items: selectedItemsPayload,
            reason: returnReason.trim(),
            refundMethod,
            adminOverride,
            confirmed: true,
          }),
        },
      );
      if (!body.success || !body.data?.posReturn) {
        setSubmitError(body.error?.message ?? posMsg.previewError);
        return;
      }
      setCreatedReturn(body.data.posReturn);
      setReturnReason('');
      setConfirmingReturn(false);
      returnKeyRef.current = null;
      await Promise.all([
        fetchEligibilityById(eligibility.sale.id),
        loadReturnHistory(),
        loadRecentBills(),
        onSessionRefresh?.(),
      ]);
      // Restore createdReturn banner cleanly after re-fetching eligibility
      setCreatedReturn(body.data.posReturn);
    } catch {
      setSubmitError(posMsg.networkError);
    } finally {
      setSubmittingReturn(false);
    }
  };

  const handleVoidBill = async () => {
    if (!eligibility || !canVoid || voidReason.trim().length < 3) return;
    setVoiding(true);
    setVoidError(null);
    try {
      const { body } = await authFetch<PosVoidBillResponseDto>(
        `/pos/bills/${eligibility.sale.id}/void`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: voidReason.trim() }),
        },
      );
      if (!body.success || !body.data?.bill) {
        setVoidError(body.error?.message ?? posMsg.historyError);
        return;
      }
      setVoidReason('');
      setConfirmingVoid(false);
      await Promise.all([
        fetchEligibilityById(eligibility.sale.id),
        loadRecentBills(),
        onSessionRefresh?.(),
      ]);
      setVoidSuccessSale(body.data.bill);
    } catch {
      setVoidError(posMsg.networkError);
    } finally {
      setVoiding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-white sm:text-2xl">{posMsg.returnsTitle}</h1>
          <p className="text-xs text-slate-400 sm:text-sm">{posMsg.returnsSubtitle}</p>
        </div>

        <Link
          href="/pos"
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{posMsg.backToBilling}</span>
        </Link>
      </div>

      {/* Original Bill Lookup + Quick Pick */}
      <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950 p-4 sm:p-5">
        <form onSubmit={(e) => void handleLookupByInvoice(e)} className="space-y-2">
          <label
            htmlFor="pos-return-invoice-search"
            className="block text-xs font-semibold text-slate-300 sm:text-sm"
          >
            {posMsg.returnLookupLabel}
          </label>
          <div className="flex flex-wrap gap-2 sm:flex-nowrap">
            <input
              id="pos-return-invoice-search"
              name="invoiceNumber"
              type="search"
              value={invoiceSearch}
              onChange={(e) => setInvoiceSearch(e.target.value)}
              placeholder={posMsg.returnLookupPlaceholder}
              className="min-h-[42px] w-full min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-white outline-none placeholder:text-slate-500 focus:border-brand-500"
            />
            <button
              type="submit"
              disabled={lookingUp || !invoiceSearch.trim()}
              className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-bold text-white hover:bg-brand-500 disabled:opacity-50 sm:text-sm"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>{lookingUp ? posMsg.lookingUpBill : posMsg.returnLookupButton}</span>
            </button>
          </div>
        </form>

        {recentBills.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {posMsg.recentBillsQuickPick}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {recentBills.map((bill) => (
                <button
                  key={bill.id}
                  type="button"
                  onClick={() => void fetchEligibilityById(bill.id)}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                    eligibility?.sale.id === bill.id
                      ? 'border-brand-500 bg-brand-600/20 text-white'
                      : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <span>{bill.invoiceNumber}</span>
                  <span className="text-emerald-300 tabular-nums-inr">
                    {formatINR(bill.totalAmount)}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    ({formatPosSaleStatusLabel(bill.status, posMsg)})
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {lookupError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-800 bg-rose-950/60 p-3 text-xs text-rose-200 sm:text-sm"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{lookupError}</span>
          </div>
        )}
      </section>

      {/* Success Banners */}
      {createdReturn && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-700 bg-emerald-950/50 p-4 text-xs text-emerald-100 sm:text-sm"
        >
          <div className="space-y-0.5">
            <p className="flex items-center gap-1.5 font-bold text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {formatStorefrontTemplate(posMsg.returnCreatedSuccess, {
                  returnNumber: createdReturn.returnNumber,
                })}
              </span>
            </p>
            <p className="text-xs text-slate-200">
              {posMsg.refundTotalLabel}:{' '}
              <strong className="tabular-nums-inr">
                {formatINR(createdReturn.totalRefundAmount)}
              </strong>{' '}
              {createdReturn.refund && (
                <span>
                  (
                  {formatPosPaymentMethodLabel(
                    createdReturn.refund.method as PosPaymentMethod,
                    posMsg,
                  )}{' '}
                  — {formatPosRefundStatusLabel(createdReturn.refund.status, posMsg)})
                </span>
              )}
            </p>
          </div>
          <Link
            href={`/pos/returns/${createdReturn.id}`}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-500"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>{posMsg.viewReturnReceiptButton}</span>
          </Link>
        </div>
      )}

      {voidSuccessSale && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-emerald-700 bg-emerald-950/50 p-4 text-xs font-semibold text-emerald-200 sm:text-sm"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {formatStorefrontTemplate(posMsg.billVoidedNotice, {
              invoice: voidSuccessSale.invoiceNumber,
            })}
          </span>
        </div>
      )}

      {/* Selected Original Sale Workspace */}
      {eligibility && (
        <div className="space-y-5">
          {/* Original Sale Header Card */}
          <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-white sm:text-lg">
                  {posMsg.originalBillHeading} — {eligibility.sale.invoiceNumber}
                </h2>
                <p className="text-xs text-slate-400">
                  {formatOrderDateTime(eligibility.sale.createdAt, locale)} •{' '}
                  {eligibility.sale.cashierName ?? '—'} ({eligibility.sale.counterName ?? '—'})
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs font-bold text-white">
                  {formatPosSaleStatusLabel(eligibility.sale.status, posMsg)}
                </span>
                <span className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs font-semibold text-slate-200">
                  {formatPosPaymentMethodLabel(eligibility.sale.paymentMethod, posMsg)} /{' '}
                  {formatPosPaymentStatusLabel(eligibility.sale.paymentStatus, posMsg)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4 sm:text-sm">
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                <p className="text-slate-400">{posMsg.colTotal}</p>
                <p className="mt-0.5 font-bold text-white tabular-nums-inr">
                  {formatINR(eligibility.sale.totalAmount)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                <p className="text-slate-400">{posMsg.refundStatusCompleted}</p>
                <p className="mt-0.5 font-bold text-emerald-300 tabular-nums-inr">
                  {formatINR(eligibility.totalRefundedAmount)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                <p className="text-slate-400">{posMsg.refundStatusPending}</p>
                <p className="mt-0.5 font-bold text-amber-300 tabular-nums-inr">
                  {formatINR(eligibility.totalPendingRefundAmount)}
                </p>
              </div>
              <div className="rounded-xl border border-emerald-800/70 bg-emerald-950/30 p-3">
                <p className="text-emerald-200">{posMsg.returnableBalanceLabel}</p>
                <p className="mt-0.5 font-extrabold text-emerald-300 tabular-nums-inr">
                  {formatINR(eligibility.remainingRefundableAmount)}
                </p>
              </div>
            </div>

            {!eligibility.isEligibleForReturn && eligibility.returnIneligibilityReason && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-amber-700/70 bg-amber-950/50 p-3 text-xs text-amber-200"
              >
                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{eligibility.returnIneligibilityReason}</span>
              </div>
            )}
          </section>

          {/* Selectable Items & Preview Grid */}
          {eligibility.isEligibleForReturn && (
            <div className="grid items-start gap-5 lg:grid-cols-12">
              {/* Items Selection */}
              <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4 lg:col-span-7">
                {eligibility.items.map((item) => {
                  const sel = selections[item.posSaleItemId] ?? {
                    selected: false,
                    quantity: item.remainingQty,
                    disposition: 'SELLABLE' as PosReturnDisposition,
                    dispositionNote: '',
                  };
                  const canReturnItem = toDecimal(item.remainingQty).gt(0);
                  const hasExpiredBatch = item.batchTraces.some(
                    (b) => toDecimal(b.remainingAllocatedQty).gt(0) && b.batchStatus === 'EXPIRED',
                  );

                  return (
                    <div
                      key={item.posSaleItemId}
                      className={`space-y-3 rounded-xl border p-3.5 ${
                        sel.selected
                          ? 'border-brand-500 bg-slate-900'
                          : 'border-slate-800 bg-slate-900/50'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <label className="inline-flex cursor-pointer items-start gap-2.5">
                          <input
                            id={`ret-select-${item.posSaleItemId}`}
                            name={`select_${item.posSaleItemId}`}
                            type="checkbox"
                            disabled={!canReturnItem}
                            checked={Boolean(sel.selected)}
                            onChange={(e) =>
                              setSelections((prev) => ({
                                ...prev,
                                [item.posSaleItemId]: { ...sel, selected: e.target.checked },
                              }))
                            }
                            aria-label={posMsg.selectItemReturn}
                            className="mt-1 h-4 w-4 rounded border-slate-600 bg-slate-950 text-brand-600"
                          />
                          <div>
                            <p className="text-sm font-bold text-white">{item.nameSnapshot}</p>
                            <p className="text-xs text-slate-400">
                              {posMsg.purchasedQtyLabel}:{' '}
                              <strong className="text-slate-200 tabular-nums-inr">
                                {item.purchasedQty}
                              </strong>{' '}
                              {item.unitSnapshot} • {posMsg.returnedQtyLabel}:{' '}
                              <strong className="text-amber-300 tabular-nums-inr">
                                {item.returnedQty}
                              </strong>{' '}
                              • {posMsg.remainingQtyLabel}:{' '}
                              <strong className="text-emerald-300 tabular-nums-inr">
                                {item.remainingQty}
                              </strong>
                            </p>
                          </div>
                        </label>

                        <div className="text-right text-xs">
                          <p className="text-slate-400">{posMsg.netPaidLabel}</p>
                          <p className="font-bold text-white tabular-nums-inr">
                            {formatINR(item.netPaidTotal)}
                          </p>
                        </div>
                      </div>

                      {item.batchTraces.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-300">
                          {item.batchTraces.map((b) => (
                            <span
                              key={b.batchId}
                              className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-0.5"
                            >
                              {b.batchNumber} ({b.batchStatus}, rem: {b.remainingAllocatedQty})
                            </span>
                          ))}
                        </div>
                      )}

                      {hasExpiredBatch && sel.disposition === 'SELLABLE' && (
                        <p className="rounded-lg border border-rose-800 bg-rose-950/60 px-2.5 py-1.5 text-xs text-rose-200">
                          {posMsg.expiredBatchWarning}
                        </p>
                      )}

                      {canReturnItem && sel.selected && (
                        <div className="grid gap-2.5 border-t border-slate-800 pt-2.5 sm:grid-cols-2">
                          <div className="space-y-1">
                            <label
                              htmlFor={`ret-qty-${item.posSaleItemId}`}
                              className="block text-[11px] font-semibold text-slate-300"
                            >
                              {posMsg.returnQtyInputLabel} ({item.unitSnapshot})
                            </label>
                            <input
                              id={`ret-qty-${item.posSaleItemId}`}
                              name={`qty_${item.posSaleItemId}`}
                              type="text"
                              inputMode={item.allowDecimalQty ? 'decimal' : 'numeric'}
                              value={sel.quantity}
                              onChange={(e) =>
                                setSelections((prev) => ({
                                  ...prev,
                                  [item.posSaleItemId]: { ...sel, quantity: e.target.value },
                                }))
                              }
                              className="min-h-[38px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs font-bold text-white outline-none focus:border-brand-500 tabular-nums-inr"
                            />
                          </div>

                          <div className="space-y-1">
                            <label
                              htmlFor={`ret-disp-${item.posSaleItemId}`}
                              className="block text-[11px] font-semibold text-slate-300"
                            >
                              {posMsg.dispositionLabel}
                            </label>
                            <select
                              id={`ret-disp-${item.posSaleItemId}`}
                              name={`disposition_${item.posSaleItemId}`}
                              value={sel.disposition}
                              onChange={(e) =>
                                setSelections((prev) => ({
                                  ...prev,
                                  [item.posSaleItemId]: {
                                    ...sel,
                                    disposition: e.target.value as PosReturnDisposition,
                                  },
                                }))
                              }
                              className="min-h-[38px] w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 text-xs font-semibold text-white outline-none focus:border-brand-500"
                            >
                              {POS_RETURN_DISPOSITIONS.map((d) => (
                                <option key={d} value={d}>
                                  {formatPosReturnDispositionLabel(d, posMsg)}
                                </option>
                              ))}
                            </select>
                          </div>

                          {sel.disposition !== 'SELLABLE' && (
                            <div className="space-y-1 sm:col-span-2">
                              <p className="rounded-lg border border-amber-800/80 bg-amber-950/50 px-2.5 py-1.5 text-[11px] text-amber-200">
                                {sel.disposition === 'QUARANTINED'
                                  ? posMsg.dispositionQuarantineNote
                                  : formatStorefrontTemplate(posMsg.dispositionWarningNonSellable, {
                                      disposition: sel.disposition,
                                    })}
                              </p>
                              <input
                                id={`ret-note-${item.posSaleItemId}`}
                                name={`note_${item.posSaleItemId}`}
                                type="text"
                                value={sel.dispositionNote}
                                onChange={(e) =>
                                  setSelections((prev) => ({
                                    ...prev,
                                    [item.posSaleItemId]: {
                                      ...sel,
                                      dispositionNote: e.target.value,
                                    },
                                  }))
                                }
                                placeholder={posMsg.dispositionNotePlaceholder}
                                aria-label={posMsg.dispositionNotePlaceholder}
                                className="min-h-[36px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs text-white outline-none focus:border-brand-500"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </section>

              {/* Refund Summary & Confirmation Panel */}
              <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950 p-4 lg:col-span-5">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <h3 className="text-sm font-bold text-white sm:text-base">
                    {posMsg.returnPreviewHeading}
                  </h3>
                  {previewing && (
                    <Loader2 className="h-4 w-4 animate-spin text-emerald-300" aria-hidden="true" />
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="pos-return-reason"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    {posMsg.returnReasonLabel}
                  </label>
                  <textarea
                    id="pos-return-reason"
                    name="returnReason"
                    rows={2}
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    placeholder={posMsg.returnReasonPlaceholder}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white outline-none focus:border-brand-500 sm:text-sm"
                  />
                </div>

                {/* Refund Method & Admin Override */}
                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-slate-300">
                    {posMsg.refundMethodLabel}
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {POS_SETTLEMENT_PAYMENT_METHODS.map((pm) => {
                      const matchesOrig =
                        pm ===
                        (eligibility.sale.paymentMethod === 'CARD'
                          ? 'CARD'
                          : eligibility.sale.paymentMethod === 'UPI'
                            ? 'UPI'
                            : 'CASH');
                      const allowed = matchesOrig || (canOverrideRefund && adminOverride);
                      return (
                        <button
                          key={pm}
                          type="button"
                          disabled={!allowed}
                          onClick={() => setRefundMethod(pm)}
                          className={`min-h-[38px] rounded-xl border text-xs font-bold transition ${
                            refundMethod === pm
                              ? 'border-brand-500 bg-brand-600 text-white'
                              : 'border-slate-700 bg-slate-900 text-slate-300 disabled:opacity-40'
                          }`}
                        >
                          {formatPosPaymentMethodLabel(pm, posMsg)}
                        </button>
                      );
                    })}
                  </div>

                  {canOverrideRefund && (
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-amber-200">
                      <input
                        id="pos-refund-admin-override"
                        name="adminOverride"
                        type="checkbox"
                        checked={adminOverride}
                        onChange={(e) => {
                          setAdminOverride(e.target.checked);
                          if (!e.target.checked) {
                            const orig = eligibility.sale.paymentMethod;
                            setRefundMethod(
                              orig === 'CARD' ? 'CARD' : orig === 'UPI' ? 'UPI' : 'CASH',
                            );
                          }
                        }}
                        className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-amber-600"
                      />
                      <span>{posMsg.adminOverrideToggle}</span>
                    </label>
                  )}

                  {refundMethod !== 'CASH' && (
                    <p className="rounded-xl border border-sky-800/70 bg-sky-950/40 p-2.5 text-[11px] text-sky-200">
                      {posMsg.pendingGatewayWarning}
                    </p>
                  )}
                </div>

                {previewError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-rose-800 bg-rose-950/70 p-2.5 text-xs text-rose-200"
                  >
                    {previewError}
                  </p>
                )}

                {submitError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-rose-800 bg-rose-950/70 p-2.5 text-xs text-rose-200"
                  >
                    {submitError}
                  </p>
                )}

                <dl className="space-y-1.5 border-t border-slate-800 pt-3 text-xs sm:text-sm">
                  <div className="flex justify-between text-slate-300">
                    <dt>{posMsg.refundSubtotalLabel}</dt>
                    <dd className="font-semibold text-white tabular-nums-inr">
                      {formatINR(preview?.subtotal ?? '0.00')}
                    </dd>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <dt>{posMsg.refundDiscountLabel}</dt>
                    <dd className="font-semibold text-emerald-300 tabular-nums-inr">
                      -{formatINR(preview?.discountAmount ?? '0.00')}
                    </dd>
                  </div>
                  <div className="flex justify-between text-xs text-slate-400">
                    <dt>{posMsg.refundGstLabel}</dt>
                    <dd className="tabular-nums-inr">
                      {formatINR(preview?.taxAmount ?? '0.00')} (
                      {formatINR(preview?.cgstAmount ?? '0.00')} +{' '}
                      {formatINR(preview?.sgstAmount ?? '0.00')})
                    </dd>
                  </div>
                  <div className="flex justify-between border-t border-slate-800 pt-2 text-base font-extrabold text-white">
                    <dt>{posMsg.refundTotalLabel}</dt>
                    <dd className="text-emerald-300 tabular-nums-inr">
                      {formatINR(preview?.totalRefundAmount ?? '0.00')}
                    </dd>
                  </div>
                  {preview && (
                    <div className="flex justify-between text-xs text-slate-300">
                      <dt>{posMsg.expectedRefundStatusLabel}</dt>
                      <dd className="font-bold text-amber-300">
                        {formatPosRefundStatusLabel(preview.expectedRefundStatus, posMsg)}
                      </dd>
                    </div>
                  )}
                </dl>

                {!confirmingReturn ? (
                  <button
                    type="button"
                    disabled={
                      !preview ||
                      selectedItemsPayload.length === 0 ||
                      returnReason.trim().length < 3
                    }
                    onClick={() => setConfirmingReturn(true)}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-bold text-white hover:bg-brand-500 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    <span>{posMsg.reviewAndConfirmReturn}</span>
                  </button>
                ) : (
                  <div className="space-y-3 rounded-xl border border-amber-700 bg-amber-950/40 p-3.5 text-xs">
                    <p className="font-bold text-amber-200">{posMsg.confirmReturnTitle}</p>
                    <p className="text-slate-200">
                      {formatStorefrontTemplate(posMsg.confirmReturnWarning, {
                        amount: formatINR(preview?.totalRefundAmount ?? '0.00'),
                        method: formatPosPaymentMethodLabel(refundMethod, posMsg),
                        status: formatPosRefundStatusLabel(
                          preview?.expectedRefundStatus ?? 'PENDING',
                          posMsg,
                        ),
                      })}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={submittingReturn}
                        onClick={() => void handleSubmitReturn()}
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        {submittingReturn ? posMsg.processingReturn : posMsg.submitConfirmedReturn}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingReturn(false)}
                        className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-700 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                      >
                        {posMsg.cancelConfirmation}
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* Previous Returns & Refund Ledger on this Bill */}
          {(eligibility.previousReturns.length > 0 || eligibility.refunds.length > 0) && (
            <div className="grid gap-5 lg:grid-cols-2">
              <section className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-950 p-4">
                <h3 className="text-sm font-bold text-white">{posMsg.previousReturnsHeading}</h3>
                {eligibility.previousReturns.map((ret) => (
                  <div
                    key={ret.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-bold text-white">{ret.returnNumber}</p>
                      <p className="text-slate-400">
                        {formatOrderDateTime(ret.createdAt, locale)} • {ret.reason}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-emerald-300 tabular-nums-inr">
                        {formatINR(ret.totalRefundAmount)}
                      </span>
                      <Link
                        href={`/pos/returns/${ret.id}`}
                        className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800"
                      >
                        {posMsg.viewReceiptLink}
                      </Link>
                    </div>
                  </div>
                ))}
              </section>

              <section className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-950 p-4">
                <h3 className="text-sm font-bold text-white">{posMsg.refundsLedgerHeading}</h3>
                {eligibility.refunds.map((rf) => (
                  <div
                    key={rf.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-bold text-white">
                        {rf.refundNumber} (
                        {formatPosPaymentMethodLabel(rf.method as PosPaymentMethod, posMsg)})
                      </p>
                      <p className="text-slate-400">{rf.reason}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-white tabular-nums-inr">
                        {formatINR(rf.amount)}
                      </p>
                      <span
                        className={`text-[11px] font-bold ${
                          rf.status === 'COMPLETED' ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        {formatPosRefundStatusLabel(rf.status, posMsg)}
                      </span>
                    </div>
                  </div>
                ))}
              </section>
            </div>
          )}

          {/* Controlled Bill Void Section (Admin Only) */}
          {canVoid && (
            <section className="space-y-3 rounded-2xl border border-rose-900/70 bg-slate-950 p-4 sm:p-5">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-bold text-rose-300 sm:text-base">
                    {posMsg.voidSectionHeading}
                  </h3>
                  <p className="text-xs text-slate-300">{posMsg.voidSectionBody}</p>
                </div>
              </div>

              {!eligibility.isEligibleForVoid ? (
                <p className="rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs text-slate-400">
                  {eligibility.voidIneligibilityReason}
                </p>
              ) : (
                <div className="space-y-3">
                  {voidError && (
                    <p
                      role="alert"
                      className="rounded-xl border border-rose-800 bg-rose-950/70 p-2.5 text-xs text-rose-200"
                    >
                      {voidError}
                    </p>
                  )}

                  <input
                    id="pos-void-reason"
                    name="voidReason"
                    type="text"
                    value={voidReason}
                    onChange={(e) => setVoidReason(e.target.value)}
                    placeholder={posMsg.voidReasonPlaceholder}
                    aria-label={posMsg.voidReasonPlaceholder}
                    className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-white outline-none focus:border-rose-500 sm:text-sm"
                  />

                  {!confirmingVoid ? (
                    <button
                      type="button"
                      disabled={voidReason.trim().length < 3}
                      onClick={() => setConfirmingVoid(true)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-rose-700 px-4 text-xs font-bold text-white hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Ban className="h-4 w-4" aria-hidden="true" />
                      <span>{posMsg.voidBillButton}</span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-700 bg-rose-950/50 p-3">
                      <span className="text-xs font-bold text-rose-200">
                        {posMsg.confirmVoidPrompt} ({eligibility.sale.invoiceNumber})
                      </span>
                      <button
                        type="button"
                        disabled={voiding}
                        onClick={() => void handleVoidBill()}
                        className="inline-flex min-h-[36px] items-center rounded-xl bg-rose-600 px-3.5 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                      >
                        {voiding ? posMsg.voidingBill : posMsg.confirmVoidAction}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingVoid(false)}
                        className="inline-flex min-h-[36px] items-center rounded-xl border border-slate-700 px-3 text-xs font-semibold text-slate-200"
                      >
                        {posMsg.cancelConfirmation}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Return History Table & Filters */}
      <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-white sm:text-lg">
            {posMsg.returnHistoryHeading}
          </h2>
          <button
            type="button"
            onClick={() => void loadReturnHistory()}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-slate-700 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{posMsg.refreshButton}</span>
          </button>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <input
            id="pos-ret-filter-num"
            name="returnNumberFilter"
            type="search"
            value={historyReturnQuery}
            onChange={(e) => {
              setHistoryReturnQuery(e.target.value);
              setHistoryPage(1);
            }}
            placeholder={posMsg.returnNumberSearchPlaceholder}
            aria-label={posMsg.returnNumberSearchPlaceholder}
            className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-white outline-none focus:border-brand-500"
          />
          <input
            id="pos-ret-filter-inv"
            name="invoiceNumberFilter"
            type="search"
            value={historyInvoiceQuery}
            onChange={(e) => {
              setHistoryInvoiceQuery(e.target.value);
              setHistoryPage(1);
            }}
            placeholder={posMsg.invoiceSearchPlaceholder}
            aria-label={posMsg.invoiceSearchPlaceholder}
            className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-white outline-none focus:border-brand-500"
          />
          <select
            id="pos-ret-filter-disp"
            name="dispositionFilter"
            aria-label={posMsg.dispositionLabel}
            value={historyDisposition}
            onChange={(e) => {
              setHistoryDisposition(e.target.value as PosReturnDisposition | '');
              setHistoryPage(1);
            }}
            className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-white outline-none focus:border-brand-500"
          >
            <option value="">{posMsg.allDispositions}</option>
            {POS_RETURN_DISPOSITIONS.map((d) => (
              <option key={d} value={d}>
                {formatPosReturnDispositionLabel(d, posMsg)}
              </option>
            ))}
          </select>
          <input
            id="pos-ret-filter-from"
            name="fromDate"
            type="date"
            aria-label="From date"
            value={historyFromDate}
            onChange={(e) => {
              setHistoryFromDate(e.target.value);
              setHistoryPage(1);
            }}
            className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-white outline-none focus:border-brand-500"
          />
          <input
            id="pos-ret-filter-to"
            name="toDate"
            type="date"
            aria-label="To date"
            value={historyToDate}
            onChange={(e) => {
              setHistoryToDate(e.target.value);
              setHistoryPage(1);
            }}
            className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-white outline-none focus:border-brand-500"
          />
        </div>

        {loadingHistory ? (
          <div className="h-20 animate-pulse rounded-xl bg-slate-900" />
        ) : returnsHistory.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">{posMsg.returnHistoryEmpty}</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
              <thead className="bg-slate-900 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="px-3 py-2.5">{posMsg.colReturnNumber}</th>
                  <th className="px-3 py-2.5">{posMsg.colInvoice}</th>
                  <th className="px-3 py-2.5">{posMsg.colDateTime}</th>
                  <th className="px-3 py-2.5">{posMsg.colItems}</th>
                  <th className="px-3 py-2.5">{posMsg.colRefundMethodStatus}</th>
                  <th className="px-3 py-2.5">{posMsg.colRefundTotal}</th>
                  <th className="px-3 py-2.5 text-right">{posMsg.colActions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-200">
                {returnsHistory.map((ret) => (
                  <tr key={ret.id} className="hover:bg-slate-900/50">
                    <td className="px-3 py-2.5 font-bold text-white">{ret.returnNumber}</td>
                    <td className="px-3 py-2.5">{ret.invoiceNumber}</td>
                    <td className="px-3 py-2.5 text-slate-400">
                      {formatOrderDateTime(ret.createdAt, locale)}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums-inr">{ret.itemCount}</td>
                    <td className="px-3 py-2.5">
                      {ret.refund ? (
                        <div>
                          <span>
                            {formatPosPaymentMethodLabel(
                              ret.refund.method as PosPaymentMethod,
                              posMsg,
                            )}
                          </span>
                          <div
                            className={`text-[11px] font-semibold ${
                              ret.refund.status === 'COMPLETED'
                                ? 'text-emerald-300'
                                : 'text-amber-300'
                            }`}
                          >
                            {formatPosRefundStatusLabel(ret.refund.status, posMsg)}
                          </div>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-bold text-emerald-300 tabular-nums-inr">
                      {formatINR(ret.totalRefundAmount)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Link
                        href={`/pos/returns/${ret.id}`}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                      >
                        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{posMsg.viewReceiptLink}</span>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {historyMeta.totalPages > 1 && (
          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
            <span>
              Page {historyMeta.page} / {historyMeta.totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={historyMeta.page <= 1}
                onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                className="inline-flex min-h-[34px] items-center rounded-xl border border-slate-700 px-3 text-slate-200 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={historyMeta.page >= historyMeta.totalPages}
                onClick={() => setHistoryPage((p) => p + 1)}
                className="inline-flex min-h-[34px] items-center rounded-xl border border-slate-700 px-3 text-slate-200 disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
