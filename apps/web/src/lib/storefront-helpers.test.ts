import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PublicProductDto } from '@grand-market/shared';
import enMessages from '../../messages/en.json';
import {
  addToCartAction,
  buildPublicProductsQueryString,
  computeDiscountPercent,
  computeSavingsINR,
  getDefaultQuantityForProduct,
  getLooseWeightPresets,
  resolveMediaUrl,
  stepProductQuantity,
  upsertGuestCartItem,
  validateCustomerQuantity,
  type PublicAuthFetchFn,
} from './storefront-helpers';

const PACKAGED: PublicProductDto = {
  id: '11111111-1111-4111-8111-111111111111',
  categoryId: '22222222-2222-4222-8222-222222222222',
  category: {
    id: '22222222-2222-4222-8222-222222222222',
    slug: 'biscuits-bakery',
    nameEn: 'Biscuits & Bakery',
    nameTa: 'பிஸ்கட் & பேக்கரி',
  },
  sku: 'BISC-100',
  barcode: null,
  slug: 'milk-biscuit-100g',
  nameEn: 'Milk Biscuit 100g',
  nameTa: 'பால் பிஸ்கட் 100கி',
  descriptionEn: 'Crispy milk biscuits',
  descriptionTa: 'மொறுமொறுப்பான பால் பிஸ்கட்',
  brand: 'Grand Bake',
  productType: 'PACKAGED',
  unitType: 'PACK',
  unitLabel: '100g pack',
  allowDecimalQty: false,
  minOrderQty: '1.000',
  qtyStep: '1.000',
  mrp: '30.00',
  sellingPrice: '24.00',
  gstRatePercent: '12.00',
  isTaxInclusive: true,
  stockQty: '5.000',
  inStock: true,
  isFeatured: true,
  totalSoldCount: '10.000',
  avgRating: '4.50',
  reviewCount: 2,
  images: [],
  createdAt: '2026-12-01T00:00:00.000Z',
};

const LOOSE: PublicProductDto = {
  ...PACKAGED,
  id: '33333333-3333-4333-8333-333333333333',
  sku: 'RICE-PONNI',
  slug: 'ponni-rice',
  nameEn: 'Ponni Rice',
  nameTa: 'பொன்னி அரிசி',
  productType: 'LOOSE_WEIGHT',
  unitType: 'KG',
  unitLabel: 'kg',
  allowDecimalQty: true,
  minOrderQty: '0.250',
  qtyStep: '0.250',
  mrp: '80.00',
  sellingPrice: '72.00',
  stockQty: '2.000',
};

describe('Storefront discovery, quantity selection & cart-action helpers', () => {
  it('resolves media paths, computes INR discounts/savings, and builds public catalog queries', () => {
    assert.ok(resolveMediaUrl('/uploads/products/a.webp')?.endsWith('/uploads/products/a.webp'));
    assert.equal(
      resolveMediaUrl('https://cdn.example.com/a.webp'),
      'https://cdn.example.com/a.webp',
    );
    assert.equal(resolveMediaUrl('   '), null);

    assert.equal(computeDiscountPercent('30.00', '24.00'), 20);
    assert.equal(computeDiscountPercent('24.00', '30.00'), 0);
    assert.equal(computeSavingsINR('30.00', '24.00'), '₹6.00');
    assert.equal(computeSavingsINR('24.00', '24.00'), null);

    assert.equal(
      buildPublicProductsQueryString({
        page: 2,
        limit: 12,
        q: 'rice',
        category: 'kitchen-essentials',
        inStock: true,
        minPrice: '50',
        maxPrice: '500',
        sort: 'price_asc',
      }),
      'page=2&limit=12&q=rice&category=kitchen-essentials&inStock=true&minPrice=50&maxPrice=500&sort=price_asc',
    );
  });

  it('handles packaged integer vs loose-weight decimal steps and validates against stock cleanly', () => {
    const msg = enMessages.storefront;

    assert.equal(getDefaultQuantityForProduct(PACKAGED), '1');
    assert.equal(stepProductQuantity('1', 1, PACKAGED), '2');
    assert.equal(stepProductQuantity('1', -1, PACKAGED), '1');

    assert.equal(getDefaultQuantityForProduct(LOOSE), '0.250');
    assert.equal(stepProductQuantity('0.250', 1, LOOSE), '0.500');
    assert.equal(stepProductQuantity('0.500', 1, LOOSE), '0.750');
    assert.deepEqual(getLooseWeightPresets(LOOSE), ['0.250', '0.500', '0.750', '1.000']);

    assert.equal(validateCustomerQuantity('1.5', PACKAGED, msg).valid, false);
    assert.equal(validateCustomerQuantity('0.300', LOOSE, msg).valid, false);
    assert.equal(validateCustomerQuantity('2.500', LOOSE, msg).valid, false); // exceeds 2.000 stock

    const validLoose = validateCustomerQuantity('0.750', LOOSE, msg);
    assert.equal(validLoose.valid, true);
    if (validLoose.valid) {
      assert.equal(validLoose.normalizedQty, '0.750');
      assert.equal(validLoose.displayQty, '0.750');
    }
  });

  it('executes authenticated cart API add and guest storage add safely', async () => {
    const msg = enMessages.storefront;
    const calls: Array<{ path: string; method?: string; body?: string }> = [];

    const mockFetch: PublicAuthFetchFn = async <T>(path: string, options?: RequestInit) => {
      calls.push({ path, method: options?.method, body: String(options?.body ?? '') });
      return { status: 200, body: { success: true, data: {} as T } };
    };

    const custRes = await addToCartAction({
      isCustomer: true,
      authFetch: mockFetch,
      product: LOOSE,
      quantity: '0.500',
      locale: 'en',
      msg,
    });
    assert.equal(custRes.ok, true);
    assert.equal(calls[0]?.path, '/customer/cart/items');
    assert.equal(calls[0]?.method, 'POST');
    assert.ok(calls[0]?.body?.includes('"quantity":"0.500"'));

    // Guest localStorage simulation without relying on global window
    const memStore = new Map<string, string>();
    const storageStub = {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memStore.set(k, v);
      },
    };

    const g1 = upsertGuestCartItem(PACKAGED, '2', msg, storageStub);
    assert.equal(g1.ok, true);
    const g2 = upsertGuestCartItem(PACKAGED, '2', msg, storageStub);
    assert.equal(g2.ok, true);
    // Combined would be 4 + 2 = 6 > stock 5 -> must reject
    const gExceeds = upsertGuestCartItem(PACKAGED, '2', msg, storageStub);
    assert.equal(gExceeds.ok, false);
  });
});
