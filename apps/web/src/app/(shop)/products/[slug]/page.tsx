'use client';

import { use, useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { formatINR, formatProductQuantity, type PublicProductDto } from '@grand-market/shared';
import { ArrowLeft, CheckCircle2, Package, ShoppingCart } from 'lucide-react';
import { QuantitySelector } from '@/components/shop/QuantitySelector';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';
import {
  addToCartAction,
  computeDiscountPercent,
  computeSavingsINR,
  formatCategoryTitle,
  formatProductTitles,
  formatStorefrontTemplate,
  getDefaultQuantityForProduct,
  resolveMediaUrl,
} from '@/lib/storefront-helpers';

export default function ProductDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { locale, t } = useLocale();
  const { user, isHydrating, authFetch } = useAuth();
  const isCustomer = !isHydrating && user?.role === 'CUSTOMER';
  const msg = t.storefront;

  const [product, setProduct] = useState<PublicProductDto | null>(null);
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [quantity, setQuantity] = useState('1');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const loadProduct = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { status, body } = await apiFetch<{ product: PublicProductDto }>(
        `/store/products/${encodeURIComponent(slug)}`,
      );
      if (status === 404 || !body.success || !body.data?.product) {
        setProduct(null);
        setError(msg.productNotFoundTitle);
        return;
      }
      const loaded = body.data.product;
      setProduct(loaded);
      setQuantity(getDefaultQuantityForProduct(loaded));
      setSelectedImageIdx(0);
    } catch {
      setError(msg.loadProductsError);
    } finally {
      setLoading(false);
    }
  }, [slug, msg.productNotFoundTitle, msg.loadProductsError]);

  useEffect(() => {
    void loadProduct();
  }, [loadProduct]);

  if (loading) {
    return (
      <div className="grid gap-6 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 lg:grid-cols-2">
        <div className="aspect-square animate-pulse rounded-2xl bg-slate-100" />
        <div className="space-y-4">
          <div className="h-8 w-2/3 animate-pulse rounded bg-slate-100" />
          <div className="h-6 w-1/3 animate-pulse rounded bg-slate-100" />
          <div className="h-28 animate-pulse rounded-xl bg-slate-100" />
        </div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <Package className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-bold text-slate-900">{msg.productNotFoundTitle}</h1>
        <p className="mx-auto mt-1 max-w-md text-xs text-slate-600 sm:text-sm">
          {msg.productNotFoundBody}
        </p>
        <Link
          href="/products"
          className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-brand-900 px-4 text-xs font-semibold text-white hover:bg-brand-800"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{msg.backToCatalog}</span>
        </Link>
      </div>
    );
  }

  const titles = formatProductTitles(product, locale);
  const categoryName = formatCategoryTitle(product.category, locale);
  const discountPct = computeDiscountPercent(product.mrp, product.sellingPrice);
  const savingsAmount = computeSavingsINR(product.mrp, product.sellingPrice);
  const stockFormatted = formatProductQuantity(product.stockQty, product.allowDecimalQty);
  const gstLabel =
    Number(product.gstRatePercent) === 0
      ? msg.gstZero
      : product.isTaxInclusive
        ? formatStorefrontTemplate(msg.gstIncluded, {
            rate: Number(product.gstRatePercent),
          })
        : formatStorefrontTemplate(msg.gstExclusive, {
            rate: Number(product.gstRatePercent),
          });

  const activeImage = product.images[selectedImageIdx] ?? product.images[0] ?? null;
  const activeImageUrl = resolveMediaUrl(activeImage?.url);
  const localizedDescription =
    locale === 'ta'
      ? (product.descriptionTa ?? product.descriptionEn ?? msg.noDescription)
      : (product.descriptionEn ?? product.descriptionTa ?? msg.noDescription);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !product.inStock) return;
    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await addToCartAction({
        isCustomer,
        authFetch,
        product,
        quantity,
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
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600"
      >
        <Link href="/" className="hover:text-brand-800 hover:underline">
          {msg.breadcrumbHome}
        </Link>
        <span aria-hidden="true">/</span>
        <Link href="/products" className="hover:text-brand-800 hover:underline">
          {msg.breadcrumbCatalog}
        </Link>
        <span aria-hidden="true">/</span>
        <Link
          href={`/products?category=${encodeURIComponent(product.category.slug)}`}
          className="font-semibold text-brand-800 hover:underline"
        >
          {categoryName}
        </Link>
      </nav>

      <div className="grid gap-6 rounded-3xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6 lg:grid-cols-12 lg:p-8">
        {/* Image Gallery */}
        <div className="space-y-3 lg:col-span-5">
          <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
            {activeImageUrl ? (
              <Image
                src={activeImageUrl}
                alt={activeImage?.altText ?? titles.primary}
                fill
                unoptimized
                sizes="(max-width: 1024px) 100vw, 40vw"
                className="object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-emerald-50 to-slate-100 text-brand-700/60">
                <Package className="h-20 w-20" aria-hidden="true" />
              </div>
            )}

            {discountPct > 0 && (
              <span className="absolute left-3 top-3 rounded-xl bg-accent-500 px-3 py-1 text-xs font-bold text-slate-950 shadow-xs">
                {formatStorefrontTemplate(msg.offPercentBadge, { percent: discountPct })}
              </span>
            )}
          </div>

          {product.images.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {product.images.map((img, idx) => {
                const thumbSrc = resolveMediaUrl(img.thumbnailUrl ?? img.url);
                const selected = idx === selectedImageIdx;
                return (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setSelectedImageIdx(idx)}
                    className={`relative h-16 w-16 overflow-hidden rounded-xl border-2 transition ${
                      selected
                        ? 'border-brand-800 ring-2 ring-brand-700/20'
                        : 'border-slate-200 hover:border-slate-400'
                    }`}
                    aria-label={`${titles.primary} image ${idx + 1}`}
                  >
                    {thumbSrc && (
                      <Image
                        src={thumbSrc}
                        alt={img.altText ?? titles.primary}
                        fill
                        unoptimized
                        sizes="64px"
                        className="object-cover"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Product Info & Quantity Controls */}
        <div className="space-y-5 lg:col-span-7">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-emerald-100 px-3 py-0.5 font-semibold text-emerald-900">
                {categoryName}
              </span>
              <span className="rounded-full bg-slate-100 px-3 py-0.5 font-semibold text-slate-700">
                {product.allowDecimalQty ? msg.looseWeightTag : msg.packagedTag}
              </span>
              <span
                className={`rounded-full px-3 py-0.5 font-semibold tabular-nums-inr ${
                  product.inStock ? 'bg-emerald-50 text-brand-900' : 'bg-rose-100 text-rose-800'
                }`}
              >
                {product.inStock
                  ? formatStorefrontTemplate(msg.availableStockLabel, {
                      qty: stockFormatted,
                      unit: product.unitLabel,
                    })
                  : msg.outOfStock}
              </span>
            </div>

            <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">{titles.primary}</h1>
            <p className="text-sm text-slate-500">{titles.secondary}</p>
            <div className="flex flex-wrap gap-4 text-xs text-slate-500">
              <span>
                {msg.skuLabel}: <strong className="text-slate-700">{product.sku}</strong>
              </span>
              {product.brand && (
                <span>
                  {msg.brandLabel}: <strong className="text-slate-700">{product.brand}</strong>
                </span>
              )}
            </div>
          </div>

          {/* Pricing Box */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5">
            <div className="flex flex-wrap items-baseline gap-2.5 tabular-nums-inr">
              <span className="text-2xl font-extrabold text-slate-900 sm:text-3xl">
                {formatINR(product.sellingPrice)}
              </span>
              <span className="text-sm font-medium text-slate-600">/ {product.unitLabel}</span>
              {discountPct > 0 && (
                <span className="text-sm text-slate-400 line-through">
                  {msg.mrpLabel} {formatINR(product.mrp)}
                </span>
              )}
            </div>
            {savingsAmount && (
              <p className="text-xs font-semibold text-emerald-800 tabular-nums-inr">
                {formatStorefrontTemplate(msg.youSave, { amount: savingsAmount })}
              </p>
            )}
            <p className="text-xs text-slate-600">{gstLabel}</p>
          </div>

          {/* Quantity & Add to Cart */}
          <form onSubmit={handleAdd} className="space-y-4 rounded-2xl border border-slate-200 p-4">
            <QuantitySelector
              product={product}
              value={quantity}
              onChange={(next) => {
                setQuantity(next);
                setFeedback(null);
              }}
              msg={msg}
            />

            <button
              type="submit"
              disabled={!product.inStock || submitting}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-brand-900 px-6 text-sm font-bold text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
            >
              <ShoppingCart className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {!product.inStock
                  ? msg.outOfStock
                  : submitting
                    ? msg.addingToCart
                    : msg.addToCartButton}
              </span>
            </button>

            {feedback && (
              <div
                role={feedback.type === 'error' ? 'alert' : 'status'}
                className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium sm:text-sm ${
                  feedback.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                {feedback.type === 'success' && (
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                    aria-hidden="true"
                  />
                )}
                <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
                  <span>{feedback.text}</span>
                  {feedback.type === 'success' && (
                    <Link
                      href="/cart"
                      className="font-bold text-brand-900 underline hover:text-brand-700"
                    >
                      {t.nav.cart}
                    </Link>
                  )}
                </div>
              </div>
            )}
          </form>

          {/* Description */}
          <div className="space-y-2 border-t border-slate-100 pt-4">
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-700">
              {msg.descriptionHeading}
            </h2>
            <p className="text-sm leading-relaxed text-slate-700 whitespace-pre-line">
              {localizedDescription}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
