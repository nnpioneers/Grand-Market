import type { Router } from 'express';
import {
  adjustInventorySchema,
  batchQuerySchema,
  movementQuerySchema,
  receiveBatchSchema,
  updateBatchStatusSchema,
} from '@grand-market/shared';
import {
  validateBody,
  validateQuery,
  validateUuidParam,
} from '../../middlewares/validate.middleware';
import { asyncHandler } from '../../utils/async-handler';
import { InventoryController } from './inventory.controller';

/**
 * Registers Admin centralized inventory routes (mounted behind authenticate() + requireRole('ADMIN')).
 */
export function registerAdminInventoryRoutes(router: Router): void {
  const controller = new InventoryController();

  router.get(
    '/inventory/batches',
    validateQuery(batchQuerySchema),
    asyncHandler(controller.listBatches),
  );
  router.post(
    '/inventory/batches',
    validateBody(receiveBatchSchema),
    asyncHandler(controller.receiveBatch),
  );
  router.post('/inventory/batches/expire-sweep', asyncHandler(controller.sweepExpiredBatches));
  router.patch(
    '/inventory/batches/:batchId/status',
    validateUuidParam('batchId', 'Batch ID'),
    validateBody(updateBatchStatusSchema),
    asyncHandler(controller.updateBatchStatus),
  );
  router.post(
    '/inventory/adjust',
    validateBody(adjustInventorySchema),
    asyncHandler(controller.adjustInventory),
  );
  router.get('/inventory/alerts', asyncHandler(controller.getAlerts));
  router.get(
    '/inventory/movements',
    validateQuery(movementQuerySchema),
    asyncHandler(controller.listMovements),
  );
}
