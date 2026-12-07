'use client';

import Link from 'next/link';
import {
  formatINR,
  toDecimal,
  type CartDto,
  type FulfillmentType,
  type StorePublicConfigDto,
} from '@grand-market/shared';
import { ArrowRight, CheckCircle2, Info, Store, Truck, UserPlus } from 'lucide-react';
import { computeCartMrpSavings, getDeliveryThresholdProgress } from '@/lib/cart-helpers';
import { formatStorefrontTemplate } from '@/lib/storefront-helpers';
import type { CartMessages } from './CartItemRow';

export interface CartSummaryCardProps {
  cart: CartDto;
  storeConfig: StorePublicConfigDto | null;
  fulfillmentType: FulfillmentType;
  onChangeFulfillment: (next: FulfillmentType) => void;
  isCustomer: boolean;
  cartMsg: CartMessages;
}

export function CartSummaryCard({
  cart,
  storeConfig,
  fulfillmentType,
  onChangeFulfillment,
  isCustomer,
  cartMsg,
}: CartSummaryCardProps) {
  const { pricing } = cart;
  const savings = computeCartMrpSavings(cart);
  const hasSavings = toDecimal(savings).gt(0);
  const deliveryProgress = getDeliveryThresholdProgress(pricing, storeConfig, fulfillmentType);

  const showFulfillmentSelector =
    Boolean(storeConfig?.deliveryEnabled) && Boolean(storeConfig?.storePickupEnabled);

  const deliveryFeeIsZero = toDecimal(pricing.deliveryFee).isZero();

  return (
    <aside className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 lg:sticky lg:top-24">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <h2 className="text-base font-bold text-slate-950 sm:text-lg">{cartMsg.summaryHeading}</h2>
        <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 tabular-nums-inr">
          {formatStorefrontTemplate(cartMsg.itemsHeading, { count: cart.items.length })}
        </span>
      </div>

      {storeConfig && !storeConfig.isStoreOpen && (
        <div
          role="status"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-800"
        >
          {cartMsg.storeClosedWarning}
        </div>
      )}

      {storeConfig && !storeConfig.deliveryEnabled && storeConfig.storePickupEnabled && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          {cartMsg.deliveryPausedNotice}
        </div>
      )}

      {showFulfillmentSelector && (
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
            {cartMsg.fulfillmentHeading}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onChangeFulfillment('HOME_DELIVERY')}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition ${
                fulfillmentType === 'HOME_DELIVERY'
                  ? 'border-brand-800 bg-emerald-50 text-brand-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{cartMsg.fulfillmentDelivery}</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeFulfillment('STORE_PICKUP')}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition ${
                fulfillmentType === 'STORE_PICKUP'
                  ? 'border-brand-800 bg-emerald-50 text-brand-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Store className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{cartMsg.fulfillmentPickup}</span>
            </button>
          </div>
        </div>
      )}

      {/* Free Delivery Threshold Indicator — strictly rendered when supported by StoreSetting */}
      {deliveryProgress && (
        <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-brand-900">
            {deliveryProgress.unlocked ? (
              <>
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                <span>{cartMsg.freeThresholdUnlocked}</span>
              </>
            ) : (
              <>
                <Truck className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
                <span>
                  {formatStorefrontTemplate(cartMsg.freeThresholdAddMore, {
                    amount: formatINR(deliveryProgress.remaining),
                  })}
                </span>
              </>
            )}
          </div>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={deliveryProgress.percent}
            aria-label={cartMsg.deliveryFeeLabel}
            className="h-2 w-full overflow-hidden rounded-full bg-emerald-200/80"
          >
            <div
              className="h-full rounded-full bg-brand-700 transition-all duration-300"
              style={{ width: `${deliveryProgress.percent}%` }}
            />
          </div>
        </div>
      )}

      {fulfillmentType === 'STORE_PICKUP' && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs font-semibold text-brand-900">
          <Store className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
          <span>{cartMsg.pickupNoDeliveryFee}</span>
        </div>
      )}

      {fulfillmentType === 'HOME_DELIVERY' &&
        storeConfig?.deliveryEnabled &&
        toDecimal(storeConfig.defaultDeliveryFee).isZero() && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs font-semibold text-brand-900">
            <Truck className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
            <span>{cartMsg.freeDeliveryAlwaysLabel}</span>
          </div>
        )}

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

      <div className="space-y-2.5 pt-2">
        {!isCustomer ? (
          <>
            <Link
              href="/login?redirect=%2Fcart"
              className="flex min-h-[46px] w-full items-center justify-center rounded-xl bg-brand-900 px-4 text-sm font-bold text-white shadow-xs transition hover:bg-brand-800"
            >
              {cartMsg.guestSignInCta}
            </Link>
            <Link
              href="/register?redirect=%2Fcart"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-brand-800 bg-white px-4 text-xs font-bold text-brand-900 transition hover:bg-emerald-50 sm:text-sm"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{cartMsg.guestRegisterCta}</span>
            </Link>
            <p className="text-[11px] leading-relaxed text-slate-500">
              {cartMsg.guestCheckoutHint}
            </p>
          </>
        ) : cart.hasBlockingIssues ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
            <p className="flex items-start gap-2 font-semibold">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>{cartMsg.customerBlockedNote}</span>
            </p>
          </div>
        ) : (
          <Link
            href="/checkout"
            aria-disabled={storeConfig?.isStoreOpen === false ? 'true' : undefined}
            className={`flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold shadow-xs transition ${
              storeConfig?.isStoreOpen === false
                ? 'pointer-events-none bg-slate-300 text-slate-600'
                : 'bg-brand-900 text-white hover:bg-brand-800'
            }`}
          >
            <span>{cartMsg.proceedToCheckout}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}

        <Link
          href="/products"
          className="flex min-h-[42px] w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          {cartMsg.continueShopping}
        </Link>

        <p className="text-[11px] text-slate-500">{cartMsg.stockZeroNote}</p>
      </div>
    </aside>
  );
}
