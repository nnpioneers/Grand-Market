import { Router } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { StoreController } from './store.controller';

export function createStoreRouter(): Router {
  const router = Router();
  const controller = new StoreController();

  router.get('/config', asyncHandler(controller.getPublicConfig));

  return router;
}
