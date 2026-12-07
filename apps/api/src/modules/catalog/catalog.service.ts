import { Prisma, ProductStatus, UserRole } from '@prisma/client';
import {
  toMoneyString,
  toQtyString,
  type AdminProductDto,
  type CategoryDto,
  type PaginatedResultDto,
  type PublicProductDto,
} from '@grand-market/shared';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';
import type { StorageProvider } from '../media/storage.provider';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function slugifyText(input: string): string {
  const base = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || `item-${Date.now()}`;
}

export const PUBLIC_PRODUCT_SELECT = {
  id: true,
  categoryId: true,
  category: {
    select: {
      id: true,
      slug: true,
      nameEn: true,
      nameTa: true,
    },
  },
  sku: true,
  barcode: true,
  slug: true,
  nameEn: true,
  nameTa: true,
  descriptionEn: true,
  descriptionTa: true,
  brand: true,
  productType: true,
  unitType: true,
  unitLabel: true,
  allowDecimalQty: true,
  minOrderQty: true,
  qtyStep: true,
  mrp: true,
  sellingPrice: true,
  gstRatePercent: true,
  isTaxInclusive: true,
  stockQty: true,
  isFeatured: true,
  totalSoldCount: true,
  avgRating: true,
  reviewCount: true,
  images: {
    orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
    select: {
      id: true,
      url: true,
      thumbnailUrl: true,
      altText: true,
      isPrimary: true,
      sortOrder: true,
    },
  },
  createdAt: true,
} satisfies Prisma.ProductSelect;

const ADMIN_PRODUCT_SELECT = {
  ...PUBLIC_PRODUCT_SELECT,
  costPrice: true,
  trackBatches: true,
  lowStockThreshold: true,
  status: true,
  updatedAt: true,
} satisfies Prisma.ProductSelect;

export type SelectedPublicProduct = Prisma.ProductGetPayload<{
  select: typeof PUBLIC_PRODUCT_SELECT;
}>;
type SelectedAdminProduct = Prisma.ProductGetPayload<{ select: typeof ADMIN_PRODUCT_SELECT }>;

function toCategoryDto(row: {
  id: string;
  parentId: string | null;
  slug: string;
  nameEn: string;
  nameTa: string;
  descriptionEn: string | null;
  descriptionTa: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  _count?: { products: number };
}): CategoryDto {
  return {
    id: row.id,
    parentId: row.parentId,
    slug: row.slug,
    nameEn: row.nameEn,
    nameTa: row.nameTa,
    descriptionEn: row.descriptionEn,
    descriptionTa: row.descriptionTa,
    imageUrl: row.imageUrl,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    ...(row._count ? { productCount: row._count.products } : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toPublicProductDto(row: SelectedPublicProduct): PublicProductDto {
  const stockNum = Number(row.stockQty.toString());
  return {
    id: row.id,
    categoryId: row.categoryId,
    category: row.category,
    sku: row.sku,
    barcode: row.barcode,
    slug: row.slug,
    nameEn: row.nameEn,
    nameTa: row.nameTa,
    descriptionEn: row.descriptionEn,
    descriptionTa: row.descriptionTa,
    brand: row.brand,
    productType: row.productType,
    unitType: row.unitType,
    unitLabel: row.unitLabel,
    allowDecimalQty: row.allowDecimalQty,
    minOrderQty: toQtyString(row.minOrderQty.toString()),
    qtyStep: toQtyString(row.qtyStep.toString()),
    mrp: toMoneyString(row.mrp.toString()),
    sellingPrice: toMoneyString(row.sellingPrice.toString()),
    gstRatePercent: toMoneyString(row.gstRatePercent.toString()),
    isTaxInclusive: row.isTaxInclusive,
    stockQty: toQtyString(row.stockQty.toString()),
    inStock: stockNum > 0,
    isFeatured: row.isFeatured,
    totalSoldCount: toQtyString(row.totalSoldCount.toString()),
    avgRating: toMoneyString(row.avgRating.toString()),
    reviewCount: row.reviewCount,
    images: row.images,
    createdAt: row.createdAt.toISOString(),
  };
}

function toAdminProductDto(row: SelectedAdminProduct): AdminProductDto {
  return {
    ...toPublicProductDto(row),
    costPrice: toMoneyString(row.costPrice.toString()),
    trackBatches: row.trackBatches,
    lowStockThreshold: toQtyString(row.lowStockThreshold.toString()),
    status: row.status,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function buildProductOrderBy(sort: string): Prisma.ProductOrderByWithRelationInput[] {
  switch (sort) {
    case 'price_asc':
      return [{ sellingPrice: 'asc' }, { createdAt: 'desc' }];
    case 'price_desc':
      return [{ sellingPrice: 'desc' }, { createdAt: 'desc' }];
    case 'best_selling':
      return [{ totalSoldCount: 'desc' }, { createdAt: 'desc' }];
    case 'top_rated':
      return [{ avgRating: 'desc' }, { reviewCount: 'desc' }, { createdAt: 'desc' }];
    case 'newest':
    default:
      return [{ createdAt: 'desc' }];
  }
}

export interface PublicProductQueryInput {
  page: number;
  limit: number;
  ids?: string[];
  q?: string;
  category?: string;
  featured?: boolean;
  inStock?: boolean;
  minPrice?: number;
  maxPrice?: number;
  sort: 'newest' | 'price_asc' | 'price_desc' | 'best_selling' | 'top_rated';
}

export interface AdminProductQueryInput extends PublicProductQueryInput {
  status?: ProductStatus;
  categoryId?: string;
}

export class CatalogService {
  constructor(private readonly storageProvider?: StorageProvider) {}

  // ============================================================================
  // ADMIN CATEGORY CRUD
  // ============================================================================

  public async listAdminCategories(): Promise<CategoryDto[]> {
    const rows = await prisma.category.findMany({
      orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
      include: { _count: { select: { products: true } } },
    });
    return rows.map(toCategoryDto);
  }

  public async createCategory(
    actorUserId: string,
    input: {
      parentId?: string | null;
      slug?: string;
      nameEn: string;
      nameTa: string;
      descriptionEn?: string;
      descriptionTa?: string;
      imageUrl?: string | null;
      sortOrder: number;
      isActive: boolean;
    },
    ipAddress?: string,
  ): Promise<CategoryDto> {
    const slug = input.slug ?? slugifyText(input.nameEn);

    if (input.parentId) {
      const parent = await prisma.category.findUnique({
        where: { id: input.parentId },
        select: { id: true },
      });
      if (!parent) {
        throw new AppError(404, 'PARENT_CATEGORY_NOT_FOUND', 'Parent category not found');
      }
    }

    const dupSlug = await prisma.category.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (dupSlug) {
      throw new AppError(409, 'SLUG_EXISTS', `Category slug "${slug}" is already in use`);
    }

    const created = await prisma.$transaction(async (tx) => {
      const category = await tx.category.create({
        data: {
          parentId: input.parentId ?? null,
          slug,
          nameEn: input.nameEn,
          nameTa: input.nameTa,
          descriptionEn: input.descriptionEn ?? null,
          descriptionTa: input.descriptionTa ?? null,
          imageUrl: input.imageUrl ?? null,
          sortOrder: input.sortOrder,
          isActive: input.isActive,
        },
        include: { _count: { select: { products: true } } },
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: 'CREATE_CATEGORY',
          entityType: 'Category',
          entityId: category.id,
          metadata: { slug: category.slug },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });

      return category;
    });

    return toCategoryDto(created);
  }

  public async updateCategory(
    actorUserId: string,
    id: string,
    input: {
      parentId?: string | null;
      slug?: string;
      nameEn?: string;
      nameTa?: string;
      descriptionEn?: string;
      descriptionTa?: string;
      imageUrl?: string | null;
      sortOrder?: number;
      isActive?: boolean;
    },
    ipAddress?: string,
  ): Promise<CategoryDto> {
    const existing = await prisma.category.findUnique({
      where: { id },
      select: { id: true, slug: true },
    });
    if (!existing) {
      throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
    }

    if (input.parentId === id) {
      throw new AppError(400, 'INVALID_PARENT_CATEGORY', 'Category cannot be its own parent');
    }

    if (input.parentId) {
      const parent = await prisma.category.findUnique({
        where: { id: input.parentId },
        select: { id: true },
      });
      if (!parent) {
        throw new AppError(404, 'PARENT_CATEGORY_NOT_FOUND', 'Parent category not found');
      }
    }

    if (input.slug && input.slug !== existing.slug) {
      const dup = await prisma.category.findFirst({
        where: { slug: input.slug, id: { not: id } },
        select: { id: true },
      });
      if (dup) {
        throw new AppError(409, 'SLUG_EXISTS', `Category slug "${input.slug}" is already in use`);
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const category = await tx.category.update({
        where: { id },
        data: {
          ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
          ...(input.slug !== undefined ? { slug: input.slug } : {}),
          ...(input.nameEn !== undefined ? { nameEn: input.nameEn } : {}),
          ...(input.nameTa !== undefined ? { nameTa: input.nameTa } : {}),
          ...(input.descriptionEn !== undefined ? { descriptionEn: input.descriptionEn } : {}),
          ...(input.descriptionTa !== undefined ? { descriptionTa: input.descriptionTa } : {}),
          ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
        include: { _count: { select: { products: true } } },
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: 'UPDATE_CATEGORY',
          entityType: 'Category',
          entityId: id,
          metadata: { slug: category.slug },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });

      return category;
    });

    return toCategoryDto(updated);
  }

  public async deleteCategory(actorUserId: string, id: string, ipAddress?: string): Promise<void> {
    const existing = await prisma.category.findUnique({
      where: { id },
      include: { _count: { select: { products: true, children: true } } },
    });

    if (!existing) {
      throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
    }

    if (existing._count.products > 0 || existing._count.children > 0) {
      throw new AppError(
        409,
        'CATEGORY_IN_USE',
        'Cannot delete a category that has products or subcategories. Deactivate it instead.',
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.category.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: 'DELETE_CATEGORY',
          entityType: 'Category',
          entityId: id,
          metadata: { slug: existing.slug },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });
    });
  }

  // ============================================================================
  // ADMIN PRODUCT CRUD
  // ============================================================================

  public async listAdminProducts(
    query: AdminProductQueryInput,
  ): Promise<PaginatedResultDto<AdminProductDto>> {
    const where: Prisma.ProductWhereInput = {};

    if (query.status) {
      where.status = query.status;
    }
    if (query.categoryId) {
      where.categoryId = query.categoryId;
    }
    if (query.featured !== undefined) {
      where.isFeatured = query.featured;
    }
    if (query.inStock !== undefined) {
      where.stockQty = query.inStock ? { gt: 0 } : { lte: 0 };
    }
    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      where.sellingPrice = {
        ...(query.minPrice !== undefined ? { gte: query.minPrice } : {}),
        ...(query.maxPrice !== undefined ? { lte: query.maxPrice } : {}),
      };
    }
    if (query.q && query.q.length > 0) {
      where.OR = [
        { nameEn: { contains: query.q, mode: 'insensitive' } },
        { nameTa: { contains: query.q, mode: 'insensitive' } },
        { sku: { contains: query.q, mode: 'insensitive' } },
        { barcode: { contains: query.q, mode: 'insensitive' } },
        { brand: { contains: query.q, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [totalItems, rows] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        orderBy: buildProductOrderBy(query.sort),
        skip,
        take: query.limit,
        select: ADMIN_PRODUCT_SELECT,
      }),
    ]);

    return {
      items: rows.map(toAdminProductDto),
      meta: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.limit)),
      },
    };
  }

  public async getAdminProductById(id: string): Promise<AdminProductDto> {
    const row = await prisma.product.findUnique({
      where: { id },
      select: ADMIN_PRODUCT_SELECT,
    });

    if (!row) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
    }

    return toAdminProductDto(row);
  }

  public async createProduct(
    actorUserId: string,
    input: {
      categoryId: string;
      sku: string;
      barcode?: string;
      slug?: string;
      nameEn: string;
      nameTa: string;
      descriptionEn?: string;
      descriptionTa?: string;
      brand?: string;
      productType: 'PACKAGED' | 'LOOSE_WEIGHT';
      unitType: 'PCS' | 'PACK' | 'KG' | 'GRAM' | 'LITRE' | 'ML';
      unitLabel: string;
      allowDecimalQty: boolean;
      minOrderQty: string;
      qtyStep: string;
      costPrice: string;
      mrp: string;
      sellingPrice: string;
      gstRatePercent: number;
      isTaxInclusive: boolean;
      trackBatches: boolean;
      lowStockThreshold: string;
      status: ProductStatus;
      isFeatured: boolean;
    },
    ipAddress?: string,
  ): Promise<AdminProductDto> {
    const slug = input.slug ?? slugifyText(input.nameEn);

    const category = await prisma.category.findUnique({
      where: { id: input.categoryId },
      select: { id: true },
    });
    if (!category) {
      throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
    }

    const [dupSku, dupSlug, dupBarcode] = await Promise.all([
      prisma.product.findUnique({ where: { sku: input.sku }, select: { id: true } }),
      prisma.product.findUnique({ where: { slug }, select: { id: true } }),
      input.barcode
        ? prisma.product.findUnique({ where: { barcode: input.barcode }, select: { id: true } })
        : Promise.resolve(null),
    ]);

    if (dupSku) {
      throw new AppError(409, 'SKU_EXISTS', `SKU "${input.sku}" is already assigned`);
    }
    if (dupSlug) {
      throw new AppError(409, 'SLUG_EXISTS', `Product slug "${slug}" is already in use`);
    }
    if (dupBarcode) {
      throw new AppError(
        409,
        'BARCODE_EXISTS',
        `Barcode "${input.barcode}" is already assigned to another product`,
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          categoryId: input.categoryId,
          sku: input.sku,
          barcode: input.barcode ?? null,
          slug,
          nameEn: input.nameEn,
          nameTa: input.nameTa,
          descriptionEn: input.descriptionEn ?? null,
          descriptionTa: input.descriptionTa ?? null,
          brand: input.brand ?? null,
          productType: input.productType,
          unitType: input.unitType,
          unitLabel: input.unitLabel,
          allowDecimalQty: input.allowDecimalQty,
          minOrderQty: input.minOrderQty,
          qtyStep: input.qtyStep,
          costPrice: input.costPrice,
          mrp: input.mrp,
          sellingPrice: input.sellingPrice,
          gstRatePercent: toMoneyString(input.gstRatePercent),
          isTaxInclusive: input.isTaxInclusive,
          trackBatches: input.trackBatches,
          lowStockThreshold: input.lowStockThreshold,
          status: input.status,
          isFeatured: input.isFeatured,
        },
        select: ADMIN_PRODUCT_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: 'CREATE_PRODUCT',
          entityType: 'Product',
          entityId: product.id,
          metadata: { sku: product.sku, status: product.status },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });

      return product;
    });

    return toAdminProductDto(created);
  }

  public async updateProduct(
    actorUserId: string,
    id: string,
    input: {
      categoryId?: string;
      sku?: string;
      barcode?: string;
      slug?: string;
      nameEn?: string;
      nameTa?: string;
      descriptionEn?: string;
      descriptionTa?: string;
      brand?: string;
      productType?: 'PACKAGED' | 'LOOSE_WEIGHT';
      unitType?: 'PCS' | 'PACK' | 'KG' | 'GRAM' | 'LITRE' | 'ML';
      unitLabel?: string;
      allowDecimalQty?: boolean;
      minOrderQty?: string;
      qtyStep?: string;
      costPrice?: string;
      mrp?: string;
      sellingPrice?: string;
      gstRatePercent?: number;
      isTaxInclusive?: boolean;
      trackBatches?: boolean;
      lowStockThreshold?: string;
      status?: ProductStatus;
      isFeatured?: boolean;
    },
    ipAddress?: string,
  ): Promise<AdminProductDto> {
    const existing = await prisma.product.findUnique({
      where: { id },
      select: { id: true, sku: true, slug: true, barcode: true, mrp: true, sellingPrice: true },
    });
    if (!existing) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
    }

    const nextSelling = Number(input.sellingPrice ?? existing.sellingPrice.toString());
    const nextMrp = Number(input.mrp ?? existing.mrp.toString());
    if (nextSelling > nextMrp) {
      throw new AppError(400, 'INVALID_PRICE', 'Selling price cannot exceed MRP');
    }

    if (input.categoryId) {
      const cat = await prisma.category.findUnique({
        where: { id: input.categoryId },
        select: { id: true },
      });
      if (!cat) {
        throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
      }
    }

    if (input.sku && input.sku !== existing.sku) {
      const dupSku = await prisma.product.findFirst({
        where: { sku: input.sku, id: { not: id } },
        select: { id: true },
      });
      if (dupSku) {
        throw new AppError(409, 'SKU_EXISTS', `SKU "${input.sku}" is already assigned`);
      }
    }

    if (input.slug && input.slug !== existing.slug) {
      const dupSlug = await prisma.product.findFirst({
        where: { slug: input.slug, id: { not: id } },
        select: { id: true },
      });
      if (dupSlug) {
        throw new AppError(409, 'SLUG_EXISTS', `Product slug "${input.slug}" is already in use`);
      }
    }

    if (input.barcode && input.barcode !== existing.barcode) {
      const dupBarcode = await prisma.product.findFirst({
        where: { barcode: input.barcode, id: { not: id } },
        select: { id: true },
      });
      if (dupBarcode) {
        throw new AppError(
          409,
          'BARCODE_EXISTS',
          `Barcode "${input.barcode}" is already assigned to another product`,
        );
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const product = await tx.product.update({
        where: { id },
        data: {
          ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
          ...(input.sku !== undefined ? { sku: input.sku } : {}),
          ...(input.barcode !== undefined ? { barcode: input.barcode } : {}),
          ...(input.slug !== undefined ? { slug: input.slug } : {}),
          ...(input.nameEn !== undefined ? { nameEn: input.nameEn } : {}),
          ...(input.nameTa !== undefined ? { nameTa: input.nameTa } : {}),
          ...(input.descriptionEn !== undefined ? { descriptionEn: input.descriptionEn } : {}),
          ...(input.descriptionTa !== undefined ? { descriptionTa: input.descriptionTa } : {}),
          ...(input.brand !== undefined ? { brand: input.brand } : {}),
          ...(input.productType !== undefined ? { productType: input.productType } : {}),
          ...(input.unitType !== undefined ? { unitType: input.unitType } : {}),
          ...(input.unitLabel !== undefined ? { unitLabel: input.unitLabel } : {}),
          ...(input.allowDecimalQty !== undefined
            ? { allowDecimalQty: input.allowDecimalQty }
            : {}),
          ...(input.minOrderQty !== undefined ? { minOrderQty: input.minOrderQty } : {}),
          ...(input.qtyStep !== undefined ? { qtyStep: input.qtyStep } : {}),
          ...(input.costPrice !== undefined ? { costPrice: input.costPrice } : {}),
          ...(input.mrp !== undefined ? { mrp: input.mrp } : {}),
          ...(input.sellingPrice !== undefined ? { sellingPrice: input.sellingPrice } : {}),
          ...(input.gstRatePercent !== undefined
            ? { gstRatePercent: toMoneyString(input.gstRatePercent) }
            : {}),
          ...(input.isTaxInclusive !== undefined ? { isTaxInclusive: input.isTaxInclusive } : {}),
          ...(input.trackBatches !== undefined ? { trackBatches: input.trackBatches } : {}),
          ...(input.lowStockThreshold !== undefined
            ? { lowStockThreshold: input.lowStockThreshold }
            : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.isFeatured !== undefined ? { isFeatured: input.isFeatured } : {}),
        },
        select: ADMIN_PRODUCT_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: 'UPDATE_PRODUCT',
          entityType: 'Product',
          entityId: id,
          metadata: { sku: product.sku, status: product.status },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });

      return product;
    });

    return toAdminProductDto(updated);
  }

  public async deleteProduct(actorUserId: string, id: string, ipAddress?: string): Promise<void> {
    const existing = await prisma.product.findUnique({
      where: { id },
      include: {
        images: {
          select: { url: true, thumbnailUrl: true },
        },
        _count: {
          select: {
            batches: true,
            onlineOrderItems: true,
            posSaleItems: true,
            inventoryMovements: true,
          },
        },
      },
    });

    if (!existing) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
    }

    if (
      existing._count.batches > 0 ||
      existing._count.onlineOrderItems > 0 ||
      existing._count.posSaleItems > 0 ||
      existing._count.inventoryMovements > 0
    ) {
      throw new AppError(
        409,
        'PRODUCT_IN_USE',
        'Cannot delete a product with batches, sales, or inventory movements. Archive it instead.',
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.product.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: 'DELETE_PRODUCT',
          entityType: 'Product',
          entityId: id,
          metadata: { sku: existing.sku },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });
    });

    if (this.storageProvider && existing.images.length > 0) {
      const urls = existing.images.flatMap((img) =>
        [img.url, img.thumbnailUrl].filter((u): u is string => Boolean(u)),
      );
      await Promise.allSettled(urls.map((u) => this.storageProvider!.deleteObject(u)));
    }
  }

  // ============================================================================
  // PUBLIC STOREFRONT CATALOG QUERIES (ACTIVE CATEGORIES & PUBLISHED PRODUCTS)
  // ============================================================================

  public async listPublicCategories(): Promise<CategoryDto[]> {
    const rows = await prisma.category.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
    });
    return rows.map(toCategoryDto);
  }

  public async listPublicProducts(
    query: PublicProductQueryInput,
  ): Promise<PaginatedResultDto<PublicProductDto>> {
    const where: Prisma.ProductWhereInput = {
      status: ProductStatus.PUBLISHED,
      category: { isActive: true },
    };

    if (query.ids && query.ids.length > 0) {
      where.id = { in: query.ids };
    }

    if (query.category) {
      const categoryFilter = UUID_REGEX.test(query.category)
        ? { id: query.category, isActive: true }
        : { slug: query.category, isActive: true };

      const matchedCat = await prisma.category.findFirst({
        where: categoryFilter,
        select: {
          id: true,
          children: {
            where: { isActive: true },
            select: { id: true },
          },
        },
      });

      if (!matchedCat) {
        return {
          items: [],
          meta: {
            page: query.page,
            limit: query.limit,
            totalItems: 0,
            totalPages: 1,
          },
        };
      }

      const categoryIds = [matchedCat.id, ...matchedCat.children.map((c) => c.id)];
      where.categoryId = { in: categoryIds };
    }

    if (query.featured !== undefined) {
      where.isFeatured = query.featured;
    }
    if (query.inStock !== undefined) {
      where.stockQty = query.inStock ? { gt: 0 } : { lte: 0 };
    }
    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      where.sellingPrice = {
        ...(query.minPrice !== undefined ? { gte: query.minPrice } : {}),
        ...(query.maxPrice !== undefined ? { lte: query.maxPrice } : {}),
      };
    }
    if (query.q && query.q.length > 0) {
      where.OR = [
        { nameEn: { contains: query.q, mode: 'insensitive' } },
        { nameTa: { contains: query.q, mode: 'insensitive' } },
        { brand: { contains: query.q, mode: 'insensitive' } },
        { sku: { contains: query.q, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [totalItems, rows] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        orderBy: buildProductOrderBy(query.sort),
        skip,
        take: query.limit,
        select: PUBLIC_PRODUCT_SELECT,
      }),
    ]);

    return {
      items: rows.map(toPublicProductDto),
      meta: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.limit)),
      },
    };
  }

  public async getPublicProductBySlug(slug: string): Promise<PublicProductDto> {
    const row = await prisma.product.findFirst({
      where: {
        slug: slug.trim().toLowerCase(),
        status: ProductStatus.PUBLISHED,
        category: { isActive: true },
      },
      select: PUBLIC_PRODUCT_SELECT,
    });

    if (!row) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
    }

    return toPublicProductDto(row);
  }
}
