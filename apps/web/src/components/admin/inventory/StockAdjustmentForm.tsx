'use client';

import { useEffect, useMemo, useState } from 'react';
import type {
  AdminProductDto,
  AppLocale,
  InventoryMovementDto,
  ProductBatchDto,
} from '@grand-market/shared';
import { SlidersHorizontal } from 'lucide-react';
import type { ApiEnvelope, ApiFetchOptions } from '@/lib/api-client';
import {
  computeAdjustmentPreview,
  formatInventoryDisplayQty,
  getBatchStatusLabel,
  getLocalizedProductName,
  interpolateTemplate,
  submitStockAdjustment,
  validateStockAdjustmentDraft,
  type InventoryMessages,
  type StockAdjustmentDraft,
} from '@/lib/inventory-helpers';
import { ConfirmationModal } from './ConfirmationModal';
import { ProductSearchSelector } from './ProductSearchSelector';

export interface StockAdjustmentFormProps {
  products: AdminProductDto[];
  preselectedProductId?: string;
  preselectedBatchId?: string;
  locale: AppLocale;
  msg: InventoryMessages;
  authFetch: <T>(
    path: string,
    options?: Omit<ApiFetchOptions, 'accessToken'>,
  ) => Promise<{ status: number; body: ApiEnvelope<T> }>;
  onSuccess: (movement: InventoryMovementDto) => Promise<void> | void;
}

export function StockAdjustmentForm({
  products,
  preselectedProductId = '',
  preselectedBatchId = '',
  locale,
  msg,
  authFetch,
  onSuccess,
}: StockAdjustmentFormProps) {
  const [productId, setProductId] = useState(preselectedProductId);
  const [productBatches, setProductBatches] = useState<ProductBatchDto[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(false);

  const [batchId, setBatchId] = useState(preselectedBatchId);
  const [movementType, setMovementType] = useState<
    'MANUAL_ADJUSTMENT' | 'DAMAGE_WRITE_OFF' | 'EXPIRED_WRITE_OFF'
  >('MANUAL_ADJUSTMENT');
  const [quantityDelta, setQuantityDelta] = useState('');
  const [note, setNote] = useState('');

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (preselectedProductId) {
      setProductId(preselectedProductId);
    }
  }, [preselectedProductId]);

  useEffect(() => {
    if (preselectedBatchId) {
      setBatchId(preselectedBatchId);
    }
  }, [preselectedBatchId]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) ?? null,
    [products, productId],
  );

  useEffect(() => {
    if (!selectedProduct || !selectedProduct.trackBatches) {
      setProductBatches([]);
      if (selectedProduct && !selectedProduct.trackBatches) {
        setBatchId('');
      }
      return;
    }

    let active = true;
    setLoadingBatches(true);
    authFetch<ProductBatchDto[]>(
      `/admin/inventory/batches?productId=${selectedProduct.id}&limit=100`,
    )
      .then(({ body }) => {
        if (!active) return;
        if (body.success && Array.isArray(body.data)) {
          setProductBatches(body.data);
          setBatchId((prev) => {
            if (prev && body.data?.some((b) => b.id === prev)) return prev;
            return '';
          });
        } else {
          setProductBatches([]);
        }
      })
      .catch(() => {
        if (active) setProductBatches([]);
      })
      .finally(() => {
        if (active) setLoadingBatches(false);
      });

    return () => {
      active = false;
    };
  }, [selectedProduct, authFetch]);

  const targetBatch = useMemo(
    () => productBatches.find((b) => b.id === batchId) ?? null,
    [productBatches, batchId],
  );

  const preview = useMemo(
    () => computeAdjustmentPreview(selectedProduct, targetBatch, quantityDelta),
    [selectedProduct, targetBatch, quantityDelta],
  );

  const handleReview = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const draft: StockAdjustmentDraft = {
      productId,
      batchId,
      movementType,
      quantityDelta,
      note,
    };

    const validationError = validateStockAdjustmentDraft(draft, selectedProduct, targetBatch, msg);
    if (validationError) {
      setError(validationError);
      return;
    }

    setConfirmOpen(true);
  };

  const handleConfirmedSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const outcome = await submitStockAdjustment(
        authFetch,
        { productId, batchId, movementType, quantityDelta, note },
        selectedProduct,
        targetBatch,
        msg,
      );

      if (!outcome.ok) {
        setError(outcome.error);
        setConfirmOpen(false);
        return;
      }

      const mov = outcome.movement;
      const allowDec = selectedProduct?.allowDecimalQty ?? true;
      setSuccessMsg(
        interpolateTemplate(msg.adjustSuccess, {
          delta: preview.deltaFormatted,
          stockAfter: formatInventoryDisplayQty(
            mov.stockAfter,
            allowDec,
            selectedProduct?.unitLabel,
          ),
        }),
      );

      setQuantityDelta('');
      setNote('');
      setConfirmOpen(false);
      await onSuccess(mov);

      // Refresh product batches if tracked
      if (selectedProduct?.trackBatches) {
        const refreshed = await authFetch<ProductBatchDto[]>(
          `/admin/inventory/batches?productId=${selectedProduct.id}&limit=100`,
        );
        if (refreshed.body.success && Array.isArray(refreshed.body.data)) {
          setProductBatches(refreshed.body.data);
        }
      }
    } catch {
      setError(msg.errServerGeneric);
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-4 flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
          <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-base font-bold text-slate-900 sm:text-lg">{msg.adjustTitle}</h2>
          <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">{msg.adjustSubtitle}</p>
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

      <form onSubmit={handleReview} className="space-y-4">
        <ProductSearchSelector
          id="adjust-product"
          label={msg.selectProductLabel}
          products={products}
          selectedProductId={productId}
          onChange={(id) => {
            setProductId(id);
            setBatchId('');
            setError(null);
          }}
          locale={locale}
          msg={msg}
          required
        />

        {selectedProduct && !selectedProduct.trackBatches && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 sm:text-sm">
            {msg.directStockBanner}
          </div>
        )}

        {selectedProduct && selectedProduct.trackBatches && (
          <div className="space-y-1">
            <label htmlFor="adjust-batch" className="block text-xs font-semibold text-slate-700">
              {msg.targetBatchLabel}
            </label>
            {loadingBatches ? (
              <p className="text-xs text-slate-500">{msg.loading}</p>
            ) : (
              <select
                id="adjust-batch"
                required
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs outline-none focus:border-brand-700 sm:text-sm"
              >
                <option value="">
                  {productBatches.length === 0
                    ? msg.noBatchesForProduct
                    : msg.selectBatchPlaceholder}
                </option>
                {productBatches.map((b) => {
                  const rem = formatInventoryDisplayQty(
                    b.remainingQty,
                    selectedProduct.allowDecimalQty,
                    selectedProduct.unitLabel,
                  );
                  return (
                    <option key={b.id} value={b.id}>
                      #{b.batchNumber} • {getBatchStatusLabel(b.status, msg)} • {msg.expShort}:{' '}
                      {b.expiryDate ?? msg.noExpiry} • {rem}
                    </option>
                  );
                })}
              </select>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="adjust-type" className="block text-xs font-semibold text-slate-700">
              {msg.adjustTypeLabel}
            </label>
            <select
              id="adjust-type"
              value={movementType}
              onChange={(e) =>
                setMovementType(
                  e.target.value as 'MANUAL_ADJUSTMENT' | 'DAMAGE_WRITE_OFF' | 'EXPIRED_WRITE_OFF',
                )
              }
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-700"
            >
              <option value="MANUAL_ADJUSTMENT">{msg.movementManualAdjustment}</option>
              <option value="DAMAGE_WRITE_OFF">{msg.movementDamageWriteOff}</option>
              <option value="EXPIRED_WRITE_OFF">{msg.movementExpiredWriteOff}</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="adjust-delta" className="block text-xs font-semibold text-slate-700">
              {msg.quantityDeltaLabel}
              {selectedProduct ? ` (${selectedProduct.unitLabel})` : ''}
            </label>
            <input
              id="adjust-delta"
              type="text"
              inputMode="decimal"
              required
              value={quantityDelta}
              onChange={(e) => setQuantityDelta(e.target.value)}
              placeholder={selectedProduct?.allowDecimalQty ? '-0.500' : '-2'}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-700 tabular-nums-inr"
            />
            <p className="text-[11px] text-slate-500">
              {movementType === 'MANUAL_ADJUSTMENT'
                ? msg.quantityDeltaHint
                : msg.writeOffNegativeHint}
            </p>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="adjust-note" className="block text-xs font-semibold text-slate-700">
            {msg.reasonLabel}
          </label>
          <textarea
            id="adjust-note"
            required
            rows={3}
            minLength={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={msg.reasonPlaceholder}
            className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-brand-700"
          />
        </div>

        {/* Exact Decimal Preview */}
        {selectedProduct && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:text-sm">
            <p className="font-bold text-slate-800">{msg.previewTitle}</p>
            <div className="mt-2 grid grid-cols-3 gap-2 tabular-nums-inr">
              <div>
                <span className="block text-[11px] text-slate-500">{msg.previewBefore}</span>
                <strong className="text-slate-900">
                  {preview.productBefore} {selectedProduct.unitLabel}
                </strong>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">{msg.previewDelta}</span>
                <strong className="text-brand-900">{preview.deltaFormatted}</strong>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">{msg.previewAfter}</span>
                <strong className="text-slate-900">
                  {preview.productAfter} {selectedProduct.unitLabel}
                </strong>
              </div>
            </div>
            {preview.batchBefore !== null && preview.batchAfter !== null && (
              <p className="mt-2 text-xs text-slate-600 tabular-nums-inr">
                {msg.previewBatchRemaining}: {preview.batchBefore} →{' '}
                <strong>{preview.batchAfter}</strong> {selectedProduct.unitLabel}
              </p>
            )}
            {preview.isNonSellableTarget && (
              <p className="mt-1.5 text-xs font-medium text-amber-800">
                {msg.previewNonSellableNote}
              </p>
            )}
          </div>
        )}

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] rounded-xl bg-brand-900 px-5 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
          >
            {msg.reviewAdjustment}
          </button>
        </div>
      </form>

      <ConfirmationModal
        open={confirmOpen}
        title={msg.adjustConfirmTitle}
        description={msg.adjustConfirmBody}
        confirmLabel={submitting ? msg.submittingAdjustment : msg.confirmAdjustment}
        cancelLabel={msg.cancel}
        isSubmitting={submitting}
        tone={movementType === 'MANUAL_ADJUSTMENT' ? 'warning' : 'danger'}
        onConfirm={() => void handleConfirmedSubmit()}
        onCancel={() => setConfirmOpen(false)}
      >
        {selectedProduct && (
          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <p className="font-bold text-slate-900">
              {getLocalizedProductName(selectedProduct, locale).primary} ({selectedProduct.sku})
            </p>
            {targetBatch && (
              <p>
                {msg.targetBatchLabel}: <strong>#{targetBatch.batchNumber}</strong>
              </p>
            )}
            <p className="tabular-nums-inr">
              {msg.previewDelta}: <strong>{preview.deltaFormatted}</strong> ({msg.previewBefore}:{' '}
              {preview.productBefore} → {msg.previewAfter}: {preview.productAfter}{' '}
              {selectedProduct.unitLabel})
            </p>
            <p>
              {msg.reasonLabel}: <span className="italic">{note.trim()}</span>
            </p>
          </div>
        )}
      </ConfirmationModal>
    </section>
  );
}
