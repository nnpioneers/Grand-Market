import type { Router } from 'express';
import { cancelOrderSchema, orderQuerySchema, placeOrderSchema } from '@grand-market/shared';
import {
  validateBody,
  validateQuery,
  validateUuidParam,
} from '../../middlewares/validate.middleware';
import { asyncHandler } from '../../utils/async-handler';
import { OrderController } from './order.controller';

/**
 * Registers customer checkout, order history, detail, and cancellation routes
 * behind authenticate() + requireRole('CUSTOMER').
 */
export function registerCustomerOrderRoutes(router: Router): void {
  const controller = new OrderController();

  router.post('/orders', validateBody(placeOrderSchema), asyncHandler(controller.placeOrder));
  router.get('/orders', validateQuery(orderQuerySchema), asyncHandler(controller.listOrders));
  router.get(
    '/orders/:id',
    validateUuidParam('id', 'Order ID'),
    asyncHandler(controller.getOrderById),
  );
  router.post(
    '/orders/:id/cancel',
    validateUuidParam('id', 'Order ID'),
    validateBody(cancelOrderSchema),
    asyncHandler(controller.cancelOrder),
  );
}
