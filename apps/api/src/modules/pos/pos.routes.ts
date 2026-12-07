import { Router } from 'express';
import {
  posBillPreviewSchema,
  posBillingHistoryQuerySchema,
  posCancelHeldBillSchema,
  posCashMovementSchema,
  posCloseShiftSchema,
  posCreateBillSchema,
  posCreateHeldBillSchema,
  posHeldBillListQuerySchema,
  posOpenShiftSchema,
  posProductLookupQuerySchema,
  posProductSearchQuerySchema,
  posResumeHeldBillSchema,
  posShiftListQuerySchema,
  posUpdateHeldBillSchema,
} from '@grand-market/shared';
import { UserRole } from '@prisma/client';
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
  const posRouter = Router();
  const posController = new PosController();

  // Authenticate & authorize strictly to internal POS-capable roles (CUSTOMER denied cleanly)
  posRouter.use(authenticate(), requireRole(UserRole.BILLING_STAFF, UserRole.ADMIN));

  posRouter.get(
    '/session',
    requirePosPermission('pos:session:read'),
    asyncHandler(posController.getSession),
  );

  // Catalog & barcode lookup (Phase 5.1 paths preserved)
  posRouter.get(
    '/products/lookup',
    requirePosPermission('pos:catalog:read'),
    validateQuery(posProductLookupQuerySchema),
    asyncHandler(posController.lookupProduct),
  );

  posRouter.get(
    '/products',
    requirePosPermission('pos:catalog:read'),
    validateQuery(posProductSearchQuerySchema),
    asyncHandler(posController.searchProducts),
  );

  // Shift management & drawer cash movements
  posRouter.post(
    '/shifts/open',
    requirePosPermission('pos:shift:manage'),
    validateBody(posOpenShiftSchema),
    asyncHandler(posController.openShift),
  );

  posRouter.get(
    '/shifts/active',
    requirePosPermission('pos:shift:manage'),
    asyncHandler(posController.getActiveShift),
  );

  posRouter.get(
    '/shifts',
    requirePosPermission('pos:shift:manage'),
    validateQuery(posShiftListQuerySchema),
    asyncHandler(posController.listShifts),
  );

  posRouter.get(
    '/shifts/:id',
    requirePosPermission('pos:shift:manage'),
    validateUuidParam('id', 'Shift ID'),
    asyncHandler(posController.getShiftById),
  );

  posRouter.post(
    '/shifts/:id/cash-movements',
    requirePosPermission('pos:cash_movement:manage'),
    validateUuidParam('id', 'Shift ID'),
    validateBody(posCashMovementSchema),
    asyncHandler(posController.recordCashMovement),
  );

  posRouter.post(
    '/shifts/:id/close',
    requirePosPermission('pos:shift:manage'),
    validateUuidParam('id', 'Shift ID'),
    validateBody(posCloseShiftSchema),
    asyncHandler(posController.closeShift),
  );

  // Billing preview, transactional checkout, history & receipts
  posRouter.post(
    '/bills/preview',
    requirePosPermission('pos:billing:preview'),
    validateBody(posBillPreviewSchema),
    asyncHandler(posController.previewBill),
  );

  posRouter.post(
    '/bills',
    requirePosPermission('pos:billing:create'),
    validateBody(posCreateBillSchema),
    asyncHandler(posController.createBill),
  );

  posRouter.get(
    '/bills',
    requirePosPermission('pos:billing:history:own'),
    validateQuery(posBillingHistoryQuerySchema),
    asyncHandler(posController.listBills),
  );

  posRouter.get(
    '/bills/:id',
    requirePosPermission('pos:billing:history:own'),
    validateUuidParam('id', 'POS Bill ID'),
    asyncHandler(posController.getBillById),
  );

  posRouter.get(
    '/bills/:id/receipt',
    requirePosPermission('pos:billing:history:own'),
    validateUuidParam('id', 'POS Bill ID'),
    asyncHandler(posController.getBillReceipt),
  );

  posRouter.post(
    '/bills/:id/reprint',
    requirePosPermission('pos:receipt:reprint'),
    validateUuidParam('id', 'POS Bill ID'),
    asyncHandler(posController.reprintBillReceipt),
  );

  // Held bills lifecycle (unsettled carts saved to PostgreSQL)
  posRouter.get(
    '/held-bills',
    requirePosPermission('pos:held:manage'),
    validateQuery(posHeldBillListQuerySchema),
    asyncHandler(posController.listHeldBills),
  );

  posRouter.post(
    '/held-bills',
    requirePosPermission('pos:held:manage'),
    validateBody(posCreateHeldBillSchema),
    asyncHandler(posController.saveHeldBill),
  );

  posRouter.get(
    '/held-bills/:id',
    requirePosPermission('pos:held:manage'),
    validateUuidParam('id', 'Held Bill ID'),
    asyncHandler(posController.getHeldBillById),
  );

  posRouter.patch(
    '/held-bills/:id',
    requirePosPermission('pos:held:manage'),
    validateUuidParam('id', 'Held Bill ID'),
    validateBody(posUpdateHeldBillSchema),
    asyncHandler(posController.updateHeldBill),
  );

  posRouter.post(
    '/held-bills/:id/resume',
    requirePosPermission('pos:held:manage'),
    validateUuidParam('id', 'Held Bill ID'),
    validateBody(posResumeHeldBillSchema),
    asyncHandler(posController.resumeHeldBill),
  );

  posRouter.post(
    '/held-bills/:id/cancel',
    requirePosPermission('pos:held:manage'),
    validateUuidParam('id', 'Held Bill ID'),
    validateBody(posCancelHeldBillSchema),
    asyncHandler(posController.cancelHeldBill),
  );

  return posRouter;
}
