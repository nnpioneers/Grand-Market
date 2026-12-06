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
