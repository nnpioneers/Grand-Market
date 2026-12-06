import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { createEmployeeSchema, updateEmployeeStatusSchema } from '@grand-market/shared';
import { authenticate, requireRole } from '../../middlewares/auth.middleware';
import { validateBody } from '../../middlewares/validate.middleware';
import { asyncHandler } from '../../utils/async-handler';
import { registerAdminCatalogRoutes } from '../catalog/catalog.routes';
import { AdminController } from './admin.controller';

export function createAdminRouter(): Router {
  const router = Router();
  const controller = new AdminController();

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

  registerAdminCatalogRoutes(router);

  return router;
}
