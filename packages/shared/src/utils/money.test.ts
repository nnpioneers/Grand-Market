import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addMoney, calculateLineTax, formatINR, toMoneyString, toQtyString } from './money';

describe('Decimal-safe INR & GST financial utilities', () => {
  it('avoids IEEE-754 floating-point drift on sums and products', () => {
    assert.equal(addMoney('0.10', '0.20'), '0.30');
    assert.equal(toMoneyString('19.995'), '20.00');
    assert.equal(toQtyString('0.3756'), '0.376');
  });

  it('formats INR with Indian digit grouping', () => {
    assert.equal(formatINR('125430.5'), '₹1,25,430.50');
    assert.equal(formatINR('499'), '₹499.00');
    assert.equal(formatINR('-25.5'), '-₹25.50');
  });

  it('computes GST-exclusive 18% tax for packaged items', () => {
    const result = calculateLineTax({
      unitPrice: '100.00',
      quantity: '2',
      gstRatePercent: 18,
      isTaxInclusive: false,
    });

    assert.deepEqual(result, {
      grossAmount: '200.00',
      discountAmount: '0.00',
      baseAmount: '200.00',
      cgstAmount: '18.00',
      sgstAmount: '18.00',
      taxAmount: '36.00',
      lineTotal: '236.00',
    });
  });

  it('computes GST-inclusive 5% tax for loose weight groceries without losing paise', () => {
    const result = calculateLineTax({
      unitPrice: '80.00',
      quantity: '0.375',
      gstRatePercent: 5,
      isTaxInclusive: true,
    });

    // 80 * 0.375 = 30.00 inclusive; base = 30 / 1.05 = 28.57, tax = 1.43 (CGST 0.72 + SGST 0.71)
    assert.equal(result.grossAmount, '30.00');
    assert.equal(result.baseAmount, '28.57');
    assert.equal(result.taxAmount, '1.43');
    assert.equal(result.cgstAmount, '0.72');
    assert.equal(result.sgstAmount, '0.71');
    assert.equal(result.lineTotal, '30.00');
  });

  it('handles 0% GST slab and line discounts accurately', () => {
    const result = calculateLineTax({
      unitPrice: '150.00',
      quantity: '1',
      gstRatePercent: 0,
      isTaxInclusive: true,
      discountAmount: '15.00',
    });

    assert.deepEqual(result, {
      grossAmount: '150.00',
      discountAmount: '15.00',
      baseAmount: '135.00',
      cgstAmount: '0.00',
      sgstAmount: '0.00',
      taxAmount: '0.00',
      lineTotal: '135.00',
    });
  });
});
