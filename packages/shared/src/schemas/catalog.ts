import { z } from 'zod';
import { GST_SLABS, PRODUCT_STATUSES, PRODUCT_TYPES, UNIT_TYPES } from '../types/enums';
import { decimalStringSchema, paginationQuerySchema } from './common';

export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SKU_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/;
export const BARCODE_REGEX = /^[A-Za-z0-9_-]{4,64}$/;
export const MAX_PRODUCT_IMAGES_PER_PRODUCT = 10;

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((val) => (val === '' || val === null ? undefined : val));

const quantityDecimalSchema = (label: string, allowZero = false) =>
  z
    .union([z.string(), z.number()])
    .transform((val) => String(val).trim())
    .refine(
      (val) => /^\d+(\.\d{1,3})?$/.test(val) && (allowZero ? Number(val) >= 0 : Number(val) > 0),
      {
        message: `${label} must be ${allowZero ? 'non-negative' : 'greater than 0'} with up to 3 decimal places`,
      },
    );

export const createCategorySchema = z
  .object({
    parentId: z.string().uuid('Invalid parent category ID').optional().nullable(),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(SLUG_REGEX, 'Slug must use lowercase letters, numbers, and hyphens only')
      .max(120)
      .optional(),
    nameEn: z.string().trim().min(2, 'English category name is required').max(150),
    nameTa: z.string().trim().min(1, 'Tamil category name is required').max(200),
    descriptionEn: optionalTrimmedString(2000),
    descriptionTa: optionalTrimmedString(2000),
    imageUrl: z.string().trim().url('Invalid category image URL').max(500).optional().nullable(),
    sortOrder: z.coerce.number().int().min(0).max(10000).default(0),
    isActive: z.boolean().default(true),
  })
  .strict();

export const updateCategorySchema = createCategorySchema.partial().strict();

const baseProductFields = {
  categoryId: z.string().uuid('Valid categoryId is required'),
  sku: z
    .string()
    .trim()
    .regex(SKU_REGEX, 'SKU must be 2–64 alphanumeric, hyphen, or underscore characters'),
  barcode: z
    .string()
    .trim()
    .regex(BARCODE_REGEX, 'Barcode must be 4–64 alphanumeric, hyphen, or underscore characters')
    .optional()
    .nullable()
    .transform((val) => (val === '' || val === null ? undefined : val)),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(SLUG_REGEX, 'Slug must use lowercase letters, numbers, and hyphens only')
    .max(180)
    .optional(),
  nameEn: z.string().trim().min(2, 'English product name is required').max(200),
  nameTa: z.string().trim().min(1, 'Tamil product name is required').max(250),
  descriptionEn: optionalTrimmedString(4000),
  descriptionTa: optionalTrimmedString(4000),
  brand: optionalTrimmedString(100),
  productType: z.enum(PRODUCT_TYPES).default('PACKAGED'),
  unitType: z.enum(UNIT_TYPES).default('PCS'),
  unitLabel: z.string().trim().min(1, 'Unit label is required (e.g. 500g, 1L)').max(40),
  allowDecimalQty: z.boolean().default(false),
  minOrderQty: quantityDecimalSchema('Minimum order quantity').default('1.000'),
  qtyStep: quantityDecimalSchema('Quantity step').default('1.000'),
  costPrice: decimalStringSchema('Cost price'),
  mrp: decimalStringSchema('MRP'),
  sellingPrice: decimalStringSchema('Selling price'),
  gstRatePercent: z.coerce
    .number()
    .refine((val) => (GST_SLABS as readonly number[]).includes(val), {
      message: `GST rate must be one of: ${GST_SLABS.join('%, ')}%`,
    })
    .default(0),
  isTaxInclusive: z.boolean().default(true),
  trackBatches: z.boolean().default(true),
  lowStockThreshold: quantityDecimalSchema('Low stock threshold', true).default('5.000'),
  status: z.enum(PRODUCT_STATUSES).default('DRAFT'),
  isFeatured: z.boolean().default(false),
};

export const createProductSchema = z
  .object(baseProductFields)
  .strict()
  .refine((data) => Number(data.sellingPrice) <= Number(data.mrp), {
    message: 'Selling price cannot exceed MRP',
    path: ['sellingPrice'],
  });

export const updateProductSchema = z
  .object(baseProductFields)
  .partial()
  .strict()
  .refine(
    (data) =>
      data.sellingPrice === undefined ||
      data.mrp === undefined ||
      Number(data.sellingPrice) <= Number(data.mrp),
    {
      message: 'Selling price cannot exceed MRP',
      path: ['sellingPrice'],
    },
  );

export const PRODUCT_SORT_OPTIONS = [
  'newest',
  'price_asc',
  'price_desc',
  'best_selling',
  'top_rated',
] as const;

export const publicProductQuerySchema = paginationQuerySchema.extend({
  ids: z
    .string()
    .trim()
    .optional()
    .transform((val) => {
      if (!val) return undefined;
      const parts = [
        ...new Set(
          val
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      ];
      return parts.length > 0 ? parts : undefined;
    })
    .refine(
      (arr) =>
        !arr || (arr.length <= 100 && arr.every((id) => z.string().uuid().safeParse(id).success)),
      {
        message: 'ids must contain up to 100 valid UUIDs',
      },
    ),
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(120).optional(),
  featured: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  inStock: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sort: z.enum(PRODUCT_SORT_OPTIONS).default('newest'),
});

export const adminProductQuerySchema = publicProductQuerySchema.extend({
  status: z.enum(PRODUCT_STATUSES).optional(),
  categoryId: z.string().uuid().optional(),
});

export const updateProductImageSchema = z
  .object({
    altText: z
      .string()
      .trim()
      .max(255)
      .nullable()
      .optional()
      .transform((val) => (val === '' ? null : val)),
    sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
    isPrimary: z.boolean().optional(),
  })
  .strict();
