import { Router } from 'express';
import {
  adminProductQuerySchema,
  createCategorySchema,
  createProductSchema,
  publicProductQuerySchema,
  updateCategorySchema,
  updateProductSchema,
} from '@grand-market/shared';
import {
  validateBody,
  validateQuery,
  validateUuidParam,
} from '../../middlewares/validate.middleware';
import { asyncHandler } from '../../utils/async-handler';
import type { StorageProvider } from '../media/storage.provider';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';

/**
 * Admin catalog routes (must be mounted behind authenticate() + requireRole('ADMIN')).
 */
export function registerAdminCatalogRoutes(
  router: Router,
  storageProvider?: StorageProvider,
): void {
  const controller = new CatalogController(new CatalogService(storageProvider));

  router.get('/categories', asyncHandler(controller.listAdminCategories));
  router.post(
    '/categories',
    validateBody(createCategorySchema),
    asyncHandler(controller.createCategory),
  );
  router.patch(
    '/categories/:id',
    validateUuidParam('id', 'Category ID'),
    validateBody(updateCategorySchema),
    asyncHandler(controller.updateCategory),
  );
  router.delete(
    '/categories/:id',
    validateUuidParam('id', 'Category ID'),
    asyncHandler(controller.deleteCategory),
  );

  router.get(
    '/products',
    validateQuery(adminProductQuerySchema),
    asyncHandler(controller.listAdminProducts),
  );
  router.get(
    '/products/:id',
    validateUuidParam('id', 'Product ID'),
    asyncHandler(controller.getAdminProductById),
  );
  router.post(
    '/products',
    validateBody(createProductSchema),
    asyncHandler(controller.createProduct),
  );
  router.patch(
    '/products/:id',
    validateUuidParam('id', 'Product ID'),
    validateBody(updateProductSchema),
    asyncHandler(controller.updateProduct),
  );
  router.delete(
    '/products/:id',
    validateUuidParam('id', 'Product ID'),
    asyncHandler(controller.deleteProduct),
  );
}

/**
 * Public storefront catalog routes (only active categories and PUBLISHED products).
 */
export function createStoreCatalogRouter(): Router {
  const router = Router();
  const controller = new CatalogController();

  router.get('/categories', asyncHandler(controller.listPublicCategories));
  router.get(
    '/products',
    validateQuery(publicProductQuerySchema),
    asyncHandler(controller.listPublicProducts),
  );
  router.get('/products/:slug', asyncHandler(controller.getPublicProductBySlug));

  return router;
}
