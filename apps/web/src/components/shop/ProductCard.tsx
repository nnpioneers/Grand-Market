'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  formatINR,
  formatProductQuantity,
  type AppLocale,
  type PublicProductDto,
} from '@grand-market/shared';
import { Check, Package, ShoppingCart } from 'lucide-react';
import {
  addToCartAction,
  computeDiscountPercent,
  formatCategoryTitle,
  formatProductTitles,
  formatStorefrontTemplate,
  getDefaultQuantityForProduct,
  getPrimaryProductImage,
  type PublicAuthFetchFn,
  type StorefrontMessages,
} from '@/lib/storefront-helpers';

export interface ProductCardProps {
  product: PublicProductDto;
  locale: AppLocale;
  msg: StorefrontMessages;
  isCustomer: boolean;
  authFetch: PublicAuthFetchFn;
}

export function ProductCard({ product, locale, msg, isCustomer, authFetch }: ProductCardProps) {
  const [adding, setAdding] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const titles = formatProductTitles(product, locale);
  const categoryName = formatCategoryTitle(product.category, locale);
  const primaryImage = getPrimaryProductImage(product);
  const imgSrc = primaryImage.thumbnailUrl ?? primaryImage.url;
  const discountPct = computeDiscountPercent(product.mrp, product.sellingPrice);
  const stockFormatted = formatProductQuantity(product.stockQty, product.allowDecimalQty);
  const isLowStock = product.inStock && Number(product.stockQty) <= 5;

  const gstSummary =
    Number(product.gstRatePercent) === 0
      ? msg.gstZero
      : product.isTaxInclusive
        ? formatStorefrontTemplate(msg.gstIncluded, {
            rate: Number(product.gstRatePercent),
          })
        : formatStorefrontTemplate(msg.gstExclusive, {
            rate: Number(product.gstRatePercent),
          });

  const handleQuickAdd = async () => {
    if (adding || !product.inStock) return;
    setAdding(true);
    setFeedback(null);

    try {
      const defaultQty = getDefaultQuantityForProduct(product);
      const res = await addToCartAction({
        isCustomer,
        authFetch,
        product,
        quantity: defaultQty,
        locale,
        msg,
      });

      if (res.ok) {
        setFeedback({ type: 'success', text: res.message });
      } else {
        setFeedback({ type: 'error', text: res.error });
      }
    } catch {
      setFeedback({ type: 'error', text: msg.loadProductsError });
    } finally {
      setAdding(false);
    }
  };

  return (
    <article className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white p-3 shadow-xs transition hover:border-emerald-300 hover:shadow-md sm:p-4">
      <div>
        <Link
          href={`/products/${encodeURIComponent(product.slug)}`}
          className="relative block aspect-square w-full overflow-hidden rounded-xl bg-slate-100"
        >
          {imgSrc ? (
            <Image
              src={imgSrc}
              alt={primaryImage.alt ?? titles.primary}
              fill
              unoptimized
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
              className="object-cover transition duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-emerald-50 to-slate-100 text-brand-700/60">
              <Package className="h-12 w-12" aria-hidden="true" />
            </div>
          )}

          {discountPct > 0 && (
            <span className="absolute left-2 top-2 rounded-lg bg-accent-500 px-2 py-0.5 text-[11px] font-bold text-slate-950 shadow-xs">
              {formatStorefrontTemplate(msg.offPercentBadge, { percent: discountPct })}
            </span>
          )}

          <span className="absolute right-2 top-2 rounded-lg bg-white/95 px-2 py-0.5 text-[11px] font-semibold text-slate-700 shadow-xs backdrop-blur-xs">
            {product.unitLabel}
          </span>

          {!product.inStock && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/50 p-2 backdrop-blur-[1px]">
              <span className="rounded-lg bg-white px-3 py-1 text-xs font-bold uppercase tracking-wide text-rose-700 shadow">
                {msg.outOfStock}
              </span>
            </div>
          )}
        </Link>

        <div className="mt-3 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
            <span className="truncate font-semibold text-brand-700">{categoryName}</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
              {product.allowDecimalQty ? msg.looseWeightTag : msg.packagedTag}
            </span>
          </div>

          <Link
            href={`/products/${encodeURIComponent(product.slug)}`}
            className="block focus:outline-none focus:underline"
          >
            <h3 className="line-clamp-2 text-sm font-bold leading-snug text-slate-900 group-hover:text-brand-800 sm:text-base">
              {titles.primary}
            </h3>
            <p className="mt-0.5 truncate text-xs text-slate-500">{titles.secondary}</p>
          </Link>
        </div>
      </div>

      <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3">
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-1.5 tabular-nums-inr">
            <span className="text-base font-extrabold text-slate-900 sm:text-lg">
              {formatINR(product.sellingPrice)}
            </span>
            {discountPct > 0 && (
              <span className="text-xs text-slate-400 line-through">{formatINR(product.mrp)}</span>
            )}
          </div>
          {isLowStock && (
            <span className="text-[11px] font-semibold text-amber-700 tabular-nums-inr">
              {formatStorefrontTemplate(msg.lowStockHint, {
                qty: stockFormatted,
                unit: product.unitLabel,
              })}
            </span>
          )}
        </div>

        <p className="truncate text-[11px] text-slate-500">{gstSummary}</p>

        <div className="flex gap-2">
          <button
            type="button"
            disabled={!product.inStock || adding}
            onClick={() => void handleQuickAdd()}
            className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand-900 px-3 text-xs font-semibold text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 sm:text-sm"
          >
            {feedback?.type === 'success' ? (
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ShoppingCart className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {!product.inStock ? msg.outOfStock : adding ? msg.addingToCart : msg.addToCartButton}
            </span>
          </button>
        </div>

        {feedback && (
          <p
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`text-[11px] font-medium leading-snug ${
              feedback.type === 'success' ? 'text-emerald-800' : 'text-rose-700'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>
    </article>
  );
}
