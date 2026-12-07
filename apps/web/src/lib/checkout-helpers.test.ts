import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  placeOrderSchema,
  type AddressDto,
  type CartDto,
  type OnlineOrderDto,
  type PublicProductDto,
  type StorePublicConfigDto,
} from '@grand-market/shared';
import enMessages from '../../messages/en.json';
import { buildGuestCartDto } from './cart-helpers';
import {
  canCustomerCancelOrder,
  computeCheckoutIntentSignature,
  generateCheckoutIdempotencyKey,
  getDefaultFulfillmentForStore,
  getOrderProgressStages,
  getSupportedPaymentMethodsForFulfillment,
  hasReviewedCartChanged,
  selectInitialAddressId,
  submitCheckoutOrderSafely,
  validateCheckoutPreconditions,
  validateNewAddressDraft,
} from './checkout-helpers';
import type { PublicAuthFetchFn } from './storefront-helpers';

const STORE_CONFIG: StorePublicConfigDto = {
  storeNameEn: 'Grand Market',
  storeNameTa: 'கிராண்ட் மார்க்கெட்',
  address: '123 Anna Salai, Chennai',
  phone: '04422223333',
  currencyCode: 'INR',
  currencySymbol: '₹',
  deliveryEnabled: true,
  storePickupEnabled: true,
  defaultDeliveryFee: '30.00',
  freeDeliveryThreshold: '500.00',
  isStoreOpen: true,
};

const PRODUCT: PublicProductDto = {
  id: '11111111-1111-4111-8111-111111111111',
  categoryId: '22222222-2222-4222-8222-222222222222',
  category: {
    id: '22222222-2222-4222-8222-222222222222',
    slug: 'oils',
    nameEn: 'Cooking Oils',
    nameTa: 'சமையல் எண்ணெய்',
  },
  sku: 'OIL-1L',
  barcode: null,
  slug: 'groundnut-oil-1l',
  nameEn: 'Cold Pressed Groundnut Oil',
  nameTa: 'மரசெக்கு கடலை எண்ணெய்',
  descriptionEn: null,
  descriptionTa: null,
  brand: 'Grand Pure',
  productType: 'PACKAGED',
  unitType: 'LITRE',
  unitLabel: '1 L',
  allowDecimalQty: false,
  minOrderQty: '1.000',
  qtyStep: '1.000',
  mrp: '320.00',
  sellingPrice: '280.00',
  gstRatePercent: '18.00',
  isTaxInclusive: false,
  stockQty: '5.000',
  inStock: true,
  isFeatured: true,
  totalSoldCount: '10.000',
  avgRating: '4.50',
  reviewCount: 2,
  images: [],
  createdAt: '2026-12-01T00:00:00.000Z',
};

const ADDRESS_HOME: AddressDto = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  label: 'Home',
  recipientName: 'Ananya Sundar',
  phone: '9876543210',
  line1: '12 Gandhi Nagar',
  line2: null,
  landmark: null,
  city: 'Chennai',
  state: 'Tamil Nadu',
  postalCode: '600020',
  isDefault: true,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

function makeServerCart(qty = '1.000', stockQty = '5.000'): CartDto {
  return buildGuestCartDto(
    [{ productId: PRODUCT.id, quantity: qty }],
    [{ ...PRODUCT, stockQty, inStock: Number(stockQty) > 0 }],
    STORE_CONFIG,
    'HOME_DELIVERY',
  ).cart;
}

describe('Checkout helpers, validation, idempotency, retries & order cancellation rules', () => {
  it('generates schema-valid idempotency keys and restricts payment methods cleanly', () => {
    const k1 = generateCheckoutIdempotencyKey();
    const k2 = generateCheckoutIdempotencyKey();
    assert.notEqual(k1, k2);
    assert.equal(
      placeOrderSchema.safeParse({
        idempotencyKey: k1,
        fulfillmentType: 'HOME_DELIVERY',
        addressId: ADDRESS_HOME.id,
        paymentMethod: 'COD',
      }).success,
      true,
    );

    // Razorpay never exposed until verified webhook integration exists
    assert.deepEqual(getSupportedPaymentMethodsForFulfillment('HOME_DELIVERY'), ['COD']);
    assert.deepEqual(getSupportedPaymentMethodsForFulfillment('STORE_PICKUP'), ['PAY_AT_STORE']);
    assert.equal(getDefaultFulfillmentForStore(STORE_CONFIG), 'HOME_DELIVERY');
    assert.equal(
      getDefaultFulfillmentForStore({ ...STORE_CONFIG, deliveryEnabled: false }),
      'STORE_PICKUP',
    );
  });

  it('validates new address inputs, address ownership, fulfillment & blocking stock preconditions', () => {
    const msg = enMessages.checkout;
    const validAddr = validateNewAddressDraft({
      label: 'Home',
      recipientName: 'Ravi Kumar',
      phone: '+91 98765 43210',
      line1: '24 Anna Salai',
      line2: '',
      landmark: '',
      city: 'Chennai',
      state: 'Tamil Nadu',
      postalCode: '600002',
      isDefault: true,
    });
    assert.equal(validAddr.success, true);

    const badPin = validateNewAddressDraft({
      label: 'Home',
      recipientName: 'Ravi Kumar',
      phone: '9876543210',
      line1: '24 Anna Salai',
      line2: '',
      landmark: '',
      city: 'Chennai',
      state: 'Tamil Nadu',
      postalCode: '1234',
      isDefault: false,
    });
    assert.equal(badPin.success, false);

    assert.equal(selectInitialAddressId([ADDRESS_HOME]), ADDRESS_HOME.id);

    const cart = makeServerCart('1.000', '5.000');

    // Ownership/existence guard: foreign or unselected address rejected before API call
    assert.equal(
      validateCheckoutPreconditions({
        storeConfig: STORE_CONFIG,
        cart,
        fulfillmentType: 'HOME_DELIVERY',
        addressId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        addresses: [ADDRESS_HOME],
        paymentMethod: 'COD',
        msg,
      }).ok,
      false,
    );

    // Store closed rejected
    assert.equal(
      validateCheckoutPreconditions({
        storeConfig: { ...STORE_CONFIG, isStoreOpen: false },
        cart,
        fulfillmentType: 'STORE_PICKUP',
        addressId: '',
        addresses: [],
        paymentMethod: 'PAY_AT_STORE',
        msg,
      }).ok,
      false,
    );

    // Store pickup valid with PAY_AT_STORE and no addressId
    assert.equal(
      validateCheckoutPreconditions({
        storeConfig: STORE_CONFIG,
        cart,
        fulfillmentType: 'STORE_PICKUP',
        addressId: '',
        addresses: [],
        paymentMethod: 'PAY_AT_STORE',
        msg,
      }).ok,
      true,
    );

    // Blocking stock rejected
    assert.equal(
      validateCheckoutPreconditions({
        storeConfig: STORE_CONFIG,
        cart: makeServerCart('6.000', '2.000'),
        fulfillmentType: 'HOME_DELIVERY',
        addressId: ADDRESS_HOME.id,
        addresses: [ADDRESS_HOME],
        paymentMethod: 'COD',
        msg,
      }).ok,
      false,
    );
  });

  it('refreshes server cart before submission, detects stock drift, and supports idempotent retry without clearing cart on failure', async () => {
    const msg = enMessages.checkout;
    const reviewedCart = makeServerCart('1.000', '5.000');
    const idemKey = generateCheckoutIdempotencyKey();

    // 1. Fresh server cart returns price/stock change -> blocks submit and surfaces updated cart
    const driftedCart = makeServerCart('1.000', '0.000');
    assert.equal(hasReviewedCartChanged(reviewedCart, driftedCart), true);

    let postAttempts = 0;
    const stockConflictFetch: PublicAuthFetchFn = async <T>(
      path: string,
      options?: RequestInit,
    ) => {
      if (path === '/store/config') {
        return { status: 200, body: { success: true, data: { config: STORE_CONFIG } as T } };
      }
      if (path.startsWith('/customer/cart')) {
        return { status: 200, body: { success: true, data: { cart: driftedCart } as T } };
      }
      if (path === '/customer/orders' && options?.method === 'POST') {
        postAttempts += 1;
      }
      throw new Error(`Unexpected call: ${path}`);
    };

    const conflictOutcome = await submitCheckoutOrderSafely({
      authFetch: stockConflictFetch,
      reviewedCart,
      addresses: [ADDRESS_HOME],
      fulfillmentType: 'HOME_DELIVERY',
      addressId: ADDRESS_HOME.id,
      paymentMethod: 'COD',
      customerNote: '',
      idempotencyKey: idemKey,
      msg,
    });
    assert.equal(conflictOutcome.status, 'cart_changed');
    assert.equal(postAttempts, 0);

    // 2. Network error during POST -> returns recoverable error while retaining identical idempotencyKey;
    // retry with same key succeeds with zero client prices in payload.
    const sentPayloads: Array<Record<string, unknown>> = [];
    let attempt = 0;
    const retryFetch: PublicAuthFetchFn = async <T>(path: string, options?: RequestInit) => {
      if (path === '/store/config') {
        return { status: 200, body: { success: true, data: { config: STORE_CONFIG } as T } };
      }
      if (path.startsWith('/customer/cart')) {
        return { status: 200, body: { success: true, data: { cart: reviewedCart } as T } };
      }
      if (path === '/customer/orders' && options?.method === 'POST') {
        attempt += 1;
        sentPayloads.push(JSON.parse(String(options.body)) as Record<string, unknown>);
        if (attempt === 1) {
          throw new Error('Simulated timeout');
        }
        return {
          status: 200,
          body: {
            success: true,
            data: {
              idempotentReplay: true,
              order: {
                id: '99999999-9999-4999-8999-999999999999',
                orderNumber: 'GM-20261207-ABC123',
                customerId: 'cust-1',
                fulfillmentType: 'HOME_DELIVERY',
                shippingAddressSnapshot: null,
                status: 'PENDING',
                paymentMethod: 'COD',
                paymentStatus: 'PENDING',
                subtotal: '280.00',
                discountAmount: '0.00',
                cgstAmount: '25.20',
                sgstAmount: '25.20',
                taxAmount: '50.40',
                deliveryFee: '30.00',
                totalAmount: '360.40',
                customerNote: null,
                placedAt: '2026-12-07T07:00:00.000Z',
                updatedAt: '2026-12-07T07:00:00.000Z',
              } satisfies OnlineOrderDto,
            } as T,
          },
        };
      }
      throw new Error(`Unexpected call: ${path}`);
    };

    const firstTry = await submitCheckoutOrderSafely({
      authFetch: retryFetch,
      reviewedCart,
      addresses: [ADDRESS_HOME],
      fulfillmentType: 'HOME_DELIVERY',
      addressId: ADDRESS_HOME.id,
      paymentMethod: 'COD',
      customerNote: 'Leave at reception',
      idempotencyKey: idemKey,
      msg,
    });
    assert.equal(firstTry.status, 'error');

    const secondTry = await submitCheckoutOrderSafely({
      authFetch: retryFetch,
      reviewedCart,
      addresses: [ADDRESS_HOME],
      fulfillmentType: 'HOME_DELIVERY',
      addressId: ADDRESS_HOME.id,
      paymentMethod: 'COD',
      customerNote: 'Leave at reception',
      idempotencyKey: idemKey,
      msg,
    });
    assert.equal(secondTry.status, 'replayed');
    assert.equal(sentPayloads.length, 2);
    assert.equal(sentPayloads[0]?.idempotencyKey, idemKey);
    assert.equal(sentPayloads[1]?.idempotencyKey, idemKey);
    assert.equal('totalAmount' in (sentPayloads[0] ?? {}), false);
  });

  it('tracks checkout intent signature stability and cancellation status rules accurately', () => {
    const cart = makeServerCart('1.000', '5.000');
    const sig1 = computeCheckoutIntentSignature({
      cart,
      fulfillmentType: 'HOME_DELIVERY',
      addressId: ADDRESS_HOME.id,
      paymentMethod: 'COD',
      customerNote: 'Ring bell',
    });
    const sig2 = computeCheckoutIntentSignature({
      cart,
      fulfillmentType: 'HOME_DELIVERY',
      addressId: ADDRESS_HOME.id,
      paymentMethod: 'COD',
      customerNote: '  Ring bell  ',
    });
    const sig3 = computeCheckoutIntentSignature({
      cart,
      fulfillmentType: 'STORE_PICKUP',
      addressId: '',
      paymentMethod: 'PAY_AT_STORE',
      customerNote: 'Ring bell',
    });
    assert.equal(sig1, sig2);
    assert.notEqual(sig1, sig3);

    assert.equal(canCustomerCancelOrder('PENDING'), true);
    assert.equal(canCustomerCancelOrder('CONFIRMED'), true);
    assert.equal(canCustomerCancelOrder('PACKING'), false);
    assert.equal(canCustomerCancelOrder('OUT_FOR_DELIVERY'), false);
    assert.equal(canCustomerCancelOrder('DELIVERED'), false);
    assert.equal(canCustomerCancelOrder('CANCELLED'), false);

    assert.equal(getOrderProgressStages('HOME_DELIVERY').includes('OUT_FOR_DELIVERY'), true);
    assert.equal(getOrderProgressStages('STORE_PICKUP').includes('OUT_FOR_DELIVERY'), false);
  });
});
