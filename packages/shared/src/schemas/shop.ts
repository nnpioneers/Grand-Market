import { z } from 'zod';
import { FULFILLMENT_TYPES, ORDER_STATUSES } from '../types/enums';
import { paginationQuerySchema, quantityStringSchema } from './common';

export const ONLINE_PAYMENT_METHODS = ['COD', 'PAY_AT_STORE', 'RAZORPAY'] as const;

export const cartItemUpsertSchema = z
  .object({
    productId: z.string().uuid('Valid productId is required'),
    quantity: quantityStringSchema,
  })
  .strict();

export const guestCartMergeSchema = z
  .object({
    items: z
      .array(cartItemUpsertSchema)
      .max(100, 'Cannot merge more than 100 cart items in one request'),
  })
  .strict();

export const placeOrderSchema = z
  .object({
    idempotencyKey: z
      .string()
      .trim()
      .min(8, 'Idempotency key must be at least 8 characters')
      .max(100, 'Idempotency key cannot exceed 100 characters')
      .regex(/^[A-Za-z0-9._:-]+$/, 'Invalid idempotency key format'),
    fulfillmentType: z.enum(FULFILLMENT_TYPES).default('HOME_DELIVERY'),
    addressId: z
      .string()
      .uuid('Valid addressId is required')
      .optional()
      .nullable()
      .transform((val) => (val === null ? undefined : val)),
    paymentMethod: z.enum(ONLINE_PAYMENT_METHODS).default('COD'),
    customerNote: z
      .string()
      .trim()
      .max(500)
      .optional()
      .nullable()
      .transform((val) => (val === '' || val === null ? undefined : val)),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.fulfillmentType === 'HOME_DELIVERY') {
      if (!data.addressId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Delivery address is required for home delivery',
          path: ['addressId'],
        });
      }
      if (data.paymentMethod === 'PAY_AT_STORE') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Pay at Store is only available for store pickup orders',
          path: ['paymentMethod'],
        });
      }
    } else if (data.paymentMethod === 'COD') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Cash on Delivery is only available for home delivery orders',
        path: ['paymentMethod'],
      });
    }
  });

export const cancelOrderSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Cancellation reason must be at least 3 characters')
      .max(500)
      .optional()
      .nullable()
      .transform((val) => (val === '' || val === null ? undefined : val)),
  })
  .strict();

export const orderQuerySchema = paginationQuerySchema.extend({
  status: z.enum(ORDER_STATUSES).optional(),
});
