import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  posCreateReturnSchema,
  posReturnHistoryQuerySchema,
  posReturnPreviewSchema,
  posVoidBillSchema,
} from '../schemas/pos';
import { calculatePosReturnSummary, computeSaleItemNetShares } from './pos-returns';

describe('POS returns, discounts, GST reversal & void schemas', () => {
  it('validates return submission confirmation, unique item lines, history filters & void reason schemas', () => {
    const validReturn = {
      idempotencyKey: 'ret-20261207-001',
      items: [
        {
          posSaleItemId: '11111111-1111-4111-8111-111111111111',
          quantity: '1.500',
          disposition: 'SELLABLE',
        },
      ],
      reason: 'Customer brought back unopened rice bag',
      confirmed: true,
    };

    assert.equal(posCreateReturnSchema.safeParse(validReturn).success, true);
    assert.equal(
      posCreateReturnSchema.safeParse({ ...validReturn, confirmed: false }).success,
      false,
    );

    // Reject duplicate sale items in same return request
    assert.equal(
      posCreateReturnSchema.safeParse({
        ...validReturn,
        items: [validReturn.items[0]!, validReturn.items[0]!],
      }).success,
      false,
    );

    assert.equal(
      posReturnPreviewSchema.safeParse({
        items: validReturn.items,
        refundMethod: 'CASH',
      }).success,
      true,
    );

    assert.equal(
      posReturnHistoryQuerySchema.safeParse({ disposition: 'QUARANTINED', fromDate: '2026-12-01' })
        .success,
      true,
    );

    assert.equal(posVoidBillSchema.safeParse({ reason: 'Wrong cashier key entry' }).success, true);
    assert.equal(posVoidBillSchema.safeParse({ reason: 'no' }).success, false);
  });

  it('reconciles repeated partial returns with bill discount & GST reversal to exact original paid total', () => {
    // Sale: 3 packs * 100.00 (5% GST incl => 300.00 pre-bill-discount), minus 10% bill discount => total 270.00, tax 12.86
    const itemA = {
      posSaleItemId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      productId: '11111111-1111-4111-8111-111111111111',
      nameSnapshot: 'Sesame Oil',
      unitSnapshot: '500 ml',
      allowDecimalQty: false,
      purchasedQty: '3.000',
      unitPrice: '100.00',
      lineDiscountAmount: '0.00',
      baseAmount: '285.71',
      taxAmount: '14.29',
      lineTotal: '300.00',
      previouslyReturnedQty: '0.000',
      previouslyRefundedAmount: '0.00',
      previouslyTaxRefundedAmount: '0.00',
      previouslyDiscountRefundedAmount: '0.00',
    };

    const shares = computeSaleItemNetShares({
      saleTotalAmount: '270.00',
      saleDiscountAmount: '30.00',
      saleTaxAmount: '12.86',
      items: [itemA],
    });
    assert.equal(shares[0]?.netPaidTotal, '270.00');

    // First partial return: 1 pack (DAMAGED)
    const partial1 = calculatePosReturnSummary({
      saleTotalAmount: '270.00',
      saleDiscountAmount: '30.00',
      saleTaxAmount: '12.86',
      saleAlreadyRefundedAmount: '0.00',
      originalItems: [itemA],
      returnItems: [{ posSaleItemId: itemA.posSaleItemId, quantity: '1', disposition: 'DAMAGED' }],
    });
    assert.equal(partial1.totalRefundAmount, '90.00');
    assert.equal(partial1.taxAmount, '4.29');
    assert.equal(partial1.discountAmount, '10.00');
    assert.equal(partial1.lines[0]?.restoredQty, '0.000');
    assert.equal(partial1.lines[0]?.nonSellableQty, '1.000');

    // Second partial return: remaining 2 packs (SELLABLE)
    const itemAAfter1 = {
      ...itemA,
      previouslyReturnedQty: '1.000',
      previouslyRefundedAmount: partial1.totalRefundAmount,
      previouslyTaxRefundedAmount: partial1.taxAmount,
      previouslyDiscountRefundedAmount: partial1.discountAmount,
    };

    const partial2 = calculatePosReturnSummary({
      saleTotalAmount: '270.00',
      saleDiscountAmount: '30.00',
      saleTaxAmount: '12.86',
      saleAlreadyRefundedAmount: partial1.totalRefundAmount,
      originalItems: [itemAAfter1],
      returnItems: [{ posSaleItemId: itemA.posSaleItemId, quantity: '2', disposition: 'SELLABLE' }],
    });

    assert.equal(partial2.totalRefundAmount, '180.00'); // 90.00 + 180.00 === 270.00 exact
    assert.equal(partial2.taxAmount, '8.57'); // 4.29 + 8.57 === 12.86 exact
    assert.equal(partial2.discountAmount, '20.00'); // 10.00 + 20.00 === 30.00 exact

    // Reject returning 0.5 of packaged product or exceeding remaining quantity
    assert.throws(() =>
      calculatePosReturnSummary({
        saleTotalAmount: '270.00',
        saleDiscountAmount: '30.00',
        saleTaxAmount: '12.86',
        saleAlreadyRefundedAmount: '0.00',
        originalItems: [itemA],
        returnItems: [
          { posSaleItemId: itemA.posSaleItemId, quantity: '1.5', disposition: 'SELLABLE' },
        ],
      }),
    );

    assert.throws(() =>
      calculatePosReturnSummary({
        saleTotalAmount: '270.00',
        saleDiscountAmount: '30.00',
        saleTaxAmount: '12.86',
        saleAlreadyRefundedAmount: '90.00',
        originalItems: [itemAAfter1],
        returnItems: [
          { posSaleItemId: itemA.posSaleItemId, quantity: '3', disposition: 'SELLABLE' },
        ],
      }),
    );
  });
});
