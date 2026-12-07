import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PublicProductDto, StorePublicConfigDto } from '@grand-market/shared';
import enMessages from '../../../messages/en.json';
import taMessages from '../../../messages/ta.json';
import { AuthProvider } from '../../lib/auth-context';
import { CartProvider, useCart } from '../../lib/cart-context';
import { buildGuestCartDto } from '../../lib/cart-helpers';
import { LocaleProvider } from '../../lib/i18n-context';
import { CartItemRow } from './CartItemRow';
import { CartSummaryCard } from './CartSummaryCard';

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

const PACKAGED_OIL: PublicProductDto = {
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
  stockQty: '5.000',
  inStock: true,
  isFeatured: true,
  totalSoldCount: '12.000',
  avgRating: '4.90',
  reviewCount: 6,
  images: [],
  createdAt: '2026-12-01T00:00:00.000Z',
};

const LOOSE_EXCEEDS_STOCK: PublicProductDto = {
  ...PACKAGED_OIL,
  id: '33333333-3333-4333-8333-333333333333',
  sku: 'RICE-1KG',
  slug: 'ponni-rice',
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
  stockQty: '1.600',
  inStock: true,
};

function CartCountReader() {
  const { itemCount, isCustomer } = useCart();
  return React.createElement(
    'span',
    { 'data-testid': 'ssr-cart-probe' },
    `${itemCount}:${String(isCustomer)}`,
  );
}

describe('Cart React component SSR, bilingual parity & hydration safety', () => {
  it('enforces exact EN and TA dictionary key parity across cart and nav namespaces', () => {
    const enCartKeys = Object.keys(enMessages.cart).sort();
    const taCartKeys = Object.keys(taMessages.cart).sort();
    assert.deepEqual(enCartKeys, taCartKeys);

    for (const key of enCartKeys) {
      const enVal = enMessages.cart[key as keyof typeof enMessages.cart];
      const taVal = taMessages.cart[key as keyof typeof taMessages.cart];
      assert.ok(typeof enVal === 'string' && enVal.trim().length > 0, `Empty en.cart.${key}`);
      assert.ok(typeof taVal === 'string' && taVal.trim().length > 0, `Empty ta.cart.${key}`);
    }

    assert.deepEqual(Object.keys(enMessages.nav).sort(), Object.keys(taMessages.nav).sort());
  });

  it('renders CartItemRow and CartSummaryCard cleanly in EN & Tamil across stock & threshold states', () => {
    const { cart } = buildGuestCartDto(
      [
        { productId: PACKAGED_OIL.id, quantity: '1.000' },
        { productId: LOOSE_EXCEEDS_STOCK.id, quantity: '2.000' },
      ],
      [PACKAGED_OIL, LOOSE_EXCEEDS_STOCK],
      STORE_CONFIG,
      'HOME_DELIVERY',
    );

    const rowEn = renderToStaticMarkup(
      React.createElement(CartItemRow, {
        item: cart.items[0]!,
        locale: 'en',
        cartMsg: enMessages.cart,
        storeMsg: enMessages.storefront,
        onUpdateQuantity: async () => ({ ok: true as const }),
        onRemove: async () => ({ ok: true as const }),
      }),
    );
    assert.ok(rowEn.includes('Cold Pressed Groundnut Oil'));
    assert.ok(rowEn.includes('₹280.00'));
    assert.ok(rowEn.includes('Remove'));

    const rowExceededTa = renderToStaticMarkup(
      React.createElement(CartItemRow, {
        item: cart.items[1]!,
        locale: 'ta',
        cartMsg: taMessages.cart,
        storeMsg: taMessages.storefront,
        onUpdateQuantity: async () => ({ ok: true as const }),
        onRemove: async () => ({ ok: true as const }),
      }),
    );
    assert.ok(rowExceededTa.includes('பழைய பொன்னி அரிசி'));
    assert.ok(rowExceededTa.includes('1.500 kg')); // Quick-fix button clamps cleanly to valid step <= 1.600
    assert.ok(rowExceededTa.includes('நீக்கு'));

    // Guest Summary in English shows progress bar & redirect login CTA
    const summaryGuestHtml = renderToStaticMarkup(
      React.createElement(CartSummaryCard, {
        cart,
        storeConfig: STORE_CONFIG,
        fulfillmentType: 'HOME_DELIVERY',
        onChangeFulfillment: () => {},
        isCustomer: false,
        cartMsg: enMessages.cart,
      }),
    );
    assert.ok(summaryGuestHtml.includes('role="progressbar"'));
    assert.ok(summaryGuestHtml.includes('Add ₹60.00 more for FREE home delivery'));
    assert.ok(summaryGuestHtml.includes('/login?redirect=%2Fcart'));
    assert.ok(summaryGuestHtml.includes('₹480.00'));

    // Summary with delivery threshold = 0 hides threshold progress bar
    const noThresholdHtml = renderToStaticMarkup(
      React.createElement(CartSummaryCard, {
        cart,
        storeConfig: { ...STORE_CONFIG, freeDeliveryThreshold: '0.00' },
        fulfillmentType: 'HOME_DELIVERY',
        onChangeFulfillment: () => {},
        isCustomer: true,
        cartMsg: enMessages.cart,
      }),
    );
    assert.ok(!noThresholdHtml.includes('role="progressbar"'));
    assert.ok(noThresholdHtml.includes(enMessages.cart.customerBlockedNote));
  });

  it('renders CartProvider deterministically on SSR with 0 pre-mount count (hydration safe)', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        LocaleProvider,
        null,
        React.createElement(
          AuthProvider,
          null,
          React.createElement(CartProvider, null, React.createElement(CartCountReader)),
        ),
      ),
    );
    assert.ok(html.includes('0:false'));
  });
});
