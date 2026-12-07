import { Router } from 'express';
import { UserRole } from '@prisma/client';
import {
  addressInputSchema,
  addressUpdateSchema,
  updateCustomerProfileSchema,
} from '@grand-market/shared';
import { authenticate, requireRole } from '../../middlewares/auth.middleware';
import { validateBody } from '../../middlewares/validate.middleware';
import { asyncHandler } from '../../utils/async-handler';
import { registerCustomerCartRoutes } from '../cart/cart.routes';
import { registerCustomerOrderRoutes } from '../orders/order.routes';
import { CustomerController } from './customer.controller';

export function createCustomerRouter(): Router {
  const router = Router();
  const controller = new CustomerController();

  router.use(authenticate(), requireRole(UserRole.CUSTOMER));

  router.get('/profile', asyncHandler(controller.getProfile));
  router.patch(
    '/profile',
    validateBody(updateCustomerProfileSchema),
    asyncHandler(controller.updateProfile),
  );

  router.get('/addresses', asyncHandler(controller.listAddresses));
  router.post(
    '/addresses',
    validateBody(addressInputSchema),
    asyncHandler(controller.createAddress),
  );
  router.patch(
    '/addresses/:id',
    validateBody(addressUpdateSchema),
    asyncHandler(controller.updateAddress),
  );
  router.patch('/addresses/:id/default', asyncHandler(controller.setDefaultAddress));
  router.delete('/addresses/:id', asyncHandler(controller.deleteAddress));

  registerCustomerCartRoutes(router);
  registerCustomerOrderRoutes(router);

  return router;
}
