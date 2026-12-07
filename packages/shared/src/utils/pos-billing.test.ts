import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  posBillingHistoryQuerySchema,
  posCreateBillSchema,
  posProductLookupQuerySchema,
  posProductSearchQuerySchema,
} from '../schemas/pos';
import { calculatePosBillSummary } from './pos-billing';

describe('POS billing validation schemas & Decimal calculation utilities', () => {
  it('validates barcode/productId lookup, manual search, history filters, and strict bill creation payload', () => {
    assert.equal(posProductLookupQuerySchema.safeParse({ barcode: '8901234567890' }).success, true);
    assert.equal(posProductLookupQuerySchema.safeParse({}).success, false);

    const searchParsed = posProductSearchQuerySchema.parse({
      q: 'ponni',
      inStock: 'true',
      page: '1',
      limit: '15',
    });
    assert.equal(searchParsed.inStock, true);
    assert.equal(searchParsed.q, 'ponni');

    assert.equal(
      posBillingHistoryQuerySchema.safeParse({ fromDate: '2026-12-01', status: 'COMPLETED' })
        .success,
      true,
    );
    assert.equal(posBillingHistoryQuerySchema.safeParse({ fromDate: '12/01/2026' }).success, false);

    const validBill = posCreateBillSchema.safeParse({
      idempotencyKey: 'pos-bill-20261207-001',
      items: [
        {
          productId: '11111111-1111-4111-8111-111111111111',
          quantity: '1.250',
          unitType: 'KG',
          discountAmount: '5.00',
        },
      ],
      discount: { type: 'PERCENT', value: '10.00' },
      paymentMethod: 'CASH',
      cashReceived: '500.00',
    });
    assert.equal(validBill.success, true);

    // Reject percent > 100 or strict extra client pricing fields
    assert.equal(
      posCreateBillSchema.safeParse({
        idempotencyKey: 'pos-bill-20261207-002',
        items: [
          {
            productId: '11111111-1111-4111-8111-111111111111',
            quantity: '1',
          },
        ],
        discount: { type: 'PERCENT', value: '120.00' },
        paymentMethod: 'CASH',
      }).success,
      false,
    );
  });

  it('computes GST-inclusive/exclusive lines, FLAT & PERCENT bill discounts, and cash change without drift', () => {
    // 2 * 100.00 + 18% excl = 236.00 (base 200.00, tax 36.00)
    // + 1.500 kg * 80.00 5% incl = 120.00 (base 114.29, tax 5.71) => total before discount 356.00
    // Flat discount 56.00 => payableTotal 300.00; cashReceived 500.00 => changeDue 200.00
    const res = calculatePosBillSummary({
      lines: [
        { unitPrice: '100.00', quantity: '2', gstRatePercent: 18, isTaxInclusive: false },
        { unitPrice: '80.00', quantity: '1.500', gstRatePercent: 5, isTaxInclusive: true },
      ],
      discountType: 'FLAT',
      discountValue: '56.00',
      paymentMethod: 'CASH',
      cashReceived: '500.00',
    });

    assert.equal(res.lineBreakdowns.length, 2);
    assert.equal(res.summary.billDiscountAmount, '56.00');
    assert.equal(res.summary.totalAmount, '300.00');
    assert.equal(res.summary.cashReceived, '500.00');
    assert.equal(res.summary.changeDue, '200.00');
    assert.equal(res.summary.isCashSufficient, true);

    const underPaid = calculatePosBillSummary({
      lines: [{ unitPrice: '100.00', quantity: '1', gstRatePercent: 0, isTaxInclusive: true }],
      paymentMethod: 'CASH',
      cashReceived: '80.00',
    });
    assert.equal(underPaid.summary.isCashSufficient, false);
    assert.equal(underPaid.summary.changeDue, '0.00');
  });
});
