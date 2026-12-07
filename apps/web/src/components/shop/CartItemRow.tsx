'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  formatINR,
  formatProductQuantity,
  toDecimal,
  type AppLocale,
  type CartItemDto,
  type PublicProductDto,
} from '@grand-market/shared';
import { AlertTriangle, Minus, Package, Plus, Trash2 } from 'lucide-react';
import type enMessages from '../../../messages/en.json';
import { findMaxValidStockQuantity } from '@/lib/cart-helpers';
import {
  formatCategoryTitle,
  formatProductTitles,
  formatStorefrontTemplate,
  getPrimaryProductImage,
  stepProductQuantity,
  validateCustomerQuantity,
} from '@/lib/storefront-helpers';

export type CartMessages = typeof enMessages.cart;
export type StorefrontMessages = typeof enMessages.storefront;

export interface CartItemRowProps {
  item: CartItemDto;
  locale: AppLocale;
  cartMsg: CartMessages;
  storeMsg: StorefrontMessages;
  busy?: boolean;
  onUpdateQuantity: (
    product: PublicProductDto,
    nextQty: string,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onRemove: (productId: string) => Promise<{ ok: true } | { ok: false; error: string }>;
}

export function CartItemRow({
  item,
  locale,
  cartMsg,
  storeMsg,
  busy = false,
  onUpdateQuantity,
  onRemove,
}: CartItemRowProps) {
  const { product } = item;
  const displayQty = formatProductQuantity(item.quantity, product.allowDecimalQty);
  const [draftQty, setDraftQty] = useState(displayQty);
  const [inlineError, setInlineError] = useState<string | null>(null);

  useEffect(() => {
    setDraftQty(displayQty);
    setInlineError(null);
  }, [displayQty]);

  const titles = formatProductTitles(product, locale);
  const categoryName = formatCategoryTitle(product.category, locale);
  const primaryImage = getPrimaryProductImage(product);
  const imgSrc = primaryImage.thumbnailUrl ?? primaryImage.url;
  const showMrp = toDecimal(product.mrp).gt(toDecimal(product.sellingPrice));
  const availableDisplay = formatProductQuantity(item.availableStockQty, product.allowDecimalQty);
  const maxValidFix =
    item.availabilityStatus === 'EXCEEDS_STOCK' ? findMaxValidStockQuantity(product) : null;

  const isUnavailable = item.availabilityStatus === 'UNAVAILABLE';
  const isOutOfStock = item.availabilityStatus === 'OUT_OF_STOCK';
  const isExceedsStock = item.availabilityStatus === 'EXCEEDS_STOCK';
  const atOrAboveStock = toDecimal(item.quantity).gte(toDecimal(item.availableStockQty));

  const gstSummary =
    Number(product.gstRatePercent) === 0
      ? storeMsg.gstZero
      : product.isTaxInclusive
        ? formatStorefrontTemplate(storeMsg.gstIncluded, {
            rate: Number(product.gstRatePercent),
          })
        : formatStorefrontTemplate(storeMsg.gstExclusive, {
            rate: Number(product.gstRatePercent),
          });

  const commitQuantity = async (candidate: string) => {
    if (busy || isUnavailable || isOutOfStock) return;
    const trimmed = candidate.trim();
    if (trimmed === displayQty) {
      setInlineError(null);
      return;
    }

    const check = validateCustomerQuantity(trimmed, product, storeMsg);
    if (!check.valid) {
      setInlineError(check.error);
      return;
    }

    setInlineError(null);
    const res = await onUpdateQuantity(product, check.normalizedQty);
    if (!res.ok) {
      setInlineError(res.error);
    }
  };

  const handleStep = async (direction: 1 | -1) => {
    if (busy || isUnavailable || isOutOfStock) return;
    const stepped = stepProductQuantity(item.quantity, direction, product);
    if (stepped === displayQty) return;
    setInlineError(null);
    setDraftQty(stepped);
    const res = await onUpdateQuantity(product, stepped);
    if (!res.ok) {
      setInlineError(res.error);
      setDraftQty(displayQty);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void commitQuantity(draftQty);
    }
  };

  const statusBorder =
    isOutOfStock || isUnavailable
      ? 'border-rose-300 bg-rose-50/40'
      : isExceedsStock
        ? 'border-amber-300 bg-amber-50/40'
        : 'border-slate-200 bg-white';

  return (
    <article className={`rounded-2xl border p-3.5 shadow-xs transition sm:p-4 ${statusBorder}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <Link
          href={`/products/${encodeURIComponent(product.slug)}`}
          className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-100 bg-slate-100 sm:h-24 sm:w-24"
        >
          {imgSrc ? (
            <Image
              src={imgSrc}
              alt={primaryImage.alt ?? titles.primary}
              fill
              unoptimized
              sizes="96px"
              className="object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-emerald-50 to-slate-100 text-brand-700/60">
              <Package className="h-8 w-8" aria-hidden="true" />
            </div>
          )}
        </Link>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="font-semibold text-brand-700">{categoryName}</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                  {product.allowDecimalQty ? storeMsg.looseWeightTag : storeMsg.packagedTag}
                </span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                  {product.unitLabel}
                </span>
              </div>

              <Link
                href={`/products/${encodeURIComponent(product.slug)}`}
                className="block text-sm font-bold text-slate-900 hover:text-brand-800 hover:underline sm:text-base"
              >
                {titles.primary}
              </Link>
              <p className="truncate text-xs text-slate-500">{titles.secondary}</p>
            </div>

            <div className="text-left sm:text-right">
              <p className="text-[11px] font-medium text-slate-500">{cartMsg.lineTotalLabel}</p>
              <p className="text-base font-extrabold text-slate-950 tabular-nums-inr sm:text-lg">
                {formatINR(item.linePricing.lineTotal)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
            <span className="text-slate-600">
              {cartMsg.unitPriceLabel}:{' '}
              <strong className="font-bold text-slate-900 tabular-nums-inr">
                {formatINR(product.sellingPrice)}
              </strong>{' '}
              / {product.unitLabel}
            </span>
            {showMrp && (
              <span className="text-slate-400 line-through tabular-nums-inr">
                {formatINR(product.mrp)}
              </span>
            )}
            <span className="text-[11px] text-slate-500">{gstSummary}</span>
          </div>

          {(isOutOfStock || isExceedsStock || isUnavailable) && (
            <div
              role="status"
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
                isExceedsStock
                  ? 'border-amber-200 bg-amber-100/70 text-amber-950'
                  : 'border-rose-200 bg-rose-100/70 text-rose-900'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {isOutOfStock
                    ? cartMsg.statusOutOfStock
                    : isUnavailable
                      ? cartMsg.statusUnavailable
                      : formatStorefrontTemplate(cartMsg.statusExceedsStock, {
                          available: availableDisplay,
                          unit: product.unitLabel,
                        })}
                </span>
              </span>

              {maxValidFix && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onUpdateQuantity(product, maxValidFix.normalizedQty)}
                  className="min-h-[34px] rounded-lg bg-amber-700 px-2.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  {formatStorefrontTemplate(cartMsg.adjustToMaxStock, {
                    qty: maxValidFix.displayQty,
                    unit: product.unitLabel,
                  })}
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={
                    busy ||
                    isUnavailable ||
                    isOutOfStock ||
                    toDecimal(item.quantity).lte(toDecimal(product.minOrderQty))
                  }
                  onClick={() => void handleStep(-1)}
                  aria-label={storeMsg.decreaseQty}
                  className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-800 transition hover:bg-slate-50 disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </button>

                <input
                  id={`cart-qty-${product.id}`}
                  name={`qty-${product.id}`}
                  type="text"
                  inputMode={product.allowDecimalQty ? 'decimal' : 'numeric'}
                  aria-label={formatStorefrontTemplate(cartMsg.qtyInputLabel, {
                    name: titles.primary,
                  })}
                  disabled={busy || isUnavailable || isOutOfStock}
                  value={draftQty}
                  onChange={(e) => {
                    setDraftQty(e.target.value);
                    setInlineError(null);
                  }}
                  onBlur={() => void commitQuantity(draftQty)}
                  onKeyDown={handleKeyDown}
                  className="min-h-[40px] w-20 rounded-xl border border-slate-300 bg-white px-2 text-center text-sm font-bold text-slate-900 outline-none focus:border-brand-700 disabled:bg-slate-100 tabular-nums-inr"
                />

                <button
                  type="button"
                  disabled={busy || isUnavailable || isOutOfStock || atOrAboveStock}
                  onClick={() => void handleStep(1)}
                  aria-label={storeMsg.increaseQty}
                  className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-800 transition hover:bg-slate-50 disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {draftQty.trim() !== displayQty && !isUnavailable && !isOutOfStock && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void commitQuantity(draftQty)}
                  className="min-h-[36px] rounded-xl bg-brand-800 px-3 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  {cartMsg.updateQtyAction}
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void onRemove(product.id)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{busy ? cartMsg.removingItem : cartMsg.removeItem}</span>
            </button>
          </div>

          {inlineError && (
            <p role="alert" className="text-xs font-semibold text-rose-700">
              {inlineError}
            </p>
          )}
        </div>
      </div>
    </article>
  );
}
