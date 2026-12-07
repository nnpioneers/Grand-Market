import Decimal from 'decimal.js';
import type { FulfillmentType } from '../types/enums';
import type { CartPricingSummaryDto } from '../types/shop';
import {
  calculateLineTax,
  roundMoney,
  toDecimal,
  toMoneyString,
  type DecimalInput,
  type LineTaxBreakdown,
  type LineTaxInput,
} from './money';

export interface DeliveryFeeInput {
  itemsTotal: DecimalInput;
  fulfillmentType: FulfillmentType;
  defaultDeliveryFee: DecimalInput;
  freeDeliveryThreshold: DecimalInput;
  hasItems?: boolean;
}

export interface DeliveryFeeResult {
  deliveryFee: string;
  isFreeDeliveryUnlocked: boolean;
  amountToFreeDelivery: string;
}

/**
 * Computes delivery fee and free-delivery threshold progress using Decimal.js.
 * - STORE_PICKUP always incurs ₹0.00 delivery fee.
 * - Empty baskets incur ₹0.00 fee while showing the full threshold distance.
 * - HOME_DELIVERY unlocks free delivery when defaultDeliveryFee == 0 or
 *   when freeDeliveryThreshold > 0 and itemsTotal >= freeDeliveryThreshold.
 */
export function calculateDeliveryFee(input: DeliveryFeeInput): DeliveryFeeResult {
  const itemsTotal = roundMoney(input.itemsTotal);
  const fee = roundMoney(input.defaultDeliveryFee);
  const threshold = roundMoney(input.freeDeliveryThreshold);

  if (itemsTotal.isNegative() || fee.isNegative() || threshold.isNegative()) {
    throw new Error('Order totals, delivery fee, and threshold must be non-negative.');
  }

  if (input.fulfillmentType === 'STORE_PICKUP') {
    return {
      deliveryFee: '0.00',
      isFreeDeliveryUnlocked: true,
      amountToFreeDelivery: '0.00',
    };
  }

  if (input.hasItems === false) {
    return {
      deliveryFee: '0.00',
      isFreeDeliveryUnlocked: false,
      amountToFreeDelivery: toMoneyString(threshold),
    };
  }

  if (fee.isZero() || (threshold.gt(0) && itemsTotal.gte(threshold))) {
    return {
      deliveryFee: '0.00',
      isFreeDeliveryUnlocked: true,
      amountToFreeDelivery: '0.00',
    };
  }

  const remaining = threshold.gt(0)
    ? Decimal.max(new Decimal(0), threshold.minus(itemsTotal))
    : new Decimal(0);

  return {
    deliveryFee: toMoneyString(fee),
    isFreeDeliveryUnlocked: false,
    amountToFreeDelivery: toMoneyString(remaining),
  };
}

export interface OrderSummaryInput {
  lines: LineTaxInput[];
  fulfillmentType: FulfillmentType;
  defaultDeliveryFee: DecimalInput;
  freeDeliveryThreshold: DecimalInput;
}

export interface OrderSummaryCalculation {
  lineBreakdowns: LineTaxBreakdown[];
  summary: CartPricingSummaryDto;
}

/**
 * Computes deterministic INR cart/order totals across all lines plus StoreSetting delivery rules.
 */
export function calculateOrderSummary(input: OrderSummaryInput): OrderSummaryCalculation {
  const lineBreakdowns = input.lines.map(calculateLineTax);

  let subtotal = new Decimal(0);
  let discountAmount = new Decimal(0);
  let cgstAmount = new Decimal(0);
  let sgstAmount = new Decimal(0);
  let taxAmount = new Decimal(0);
  let itemsTotal = new Decimal(0);

  for (const line of lineBreakdowns) {
    subtotal = subtotal.plus(toDecimal(line.baseAmount));
    discountAmount = discountAmount.plus(toDecimal(line.discountAmount));
    cgstAmount = cgstAmount.plus(toDecimal(line.cgstAmount));
    sgstAmount = sgstAmount.plus(toDecimal(line.sgstAmount));
    taxAmount = taxAmount.plus(toDecimal(line.taxAmount));
    itemsTotal = itemsTotal.plus(toDecimal(line.lineTotal));
  }

  const roundedItemsTotal = roundMoney(itemsTotal);
  const delivery = calculateDeliveryFee({
    itemsTotal: roundedItemsTotal,
    fulfillmentType: input.fulfillmentType,
    defaultDeliveryFee: input.defaultDeliveryFee,
    freeDeliveryThreshold: input.freeDeliveryThreshold,
    hasItems: lineBreakdowns.length > 0,
  });

  const totalAmount = roundMoney(roundedItemsTotal.plus(toDecimal(delivery.deliveryFee)));

  return {
    lineBreakdowns,
    summary: {
      itemCount: lineBreakdowns.length,
      subtotal: toMoneyString(subtotal),
      discountAmount: toMoneyString(discountAmount),
      cgstAmount: toMoneyString(cgstAmount),
      sgstAmount: toMoneyString(sgstAmount),
      taxAmount: toMoneyString(taxAmount),
      itemsTotal: toMoneyString(roundedItemsTotal),
      deliveryFee: delivery.deliveryFee,
      freeDeliveryThreshold: toMoneyString(input.freeDeliveryThreshold),
      amountToFreeDelivery: delivery.amountToFreeDelivery,
      isFreeDeliveryUnlocked: delivery.isFreeDeliveryUnlocked,
      totalAmount: toMoneyString(totalAmount),
    },
  };
}
