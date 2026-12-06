'use client';

import { useState } from 'react';
import {
  formatINR,
  type AdminProductDto,
  type AppLocale,
  type ExpirySweepResultDto,
  type InventoryAlertsDto,
  type PaginationMetaDto,
} from '@grand-market/shared';
import { AlertTriangle, Boxes, Clock, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import {
  formatInventoryDisplayQty,
  getLocalizedProductName,
  interpolateTemplate,
  type InventoryMessages,
} from '@/lib/inventory-helpers';
import { ConfirmationModal } from './ConfirmationModal';

export interface InventoryOverviewTabProps {
  locale: AppLocale;
  msg: InventoryMessages;
  alerts: InventoryAlertsDto | null;
  products: AdminProductDto[];
  catalogProducts: AdminProductDto[];
  catalogMeta: PaginationMetaDto;
  catalogQuery: string;
  catalogInStockFilter: '' | 'true' | 'false';
  catalogStatusFilter: '' | 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  loadingAlerts: boolean;
  loadingCatalog: boolean;
  sweeping: boolean;
  sweepBanner: string | null;
  onCatalogQueryChange: (val: string) => void;
  onCatalogInStockChange: (val: '' | 'true' | 'false') => void;
  onCatalogStatusChange: (val: '' | 'DRAFT' | 'PUBLISHED' | 'ARCHIVED') => void;
  onCatalogPageChange: (page: number) => void;
  onRunExpirySweep: () => Promise<ExpirySweepResultDto | null>;
  onNavigateTab: (
    tab: 'intake' | 'adjust' | 'batches' | 'movements',
    opts?: { productId?: string; batchId?: string },
  ) => void;
}

export function InventoryOverviewTab({
  locale,
  msg,
  alerts,
  products,
  catalogProducts,
  catalogMeta,
  catalogQuery,
  catalogInStockFilter,
  catalogStatusFilter,
  loadingAlerts,
  loadingCatalog,
  sweeping,
  sweepBanner,
  onCatalogQueryChange,
  onCatalogInStockChange,
  onCatalogStatusChange,
  onCatalogPageChange,
  onRunExpirySweep,
  onNavigateTab,
}: InventoryOverviewTabProps) {
  const [confirmSweepOpen, setConfirmSweepOpen] = useState(false);

  const lowStockCount = alerts?.lowStockProducts.length ?? 0;
  const nearExpiryCount = alerts?.nearExpiryBatches.length ?? 0;
  const overdueCount = alerts?.expiredActiveBatches.length ?? 0;
  const alertWindowDays = alerts?.nearExpiryAlertDays ?? 15;

  const handleConfirmSweep = async () => {
    await onRunExpirySweep();
    setConfirmSweepOpen(false);
  };

  return (
    <div className="space-y-6">
      {sweepBanner && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900 sm:text-sm"
        >
          {sweepBanner}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Boxes className="h-4 w-4 text-brand-700" aria-hidden="true" />
            <span>{msg.kpiTotalProducts}</span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums-inr">
            {loadingCatalog ? '—' : catalogMeta.totalItems || products.length}
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{msg.kpiLowStock}</span>
          </div>
          <p className="mt-2 text-2xl font-bold text-amber-950 tabular-nums-inr">
            {loadingAlerts ? '—' : lowStockCount}
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{msg.kpiNearExpiry}</span>
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="text-2xl font-bold text-amber-950 tabular-nums-inr">
              {loadingAlerts ? '—' : nearExpiryCount}
            </p>
            <span className="text-[11px] font-medium text-amber-800">
              {interpolateTemplate(msg.kpiNearExpiryWindow, { days: alertWindowDays })}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-800">
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{msg.kpiOverdue}</span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="text-2xl font-bold text-rose-950 tabular-nums-inr">
              {loadingAlerts ? '—' : overdueCount}
            </p>
            <button
              type="button"
              disabled={sweeping}
              onClick={() => setConfirmSweepOpen(true)}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-rose-700 px-2.5 text-[11px] font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${sweeping ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{sweeping ? msg.runningSweep : msg.runExpirySweep}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Alert Panels */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Low Stock Alerts */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 sm:text-base">
              {msg.alertsLowStockTitle}
            </h2>
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900 tabular-nums-inr">
              {lowStockCount}
            </span>
          </div>

          {loadingAlerts ? (
            <p className="py-6 text-center text-xs text-slate-500">{msg.loading}</p>
          ) : lowStockCount === 0 ? (
            <p className="rounded-xl bg-slate-50 p-4 text-xs text-slate-600">
              {msg.alertsLowStockEmpty}
            </p>
          ) : (
            <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {alerts?.lowStockProducts.map((item) => {
                const names = getLocalizedProductName(item, locale);
                const allowDec = item.allowDecimalQty ?? true;
                const stockStr = formatInventoryDisplayQty(item.stockQty, allowDec, item.unitLabel);
                const thresholdStr = formatInventoryDisplayQty(
                  item.lowStockThreshold,
                  allowDec,
                  item.unitLabel,
                );
                return (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/40 p-3 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-slate-900 sm:text-sm">
                        {names.primary}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {item.sku} • {names.secondary}
                      </p>
                      <p className="mt-1 text-xs text-amber-900 tabular-nums-inr">
                        {msg.currentStockLabel}: <strong>{stockStr}</strong> ({msg.thresholdLabel}:{' '}
                        {thresholdStr})
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      {item.trackBatches !== false ? (
                        <button
                          type="button"
                          onClick={() => onNavigateTab('intake', { productId: item.id })}
                          className="min-h-[36px] rounded-lg bg-brand-900 px-3 text-xs font-semibold text-white hover:bg-brand-800"
                        >
                          {msg.actionReceiveBatch}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onNavigateTab('adjust', { productId: item.id })}
                          className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          {msg.actionAdjustStock}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Expiry & Overdue Batch Alerts */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 sm:text-base">
              {msg.alertsExpiryTitle}
            </h2>
            <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-900 tabular-nums-inr">
              {overdueCount + nearExpiryCount}
            </span>
          </div>

          {loadingAlerts ? (
            <p className="py-6 text-center text-xs text-slate-500">{msg.loading}</p>
          ) : overdueCount + nearExpiryCount === 0 ? (
            <p className="rounded-xl bg-slate-50 p-4 text-xs text-slate-600">
              {msg.alertsExpiryEmpty}
            </p>
          ) : (
            <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {[
                ...(alerts?.expiredActiveBatches ?? []).map((b) => ({ batch: b, overdue: true })),
                ...(alerts?.nearExpiryBatches ?? []).map((b) => ({ batch: b, overdue: false })),
              ].map(({ batch, overdue }) => {
                const prodName = batch.product
                  ? getLocalizedProductName(batch.product, locale).primary
                  : batch.productId;
                const remStr = formatInventoryDisplayQty(
                  batch.remainingQty,
                  batch.product?.allowDecimalQty ?? true,
                  batch.product?.unitLabel,
                );
                return (
                  <div
                    key={batch.id}
                    className={`flex flex-col justify-between gap-2 rounded-xl border p-3 sm:flex-row sm:items-center ${
                      overdue
                        ? 'border-rose-200 bg-rose-50/50'
                        : 'border-amber-200/80 bg-amber-50/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-900">{prodName}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            overdue ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {overdue ? msg.overdueBadge : msg.expiringBadge}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600 tabular-nums-inr">
                        #{batch.batchNumber} • {msg.expShort}: {batch.expiryDate ?? msg.noExpiry} •{' '}
                        <strong>{remStr}</strong>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigateTab('batches', {
                          productId: batch.productId,
                        })
                      }
                      className="min-h-[36px] shrink-0 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      {msg.actionViewBatches}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Catalog Stock Table */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">{msg.catalogStockTitle}</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:w-auto">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={catalogQuery}
                onChange={(e) => onCatalogQueryChange(e.target.value)}
                placeholder={msg.searchProductsPlaceholder}
                aria-label={msg.searchProductsPlaceholder}
                className="min-h-[40px] w-full rounded-xl border border-slate-300 pl-9 pr-3 text-xs outline-none focus:border-brand-700 sm:text-sm"
              />
            </div>

            <select
              value={catalogInStockFilter}
              onChange={(e) => onCatalogInStockChange(e.target.value as '' | 'true' | 'false')}
              aria-label={msg.stockFilterAll}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs outline-none focus:border-brand-700 sm:text-sm"
            >
              <option value="">{msg.stockFilterAll}</option>
              <option value="true">{msg.stockFilterInStock}</option>
              <option value="false">{msg.stockFilterOutOfStock}</option>
            </select>

            <select
              value={catalogStatusFilter}
              onChange={(e) =>
                onCatalogStatusChange(e.target.value as '' | 'DRAFT' | 'PUBLISHED' | 'ARCHIVED')
              }
              aria-label={msg.statusFilterAll}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs outline-none focus:border-brand-700 sm:text-sm"
            >
              <option value="">{msg.statusFilterAll}</option>
              <option value="PUBLISHED">PUBLISHED</option>
              <option value="DRAFT">DRAFT</option>
              <option value="ARCHIVED">ARCHIVED</option>
            </select>
          </div>
        </div>

        {loadingCatalog ? (
          <p className="py-8 text-center text-sm text-slate-500">{msg.loading}</p>
        ) : catalogProducts.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-600">
            {msg.noProductsMatch}
          </p>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="space-y-3 lg:hidden">
              {catalogProducts.map((p) => {
                const names = getLocalizedProductName(p, locale);
                const stockStr = formatInventoryDisplayQty(
                  p.stockQty,
                  p.allowDecimalQty,
                  p.unitLabel,
                );
                const threshStr = formatInventoryDisplayQty(
                  p.lowStockThreshold,
                  p.allowDecimalQty,
                  p.unitLabel,
                );
                return (
                  <div
                    key={p.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900">{names.primary}</p>
                        <p className="truncate text-xs text-slate-500">
                          {p.sku} • {names.secondary}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-900 tabular-nums-inr">
                        {stockStr}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      <span className="rounded bg-white px-2 py-0.5 font-medium text-slate-700 border border-slate-200">
                        {p.allowDecimalQty ? msg.looseWeightTag : msg.packagedTag}
                      </span>
                      <span className="rounded bg-white px-2 py-0.5 font-medium text-slate-700 border border-slate-200">
                        {p.trackBatches ? msg.batchTrackedTag : msg.directStockTag}
                      </span>
                      <span className="rounded bg-white px-2 py-0.5 font-medium text-slate-600 border border-slate-200 tabular-nums-inr">
                        {msg.thresholdLabel}: {threshStr}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {p.trackBatches && (
                        <button
                          type="button"
                          onClick={() => onNavigateTab('intake', { productId: p.id })}
                          className="min-h-[36px] rounded-lg bg-brand-900 px-3 text-xs font-semibold text-white"
                        >
                          {msg.actionReceiveBatch}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onNavigateTab('adjust', { productId: p.id })}
                        className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
                      >
                        {msg.actionAdjustStock}
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigateTab('batches', { productId: p.id })}
                        className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
                      >
                        {msg.actionViewBatches}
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
                    <th className="py-3 pr-4">{msg.colType}</th>
                    <th className="py-3 pr-4">{msg.colStock}</th>
                    <th className="py-3 pr-4">{msg.colThreshold}</th>
                    <th className="py-3 pr-4">{msg.colPrice}</th>
                    <th className="py-3 text-right">{msg.colActions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {catalogProducts.map((p) => {
                    const names = getLocalizedProductName(p, locale);
                    const stockStr = formatInventoryDisplayQty(
                      p.stockQty,
                      p.allowDecimalQty,
                      p.unitLabel,
                    );
                    const threshStr = formatInventoryDisplayQty(
                      p.lowStockThreshold,
                      p.allowDecimalQty,
                      p.unitLabel,
                    );
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/80">
                        <td className="py-3 pr-4">
                          <p className="font-semibold text-slate-900">{names.primary}</p>
                          <p className="text-xs text-slate-500">
                            {p.sku} • {names.secondary}
                          </p>
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-700">
                          <div>{p.allowDecimalQty ? msg.looseWeightTag : msg.packagedTag}</div>
                          <div className="text-slate-500">
                            {p.trackBatches ? msg.batchTrackedTag : msg.directStockTag}
                          </div>
                        </td>
                        <td className="py-3 pr-4 font-bold text-slate-900 tabular-nums-inr">
                          {stockStr}
                        </td>
                        <td className="py-3 pr-4 text-slate-600 tabular-nums-inr">{threshStr}</td>
                        <td className="py-3 pr-4 text-xs text-slate-700 tabular-nums-inr">
                          <div>{formatINR(p.costPrice)}</div>
                          <div className="text-slate-500">{formatINR(p.sellingPrice)}</div>
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {p.trackBatches && (
                              <button
                                type="button"
                                onClick={() => onNavigateTab('intake', { productId: p.id })}
                                className="min-h-[34px] rounded-lg bg-brand-900 px-2.5 text-xs font-semibold text-white hover:bg-brand-800"
                              >
                                {msg.actionReceiveBatch}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onNavigateTab('adjust', { productId: p.id })}
                              className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              {msg.actionAdjustStock}
                            </button>
                            <button
                              type="button"
                              onClick={() => onNavigateTab('movements', { productId: p.id })}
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

            {/* Pagination */}
            {catalogMeta.totalPages > 1 && (
              <div className="mt-4 flex flex-col items-center justify-between gap-3 border-t border-slate-100 pt-4 sm:flex-row">
                <p className="text-xs text-slate-600 tabular-nums-inr">
                  {interpolateTemplate(msg.paginationSummary, {
                    page: catalogMeta.page,
                    totalPages: catalogMeta.totalPages,
                    totalItems: catalogMeta.totalItems,
                  })}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={catalogMeta.page <= 1}
                    onClick={() => onCatalogPageChange(catalogMeta.page - 1)}
                    className="min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    {msg.previousPage}
                  </button>
                  <button
                    type="button"
                    disabled={catalogMeta.page >= catalogMeta.totalPages}
                    onClick={() => onCatalogPageChange(catalogMeta.page + 1)}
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
