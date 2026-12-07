'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  formatINR,
  formatProductQuantity,
  toDecimal,
  type AddressDto,
  type FulfillmentType,
} from '@grand-market/shared';
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  Loader2,
  MapPin,
  Package,
  RefreshCw,
  ShieldCheck,
  Store,
  Truck,
} from 'lucide-react';
import { CheckoutInlineAddressForm } from '@/components/shop/CheckoutInlineAddressForm';
import { useAuth } from '@/lib/auth-context';
import { useCart } from '@/lib/cart-context';
import { computeCartMrpSavings } from '@/lib/cart-helpers';
import {
  computeCheckoutIntentSignature,
  generateCheckoutIdempotencyKey,
  getDefaultFulfillmentForStore,
  getSupportedPaymentMethodsForFulfillment,
  selectInitialAddressId,
  submitCheckoutOrderSafely,
  validateCheckoutPreconditions,
  type SupportedOnlinePaymentMethod,
} from '@/lib/checkout-helpers';
import { useLocale } from '@/lib/i18n-context';
import {
  formatProductTitles,
  formatStorefrontTemplate,
  getPrimaryProductImage,
} from '@/lib/storefront-helpers';

export default function CheckoutPage() {
  const router = useRouter();
  const { locale, t } = useLocale();
  const { user, isHydrating, authFetch } = useAuth();
  const {
    cart,
    storeConfig,
    fulfillmentType,
    setFulfillmentType,
    isLoading: cartLoading,
    refreshCart,
  } = useCart();

  const msg = t.checkout;
  const cartMsg = t.cart;
  const storeMsg = t.storefront;
  const addrMsg = t.addresses;

  const [addresses, setAddresses] = useState<AddressDto[]>([]);
  const [loadingAddresses, setLoadingAddresses] = useState(true);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [showNewAddressForm, setShowNewAddressForm] = useState(false);

  const [paymentMethod, setPaymentMethod] = useState<SupportedOnlinePaymentMethod>(
    fulfillmentType === 'STORE_PICKUP' ? 'PAY_AT_STORE' : 'COD',
  );
  const [customerNote, setCustomerNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [canRetrySameKey, setCanRetrySameKey] = useState(false);

  const submittingRef = useRef(false);
  const idemKeyRef = useRef<{ signature: string; key: string } | null>(null);

  const isCustomer = !isHydrating && user?.role === 'CUSTOMER';

  const loadAddresses = useCallback(async () => {
    setLoadingAddresses(true);
    setAddressError(null);
    try {
      const { status, body } = await authFetch<{ addresses: AddressDto[] }>('/customer/addresses');
      if (status === 401 || status === 403) {
        router.replace('/login?redirect=%2Fcheckout');
        return;
      }
      if (!body.success || !body.data) {
        setAddressError(body.error?.message ?? msg.loadError);
        return;
      }
      const loaded = body.data.addresses;
      setAddresses(loaded);
      setSelectedAddressId((prev) =>
        prev && loaded.some((a) => a.id === prev) ? prev : selectInitialAddressId(loaded),
      );
      if (loaded.length === 0) {
        setShowNewAddressForm(true);
      }
    } catch {
      setAddressError(msg.loadError);
    } finally {
      setLoadingAddresses(false);
    }
  }, [authFetch, router, msg.loadError]);

  useEffect(() => {
    if (isHydrating) return;
    if (!isCustomer) {
      router.replace('/login?redirect=%2Fcheckout');
      return;
    }
    void loadAddresses();
    void refreshCart();
  }, [isHydrating, isCustomer, router, loadAddresses, refreshCart]);

  // Synchronize default fulfillment & supported manual payment method with storeConfig
  useEffect(() => {
    if (!storeConfig) return;
    const isCurrentAllowed =
      (fulfillmentType === 'HOME_DELIVERY' && storeConfig.deliveryEnabled) ||
      (fulfillmentType === 'STORE_PICKUP' && storeConfig.storePickupEnabled);
    if (!isCurrentAllowed) {
      const fallback = getDefaultFulfillmentForStore(storeConfig);
      if (fallback) {
        setFulfillmentType(fallback);
      }
    }
  }, [storeConfig, fulfillmentType, setFulfillmentType]);

  useEffect(() => {
    const allowed = getSupportedPaymentMethodsForFulfillment(fulfillmentType);
    if (!allowed.includes(paymentMethod)) {
      setPaymentMethod(allowed[0]!);
    }
  }, [fulfillmentType, paymentMethod]);

  const intentSignature = useMemo(
    () =>
      computeCheckoutIntentSignature({
        cart,
        fulfillmentType,
        addressId: selectedAddressId,
        paymentMethod,
        customerNote,
      }),
    [cart, fulfillmentType, selectedAddressId, paymentMethod, customerNote],
  );

  // Rotate idempotency key ONLY when checkout intent changes; preserve across safe retries
  const getOrCreateIdempotencyKey = useCallback((): string => {
    if (idemKeyRef.current && idemKeyRef.current.signature === intentSignature) {
      return idemKeyRef.current.key;
    }
    const nextKey = generateCheckoutIdempotencyKey();
    idemKeyRef.current = { signature: intentSignature, key: nextKey };
    return nextKey;
  }, [intentSignature]);

  useEffect(() => {
    if (idemKeyRef.current && idemKeyRef.current.signature !== intentSignature) {
      idemKeyRef.current = null;
      setCanRetrySameKey(false);
    }
  }, [intentSignature]);

  const precondition = useMemo(
    () =>
      validateCheckoutPreconditions({
        storeConfig,
        cart,
        fulfillmentType,
        addressId: selectedAddressId,
        addresses,
        paymentMethod,
        msg,
      }),
    [storeConfig, cart, fulfillmentType, selectedAddressId, addresses, paymentMethod, msg],
  );

  const handleFulfillmentChange = (next: FulfillmentType) => {
    setSubmitError(null);
    setFulfillmentType(next);
  };

  const handleAddressSaved = (newAddr: AddressDto) => {
    setAddresses((prev) => {
      const cleaned = newAddr.isDefault ? prev.map((a) => ({ ...a, isDefault: false })) : prev;
      return [newAddr, ...cleaned];
    });
    setSelectedAddressId(newAddr.id);
    setShowNewAddressForm(false);
    setSubmitError(null);
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || !cart) return;

    const check = validateCheckoutPreconditions({
      storeConfig,
      cart,
      fulfillmentType,
      addressId: selectedAddressId,
      addresses,
      paymentMethod,
      msg,
    });
    if (!check.ok) {
      setSubmitError(check.error);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);

    const idemKey = getOrCreateIdempotencyKey();

    try {
      const result = await submitCheckoutOrderSafely({
        authFetch,
        reviewedCart: cart,
        addresses,
        fulfillmentType,
        addressId: selectedAddressId,
        paymentMethod,
        customerNote,
        idempotencyKey: idemKey,
        msg,
      });

      if (result.status === 'expired_session') {
        router.replace('/login?redirect=%2Fcheckout');
        return;
      }

      if (result.status === 'cart_changed') {
        idemKeyRef.current = null;
        setCanRetrySameKey(false);
        setSubmitError(result.error ?? msg.totalsUpdatedNotice);
        await refreshCart(fulfillmentType);
        return;
      }

      if (result.status === 'error' || !result.order) {
        setCanRetrySameKey(true);
        setSubmitError(result.error ?? msg.submitOrderFailedError);
        if (result.freshCart?.hasBlockingIssues) {
          await refreshCart(fulfillmentType);
        }
        return;
      }

      // Server confirmed transactional creation/replay -> clear idempotency holder & refresh cart
      idemKeyRef.current = null;
      setCanRetrySameKey(false);
      await refreshCart(fulfillmentType);
      router.replace(`/orders/${encodeURIComponent(result.order.id)}?placed=1`);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (isHydrating || !isCustomer || ((cartLoading || loadingAddresses) && !cart)) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-56 animate-pulse rounded-xl bg-slate-200" />
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-8">
            <div className="h-40 animate-pulse rounded-2xl border border-slate-200 bg-white" />
            <div className="h-52 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          </div>
          <div className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white lg:col-span-4" />
        </div>
      </div>
    );
  }

  if (!cart || cart.items.length === 0) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <Package className="mx-auto h-11 w-11 text-brand-700" aria-hidden="true" />
        <h1 className="mt-3 text-xl font-bold text-slate-900">{msg.emptyCartTitle}</h1>
        <p className="mt-1.5 text-xs text-slate-600 sm:text-sm">{msg.emptyCartBody}</p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/products"
            className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-900 px-5 text-xs font-bold text-white hover:bg-brand-800 sm:text-sm"
          >
            {msg.browseProducts}
          </Link>
          <Link
            href="/cart"
            className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:text-sm"
          >
            {msg.backToCart}
          </Link>
        </div>
      </div>
    );
  }

  const { pricing } = cart;
  const savings = computeCartMrpSavings(cart);
  const hasSavings = toDecimal(savings).gt(0);
  const deliveryFeeIsZero = toDecimal(pricing.deliveryFee).isZero();
  const bothFulfillmentsDisabled =
    storeConfig && !storeConfig.deliveryEnabled && !storeConfig.storePickupEnabled;

  return (
    <form onSubmit={handlePlaceOrder} className="space-y-5">
      {/* Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500"
      >
        <Link href="/" className="hover:text-brand-800 hover:underline">
          {storeMsg.breadcrumbHome}
        </Link>
        <span aria-hidden="true">/</span>
        <Link href="/cart" className="hover:text-brand-800 hover:underline">
          {cartMsg.breadcrumbCart}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="font-semibold text-slate-800">{msg.breadcrumbCheckout}</span>
      </nav>

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
            {msg.pageTitle}
          </h1>
          <p className="mt-1 text-xs text-slate-600 sm:text-sm">{msg.pageSubtitle}</p>
        </div>

        <Link
          href="/cart"
          className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{msg.backToCart}</span>
        </Link>
      </div>

      {/* Store Closed / Blocking / Submission Errors */}
      {storeConfig && !storeConfig.isStoreOpen && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-300 bg-rose-50 p-4 text-xs font-semibold text-rose-900 sm:text-sm"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{msg.storeClosedError}</span>
        </div>
      )}

      {cart.hasBlockingIssues && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 sm:text-sm"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span className="font-semibold">{msg.blockingCartError}</span>
          </div>
          <Link
            href="/cart"
            className="inline-flex min-h-[38px] items-center rounded-xl bg-amber-700 px-3.5 text-xs font-bold text-white hover:bg-amber-800"
          >
            {msg.backToCart}
          </Link>
        </div>
      )}

      {submitError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 sm:text-sm"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
            <span className="font-semibold">{submitError}</span>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void refreshCart(fulfillmentType)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-800 hover:bg-rose-100"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{msg.refreshPricingButton}</span>
          </button>
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* Left Steps Column */}
        <div className="space-y-5 lg:col-span-8">
          {/* 1. Fulfillment Method */}
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
            <h2 className="text-base font-bold text-slate-950">{msg.fulfillmentStepTitle}</h2>

            {bothFulfillmentsDisabled ? (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                {msg.noFulfillmentAvailable}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {storeConfig?.deliveryEnabled !== false && (
                  <button
                    type="button"
                    onClick={() => handleFulfillmentChange('HOME_DELIVERY')}
                    className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition ${
                      fulfillmentType === 'HOME_DELIVERY'
                        ? 'border-brand-800 bg-emerald-50/70 ring-1 ring-brand-700/30'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <Truck
                      className={`mt-0.5 h-5 w-5 shrink-0 ${
                        fulfillmentType === 'HOME_DELIVERY' ? 'text-brand-800' : 'text-slate-500'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-bold text-slate-900">
                        {msg.fulfillmentDeliveryTitle}
                      </p>
                      <p className="text-xs text-slate-600">{msg.fulfillmentDeliveryDesc}</p>
                    </div>
                  </button>
                )}

                {storeConfig?.storePickupEnabled !== false && (
                  <button
                    type="button"
                    onClick={() => handleFulfillmentChange('STORE_PICKUP')}
                    className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition ${
                      fulfillmentType === 'STORE_PICKUP'
                        ? 'border-brand-800 bg-emerald-50/70 ring-1 ring-brand-700/30'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <Store
                      className={`mt-0.5 h-5 w-5 shrink-0 ${
                        fulfillmentType === 'STORE_PICKUP' ? 'text-brand-800' : 'text-slate-500'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-bold text-slate-900">
                        {msg.fulfillmentPickupTitle}
                      </p>
                      <p className="text-xs text-slate-600">{msg.fulfillmentPickupDesc}</p>
                    </div>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* 2. Delivery Address OR Store Pickup Counter */}
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-950">
                {fulfillmentType === 'HOME_DELIVERY'
                  ? msg.addressStepTitle
                  : msg.pickupLocationTitle}
              </h2>

              {fulfillmentType === 'HOME_DELIVERY' && !showNewAddressForm && (
                <button
                  type="button"
                  onClick={() => setShowNewAddressForm(true)}
                  className="inline-flex min-h-[36px] items-center rounded-xl border border-brand-700 bg-emerald-50 px-3 text-xs font-bold text-brand-900 hover:bg-emerald-100"
                >
                  {msg.addNewAddressToggle}
                </button>
              )}
            </div>

            {fulfillmentType === 'STORE_PICKUP' ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 text-xs text-slate-700 sm:text-sm">
                <p className="font-bold text-brand-900">
                  {locale === 'ta'
                    ? (storeConfig?.storeNameTa ?? t.brand.name)
                    : (storeConfig?.storeNameEn ?? t.brand.name)}
                </p>
                {storeConfig?.address && <p className="mt-1">{storeConfig.address}</p>}
                {storeConfig?.phone && <p className="mt-0.5 font-medium">{storeConfig.phone}</p>}
                <p className="mt-2 text-xs text-brand-800">{msg.pickupInstructions}</p>
              </div>
            ) : (
              <div className="space-y-3">
                {addressError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    {addressError}
                  </div>
                )}

                {addresses.length === 0 ? (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-900">
                    {msg.noAddressesNotice}
                  </p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {addresses.map((addr) => {
                      const selected = addr.id === selectedAddressId;
                      return (
                        <label
                          key={addr.id}
                          className={`flex cursor-pointer items-start gap-2.5 rounded-2xl border p-3.5 transition ${
                            selected
                              ? 'border-brand-800 bg-emerald-50/60 ring-1 ring-brand-700/30'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <input
                            type="radio"
                            name="deliveryAddress"
                            value={addr.id}
                            checked={selected}
                            onChange={() => {
                              setSelectedAddressId(addr.id);
                              setSubmitError(null);
                            }}
                            className="mt-1 h-4 w-4 text-brand-800"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-900 sm:text-sm">
                                <MapPin className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" />
                                {addr.label}
                              </span>
                              {addr.isDefault && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-brand-900">
                                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                  {addrMsg.defaultBadge}
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-semibold text-slate-800">
                              {addr.recipientName} • {addr.phone}
                            </p>
                            <p className="text-xs leading-relaxed text-slate-600">
                              {addr.line1}
                              {addr.line2 ? `, ${addr.line2}` : ''}
                              {addr.landmark ? ` (${addr.landmark})` : ''}, {addr.city},{' '}
                              {addr.state} - {addr.postalCode}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}

                {showNewAddressForm && (
                  <CheckoutInlineAddressForm
                    authFetch={authFetch}
                    addressMsg={addrMsg}
                    checkoutMsg={msg}
                    defaultMakeDefault={addresses.length === 0}
                    onSaved={handleAddressSaved}
                    onCancel={addresses.length > 0 ? () => setShowNewAddressForm(false) : undefined}
                  />
                )}
              </div>
            )}
          </section>

          {/* 3. Payment Method (Strictly Manual COD / PAY_AT_STORE — no fake Razorpay) */}
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
            <h2 className="text-base font-bold text-slate-950">{msg.paymentStepTitle}</h2>

            <div className="space-y-2.5">
              {fulfillmentType === 'HOME_DELIVERY' ? (
                <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-brand-800 bg-emerald-50/60 p-3.5">
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="COD"
                    checked={paymentMethod === 'COD'}
                    onChange={() => setPaymentMethod('COD')}
                    className="mt-1 h-4 w-4 text-brand-800"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <p className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <Banknote className="h-4 w-4 text-brand-700" aria-hidden="true" />
                      <span>{msg.codTitle}</span>
                    </p>
                    <p className="text-xs text-slate-600">{msg.codDesc}</p>
                  </div>
                </label>
              ) : (
                <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-brand-800 bg-emerald-50/60 p-3.5">
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="PAY_AT_STORE"
                    checked={paymentMethod === 'PAY_AT_STORE'}
                    onChange={() => setPaymentMethod('PAY_AT_STORE')}
                    className="mt-1 h-4 w-4 text-brand-800"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <p className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <Store className="h-4 w-4 text-brand-700" aria-hidden="true" />
                      <span>{msg.payAtStoreTitle}</span>
                    </p>
                    <p className="text-xs text-slate-600">{msg.payAtStoreDesc}</p>
                  </div>
                </label>
              )}

              <p className="text-xs text-slate-600">{msg.paymentPendingNotice}</p>
              <p className="text-[11px] text-slate-500">{msg.onlinePaymentsPausedNote}</p>
            </div>

            <div className="space-y-1 pt-2">
              <label htmlFor="co-note" className="block text-xs font-semibold text-slate-700">
                {msg.noteLabel}
              </label>
              <textarea
                id="co-note"
                rows={2}
                maxLength={500}
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
                placeholder={msg.notePlaceholder}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-700"
              />
            </div>
          </section>

          {/* 4. Review Items */}
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
            <h2 className="text-base font-bold text-slate-950">
              {formatStorefrontTemplate(msg.reviewItemsTitle, { count: cart.items.length })}
            </h2>

            <div className="divide-y divide-slate-100">
              {cart.items.map((item) => {
                const titles = formatProductTitles(item.product, locale);
                const img = getPrimaryProductImage(item.product);
                const imgSrc = img.thumbnailUrl ?? img.url;
                const qtyDisplay = formatProductQuantity(
                  item.quantity,
                  item.product.allowDecimalQty,
                );
                const isIssue = item.availabilityStatus !== 'AVAILABLE';

                return (
                  <div
                    key={item.productId}
                    className={`flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0 ${
                      isIssue ? 'rounded-xl bg-rose-50/70 px-2' : ''
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-100 bg-slate-100">
                        {imgSrc ? (
                          <Image
                            src={imgSrc}
                            alt={img.alt ?? titles.primary}
                            fill
                            unoptimized
                            sizes="56px"
                            className="object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-brand-700/60">
                            <Package className="h-6 w-6" aria-hidden="true" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-bold text-slate-900">{titles.primary}</p>
                        <p className="text-xs text-slate-500 tabular-nums-inr">
                          {qtyDisplay} {item.product.unitLabel} ×{' '}
                          {formatINR(item.product.sellingPrice)}
                        </p>
                        {isIssue && (
                          <p className="text-xs font-bold text-rose-700">
                            {item.availabilityStatus === 'OUT_OF_STOCK'
                              ? cartMsg.statusOutOfStock
                              : formatStorefrontTemplate(cartMsg.statusExceedsStock, {
                                  available: formatProductQuantity(
                                    item.availableStockQty,
                                    item.product.allowDecimalQty,
                                  ),
                                  unit: item.product.unitLabel,
                                })}
                          </p>
                        )}
                      </div>
                    </div>

                    <p className="shrink-0 text-sm font-bold text-slate-950 tabular-nums-inr">
                      {formatINR(item.linePricing.lineTotal)}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right Summary & Place Order Column */}
        <aside className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 lg:sticky lg:top-24 lg:col-span-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-950 sm:text-lg">{msg.summaryHeading}</h2>
            <ShieldCheck className="h-5 w-5 text-brand-700" aria-hidden="true" />
          </div>

          <dl className="space-y-2.5 text-sm">
            {hasSavings && (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800">
                <dt>{cartMsg.mrpSavingsLabel}</dt>
                <dd className="tabular-nums-inr">{formatINR(savings)}</dd>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 text-slate-700">
              <dt>{cartMsg.taxableSubtotal}</dt>
              <dd className="font-semibold text-slate-900 tabular-nums-inr">
                {formatINR(pricing.subtotal)}
              </dd>
            </div>

            <div className="space-y-0.5">
              <div className="flex items-center justify-between gap-2 text-slate-700">
                <dt>{cartMsg.gstLabel}</dt>
                <dd className="font-semibold text-slate-900 tabular-nums-inr">
                  {formatINR(pricing.taxAmount)}
                </dd>
              </div>
              {toDecimal(pricing.taxAmount).gt(0) && (
                <p className="text-[11px] text-slate-500 tabular-nums-inr">
                  {formatStorefrontTemplate(cartMsg.gstSplitLabel, {
                    cgst: formatINR(pricing.cgstAmount),
                    sgst: formatINR(pricing.sgstAmount),
                  })}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-slate-800">
              <dt className="font-semibold">{cartMsg.itemsTotalLabel}</dt>
              <dd className="font-bold text-slate-950 tabular-nums-inr">
                {formatINR(pricing.itemsTotal)}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-2 text-slate-700">
              <dt>{cartMsg.deliveryFeeLabel}</dt>
              <dd
                className={`font-semibold tabular-nums-inr ${
                  deliveryFeeIsZero ? 'text-emerald-700' : 'text-slate-900'
                }`}
              >
                {deliveryFeeIsZero ? cartMsg.freeLabel : formatINR(pricing.deliveryFee)}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-3 text-base font-extrabold text-slate-950">
              <dt>{cartMsg.estimatedTotalLabel}</dt>
              <dd className="text-lg text-brand-900 tabular-nums-inr">
                {formatINR(pricing.totalAmount)}
              </dd>
            </div>
          </dl>

          <button
            type="submit"
            disabled={submitting || !precondition.ok}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-brand-900 px-4 text-sm font-bold text-white shadow-xs transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>
              {submitting
                ? msg.placingOrder
                : canRetrySameKey
                  ? msg.retryPlaceOrder
                  : formatStorefrontTemplate(msg.placeOrderButton, {
                      amount: formatINR(pricing.totalAmount),
                    })}
            </span>
          </button>

          {!precondition.ok && (
            <p className="text-xs font-medium text-rose-700">{precondition.error}</p>
          )}
        </aside>
      </div>
    </form>
  );
}
