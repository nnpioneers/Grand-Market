import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateDeliveryFee, calculateOrderSummary } from './order-pricing';
import {
  cancelOrderSchema,
  cartItemUpsertSchema,
  guestCartMergeSchema,
  placeOrderSchema,
} from '../schemas/shop';

describe('Order pricing, delivery threshold, and shop Zod schemas', () => {
  it('computes home delivery fees accurately across threshold boundaries', () => {
    const emptyCart = calculateDeliveryFee({
      itemsTotal: '0.00',
      fulfillmentType: 'HOME_DELIVERY',
      defaultDeliveryFee: '30.00',
      freeDeliveryThreshold: '500.00',
      hasItems: false,
    });
    assert.deepEqual(emptyCart, {
      deliveryFee: '0.00',
      isFreeDeliveryUnlocked: false,
      amountToFreeDelivery: '500.00',
    });

    const justBelow = calculateDeliveryFee({
      itemsTotal: '499.99',
      fulfillmentType: 'HOME_DELIVERY',
      defaultDeliveryFee: '30.00',
      freeDeliveryThreshold: '500.00',
      hasItems: true,
    });
    assert.deepEqual(justBelow, {
      deliveryFee: '30.00',
      isFreeDeliveryUnlocked: false,
      amountToFreeDelivery: '0.01',
    });

    const atThreshold = calculateDeliveryFee({
      itemsTotal: '500.00',
      fulfillmentType: 'HOME_DELIVERY',
      defaultDeliveryFee: '30.00',
      freeDeliveryThreshold: '500.00',
      hasItems: true,
    });
    assert.deepEqual(atThreshold, {
      deliveryFee: '0.00',
      isFreeDeliveryUnlocked: true,
      amountToFreeDelivery: '0.00',
    });

    const pickup = calculateDeliveryFee({
      itemsTotal: '120.00',
      fulfillmentType: 'STORE_PICKUP',
      defaultDeliveryFee: '30.00',
      freeDeliveryThreshold: '500.00',
      hasItems: true,
    });
    assert.deepEqual(pickup, {
      deliveryFee: '0.00',
      isFreeDeliveryUnlocked: true,
      amountToFreeDelivery: '0.00',
    });
  });

  it('aggregates mixed GST-inclusive loose weight and GST-exclusive packaged order totals without drift', () => {
    const { lineBreakdowns, summary } = calculateOrderSummary({
      lines: [
        // Packaged item: 2 * 100.00 + 18% GST exclusive => base 200.00, tax 36.00, total 236.00
        {
          unitPrice: '100.00',
          quantity: '2',
          gstRatePercent: 18,
          isTaxInclusive: false,
        },
        // Loose-weight rice: 1.500 kg * 80.00, 5% GST inclusive => gross 120.00, base 114.29, tax 5.71
        {
          unitPrice: '80.00',
          quantity: '1.500',
          gstRatePercent: 5,
          isTaxInclusive: true,
        },
      ],
      fulfillmentType: 'HOME_DELIVERY',
      defaultDeliveryFee: '30.00',
      freeDeliveryThreshold: '500.00',
    });

    assert.equal(lineBreakdowns.length, 2);
    assert.equal(summary.itemCount, 2);
    assert.equal(summary.subtotal, '314.29');
    assert.equal(summary.taxAmount, '41.71');
    assert.equal(summary.cgstAmount, '20.86');
    assert.equal(summary.sgstAmount, '20.85');
    assert.equal(summary.itemsTotal, '356.00');
    assert.equal(summary.deliveryFee, '30.00');
    assert.equal(summary.amountToFreeDelivery, '144.00');
    assert.equal(summary.isFreeDeliveryUnlocked, false);
    assert.equal(summary.totalAmount, '386.00');
  });

  it('validates cart item, merge, checkout fulfillment/payment combinations, and strict rejection of client prices', () => {
    const uuid = '11111111-1111-4111-8111-111111111111';

    assert.equal(
      cartItemUpsertSchema.safeParse({ productId: uuid, quantity: '0.250' }).success,
      true,
    );
    assert.equal(cartItemUpsertSchema.safeParse({ productId: uuid, quantity: '0' }).success, false);
    assert.equal(
      guestCartMergeSchema.safeParse({ items: [{ productId: uuid, quantity: '2' }] }).success,
      true,
    );

    // Rejects HOME_DELIVERY without addressId
    assert.equal(
      placeOrderSchema.safeParse({
        idempotencyKey: 'order-req-0001',
        fulfillmentType: 'HOME_DELIVERY',
        paymentMethod: 'COD',
      }).success,
      false,
    );

    // Rejects HOME_DELIVERY with PAY_AT_STORE
    assert.equal(
      placeOrderSchema.safeParse({
        idempotencyKey: 'order-req-0002',
        fulfillmentType: 'HOME_DELIVERY',
        addressId: uuid,
        paymentMethod: 'PAY_AT_STORE',
      }).success,
      false,
    );

    // Rejects STORE_PICKUP with COD
    assert.equal(
      placeOrderSchema.safeParse({
        idempotencyKey: 'order-req-0003',
        fulfillmentType: 'STORE_PICKUP',
        paymentMethod: 'COD',
      }).success,
      false,
    );

    // Rejects client-tampered totalAmount / deliveryFee via .strict()
    assert.equal(
      placeOrderSchema.safeParse({
        idempotencyKey: 'order-req-0004',
        fulfillmentType: 'HOME_DELIVERY',
        addressId: uuid,
        paymentMethod: 'COD',
        totalAmount: '1.00',
      }).success,
      false,
    );

    // Accepts valid HOME_DELIVERY COD & STORE_PICKUP PAY_AT_STORE
    assert.equal(
      placeOrderSchema.safeParse({
        idempotencyKey: 'order-req-0005',
        fulfillmentType: 'HOME_DELIVERY',
        addressId: uuid,
        paymentMethod: 'COD',
        customerNote: 'Leave with security guard',
      }).success,
      true,
    );
    assert.equal(
      placeOrderSchema.safeParse({
        idempotencyKey: 'order-req-0006',
        fulfillmentType: 'STORE_PICKUP',
        paymentMethod: 'PAY_AT_STORE',
      }).success,
      true,
    );

    assert.equal(cancelOrderSchema.safeParse({ reason: 'Changed mind' }).success, true);
    assert.equal(cancelOrderSchema.safeParse({ reason: 'x' }).success, false);
  });
});
