import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  AdminProductDto,
  InventoryAlertsDto,
  InventoryMovementDto,
  ProductBatchDto,
} from '@grand-market/shared';
import enMessages from '../../../../messages/en.json';
import taMessages from '../../../../messages/ta.json';
import { BatchIntakeForm } from './BatchIntakeForm';
import { BatchListView } from './BatchListView';
import { ConfirmationModal } from './ConfirmationModal';
import { InventoryOverviewTab } from './InventoryOverviewTab';
import { MovementHistoryView } from './MovementHistoryView';
import { StockAdjustmentForm } from './StockAdjustmentForm';

const NOOP_FETCH = async <T,>() => ({
  status: 200,
  body: { success: true } as { success: boolean; data?: T },
});

const SAMPLE_PACKAGED: AdminProductDto = {
  id: '11111111-1111-4111-8111-111111111111',
  categoryId: '22222222-2222-4222-8222-222222222222',
  category: {
    id: '22222222-2222-4222-8222-222222222222',
    slug: 'snacks',
    nameEn: 'Snacks',
    nameTa: 'நொறுக்குத் தீனி',
  },
  sku: 'BISCUIT-100',
  barcode: null,
  slug: 'milk-biscuits-100g',
  nameEn: 'Milk Biscuits',
  nameTa: 'பால் பிஸ்கட்',
  descriptionEn: null,
  descriptionTa: null,
  brand: 'Grand Bake',
  productType: 'PACKAGED',
  unitType: 'PACK',
  unitLabel: '100g pack',
  allowDecimalQty: false,
  minOrderQty: '1.000',
  qtyStep: '1.000',
  mrp: '25.00',
  sellingPrice: '20.00',
  costPrice: '15.00',
  gstRatePercent: '12.00',
  isTaxInclusive: true,
  trackBatches: true,
  lowStockThreshold: '10.000',
  status: 'PUBLISHED',
  stockQty: '5.000',
  inStock: true,
  isFeatured: false,
  totalSoldCount: '0.000',
  avgRating: '0.00',
  reviewCount: 0,
  images: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const SAMPLE_LOOSE: AdminProductDto = {
  ...SAMPLE_PACKAGED,
  id: '33333333-3333-4333-8333-333333333333',
  sku: 'RICE-PONNI',
  slug: 'ponni-rice',
  nameEn: 'Ponni Boiled Rice',
  nameTa: 'பொன்னி புழுங்கல் அரிசி',
  productType: 'LOOSE_WEIGHT',
  unitType: 'KG',
  unitLabel: 'kg',
  allowDecimalQty: true,
  trackBatches: false,
  stockQty: '25.500',
  lowStockThreshold: '5.000',
};

const SAMPLE_BATCH_ACTIVE: ProductBatchDto = {
  id: '44444444-4444-4444-8444-444444444444',
  productId: SAMPLE_PACKAGED.id,
  product: {
    id: SAMPLE_PACKAGED.id,
    sku: SAMPLE_PACKAGED.sku,
    nameEn: SAMPLE_PACKAGED.nameEn,
    nameTa: SAMPLE_PACKAGED.nameTa,
    unitLabel: SAMPLE_PACKAGED.unitLabel,
    unitType: 'PACK',
    allowDecimalQty: false,
  },
  batchNumber: 'BIS-01',
  mfgDate: '2026-11-10',
  expiryDate: '2027-02-01',
  costPrice: '15.00',
  initialQty: '10.000',
  remainingQty: '5.000',
  supplierName: 'ABC Distributors',
  status: 'ACTIVE',
  isExpired: false,
  receivedAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const SAMPLE_BATCH_EXPIRED: ProductBatchDto = {
  ...SAMPLE_BATCH_ACTIVE,
  id: '55555555-5555-4555-8555-555555555555',
  batchNumber: 'BIS-OLD',
  expiryDate: '2026-12-01',
  status: 'EXPIRED',
  isExpired: true,
};

const SAMPLE_ALERTS: InventoryAlertsDto = {
  nearExpiryAlertDays: 15,
  lowStockProducts: [
    {
      id: SAMPLE_PACKAGED.id,
      sku: SAMPLE_PACKAGED.sku,
      nameEn: SAMPLE_PACKAGED.nameEn,
      nameTa: SAMPLE_PACKAGED.nameTa,
      unitLabel: SAMPLE_PACKAGED.unitLabel,
      unitType: 'PACK',
      allowDecimalQty: false,
      trackBatches: true,
      stockQty: '5.000',
      lowStockThreshold: '10.000',
    },
  ],
  nearExpiryBatches: [SAMPLE_BATCH_ACTIVE],
  expiredActiveBatches: [],
};

const SAMPLE_MOVEMENT: InventoryMovementDto = {
  id: '66666666-6666-4666-8666-666666666666',
  productId: SAMPLE_LOOSE.id,
  product: {
    sku: SAMPLE_LOOSE.sku,
    nameEn: SAMPLE_LOOSE.nameEn,
    nameTa: SAMPLE_LOOSE.nameTa,
    unitLabel: 'kg',
    unitType: 'KG',
    allowDecimalQty: true,
  },
  batchId: null,
  batch: null,
  movementType: 'POS_SALE_DEDUCTION',
  quantityDelta: '-1.250',
  stockBefore: '26.750',
  stockAfter: '25.500',
  referenceType: 'POS_SALE',
  referenceId: 'pos-bill-1',
  actorUserId: null,
  note: 'POS weigh-scale checkout',
  createdAt: '2026-12-06T07:30:00.000Z',
};

describe('Admin Inventory React component SSR & bilingual markup checks', () => {
  it('renders InventoryOverviewTab in EN & TA with packaged integer vs loose-weight decimal precision', () => {
    const enHtml = renderToStaticMarkup(
      React.createElement(InventoryOverviewTab, {
        locale: 'en',
        msg: enMessages.inventory,
        alerts: SAMPLE_ALERTS,
        products: [SAMPLE_PACKAGED, SAMPLE_LOOSE],
        catalogProducts: [SAMPLE_PACKAGED, SAMPLE_LOOSE],
        catalogMeta: { page: 1, limit: 15, totalItems: 2, totalPages: 1 },
        catalogQuery: '',
        catalogInStockFilter: '',
        catalogStatusFilter: '',
        loadingAlerts: false,
        loadingCatalog: false,
        sweeping: false,
        sweepBanner: null,
        onCatalogQueryChange: () => {},
        onCatalogInStockChange: () => {},
        onCatalogStatusChange: () => {},
        onCatalogPageChange: () => {},
        onRunExpirySweep: async () => null,
        onNavigateTab: () => {},
      }),
    );

    assert.ok(enHtml.includes('Milk Biscuits'));
    assert.ok(enHtml.includes('5 100g pack'));
    assert.ok(enHtml.includes('25.500 kg'));
    assert.ok(enHtml.includes('₹15.00'));

    const taHtml = renderToStaticMarkup(
      React.createElement(InventoryOverviewTab, {
        locale: 'ta',
        msg: taMessages.inventory,
        alerts: SAMPLE_ALERTS,
        products: [SAMPLE_PACKAGED, SAMPLE_LOOSE],
        catalogProducts: [SAMPLE_PACKAGED, SAMPLE_LOOSE],
        catalogMeta: { page: 1, limit: 15, totalItems: 2, totalPages: 1 },
        catalogQuery: '',
        catalogInStockFilter: '',
        catalogStatusFilter: '',
        loadingAlerts: false,
        loadingCatalog: false,
        sweeping: false,
        sweepBanner: null,
        onCatalogQueryChange: () => {},
        onCatalogInStockChange: () => {},
        onCatalogStatusChange: () => {},
        onCatalogPageChange: () => {},
        onRunExpirySweep: async () => null,
        onNavigateTab: () => {},
      }),
    );

    assert.ok(taHtml.includes('பால் பிஸ்கட்'));
    assert.ok(taHtml.includes('பொன்னி புழுங்கல் அரிசி'));
    assert.ok(taHtml.includes(taMessages.inventory.runExpirySweep));
  });

  it('renders BatchIntakeForm warning when selected product disables batch tracking', () => {
    const html = renderToStaticMarkup(
      React.createElement(BatchIntakeForm, {
        products: [SAMPLE_LOOSE],
        preselectedProductId: SAMPLE_LOOSE.id,
        locale: 'en',
        msg: enMessages.inventory,
        authFetch: NOOP_FETCH,
        onSuccess: async () => {},
        onSwitchToAdjust: () => {},
      }),
    );

    assert.ok(html.includes(enMessages.inventory.batchTrackingDisabledWarning));
    assert.ok(html.includes(enMessages.inventory.receivedDateLabel));
    assert.ok(html.includes(enMessages.inventory.expiryDateLabel));
  });

  it('renders BatchListView guarding EXPIRED batches and MovementHistoryView in Tamil', () => {
    const batchHtml = renderToStaticMarkup(
      React.createElement(BatchListView, {
        products: [SAMPLE_PACKAGED],
        batches: [SAMPLE_BATCH_EXPIRED],
        meta: { page: 1, limit: 20, totalItems: 1, totalPages: 1 },
        filters: { page: 1, limit: 20 },
        loading: false,
        sweeping: false,
        sweepBanner: null,
        locale: 'en',
        msg: enMessages.inventory,
        authFetch: NOOP_FETCH,
        onFiltersChange: () => {},
        onResetFilters: () => {},
        onRunExpirySweep: async () => null,
        onStatusUpdated: async () => {},
        onNavigateTab: () => {},
      }),
    );

    assert.ok(batchHtml.includes('#BIS-OLD'));
    assert.ok(batchHtml.includes('5 100g pack'));
    // Reactivate & Quarantine action buttons must NOT render on terminal EXPIRED batches
    assert.equal(batchHtml.includes(`>${enMessages.inventory.actionSetActive}</button>`), false);
    assert.equal(batchHtml.includes(`>${enMessages.inventory.actionQuarantine}</button>`), false);

    const adjustHtml = renderToStaticMarkup(
      React.createElement(StockAdjustmentForm, {
        products: [SAMPLE_LOOSE],
        preselectedProductId: SAMPLE_LOOSE.id,
        locale: 'ta',
        msg: taMessages.inventory,
        authFetch: NOOP_FETCH,
        onSuccess: async () => {},
      }),
    );

    assert.ok(adjustHtml.includes(taMessages.inventory.directStockBanner));
    assert.ok(adjustHtml.includes('25.500 kg'));
    assert.ok(adjustHtml.includes(taMessages.inventory.reviewAdjustment));

    const movHtml = renderToStaticMarkup(
      React.createElement(MovementHistoryView, {
        products: [SAMPLE_LOOSE],
        movements: [SAMPLE_MOVEMENT],
        meta: { page: 1, limit: 20, totalItems: 1, totalPages: 1 },
        filters: { page: 1, limit: 20, batchId: SAMPLE_BATCH_ACTIVE.id },
        loading: false,
        locale: 'ta',
        msg: taMessages.inventory,
        onFiltersChange: () => {},
        onResetFilters: () => {},
      }),
    );

    assert.ok(movHtml.includes('-1.250'));
    assert.ok(movHtml.includes('26.750 kg'));
    assert.ok(movHtml.includes('25.500 kg'));
    assert.ok(movHtml.includes(taMessages.inventory.movementPOS_SALE_DEDUCTION));
    assert.ok(movHtml.includes(taMessages.inventory.filteredByBatchChip));
  });

  it('renders accessible ConfirmationModal dialog attributes', () => {
    const modalHtml = renderToStaticMarkup(
      React.createElement(ConfirmationModal, {
        open: true,
        title: enMessages.inventory.adjustConfirmTitle,
        description: enMessages.inventory.adjustConfirmBody,
        confirmLabel: enMessages.inventory.confirmAdjustment,
        cancelLabel: enMessages.inventory.cancel,
        onConfirm: () => {},
        onCancel: () => {},
      }),
    );

    assert.ok(modalHtml.includes('role="dialog"'));
    assert.ok(modalHtml.includes('aria-modal="true"'));
    assert.ok(modalHtml.includes(enMessages.inventory.confirmAdjustment));
  });
});
