'use client';

import { useEffect, useMemo, useState } from 'react';
import type { AdminProductDto, AppLocale, ProductBatchDto } from '@grand-market/shared';
import { PackagePlus } from 'lucide-react';
import type { ApiEnvelope, ApiFetchOptions } from '@/lib/api-client';
import {
  formatInventoryDisplayQty,
  getTodayIsoDate,
  interpolateTemplate,
  submitBatchIntake,
  type BatchIntakeDraft,
  type InventoryMessages,
} from '@/lib/inventory-helpers';
import { ProductSearchSelector } from './ProductSearchSelector';

export interface BatchIntakeFormProps {
  products: AdminProductDto[];
  preselectedProductId?: string;
  locale: AppLocale;
  msg: InventoryMessages;
  authFetch: <T>(
    path: string,
    options?: Omit<ApiFetchOptions, 'accessToken'>,
  ) => Promise<{ status: number; body: ApiEnvelope<T> }>;
  onSuccess: (batch: ProductBatchDto) => Promise<void> | void;
  onSwitchToAdjust: (productId: string) => void;
}

export function BatchIntakeForm({
  products,
  preselectedProductId = '',
  locale,
  msg,
  authFetch,
  onSuccess,
  onSwitchToAdjust,
}: BatchIntakeFormProps) {
  const [productId, setProductId] = useState(preselectedProductId);
  const [batchNumber, setBatchNumber] = useState('');
  const [movementType, setMovementType] = useState<'PURCHASE_RESTOCK' | 'OPENING_STOCK'>(
    'PURCHASE_RESTOCK',
  );
  const [initialQty, setInitialQty] = useState('');
  const [receivedDate, setReceivedDate] = useState(() => getTodayIsoDate());
  const [mfgDate, setMfgDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [note, setNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (preselectedProductId) {
      setProductId(preselectedProductId);
    }
  }, [preselectedProductId]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) ?? null,
    [products, productId],
  );

  useEffect(() => {
    if (selectedProduct) {
      setCostPrice(selectedProduct.costPrice);
    }
  }, [selectedProduct]);

  const handleReset = () => {
    setBatchNumber('');
    setInitialQty('');
    setMfgDate('');
    setExpiryDate('');
    setSupplierName('');
    setNote('');
    setReceivedDate(getTodayIsoDate());
    setCostPrice(selectedProduct?.costPrice ?? '');
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setError(null);
    setSuccessMsg(null);

    const draft: BatchIntakeDraft = {
      productId,
      batchNumber,
      movementType,
      initialQty,
      receivedDate,
      mfgDate,
      expiryDate,
      costPrice,
      supplierName,
      note,
    };

    setSubmitting(true);
    try {
      const outcome = await submitBatchIntake(authFetch, draft, selectedProduct, msg);
      if (!outcome.ok) {
        setError(outcome.error);
        return;
      }

      const created = outcome.batch;
      const qtyFormatted = formatInventoryDisplayQty(
        created.initialQty,
        selectedProduct?.allowDecimalQty ?? true,
      );
      setSuccessMsg(
        interpolateTemplate(msg.intakeSuccess, {
          batchNumber: created.batchNumber,
          qty: qtyFormatted,
          unit: selectedProduct?.unitLabel ?? '',
        }),
      );
      handleReset();
      await onSuccess(created);
    } catch {
      setError(msg.errServerGeneric);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-4 flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-brand-800">
          <PackagePlus className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">{msg.intakeTitle}</h2>
          <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">{msg.intakeSubtitle}</p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 sm:text-sm"
        >
          {error}
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900 sm:text-sm"
        >
          {successMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <ProductSearchSelector
          id="intake-product"
          label={msg.selectProductLabel}
          products={products}
          selectedProductId={productId}
          onChange={(id) => {
            setProductId(id);
            setError(null);
          }}
          locale={locale}
          msg={msg}
          required
        />

        {selectedProduct && !selectedProduct.trackBatches && (
          <div className="flex flex-col justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 sm:flex-row sm:items-center">
            <p className="text-xs font-medium text-amber-900 sm:text-sm">
              {msg.batchTrackingDisabledWarning}
            </p>
            <button
              type="button"
              onClick={() => onSwitchToAdjust(selectedProduct.id)}
              className="min-h-[38px] shrink-0 rounded-lg bg-amber-700 px-3 text-xs font-semibold text-white hover:bg-amber-800"
            >
              {msg.switchToAdjust}
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="intake-batch-no" className="block text-xs font-semibold text-slate-700">
              {msg.batchNumberLabel}
            </label>
            <input
              id="intake-batch-no"
              type="text"
              required
              value={batchNumber}
              onChange={(e) => setBatchNumber(e.target.value)}
              placeholder={msg.batchNumberPlaceholder}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="intake-type" className="block text-xs font-semibold text-slate-700">
              {msg.intakeMovementTypeLabel}
            </label>
            <select
              id="intake-type"
              value={movementType}
              onChange={(e) =>
                setMovementType(e.target.value as 'PURCHASE_RESTOCK' | 'OPENING_STOCK')
              }
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-700"
            >
              <option value="PURCHASE_RESTOCK">{msg.movementPurchaseRestock}</option>
              <option value="OPENING_STOCK">{msg.movementOpeningStock}</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="intake-qty" className="block text-xs font-semibold text-slate-700">
              {msg.quantityLabel}
              {selectedProduct ? ` (${selectedProduct.unitLabel})` : ''}
            </label>
            <input
              id="intake-qty"
              type="text"
              inputMode="decimal"
              required
              value={initialQty}
              onChange={(e) => setInitialQty(e.target.value)}
              placeholder={selectedProduct?.allowDecimalQty ? '12.500' : '24'}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700 tabular-nums-inr"
            />
            {selectedProduct && (
              <p className="text-[11px] text-slate-500">
                {selectedProduct.allowDecimalQty ? msg.quantityHintLoose : msg.quantityHintPackaged}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label htmlFor="intake-cost" className="block text-xs font-semibold text-slate-700">
              {msg.costPriceLabel}
            </label>
            <input
              id="intake-cost"
              type="text"
              inputMode="decimal"
              required
              value={costPrice}
              onChange={(e) => setCostPrice(e.target.value)}
              placeholder="0.00"
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700 tabular-nums-inr"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="intake-received" className="block text-xs font-semibold text-slate-700">
              {msg.receivedDateLabel}
            </label>
            <input
              id="intake-received"
              type="date"
              max={getTodayIsoDate()}
              value={receivedDate}
              onChange={(e) => setReceivedDate(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="intake-expiry" className="block text-xs font-semibold text-slate-700">
              {msg.expiryDateLabel}
            </label>
            <input
              id="intake-expiry"
              type="date"
              min={getTodayIsoDate()}
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="intake-mfg" className="block text-xs font-semibold text-slate-700">
              {msg.mfgDateLabel}
            </label>
            <input
              id="intake-mfg"
              type="date"
              value={mfgDate}
              onChange={(e) => setMfgDate(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="intake-supplier" className="block text-xs font-semibold text-slate-700">
              {msg.supplierNameLabel}
            </label>
            <input
              id="intake-supplier"
              type="text"
              maxLength={150}
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              placeholder={msg.supplierNamePlaceholder}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="intake-note" className="block text-xs font-semibold text-slate-700">
              {msg.noteLabel}
            </label>
            <input
              id="intake-note"
              type="text"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={msg.noteOptionalPlaceholder}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={handleReset}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            {msg.resetForm}
          </button>
          <button
            type="submit"
            disabled={submitting || Boolean(selectedProduct && !selectedProduct.trackBatches)}
            className="min-h-[44px] rounded-xl bg-brand-900 px-5 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
          >
            {submitting ? msg.submittingIntake : msg.submitIntake}
          </button>
        </div>
      </form>
    </section>
  );
}
