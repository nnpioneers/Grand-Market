'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { CategoryDto, PaginationMetaDto, PublicProductDto } from '@grand-market/shared';
import { PackageSearch, Search, SlidersHorizontal, X } from 'lucide-react';
import { ProductCard } from '@/components/shop/ProductCard';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useLocale } from '@/lib/i18n-context';
import {
  buildPublicProductsQueryString,
  formatCategoryTitle,
  formatStorefrontTemplate,
  type PublicCatalogFilters,
} from '@/lib/storefront-helpers';

const DEFAULT_META: PaginationMetaDto = {
  page: 1,
  limit: 12,
  totalItems: 0,
  totalPages: 1,
};

const VALID_SORTS = ['newest', 'price_asc', 'price_desc', 'best_selling', 'top_rated'] as const;

type ProductSort = (typeof VALID_SORTS)[number];

function parseSortParam(raw: string | null): ProductSort {
  return raw && (VALID_SORTS as readonly string[]).includes(raw) ? (raw as ProductSort) : 'newest';
}

function ProductsCatalogContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale, t } = useLocale();
  const { user, isHydrating, authFetch } = useAuth();
  const isCustomer = !isHydrating && user?.role === 'CUSTOMER';
  const msg = t.storefront;

  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [products, setProducts] = useState<PublicProductDto[]>([]);
  const [meta, setMeta] = useState<PaginationMetaDto>(DEFAULT_META);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [searchDraft, setSearchDraft] = useState(searchParams.get('q') ?? '');
  const [minPriceDraft, setMinPriceDraft] = useState(searchParams.get('minPrice') ?? '');
  const [maxPriceDraft, setMaxPriceDraft] = useState(searchParams.get('maxPrice') ?? '');

  const currentFilters: PublicCatalogFilters = {
    page: Math.max(1, Number(searchParams.get('page') ?? '1') || 1),
    limit: 12,
    q: searchParams.get('q') ?? undefined,
    category: searchParams.get('category') ?? undefined,
    inStock: searchParams.get('inStock') === 'true',
    minPrice: searchParams.get('minPrice') ?? undefined,
    maxPrice: searchParams.get('maxPrice') ?? undefined,
    sort: parseSortParam(searchParams.get('sort')),
  };

  useEffect(() => {
    setSearchDraft(searchParams.get('q') ?? '');
    setMinPriceDraft(searchParams.get('minPrice') ?? '');
    setMaxPriceDraft(searchParams.get('maxPrice') ?? '');
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    apiFetch<{ categories: CategoryDto[] }>('/store/categories')
      .then(({ body }) => {
        if (active && body.success && body.data?.categories) {
          setCategories(body.data.categories);
        }
      })
      .catch(() => {
        // Non-blocking
      });
    return () => {
      active = false;
    };
  }, []);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildPublicProductsQueryString(currentFilters);
      const { body } = await apiFetch<PublicProductDto[]>(`/store/products?${qs}`);
      if (!body.success || !Array.isArray(body.data)) {
        setError(msg.loadProductsError);
        return;
      }
      setProducts(body.data);
      setMeta(body.meta ?? DEFAULT_META);
    } catch {
      setError(msg.loadProductsError);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, msg.loadProductsError]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  const pushFilterParams = (patch: Partial<PublicCatalogFilters>) => {
    const merged: PublicCatalogFilters = {
      ...currentFilters,
      ...patch,
      page: patch.page ?? 1,
    };
    const nextParams = new URLSearchParams();
    if (merged.q?.trim()) nextParams.set('q', merged.q.trim());
    if (merged.category?.trim()) nextParams.set('category', merged.category.trim());
    if (merged.inStock) nextParams.set('inStock', 'true');
    if (merged.minPrice?.trim()) nextParams.set('minPrice', merged.minPrice.trim());
    if (merged.maxPrice?.trim()) nextParams.set('maxPrice', merged.maxPrice.trim());
    if (merged.sort && merged.sort !== 'newest') nextParams.set('sort', merged.sort);
    if (merged.page > 1) nextParams.set('page', String(merged.page));

    const qs = nextParams.toString();
    router.push(qs ? `/products?${qs}` : '/products');
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    pushFilterParams({ q: searchDraft.trim() || undefined, page: 1 });
  };

  const handlePriceApply = (e: React.FormEvent) => {
    e.preventDefault();
    pushFilterParams({
      minPrice: minPriceDraft.trim() || undefined,
      maxPrice: maxPriceDraft.trim() || undefined,
      page: 1,
    });
    setMobileFiltersOpen(false);
  };

  const handleClearFilters = () => {
    setSearchDraft('');
    setMinPriceDraft('');
    setMaxPriceDraft('');
    setMobileFiltersOpen(false);
    router.push('/products');
  };

  const filterPanelContent = (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900">{msg.filtersTitle}</h2>
        <button
          type="button"
          onClick={handleClearFilters}
          className="text-xs font-semibold text-brand-800 hover:underline"
        >
          {msg.clearFilters}
        </button>
      </div>

      {/* Category Filter */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {msg.filterCategory}
        </p>
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => {
              pushFilterParams({ category: undefined, page: 1 });
              setMobileFiltersOpen(false);
            }}
            className={`flex min-h-[38px] w-full items-center rounded-xl px-3 text-left text-xs font-medium transition sm:text-sm ${
              !currentFilters.category
                ? 'bg-brand-900 font-semibold text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            {msg.allCategories}
          </button>
          {categories.map((cat) => {
            const active =
              currentFilters.category === cat.slug || currentFilters.category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  pushFilterParams({ category: cat.slug, page: 1 });
                  setMobileFiltersOpen(false);
                }}
                className={`flex min-h-[38px] w-full items-center justify-between rounded-xl px-3 text-left text-xs font-medium transition sm:text-sm ${
                  active
                    ? 'bg-brand-900 font-semibold text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="truncate">{formatCategoryTitle(cat, locale)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Availability Filter */}
      <div className="border-t border-slate-100 pt-4">
        <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-xs font-semibold text-slate-800 sm:text-sm">
          <input
            type="checkbox"
            checked={Boolean(currentFilters.inStock)}
            onChange={(e) => {
              pushFilterParams({ inStock: e.target.checked, page: 1 });
              setMobileFiltersOpen(false);
            }}
            className="h-4 w-4 rounded border-slate-300 text-brand-800 focus:ring-brand-700"
          />
          <span>{msg.inStockOnly}</span>
        </label>
      </div>

      {/* Price Filter */}
      <form onSubmit={handlePriceApply} className="space-y-2 border-t border-slate-100 pt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {msg.filterPriceRange}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            min="0"
            step="1"
            value={minPriceDraft}
            onChange={(e) => setMinPriceDraft(e.target.value)}
            placeholder={msg.minPricePlaceholder}
            aria-label={msg.minPricePlaceholder}
            className="min-h-[40px] w-full rounded-xl border border-slate-300 px-2.5 text-xs outline-none focus:border-brand-700"
          />
          <input
            type="number"
            min="0"
            step="1"
            value={maxPriceDraft}
            onChange={(e) => setMaxPriceDraft(e.target.value)}
            placeholder={msg.maxPricePlaceholder}
            aria-label={msg.maxPricePlaceholder}
            className="min-h-[40px] w-full rounded-xl border border-slate-300 px-2.5 text-xs outline-none focus:border-brand-700"
          />
        </div>
        <button
          type="submit"
          className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50"
        >
          {msg.applyPrice}
        </button>
      </form>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6">
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{msg.catalogTitle}</h1>
        <p className="mt-1 text-xs text-slate-600 sm:text-sm">{msg.catalogSubtitle}</p>

        <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-1 items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 focus-within:border-brand-700 focus-within:bg-white"
          >
            <Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <input
              id="catalog-search-input"
              name="q"
              type="search"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder={t.nav.searchPlaceholder}
              aria-label={t.nav.searchPlaceholder}
              className="min-h-[38px] w-full min-w-0 bg-transparent text-xs outline-none sm:text-sm"
            />
            <button
              type="submit"
              className="min-h-[38px] shrink-0 rounded-lg bg-brand-900 px-3.5 text-xs font-semibold text-white hover:bg-brand-800"
            >
              {msg.searchButton}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileFiltersOpen((prev) => !prev)}
              className="inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 lg:hidden"
            >
              <SlidersHorizontal className="h-4 w-4 text-brand-700" aria-hidden="true" />
              <span>{msg.filtersButton}</span>
            </button>

            <div className="flex min-w-[200px] flex-1 items-center gap-2 sm:flex-initial">
              <label
                htmlFor="catalog-sort"
                className="shrink-0 whitespace-nowrap text-xs font-semibold text-slate-600"
              >
                {msg.sortLabel}:
              </label>
              <select
                id="catalog-sort"
                value={currentFilters.sort ?? 'newest'}
                onChange={(e) =>
                  pushFilterParams({ sort: parseSortParam(e.target.value), page: 1 })
                }
                className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 outline-none focus:border-brand-700 sm:w-auto sm:flex-initial sm:text-sm"
              >
                <option value="newest">{msg.sortNewest}</option>
                <option value="price_asc">{msg.sortPriceAsc}</option>
                <option value="price_desc">{msg.sortPriceDesc}</option>
                <option value="best_selling">{msg.sortBestSelling}</option>
                <option value="top_rated">{msg.sortTopRated}</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      {mobileFiltersOpen && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:hidden">
          <div className="mb-2 flex justify-end">
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              aria-label={msg.filtersTitle}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {filterPanelContent}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Desktop Sidebar */}
        <aside className="hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-xs self-start lg:col-span-3 lg:block">
          {filterPanelContent}
        </aside>

        {/* Product Results */}
        <div className="space-y-4 lg:col-span-9">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 sm:text-sm">
            <span className="font-medium tabular-nums-inr">
              {formatStorefrontTemplate(msg.resultsCount, { total: meta.totalItems })}
            </span>
          </div>

          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 sm:text-sm"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void loadProducts()}
                className="min-h-[36px] rounded-lg bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-800"
              >
                {msg.retryButton}
              </button>
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white p-4"
                />
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
              <PackageSearch className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
              <h2 className="mt-3 text-base font-bold text-slate-900">{msg.emptyProductsTitle}</h2>
              <p className="mx-auto mt-1 max-w-md text-xs text-slate-600 sm:text-sm">
                {msg.emptyProductsBody}
              </p>
              <button
                type="button"
                onClick={handleClearFilters}
                className="mt-4 min-h-[42px] rounded-xl bg-brand-900 px-4 text-xs font-semibold text-white hover:bg-brand-800"
              >
                {msg.clearFilters}
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {products.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    locale={locale}
                    msg={msg}
                    isCustomer={isCustomer}
                    authFetch={authFetch}
                  />
                ))}
              </div>

              {meta.totalPages > 1 && (
                <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row">
                  <p className="text-xs text-slate-600 tabular-nums-inr">
                    {formatStorefrontTemplate(msg.paginationSummary, {
                      page: meta.page,
                      totalPages: meta.totalPages,
                      totalItems: meta.totalItems,
                    })}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={meta.page <= 1}
                      onClick={() => pushFilterParams({ page: meta.page - 1 })}
                      className="min-h-[40px] rounded-xl border border-slate-300 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      {msg.previousPage}
                    </button>
                    <button
                      type="button"
                      disabled={meta.page >= meta.totalPages}
                      onClick={() => pushFilterParams({ page: meta.page + 1 })}
                      className="min-h-[40px] rounded-xl border border-slate-300 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      {msg.nextPage}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ProductsPage() {
  return (
    <Suspense
      fallback={
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white p-4"
            />
          ))}
        </div>
      }
    >
      <ProductsCatalogContent />
    </Suspense>
  );
}
