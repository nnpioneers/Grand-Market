import type { Router } from 'express';
import { z } from 'zod';
import {
  FULFILLMENT_TYPES,
  cartItemUpsertSchema,
  guestCartMergeSchema,
} from '@grand-market/shared';
import {
  validateBody,
  validateQuery,
  validateUuidParam,
} from '../../middlewares/validate.middleware';
import { asyncHandler } from '../../utils/async-handler';
import { CartController } from './cart.controller';

const cartQuerySchema = z.object({
  fulfillmentType: z.enum(FULFILLMENT_TYPES).default('HOME_DELIVERY'),
});

/**
 * Registers customer persistent shopping cart endpoints behind CUSTOMER auth middleware.
 */
export function registerCustomerCartRoutes(router: Router): void {
  const controller = new CartController();

  router.get('/cart', validateQuery(cartQuerySchema), asyncHandler(controller.getCart));
  router.post(
    '/cart/items',
    validateBody(cartItemUpsertSchema),
    asyncHandler(controller.addCartItem),
  );
  router.put(
    '/cart/items',
    validateBody(cartItemUpsertSchema),
    asyncHandler(controller.setCartItem),
  );
  router.delete(
    '/cart/items/:productId',
    validateUuidParam('productId', 'Product ID'),
    asyncHandler(controller.removeCartItem),
  );
  router.delete('/cart', asyncHandler(controller.clearCart));
  router.post(
    '/cart/merge',
    validateBody(guestCartMergeSchema),
    asyncHandler(controller.mergeGuestCart),
  );
}
