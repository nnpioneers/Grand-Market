import { z } from 'zod';
import { BATCH_STATUSES, INVENTORY_MOVEMENT_TYPES } from '../types/enums';
import { decimalStringSchema, paginationQuerySchema } from './common';

const DATE_YYYY_MM_DD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const optionalIsoDateSchema = z
  .string()
  .trim()
  .regex(DATE_YYYY_MM_DD_REGEX, 'Date must be in YYYY-MM-DD format')
  .optional()
  .nullable()
  .transform((val) => (val === '' || val === null ? undefined : val));

const positiveQtySchema = (label: string) =>
  z
    .union([z.string(), z.number()])
    .transform((val) => String(val).trim())
    .refine((val) => /^\d+(\.\d{1,3})?$/.test(val) && Number(val) > 0, {
      message: `${label} must be greater than 0 with up to 3 decimal places`,
    });

const signedNonZeroQtySchema = z
  .union([z.string(), z.number()])
  .transform((val) => String(val).trim())
  .refine((val) => /^-?\d+(\.\d{1,3})?$/.test(val) && Number(val) !== 0, {
    message: 'Quantity delta must be a non-zero decimal with up to 3 decimal places',
  });

export const receiveBatchSchema = z
  .object({
    productId: z.string().uuid('Valid productId is required'),
    batchNumber: z
      .string()
      .trim()
      .min(2, 'Batch number is required')
      .max(80)
      .regex(/^[A-Za-z0-9._-]+$/, 'Batch number may only contain letters, numbers, ., _, -'),
    mfgDate: optionalIsoDateSchema,
    receivedDate: optionalIsoDateSchema,
    expiryDate: optionalIsoDateSchema,
    costPrice: decimalStringSchema('Batch cost price'),
    initialQty: positiveQtySchema('Initial quantity'),
    supplierName: z
      .string()
      .trim()
      .max(150)
      .optional()
      .nullable()
      .transform((val) => (val === '' || val === null ? undefined : val)),
    movementType: z.enum(['OPENING_STOCK', 'PURCHASE_RESTOCK']).default('PURCHASE_RESTOCK'),
    note: z
      .string()
      .trim()
      .max(500)
      .optional()
      .transform((val) => (val === '' ? undefined : val)),
  })
  .strict()
  .refine(
    (data) => {
      if (data.mfgDate && data.expiryDate) {
        return data.expiryDate >= data.mfgDate;
      }
      return true;
    },
    {
      message: 'Expiry date cannot be earlier than manufacturing date',
      path: ['expiryDate'],
    },
  );

export const adjustInventorySchema = z
  .object({
    productId: z.string().uuid('Valid productId is required'),
    batchId: z
      .string()
      .uuid('Valid batchId is required')
      .optional()
      .nullable()
      .transform((val) => (val === null ? undefined : val)),
    movementType: z.enum(['MANUAL_ADJUSTMENT', 'DAMAGE_WRITE_OFF', 'EXPIRED_WRITE_OFF']),
    quantityDelta: signedNonZeroQtySchema,
    note: z.string().trim().min(3, 'Adjustment reason/note is required').max(500),
  })
  .strict()
  .refine(
    (data) => {
      if (
        (data.movementType === 'DAMAGE_WRITE_OFF' || data.movementType === 'EXPIRED_WRITE_OFF') &&
        Number(data.quantityDelta) > 0
      ) {
        return false;
      }
      return true;
    },
    {
      message: 'Damage and expired write-offs must use a negative quantityDelta',
      path: ['quantityDelta'],
    },
  );

export const updateBatchStatusSchema = z
  .object({
    status: z.enum(['ACTIVE', 'QUARANTINED', 'EXPIRED']),
    note: z
      .string()
      .trim()
      .max(500)
      .optional()
      .transform((val) => (val === '' ? undefined : val)),
  })
  .strict();

export const batchQuerySchema = paginationQuerySchema.extend({
  productId: z.string().uuid().optional(),
  status: z.enum(BATCH_STATUSES).optional(),
  expiringWithinDays: z.coerce.number().int().min(0).max(365).optional(),
});

export const movementQuerySchema = paginationQuerySchema.extend({
  productId: z.string().uuid().optional(),
  batchId: z.string().uuid().optional(),
  movementType: z.enum(INVENTORY_MOVEMENT_TYPES).optional(),
  referenceType: z
    .enum(['ONLINE_ORDER', 'POS_SALE', 'BATCH_INTAKE', 'ADMIN_ADJUSTMENT'])
    .optional(),
});
