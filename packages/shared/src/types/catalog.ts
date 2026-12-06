import type { ProductStatus, ProductType, UnitType } from './enums';

export interface CategoryDto {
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
  productCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductImageDto {
  id: string;
  url: string;
  thumbnailUrl: string | null;
  altText: string | null;
  isPrimary: boolean;
  sortOrder: number;
}

export interface ProductCategorySummaryDto {
  id: string;
  slug: string;
  nameEn: string;
  nameTa: string;
}

export interface PublicProductDto {
  id: string;
  categoryId: string;
  category: ProductCategorySummaryDto;
  sku: string;
  barcode: string | null;
  slug: string;
  nameEn: string;
  nameTa: string;
  descriptionEn: string | null;
  descriptionTa: string | null;
  brand: string | null;
  productType: ProductType;
  unitType: UnitType;
  unitLabel: string;
  allowDecimalQty: boolean;
  minOrderQty: string;
  qtyStep: string;
  mrp: string;
  sellingPrice: string;
  gstRatePercent: string;
  isTaxInclusive: boolean;
  stockQty: string;
  inStock: boolean;
  isFeatured: boolean;
  totalSoldCount: string;
  avgRating: string;
  reviewCount: number;
  images: ProductImageDto[];
  createdAt: string;
}

export interface AdminProductDto extends PublicProductDto {
  costPrice: string;
  trackBatches: boolean;
  lowStockThreshold: string;
  status: ProductStatus;
  updatedAt: string;
}

export interface PaginationMetaDto {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export interface PaginatedResultDto<T> {
  items: T[];
  meta: PaginationMetaDto;
}

