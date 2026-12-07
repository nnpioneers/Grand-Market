'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  formatINR,
  formatProductQuantity,
  toDecimal,
  type AppLocale,
  type DiscountType,
  type PosBillPreviewDto,
  type PosHeldBillDto,
  type PosPaymentMethod,
  type PosProductLookupDto,
  type PosResumeHeldBillResponseDto,
  type PosSaleDto,
  type PosStaffSessionDto,
} from '@grand-market/shared';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Loader2,
  Minus,
  Package,
  PauseCircle,
  Plus,
  Printer,
  ReceiptText,
  ScanBarcode,
  Search,
  ShoppingBasket,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  addProductToPosDraft,
  formatPosPaymentMethodLabel,
  formatPosPaymentStatusLabel,
  formatPosProductName,
  generatePosIdempotencyKey,
  getAuthorizedPosDiscountCap,
  POS_BILLING_PAYMENT_METHODS,
  stepPosDraftLineQuantity,
  updatePosDraftLineQuantity,
  type PosDraftLine,
  type PosMessages,
} from '@/lib/pos-helpers';
import { formatStorefrontTemplate, type PublicAuthFetchFn } from '@/lib/storefront-helpers';

export interface PosBillingWorkspaceProps {
  staff: PosStaffSessionDto;
  locale: AppLocale;
  posMsg: PosMessages;
  authFetch: PublicAuthFetchFn;
  pendingResumedBill?: PosResumeHeldBillResponseDto | null;
  onClearPendingResumedBill?: () => void;
  onSessionRefresh?: () => Promise<void>;
}

export function PosBillingWorkspace({
  staff,
  locale,
  posMsg,
  authFetch,
  pendingResumedBill = null,
  onClearPendingResumedBill,
  onSessionRefresh,
}: PosBillingWorkspaceProps) {
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);

  const [barcodeInput, setBarcodeInput] = useState('');
  const [lookingUpBarcode, setLookingUpBarcode] = useState(false);
  const [barcodeFeedback, setBarcodeFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [inStockOnly, setInStockOnly] = useState(true);
  const [searchResults, setSearchResults] = useState<PosProductLookupDto[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [draftLines, setDraftLines] = useState<PosDraftLine[]>([]);
  const [draftError, setDraftError] = useState<string | null>(null);

  const [discountType, setDiscountType] = useState<DiscountType>('NONE');
  const [discountValue, setDiscountValue] = useState('0.00');
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>('CASH');
  const [cashReceived, setCashReceived] = useState('');

  const [preview, setPreview] = useState<PosBillPreviewDto | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [holdLabel, setHoldLabel] = useState('');
  const [holdingBill, setHoldingBill] = useState(false);
  const [settlingBill, setSettlingBill] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [activeHeldBill, setActiveHeldBill] = useState<PosHeldBillDto | null>(null);
  const [settledSale, setSettledSale] = useState<PosSaleDto | null>(null);
  const checkoutKeyRef = useRef<string | null>(null);

  const runCatalogSearch = useCallback(
    async (queryText: string, stockFilter: boolean) => {
      setSearching(true);
      setSearchError(null);
      try {
        const params = new URLSearchParams();
        params.set('page', '1');
        params.set('limit', '12');
        if (queryText.trim()) params.set('q', queryText.trim());
        if (stockFilter) params.set('inStock', 'true');

        const { body } = await authFetch<PosProductLookupDto[]>(
          `/pos/products?${params.toString()}`,
        );

        if (!body.success || !Array.isArray(body.data)) {
          setSearchError(body.error?.message ?? posMsg.searchError);
          return;
        }
        setSearchResults(body.data);
      } catch {
        setSearchError(posMsg.searchError);
      } finally {
        setSearching(false);
      }
    },
    [authFetch, posMsg.searchError],
  );

  useEffect(() => {
    void runCatalogSearch('', inStockOnly);
  }, [runCatalogSearch, inStockOnly]);

  // Hydrate resumed held bill passed via PosSessionContext
  useEffect(() => {
    if (!pendingResumedBill) return;
    let active = true;
    const hydrateResumed = async () => {
      try {
        const lookups = await Promise.all(
          pendingResumedBill.heldBill.items.map(async (item) => {
            const { body } = await authFetch<{ product: PosProductLookupDto }>(
              `/pos/products/lookup?productId=${encodeURIComponent(item.productId)}`,
            );
            return { item, product: body.success ? body.data?.product : undefined };
          }),
        );
        if (!active) return;

        const hydratedLines: PosDraftLine[] = [];
        for (const entry of lookups) {
          if (entry.product) {
            hydratedLines.push({
              product: entry.product,
              quantity: entry.item.quantity,
              discountAmount: entry.item.discountAmount ?? '0.00',
            });
          }
        }
        checkoutKeyRef.current = null;
        setDraftLines(hydratedLines);
        setDiscountType(pendingResumedBill.heldBill.discount.type);
        setDiscountValue(pendingResumedBill.heldBill.discount.value);
        setHoldLabel(pendingResumedBill.heldBill.label ?? '');
        setActiveHeldBill(pendingResumedBill.heldBill);
        setPreview(pendingResumedBill.preview);
        setSettledSale(null);
        setCheckoutError(null);
        setDraftError(null);
      } finally {
        onClearPendingResumedBill?.();
      }
    };
    void hydrateResumed();
    return () => {
      active = false;
    };
  }, [pendingResumedBill, authFetch, onClearPendingResumedBill]);

  // Reset per-attempt idempotency key whenever draft or payment terms change
  useEffect(() => {
    checkoutKeyRef.current = null;
  }, [draftLines, discountType, discountValue, paymentMethod, cashReceived, activeHeldBill]);

  // Recalculate server-authoritative preview whenever draft or bill options change
  useEffect(() => {
    if (draftLines.length === 0) {
      setPreview(null);
      setPreviewError(null);
      return;
    }

    const sanitizedDiscountVal = /^\d+(\.\d{1,2})?$/.test(discountValue.trim())
      ? discountValue.trim()
      : '0.00';
    const sanitizedCash =
      paymentMethod === 'CASH' && /^\d+(\.\d{1,2})?$/.test(cashReceived.trim())
        ? cashReceived.trim()
        : undefined;

    let active = true;
    const timer = setTimeout(async () => {
      setPreviewing(true);
      setPreviewError(null);
      try {
        const { body } = await authFetch<{ preview: PosBillPreviewDto }>('/pos/bills/preview', {
          method: 'POST',
          body: JSON.stringify({
            items: draftLines.map((line) => ({
              productId: line.product.id,
              quantity: line.quantity,
              unitType: line.product.unitType,
              discountAmount: line.discountAmount,
            })),
            discount: {
              type: discountType,
              value: discountType === 'NONE' ? '0.00' : sanitizedDiscountVal,
            },
            paymentMethod,
            ...(sanitizedCash !== undefined ? { cashReceived: sanitizedCash } : {}),
          }),
        });

        if (!active) return;
        if (!body.success || !body.data?.preview) {
          setPreviewError(body.error?.message ?? posMsg.previewError);
          return;
        }
        setPreview(body.data.preview);
      } catch {
        if (active) setPreviewError(posMsg.previewError);
      } finally {
        if (active) setPreviewing(false);
      }
    }, 120);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    draftLines,
    discountType,
    discountValue,
    paymentMethod,
    cashReceived,
    authFetch,
    posMsg.previewError,
  ]);

  const handleAddProduct = (product: PosProductLookupDto) => {
    setDraftError(null);
    const res = addProductToPosDraft(draftLines, product, posMsg);
    if (!res.ok) {
      setDraftError(res.error);
      return false;
    }
    setDraftLines(res.nextDraft);
    return true;
  };

  const handleBarcodeLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) {
      setBarcodeFeedback({ type: 'error', text: posMsg.barcodeEmptyError });
      return;
    }

    setLookingUpBarcode(true);
    setBarcodeFeedback(null);
    try {
      const { status, body } = await authFetch<{ product: PosProductLookupDto }>(
        `/pos/products/lookup?barcode=${encodeURIComponent(code)}`,
      );
      if (status === 404 || !body.success || !body.data?.product) {
        setBarcodeFeedback({ type: 'error', text: posMsg.barcodeNotFound });
        return;
      }

      const added = handleAddProduct(body.data.product);
      if (added) {
        setBarcodeFeedback({
          type: 'success',
          text: formatStorefrontTemplate(posMsg.barcodeAddedNotice, {
            name: formatPosProductName(body.data.product, locale),
          }),
        });
        setBarcodeInput('');
        barcodeInputRef.current?.focus();
      }
    } catch {
      setBarcodeFeedback({ type: 'error', text: posMsg.searchError });
    } finally {
      setLookingUpBarcode(false);
    }
  };

  const handleManualSearch = (e: React.FormEvent) => {
    e.preventDefault();
    void runCatalogSearch(searchInput, inStockOnly);
  };

  const handleLineQtyStep = (line: PosDraftLine, direction: 1 | -1) => {
    setDraftError(null);
    const stepped = stepPosDraftLineQuantity(line, direction);
    const res = updatePosDraftLineQuantity(draftLines, line.product.id, stepped, posMsg);
    if (!res.ok) {
      setDraftError(res.error);
      return;
    }
    setDraftLines(res.nextDraft);
  };

  const handleLineQtyManual = (productId: string, rawQty: string) => {
    setDraftError(null);
    const res = updatePosDraftLineQuantity(draftLines, productId, rawQty, posMsg);
    if (!res.ok) {
      setDraftError(res.error);
      return;
    }
    setDraftLines(res.nextDraft);
  };

  const handleRemoveLine = (productId: string) => {
    setDraftError(null);
    setDraftLines((prev) => prev.filter((line) => line.product.id !== productId));
  };

  const handleClearDraft = () => {
    setDraftError(null);
    setCheckoutError(null);
    setDraftLines([]);
    setDiscountType('NONE');
    setDiscountValue('0.00');
    setCashReceived('');
    setHoldLabel('');
    setActiveHeldBill(null);
    checkoutKeyRef.current = null;
  };

  const handleHoldBill = async () => {
    if (draftLines.length === 0 || !staff.activeShift) return;
    setCheckoutError(null);
    setHoldingBill(true);
    try {
      const { body } = await authFetch<{ heldBill: PosHeldBillDto }>('/pos/held-bills', {
        method: 'POST',
        body: JSON.stringify({
          label: holdLabel.trim() || undefined,
          customerId: activeHeldBill?.customerId ?? undefined,
          items: draftLines.map((line) => ({
            productId: line.product.id,
            quantity: line.quantity,
            unitType: line.product.unitType,
            discountAmount: line.discountAmount,
          })),
          discount: {
            type: discountType,
            value: discountType === 'NONE' ? '0.00' : discountValue.trim() || '0.00',
          },
        }),
      });
      if (!body.success || !body.data?.heldBill) {
        setCheckoutError(body.error?.message ?? posMsg.previewError);
        return;
      }
      handleClearDraft();
      setSettledSale(null);
      await onSessionRefresh?.();
    } catch {
      setCheckoutError(posMsg.networkError);
    } finally {
      setHoldingBill(false);
    }
  };

  const handleCompleteBill = async () => {
    if (draftLines.length === 0 || !staff.activeShift) return;
    setCheckoutError(null);
    setSettlingBill(true);
    if (!checkoutKeyRef.current) {
      checkoutKeyRef.current = generatePosIdempotencyKey();
    }
    try {
      const { body } = await authFetch<{ bill: PosSaleDto; isIdempotentReplay: boolean }>(
        '/pos/bills',
        {
          method: 'POST',
          body: JSON.stringify({
            idempotencyKey: checkoutKeyRef.current,
            shiftId: staff.activeShift.id,
            ...(activeHeldBill ? { heldBillId: activeHeldBill.id } : {}),
            items: draftLines.map((line) => ({
              productId: line.product.id,
              quantity: line.quantity,
              unitType: line.product.unitType,
              discountAmount: line.discountAmount,
            })),
            discount: {
              type: discountType,
              value: discountType === 'NONE' ? '0.00' : discountValue.trim() || '0.00',
            },
            paymentMethod,
            ...(paymentMethod === 'CASH' && cashReceived.trim()
              ? { cashReceived: cashReceived.trim() }
              : {}),
          }),
        },
      );

      if (!body.success || !body.data?.bill) {
        setCheckoutError(body.error?.message ?? posMsg.previewError);
        return;
      }

      const completedSale = body.data.bill;
      handleClearDraft();
      setSettledSale(completedSale);
      await Promise.all([onSessionRefresh?.(), runCatalogSearch(searchInput, inStockOnly)]);
    } catch {
      setCheckoutError(posMsg.networkError);
    } finally {
      setSettlingBill(false);
    }
  };

  const counterName =
    staff.activeShift?.counterName ??
    staff.employeeProfile?.assignedCounter ??
    posMsg.unassignedCounter;
  const previewLineMap = new Map((preview?.lines ?? []).map((l) => [l.productId, l]));
  const authorizedDiscountCap = getAuthorizedPosDiscountCap(staff);

  return (
    <div className="space-y-5">
      {/* Staff Session & Register Header */}
      <section className="rounded-2xl border border-slate-800 bg-slate-950 p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-600/20 text-brand-500">
              <UserCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <h1 className="text-base font-bold text-white sm:text-lg">
                {posMsg.sessionCardTitle}
              </h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
                <span className="font-semibold text-white">{staff.fullName}</span>
                {staff.employeeProfile && (
                  <span>
                    {posMsg.employeeCodeLabel}:{' '}
                    <strong className="text-emerald-300">
                      {staff.employeeProfile.employeeCode}
                    </strong>
                  </span>
                )}
                <span>
                  {posMsg.counterLabel}: <strong className="text-slate-100">{counterName}</strong>
                </span>
                {staff.store.gstin && (
                  <span>
                    {posMsg.storeGstinLabel}:{' '}
                    <strong className="text-slate-100">{staff.store.gstin}</strong>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold ${
                staff.activeShift
                  ? 'border-emerald-700 bg-emerald-950 text-emerald-300'
                  : 'border-amber-700/70 bg-amber-950/60 text-amber-300'
              }`}
            >
              {staff.activeShift ? posMsg.shiftOpenBadge : posMsg.shiftNoneBadge}
            </span>
          </div>
        </div>

        {!staff.activeShift && (
          <div
            role="alert"
            className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-700/80 bg-amber-950/60 px-3.5 py-2.5 text-xs font-semibold text-amber-200"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{posMsg.noActiveShiftAlert}</span>
            </span>
            <Link
              href="/pos/shifts"
              className="inline-flex min-h-[34px] items-center rounded-lg bg-amber-600 px-3 text-xs font-bold text-white hover:bg-amber-500"
            >
              {posMsg.openShiftQuickLink}
            </Link>
          </div>
        )}

        {!staff.store.isStoreOpen && (
          <div
            role="status"
            className="mt-3 flex items-center gap-2 rounded-xl border border-amber-700/70 bg-amber-950/60 px-3 py-2 text-xs font-semibold text-amber-200"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{posMsg.storeClosedBanner}</span>
          </div>
        )}
      </section>

      {/* Main Counter Grid */}
      <div className="grid items-start gap-5 lg:grid-cols-12">
        {/* Left: Barcode Lookup + Catalog Search */}
        <div className="space-y-4 lg:col-span-5">
          {/* Barcode Lookup Card */}
          <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <div className="flex items-center gap-2">
              <ScanBarcode className="h-5 w-5 text-brand-500" aria-hidden="true" />
              <h2 className="text-sm font-bold text-white sm:text-base">{posMsg.barcodeHeading}</h2>
            </div>

            <form onSubmit={handleBarcodeLookup} className="space-y-2">
              <label
                htmlFor="pos-barcode-input"
                className="block text-xs font-medium text-slate-300"
              >
                {posMsg.barcodeLabel}
              </label>
              <div className="flex flex-wrap gap-2 sm:flex-nowrap">
                <input
                  ref={barcodeInputRef}
                  id="pos-barcode-input"
                  name="barcode"
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => {
                    setBarcodeInput(e.target.value);
                    setBarcodeFeedback(null);
                  }}
                  placeholder={posMsg.barcodePlaceholder}
                  className="min-h-[42px] w-full min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-white outline-none placeholder:text-slate-500 focus:border-brand-500"
                />
                <button
                  type="submit"
                  disabled={lookingUpBarcode}
                  className="min-h-[42px] shrink-0 rounded-xl bg-brand-600 px-4 text-xs font-bold text-white transition hover:bg-brand-500 disabled:opacity-60"
                >
                  {lookingUpBarcode ? posMsg.lookingUp : posMsg.barcodeLookupButton}
                </button>
              </div>
            </form>

            {barcodeFeedback && (
              <p
                role={barcodeFeedback.type === 'error' ? 'alert' : 'status'}
                className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                  barcodeFeedback.type === 'success'
                    ? 'border-emerald-800 bg-emerald-950/70 text-emerald-200'
                    : 'border-rose-800 bg-rose-950/70 text-rose-200'
                }`}
              >
                {barcodeFeedback.text}
              </p>
            )}
          </section>

          {/* Manual Catalog Search Card */}
          <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Search className="h-4 w-4 text-brand-500" aria-hidden="true" />
                <h2 className="text-sm font-bold text-white sm:text-base">
                  {posMsg.searchHeading}
                </h2>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={inStockOnly}
                  onChange={(e) => setInStockOnly(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-brand-600"
                />
                <span>{posMsg.inStockOnly}</span>
              </label>
            </div>

            <form onSubmit={handleManualSearch} className="flex flex-wrap gap-2 sm:flex-nowrap">
              <input
                id="pos-catalog-search"
                name="q"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={posMsg.searchPlaceholder}
                aria-label={posMsg.searchPlaceholder}
                className="min-h-[42px] w-full min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-white outline-none placeholder:text-slate-500 focus:border-brand-500"
              />
              <button
                type="submit"
                disabled={searching}
                className="min-h-[42px] shrink-0 rounded-xl border border-slate-700 bg-slate-800 px-4 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
              >
                {posMsg.searchButton}
              </button>
            </form>

            {searchError && (
              <p
                role="alert"
                className="rounded-xl border border-rose-800 bg-rose-950/70 px-3 py-2 text-xs text-rose-200"
              >
                {searchError}
              </p>
            )}

            {searching ? (
              <div className="flex items-center gap-2 py-4 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>{posMsg.searchLoading}</span>
              </div>
            ) : searchResults.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-center text-xs text-slate-400">
                {posMsg.searchEmpty}
              </div>
            ) : (
              <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                {searchResults.map((prod) => {
                  const title = formatPosProductName(prod, locale);
                  const stockText = formatStorefrontTemplate(posMsg.stockAvailable, {
                    qty: formatProductQuantity(prod.stockQty, prod.allowDecimalQty),
                    unit: prod.unitLabel,
                  });

                  return (
                    <div
                      key={prod.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-2.5"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="truncate text-xs font-bold text-white sm:text-sm">{title}</p>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                          <span>SKU: {prod.sku}</span>
                          <span className="font-semibold text-emerald-300 tabular-nums-inr">
                            {formatINR(prod.sellingPrice)} / {prod.unitLabel}
                          </span>
                          <span>GST {Number(prod.gstRatePercent)}%</span>
                          <span
                            className={
                              prod.inStock ? 'text-slate-300' : 'font-semibold text-rose-400'
                            }
                          >
                            {prod.inStock ? stockText : posMsg.outOfStock}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={!prod.inStock}
                        onClick={() => handleAddProduct(prod)}
                        className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg bg-brand-600 px-3 text-xs font-bold text-white transition hover:bg-brand-500 disabled:bg-slate-800 disabled:text-slate-500"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{posMsg.addToBill}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right: Draft Bill Cart + Server-Calculated Summary */}
        <div className="space-y-4 lg:col-span-7">
          <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ShoppingBasket className="h-5 w-5 text-brand-500" aria-hidden="true" />
                <h2 className="text-sm font-bold text-white sm:text-base">
                  {formatStorefrontTemplate(posMsg.draftCartHeading, { count: draftLines.length })}
                </h2>
              </div>

              {draftLines.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearDraft}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-rose-800 bg-rose-950/60 px-2.5 text-xs font-semibold text-rose-200 hover:bg-rose-900/60"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{posMsg.clearDraft}</span>
                </button>
              )}
            </div>

            {draftError && (
              <p
                role="alert"
                className="rounded-xl border border-rose-800 bg-rose-950/70 px-3 py-2 text-xs font-semibold text-rose-200"
              >
                {draftError}
              </p>
            )}

            {draftLines.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/40 px-4 py-10 text-center">
                <Package className="mx-auto h-10 w-10 text-slate-600" aria-hidden="true" />
                <p className="mt-3 text-sm font-bold text-slate-200">{posMsg.emptyCartTitle}</p>
                <p className="mx-auto mt-1 max-w-sm text-xs text-slate-400">
                  {posMsg.emptyCartBody}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {draftLines.map((line) => {
                  const previewLine = previewLineMap.get(line.product.id);
                  const displayQty = formatProductQuantity(
                    line.quantity,
                    line.product.allowDecimalQty,
                  );

                  return (
                    <div
                      key={line.product.id}
                      className={`rounded-xl border p-3 ${
                        previewLine?.hasStockConflict
                          ? 'border-amber-700 bg-amber-950/30'
                          : 'border-slate-800 bg-slate-900/70'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-bold text-white">
                            {formatPosProductName(line.product, locale)}
                          </p>
                          <p className="text-xs text-slate-400 tabular-nums-inr">
                            {formatINR(line.product.sellingPrice)} / {line.product.unitLabel} • GST{' '}
                            {Number(line.product.gstRatePercent)}%
                          </p>
                        </div>

                        <p className="text-sm font-extrabold text-emerald-300 tabular-nums-inr sm:text-base">
                          {previewLine ? formatINR(previewLine.pricing.lineTotal) : '—'}
                        </p>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleLineQtyStep(line, -1)}
                            disabled={toDecimal(line.quantity).lte(
                              toDecimal(line.product.minOrderQty),
                            )}
                            aria-label="Decrease quantity"
                            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                          >
                            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>

                          <input
                            aria-label={formatPosProductName(line.product, locale)}
                            type="text"
                            inputMode={line.product.allowDecimalQty ? 'decimal' : 'numeric'}
                            value={displayQty}
                            onChange={(e) => handleLineQtyManual(line.product.id, e.target.value)}
                            className="min-h-[36px] w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 text-center text-xs font-bold text-white outline-none focus:border-brand-500 tabular-nums-inr"
                          />

                          <button
                            type="button"
                            onClick={() => handleLineQtyStep(line, 1)}
                            disabled={toDecimal(line.quantity).gte(
                              toDecimal(line.product.stockQty),
                            )}
                            aria-label="Increase quantity"
                            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>

                          <span className="text-xs text-slate-400">{line.product.unitLabel}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveLine(line.product.id)}
                          aria-label={posMsg.removeLine}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-700 px-2.5 text-xs font-semibold text-rose-300 hover:bg-rose-950/60"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{posMsg.removeLine}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Server-Calculated Bill Summary */}
          <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ReceiptText className="h-5 w-5 text-brand-500" aria-hidden="true" />
                <h2 className="text-sm font-bold text-white sm:text-base">
                  {posMsg.billSummaryHeading}
                </h2>
              </div>

              {previewing && (
                <span className="inline-flex items-center gap-1.5 text-xs text-emerald-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>{posMsg.calculatingPreview}</span>
                </span>
              )}
            </div>

            {previewError && (
              <p
                role="alert"
                className="rounded-xl border border-rose-800 bg-rose-950/70 px-3 py-2 text-xs text-rose-200"
              >
                {previewError}
              </p>
            )}

            {/* Discount + Payment Controls */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="pos-discount-type"
                  className="block text-xs font-semibold text-slate-300"
                >
                  {posMsg.discountTypeLabel}
                </label>
                <div className="flex gap-2">
                  <select
                    id="pos-discount-type"
                    value={discountType}
                    onChange={(e) => {
                      const next = e.target.value as DiscountType;
                      setDiscountType(next);
                      if (next === 'NONE') setDiscountValue('0.00');
                    }}
                    className="min-h-[40px] flex-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 text-xs font-semibold text-white outline-none focus:border-brand-500"
                  >
                    <option value="NONE">{posMsg.discountNone}</option>
                    <option value="FLAT">{posMsg.discountFlat}</option>
                    <option value="PERCENT">{posMsg.discountPercent}</option>
                  </select>

                  {discountType !== 'NONE' && (
                    <input
                      id="pos-discount-value"
                      name="discountValue"
                      aria-label={posMsg.discountValueLabel}
                      type="text"
                      inputMode="decimal"
                      value={discountValue}
                      onChange={(e) => setDiscountValue(e.target.value)}
                      className="min-h-[40px] w-24 rounded-xl border border-slate-700 bg-slate-900 px-2.5 text-right text-xs font-bold text-white outline-none focus:border-brand-500 tabular-nums-inr"
                    />
                  )}
                </div>
                <p className="text-[11px] text-slate-400">
                  {formatStorefrontTemplate(posMsg.discountCapNote, {
                    percent: authorizedDiscountCap,
                  })}
                </p>
              </div>

              <div className="space-y-1">
                <span className="block text-xs font-semibold text-slate-300">
                  {posMsg.paymentMethodLabel}
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {POS_BILLING_PAYMENT_METHODS.map((pm) => (
                    <button
                      key={pm}
                      type="button"
                      onClick={() => setPaymentMethod(pm)}
                      className={`min-h-[40px] rounded-xl border px-1 text-xs font-bold transition ${
                        paymentMethod === pm
                          ? 'border-brand-500 bg-brand-600 text-white'
                          : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {formatPosPaymentMethodLabel(pm, posMsg)}
                    </button>
                  ))}
                </div>
                {paymentMethod !== 'CASH' && (
                  <p className="text-[11px] text-slate-400">{posMsg.paymentPendingInfo}</p>
                )}
              </div>
            </div>

            {paymentMethod === 'CASH' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="pos-cash-received"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    {posMsg.cashReceivedLabel}
                  </label>
                  <input
                    id="pos-cash-received"
                    name="cashReceived"
                    type="text"
                    inputMode="decimal"
                    value={cashReceived}
                    onChange={(e) => setCashReceived(e.target.value)}
                    placeholder="0.00"
                    className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm font-bold text-white outline-none focus:border-brand-500 tabular-nums-inr"
                  />
                </div>

                <div className="flex flex-col justify-end rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2">
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                    <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{posMsg.changeDueLabel}</span>
                  </span>
                  <span className="text-base font-extrabold text-emerald-300 tabular-nums-inr">
                    {preview?.summary.changeDue ? formatINR(preview.summary.changeDue) : '₹0.00'}
                  </span>
                </div>
              </div>
            )}

            {preview && preview.summary.isCashSufficient === false && (
              <p className="text-xs font-semibold text-amber-300">
                {posMsg.insufficientCashWarning}
              </p>
            )}

            {/* Totals Table */}
            <dl className="space-y-2 border-t border-slate-800 pt-3 text-sm">
              <div className="flex items-center justify-between text-slate-300">
                <dt>{posMsg.subtotalLabel}</dt>
                <dd className="font-semibold text-white tabular-nums-inr">
                  {formatINR(preview?.summary.subtotal ?? '0.00')}
                </dd>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <dt>{posMsg.discountsTotalLabel}</dt>
                <dd className="font-semibold text-emerald-300 tabular-nums-inr">
                  -{formatINR(preview?.summary.totalDiscountAmount ?? '0.00')}
                </dd>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400">
                <dt>
                  {posMsg.gstTotalLabel} ({posMsg.cgstLabel} + {posMsg.sgstLabel})
                </dt>
                <dd className="tabular-nums-inr">
                  {formatINR(preview?.summary.taxAmount ?? '0.00')} (
                  {formatINR(preview?.summary.cgstAmount ?? '0.00')} +{' '}
                  {formatINR(preview?.summary.sgstAmount ?? '0.00')})
                </dd>
              </div>
              <div className="flex items-center justify-between border-t border-slate-800 pt-2.5 text-base font-extrabold text-white">
                <dt>{posMsg.netPayableLabel}</dt>
                <dd className="text-xl text-emerald-300 tabular-nums-inr">
                  {formatINR(preview?.summary.totalAmount ?? '0.00')}
                </dd>
              </div>
            </dl>

            {/* Hold Note + Action Settlement Controls */}
            {activeHeldBill && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-800/70 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
                <span className="font-semibold">
                  {formatStorefrontTemplate(posMsg.resumedHeldBadge, {
                    holdNumber: activeHeldBill.holdNumber,
                  })}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveHeldBill(null)}
                  className="font-bold text-amber-300 underline hover:text-white"
                >
                  {posMsg.clearResumedHold}
                </button>
              </div>
            )}

            {checkoutError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-800 bg-rose-950/70 px-3 py-2 text-xs font-medium text-rose-200"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{checkoutError}</span>
              </div>
            )}

            {settledSale && (
              <div
                role="status"
                className="space-y-2.5 rounded-xl border border-emerald-700 bg-emerald-950/50 p-3.5 text-xs text-emerald-100"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 font-bold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {formatStorefrontTemplate(posMsg.billSettledSuccess, {
                        invoice: settledSale.invoiceNumber,
                      })}
                    </span>
                  </p>
                  <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-bold text-slate-200">
                    {formatPosPaymentStatusLabel(settledSale.paymentStatus, posMsg)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-200">
                  <span>
                    {posMsg.netPayableLabel}:{' '}
                    <strong className="text-white tabular-nums-inr">
                      {formatINR(settledSale.totalAmount)}
                    </strong>
                    {settledSale.changeGiven && (
                      <>
                        {' • '}
                        {posMsg.changeDueLabel}:{' '}
                        <strong className="text-emerald-300 tabular-nums-inr">
                          {formatINR(settledSale.changeGiven)}
                        </strong>
                      </>
                    )}
                  </span>

                  <Link
                    href={`/pos/receipts/${settledSale.id}`}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-500"
                  >
                    <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{posMsg.viewReceiptButton}</span>
                  </Link>
                </div>
              </div>
            )}

            <div className="space-y-2.5 border-t border-slate-800 pt-3">
              <input
                id="pos-hold-label"
                name="holdLabel"
                aria-label={posMsg.holdBillLabelInput}
                type="text"
                value={holdLabel}
                onChange={(e) => setHoldLabel(e.target.value)}
                placeholder={posMsg.holdBillLabelPlaceholder}
                className="min-h-[38px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-white outline-none placeholder:text-slate-500 focus:border-brand-500"
              />

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={
                    !staff.activeShift || draftLines.length === 0 || holdingBill || settlingBill
                  }
                  onClick={() => void handleHoldBill()}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-700/80 bg-amber-950/40 px-4 text-xs font-bold text-amber-200 transition hover:bg-amber-950 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <PauseCircle className="h-4 w-4" aria-hidden="true" />
                  <span>{holdingBill ? posMsg.holdingBill : posMsg.holdBillButton}</span>
                </button>

                <button
                  type="button"
                  disabled={
                    !staff.activeShift ||
                    draftLines.length === 0 ||
                    settlingBill ||
                    holdingBill ||
                    Boolean(preview?.summary.hasBlockingStockIssues) ||
                    (paymentMethod === 'CASH' &&
                      (!cashReceived.trim() || preview?.summary.isCashSufficient === false))
                  }
                  onClick={() => void handleCompleteBill()}
                  className="inline-flex min-h-[44px] flex-[2] items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-bold text-white transition hover:bg-brand-500 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>{settlingBill ? posMsg.completingBill : posMsg.completeBillButton}</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
