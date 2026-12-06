'use client';

import {
  INVENTORY_MOVEMENT_TYPES,
  toDecimal,
  type AdminProductDto,
  type AppLocale,
  type InventoryMovementDto,
  type InventoryMovementType,
  type PaginationMetaDto,
} from '@grand-market/shared';
import { History, X } from 'lucide-react';
import {
  formatInventoryDeltaDisplay,
  formatInventoryDisplayQty,
  getLocalizedProductName,
  getMovementTypeLabel,
  getReferenceTypeLabel,
  interpolateTemplate,
  type InventoryMessages,
  type MovementListFilters,
} from '@/lib/inventory-helpers';
import { ProductSearchSelector } from './ProductSearchSelector';

export interface MovementHistoryViewProps {
  products: AdminProductDto[];
  movements: InventoryMovementDto[];
  meta: PaginationMetaDto;
  filters: MovementListFilters;
  loading: boolean;
  locale: AppLocale;
  msg: InventoryMessages;
  onFiltersChange: (next: Partial<MovementListFilters>) => void;
  onResetFilters: () => void;
}

const REFERENCE_CHANNELS = [
  'BATCH_INTAKE',
  'ADMIN_ADJUSTMENT',
  'ONLINE_ORDER',
  'POS_SALE',
] as const;

export function MovementHistoryView({
  products,
  movements,
  meta,
  filters,
  loading,
  locale,
  msg,
  onFiltersChange,
  onResetFilters,
}: MovementHistoryViewProps) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-4 flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-800">
          <History className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">{msg.movementsTitle}</h2>
          <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">{msg.movementsSubtitle}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="mb-4 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 lg:grid-cols-4">
        <div className="lg:col-span-2">
          <ProductSearchSelector
            id="mov-filter-product"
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
          <label htmlFor="mov-filter-type" className="block text-xs font-semibold text-slate-700">
            {msg.filterMovementTypeLabel}
          </label>
          <select
            id="mov-filter-type"
            value={filters.movementType ?? ''}
            onChange={(e) =>
              onFiltersChange({
                movementType: e.target.value as InventoryMovementType | '',
                page: 1,
              })
            }
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs outline-none focus:border-brand-700 sm:text-sm"
          >
            <option value="">{msg.allMovementTypes}</option>
            {INVENTORY_MOVEMENT_TYPES.map((mt) => (
              <option key={mt} value={mt}>
                {getMovementTypeLabel(mt, msg)}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1 self-end">
          <label htmlFor="mov-filter-ref" className="block text-xs font-semibold text-slate-700">
            {msg.filterReferenceTypeLabel}
          </label>
          <div className="flex gap-2">
            <select
              id="mov-filter-ref"
              value={filters.referenceType ?? ''}
              onChange={(e) =>
                onFiltersChange({
                  referenceType: e.target.value as MovementListFilters['referenceType'],
                  page: 1,
                })
              }
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-xs outline-none focus:border-brand-700 sm:text-sm"
            >
              <option value="">{msg.allReferenceTypes}</option>
              {REFERENCE_CHANNELS.map((ref) => (
                <option key={ref} value={ref}>
                  {getReferenceTypeLabel(ref, msg)}
                </option>
              ))}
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

      {filters.batchId && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-900">
          <span>
            {msg.filteredByBatchChip}: <code className="font-mono">{filters.batchId}</code>
          </span>
          <button
            type="button"
            onClick={() => onFiltersChange({ batchId: undefined, page: 1 })}
            className="inline-flex items-center gap-1 font-semibold hover:underline"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{msg.clearBatchFilter}</span>
          </button>
        </div>
      )}

      {/* List */}
      {loading ? (
        <p className="py-8 text-center text-sm text-slate-500">{msg.loading}</p>
      ) : movements.length === 0 ? (
        <div className="rounded-xl bg-slate-50 p-6 text-center">
          <p className="text-sm text-slate-600">{msg.movementsEmpty}</p>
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
            {movements.map((m) => {
              const allowDec = m.product?.allowDecimalQty ?? true;
              const unit = m.product?.unitLabel;
              const prodTitle = m.product
                ? getLocalizedProductName(m.product, locale).primary
                : m.productId;
              const deltaDec = toDecimal(m.quantityDelta);
              const deltaText = formatInventoryDeltaDisplay(m.quantityDelta, allowDec);
              const beforeText = formatInventoryDisplayQty(m.stockBefore, allowDec, unit);
              const afterText = formatInventoryDisplayQty(m.stockAfter, allowDec, unit);

              return (
                <div
                  key={m.id}
                  className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/40 p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900">{prodTitle}</p>
                      <p className="text-[11px] text-slate-500">
                        {new Date(m.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 text-sm font-bold tabular-nums-inr ${
                        deltaDec.gt(0)
                          ? 'text-emerald-700'
                          : deltaDec.lt(0)
                            ? 'text-rose-700'
                            : 'text-slate-600'
                      }`}
                    >
                      {deltaText} {unit ?? ''}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    <span className="rounded bg-white px-2 py-0.5 font-semibold text-slate-800 border border-slate-200">
                      {getMovementTypeLabel(m.movementType, msg)}
                    </span>
                    <span className="rounded bg-white px-2 py-0.5 text-slate-700 border border-slate-200">
                      {getReferenceTypeLabel(m.referenceType, msg)}
                    </span>
                    {m.batch && (
                      <span className="rounded bg-white px-2 py-0.5 text-slate-700 border border-slate-200">
                        #{m.batch.batchNumber}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-700 tabular-nums-inr">
                    {beforeText} → <strong>{afterText}</strong>
                  </p>
                  {m.note && <p className="text-xs text-slate-600">{m.note}</p>}
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-3 pr-4">{msg.colTimestamp}</th>
                  <th className="py-3 pr-4">{msg.colProduct}</th>
                  <th className="py-3 pr-4">{msg.colMovementType}</th>
                  <th className="py-3 pr-4">{msg.colDelta}</th>
                  <th className="py-3 pr-4">{msg.colBeforeAfter}</th>
                  <th className="py-3">{msg.colReference}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.map((m) => {
                  const allowDec = m.product?.allowDecimalQty ?? true;
                  const unit = m.product?.unitLabel;
                  const names = m.product
                    ? getLocalizedProductName(m.product, locale)
                    : { primary: m.productId, secondary: '' };
                  const deltaDec = toDecimal(m.quantityDelta);
                  const deltaText = formatInventoryDeltaDisplay(m.quantityDelta, allowDec);
                  const beforeText = formatInventoryDisplayQty(m.stockBefore, allowDec, unit);
                  const afterText = formatInventoryDisplayQty(m.stockAfter, allowDec, unit);

                  return (
                    <tr key={m.id} className="hover:bg-slate-50/80">
                      <td className="py-3 pr-4 text-xs text-slate-600 whitespace-nowrap tabular-nums-inr">
                        {new Date(m.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-slate-900">{names.primary}</p>
                        <p className="text-xs text-slate-500">
                          {m.product?.sku ?? ''}
                          {m.batch ? ` • #${m.batch.batchNumber}` : ''}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-xs font-medium text-slate-800">
                        {getMovementTypeLabel(m.movementType, msg)}
                      </td>
                      <td
                        className={`py-3 pr-4 font-bold tabular-nums-inr ${
                          deltaDec.gt(0)
                            ? 'text-emerald-700'
                            : deltaDec.lt(0)
                              ? 'text-rose-700'
                              : 'text-slate-600'
                        }`}
                      >
                        {deltaText} {unit ?? ''}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-700 tabular-nums-inr">
                        {beforeText} → <strong>{afterText}</strong>
                      </td>
                      <td className="py-3 text-xs text-slate-600">
                        <div className="font-medium text-slate-800">
                          {getReferenceTypeLabel(m.referenceType, msg)}
                        </div>
                        {m.note && <div className="mt-0.5 text-slate-500">{m.note}</div>}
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
  );
}

