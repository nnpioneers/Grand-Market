import { z } from 'zod';
import {
  DISCOUNT_TYPES,
  POS_CASH_MOVEMENT_TYPES,
  POS_HELD_BILL_STATUSES,
  POS_PAYMENT_METHODS,
  POS_RETURN_DISPOSITIONS,
  POS_SETTLEMENT_PAYMENT_METHODS,
  POS_SALE_STATUSES,
  POS_SHIFT_STATUSES,
  UNIT_TYPES,
} from '../types/enums';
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
    heldBillId: z.string().uuid('Valid heldBillId is required').optional(),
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
  shiftId: z.string().uuid('Valid shiftId UUID is required').optional(),
  fromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'fromDate must use YYYY-MM-DD format')
    .optional(),
  toDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'toDate must use YYYY-MM-DD format')
    .optional(),
});

export const posOpenShiftSchema = z
  .object({
    counterName: z.string().trim().min(1, 'Counter name cannot be empty').max(60).optional(),
    openingCash: decimalStringSchema('Opening cash'),
  })
  .strict();

export const posCashMovementSchema = z
  .object({
    type: z.enum(POS_CASH_MOVEMENT_TYPES),
    amount: decimalStringSchema('Cash movement amount').refine((val) => Number(val) > 0, {
      message: 'Cash movement amount must be greater than 0.00',
    }),
    reason: z
      .string()
      .trim()
      .min(3, 'Reason must be at least 3 characters')
      .max(300, 'Reason cannot exceed 300 characters'),
  })
  .strict();

export const posCloseShiftSchema = z
  .object({
    countedCash: decimalStringSchema('Counted closing cash'),
    closingNote: z.string().trim().max(500, 'Closing note cannot exceed 500 characters').optional(),
  })
  .strict();

export const posShiftListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(POS_SHIFT_STATUSES).optional(),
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

export const posCreateHeldBillSchema = z
  .object({
    label: z
      .string()
      .trim()
      .max(120, 'Label cannot exceed 120 characters')
      .optional()
      .nullable()
      .transform((v) => (v === null || v === '' ? undefined : v)),
    customerId: z
      .string()
      .uuid('Valid customerId is required')
      .optional()
      .nullable()
      .transform((v) => (v === null ? undefined : v)),
    items: z
      .array(posBillItemInputSchema)
      .min(1, 'At least one item is required to hold a bill')
      .max(200, 'Cannot hold more than 200 items'),
    discount: posDiscountInputSchema.optional().default({ type: 'NONE', value: '0.00' }),
  })
  .strict();

export const posUpdateHeldBillSchema = posCreateHeldBillSchema.extend({
  expectedVersion: z.number().int().positive('expectedVersion must be a positive integer'),
});

export const posResumeHeldBillSchema = z
  .object({
    expectedVersion: z.number().int().positive('expectedVersion must be a positive integer'),
  })
  .strict();

export const posCancelHeldBillSchema = z
  .object({
    expectedVersion: z
      .number()
      .int()
      .positive('expectedVersion must be a positive integer')
      .optional(),
    reason: z
      .string()
      .trim()
      .min(3, 'Cancellation reason must be at least 3 characters')
      .max(300, 'Cancellation reason cannot exceed 300 characters'),
  })
  .strict();

export const posHeldBillListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(POS_HELD_BILL_STATUSES).optional(),
  shiftId: z.string().uuid('Valid shiftId UUID is required').optional(),
});

export const posReturnItemInputSchema = z
  .object({
    posSaleItemId: z.string().uuid('Valid posSaleItemId UUID is required'),
    quantity: quantityStringSchema,
    disposition: z.enum(POS_RETURN_DISPOSITIONS),
    dispositionNote: z
      .string()
      .trim()
      .max(300, 'Disposition note cannot exceed 300 characters')
      .optional()
      .transform((val) => (val === '' ? undefined : val)),
  })
  .strict();

function assertUniqueSaleItems(
  items: Array<{ posSaleItemId: string }>,
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    const id = items[i]!.posSaleItemId;
    if (seen.has(id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Duplicate sale item in the same return request',
        path: ['items', i, 'posSaleItemId'],
      });
    }
    seen.add(id);
  }
}

export const posReturnPreviewSchema = z
  .object({
    items: z
      .array(posReturnItemInputSchema)
      .min(1, 'Select at least one item to preview return')
      .max(200, 'Cannot return more than 200 items at once'),
    refundMethod: z.enum(POS_SETTLEMENT_PAYMENT_METHODS).optional(),
    adminOverride: z.boolean().optional().default(false),
  })
  .strict()
  .superRefine((data, ctx) => assertUniqueSaleItems(data.items, ctx));

export const posCreateReturnSchema = z
  .object({
    idempotencyKey: z
      .string()
      .trim()
      .min(8, 'Idempotency key must be at least 8 characters')
      .max(100, 'Idempotency key cannot exceed 100 characters')
      .regex(/^[A-Za-z0-9._:-]+$/, 'Invalid idempotency key format'),
    items: z
      .array(posReturnItemInputSchema)
      .min(1, 'Select at least one item to return')
      .max(200, 'Cannot return more than 200 items at once'),
    reason: z
      .string()
      .trim()
      .min(3, 'Return reason must be at least 3 characters')
      .max(300, 'Return reason cannot exceed 300 characters'),
    refundMethod: z.enum(POS_SETTLEMENT_PAYMENT_METHODS).optional(),
    adminOverride: z.boolean().optional().default(false),
    confirmed: z.literal(true, {
      errorMap: () => ({ message: 'Return confirmation is required before submitting' }),
    }),
  })
  .strict()
  .superRefine((data, ctx) => assertUniqueSaleItems(data.items, ctx));

export const posReturnHistoryQuerySchema = paginationQuerySchema.extend({
  returnNumber: z.string().trim().max(40).optional(),
  invoiceNumber: z.string().trim().max(40).optional(),
  cashierId: z.string().uuid('Valid cashierId UUID is required').optional(),
  disposition: z.enum(POS_RETURN_DISPOSITIONS).optional(),
  fromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'fromDate must use YYYY-MM-DD format')
    .optional(),
  toDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'toDate must use YYYY-MM-DD format')
    .optional(),
});

export const posVoidBillSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Void reason must be at least 3 characters')
      .max(300, 'Void reason cannot exceed 300 characters'),
  })
  .strict();
