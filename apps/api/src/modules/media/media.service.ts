import crypto from 'node:crypto';
import { UserRole } from '@prisma/client';
import { MAX_PRODUCT_IMAGES_PER_PRODUCT, type ProductImageDto } from '@grand-market/shared';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';
import { validateAndProcessProductImage } from './image-validator';
import type { StorageProvider } from './storage.provider';

export interface UploadedImageInput {
  buffer: Buffer;
}

function toImageDto(row: {
  id: string;
  url: string;
  thumbnailUrl: string | null;
  altText: string | null;
  isPrimary: boolean;
  sortOrder: number;
}): ProductImageDto {
  return {
    id: row.id,
    url: row.url,
    thumbnailUrl: row.thumbnailUrl,
    altText: row.altText,
    isPrimary: row.isPrimary,
    sortOrder: row.sortOrder,
  };
}

export class MediaService {
  constructor(
    private readonly storage: StorageProvider,
    private readonly maxUploadBytes: number = env.MAX_UPLOAD_SIZE_BYTES,
  ) {}

  public async uploadProductImages(
    actorUserId: string,
    productId: string,
    files: UploadedImageInput[],
    options: { altText?: string; isPrimary?: boolean },
    ipAddress?: string,
    beforeCommitHook?: () => Promise<void>,
  ): Promise<ProductImageDto[]> {
    if (!files || files.length === 0) {
      throw new AppError(400, 'NO_FILES_UPLOADED', 'At least one image file is required');
    }

    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, _count: { select: { images: true } } },
    });

    if (!product) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
    }

    if (product._count.images + files.length > MAX_PRODUCT_IMAGES_PER_PRODUCT) {
      throw new AppError(
        400,
        'MAX_IMAGES_EXCEEDED',
        `A product can have at most ${MAX_PRODUCT_IMAGES_PER_PRODUCT} images`,
      );
    }

    // Validate magic bytes, size, and process every image before writing any files to storage
    const processedList = await Promise.all(
      files.map((file) => validateAndProcessProductImage(file.buffer, this.maxUploadBytes)),
    );

    const savedKeys: string[] = [];
    const savedOutputs: Array<{ url: string; thumbnailUrl: string }> = [];

    try {
      for (const item of processedList) {
        const fileId = crypto.randomUUID();
        const fullKey = `products/${productId}/${fileId}.${item.extension}`;
        const thumbKey = `products/${productId}/${fileId}-thumb.${item.extension}`;

        const [fullSaved, thumbSaved] = await Promise.all([
          this.storage.saveObject({
            key: fullKey,
            buffer: item.fullBuffer,
            contentType: item.contentType,
          }),
          this.storage.saveObject({
            key: thumbKey,
            buffer: item.thumbBuffer,
            contentType: item.contentType,
          }),
        ]);

        savedKeys.push(fullSaved.key, thumbSaved.key);
        savedOutputs.push({ url: fullSaved.url, thumbnailUrl: thumbSaved.url });
      }

      const createdImages = await prisma.$transaction(async (tx) => {
        // Serialize concurrent image mutations on the same product
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE
        `;
        if (locked.length === 0) {
          throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
        }

        const existingImages = await tx.productImage.findMany({
          where: { productId },
          orderBy: { sortOrder: 'desc' },
          select: { id: true, sortOrder: true },
        });

        if (existingImages.length + savedOutputs.length > MAX_PRODUCT_IMAGES_PER_PRODUCT) {
          throw new AppError(
            400,
            'MAX_IMAGES_EXCEEDED',
            `A product can have at most ${MAX_PRODUCT_IMAGES_PER_PRODUCT} images`,
          );
        }

        const makeFirstPrimary = options.isPrimary === true || existingImages.length === 0;
        if (makeFirstPrimary && existingImages.length > 0) {
          await tx.productImage.updateMany({
            where: { productId, isPrimary: true },
            data: { isPrimary: false },
          });
        }

        let nextSortOrder = existingImages.length > 0 ? (existingImages[0]?.sortOrder ?? 0) + 1 : 0;

        const inserted: ProductImageDto[] = [];
        for (let i = 0; i < savedOutputs.length; i += 1) {
          const out = savedOutputs[i]!;
          const row = await tx.productImage.create({
            data: {
              productId,
              url: out.url,
              thumbnailUrl: out.thumbnailUrl,
              altText: options.altText?.trim() || null,
              isPrimary: makeFirstPrimary && i === 0,
              sortOrder: nextSortOrder,
            },
          });
          nextSortOrder += 1;
          inserted.push(toImageDto(row));
        }

        if (beforeCommitHook) {
          await beforeCommitHook();
        }

        await tx.auditLog.create({
          data: {
            actorUserId,
            actorRole: UserRole.ADMIN,
            action: 'UPLOAD_PRODUCT_IMAGES',
            entityType: 'Product',
            entityId: productId,
            metadata: { count: inserted.length, imageIds: inserted.map((img) => img.id) },
            ipAddress: ipAddress?.slice(0, 64),
          },
        });

        return inserted;
      });

      return createdImages;
    } catch (err) {
      await Promise.allSettled(savedKeys.map((key) => this.storage.deleteObject(key)));
      throw err;
    }
  }

  public async setPrimaryImage(
    actorUserId: string,
    productId: string,
    imageId: string,
    ipAddress?: string,
  ): Promise<ProductImageDto> {
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE`;

      const target = await tx.productImage.findFirst({
        where: { id: imageId, productId },
      });

      if (!target) {
        throw new AppError(404, 'IMAGE_NOT_FOUND', 'Product image not found');
      }

      await tx.productImage.updateMany({
        where: { productId, isPrimary: true },
        data: { isPrimary: false },
      });

      const primary = await tx.productImage.update({
        where: { id: imageId },
        data: { isPrimary: true },
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: 'SET_PRIMARY_PRODUCT_IMAGE',
          entityType: 'ProductImage',
          entityId: imageId,
          metadata: { productId },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });

      return primary;
    });

    return toImageDto(updated);
  }

  public async updateImage(
    actorUserId: string,
    productId: string,
    imageId: string,
    input: { altText?: string | null; sortOrder?: number; isPrimary?: boolean },
    ipAddress?: string,
  ): Promise<ProductImageDto> {
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE`;

      const target = await tx.productImage.findFirst({
        where: { id: imageId, productId },
      });

      if (!target) {
        throw new AppError(404, 'IMAGE_NOT_FOUND', 'Product image not found');
      }

      if (input.isPrimary === true) {
        await tx.productImage.updateMany({
          where: { productId, id: { not: imageId }, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      const row = await tx.productImage.update({
        where: { id: imageId },
        data: {
          ...(input.altText !== undefined ? { altText: input.altText } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          ...(input.isPrimary !== undefined ? { isPrimary: input.isPrimary } : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: 'UPDATE_PRODUCT_IMAGE',
          entityType: 'ProductImage',
          entityId: imageId,
          metadata: { productId },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });

      return row;
    });

    return toImageDto(updated);
  }

  public async deleteImage(
    actorUserId: string,
    productId: string,
    imageId: string,
    ipAddress?: string,
  ): Promise<void> {
    const deletedUrls = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE`;

      const target = await tx.productImage.findFirst({
        where: { id: imageId, productId },
      });

      if (!target) {
        throw new AppError(404, 'IMAGE_NOT_FOUND', 'Product image not found');
      }

      await tx.productImage.delete({ where: { id: imageId } });

      if (target.isPrimary) {
        const nextPrimary = await tx.productImage.findFirst({
          where: { productId },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        });
        if (nextPrimary) {
          await tx.productImage.update({
            where: { id: nextPrimary.id },
            data: { isPrimary: true },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: 'DELETE_PRODUCT_IMAGE',
          entityType: 'ProductImage',
          entityId: imageId,
          metadata: { productId },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });

      return [target.url, target.thumbnailUrl].filter((u): u is string => Boolean(u));
    });

    await Promise.allSettled(deletedUrls.map((url) => this.storage.deleteObject(url)));
  }
}
