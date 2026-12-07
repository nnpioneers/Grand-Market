'use client';

import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  cancelOrderSchema,
  formatINR,
  formatProductQuantity,
  toDecimal,
  type OnlineOrderDto,
} from '@grand-market/shared';
import {
  ArrowLeft,
  Banknote,
  CheckCircle2,
  Clock,
  MapPin,
  Package,
  RefreshCw,
  Store,
  Truck,
  XCircle,
} from 'lucide-react';
import { ConfirmationModal } from '@/components/admin/inventory/ConfirmationModal';
import {
  getPaymentMethodLabel,
  getPaymentStatusLabel,
  OrderStatusBadge,
} from '@/components/shop/OrderStatusBadge';
import { useAuth } from '@/lib/auth-context';
import { useCart } from '@/lib/cart-context';
import {
  canCustomerCancelOrder,
  formatOrderDateTime,
  formatOrderStatusLabel,
  getOrderProgressStages,
} from '@/lib/checkout-helpers';
import { useLocale } from '@/lib/i18n-context';
import { formatStorefrontTemplate } from '@/lib/storefront-helpers';

export default function CustomerOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { locale, t } = useLocale();
  const { user, isHydrating, authFetch } = useAuth();
  const { storeConfig } = useCart();

  const orderMsg = t.orders;
  const cartMsg = t.cart;
  const storeMsg = t.storefront;
  const isCustomer = !isHydrating && user?.role === 'CUSTOMER';

  const [order, setOrder] = useState<OnlineOrderDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justPlaced, setJustPlaced] = useState(false);

  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelInputError, setCancelInputError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelSuccess, setCancelSuccess] = useState<string | null>(null);
  const [cancelActionError, setCancelActionError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      setJustPlaced(sp.get('placed') === '1');
    }
  }, []);

  const loadOrder = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNotFound(false);
    try {
      const { status, body } = await authFetch<{ order: OnlineOrderDto }>(
        `/customer/orders/${encodeURIComponent(id)}`,
      );

      if (status === 401 || status === 403) {
        router.replace(`/login?redirect=${encodeURIComponent(`/orders/${id}`)}`);
        return;
      }

      if (status === 404 || !body.success || !body.data?.order) {
        if (status === 404 || body.error?.code === 'ORDER_NOT_FOUND') {
          setNotFound(true);
          return;
        }
        setError(body.error?.message ?? orderMsg.loadError);
        return;
      }

      setOrder(body.data.order);
    } catch {
      setError(orderMsg.loadError);
    } finally {
      setLoading(false);
    }
  }, [authFetch, id, router, orderMsg.loadError]);

  useEffect(() => {
    if (isHydrating) return;
    if (!isCustomer) {
      router.replace(`/login?redirect=${encodeURIComponent(`/orders/${id}`)}`);
      return;
    }
    void loadOrder();
  }, [isHydrating, isCustomer, router, id, loadOrder]);

  const handleConfirmCancel = async () => {
    if (!order || cancelling) return;
    setCancelInputError(null);
    setCancelActionError(null);

    const parsed = cancelOrderSchema.safeParse({
      reason: cancelReason.trim() || undefined,
    });
    if (!parsed.success) {
      setCancelInputError(orderMsg.cancelReasonMinError);
      return;
    }

    setCancelling(true);
    try {
      const { status, body } = await authFetch<{
        order: OnlineOrderDto;
        idempotentReplay?: boolean;
      }>(`/customer/orders/${encodeURIComponent(order.id)}/cancel`, {
        method: 'POST',
        body: JSON.stringify(parsed.data),
      });

      if (status === 401 || status === 403) {
        router.replace(`/login?redirect=${encodeURIComponent(`/orders/${order.id}`)}`);
        return;
      }

      if (!body.success || !body.data?.order) {
        setCancelActionError(body.error?.message ?? orderMsg.cancelError);
        setCancelModalOpen(false);
        return;
      }

      setOrder(body.data.order);
      setCancelSuccess(
        formatStorefrontTemplate(orderMsg.cancelSuccessNotice, {
          number: body.data.order.orderNumber,
        }),
      );
      setCancelModalOpen(false);
    } catch {
      setCancelActionError(orderMsg.cancelError);
      setCancelModalOpen(false);
    } finally {
      setCancelling(false);
    }
  };

  if (isHydrating || !isCustomer || loading) {
    return (
      <div className="space-y-4">
        <div className="h-9 w-56 animate-pulse rounded-xl bg-slate-200" />
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-8">
            <div className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-white" />
            <div className="h-52 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          </div>
          <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white lg:col-span-4" />
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <Package className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-bold text-slate-900">{orderMsg.notFoundTitle}</h1>
        <p className="mt-1 text-xs text-slate-600 sm:text-sm">{orderMsg.notFoundBody}</p>
        <Link
          href="/orders"
          className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-brand-900 px-4 text-xs font-bold text-white hover:bg-brand-800"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{orderMsg.backToOrders}</span>
        </Link>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900 sm:text-sm"
      >
        <span className="font-semibold">{error ?? orderMsg.loadError}</span>
        <button
          type="button"
          onClick={() => void loadOrder()}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-800"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{storeMsg.retryButton}</span>
        </button>
      </div>
    );
  }

  const isDelivery = order.fulfillmentType === 'HOME_DELIVERY';
  const cancellable = canCustomerCancelOrder(order.status);
  const progressStages = getOrderProgressStages(order.fulfillmentType);
  const activeStageIndex = progressStages.indexOf(order.status);
  const isTerminalCancelled = order.status === 'CANCELLED' || order.status === 'REFUNDED';
  const deliveryFeeZero = toDecimal(order.deliveryFee).isZero();
  const paymentMethodLabel = getPaymentMethodLabel(order.paymentMethod, orderMsg);
  const paymentStatusLabel = getPaymentStatusLabel(order.paymentStatus, orderMsg);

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
        <Link href="/orders" className="hover:text-brand-800 hover:underline">
          {orderMsg.breadcrumbOrders}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="font-semibold text-slate-800">{order.orderNumber}</span>
      </nav>

      {/* Order Placed Confirmation Banner */}
      {justPlaced && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-brand-950 sm:text-sm"
        >
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-extrabold text-brand-900">{orderMsg.confirmationTitle}</p>
            <p>
              {formatStorefrontTemplate(orderMsg.confirmationBody, {
                number: order.orderNumber,
              })}
            </p>
          </div>
        </div>
      )}

      {/* Cancellation Success / Error Notices */}
      {cancelSuccess && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-xs font-semibold text-brand-950 sm:text-sm"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <span>{cancelSuccess}</span>
        </div>
      )}

      {cancelActionError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-300 bg-rose-50 p-4 text-xs font-semibold text-rose-900 sm:text-sm"
        >
          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
          <span>{cancelActionError}</span>
        </div>
      )}

      {/* Top Order Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
              {formatStorefrontTemplate(orderMsg.orderNumberPrefix, {
                number: order.orderNumber,
              })}
            </h1>
            <OrderStatusBadge status={order.status} orderMsg={orderMsg} />
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span>
              {formatStorefrontTemplate(orderMsg.placedOn, {
                date: formatOrderDateTime(order.placedAt, locale),
              })}
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
              {isDelivery ? (
                <Truck className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" />
              ) : (
                <Store className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" />
              )}
              <span>{isDelivery ? orderMsg.fulfillmentDelivery : orderMsg.fulfillmentPickup}</span>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/orders"
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{orderMsg.backToOrders}</span>
          </Link>

          {cancellable && (
            <button
              type="button"
              disabled={cancelling}
              onClick={() => {
                setCancelReason('');
                setCancelInputError(null);
                setCancelModalOpen(true);
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 text-xs font-bold text-rose-800 transition hover:bg-rose-100 disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              <span>{cancelling ? orderMsg.cancellingOrder : orderMsg.cancelOrderButton}</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* Main Column */}
        <div className="space-y-5 lg:col-span-8">
          {/* Status Tracking & History Timeline */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
            <h2 className="text-base font-bold text-slate-950">{orderMsg.timelineHeading}</h2>

            {!isTerminalCancelled && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {progressStages.map((stage, idx) => {
                  const completedOrActive = activeStageIndex >= idx;
                  return (
                    <div
                      key={stage}
                      className={`break-words rounded-xl border px-2 py-2 text-center text-xs font-semibold ${
                        completedOrActive
                          ? 'border-brand-700 bg-emerald-50 text-brand-900'
                          : 'border-slate-200 bg-slate-50 text-slate-400'
                      }`}
                    >
                      {formatOrderStatusLabel(stage, orderMsg)}
                    </div>
                  );
                })}
              </div>
            )}

            {order.statusHistory && order.statusHistory.length > 0 && (
              <ol className="space-y-3 border-l-2 border-emerald-200 pl-4">
                {order.statusHistory.map((entry) => (
                  <li key={entry.id} className="relative space-y-0.5 text-xs">
                    <span
                      className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-brand-700"
                      aria-hidden="true"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">
                        {formatOrderStatusLabel(entry.toStatus, orderMsg)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {formatOrderDateTime(entry.createdAt, locale)}
                      </span>
                    </div>
                    {entry.note && <p className="text-slate-600">{entry.note}</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* Items Snapshot */}
          {order.items && order.items.length > 0 && (
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
              <h2 className="text-base font-bold text-slate-950">
                {orderMsg.itemsSnapshotHeading}
              </h2>

              <div className="divide-y divide-slate-100">
                {order.items.map((item) => {
                  const namePrimary =
                    locale === 'ta' ? item.productNameTaSnapshot : item.productNameEnSnapshot;
                  const nameSecondary =
                    locale === 'ta' ? item.productNameEnSnapshot : item.productNameTaSnapshot;
                  const qtyDisplay = formatProductQuantity(
                    item.quantity,
                    Boolean(item.allowDecimalQty),
                  );

                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-sm font-bold text-slate-900">{namePrimary}</p>
                        <p className="text-xs text-slate-500">{nameSecondary}</p>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-600 tabular-nums-inr">
                          <span>SKU: {item.skuSnapshot}</span>
                          <span>
                            {orderMsg.qtyLabel}:{' '}
                            <strong className="text-slate-800">
                              {qtyDisplay} {item.unitLabelSnapshot}
                            </strong>
                          </span>
                          <span>
                            {orderMsg.unitPriceLabel}: {formatINR(item.unitPrice)}
                          </span>
                          <span>
                            {orderMsg.gstLabel}: {Number(item.gstRatePercent)}% (
                            {formatINR(item.taxAmount)})
                          </span>
                        </div>
                      </div>

                      <p className="shrink-0 text-sm font-extrabold text-slate-950 tabular-nums-inr sm:text-base">
                        {formatINR(item.lineTotal)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* Right Summary & Address Column */}
        <aside className="space-y-4 lg:col-span-4">
          {/* Fulfillment / Address Snapshot */}
          <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-950">
              {isDelivery ? (
                <MapPin className="h-4 w-4 text-brand-700" aria-hidden="true" />
              ) : (
                <Store className="h-4 w-4 text-brand-700" aria-hidden="true" />
              )}
              <span>
                {isDelivery ? orderMsg.addressSnapshotHeading : orderMsg.pickupLocationHeading}
              </span>
            </h2>

            {isDelivery && order.shippingAddressSnapshot ? (
              <div className="space-y-1 text-xs leading-relaxed text-slate-700">
                <p className="font-bold text-slate-900">
                  {order.shippingAddressSnapshot.label} •{' '}
                  {order.shippingAddressSnapshot.recipientName}
                </p>
                <p>{order.shippingAddressSnapshot.phone}</p>
                <p>
                  {order.shippingAddressSnapshot.line1}
                  {order.shippingAddressSnapshot.line2
                    ? `, ${order.shippingAddressSnapshot.line2}`
                    : ''}
                  {order.shippingAddressSnapshot.landmark
                    ? ` (${order.shippingAddressSnapshot.landmark})`
                    : ''}
                </p>
                <p>
                  {order.shippingAddressSnapshot.city}, {order.shippingAddressSnapshot.state} -{' '}
                  {order.shippingAddressSnapshot.postalCode}
                </p>
              </div>
            ) : (
              <div className="space-y-1 text-xs text-slate-700">
                <p className="font-bold text-slate-900">
                  {locale === 'ta'
                    ? (storeConfig?.storeNameTa ?? t.brand.name)
                    : (storeConfig?.storeNameEn ?? t.brand.name)}
                </p>
                {storeConfig?.address && <p>{storeConfig.address}</p>}
                {storeConfig?.phone && <p>{storeConfig.phone}</p>}
              </div>
            )}

            {order.customerNote && (
              <div className="border-t border-slate-100 pt-2 text-xs">
                <p className="font-bold text-slate-700">{orderMsg.customerNoteHeading}</p>
                <p className="text-slate-600">{order.customerNote}</p>
              </div>
            )}
          </section>

          {/* Payment & Tax Summary */}
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
            <h2 className="text-base font-bold text-slate-950">{orderMsg.summaryHeading}</h2>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                  <Banknote className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" />
                  {paymentMethodLabel}
                </span>
                <span className="rounded-full bg-white px-2 py-0.5 font-bold text-slate-800 border border-slate-200">
                  {paymentStatusLabel}
                </span>
              </div>
              {order.paymentStatus === 'PENDING' && (
                <p className="text-[11px] text-slate-600">
                  {formatStorefrontTemplate(orderMsg.manualPendingNote, {
                    method: paymentMethodLabel,
                    status: paymentStatusLabel,
                  })}
                </p>
              )}
            </div>

            <dl className="space-y-2 text-sm">
              <div className="flex items-center justify-between gap-2 text-slate-700">
                <dt>{cartMsg.taxableSubtotal}</dt>
                <dd className="font-semibold text-slate-900 tabular-nums-inr">
                  {formatINR(order.subtotal)}
                </dd>
              </div>

              <div className="space-y-0.5">
                <div className="flex items-center justify-between gap-2 text-slate-700">
                  <dt>{cartMsg.gstLabel}</dt>
                  <dd className="font-semibold text-slate-900 tabular-nums-inr">
                    {formatINR(order.taxAmount)}
                  </dd>
                </div>
                {toDecimal(order.taxAmount).gt(0) && (
                  <p className="text-[11px] text-slate-500 tabular-nums-inr">
                    {formatStorefrontTemplate(cartMsg.gstSplitLabel, {
                      cgst: formatINR(order.cgstAmount),
                      sgst: formatINR(order.sgstAmount),
                    })}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-slate-700">
                <dt>{cartMsg.deliveryFeeLabel}</dt>
                <dd
                  className={`font-semibold tabular-nums-inr ${
                    deliveryFeeZero ? 'text-emerald-700' : 'text-slate-900'
                  }`}
                >
                  {deliveryFeeZero ? cartMsg.freeLabel : formatINR(order.deliveryFee)}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2.5 text-base font-extrabold text-slate-950">
                <dt>{cartMsg.estimatedTotalLabel}</dt>
                <dd className="text-lg text-brand-900 tabular-nums-inr">
                  {formatINR(order.totalAmount)}
                </dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>

      <ConfirmationModal
        open={cancelModalOpen}
        title={formatStorefrontTemplate(orderMsg.cancelConfirmTitle, {
          number: order.orderNumber,
        })}
        description={orderMsg.cancelConfirmBody}
        confirmLabel={cancelling ? orderMsg.cancellingOrder : orderMsg.cancelConfirmAction}
        cancelLabel={orderMsg.keepOrderAction}
        isSubmitting={cancelling}
        tone="danger"
        onConfirm={() => void handleConfirmCancel()}
        onCancel={() => setCancelModalOpen(false)}
      >
        <div className="space-y-1.5">
          <label
            htmlFor="cancel-order-reason"
            className="block text-xs font-semibold text-slate-700"
          >
            {orderMsg.cancelReasonLabel}
          </label>
          <textarea
            id="cancel-order-reason"
            rows={2}
            maxLength={500}
            value={cancelReason}
            onChange={(e) => {
              setCancelReason(e.target.value);
              setCancelInputError(null);
            }}
            placeholder={orderMsg.cancelReasonPlaceholder}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-700"
          />
          {cancelInputError && (
            <p role="alert" className="text-xs font-semibold text-rose-700">
              {cancelInputError}
            </p>
          )}
        </div>
      </ConfirmationModal>
    </div>
  );
}
