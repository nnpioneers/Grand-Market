'use client';

import { useState } from 'react';
import Link from 'next/link';
import { formatProductQuantity } from '@grand-market/shared';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmationModal } from '@/components/admin/inventory/ConfirmationModal';
import { CartItemRow } from '@/components/shop/CartItemRow';
import { CartSummaryCard } from '@/components/shop/CartSummaryCard';
import { useCart } from '@/lib/cart-context';
import { useLocale } from '@/lib/i18n-context';
import { formatStorefrontTemplate } from '@/lib/storefront-helpers';

export default function ShoppingCartPage() {
  const { locale, t } = useLocale();
  const cartMsg = t.cart;
  const storeMsg = t.storefront;
  const {
    cart,
    unavailableGuestItems,
    storeConfig,
    fulfillmentType,
    setFulfillmentType,
    isCustomer,
    isLoading,
    isMerging,
    isClearing,
    busyProductIds,
    error,
    mergeNotice,
    dismissMergeNotice,
    refreshCart,
    setItemQuantity,
    removeItem,
    removeUnavailableGuestItem,
    clearAll,
  } = useCart();

  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const items = cart?.items ?? [];
  const totalLines = items.length + unavailableGuestItems.length;
  const isEmpty = !isLoading && totalLines === 0 && !error;

  const handleConfirmClear = async () => {
    setActionError(null);
    const res = await clearAll();
    if (!res.ok) {
      setActionError(res.error);
    }
    setClearModalOpen(false);
  };

  return (
    <div className="space-y-5">
      {/* Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500"
      >
        <Link href="/" className="hover:text-brand-800 hover:underline">
          {storeMsg.breadcrumbHome}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="font-semibold text-slate-800">{cartMsg.breadcrumbCart}</span>
      </nav>

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
            {cartMsg.pageTitle}
          </h1>
          <p className="mt-1 text-xs text-slate-600 sm:text-sm">
            {isCustomer ? cartMsg.pageSubtitleCustomer : cartMsg.pageSubtitleGuest}
          </p>
        </div>

        {totalLines > 0 && (
          <button
            type="button"
            disabled={isClearing || isMerging}
            onClick={() => setClearModalOpen(true)}
            className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 text-xs font-semibold text-rose-700 shadow-xs transition hover:bg-rose-50 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{isClearing ? cartMsg.clearingCart : cartMsg.clearCartButton}</span>
          </button>
        )}
      </div>

      {/* Syncing / Guest Merge Status */}
      {isMerging && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-brand-900 sm:text-sm"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand-700" aria-hidden="true" />
          <span>{cartMsg.syncingMerge}</span>
        </div>
      )}

      {mergeNotice && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-brand-950 sm:p-4 sm:text-sm"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-bold">{cartMsg.mergedNoticeTitle}</p>
              {mergeNotice.mergedCount > 0 && (
                <p>
                  {formatStorefrontTemplate(cartMsg.mergedNoticeBody, {
                    count: mergeNotice.mergedCount,
                  })}
                </p>
              )}
              {mergeNotice.adjustedCount > 0 && (
                <p className="font-medium text-amber-900">
                  {formatStorefrontTemplate(cartMsg.mergedNoticeAdjusted, {
                    adjusted: mergeNotice.adjustedCount,
                  })}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={dismissMergeNotice}
            aria-label={cartMsg.dismissNotice}
            className="inline-flex min-h-[32px] min-w-[32px] shrink-0 items-center justify-center rounded-lg text-emerald-800 hover:bg-emerald-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Error & Retry State */}
      {(error || actionError) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900 sm:text-sm"
        >
          <span className="font-medium">{error ?? actionError}</span>
          <button
            type="button"
            onClick={() => {
              setActionError(null);
              void refreshCart();
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-800"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{storeMsg.retryButton}</span>
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoading && !cart && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-8">
            <div className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white" />
            <div className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          </div>
          <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white lg:col-span-4" />
        </div>
      )}

      {/* Empty State */}
      {isEmpty && (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-12 text-center shadow-xs sm:px-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-brand-800">
            <ShoppingCart className="h-7 w-7" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-slate-900 sm:text-xl">{cartMsg.emptyTitle}</h2>
          <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-600 sm:text-sm">
            {cartMsg.emptyBody}
          </p>
          <Link
            href="/products"
            className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-brand-900 px-5 text-xs font-bold text-white shadow-xs transition hover:bg-brand-800 sm:text-sm"
          >
            <span>{cartMsg.browseStoreButton}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      )}

      {/* Main Cart Content */}
      {cart && totalLines > 0 && (
        <div className="grid items-start gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-8">
            {cart.hasBlockingIssues && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-semibold text-amber-950 sm:text-sm"
              >
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                  aria-hidden="true"
                />
                <span>{cartMsg.blockingIssuesAlert}</span>
              </div>
            )}

            {unavailableGuestItems.length > 0 && (
              <div className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
                <div className="flex items-start gap-2 text-xs text-rose-900 sm:text-sm">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-rose-700"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-bold">{cartMsg.unavailableBannerTitle}</p>
                    <p className="text-xs text-rose-800">{cartMsg.unavailableBannerBody}</p>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  {unavailableGuestItems.map((entry) => (
                    <div
                      key={entry.productId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800">
                          {cartMsg.unavailableItemLabel}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums-inr">
                          Qty: {formatProductQuantity(entry.quantity, true)} •{' '}
                          {cartMsg.statusUnavailable}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeUnavailableGuestItem(entry.productId)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-rose-200 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{cartMsg.removeItem}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {items.map((item) => (
              <CartItemRow
                key={item.productId}
                item={item}
                locale={locale}
                cartMsg={cartMsg}
                storeMsg={storeMsg}
                busy={Boolean(busyProductIds[item.productId]) || isClearing || isMerging}
                onUpdateQuantity={setItemQuantity}
                onRemove={removeItem}
              />
            ))}
          </div>

          <div className="lg:col-span-4">
            <CartSummaryCard
              cart={cart}
              storeConfig={storeConfig}
              fulfillmentType={fulfillmentType}
              onChangeFulfillment={setFulfillmentType}
              isCustomer={isCustomer}
              cartMsg={cartMsg}
            />
          </div>
        </div>
      )}

      <ConfirmationModal
        open={clearModalOpen}
        title={cartMsg.clearConfirmTitle}
        description={cartMsg.clearConfirmBody}
        confirmLabel={isClearing ? cartMsg.clearingCart : cartMsg.clearConfirmAction}
        cancelLabel={cartMsg.cancelAction}
        isSubmitting={isClearing}
        tone="danger"
        onConfirm={() => void handleConfirmClear()}
        onCancel={() => setClearModalOpen(false)}
      />
    </div>
  );
}
