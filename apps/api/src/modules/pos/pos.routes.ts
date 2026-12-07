import { Router } from 'express';
import { UserRole } from '@prisma/client';
import {
  posBillingHistoryQuerySchema,
  posBillPreviewSchema,
  posProductLookupQuerySchema,
  posProductSearchQuerySchema,
} from '@grand-market/shared';
import { authenticate, requireRole } from '../../middlewares/auth.middleware';
import {
  validateBody,
  validateQuery,
  validateUuidParam,
} from '../../middlewares/validate.middleware';
import { asyncHandler } from '../../utils/async-handler';
import { PosController } from './pos.controller';
import { requirePosPermission } from './pos.permissions';

export function createPosRouter(): Router {
  const router = Router();
  const controller = new PosController();

  router.use(authenticate(), requireRole(UserRole.BILLING_STAFF, UserRole.ADMIN));

  router.get(
    '/session',
    requirePosPermission('pos:session:read'),
    asyncHandler(controller.getSession),
  );

  router.get(
    '/products/lookup',
    requirePosPermission('pos:catalog:read'),
    validateQuery(posProductLookupQuerySchema),
    asyncHandler(controller.lookupProduct),
  );

  router.get(
    '/products',
    requirePosPermission('pos:catalog:read'),
    validateQuery(posProductSearchQuerySchema),
    asyncHandler(controller.searchProducts),
  );

  router.post(
    '/bills/preview',
    requirePosPermission('pos:billing:preview'),
    validateBody(posBillPreviewSchema),
    asyncHandler(controller.previewBill),
  );

  router.get(
    '/bills',
    requirePosPermission('pos:billing:history:own'),
    validateQuery(posBillingHistoryQuerySchema),
    asyncHandler(controller.listBills),
  );

  router.get(
    '/bills/:id',
    requirePosPermission('pos:billing:history:own'),
    validateUuidParam('id', 'POS Bill ID'),
    asyncHandler(controller.getBillById),
  );

  return router;
}
