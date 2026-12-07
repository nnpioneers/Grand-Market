import {
  formatINR,
  formatProductQuantity,
  toDecimal,
  toQtyString,
  validateProductQuantity,
  type AppLocale,
  type CartDto,
  type CategoryDto,
  type PublicProductDto,
} from '@grand-market/shared';
import type enMessages from '../../messages/en.json';
import { API_BASE_URL, type ApiEnvelope, type ApiFetchOptions } from './api-client';

export type StorefrontMessages = typeof enMessages.storefront;

export const GUEST_CART_STORAGE_KEY = 'gm_guest_cart';

export interface GuestCartEntry {
  productId: string;
  quantity: string;
}

export type PublicAuthFetchFn = <T>(
  path: string,
  options?: Omit<ApiFetchOptions, 'accessToken'>,
) => Promise<{ status: number; body: ApiEnvelope<T> }>;

/**
 * Resolves stored media URLs (/uploads/...) against the backend API origin cleanly.
 */
export function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  const apiOrigin = API_BASE_URL.replace(/\/api\/v\d+\/?$/i, '');
  if (trimmed.startsWith('/')) {
    return `${apiOrigin}${trimmed}`;
  }
  return `${apiOrigin}/${trimmed}`;
}

export function getPrimaryProductImage(product: Pick<PublicProductDto, 'images'>): {
  url: string | null;
  thumbnailUrl: string | null;
  alt: string | null;
} {
  if (!product.images || product.images.length === 0) {
    return { url: null, thumbnailUrl: null, alt: null };
  }
  const primary = product.images.find((img) => img.isPrimary) ?? product.images[0]!;
  return {
    url: resolveMediaUrl(primary.url),
    thumbnailUrl: resolveMediaUrl(primary.thumbnailUrl ?? primary.url),
    alt: primary.altText,
  };
}

export function computeDiscountPercent(
  mrp: string | number,
  sellingPrice: string | number,
): number {
  try {
    const mrpDec = toDecimal(mrp);
    const sellDec = toDecimal(sellingPrice);
    if (mrpDec.lte(0) || sellDec.gte(mrpDec)) {
      return 0;
    }
    const pct = mrpDec.minus(sellDec).dividedBy(mrpDec).times(100);
    return Math.max(0, Math.round(pct.toNumber()));
  } catch {
    return 0;
  }
}

export function computeSavingsINR(
  mrp: string | number,
  sellingPrice: string | number,
): string | null {
  try {
    const mrpDec = toDecimal(mrp);
    const sellDec = toDecimal(sellingPrice);
    if (sellDec.gte(mrpDec)) return null;
    return formatINR(mrpDec.minus(sellDec).toFixed(2));
  } catch {
    return null;
  }
}

export function formatCategoryTitle(
  cat: Pick<CategoryDto, 'nameEn' | 'nameTa'>,
  locale: AppLocale,
): string {
  return locale === 'ta' ? cat.nameTa : cat.nameEn;
}

export function formatProductTitles(
  product: Pick<PublicProductDto, 'nameEn' | 'nameTa'>,
  locale: AppLocale,
): { primary: string; secondary: string } {
  return locale === 'ta'
    ? { primary: product.nameTa, secondary: product.nameEn }
    : { primary: product.nameEn, secondary: product.nameTa };
}

export function formatStorefrontTemplate(
  template: string,
  vars: Record<string, string | number>,
): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replaceAll(`{${k}}`, String(v));
  }
  return out;
}

export interface PublicCatalogFilters {
  page: number;
  limit: number;
  q?: string;
  category?: string;
  inStock?: boolean;
  minPrice?: string;
  maxPrice?: string;
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'best_selling' | 'top_rated';
}

export function buildPublicProductsQueryString(filters: PublicCatalogFilters): string {
  const params = new URLSearchParams();
  params.set('page', String(filters.page));
  params.set('limit', String(filters.limit));
  if (filters.q?.trim()) params.set('q', filters.q.trim());
  if (filters.category?.trim()) params.set('category', filters.category.trim());
  if (filters.inStock) params.set('inStock', 'true');
  if (filters.minPrice?.trim()) params.set('minPrice', filters.minPrice.trim());
  if (filters.maxPrice?.trim()) params.set('maxPrice', filters.maxPrice.trim());
  if (filters.sort) params.set('sort', filters.sort);
  return params.toString();
}

export function getDefaultQuantityForProduct(
  product: Pick<PublicProductDto, 'allowDecimalQty' | 'minOrderQty'>,
): string {
  return formatProductQuantity(product.minOrderQty, product.allowDecimalQty);
}

export function stepProductQuantity(
  currentQty: string,
  direction: 1 | -1,
  product: Pick<PublicProductDto, 'allowDecimalQty' | 'minOrderQty' | 'qtyStep' | 'stockQty'>,
): string {
  const minQty = toDecimal(product.minOrderQty);
  const step = toDecimal(product.qtyStep);
  const maxStock = toDecimal(product.stockQty);

  let current;
  try {
    current = toDecimal(currentQty.trim());
    if (!current.isFinite() || current.lt(minQty)) {
      current = minQty;
    }
  } catch {
    current = minQty;
  }

  let next = direction > 0 ? current.plus(step) : current.minus(step);
  if (next.lt(minQty)) {
    next = minQty;
  }
  if (maxStock.gt(0) && next.gt(maxStock)) {
    // Do not auto-step beyond available stock if current is already valid <= stock
    if (current.lte(maxStock)) {
      next = current;
    }
  }

  return formatProductQuantity(next, product.allowDecimalQty);
}

export function getLooseWeightPresets(
  product: Pick<PublicProductDto, 'allowDecimalQty' | 'minOrderQty' | 'qtyStep' | 'stockQty'>,
): string[] {
  if (!product.allowDecimalQty) {
    return [];
  }

  const minQty = toDecimal(product.minOrderQty);
  const step = toDecimal(product.qtyStep);
  const stock = toDecimal(product.stockQty);

  const candidates = [
    minQty,
    minQty.plus(step),
    minQty.plus(step.times(2)),
    minQty.plus(step.times(3)),
  ];

  const unique: string[] = [];
  for (const c of candidates) {
    if (stock.gt(0) && c.gt(stock)) continue;
    const formatted = formatProductQuantity(c, true);
    if (!unique.includes(formatted)) {
      unique.push(formatted);
    }
  }

  return unique;
}

export function validateCustomerQuantity(
  rawQty: string,
  product: Pick<
    PublicProductDto,
    'allowDecimalQty' | 'minOrderQty' | 'qtyStep' | 'stockQty' | 'inStock' | 'unitLabel'
  >,
  msg: StorefrontMessages,
): { valid: true; normalizedQty: string; displayQty: string } | { valid: false; error: string } {
  if (!product.inStock || toDecimal(product.stockQty).lte(0)) {
    return { valid: false, error: msg.cartUnavailable };
  }

  const check = validateProductQuantity({
    quantity: rawQty.trim(),
    allowDecimalQty: product.allowDecimalQty,
    minOrderQty: product.minOrderQty,
    qtyStep: product.qtyStep,
    enforceStep: true,
  });

  if (!check.valid || !check.normalizedQty) {
    return { valid: false, error: check.errorMessage ?? msg.cartQuantityError };
  }

  const normalizedDec = toDecimal(check.normalizedQty);
  const availableDec = toDecimal(product.stockQty);
  if (normalizedDec.gt(availableDec)) {
    return {
      valid: false,
      error: formatStorefrontTemplate(msg.cartExceedsStock, {
        available: formatProductQuantity(availableDec, product.allowDecimalQty),
        unit: product.unitLabel,
      }),
    };
  }

  return {
    valid: true,
    normalizedQty: check.normalizedQty,
    displayQty: formatProductQuantity(normalizedDec, product.allowDecimalQty),
  };
}

export function readGuestCart(storage?: Pick<Storage, 'getItem'>): GuestCartEntry[] {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!store) return [];

  try {
    const raw = store.getItem(GUEST_CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is GuestCartEntry =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as { productId?: unknown }).productId === 'string' &&
        typeof (item as { quantity?: unknown }).quantity === 'string',
    );
  } catch {
    return [];
  }
}

export function writeGuestCart(items: GuestCartEntry[], storage?: Pick<Storage, 'setItem'>): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!store) return;
  store.setItem(GUEST_CART_STORAGE_KEY, JSON.stringify(items));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('gm:cart-updated'));
  }
}

export function upsertGuestCartItem(
  product: Pick<
    PublicProductDto,
    'id' | 'allowDecimalQty' | 'minOrderQty' | 'qtyStep' | 'stockQty' | 'inStock' | 'unitLabel'
  >,
  quantityToAdd: string,
  msg: StorefrontMessages,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): { ok: true; displayQty: string } | { ok: false; error: string } {
  const current = readGuestCart(storage);
  const existing = current.find((entry) => entry.productId === product.id);
  const combined = existing
    ? toDecimal(existing.quantity).plus(toDecimal(quantityToAdd.trim())).toString()
    : quantityToAdd;

  const check = validateCustomerQuantity(combined, product, msg);
  if (!check.valid) {
    return { ok: false, error: check.error };
  }

  const next = existing
    ? current.map((entry) =>
        entry.productId === product.id ? { ...entry, quantity: check.normalizedQty } : entry,
      )
    : [...current, { productId: product.id, quantity: check.normalizedQty }];

  writeGuestCart(next, storage);
  return {
    ok: true,
    displayQty: formatProductQuantity(toQtyString(quantityToAdd.trim()), product.allowDecimalQty),
  };
}

export async function addToCartAction(options: {
  isCustomer: boolean;
  authFetch: PublicAuthFetchFn;
  product: PublicProductDto;
  quantity: string;
  locale: AppLocale;
  msg: StorefrontMessages;
}): Promise<{ ok: true; message: string; cart?: CartDto } | { ok: false; error: string }> {
  const { isCustomer, authFetch, product, quantity, locale, msg } = options;
  const check = validateCustomerQuantity(quantity, product, msg);
  if (!check.valid) {
    return { ok: false, error: check.error };
  }

  const prodName = formatProductTitles(product, locale).primary;

  if (!isCustomer) {
    const res = upsertGuestCartItem(product, check.normalizedQty, msg);
    if (!res.ok) return res;
    return {
      ok: true,
      message: formatStorefrontTemplate(msg.addedToCartGuest, {
        name: prodName,
        qty: res.displayQty,
        unit: product.unitLabel,
      }),
    };
  }

  const { body } = await authFetch<{ cart?: CartDto }>('/customer/cart/items', {
    method: 'POST',
    body: JSON.stringify({
      productId: product.id,
      quantity: check.normalizedQty,
    }),
  });

  if (!body.success) {
    return {
      ok: false,
      error: body.error?.message ?? msg.cartQuantityError,
    };
  }

  const updatedCart = body.data?.cart;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gm:cart-updated', { detail: { cart: updatedCart } }));
  }

  return {
    ok: true,
    cart: updatedCart,
    message: formatStorefrontTemplate(msg.addedToCartCustomer, {
      name: prodName,
      qty: check.displayQty,
      unit: product.unitLabel,
    }),
  };
}
