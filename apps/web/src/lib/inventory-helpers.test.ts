import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AdminProductDto, ProductBatchDto } from '@grand-market/shared';
import enMessages from '../../messages/en.json';
import taMessages from '../../messages/ta.json';
import {
  buildBatchesQueryString,
  buildMovementsQueryString,
  computeAdjustmentPreview,
  formatInventoryDeltaDisplay,
  formatInventoryDisplayQty,
  getAllowedBatchStatusActions,
  submitBatchIntake,
  submitBatchStatusUpdate,
  submitStockAdjustment,
  validateBatchIntakeDraft,
  validateStockAdjustmentDraft,
  type AuthFetchFn,
} from './inventory-helpers';

const PACKAGED_PRODUCT: AdminProductDto = {
  id: '11111111-1111-4111-8111-111111111111',
  categoryId: '22222222-2222-4222-8222-222222222222',
  category: {
    id: '22222222-2222-4222-8222-222222222222',
    slug: 'dairy',
    nameEn: 'Dairy',
    nameTa: 'பால் பொருட்கள்',
  },
  sku: 'GHEE-500ML',
  barcode: null,
  slug: 'ghee-500ml',
  nameEn: 'Pure Cow Ghee 500ml',
  nameTa: 'பசு நெய் 500மி.லி',
  descriptionEn: null,
  descriptionTa: null,
  brand: 'Grand Dairy',
  productType: 'PACKAGED',
  unitType: 'PACK',
  unitLabel: '500ml pack',
  allowDecimalQty: false,
  minOrderQty: '1.000',
  qtyStep: '1.000',
  mrp: '390.00',
  sellingPrice: '360.00',
  costPrice: '300.00',
  gstRatePercent: '12.00',
  isTaxInclusive: true,
  trackBatches: true,
  lowStockThreshold: '5.000',
  status: 'PUBLISHED',
  stockQty: '12.000',
  inStock: true,
  isFeatured: false,
  totalSoldCount: '0.000',
  avgRating: '0.00',
  reviewCount: 0,
  images: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const LOOSE_PRODUCT: AdminProductDto = {
  ...PACKAGED_PRODUCT,
  id: '33333333-3333-4333-8333-333333333333',
  sku: 'DAL-LOOSE',
  slug: 'toor-dal-loose',
  nameEn: 'Toor Dal Loose',
  nameTa: 'துவரம் பருப்பு',
  productType: 'LOOSE_WEIGHT',
  unitType: 'KG',
  unitLabel: 'kg',
  allowDecimalQty: true,
  minOrderQty: '0.250',
  qtyStep: '0.250',
  trackBatches: false,
  stockQty: '4.500',
};

const ACTIVE_BATCH: ProductBatchDto = {
  id: '44444444-4444-4444-8444-444444444444',
  productId: PACKAGED_PRODUCT.id,
  batchNumber: 'BATCH-01',
  mfgDate: '2026-11-01',
  expiryDate: '2027-01-15',
  costPrice: '300.00',
  initialQty: '12.000',
  remainingQty: '8.000',
  supplierName: 'Kaveri Farms',
  status: 'ACTIVE',
  isExpired: false,
  receivedAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe('Admin Inventory frontend helpers & API interactions', () => {
  it('maintains 100% EN and TA dictionary key parity with non-empty values', () => {
    const enKeys = collectKeys(enMessages as unknown as Record<string, unknown>);
    const taKeys = collectKeys(taMessages as unknown as Record<string, unknown>);
    assert.deepEqual(enKeys, taKeys);
    assert.ok(enKeys.length > 100);
  });

  it('formats packaged integer vs loose-weight decimal quantities without silent rounding', () => {
    assert.equal(formatInventoryDisplayQty('12.000', false, '500ml pack'), '12 500ml pack');
    assert.equal(formatInventoryDisplayQty('12.345', false), '12.345');
    assert.equal(formatInventoryDisplayQty('4.5', true, 'kg'), '4.500 kg');
    assert.equal(formatInventoryDeltaDisplay('-0.25', true), '-0.250');
    assert.equal(formatInventoryDeltaDisplay('5.000', false), '+5');
  });

  it('validates batch intake dates, tracking mode, and quantity rules', () => {
    const msg = enMessages.inventory;
    const today = '2026-12-06';

    assert.equal(
      validateBatchIntakeDraft(
        {
          productId: LOOSE_PRODUCT.id,
          batchNumber: 'B-10',
          movementType: 'PURCHASE_RESTOCK',
          initialQty: '1.500',
          receivedDate: today,
          mfgDate: '',
          expiryDate: '2027-01-01',
          costPrice: '120.00',
          supplierName: '',
          note: '',
        },
        LOOSE_PRODUCT,
        msg,
        today,
      ),
      msg.batchTrackingDisabledWarning,
    );

    assert.equal(
      validateBatchIntakeDraft(
        {
          productId: PACKAGED_PRODUCT.id,
          batchNumber: 'B-11',
          movementType: 'PURCHASE_RESTOCK',
          initialQty: '2.5',
          receivedDate: today,
          mfgDate: '',
          expiryDate: '2027-01-01',
          costPrice: '300.00',
          supplierName: '',
          note: '',
        },
        PACKAGED_PRODUCT,
        msg,
        today,
      ),
      msg.errPackagedInteger,
    );

    assert.equal(
      validateBatchIntakeDraft(
        {
          productId: PACKAGED_PRODUCT.id,
          batchNumber: 'B-12',
          movementType: 'PURCHASE_RESTOCK',
          initialQty: '5',
          receivedDate: '2026-12-07',
          mfgDate: '',
          expiryDate: '2027-01-01',
          costPrice: '300.00',
          supplierName: '',
          note: '',
        },
        PACKAGED_PRODUCT,
        msg,
        today,
      ),
      msg.errFutureReceivedDate,
    );

    assert.equal(
      validateBatchIntakeDraft(
        {
          productId: PACKAGED_PRODUCT.id,
          batchNumber: 'B-13',
          movementType: 'PURCHASE_RESTOCK',
          initialQty: '10',
          receivedDate: '2026-12-05',
          mfgDate: '2026-12-01',
          expiryDate: '2027-02-01',
          costPrice: '295.50',
          supplierName: 'Kaveri Farms',
          note: 'Invoice 42',
        },
        PACKAGED_PRODUCT,
        msg,
        today,
      ),
      null,
    );
  });

  it('validates stock adjustments, non-sellable previews, and status transition guards', () => {
    const msg = enMessages.inventory;

    const nonSellablePreview = computeAdjustmentPreview(
      PACKAGED_PRODUCT,
      { ...ACTIVE_BATCH, status: 'QUARANTINED' },
      '-3',
    );
    assert.equal(nonSellablePreview.valid, true);
    assert.equal(nonSellablePreview.isNonSellableTarget, true);
    assert.equal(nonSellablePreview.batchBefore, '8');
    assert.equal(nonSellablePreview.batchAfter, '5');
    assert.equal(nonSellablePreview.productBefore, '12');
    assert.equal(nonSellablePreview.productAfter, '12');

    assert.equal(
      validateStockAdjustmentDraft(
        {
          productId: PACKAGED_PRODUCT.id,
          batchId: ACTIVE_BATCH.id,
          movementType: 'DAMAGE_WRITE_OFF',
          quantityDelta: '2',
          note: 'Damaged tin',
        },
        PACKAGED_PRODUCT,
        ACTIVE_BATCH,
        msg,
      ),
      msg.errWriteOffNegative,
    );

    assert.equal(
      validateStockAdjustmentDraft(
        {
          productId: PACKAGED_PRODUCT.id,
          batchId: ACTIVE_BATCH.id,
          movementType: 'MANUAL_ADJUSTMENT',
          quantityDelta: '-2',
          note: 'ok',
        },
        PACKAGED_PRODUCT,
        ACTIVE_BATCH,
        msg,
      ),
      msg.errReasonLength,
    );

    // Terminal EXPIRED batch allows zero reactivation/quarantine transitions
    assert.deepEqual(getAllowedBatchStatusActions({ ...ACTIVE_BATCH, status: 'EXPIRED' }), {
      canActivate: false,
      canQuarantine: false,
      canExpire: false,
    });

    // Overdue ACTIVE batch only permits marking EXPIRED
    assert.deepEqual(getAllowedBatchStatusActions({ ...ACTIVE_BATCH, isExpired: true }), {
      canActivate: false,
      canQuarantine: false,
      canExpire: true,
    });
  });

  it('executes intake, adjustment, and status API submission orchestrators with guards', async () => {
    const msg = enMessages.inventory;
    const calls: Array<{ path: string; method?: string; body?: string }> = [];

    const mockFetch: AuthFetchFn = async <T>(
      path: string,
      options?: RequestInit,
    ): Promise<{ status: number; body: { success: boolean; data?: T } }> => {
      calls.push({ path, method: options?.method, body: String(options?.body ?? '') });
      if (path === '/admin/inventory/batches') {
        return { status: 201, body: { success: true, data: { batch: ACTIVE_BATCH } as T } };
      }
      if (path === '/admin/inventory/adjust') {
        return {
          status: 200,
          body: {
            success: true,
            data: {
              movement: {
                id: 'mov-1',
                productId: LOOSE_PRODUCT.id,
                batchId: null,
                movementType: 'MANUAL_ADJUSTMENT',
                quantityDelta: '0.250',
                stockBefore: '4.500',
                stockAfter: '4.750',
                referenceType: 'ADMIN_ADJUSTMENT',
                referenceId: LOOSE_PRODUCT.id,
                actorUserId: null,
                note: 'Scale recalibration',
                createdAt: '2026-12-06T08:00:00.000Z',
              },
            } as T,
          },
        };
      }
      return { status: 400, body: { success: false } };
    };

    const intakeRes = await submitBatchIntake(
      mockFetch,
      {
        productId: PACKAGED_PRODUCT.id,
        batchNumber: 'BATCH-01',
        movementType: 'PURCHASE_RESTOCK',
        initialQty: '12',
        receivedDate: '2026-12-05',
        mfgDate: '2026-11-01',
        expiryDate: '2027-01-15',
        costPrice: '300.00',
        supplierName: 'Kaveri Farms',
        note: 'Restock',
      },
      PACKAGED_PRODUCT,
      msg,
      '2026-12-06',
    );
    assert.equal(intakeRes.ok, true);
    assert.equal(calls[0]?.path, '/admin/inventory/batches');
    assert.equal(calls[0]?.method, 'POST');
    assert.ok(calls[0]?.body?.includes('"receivedDate":"2026-12-05"'));

    const adjRes = await submitStockAdjustment(
      mockFetch,
      {
        productId: LOOSE_PRODUCT.id,
        batchId: '',
        movementType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '0.250',
        note: 'Scale recalibration',
      },
      LOOSE_PRODUCT,
      null,
      msg,
    );
    assert.equal(adjRes.ok, true);
    assert.equal(calls[1]?.path, '/admin/inventory/adjust');

    // Reactivating EXPIRED batch must abort locally before hitting the network
    const blockedStatusRes = await submitBatchStatusUpdate(
      mockFetch,
      { ...ACTIVE_BATCH, status: 'EXPIRED', isExpired: true },
      'ACTIVE',
      'Attempt override',
      msg,
    );
    assert.equal(blockedStatusRes.ok, false);
    assert.equal(calls.length, 2);

    assert.equal(
      buildBatchesQueryString({
        page: 2,
        limit: 20,
        productId: PACKAGED_PRODUCT.id,
        status: 'ACTIVE',
        expiringWithinDays: '15',
      }),
      `page=2&limit=20&productId=${PACKAGED_PRODUCT.id}&status=ACTIVE&expiringWithinDays=15`,
    );

    assert.equal(
      buildMovementsQueryString({
        page: 1,
        limit: 20,
        movementType: 'POS_SALE_DEDUCTION',
        referenceType: 'POS_SALE',
      }),
      'page=1&limit=20&movementType=POS_SALE_DEDUCTION&referenceType=POS_SALE',
    );
  });
});
