import Decimal from 'decimal.js';
import type { PosReturnDisposition } from '../types/enums';
import { roundMoney, toDecimal, toMoneyString, toQtyString, type DecimalInput } from './money';

export interface OriginalSaleItemFinancialInput {
  posSaleItemId: string;
  productId: string;
  nameSnapshot: string;
  unitSnapshot: string;
  allowDecimalQty: boolean;
  purchasedQty: DecimalInput;
  unitPrice: DecimalInput;
  lineDiscountAmount: DecimalInput;
  baseAmount: DecimalInput;
  taxAmount: DecimalInput;
  lineTotal: DecimalInput;
  previouslyReturnedQty: DecimalInput;
  previouslyRefundedAmount: DecimalInput;
  previouslyTaxRefundedAmount: DecimalInput;
  previouslyDiscountRefundedAmount: DecimalInput;
}

export interface ComputedOriginalItemShare {
  posSaleItemId: string;
  netPaidTotal: string;
  netDiscountTotal: string;
  netTaxTotal: string;
  netBaseTotal: string;
  remainingQty: string;
  remainingRefundableAmount: string;
}

export interface RequestedReturnLineInput {
  posSaleItemId: string;
  quantity: DecimalInput;
  disposition: PosReturnDisposition;
}

export interface ComputedReturnLineFinancial {
  posSaleItemId: string;
  productId: string;
  nameSnapshot: string;
  unitSnapshot: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  baseAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  taxAmount: string;
  lineRefundTotal: string;
  disposition: PosReturnDisposition;
  restoredQty: string;
  nonSellableQty: string;
}

export interface PosReturnCalculationResult {
  lines: ComputedReturnLineFinancial[];
  subtotal: string;
  discountAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  taxAmount: string;
  totalRefundAmount: string;
}

/**
 * Allocates the original sale's net paid total, GST, and discounts deterministically across each line item
 * so full and repeated partial returns reconcile strictly to the original persisted invoice totals.
 */
export function computeSaleItemNetShares(input: {
  saleTotalAmount: DecimalInput;
  saleDiscountAmount: DecimalInput;
  saleTaxAmount: DecimalInput;
  items: OriginalSaleItemFinancialInput[];
}): ComputedOriginalItemShare[] {
  const saleTotal = roundMoney(input.saleTotalAmount);
  const saleDiscount = roundMoney(input.saleDiscountAmount);
  const saleTax = roundMoney(input.saleTaxAmount);

  if (input.items.length === 0) {
    return [];
  }

  let preBillLineTotalSum = new Decimal(0);
  let lineDiscountSum = new Decimal(0);
  for (const item of input.items) {
    preBillLineTotalSum = preBillLineTotalSum.plus(roundMoney(item.lineTotal));
    lineDiscountSum = lineDiscountSum.plus(roundMoney(item.lineDiscountAmount));
  }

  const billLevelDiscount = Decimal.max(new Decimal(0), saleDiscount.minus(lineDiscountSum));
  const useExactSnapshot =
    billLevelDiscount.isZero() && roundMoney(preBillLineTotalSum).equals(saleTotal);

  const shares: ComputedOriginalItemShare[] = [];
  let accumTotal = new Decimal(0);
  let accumTax = new Decimal(0);
  let accumDiscount = new Decimal(0);

  for (let i = 0; i < input.items.length; i++) {
    const item = input.items[i]!;
    const isLast = i === input.items.length - 1;
    const itemPreBillTotal = roundMoney(item.lineTotal);
    const itemLineDiscount = roundMoney(item.lineDiscountAmount);
    const itemWeight = preBillLineTotalSum.gt(0)
      ? itemPreBillTotal.dividedBy(preBillLineTotalSum)
      : new Decimal(1).dividedBy(input.items.length);

    let netTotal: Decimal;
    let netTax: Decimal;
    let netDiscount: Decimal;

    if (useExactSnapshot) {
      netTotal = roundMoney(item.lineTotal);
      netTax = roundMoney(item.taxAmount);
      netDiscount = itemLineDiscount;
    } else if (isLast) {
      netTotal = Decimal.max(new Decimal(0), roundMoney(saleTotal.minus(accumTotal)));
      netTax = Decimal.max(new Decimal(0), roundMoney(saleTax.minus(accumTax)));
      netDiscount = Decimal.max(new Decimal(0), roundMoney(saleDiscount.minus(accumDiscount)));
    } else {
      netTotal = roundMoney(saleTotal.times(itemWeight));
      netTax = roundMoney(saleTax.times(itemWeight));
      netDiscount = roundMoney(itemLineDiscount.plus(billLevelDiscount.times(itemWeight)));
    }

    accumTotal = accumTotal.plus(netTotal);
    accumTax = accumTax.plus(netTax);
    accumDiscount = accumDiscount.plus(netDiscount);

    const netBase = roundMoney(netTotal.minus(netTax));
    const purchased = toDecimal(item.purchasedQty);
    const returned = toDecimal(item.previouslyReturnedQty);
    const remainingQty = Decimal.max(new Decimal(0), purchased.minus(returned));
    const prevRefunded = roundMoney(item.previouslyRefundedAmount);
    const remainingRefundable = Decimal.max(new Decimal(0), netTotal.minus(prevRefunded));

    shares.push({
      posSaleItemId: item.posSaleItemId,
      netPaidTotal: toMoneyString(netTotal),
      netDiscountTotal: toMoneyString(netDiscount),
      netTaxTotal: toMoneyString(netTax),
      netBaseTotal: toMoneyString(netBase),
      remainingQty: toQtyString(remainingQty),
      remainingRefundableAmount: toMoneyString(remainingRefundable),
    });
  }

  return shares;
}

/**
 * Calculates per-item and bill-level return refund amounts, GST reversal, discount allocation,
 * and inventory restoration/non-sellable split from original persisted sale snapshots only.
 */
export function calculatePosReturnSummary(input: {
  saleTotalAmount: DecimalInput;
  saleDiscountAmount: DecimalInput;
  saleTaxAmount: DecimalInput;
  saleAlreadyRefundedAmount: DecimalInput;
  originalItems: OriginalSaleItemFinancialInput[];
  returnItems: RequestedReturnLineInput[];
}): PosReturnCalculationResult {
  const shares = computeSaleItemNetShares({
    saleTotalAmount: input.saleTotalAmount,
    saleDiscountAmount: input.saleDiscountAmount,
    saleTaxAmount: input.saleTaxAmount,
    items: input.originalItems,
  });

  const itemById = new Map(input.originalItems.map((i) => [i.posSaleItemId, i]));
  const shareById = new Map(shares.map((s) => [s.posSaleItemId, s]));

  const lines: ComputedReturnLineFinancial[] = [];
  let subtotal = new Decimal(0);
  let discountAmount = new Decimal(0);
  let cgstAmount = new Decimal(0);
  let sgstAmount = new Decimal(0);
  let taxAmount = new Decimal(0);
  let totalRefundAmount = new Decimal(0);

  for (const req of input.returnItems) {
    const orig = itemById.get(req.posSaleItemId);
    const share = shareById.get(req.posSaleItemId);
    if (!orig || !share) {
      throw new Error(`Sale item "${req.posSaleItemId}" does not belong to this bill.`);
    }

    const reqQty = toDecimal(req.quantity);
    if (reqQty.lte(0)) {
      throw new Error('Return quantity must be greater than zero.');
    }
    if (!orig.allowDecimalQty && !reqQty.isInteger()) {
      throw new Error(
        `Packaged item "${orig.nameSnapshot}" requires a whole-number return quantity.`,
      );
    }

    const remainingQty = toDecimal(share.remainingQty);
    if (reqQty.gt(remainingQty)) {
      throw new Error(
        `Requested return qty (${toQtyString(reqQty)}) exceeds remaining returnable qty (${toQtyString(remainingQty)}) for "${orig.nameSnapshot}".`,
      );
    }

    const origQty = toDecimal(orig.purchasedQty);
    const netTotal = toDecimal(share.netPaidTotal);
    const netTax = toDecimal(share.netTaxTotal);
    const netDiscount = toDecimal(share.netDiscountTotal);

    const prevRefunded = roundMoney(orig.previouslyRefundedAmount);
    const prevTaxRefunded = roundMoney(orig.previouslyTaxRefundedAmount);
    const prevDiscountRefunded = roundMoney(orig.previouslyDiscountRefundedAmount);

    let lineRefundTotal: Decimal;
    let lineTax: Decimal;
    let lineDiscount: Decimal;

    if (reqQty.equals(remainingQty)) {
      lineRefundTotal = Decimal.max(new Decimal(0), roundMoney(netTotal.minus(prevRefunded)));
      lineTax = Decimal.max(new Decimal(0), roundMoney(netTax.minus(prevTaxRefunded)));
      lineDiscount = Decimal.max(
        new Decimal(0),
        roundMoney(netDiscount.minus(prevDiscountRefunded)),
      );
    } else {
      const ratio = reqQty.dividedBy(origQty);
      const maxRemRefund = Decimal.max(new Decimal(0), roundMoney(netTotal.minus(prevRefunded)));
      const maxRemTax = Decimal.max(new Decimal(0), roundMoney(netTax.minus(prevTaxRefunded)));
      const maxRemDisc = Decimal.max(
        new Decimal(0),
        roundMoney(netDiscount.minus(prevDiscountRefunded)),
      );

      lineRefundTotal = Decimal.min(maxRemRefund, roundMoney(netTotal.times(ratio)));
      lineTax = Decimal.min(maxRemTax, roundMoney(netTax.times(ratio)));
      lineDiscount = Decimal.min(maxRemDisc, roundMoney(netDiscount.times(ratio)));
    }

    // Ensure GST reversal never exceeds line refund total
    lineTax = Decimal.min(lineTax, lineRefundTotal);
    const lineCgst = roundMoney(lineTax.dividedBy(2));
    const lineSgst = roundMoney(lineTax.minus(lineCgst));
    const lineBase = Decimal.max(new Decimal(0), roundMoney(lineRefundTotal.minus(lineTax)));

    const isSellable = req.disposition === 'SELLABLE';
    const qtyNormalized = toQtyString(reqQty);

    lines.push({
      posSaleItemId: orig.posSaleItemId,
      productId: orig.productId,
      nameSnapshot: orig.nameSnapshot,
      unitSnapshot: orig.unitSnapshot,
      quantity: qtyNormalized,
      unitPrice: toMoneyString(orig.unitPrice),
      discountAmount: toMoneyString(lineDiscount),
      baseAmount: toMoneyString(lineBase),
      cgstAmount: toMoneyString(lineCgst),
      sgstAmount: toMoneyString(lineSgst),
      taxAmount: toMoneyString(lineTax),
      lineRefundTotal: toMoneyString(lineRefundTotal),
      disposition: req.disposition,
      restoredQty: isSellable ? qtyNormalized : '0.000',
      nonSellableQty: isSellable ? '0.000' : qtyNormalized,
    });

    subtotal = subtotal.plus(lineBase);
    discountAmount = discountAmount.plus(lineDiscount);
    cgstAmount = cgstAmount.plus(lineCgst);
    sgstAmount = sgstAmount.plus(lineSgst);
    taxAmount = taxAmount.plus(lineTax);
    totalRefundAmount = totalRefundAmount.plus(lineRefundTotal);
  }

  const maxSaleRefundable = Decimal.max(
    new Decimal(0),
    roundMoney(input.saleTotalAmount).minus(roundMoney(input.saleAlreadyRefundedAmount)),
  );
  if (roundMoney(totalRefundAmount).gt(maxSaleRefundable)) {
    throw new Error(
      `Total refund (${toMoneyString(totalRefundAmount)}) exceeds remaining eligible paid amount (${toMoneyString(maxSaleRefundable)}).`,
    );
  }

  return {
    lines,
    subtotal: toMoneyString(subtotal),
    discountAmount: toMoneyString(discountAmount),
    cgstAmount: toMoneyString(cgstAmount),
    sgstAmount: toMoneyString(sgstAmount),
    taxAmount: toMoneyString(taxAmount),
    totalRefundAmount: toMoneyString(totalRefundAmount),
  };
}
