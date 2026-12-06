import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { createEmployeeSchema, updateEmployeeStatusSchema } from '@grand-market/shared';
import { env } from '../../config/env';
import { authenticate, requireRole } from '../../middlewares/auth.middleware';
import { validateBody } from '../../middlewares/validate.middleware';
import { asyncHandler } from '../../utils/async-handler';
import { registerAdminCatalogRoutes } from '../catalog/catalog.routes';
import { registerAdminInventoryRoutes } from '../inventory/inventory.routes';
import { registerAdminMediaRoutes } from '../media/media.routes';
import { createStorageProvider, type StorageProvider } from '../media/storage.provider';
import { AdminController } from './admin.controller';

export interface AdminRouterOptions {
  storageProvider?: StorageProvider;
  maxUploadBytes?: number;
}

export function createAdminRouter(options: AdminRouterOptions = {}): Router {
  const router = Router();
  const controller = new AdminController();
  const storageProvider = options.storageProvider ?? createStorageProvider();

  router.use(authenticate(), requireRole(UserRole.ADMIN));

  router.get('/overview', asyncHandler(controller.getOverview));
  router.get('/employees', asyncHandler(controller.listEmployees));
  router.post(
    '/employees',
    validateBody(createEmployeeSchema),
    asyncHandler(controller.createEmployee),
  );
  router.patch(
    '/employees/:id/status',
    validateBody(updateEmployeeStatusSchema),
    asyncHandler(controller.updateEmployeeStatus),
  );

  registerAdminCatalogRoutes(router, storageProvider);
  registerAdminMediaRoutes(
    router,
    storageProvider,
    options.maxUploadBytes ?? env.MAX_UPLOAD_SIZE_BYTES,
  );
  registerAdminInventoryRoutes(router);

  return router;
}
