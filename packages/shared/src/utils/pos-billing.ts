import Decimal from 'decimal.js';
import type { DiscountType, PosPaymentMethod } from '../types/enums';
import type { PosBillSummaryDto } from '../types/pos';
import {
  calculateLineTax,
  roundMoney,
  toDecimal,
  toMoneyString,
  type DecimalInput,
  type LineTaxBreakdown,
  type LineTaxInput,
} from './money';

export interface PosBillSummaryInput {
  lines: LineTaxInput[];
  discountType?: DiscountType;
  discountValue?: DecimalInput;
  paymentMethod?: PosPaymentMethod;
  cashReceived?: DecimalInput;
  hasBlockingStockIssues?: boolean;
}

export interface PosBillCalculationResult {
  lineBreakdowns: LineTaxBreakdown[];
  summary: PosBillSummaryDto;
}

/**
 * Computes deterministic INR POS bill pricing using Decimal.js:
 * - Calculates line taxes via calculateLineTax (handles MRP GST-inclusive & GST-exclusive slabs).
 * - Applies bill-level FLAT or PERCENT discount safely (clamped to itemsTotal, scaling GST proportionally).
 * - Computes cash change due cleanly when paymentMethod === 'CASH' and cashReceived is provided.
 */
export function calculatePosBillSummary(input: PosBillSummaryInput): PosBillCalculationResult {
  const lineBreakdowns = input.lines.map(calculateLineTax);

  let subtotal = new Decimal(0);
  let lineDiscountAmount = new Decimal(0);
  let cgstAmount = new Decimal(0);
  let sgstAmount = new Decimal(0);
  let taxAmount = new Decimal(0);
  let itemsTotalBeforeBillDiscount = new Decimal(0);

  for (const line of lineBreakdowns) {
    subtotal = subtotal.plus(toDecimal(line.baseAmount));
    lineDiscountAmount = lineDiscountAmount.plus(toDecimal(line.discountAmount));
    cgstAmount = cgstAmount.plus(toDecimal(line.cgstAmount));
    sgstAmount = sgstAmount.plus(toDecimal(line.sgstAmount));
    taxAmount = taxAmount.plus(toDecimal(line.taxAmount));
    itemsTotalBeforeBillDiscount = itemsTotalBeforeBillDiscount.plus(toDecimal(line.lineTotal));
  }

  const discountType: DiscountType = input.discountType ?? 'NONE';
  const rawDiscountVal =
    input.discountValue !== undefined ? roundMoney(input.discountValue) : new Decimal(0);
  if (rawDiscountVal.isNegative()) {
    throw new Error('POS discount value cannot be negative.');
  }

  let billDiscountAmount = new Decimal(0);
  if (itemsTotalBeforeBillDiscount.gt(0)) {
    if (discountType === 'FLAT') {
      billDiscountAmount = Decimal.min(rawDiscountVal, itemsTotalBeforeBillDiscount);
    } else if (discountType === 'PERCENT') {
      if (rawDiscountVal.gt(100)) {
        throw new Error('Percentage discount cannot exceed 100%.');
      }
      billDiscountAmount = roundMoney(
        itemsTotalBeforeBillDiscount.times(rawDiscountVal).dividedBy(100),
      );
      billDiscountAmount = Decimal.min(billDiscountAmount, itemsTotalBeforeBillDiscount);
    }
  }

  // Scale subtotal & GST proportionally when a bill-level discount applies so taxable base + tax stays consistent
  let adjustedSubtotal = roundMoney(subtotal);
  let adjustedTax = roundMoney(taxAmount);
  let adjustedCgst = roundMoney(cgstAmount);
  let adjustedSgst = roundMoney(sgstAmount);

  const payableTotal = roundMoney(itemsTotalBeforeBillDiscount.minus(billDiscountAmount));

  if (billDiscountAmount.gt(0) && itemsTotalBeforeBillDiscount.gt(0)) {
    const ratio = payableTotal.dividedBy(itemsTotalBeforeBillDiscount);
    adjustedTax = roundMoney(taxAmount.times(ratio));
    adjustedCgst = roundMoney(adjustedTax.dividedBy(2));
    adjustedSgst = roundMoney(adjustedTax.minus(adjustedCgst));
    adjustedSubtotal = roundMoney(payableTotal.minus(adjustedTax));
  }

  const totalDiscountAmount = roundMoney(lineDiscountAmount.plus(billDiscountAmount));
  const roundOff = new Decimal(0);
  const totalAmount = roundMoney(payableTotal.plus(roundOff));
  const paymentMethod: PosPaymentMethod = input.paymentMethod ?? 'CASH';

  let cashReceivedStr: string | null = null;
  let changeDueStr: string | null = null;
  let isCashSufficient = true;

  if (paymentMethod === 'CASH' && input.cashReceived !== undefined) {
    const receivedDec = roundMoney(input.cashReceived);
    if (receivedDec.isNegative()) {
      throw new Error('Cash received cannot be negative.');
    }
    cashReceivedStr = toMoneyString(receivedDec);
    if (receivedDec.lt(totalAmount)) {
      isCashSufficient = false;
      changeDueStr = '0.00';
    } else {
      isCashSufficient = true;
      changeDueStr = toMoneyString(receivedDec.minus(totalAmount));
    }
  }

  return {
    lineBreakdowns,
    summary: {
      itemCount: lineBreakdowns.length,
      subtotal: toMoneyString(adjustedSubtotal),
      lineDiscountAmount: toMoneyString(lineDiscountAmount),
      billDiscountType: discountType,
      billDiscountValue: discountType === 'NONE' ? '0.00' : toMoneyString(rawDiscountVal),
      billDiscountAmount: toMoneyString(billDiscountAmount),
      totalDiscountAmount: toMoneyString(totalDiscountAmount),
      cgstAmount: toMoneyString(adjustedCgst),
      sgstAmount: toMoneyString(adjustedSgst),
      taxAmount: toMoneyString(adjustedTax),
      roundOff: toMoneyString(roundOff),
      totalAmount: toMoneyString(totalAmount),
      paymentMethod,
      paymentStatus: calculatePosPaymentStatus(paymentMethod),
      cashReceived: cashReceivedStr,
      changeDue: changeDueStr,
      isCashSufficient,
      hasBlockingStockIssues: Boolean(input.hasBlockingStockIssues),
    },
  };
}

/**
 * Computes initial PaymentStatus for POS sales:
 * - CASH is paid immediately at the register (`PAID`).
 * - CARD and UPI without external gateway settlement remain honest `PENDING` until reconciled/verified.
 */
export function calculatePosPaymentStatus(paymentMethod: PosPaymentMethod): 'PAID' | 'PENDING' {
  return paymentMethod === 'CASH' ? 'PAID' : 'PENDING';
}

export interface PosShiftCashInput {
  openingCash: DecimalInput;
  cashSalesTotal: DecimalInput;
  cashInTotal: DecimalInput;
  cashOutTotal: DecimalInput;
  refundsTotal: DecimalInput;
}

/**
 * Computes expected drawer cash deterministically:
 * expectedCash = openingCash + cashSalesTotal + cashInTotal - cashOutTotal - refundsTotal
 */
export function calculateExpectedShiftCash(input: PosShiftCashInput): string {
  const expected = roundMoney(input.openingCash)
    .plus(roundMoney(input.cashSalesTotal))
    .plus(roundMoney(input.cashInTotal))
    .minus(roundMoney(input.cashOutTotal))
    .minus(roundMoney(input.refundsTotal));
  return toMoneyString(expected);
}

/**
 * Computes closing cash variance deterministically:
 * variance = countedCash - expectedCash
 */
export function calculateShiftVariance(
  expectedCash: DecimalInput,
  countedCash: DecimalInput,
): string {
  const variance = roundMoney(countedCash).minus(roundMoney(expectedCash));
  return toMoneyString(variance);
}

/**
 * Computes effective percentage discount over the pre-discount gross amount (totalAmount + totalDiscountAmount).
 */
export function computeEffectivePosDiscountPercent(
  totalDiscountAmount: DecimalInput,
  payableTotalAmount: DecimalInput,
): string {
  const discountDec = roundMoney(totalDiscountAmount);
  if (discountDec.lte(0)) {
    return '0.00';
  }
  const grossDec = roundMoney(payableTotalAmount).plus(discountDec);
  if (grossDec.lte(0)) {
    return '0.00';
  }
  return toMoneyString(discountDec.times(100).dividedBy(grossDec));
}
