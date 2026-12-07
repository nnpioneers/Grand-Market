import {
  calculateOrderSummary,
  formatProductQuantity,
  toDecimal,
  toMoneyString,
  toQtyString,
  validateProductQuantity,
  type CartDto,
  type CartItemAvailabilityStatus,
  type CartItemDto,
  type CartPricingSummaryDto,
  type FulfillmentType,
  type PublicProductDto,
  type StorePublicConfigDto,
} from '@grand-market/shared';
import {
  GUEST_CART_STORAGE_KEY,
  readGuestCart,
  validateCustomerQuantity,
  writeGuestCart,
  type GuestCartEntry,
  type PublicAuthFetchFn,
  type StorefrontMessages,
} from './storefront-helpers';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POSITIVE_QTY_REGEX = /^\d+(\.\d{1,3})?$/;

export const CART_UPDATED_EVENT = 'gm:cart-updated';

export interface GuestCartMergeAdjustment {
  productId: string;
  action: 'SKIPPED' | 'CLAMPED';
  reason: 'NOT_FOUND' | 'UNAVAILABLE' | 'OUT_OF_STOCK' | 'INVALID_QUANTITY' | 'INSUFFICIENT_STOCK';
  requestedQty: string;
  appliedQty: string;
}

export interface GuestCartMergeResult {
  cart: CartDto;
  mergedCount: number;
  adjustments: GuestCartMergeAdjustment[];
}

export interface UnavailableGuestCartItem {
  productId: string;
  quantity: string;
}

export interface HydratedGuestCartResult {
  cart: CartDto;
  unavailableItems: UnavailableGuestCartItem[];
}

export interface DeliveryThresholdProgress {
  threshold: string;
  itemsTotal: string;
  remaining: string;
  unlocked: boolean;
  percent: number;
}

/**
 * Reads guest cart entries safely from localStorage (no PII or client prices stored)
 * and deduplicates duplicate product IDs using the highest valid positive quantity.
 */
export function readSanitizedGuestCart(storage?: Pick<Storage, 'getItem'>): GuestCartEntry[] {
  const raw = readGuestCart(storage);
  const byProductId = new Map<string, string>();

  for (const entry of raw) {
    const productId = entry.productId.trim();
    const qtyRaw = entry.quantity.trim();
    if (!UUID_REGEX.test(productId) || !POSITIVE_QTY_REGEX.test(qtyRaw)) {
      continue;
    }
    try {
      const qtyDec = toDecimal(qtyRaw);
      if (!qtyDec.isFinite() || qtyDec.lte(0)) {
        continue;
      }
      const existing = byProductId.get(productId);
      if (!existing || qtyDec.gt(toDecimal(existing))) {
        byProductId.set(productId, toQtyString(qtyDec));
      }
    } catch {
      continue;
    }
  }

  return Array.from(byProductId.entries()).map(([productId, quantity]) => ({
    productId,
    quantity,
  }));
}

export function setGuestCartItemQuantity(
  product: Pick<
    PublicProductDto,
    'id' | 'allowDecimalQty' | 'minOrderQty' | 'qtyStep' | 'stockQty' | 'inStock' | 'unitLabel'
  >,
  rawQuantity: string,
  msg: StorefrontMessages,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): { ok: true; normalizedQty: string; displayQty: string } | { ok: false; error: string } {
  const check = validateCustomerQuantity(rawQuantity, product, msg);
  if (!check.valid) {
    return { ok: false, error: check.error };
  }

  const current = readSanitizedGuestCart(storage);
  const exists = current.some((entry) => entry.productId === product.id);
  const next = exists
    ? current.map((entry) =>
        entry.productId === product.id ? { ...entry, quantity: check.normalizedQty } : entry,
      )
    : [...current, { productId: product.id, quantity: check.normalizedQty }];

  writeGuestCart(next, storage);
  return {
    ok: true,
    normalizedQty: check.normalizedQty,
    displayQty: check.displayQty,
  };
}

export function removeGuestCartItem(
  productId: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): GuestCartEntry[] {
  const current = readSanitizedGuestCart(storage);
  const next = current.filter((entry) => entry.productId !== productId);
  writeGuestCart(next, storage);
  return next;
}

export function clearGuestCart(storage?: Pick<Storage, 'setItem'>): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!store) return;
  writeGuestCart([], store);
}

/**
 * Computes the highest valid stepped quantity <= available stock for quick correction
 * when stock drops below a previously saved cart quantity.
 */
export function findMaxValidStockQuantity(
  product: Pick<PublicProductDto, 'allowDecimalQty' | 'minOrderQty' | 'qtyStep' | 'stockQty'>,
): { normalizedQty: string; displayQty: string } | null {
  const available = toDecimal(product.stockQty);
  const minQty = toDecimal(product.minOrderQty);
  const step = toDecimal(product.qtyStep);

  if (!available.isFinite() || available.lt(minQty)) {
    return null;
  }

  let candidate: ReturnType<typeof toDecimal>;
  if (!product.allowDecimalQty) {
    const floored = available.floor();
    if (step.gt(0)) {
      const steps = floored.minus(minQty).dividedBy(step).floor();
      candidate = minQty.plus(steps.times(step));
    } else {
      candidate = floored;
    }
  } else if (step.gt(0)) {
    const steps = available.minus(minQty).dividedBy(step).floor();
    candidate = minQty.plus(steps.times(step));
  } else {
    candidate = available;
  }

  if (candidate.lt(minQty) || candidate.gt(available)) {
    return null;
  }

  const check = validateProductQuantity({
    quantity: candidate,
    allowDecimalQty: product.allowDecimalQty,
    minOrderQty: minQty,
    qtyStep: step,
    enforceStep: true,
  });

  if (!check.valid || !check.normalizedQty) {
    return null;
  }

  return {
    normalizedQty: check.normalizedQty,
    displayQty: formatProductQuantity(check.normalizedQty, product.allowDecimalQty),
  };
}

/**
 * Builds a deterministic CartDto for anonymous guest carts by pairing sanitized local
 * productId/quantity entries with live public catalog & StoreSetting responses and
 * delegating tax + delivery fee computation to @grand-market/shared's calculateOrderSummary.
 */
export function buildGuestCartDto(
  entries: GuestCartEntry[],
  products: PublicProductDto[],
  storeConfig: StorePublicConfigDto | null,
  fulfillmentType: FulfillmentType = 'HOME_DELIVERY',
): HydratedGuestCartResult {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const availablePairs: Array<{ entry: GuestCartEntry; product: PublicProductDto }> = [];
  const unavailableItems: UnavailableGuestCartItem[] = [];

  for (const entry of entries) {
    const prod = productMap.get(entry.productId);
    if (!prod) {
      unavailableItems.push({ productId: entry.productId, quantity: entry.quantity });
      continue;
    }
    availablePairs.push({ entry, product: prod });
  }

  const effectiveDeliveryFee = storeConfig?.defaultDeliveryFee ?? '0.00';
  const effectiveThreshold = storeConfig?.freeDeliveryThreshold ?? '0.00';

  const { lineBreakdowns, summary } = calculateOrderSummary({
    lines: availablePairs.map(({ entry, product }) => ({
      unitPrice: product.sellingPrice,
      quantity: entry.quantity,
      gstRatePercent: product.gstRatePercent,
      isTaxInclusive: product.isTaxInclusive,
    })),
    fulfillmentType,
    defaultDeliveryFee: effectiveDeliveryFee,
    freeDeliveryThreshold: effectiveThreshold,
  });

  const items: CartItemDto[] = availablePairs.map(({ entry, product }, idx) => {
    const qtyDec = toDecimal(entry.quantity);
    const stockDec = toDecimal(product.stockQty);

    let availabilityStatus: CartItemAvailabilityStatus = 'AVAILABLE';
    if (!product.inStock || stockDec.lte(0)) {
      availabilityStatus = 'OUT_OF_STOCK';
    } else if (qtyDec.gt(stockDec)) {
      availabilityStatus = 'EXCEEDS_STOCK';
    } else {
      const qtyCheck = validateProductQuantity({
        quantity: qtyDec,
        allowDecimalQty: product.allowDecimalQty,
        minOrderQty: product.minOrderQty,
        qtyStep: product.qtyStep,
        enforceStep: true,
      });
      if (!qtyCheck.valid) {
        availabilityStatus = 'UNAVAILABLE';
      }
    }

    return {
      id: `guest-${product.id}`,
      productId: product.id,
      quantity: toQtyString(qtyDec),
      product,
      linePricing: lineBreakdowns[idx]!,
      availabilityStatus,
      availableStockQty: toQtyString(stockDec),
    };
  });

  const hasBlockingIssues =
    unavailableItems.length > 0 || items.some((i) => i.availabilityStatus !== 'AVAILABLE');

  return {
    cart: {
      id: null,
      items,
      hasBlockingIssues,
      pricing: summary,
    },
    unavailableItems,
  };
}

/**
 * Computes exact total MRP discount savings across cart line items without floating-point drift.
 */
export function computeCartMrpSavings(cart: CartDto | null): string {
  if (!cart || cart.items.length === 0) {
    return '0.00';
  }

  let totalSavings = toDecimal(0);
  for (const item of cart.items) {
    try {
      const mrp = toDecimal(item.product.mrp);
      const sell = toDecimal(item.product.sellingPrice);
      if (mrp.gt(sell)) {
        totalSavings = totalSavings.plus(mrp.minus(sell).times(toDecimal(item.quantity)));
      }
    } catch {
      continue;
    }
  }

  return toMoneyString(totalSavings);
}

/**
 * Returns free-delivery threshold progress ONLY when delivery is enabled,
 * a positive default delivery fee exists, and a positive threshold is configured.
 */
export function getDeliveryThresholdProgress(
  pricing: CartPricingSummaryDto,
  storeConfig: StorePublicConfigDto | null,
  fulfillmentType: FulfillmentType,
): DeliveryThresholdProgress | null {
  if (fulfillmentType !== 'HOME_DELIVERY' || !storeConfig || !storeConfig.deliveryEnabled) {
    return null;
  }

  const fee = toDecimal(storeConfig.defaultDeliveryFee);
  const threshold = toDecimal(storeConfig.freeDeliveryThreshold);
  if (fee.lte(0) || threshold.lte(0)) {
    return null;
  }

  const itemsTotal = toDecimal(pricing.itemsTotal);
  const remaining = toDecimal(pricing.amountToFreeDelivery);
  const unlocked = Boolean(pricing.isFreeDeliveryUnlocked) || itemsTotal.gte(threshold);

  const rawPct = unlocked
    ? 100
    : Math.max(0, Math.min(99, Math.round(itemsTotal.dividedBy(threshold).times(100).toNumber())));

  return {
    threshold: toMoneyString(threshold),
    itemsTotal: toMoneyString(itemsTotal),
    remaining: toMoneyString(remaining),
    unlocked,
    percent: rawPct,
  };
}

export type MergeGuestCartOutcome =
  | { status: 'skipped_empty' | 'deduplicated' }
  | { status: 'merged'; data: GuestCartMergeResult }
  | { status: 'error'; expiredSession: boolean; message: string };

/**
 * Single-flight coordinator preventing repeated or concurrent guest-cart merge calls
 * for identical guest cart snapshots during React StrictMode double-mounts or auth state changes.
 * Guest cart entries in storage are cleared ONLY when the server acknowledges 200 success.
 */
export function createSingleFlightCartMerger() {
  let inFlightKey: string | null = null;
  let inFlightPromise: Promise<MergeGuestCartOutcome> | null = null;
  let completedKey: string | null = null;

  return {
    reset() {
      inFlightKey = null;
      inFlightPromise = null;
      completedKey = null;
    },
    async merge(options: {
      userId: string;
      authFetch: PublicAuthFetchFn;
      storage?: Pick<Storage, 'getItem' | 'setItem'>;
    }): Promise<MergeGuestCartOutcome> {
      const guestItems = readSanitizedGuestCart(options.storage);
      if (guestItems.length === 0) {
        return { status: 'skipped_empty' };
      }

      const canonicalItems = [...guestItems].sort((a, b) => a.productId.localeCompare(b.productId));
      const signature = `${options.userId}:${JSON.stringify(canonicalItems)}`;

      if (completedKey === signature) {
        return { status: 'deduplicated' };
      }

      if (inFlightPromise && inFlightKey === signature) {
        return inFlightPromise;
      }

      const promise = (async (): Promise<MergeGuestCartOutcome> => {
        try {
          const { status, body } = await options.authFetch<GuestCartMergeResult>(
            '/customer/cart/merge',
            {
              method: 'POST',
              body: JSON.stringify({ items: canonicalItems }),
            },
          );

          if (status === 200 && body.success && body.data) {
            completedKey = signature;
            clearGuestCart(options.storage);
            return { status: 'merged', data: body.data };
          }

          return {
            status: 'error',
            expiredSession: status === 401,
            message: body.error?.message ?? 'Failed to sync guest cart with your account.',
          };
        } catch {
          return {
            status: 'error',
            expiredSession: false,
            message: 'Network error while syncing your saved cart items.',
          };
        } finally {
          if (inFlightKey === signature) {
            inFlightKey = null;
            inFlightPromise = null;
          }
        }
      })();

      inFlightKey = signature;
      inFlightPromise = promise;
      return promise;
    },
  };
}

/**
 * Validates same-origin relative redirect paths (e.g. /cart) after login/registration.
 */
export function getSafeRedirectTarget(
  rawSearch: string | null | undefined,
  fallback = '/profile',
): string {
  if (!rawSearch) return fallback;
  try {
    const query = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
    const params = new URLSearchParams(query);
    const target = params.get('redirect')?.trim();
    if (!target) return fallback;
    if (!target.startsWith('/') || target.startsWith('//') || target.includes('\\')) {
      return fallback;
    }
    return target;
  } catch {
    return fallback;
  }
}

export function getGuestCartStorageKey(): string {
  return GUEST_CART_STORAGE_KEY;
}
