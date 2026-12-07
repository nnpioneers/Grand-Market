import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PublicProductDto, StorePublicConfigDto } from '@grand-market/shared';
import enMessages from '../../../messages/en.json';
import taMessages from '../../../messages/ta.json';
import CustomerOrdersPage from '../../app/(shop)/orders/page';
import { AuthProvider } from '../../lib/auth-context';
import { buildGuestCartDto } from '../../lib/cart-helpers';
import { LocaleProvider } from '../../lib/i18n-context';
import { CartSummaryCard } from './CartSummaryCard';
import { CheckoutInlineAddressForm } from './CheckoutInlineAddressForm';
import { getPaymentMethodLabel, getPaymentStatusLabel, OrderStatusBadge } from './OrderStatusBadge';

const STORE_CONFIG: StorePublicConfigDto = {
  storeNameEn: 'Grand Market',
  storeNameTa: 'கிராண்ட் மார்க்கெட்',
  address: '123 Anna Salai, Chennai',
  phone: '04422223333',
  currencyCode: 'INR',
  currencySymbol: '₹',
  deliveryEnabled: true,
  storePickupEnabled: true,
  defaultDeliveryFee: '30.00',
  freeDeliveryThreshold: '500.00',
  isStoreOpen: true,
};

const SAMPLE_OIL: PublicProductDto = {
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
  nameEn: 'Pure Groundnut Oil',
  nameTa: 'கடலை எண்ணெய்',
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
  gstRatePercent: '18.00',
  isTaxInclusive: false,
  stockQty: '5.000',
  inStock: true,
  isFeatured: true,
  totalSoldCount: '10.000',
  avgRating: '4.80',
  reviewCount: 2,
  images: [],
  createdAt: '2026-12-01T00:00:00.000Z',
};

describe('Checkout & Order React component SSR, EN/TA parity & hydration safety', () => {
  it('enforces exact EN and TA dictionary key parity across checkout and orders namespaces', () => {
    for (const ns of ['checkout', 'orders'] as const) {
      const enKeys = Object.keys(enMessages[ns]).sort();
      const taKeys = Object.keys(taMessages[ns]).sort();
      assert.deepEqual(enKeys, taKeys);

      for (const k of enKeys) {
        const enVal = enMessages[ns][k as keyof (typeof enMessages)[typeof ns]];
        const taVal = taMessages[ns][k as keyof (typeof taMessages)[typeof ns]];
        assert.ok(typeof enVal === 'string' && enVal.trim().length > 0, `Empty en.${ns}.${k}`);
        assert.ok(typeof taVal === 'string' && taVal.trim().length > 0, `Empty ta.${ns}.${k}`);
      }
    }
  });

  it('renders OrderStatusBadge, payment labels, CheckoutInlineAddressForm, and CartSummaryCard checkout CTA in EN & Tamil', () => {
    const badgeEn = renderToStaticMarkup(
      React.createElement(OrderStatusBadge, { status: 'PENDING', orderMsg: enMessages.orders }),
    );
    assert.ok(badgeEn.includes('Pending'));

    const badgeCancelledTa = renderToStaticMarkup(
      React.createElement(OrderStatusBadge, { status: 'CANCELLED', orderMsg: taMessages.orders }),
    );
    assert.ok(badgeCancelledTa.includes(taMessages.orders.statusCancelled));
    assert.equal(getPaymentMethodLabel('COD', enMessages.orders), 'Cash on Delivery');
    assert.equal(
      getPaymentStatusLabel('PENDING', taMessages.orders),
      taMessages.orders.paymentStatusPending,
    );

    const addressFormTa = renderToStaticMarkup(
      React.createElement(CheckoutInlineAddressForm, {
        authFetch: async () => ({ status: 200, body: { success: true } }),
        addressMsg: taMessages.addresses,
        checkoutMsg: taMessages.checkout,
        onSaved: () => {},
      }),
    );
    assert.ok(addressFormTa.includes(taMessages.addresses.addTitle));
    assert.ok(addressFormTa.includes('co-addr-pin'));
    assert.equal(addressFormTa.includes('<form'), false);

    const readyCart = buildGuestCartDto(
      [{ productId: SAMPLE_OIL.id, quantity: '1.000' }],
      [SAMPLE_OIL],
      STORE_CONFIG,
      'HOME_DELIVERY',
    ).cart;
    const summaryCheckoutHtml = renderToStaticMarkup(
      React.createElement(CartSummaryCard, {
        cart: readyCart,
        storeConfig: STORE_CONFIG,
        fulfillmentType: 'HOME_DELIVERY',
        onChangeFulfillment: () => {},
        isCustomer: true,
        cartMsg: enMessages.cart,
      }),
    );
    assert.ok(summaryCheckoutHtml.includes('href="/checkout"'));
    assert.ok(summaryCheckoutHtml.includes(enMessages.cart.proceedToCheckout));
  });

  it('renders CustomerOrdersPage deterministically on SSR without hydration errors', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        LocaleProvider,
        null,
        React.createElement(AuthProvider, null, React.createElement(CustomerOrdersPage)),
      ),
    );
    assert.ok(html.includes('animate-pulse'));
  });
});
