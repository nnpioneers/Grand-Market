import type { NextFunction, Request, RequestHandler, Response, Router } from 'express';
import multer from 'multer';
import { updateProductImageSchema } from '@grand-market/shared';
import { env } from '../../config/env';
import { validateBody, validateUuidParam } from '../../middlewares/validate.middleware';
import { AppError } from '../../utils/app-error';
import { asyncHandler } from '../../utils/async-handler';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';
import type { StorageProvider } from './storage.provider';

function createUploadMiddleware(maxFileSizeBytes: number): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxFileSizeBytes,
      files: 5,
    },
  }).array('images', 5);

  return (req: Request, res: Response, next: NextFunction) => {
    upload(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }

      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          next(
            new AppError(
              413,
              'FILE_TOO_LARGE',
              `Image exceeds maximum allowed size of ${Math.floor(maxFileSizeBytes / (1024 * 1024))} MB`,
            ),
          );
          return;
        }
        next(new AppError(400, 'INVALID_UPLOAD_REQUEST', err.message));
        return;
      }

      next(err);
    });
  };
}

/**
 * Registers Admin product image routes (mounted behind authenticate() + requireRole('ADMIN')).
 */
export function registerAdminMediaRoutes(
  router: Router,
  storageProvider: StorageProvider,
  maxUploadBytes: number = env.MAX_UPLOAD_SIZE_BYTES,
): void {
  const controller = new MediaController(new MediaService(storageProvider, maxUploadBytes));
  const uploadMiddleware = createUploadMiddleware(maxUploadBytes);

  router.post(
    '/products/:id/images',
    validateUuidParam('id', 'Product ID'),
    uploadMiddleware,
    asyncHandler(controller.uploadProductImages),
  );
  router.patch(
    '/products/:id/images/:imageId/primary',
    validateUuidParam('id', 'Product ID'),
    validateUuidParam('imageId', 'Image ID'),
    asyncHandler(controller.setPrimaryImage),
  );
  router.patch(
    '/products/:id/images/:imageId',
    validateUuidParam('id', 'Product ID'),
    validateUuidParam('imageId', 'Image ID'),
    validateBody(updateProductImageSchema),
    asyncHandler(controller.updateImage),
  );
  router.delete(
    '/products/:id/images/:imageId',
    validateUuidParam('id', 'Product ID'),
    validateUuidParam('imageId', 'Image ID'),
    asyncHandler(controller.deleteImage),
  );
}
