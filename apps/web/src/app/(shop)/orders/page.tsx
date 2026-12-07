'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  formatINR,
  ORDER_STATUSES,
  type OnlineOrderDto,
  type OrderStatus,
  type PaginationMetaDto,
} from '@grand-market/shared';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Package,
  RefreshCw,
  ShoppingBag,
  Store,
  Truck,
} from 'lucide-react';
import {
  getPaymentMethodLabel,
  getPaymentStatusLabel,
  OrderStatusBadge,
} from '@/components/shop/OrderStatusBadge';
import { useAuth } from '@/lib/auth-context';
import { formatOrderDateTime, formatOrderStatusLabel } from '@/lib/checkout-helpers';
import { useLocale } from '@/lib/i18n-context';
import { formatStorefrontTemplate } from '@/lib/storefront-helpers';

const PAGE_LIMIT = 10;

function parseStatusParam(raw: string | null): OrderStatus | undefined {
  if (!raw) return undefined;
  return (ORDER_STATUSES as readonly string[]).includes(raw) ? (raw as OrderStatus) : undefined;
}

function OrdersListContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale, t } = useLocale();
  const { user, isHydrating, authFetch } = useAuth();

  const orderMsg = t.orders;
  const storeMsg = t.storefront;
  const isCustomer = !isHydrating && user?.role === 'CUSTOMER';

  const statusFilter = parseStatusParam(searchParams.get('status'));
  const currentPage = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);

  const [orders, setOrders] = useState<OnlineOrderDto[]>([]);
  const [meta, setMeta] = useState<PaginationMetaDto>({
    page: 1,
    limit: PAGE_LIMIT,
    totalItems: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set('page', String(currentPage));
      qs.set('limit', String(PAGE_LIMIT));
      if (statusFilter) qs.set('status', statusFilter);

      const { status, body } = await authFetch<OnlineOrderDto[]>(
        `/customer/orders?${qs.toString()}`,
      );

      if (status === 401 || status === 403) {
        router.replace('/login?redirect=%2Forders');
        return;
      }

      if (!body.success || !Array.isArray(body.data)) {
        setError(body.error?.message ?? orderMsg.loadError);
        return;
      }

      setOrders(body.data);
      if (body.meta) {
        setMeta(body.meta);
      }
    } catch {
      setError(orderMsg.loadError);
    } finally {
      setLoading(false);
    }
  }, [authFetch, currentPage, statusFilter, router, orderMsg.loadError]);

  useEffect(() => {
    if (isHydrating) return;
    if (!isCustomer) {
      router.replace('/login?redirect=%2Forders');
      return;
    }
    void loadOrders();
  }, [isHydrating, isCustomer, router, loadOrders]);

  const navigateFilters = (nextStatus: OrderStatus | undefined, nextPage = 1) => {
    const qs = new URLSearchParams();
    if (nextStatus) qs.set('status', nextStatus);
    if (nextPage > 1) qs.set('page', String(nextPage));
    const suffix = qs.toString();
    router.push(suffix ? `/orders?${suffix}` : '/orders');
  };

  if (isHydrating || !isCustomer) {
    return (
      <div className="space-y-4">
        <div className="h-9 w-48 animate-pulse rounded-xl bg-slate-200" />
        <div className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      </div>
    );
  }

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
        <span className="font-semibold text-slate-800">{orderMsg.breadcrumbOrders}</span>
      </nav>

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
            {orderMsg.pageTitle}
          </h1>
          <p className="mt-1 text-xs text-slate-600 sm:text-sm">{orderMsg.pageSubtitle}</p>
        </div>

        <Link
          href="/products"
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-brand-900 px-4 text-xs font-bold text-white hover:bg-brand-800"
        >
          <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          <span>{orderMsg.shopNowCta}</span>
        </Link>
      </div>

      {/* Status Filter Pills */}
      <div
        role="group"
        aria-label={orderMsg.statusLabel}
        className="flex flex-wrap items-center gap-2"
      >
        <button
          type="button"
          onClick={() => navigateFilters(undefined, 1)}
          className={`min-h-[36px] rounded-xl border px-3 text-xs font-semibold transition ${
            !statusFilter
              ? 'border-brand-800 bg-brand-900 text-white'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          {orderMsg.filterAll}
        </button>

        {ORDER_STATUSES.map((st) => {
          const active = statusFilter === st;
          return (
            <button
              key={st}
              type="button"
              onClick={() => navigateFilters(st, 1)}
              className={`min-h-[36px] rounded-xl border px-3 text-xs font-semibold transition ${
                active
                  ? 'border-brand-800 bg-brand-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {formatOrderStatusLabel(st, orderMsg)}
            </button>
          );
        })}
      </div>

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900 sm:text-sm"
        >
          <span className="font-semibold">{error}</span>
          <button
            type="button"
            onClick={() => void loadOrders()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-800"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{storeMsg.retryButton}</span>
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="space-y-3">
          <div className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          <div className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white" />
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && orders.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-12 text-center shadow-xs sm:px-8">
          <Package className="mx-auto h-11 w-11 text-brand-700" aria-hidden="true" />
          <h2 className="mt-3 text-lg font-bold text-slate-900">{orderMsg.emptyTitle}</h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-600 sm:text-sm">
            {orderMsg.emptyBody}
          </p>
          <Link
            href="/products"
            className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-brand-900 px-4 text-xs font-bold text-white hover:bg-brand-800 sm:text-sm"
          >
            <span>{orderMsg.shopNowCta}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      )}

      {/* Orders List */}
      {!loading && orders.length > 0 && (
        <div className="space-y-3">
          {orders.map((order) => {
            const isDelivery = order.fulfillmentType === 'HOME_DELIVERY';
            return (
              <article
                key={order.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-emerald-300"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/orders/${encodeURIComponent(order.id)}`}
                        className="text-sm font-extrabold text-slate-950 hover:text-brand-800 hover:underline sm:text-base"
                      >
                        {formatStorefrontTemplate(orderMsg.orderNumberPrefix, {
                          number: order.orderNumber,
                        })}
                      </Link>
                      <OrderStatusBadge status={order.status} orderMsg={orderMsg} />
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span>
                        {formatStorefrontTemplate(orderMsg.placedOn, {
                          date: formatOrderDateTime(order.placedAt, locale),
                        })}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                        {isDelivery ? (
                          <Truck className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" />
                        ) : (
                          <Store className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" />
                        )}
                        <span>
                          {isDelivery ? orderMsg.fulfillmentDelivery : orderMsg.fulfillmentPickup}
                        </span>
                      </span>
                      <span>
                        {getPaymentMethodLabel(order.paymentMethod, orderMsg)} •{' '}
                        {getPaymentStatusLabel(order.paymentStatus, orderMsg)}
                      </span>
                      {order.items && (
                        <span>
                          {formatStorefrontTemplate(orderMsg.itemCountLabel, {
                            count: order.items.length,
                          })}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-2.5 sm:border-t-0 sm:pt-0">
                    <p className="text-base font-extrabold text-brand-900 tabular-nums-inr sm:text-lg">
                      {formatINR(order.totalAmount)}
                    </p>
                    <Link
                      href={`/orders/${encodeURIComponent(order.id)}`}
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-brand-800 bg-emerald-50 px-3.5 text-xs font-bold text-brand-900 transition hover:bg-emerald-100"
                    >
                      <span>{orderMsg.viewDetailsButton}</span>
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {meta.totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
          <span>
            {formatStorefrontTemplate(storeMsg.paginationSummary, {
              page: meta.page,
              totalPages: meta.totalPages,
              totalItems: meta.totalItems,
            })}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={meta.page <= 1}
              onClick={() => navigateFilters(statusFilter, meta.page - 1)}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-300 px-3 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              <span>{storeMsg.previousPage}</span>
            </button>
            <button
              type="button"
              disabled={meta.page >= meta.totalPages}
              onClick={() => navigateFilters(statusFilter, meta.page + 1)}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-300 px-3 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <span>{storeMsg.nextPage}</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CustomerOrdersPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-9 w-48 animate-pulse rounded-xl bg-slate-200" />
          <div className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white" />
        </div>
      }
    >
      <OrdersListContent />
    </Suspense>
  );
}
