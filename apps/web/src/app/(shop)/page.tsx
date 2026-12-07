'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { CategoryDto, PublicProductDto, StorePublicConfigDto } from '@grand-market/shared';
import {
  ArrowRight,
  LayoutGrid,
  Package,
  Search,
  Sparkles,
  Store,
  TrendingUp,
  Truck,
} from 'lucide-react';
import { ProductCard } from '@/components/shop/ProductCard';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';
import { formatCategoryTitle, formatStorefrontTemplate } from '@/lib/storefront-helpers';

export default function ShopHomePage() {
  const router = useRouter();
  const { locale, t } = useLocale();
  const { user, isHydrating, authFetch } = useAuth();
  const isCustomer = !isHydrating && user?.role === 'CUSTOMER';

  const [searchQuery, setSearchQuery] = useState('');
  const [config, setConfig] = useState<StorePublicConfigDto | null>(null);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [featuredProducts, setFeaturedProducts] = useState<PublicProductDto[]>([]);
  const [popularProducts, setPopularProducts] = useState<PublicProductDto[]>([]);
  const [newArrivals, setNewArrivals] = useState<PublicProductDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStorefront = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cfgRes, catRes, featRes, popRes, newRes] = await Promise.all([
        apiFetch<{ config: StorePublicConfigDto }>('/store/config'),
        apiFetch<{ categories: CategoryDto[] }>('/store/categories'),
        apiFetch<PublicProductDto[]>('/store/products?featured=true&limit=8'),
        apiFetch<PublicProductDto[]>('/store/products?sort=best_selling&limit=8'),
        apiFetch<PublicProductDto[]>('/store/products?sort=newest&limit=8'),
      ]);

      if (!catRes.body.success || !newRes.body.success) {
        setError(t.storefront.storeConfigError);
        return;
      }

      if (cfgRes.body.success && cfgRes.body.data?.config) {
        setConfig(cfgRes.body.data.config);
      }
      if (catRes.body.success && catRes.body.data?.categories) {
        setCategories(catRes.body.data.categories);
      }
      if (featRes.body.success && Array.isArray(featRes.body.data)) {
        setFeaturedProducts(featRes.body.data);
      }
      if (popRes.body.success && Array.isArray(popRes.body.data)) {
        setPopularProducts(popRes.body.data);
      }
      if (newRes.body.success && Array.isArray(newRes.body.data)) {
        setNewArrivals(newRes.body.data);
      }
    } catch {
      setError(t.storefront.storeConfigError);
    } finally {
      setLoading(false);
    }
  }, [t.storefront.storeConfigError]);

  useEffect(() => {
    void loadStorefront();
  }, [loadStorefront]);

  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    router.push(q ? `/products?q=${encodeURIComponent(q)}` : '/products');
  };

  const hasAnyProducts =
    featuredProducts.length > 0 || popularProducts.length > 0 || newArrivals.length > 0;

  return (
    <div className="space-y-8 sm:space-y-10">
      {/* Hero Banner */}
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-brand-900 via-brand-800 to-brand-700 p-5 text-white shadow-sm sm:p-8 lg:p-10">
        <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
          <div className="space-y-4 lg:col-span-8">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {config && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 font-semibold text-white backdrop-blur-xs">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      config.isStoreOpen ? 'bg-emerald-300' : 'bg-rose-300'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {config.isStoreOpen ? t.storefront.storeOpen : t.storefront.storeClosed}
                  </span>
                </span>
              )}
              {config?.deliveryEnabled && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-500 px-3 py-1 font-bold text-slate-950">
                  <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {Number(config.defaultDeliveryFee) === 0
                      ? t.storefront.freeDeliveryAlways
                      : formatStorefrontTemplate(t.storefront.freeDeliveryBanner, {
                          fee: config.defaultDeliveryFee,
                          threshold: config.freeDeliveryThreshold,
                        })}
                  </span>
                </span>
              )}
            </div>

            <h1 className="text-2xl font-bold leading-snug tracking-tight sm:text-3xl lg:text-4xl">
              {t.home.heroTitle}
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-emerald-50/90 sm:text-base">
              {t.home.heroSubtitle}
            </p>

            <form
              onSubmit={handleHeroSearch}
              className="flex max-w-xl flex-col gap-2 rounded-2xl bg-white p-2 text-slate-900 shadow-md sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2 px-2">
                <Search className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
                <input
                  id="home-hero-search"
                  name="q"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.nav.searchPlaceholder}
                  aria-label={t.nav.searchPlaceholder}
                  className="min-h-[42px] w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-slate-400"
                />
              </div>
              <button
                type="submit"
                className="min-h-[42px] shrink-0 rounded-xl bg-brand-900 px-5 text-sm font-semibold text-white transition hover:bg-brand-800"
              >
                {t.storefront.searchButton}
              </button>
            </form>

            <div className="pt-1">
              <Link
                href="/products"
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 text-xs font-semibold text-white transition hover:bg-white/20 sm:text-sm"
              >
                <span>{t.storefront.browseProductsCta}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {config?.storePickupEnabled && (
            <div className="hidden rounded-2xl border border-white/15 bg-white/10 p-5 backdrop-blur-xs lg:col-span-4 lg:block">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Store className="h-5 w-5 text-emerald-300" aria-hidden="true" />
                <span>{t.storefront.pickupAvailable}</span>
              </div>
              {config.address && (
                <p className="mt-2 text-xs leading-relaxed text-emerald-50/90">{config.address}</p>
              )}
              {config.phone && (
                <p className="mt-2 text-xs font-semibold text-emerald-200">{config.phone}</p>
              )}
            </div>
          )}
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 sm:text-sm"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadStorefront()}
            className="min-h-[36px] rounded-lg bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-800"
          >
            {t.storefront.retryButton}
          </button>
        </div>
      )}

      {/* Dynamic Categories Grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 sm:text-xl">
            <LayoutGrid className="h-5 w-5 text-brand-700" aria-hidden="true" />
            <span>{t.home.shopCategories}</span>
          </h2>
          <Link
            href="/products"
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-800 hover:underline sm:text-sm"
          >
            <span>{t.storefront.viewAllLink}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-slate-100"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {categories.map((cat) => (
              <Link
                key={cat.id}
                href={`/products?category=${encodeURIComponent(cat.slug)}`}
                className="flex min-h-[84px] flex-col items-center justify-center gap-1 rounded-2xl border border-slate-200 bg-white p-3 text-center shadow-xs transition hover:border-brand-600 hover:bg-emerald-50/40"
              >
                <span className="text-xs font-bold text-slate-900 sm:text-sm">
                  {formatCategoryTitle(cat, locale)}
                </span>
                <span className="text-[11px] text-slate-500">
                  {locale === 'ta' ? cat.nameEn : cat.nameTa}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Product Shelves from Live Catalog */}
      {loading ? (
        <section className="space-y-4">
          <div className="h-6 w-48 animate-pulse rounded bg-slate-200" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white p-4"
              />
            ))}
          </div>
        </section>
      ) : !hasAnyProducts ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-10">
          <Package className="mx-auto h-10 w-10 text-brand-700" aria-hidden="true" />
          <h2 className="mt-3 text-base font-bold text-slate-900 sm:text-lg">
            {t.storefront.emptyCatalogTitle}
          </h2>
          <p className="mx-auto mt-1 max-w-xl text-xs text-slate-600 sm:text-sm">
            {t.storefront.emptyCatalogBody}
          </p>
        </section>
      ) : (
        <>
          {featuredProducts.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 sm:text-xl">
                    <Sparkles className="h-5 w-5 text-amber-500" aria-hidden="true" />
                    <span>{t.storefront.featuredTitle}</span>
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">
                    {t.storefront.featuredSubtitle}
                  </p>
                </div>
                <Link
                  href="/products"
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-brand-800 hover:underline sm:text-sm"
                >
                  <span>{t.storefront.viewAllLink}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                {featuredProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    locale={locale}
                    msg={t.storefront}
                    isCustomer={isCustomer}
                    authFetch={authFetch}
                  />
                ))}
              </div>
            </section>
          )}

          {popularProducts.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 sm:text-xl">
                    <TrendingUp className="h-5 w-5 text-brand-700" aria-hidden="true" />
                    <span>{t.storefront.popularTitle}</span>
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">
                    {t.storefront.popularSubtitle}
                  </p>
                </div>
                <Link
                  href="/products?sort=best_selling"
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-brand-800 hover:underline sm:text-sm"
                >
                  <span>{t.storefront.viewAllLink}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                {popularProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    locale={locale}
                    msg={t.storefront}
                    isCustomer={isCustomer}
                    authFetch={authFetch}
                  />
                ))}
              </div>
            </section>
          )}

          {newArrivals.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 sm:text-xl">
                    {t.storefront.newArrivalsTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">
                    {t.storefront.newArrivalsSubtitle}
                  </p>
                </div>
                <Link
                  href="/products?sort=newest"
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-brand-800 hover:underline sm:text-sm"
                >
                  <span>{t.storefront.viewAllLink}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                {newArrivals.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    locale={locale}
                    msg={t.storefront}
                    isCustomer={isCustomer}
                    authFetch={authFetch}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
