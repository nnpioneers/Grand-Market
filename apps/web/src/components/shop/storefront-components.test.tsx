import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PublicProductDto } from '@grand-market/shared';
import enMessages from '../../../messages/en.json';
import taMessages from '../../../messages/ta.json';
import { ProductCard } from './ProductCard';
import { QuantitySelector } from './QuantitySelector';

const NOOP_FETCH = async <T,>() => ({
  status: 200,
  body: { success: true } as { success: boolean; data?: T },
});

const SAMPLE_PRODUCT: PublicProductDto = {
  id: '11111111-1111-4111-8111-111111111111',
  categoryId: '22222222-2222-4222-8222-222222222222',
  category: {
    id: '22222222-2222-4222-8222-222222222222',
    slug: 'kitchen-essentials',
    nameEn: 'Kitchen Essentials',
    nameTa: 'சமையலறைப் பொருட்கள்',
  },
  sku: 'GHEE-500',
  barcode: null,
  slug: 'pure-cow-ghee-500ml',
  nameEn: 'Pure Cow Ghee',
  nameTa: 'சுத்தமான பசு நெய்',
  descriptionEn: 'Aromatic pure cow ghee',
  descriptionTa: 'தூய பசு நெய்',
  brand: 'Grand Dairy',
  productType: 'PACKAGED',
  unitType: 'PACK',
  unitLabel: '500ml jar',
  allowDecimalQty: false,
  minOrderQty: '1.000',
  qtyStep: '1.000',
  mrp: '450.00',
  sellingPrice: '360.00',
  gstRatePercent: '12.00',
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

const LOOSE_OUT_OF_STOCK: PublicProductDto = {
  ...SAMPLE_PRODUCT,
  id: '33333333-3333-4333-8333-333333333333',
  sku: 'DAL-1KG',
  slug: 'toor-dal',
  nameEn: 'Loose Toor Dal',
  nameTa: 'துவரம் பருப்பு',
  productType: 'LOOSE_WEIGHT',
  unitType: 'KG',
  unitLabel: 'kg',
  allowDecimalQty: true,
  minOrderQty: '0.250',
  qtyStep: '0.250',
  stockQty: '0.000',
  inStock: false,
};

describe('Storefront React component SSR & bilingual rendering checks', () => {
  it('renders ProductCard in English & Tamil with discount, INR pricing, low stock, and out-of-stock states', () => {
    const enCardHtml = renderToStaticMarkup(
      React.createElement(ProductCard, {
        product: SAMPLE_PRODUCT,
        locale: 'en',
        msg: enMessages.storefront,
        isCustomer: false,
        authFetch: NOOP_FETCH,
      }),
    );

    assert.ok(enCardHtml.includes('Pure Cow Ghee'));
    assert.ok(enCardHtml.includes('20% OFF'));
    assert.ok(enCardHtml.includes('₹360.00'));
    assert.ok(enCardHtml.includes('₹450.00'));
    assert.ok(enCardHtml.includes('Only 4 500ml jar left'));
    assert.ok(enCardHtml.includes('Add to Cart'));

    const taOosHtml = renderToStaticMarkup(
      React.createElement(ProductCard, {
        product: LOOSE_OUT_OF_STOCK,
        locale: 'ta',
        msg: taMessages.storefront,
        isCustomer: true,
        authFetch: NOOP_FETCH,
      }),
    );

    assert.ok(taOosHtml.includes('துவரம் பருப்பு'));
    assert.ok(taOosHtml.includes(taMessages.storefront.looseWeightTag));
    assert.ok(taOosHtml.includes(taMessages.storefront.outOfStock));
    assert.ok(taOosHtml.includes('disabled'));
  });

  it('renders QuantitySelector for loose-weight products in Tamil with quick weight presets and accessible buttons', () => {
    const looseInStock = { ...LOOSE_OUT_OF_STOCK, inStock: true, stockQty: '5.000' };
    const qtyHtml = renderToStaticMarkup(
      React.createElement(QuantitySelector, {
        product: looseInStock,
        value: '0.500',
        onChange: () => {},
        msg: taMessages.storefront,
      }),
    );

    assert.ok(qtyHtml.includes('0.250 kg'));
    assert.ok(qtyHtml.includes('0.500 kg'));
    assert.ok(qtyHtml.includes('0.750 kg'));
    assert.ok(qtyHtml.includes('1.000 kg'));
    assert.ok(qtyHtml.includes(taMessages.storefront.quickWeightsLabel));
    assert.ok(qtyHtml.includes(`aria-label="${taMessages.storefront.decreaseQty}"`));
    assert.ok(qtyHtml.includes(`aria-label="${taMessages.storefront.increaseQty}"`));
  });
});
