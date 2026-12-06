'use client';

import { useState } from 'react';
import {
  BATCH_STATUSES,
  formatINR,
  type AdminProductDto,
  type AppLocale,
  type BatchStatus,
  type ExpirySweepResultDto,
  type PaginationMetaDto,
  type ProductBatchDto,
} from '@grand-market/shared';
import { RefreshCw } from 'lucide-react';
import type { ApiEnvelope, ApiFetchOptions } from '@/lib/api-client';
import {
  formatInventoryDisplayQty,
  getAllowedBatchStatusActions,
  getBatchStatusLabel,
  getLocalizedProductName,
  interpolateTemplate,
  submitBatchStatusUpdate,
  type BatchListFilters,
  type InventoryMessages,
} from '@/lib/inventory-helpers';
import { ConfirmationModal } from './ConfirmationModal';
import { ProductSearchSelector } from './ProductSearchSelector';

export interface BatchListViewProps {
  products: AdminProductDto[];
  batches: ProductBatchDto[];
  meta: PaginationMetaDto;
  filters: BatchListFilters;
  loading: boolean;
  sweeping: boolean;
  sweepBanner: string | null;
  locale: AppLocale;
  msg: InventoryMessages;
  authFetch: <T>(
    path: string,
    options?: Omit<ApiFetchOptions, 'accessToken'>,
  ) => Promise<{ status: number; body: ApiEnvelope<T> }>;
  onFiltersChange: (next: Partial<BatchListFilters>) => void;
  onResetFilters: () => void;
  onRunExpirySweep: () => Promise<ExpirySweepResultDto | null>;
  onStatusUpdated: () => Promise<void> | void;
  onNavigateTab: (
    tab: 'adjust' | 'movements',
    opts: { productId?: string; batchId?: string },
  ) => void;
}

export function BatchListView({
  products,
  batches,
  meta,
  filters,
  loading,
  sweeping,
  sweepBanner,
  locale,
  msg,
  authFetch,
  onFiltersChange,
  onResetFilters,
  onRunExpirySweep,
  onStatusUpdated,
  onNavigateTab,
}: BatchListViewProps) {
  const [pendingTransition, setPendingTransition] = useState<{
    batch: ProductBatchDto;
    targetStatus: 'ACTIVE' | 'QUARANTINED' | 'EXPIRED';
  } | null>(null);
  const [transitionNote, setTransitionNote] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [confirmSweepOpen, setConfirmSweepOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const statusBadgeClass = (status: BatchStatus) => {
    switch (status) {
      case 'ACTIVE':
        return 'bg-emerald-100 text-emerald-800';
      case 'DEPLETED':
        return 'bg-slate-200 text-slate-700';
      case 'QUARANTINED':
        return 'bg-amber-100 text-amber-800';
      case 'EXPIRED':
        return 'bg-rose-100 text-rose-800';
    }
  };

  const handleConfirmTransition = async () => {
    if (!pendingTransition || updatingStatus) return;
    setUpdatingStatus(true);
    setActionError(null);
    setActionSuccess(null);

    try {
      const { batch, targetStatus } = pendingTransition;
      const outcome = await submitBatchStatusUpdate(
        authFetch,
        batch,
        targetStatus,
        transitionNote,
        msg,
      );

      if (!outcome.ok) {
        setActionError(outcome.error);
        setPendingTransition(null);
        return;
      }

      setActionSuccess(
        interpolateTemplate(msg.batchStatusSuccess, {
          batchNumber: batch.batchNumber,
          status: getBatchStatusLabel(outcome.batch.status, msg),
        }),
      );
      setPendingTransition(null);
      setTransitionNote('');
      await onStatusUpdated();
    } catch {
      setActionError(msg.errServerGeneric);
      setPendingTransition(null);
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleConfirmSweep = async () => {
    await onRunExpirySweep();
    setConfirmSweepOpen(false);
  };

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 sm:text-lg">{msg.batchesTitle}</h2>
            <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">{msg.batchesSubtitle}</p>
          </div>
          <button
            type="button"
            disabled={sweeping}
            onClick={() => setConfirmSweepOpen(true)}
            className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-60 sm:text-sm"
          >
            <RefreshCw className={`h-4 w-4 ${sweeping ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{sweeping ? msg.runningSweep : msg.runExpirySweep}</span>
          </button>
        </div>

        {sweepBanner && (
          <div
            role="status"
            className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900 sm:text-sm"
          >
            {sweepBanner}
          </div>
        )}

        {actionError && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 sm:text-sm"
          >
            {actionError}
          </div>
        )}

        {actionSuccess && (
          <div
            role="status"
            className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900 sm:text-sm"
          >
            {actionSuccess}
          </div>
        )}

        {/* Filters */}
        <div className="mb-5 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <ProductSearchSelector
              id="batch-filter-product"
              label={msg.filterProductLabel}
              products={products}
              selectedProductId={filters.productId ?? ''}
              onChange={(val) => onFiltersChange({ productId: val || undefined, page: 1 })}
              locale={locale}
              msg={msg}
              allowAllOption
            />
          </div>

          <div className="space-y-1 self-end">
            <label
              htmlFor="batch-filter-status"
              className="block text-xs font-semibold text-slate-700"
            >
              {msg.filterStatusLabel}
            </label>
            <select
              id="batch-filter-status"
              value={filters.status ?? ''}
              onChange={(e) =>
                onFiltersChange({ status: e.target.value as BatchStatus | '', page: 1 })
              }
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs outline-none focus:border-brand-700 sm:text-sm"
            >
              <option value="">{msg.allStatusesOption}</option>
              {BATCH_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {getBatchStatusLabel(st, msg)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1 self-end">
            <label
              htmlFor="batch-filter-expiry"
              className="block text-xs font-semibold text-slate-700"
            >
              {msg.filterExpiryLabel}
            </label>
            <div className="flex gap-2">
              <select
                id="batch-filter-expiry"
                value={filters.expiringWithinDays ?? ''}
                onChange={(e) => onFiltersChange({ expiringWithinDays: e.target.value, page: 1 })}
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-xs outline-none focus:border-brand-700 sm:text-sm"
              >
                <option value="">{msg.expiryAllOption}</option>
                <option value="0">{msg.expiryOverdueTodayOption}</option>
                <option value="7">{msg.expiry7DaysOption}</option>
                <option value="15">{msg.expiry15DaysOption}</option>
                <option value="30">{msg.expiry30DaysOption}</option>
                <option value="90">{msg.expiry90DaysOption}</option>
              </select>
              <button
                type="button"
                onClick={onResetFilters}
                className="min-h-[44px] shrink-0 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {msg.resetFilters}
              </button>
            </div>
          </div>
        </div>

        {/* Batch List */}
        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">{msg.loading}</p>
        ) : batches.length === 0 ? (
          <div className="rounded-xl bg-slate-50 p-6 text-center">
            <p className="text-sm text-slate-600">{msg.batchesEmpty}</p>
            <button
              type="button"
              onClick={onResetFilters}
              className="mt-3 min-h-[38px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              {msg.resetFilters}
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="space-y-3 lg:hidden">
              {batches.map((b) => {
                const allowDec = b.product?.allowDecimalQty ?? true;
                const prodTitle = b.product
                  ? getLocalizedProductName(b.product, locale).primary
                  : b.productId;
                const rem = formatInventoryDisplayQty(
                  b.remainingQty,
                  allowDec,
                  b.product?.unitLabel,
                );
                const init = formatInventoryDisplayQty(
                  b.initialQty,
                  allowDec,
                  b.product?.unitLabel,
                );
                const allowed = getAllowedBatchStatusActions(b);

                return (
                  <div
                    key={b.id}
                    className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/40 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900">{prodTitle}</p>
                        <p className="truncate text-xs text-slate-600">
                          #{b.batchNumber} {b.supplierName ? `• ${b.supplierName}` : ''}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusBadgeClass(b.status)}`}
                      >
                        {getBatchStatusLabel(b.status, msg)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs text-slate-700 tabular-nums-inr">
                      <div>
                        <span className="text-slate-500">{msg.colRemaining}: </span>
                        <strong>
                          {rem} / {init}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500">{msg.colBatchCost}: </span>
                        <strong>{formatINR(b.costPrice)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">{msg.recShort}: </span>
                        {b.receivedAt.slice(0, 10)}
                      </div>
                      <div>
                        <span className="text-slate-500">{msg.expShort}: </span>
                        <span className={b.isExpired ? 'font-bold text-rose-700' : ''}>
                          {b.expiryDate ?? msg.noExpiry}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {allowed.canQuarantine && (
                        <button
                          type="button"
                          onClick={() => {
                            setTransitionNote('');
                            setPendingTransition({ batch: b, targetStatus: 'QUARANTINED' });
                          }}
                          className="min-h-[36px] rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900"
                        >
                          {msg.actionQuarantine}
                        </button>
                      )}
                      {allowed.canActivate && (
                        <button
                          type="button"
                          onClick={() => {
                            setTransitionNote('');
                            setPendingTransition({ batch: b, targetStatus: 'ACTIVE' });
                          }}
                          className="min-h-[36px] rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-900"
                        >
                          {msg.actionSetActive}
                        </button>
                      )}
                      {allowed.canExpire && (
                        <button
                          type="button"
                          onClick={() => {
                            setTransitionNote('');
                            setPendingTransition({ batch: b, targetStatus: 'EXPIRED' });
                          }}
                          className="min-h-[36px] rounded-lg border border-rose-300 bg-rose-50 px-2.5 text-xs font-semibold text-rose-800"
                        >
                          {msg.actionMarkExpired}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onNavigateTab('adjust', { productId: b.productId, batchId: b.id })
                        }
                        className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
                      >
                        {msg.actionAdjustStock}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigateTab('movements', { productId: b.productId, batchId: b.id })
                        }
                        className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
                      >
                        {msg.actionViewMovements}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-3 pr-4">{msg.colProduct}</th>
                    <th className="py-3 pr-4">{msg.colBatchNumber}</th>
                    <th className="py-3 pr-4">{msg.colDates}</th>
                    <th className="py-3 pr-4">{msg.colRemaining}</th>
                    <th className="py-3 pr-4">{msg.colBatchCost}</th>
                    <th className="py-3 pr-4">{msg.colBatchStatus}</th>
                    <th className="py-3 text-right">{msg.colActions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {batches.map((b) => {
                    const allowDec = b.product?.allowDecimalQty ?? true;
                    const names = b.product
                      ? getLocalizedProductName(b.product, locale)
                      : { primary: b.productId, secondary: '' };
                    const rem = formatInventoryDisplayQty(
                      b.remainingQty,
                      allowDec,
                      b.product?.unitLabel,
                    );
                    const init = formatInventoryDisplayQty(
                      b.initialQty,
                      allowDec,
                      b.product?.unitLabel,
                    );
                    const allowed = getAllowedBatchStatusActions(b);

                    return (
                      <tr key={b.id} className="hover:bg-slate-50/80">
                        <td className="py-3 pr-4">
                          <p className="font-semibold text-slate-900">{names.primary}</p>
                          <p className="text-xs text-slate-500">
                            {b.product?.sku ?? ''} {names.secondary ? `• ${names.secondary}` : ''}
                          </p>
                        </td>
                        <td className="py-3 pr-4">
                          <p className="font-semibold text-slate-900">#{b.batchNumber}</p>
                          <p className="text-xs text-slate-500">{b.supplierName ?? '—'}</p>
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-700 tabular-nums-inr">
                          <div>
                            {msg.recShort}: {b.receivedAt.slice(0, 10)}
                          </div>
                          <div className={b.isExpired ? 'font-bold text-rose-700' : ''}>
                            {msg.expShort}: {b.expiryDate ?? msg.noExpiry}
                          </div>
                          {b.mfgDate && (
                            <div className="text-slate-500">
                              {msg.mfgShort}: {b.mfgDate}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-4 font-bold text-slate-900 tabular-nums-inr">
                          {rem} <span className="text-xs font-normal text-slate-500">/ {init}</span>
                        </td>
                        <td className="py-3 pr-4 text-slate-700 tabular-nums-inr">
                          {formatINR(b.costPrice)}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            title={
                              b.status === 'EXPIRED' ? msg.expiredReactivateBlockedTitle : undefined
                            }
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${statusBadgeClass(b.status)}`}
                          >
                            {getBatchStatusLabel(b.status, msg)}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {allowed.canQuarantine && (
                              <button
                                type="button"
                                onClick={() => {
                                  setTransitionNote('');
                                  setPendingTransition({ batch: b, targetStatus: 'QUARANTINED' });
                                }}
                                className="min-h-[34px] rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                              >
                                {msg.actionQuarantine}
                              </button>
                            )}
                            {allowed.canActivate && (
                              <button
                                type="button"
                                onClick={() => {
                                  setTransitionNote('');
                                  setPendingTransition({ batch: b, targetStatus: 'ACTIVE' });
                                }}
                                className="min-h-[34px] rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                              >
                                {msg.actionSetActive}
                              </button>
                            )}
                            {allowed.canExpire && (
                              <button
                                type="button"
                                onClick={() => {
                                  setTransitionNote('');
                                  setPendingTransition({ batch: b, targetStatus: 'EXPIRED' });
                                }}
                                className="min-h-[34px] rounded-lg border border-rose-300 bg-rose-50 px-2.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                              >
                                {msg.actionMarkExpired}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onNavigateTab('adjust', { productId: b.productId, batchId: b.id })
                              }
                              className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              {msg.actionAdjustStock}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onNavigateTab('movements', {
                                  productId: b.productId,
                                  batchId: b.id,
                                })
                              }
                              className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              {msg.actionViewMovements}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {meta.totalPages > 1 && (
              <div className="mt-4 flex flex-col items-center justify-between gap-3 border-t border-slate-100 pt-4 sm:flex-row">
                <p className="text-xs text-slate-600 tabular-nums-inr">
                  {interpolateTemplate(msg.paginationSummary, {
                    page: meta.page,
                    totalPages: meta.totalPages,
                    totalItems: meta.totalItems,
                  })}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={meta.page <= 1}
                    onClick={() => onFiltersChange({ page: meta.page - 1 })}
                    className="min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    {msg.previousPage}
                  </button>
                  <button
                    type="button"
                    disabled={meta.page >= meta.totalPages}
                    onClick={() => onFiltersChange({ page: meta.page + 1 })}
                    className="min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    {msg.nextPage}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <ConfirmationModal
        open={pendingTransition !== null}
        title={msg.batchStatusConfirmTitle}
        description={
          pendingTransition
            ? interpolateTemplate(msg.batchStatusConfirmBody, {
                batchNumber: pendingTransition.batch.batchNumber,
                fromStatus: getBatchStatusLabel(pendingTransition.batch.status, msg),
                toStatus: getBatchStatusLabel(pendingTransition.targetStatus, msg),
              })
            : ''
        }
        confirmLabel={updatingStatus ? msg.updatingStatus : msg.confirmStatusChange}
        cancelLabel={msg.cancel}
        isSubmitting={updatingStatus}
        tone={pendingTransition?.targetStatus === 'ACTIVE' ? 'brand' : 'danger'}
        onConfirm={() => void handleConfirmTransition()}
        onCancel={() => setPendingTransition(null)}
      >
        <div className="space-y-1">
          <label
            htmlFor="batch-transition-note"
            className="block text-xs font-semibold text-slate-700"
          >
            {msg.batchStatusReasonLabel}
          </label>
          <input
            id="batch-transition-note"
            type="text"
            maxLength={500}
            value={transitionNote}
            onChange={(e) => setTransitionNote(e.target.value)}
            placeholder={msg.batchStatusReasonPlaceholder}
            className="min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-xs outline-none focus:border-brand-700 sm:text-sm"
          />
        </div>
      </ConfirmationModal>

      <ConfirmationModal
        open={confirmSweepOpen}
        title={msg.sweepConfirmTitle}
        description={msg.sweepConfirmBody}
        confirmLabel={sweeping ? msg.runningSweep : msg.sweepConfirmButton}
        cancelLabel={msg.cancel}
        isSubmitting={sweeping}
        tone="danger"
        onConfirm={() => void handleConfirmSweep()}
        onCancel={() => setConfirmSweepOpen(false)}
      />
    </div>
  );
}
