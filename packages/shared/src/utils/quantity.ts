import Decimal from 'decimal.js';
import { toDecimal, toQtyString, type DecimalInput } from './money';

export interface QuantityValidationInput {
  quantity: DecimalInput;
  allowDecimalQty: boolean;
  minOrderQty: DecimalInput;
  qtyStep: DecimalInput;
  enforceStep: boolean;
}

export interface QuantityValidationResult {
  valid: boolean;
  normalizedQty?: string;
  errorMessage?: string;
}

/**
 * Validates packaged (integer) vs loose-weight (up to 3 decimals) quantities
 * using exact Decimal.js arithmetic with zero floating-point drift.
 */
export function validateProductQuantity(input: QuantityValidationInput): QuantityValidationResult {
  let qty: Decimal;
  try {
    qty = toDecimal(input.quantity);
  } catch {
    return { valid: false, errorMessage: 'Quantity must be a valid number' };
  }

  if (!qty.isFinite() || qty.lte(0)) {
    return { valid: false, errorMessage: 'Quantity must be greater than zero' };
  }

  if (qty.decimalPlaces() > 3) {
    return { valid: false, errorMessage: 'Quantity supports at most 3 decimal places' };
  }

  if (!input.allowDecimalQty && !qty.isInteger()) {
    return {
      valid: false,
      errorMessage: 'Fractional quantities are not permitted for this packaged product',
    };
  }

  if (input.enforceStep) {
    const minQty = toDecimal(input.minOrderQty);
    const step = toDecimal(input.qtyStep);

    if (qty.lt(minQty)) {
      return {
        valid: false,
        errorMessage: `Minimum order quantity is ${toQtyString(minQty)}`,
      };
    }

    if (step.gt(0) && !qty.minus(minQty).mod(step).isZero()) {
      return {
        valid: false,
        errorMessage: `Quantity must increase in increments of ${toQtyString(step)}`,
      };
    }
  }

  return {
    valid: true,
    normalizedQty: toQtyString(qty),
  };
}

/**
 * Formats a product quantity with exact Decimal.js precision without silently
 * rounding unexpected fractional values on packaged items.
 * - Packaged (allowDecimalQty = false): exact integers render without decimals (e.g. "12");
 *   any unexpected non-integer preserves its exact digits rather than rounding.
 * - Loose-weight (allowDecimalQty = true): renders at least 3 decimal places (e.g. "1.500"),
 *   or exact decimal representation if more than 3 places are present.
 */
export function formatProductQuantity(value: DecimalInput, allowDecimalQty = true): string {
  const qty = toDecimal(value);

  if (!allowDecimalQty) {
    if (qty.isInteger()) {
      return qty.toFixed(0);
    }
    return qty.toString();
  }

  if (qty.decimalPlaces() <= 3) {
    return qty.toFixed(3);
  }
  return qty.toString();
}

/**
 * Formats a signed stock delta with explicit '+' prefix for positive adjustments
 * and exact Decimal formatting.
 */
export function formatSignedQuantityDelta(value: DecimalInput, allowDecimalQty = true): string {
  const qty = toDecimal(value);
  const formatted = formatProductQuantity(qty.abs(), allowDecimalQty);
  if (qty.isPositive() && !qty.isZero()) {
    return `+${formatted}`;
  }
  if (qty.isNegative()) {
    return `-${formatted}`;
  }
  return formatted;
}
