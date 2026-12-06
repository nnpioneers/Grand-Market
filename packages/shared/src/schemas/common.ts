import { z } from 'zod';
import { GST_SLABS, PRODUCT_TYPES, SUPPORTED_LOCALES, UNIT_TYPES } from '../types/enums';

export const localeSchema = z.enum(SUPPORTED_LOCALES);

export const decimalStringSchema = (label = 'Value') =>
  z
    .union([z.string(), z.number()])
    .transform((val) => String(val).trim())
    .refine((val) => /^\d+(\.\d{1,2})?$/.test(val), {
      message: `${label} must be a valid non-negative decimal with up to 2 decimal places`,
    });

export const quantityStringSchema = z
  .union([z.string(), z.number()])
  .transform((val) => String(val).trim())
  .refine((val) => /^\d+(\.\d{1,3})?$/.test(val) && Number(val) > 0, {
    message: 'Quantity must be greater than 0 with up to 3 decimal places',
  });

export const gstSlabSchema = z
  .number()
  .refine((val) => (GST_SLABS as readonly number[]).includes(val), {
    message: `GST rate must be one of: ${GST_SLABS.join('%, ')}%`,
  });

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const productTypeSchema = z.enum(PRODUCT_TYPES);
export const unitTypeSchema = z.enum(UNIT_TYPES);

export const indianPhoneSchema = z
  .string()
  .trim()
  .regex(/^(\+91)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number');
