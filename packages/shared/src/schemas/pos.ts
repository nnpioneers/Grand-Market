import { z } from 'zod';
import { DISCOUNT_TYPES, POS_PAYMENT_METHODS, POS_SALE_STATUSES, UNIT_TYPES } from '../types/enums';
import { decimalStringSchema, paginationQuerySchema, quantityStringSchema } from './common';

export const posProductLookupQuerySchema = z
  .object({
    barcode: z.string().trim().min(1, 'Barcode cannot be empty').max(64).optional(),
    productId: z.string().uuid('Valid productId UUID is required').optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (!data.barcode && !data.productId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide either barcode or productId for POS product lookup',
        path: ['barcode'],
      });
    }
  });

export const posProductSearchQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(120).optional(),
  inStock: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

export const posDiscountInputSchema = z
  .object({
    type: z.enum(DISCOUNT_TYPES).default('NONE'),
    value: decimalStringSchema('Discount value').default('0.00'),
  })
  .strict()
  .superRefine((data, ctx) => {
    const numVal = Number(data.value);
    if (data.type === 'PERCENT' && numVal > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Percentage discount cannot exceed 100%',
        path: ['value'],
      });
    }
    if (data.type === 'NONE' && numVal !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Discount value must be 0.00 when discount type is NONE',
        path: ['value'],
      });
    }
  });

export const posBillItemInputSchema = z
  .object({
    productId: z.string().uuid('Valid productId is required'),
    quantity: quantityStringSchema,
    unitType: z.enum(UNIT_TYPES).optional(),
    discountAmount: decimalStringSchema('Line discount amount').optional().default('0.00'),
  })
  .strict();

export const posBillPreviewSchema = z
  .object({
    items: z
      .array(posBillItemInputSchema)
      .max(200, 'Cannot calculate more than 200 line items in one bill'),
    discount: posDiscountInputSchema.optional().default({ type: 'NONE', value: '0.00' }),
    paymentMethod: z.enum(POS_PAYMENT_METHODS).optional().default('CASH'),
    cashReceived: decimalStringSchema('Cash received').optional(),
  })
  .strict();

export const posCreateBillSchema = z
  .object({
    idempotencyKey: z
      .string()
      .trim()
      .min(8, 'Idempotency key must be at least 8 characters')
      .max(100, 'Idempotency key cannot exceed 100 characters')
      .regex(/^[A-Za-z0-9._:-]+$/, 'Invalid idempotency key format'),
    shiftId: z.string().uuid('Valid shiftId is required').optional(),
    customerId: z
      .string()
      .uuid('Valid customerId is required')
      .optional()
      .nullable()
      .transform((v) => (v === null ? undefined : v)),
    items: z
      .array(posBillItemInputSchema)
      .min(1, 'At least one item is required to create a POS bill')
      .max(200, 'Cannot create a bill with more than 200 items'),
    discount: posDiscountInputSchema.optional().default({ type: 'NONE', value: '0.00' }),
    paymentMethod: z.enum(POS_PAYMENT_METHODS).default('CASH'),
    cashReceived: decimalStringSchema('Cash received').optional(),
  })
  .strict();

export const posBillingHistoryQuerySchema = paginationQuerySchema.extend({
  invoiceNumber: z.string().trim().max(40).optional(),
  status: z.enum(POS_SALE_STATUSES).optional(),
  paymentMethod: z.enum(POS_PAYMENT_METHODS).optional(),
  cashierId: z.string().uuid('Valid cashierId UUID is required').optional(),
  fromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'fromDate must use YYYY-MM-DD format')
    .optional(),
  toDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'toDate must use YYYY-MM-DD format')
    .optional(),
});
