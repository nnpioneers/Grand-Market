import Decimal from 'decimal.js';

Decimal.set({
  precision: 20,
  rounding: Decimal.ROUND_HALF_UP,
});

export type DecimalInput = Decimal.Value;

export function toDecimal(value: DecimalInput): Decimal {
  return new Decimal(value);
}

export function roundMoney(value: DecimalInput): Decimal {
  return new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function roundQuantity(value: DecimalInput): Decimal {
  return new Decimal(value).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

export function toMoneyString(value: DecimalInput): string {
  return roundMoney(value).toFixed(2);
}

export function toQtyString(value: DecimalInput): string {
  return roundQuantity(value).toFixed(3);
}

export function addMoney(...values: DecimalInput[]): string {
  const sum = values.reduce<Decimal>((acc, val) => acc.plus(new Decimal(val)), new Decimal(0));
  return roundMoney(sum).toFixed(2);
}

export function subtractMoney(a: DecimalInput, b: DecimalInput): string {
  return roundMoney(new Decimal(a).minus(new Decimal(b))).toFixed(2);
}

export function formatINR(value: DecimalInput): string {
  const rounded = roundMoney(value);
  const isNegative = rounded.isNegative();
  const absStr = rounded.abs().toFixed(2);
  const [intPart = '0', decPart = '00'] = absStr.split('.');

  // Indian numbering system grouping (last 3 digits, then groups of 2)
  const formattedInt =
    intPart.length <= 3
      ? intPart
      : `${intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${intPart.slice(-3)}`;

  return `${isNegative ? '-' : ''}₹${formattedInt}.${decPart}`;
}

export interface LineTaxInput {
  unitPrice: DecimalInput;
  quantity: DecimalInput;
  gstRatePercent: DecimalInput;
  isTaxInclusive: boolean;
  discountAmount?: DecimalInput;
}

export interface LineTaxBreakdown {
  grossAmount: string;
  discountAmount: string;
  baseAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  taxAmount: string;
  lineTotal: string;
}

/**
 * Computes decimal-safe INR line totals and CGST/SGST tax breakdown
 * supporting both MRP/tax-inclusive and tax-exclusive pricing.
 */
export function calculateLineTax(input: LineTaxInput): LineTaxBreakdown {
  const unitPrice = new Decimal(input.unitPrice);
  const quantity = roundQuantity(input.quantity);
  const gstRate = new Decimal(input.gstRatePercent);

  if (unitPrice.isNegative() || quantity.isNegative() || gstRate.isNegative()) {
    throw new Error('Price, quantity, and GST rate must be non-negative.');
  }

  const gross = roundMoney(unitPrice.times(quantity));
  const rawDiscount =
    input.discountAmount !== undefined ? roundMoney(input.discountAmount) : new Decimal(0);

  if (rawDiscount.isNegative()) {
    throw new Error('Discount amount cannot be negative.');
  }

  const discount = Decimal.min(rawDiscount, gross);
  const net = roundMoney(gross.minus(discount));

  let baseAmount: Decimal;
  let taxAmount: Decimal;
  let lineTotal: Decimal;

  if (gstRate.isZero()) {
    baseAmount = net;
    taxAmount = new Decimal(0);
    lineTotal = net;
  } else if (input.isTaxInclusive) {
    const divisor = new Decimal(1).plus(gstRate.dividedBy(100));
    baseAmount = roundMoney(net.dividedBy(divisor));
    taxAmount = roundMoney(net.minus(baseAmount));
    lineTotal = net;
  } else {
    baseAmount = net;
    taxAmount = roundMoney(baseAmount.times(gstRate).dividedBy(100));
    lineTotal = roundMoney(baseAmount.plus(taxAmount));
  }

  const cgstAmount = roundMoney(taxAmount.dividedBy(2));
  const sgstAmount = roundMoney(taxAmount.minus(cgstAmount));

  return {
    grossAmount: gross.toFixed(2),
    discountAmount: discount.toFixed(2),
    baseAmount: baseAmount.toFixed(2),
    cgstAmount: cgstAmount.toFixed(2),
    sgstAmount: sgstAmount.toFixed(2),
    taxAmount: taxAmount.toFixed(2),
    lineTotal: lineTotal.toFixed(2),
  };
}
