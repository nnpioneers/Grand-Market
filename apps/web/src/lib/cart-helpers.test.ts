import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PublicProductDto, StorePublicConfigDto } from '@grand-market/shared';
import enMessages from '../../messages/en.json';
import {
  buildGuestCartDto,
  clearGuestCart,
  computeCartMrpSavings,
  createSingleFlightCartMerger,
  findMaxValidStockQuantity,
  getDeliveryThresholdProgress,
  getSafeRedirectTarget,
  readSanitizedGuestCart,
  removeGuestCartItem,
  setGuestCartItemQuantity,
} from './cart-helpers';
import { GUEST_CART_STORAGE_KEY, type PublicAuthFetchFn } from './storefront-helpers';

const STORE_CONFIG: StorePublicConfigDto = {
  storeNameEn: 'Grand Market',
  storeNameTa: 'கிராண்ட் மார்க்கெட்',
  address: '123 Anna Salai, Chennai',
  phone: '04422223333',
  currencyCode: 'INR',
  currencySymbol: '₹',
  deliveryEnabled: true,
  storePickupEnabled: true,
  defaultDeliveryFee: '40.00',
  freeDeliveryThreshold: '500.00',
  isStoreOpen: true,
};

const PACKAGED_PRODUCT: PublicProductDto = {
  id: '11111111-1111-4111-8111-111111111111',
  categoryId: '22222222-2222-4222-8222-222222222222',
  category: {
    id: '22222222-2222-4222-8222-222222222222',
    slug: 'oils',
    nameEn: 'Cooking Oils',
    nameTa: 'சமையல் எண்ணெய்',
  },
  sku: 'OIL-1L',
  barcode: null,
  slug: 'groundnut-oil-1l',
  nameEn: 'Cold Pressed Groundnut Oil',
  nameTa: 'மரசெக்கு கடலை எண்ணெய்',
  descriptionEn: null,
  descriptionTa: null,
  brand: 'Grand Pure',
  productType: 'PACKAGED',
  unitType: 'LITRE',
  unitLabel: '1 L',
  allowDecimalQty: false,
  minOrderQty: '1.000',
  qtyStep: '1.000',
  mrp: '320.00',
  sellingPrice: '280.00',
  gstRatePercent: '5.00',
  isTaxInclusive: true,
  stockQty: '4.000',
  inStock: true,
  isFeatured: true,
  totalSoldCount: '15.000',
  avgRating: '4.80',
  reviewCount: 4,
  images: [],
  createdAt: '2026-12-01T00:00:00.000Z',
};

const LOOSE_PRODUCT: PublicProductDto = {
  ...PACKAGED_PRODUCT,
  id: '33333333-3333-4333-8333-333333333333',
  sku: 'RICE-PONNI',
  slug: 'ponni-rice-loose',
  nameEn: 'Aged Ponni Rice',
  nameTa: 'பழைய பொன்னி அரிசி',
  productType: 'LOOSE_WEIGHT',
  unitType: 'KG',
  unitLabel: 'kg',
  allowDecimalQty: true,
  minOrderQty: '0.250',
  qtyStep: '0.250',
  mrp: '90.00',
  sellingPrice: '80.00',
  gstRatePercent: '0.00',
  isTaxInclusive: true,
  stockQty: '3.500',
};

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    dump: () => map,
  };
}

describe('Cart helpers, guest persistence, pricing, stock validation & merge safety', () => {
  it('sanitizes guest cart persistence, blocks invalid/duplicate entries, and validates stock', () => {
    const msg = enMessages.storefront;
    const storage = createMemoryStorage({
      [GUEST_CART_STORAGE_KEY]: JSON.stringify([
        { productId: 'bad-id', quantity: '2' },
        { productId: PACKAGED_PRODUCT.id, quantity: '1' },
        { productId: PACKAGED_PRODUCT.id, quantity: '2.000' },
        { productId: LOOSE_PRODUCT.id, quantity: '-1' },
      ]),
    });

    const sanitized = readSanitizedGuestCart(storage);
    assert.deepEqual(sanitized, [{ productId: PACKAGED_PRODUCT.id, quantity: '2.000' }]);

    // Reject fractional packaged qty or qty above available stock
    const fracErr = setGuestCartItemQuantity(PACKAGED_PRODUCT, '1.5', msg, storage);
    assert.equal(fracErr.ok, false);

    const stockErr = setGuestCartItemQuantity(PACKAGED_PRODUCT, '6', msg, storage);
    assert.equal(stockErr.ok, false);

    // Accept valid loose-weight step
    const looseOk = setGuestCartItemQuantity(LOOSE_PRODUCT, '1.25', msg, storage);
    assert.equal(looseOk.ok, true);

    assert.equal(removeGuestCartItem(PACKAGED_PRODUCT.id, storage).length, 1);
    clearGuestCart(storage);
    assert.deepEqual(readSanitizedGuestCart(storage), []);
  });

  it('builds Decimal-accurate guest CartDto, flags stock/unavailable items, and respects delivery thresholds', () => {
    // 1 * 280 = 280.00 (5% GST incl -> base 266.67, tax 13.33) + 1.500 * 80 = 120.00 (0% GST)
    // Total itemsTotal = 400.00 (< 500 threshold => deliveryFee 40.00, remaining 100.00, total 440.00)
    const missingId = '99999999-9999-4999-8999-999999999999';
    const hydrated = buildGuestCartDto(
      [
        { productId: PACKAGED_PRODUCT.id, quantity: '1.000' },
        { productId: LOOSE_PRODUCT.id, quantity: '1.500' },
        { productId: missingId, quantity: '2.000' },
      ],
      [PACKAGED_PRODUCT, LOOSE_PRODUCT],
      STORE_CONFIG,
      'HOME_DELIVERY',
    );

    assert.equal(hydrated.cart.items.length, 2);
    assert.equal(hydrated.unavailableItems.length, 1);
    assert.equal(hydrated.unavailableItems[0]?.productId, missingId);
    assert.equal(hydrated.cart.hasBlockingIssues, true);
    assert.equal(hydrated.cart.pricing.itemsTotal, '400.00');
    assert.equal(hydrated.cart.pricing.taxAmount, '13.33');
    assert.equal(hydrated.cart.pricing.deliveryFee, '40.00');
    assert.equal(hydrated.cart.pricing.amountToFreeDelivery, '100.00');
    assert.equal(hydrated.cart.pricing.isFreeDeliveryUnlocked, false);
    assert.equal(hydrated.cart.pricing.totalAmount, '440.00');

    // MRP savings: (320-280)*1 + (90-80)*1.5 = 40 + 15 = 55.00
    assert.equal(computeCartMrpSavings(hydrated.cart), '55.00');

    const progress = getDeliveryThresholdProgress(
      hydrated.cart.pricing,
      STORE_CONFIG,
      'HOME_DELIVERY',
    );
    assert.deepEqual(progress, {
      threshold: '500.00',
      itemsTotal: '400.00',
      remaining: '100.00',
      unlocked: false,
      percent: 80,
    });

    // Disabled delivery or STORE_PICKUP must hide delivery threshold progress
    assert.equal(
      getDeliveryThresholdProgress(hydrated.cart.pricing, STORE_CONFIG, 'STORE_PICKUP'),
      null,
    );
    assert.equal(
      getDeliveryThresholdProgress(
        hydrated.cart.pricing,
        { ...STORE_CONFIG, freeDeliveryThreshold: '0.00' },
        'HOME_DELIVERY',
      ),
      null,
    );

    // Exceeds stock detection + valid step clamping
    const exceeds = buildGuestCartDto(
      [{ productId: LOOSE_PRODUCT.id, quantity: '4.000' }],
      [{ ...LOOSE_PRODUCT, stockQty: '2.600' }],
      STORE_CONFIG,
      'HOME_DELIVERY',
    );
    assert.equal(exceeds.cart.items[0]?.availabilityStatus, 'EXCEEDS_STOCK');
    assert.deepEqual(findMaxValidStockQuantity({ ...LOOSE_PRODUCT, stockQty: '2.600' }), {
      normalizedQty: '2.500',
      displayQty: '2.500',
    });
  });

  it('prevents duplicate/concurrent guest merges and preserves guest cart on API or 401 failure', async () => {
    const storage = createMemoryStorage({
      [GUEST_CART_STORAGE_KEY]: JSON.stringify([
        { productId: PACKAGED_PRODUCT.id, quantity: '2' },
        { productId: LOOSE_PRODUCT.id, quantity: '0.500' },
      ]),
    });

    // 1. Expired session (401) must preserve guest storage
    const merger = createSingleFlightCartMerger();
    const expiredRes = await merger.merge({
      userId: 'user-1',
      storage,
      authFetch: async () => ({
        status: 401,
        body: { success: false, error: { code: 'UNAUTHORIZED', message: 'Expired' } },
      }),
    });
    assert.equal(expiredRes.status, 'error');
    if (expiredRes.status === 'error') {
      assert.equal(expiredRes.expiredSession, true);
    }
    assert.equal(readSanitizedGuestCart(storage).length, 2);

    // 2. Concurrent & repeated calls trigger only ONE POST /customer/cart/merge
    let mergeCalls = 0;
    const mockSuccessFetch: PublicAuthFetchFn = async <T>(path: string, options?: RequestInit) => {
      if (path === '/customer/cart/merge' && options?.method === 'POST') {
        mergeCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return {
          status: 200,
          body: {
            success: true,
            data: {
              cart: buildGuestCartDto(
                [
                  { productId: PACKAGED_PRODUCT.id, quantity: '2.000' },
                  { productId: LOOSE_PRODUCT.id, quantity: '0.500' },
                ],
                [PACKAGED_PRODUCT, LOOSE_PRODUCT],
                STORE_CONFIG,
              ).cart,
              mergedCount: 2,
              adjustments: [],
            } as T,
          },
        };
      }
      throw new Error(`Unexpected path: ${path}`);
    };

    const [m1, m2] = await Promise.all([
      merger.merge({ userId: 'user-1', storage, authFetch: mockSuccessFetch }),
      merger.merge({ userId: 'user-1', storage, authFetch: mockSuccessFetch }),
    ]);

    assert.equal(mergeCalls, 1);
    assert.equal(m1.status, 'merged');
    assert.equal(m2.status, 'merged');
    assert.deepEqual(readSanitizedGuestCart(storage), []);

    // Safe relative redirects only
    assert.equal(getSafeRedirectTarget('?redirect=%2Fcart'), '/cart');
    assert.equal(getSafeRedirectTarget('?redirect=https%3A%2F%2Fevil.com'), '/profile');
    assert.equal(getSafeRedirectTarget('?redirect=%2F%2Fevil.com'), '/profile');
  });
});
