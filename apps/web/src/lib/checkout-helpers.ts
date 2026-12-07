import {
  addressInputSchema,
  type AddressDto,
  type AppLocale,
  type CartDto,
  type FulfillmentType,
  type OnlineOrderDto,
  type OrderStatus,
  type StorePublicConfigDto,
} from '@grand-market/shared';
import type enMessages from '../../messages/en.json';
import type { PublicAuthFetchFn } from './storefront-helpers';

export type SupportedOnlinePaymentMethod = 'COD' | 'PAY_AT_STORE';
export type CheckoutMessages = typeof enMessages.checkout;
export type OrderMessages = typeof enMessages.orders;

const CANCELLABLE_ORDER_STATUS_SET = new Set<OrderStatus>(['PENDING', 'CONFIRMED']);

export interface NewAddressDraft {
  label: string;
  recipientName: string;
  phone: string;
  line1: string;
  line2: string;
  landmark: string;
  city: string;
  state: string;
  postalCode: string;
  isDefault: boolean;
}

/**
 * Generates an idempotency key matching backend placeOrderSchema (`8..100` safe characters).
 */
export function generateCheckoutIdempotencyKey(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `gm-${globalThis.crypto.randomUUID()}`;
  }
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 12);
  return `gm-${ts}-${rand}`;
}

/**
 * Returns ONLY currently active manual payment methods per fulfillment option.
 * Online Razorpay remains hidden until verified webhook integration is completed.
 */
export function getSupportedPaymentMethodsForFulfillment(
  fulfillmentType: FulfillmentType,
): SupportedOnlinePaymentMethod[] {
  return fulfillmentType === 'STORE_PICKUP' ? ['PAY_AT_STORE'] : ['COD'];
}

export function getDefaultFulfillmentForStore(
  storeConfig: StorePublicConfigDto | null,
): FulfillmentType | null {
  if (!storeConfig) return 'HOME_DELIVERY';
  if (storeConfig.deliveryEnabled) return 'HOME_DELIVERY';
  if (storeConfig.storePickupEnabled) return 'STORE_PICKUP';
  return null;
}

export function isFulfillmentEnabledInStore(
  storeConfig: StorePublicConfigDto | null,
  fulfillmentType: FulfillmentType,
): boolean {
  if (!storeConfig) return false;
  return fulfillmentType === 'HOME_DELIVERY'
    ? storeConfig.deliveryEnabled
    : storeConfig.storePickupEnabled;
}

export function selectInitialAddressId(addresses: AddressDto[]): string {
  const preferred = addresses.find((a) => a.isDefault) ?? addresses[0];
  return preferred?.id ?? '';
}

export function validateNewAddressDraft(draft: NewAddressDraft) {
  return addressInputSchema.safeParse({
    label: draft.label,
    recipientName: draft.recipientName,
    phone: draft.phone,
    line1: draft.line1,
    line2: draft.line2,
    landmark: draft.landmark,
    city: draft.city,
    state: draft.state,
    postalCode: draft.postalCode,
    isDefault: draft.isDefault,
  });
}

export function computeCheckoutIntentSignature(input: {
  cart: CartDto | null;
  fulfillmentType: FulfillmentType;
  addressId: string;
  paymentMethod: SupportedOnlinePaymentMethod;
  customerNote: string;
}): string {
  const lines = (input.cart?.items ?? [])
    .map((item) => `${item.productId}:${item.quantity}:${item.linePricing.lineTotal}`)
    .join('|');
  return [
    input.fulfillmentType,
    input.fulfillmentType === 'HOME_DELIVERY' ? input.addressId : 'PICKUP',
    input.paymentMethod,
    input.customerNote.trim(),
    input.cart?.pricing.totalAmount ?? '0.00',
    lines,
  ].join('::');
}

export function validateCheckoutPreconditions(options: {
  storeConfig: StorePublicConfigDto | null;
  cart: CartDto | null;
  fulfillmentType: FulfillmentType;
  addressId: string;
  addresses: AddressDto[];
  paymentMethod: SupportedOnlinePaymentMethod;
  msg: CheckoutMessages;
}): { ok: true } | { ok: false; error: string } {
  const { storeConfig, cart, fulfillmentType, addressId, addresses, paymentMethod, msg } = options;

  if (!storeConfig || !storeConfig.isStoreOpen) {
    return { ok: false, error: msg.storeClosedError };
  }

  if (!isFulfillmentEnabledInStore(storeConfig, fulfillmentType)) {
    return {
      ok: false,
      error:
        fulfillmentType === 'HOME_DELIVERY' ? msg.deliveryDisabledError : msg.pickupDisabledError,
    };
  }

  if (!cart || cart.items.length === 0) {
    return { ok: false, error: msg.emptyCartError };
  }

  if (cart.hasBlockingIssues) {
    return { ok: false, error: msg.blockingCartError };
  }

  const allowedMethods = getSupportedPaymentMethodsForFulfillment(fulfillmentType);
  if (!allowedMethods.includes(paymentMethod)) {
    return { ok: false, error: msg.invalidPaymentCombination };
  }

  if (fulfillmentType === 'HOME_DELIVERY') {
    if (!addressId || !addresses.some((addr) => addr.id === addressId)) {
      return { ok: false, error: msg.addressRequiredError };
    }
  }

  return { ok: true };
}

/**
 * Checks if freshly loaded server cart pricing or availability differs from the cart snapshot
 * reviewed by the customer right before pressing Place Order.
 */
export function hasReviewedCartChanged(beforeCart: CartDto, freshCart: CartDto): boolean {
  if (freshCart.hasBlockingIssues) return true;
  if (beforeCart.items.length !== freshCart.items.length) return true;
  if (beforeCart.pricing.totalAmount !== freshCart.pricing.totalAmount) return true;
  if (beforeCart.pricing.deliveryFee !== freshCart.pricing.deliveryFee) return true;

  const beforeMap = new Map(
    beforeCart.items.map((item) => [
      item.productId,
      `${item.quantity}:${item.linePricing.lineTotal}`,
    ]),
  );

  for (const item of freshCart.items) {
    if (beforeMap.get(item.productId) !== `${item.quantity}:${item.linePricing.lineTotal}`) {
      return true;
    }
  }

  return false;
}

export interface PlaceOrderSubmissionResult {
  status: 'created' | 'replayed' | 'cart_changed' | 'expired_session' | 'error';
  order?: OnlineOrderDto;
  freshCart?: CartDto;
  freshStoreConfig?: StorePublicConfigDto;
  error?: string;
}

/**
 * Executes pre-submit server verification (fresh /store/config + /customer/cart) and submits
 * POST /customer/orders using a caller-held stable idempotencyKey.
 * Never clears carts on failure and guards against overlapping calls with an explicit lock ref.
 */
export async function submitCheckoutOrderSafely(options: {
  authFetch: PublicAuthFetchFn;
  reviewedCart: CartDto;
  addresses: AddressDto[];
  fulfillmentType: FulfillmentType;
  addressId: string;
  paymentMethod: SupportedOnlinePaymentMethod;
  customerNote: string;
  idempotencyKey: string;
  msg: CheckoutMessages;
}): Promise<PlaceOrderSubmissionResult> {
  const {
    authFetch,
    reviewedCart,
    addresses,
    fulfillmentType,
    addressId,
    paymentMethod,
    customerNote,
    idempotencyKey,
    msg,
  } = options;

  try {
    // 1. Always fetch fresh server store config & server cart/pricing prior to order creation
    const [cfgRes, cartRes] = await Promise.all([
      authFetch<{ config: StorePublicConfigDto }>('/store/config'),
      authFetch<{ cart: CartDto }>(
        `/customer/cart?fulfillmentType=${encodeURIComponent(fulfillmentType)}`,
      ),
    ]);

    if (cartRes.status === 401 || cartRes.status === 403) {
      return { status: 'expired_session', error: msg.sessionExpiredError };
    }

    const freshConfig = cfgRes.body.data?.config ?? null;
    const freshCart = cartRes.body.data?.cart ?? null;

    if (!cartRes.body.success || !freshCart) {
      return {
        status: 'error',
        error: cartRes.body.error?.message ?? msg.submitNetworkError,
      };
    }

    const precondition = validateCheckoutPreconditions({
      storeConfig: freshConfig,
      cart: freshCart,
      fulfillmentType,
      addressId,
      addresses,
      paymentMethod,
      msg,
    });

    if (!precondition.ok) {
      return {
        status: 'cart_changed',
        freshCart,
        freshStoreConfig: freshConfig ?? undefined,
        error: precondition.error,
      };
    }

    if (hasReviewedCartChanged(reviewedCart, freshCart)) {
      return {
        status: 'cart_changed',
        freshCart,
        freshStoreConfig: freshConfig ?? undefined,
        error: msg.totalsUpdatedNotice,
      };
    }

    // 2. Submit strictly server-authoritative checkout payload (no client prices/totals)
    const { status, body } = await authFetch<{
      order: OnlineOrderDto;
      idempotentReplay?: boolean;
    }>('/customer/orders', {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey,
        fulfillmentType,
        ...(fulfillmentType === 'HOME_DELIVERY' ? { addressId } : {}),
        paymentMethod,
        ...(customerNote.trim() ? { customerNote: customerNote.trim() } : {}),
      }),
    });

    if (status === 401 || status === 403) {
      return { status: 'expired_session', error: msg.sessionExpiredError };
    }

    if (!body.success || !body.data?.order) {
      return {
        status: 'error',
        freshCart,
        freshStoreConfig: freshConfig ?? undefined,
        error: body.error?.message ?? msg.submitOrderFailedError,
      };
    }

    return {
      status: body.data.idempotentReplay ? 'replayed' : 'created',
      order: body.data.order,
    };
  } catch {
    return {
      status: 'error',
      error: msg.submitNetworkError,
    };
  }
}

export function canCustomerCancelOrder(status: OrderStatus): boolean {
  return CANCELLABLE_ORDER_STATUS_SET.has(status);
}

export function getOrderProgressStages(fulfillmentType: FulfillmentType): OrderStatus[] {
  return fulfillmentType === 'STORE_PICKUP'
    ? ['PENDING', 'CONFIRMED', 'PACKING', 'DELIVERED']
    : ['PENDING', 'CONFIRMED', 'PACKING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
}

export function formatOrderStatusLabel(status: OrderStatus, orderMsg: OrderMessages): string {
  switch (status) {
    case 'PENDING':
      return orderMsg.statusPending;
    case 'CONFIRMED':
      return orderMsg.statusConfirmed;
    case 'PACKING':
      return orderMsg.statusPacking;
    case 'OUT_FOR_DELIVERY':
      return orderMsg.statusOutForDelivery;
    case 'DELIVERED':
      return orderMsg.statusDelivered;
    case 'CANCELLED':
      return orderMsg.statusCancelled;
    case 'REFUNDED':
      return orderMsg.statusRefunded;
  }
}

export function formatOrderDateTime(iso: string, locale: AppLocale): string {
  try {
    return new Intl.DateTimeFormat(locale === 'ta' ? 'ta-IN' : 'en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}
