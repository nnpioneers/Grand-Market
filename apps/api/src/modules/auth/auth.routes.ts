import { Router } from 'express';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registerCustomerSchema,
  resetPasswordSchema,
} from '@grand-market/shared';
import { authenticate } from '../../middlewares/auth.middleware';
import { verifyCookieCsrf } from '../../middlewares/csrf.middleware';
import { createAuthRateLimiter } from '../../middlewares/rate-limiters';
import { validateBody } from '../../middlewares/validate.middleware';
import { asyncHandler } from '../../utils/async-handler';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { DisabledOtpProvider, type OtpProvider } from './otp.provider';

export interface AuthRouterOptions {
  otpProvider?: OtpProvider;
  authRateLimitMax?: number;
}

export function createAuthRouter(options: AuthRouterOptions = {}): Router {
  const router = Router();
  const authService = new AuthService(options.otpProvider ?? new DisabledOtpProvider());
  const controller = new AuthController(authService);
  const authLimiter = createAuthRateLimiter(options.authRateLimitMax);

  router.post(
    '/register',
    authLimiter,
    validateBody(registerCustomerSchema),
    asyncHandler(controller.register),
  );
  router.post(
    '/login',
    authLimiter,
    validateBody(loginSchema),
    asyncHandler(controller.loginCustomer),
  );
  router.post(
    '/pos/login',
    authLimiter,
    validateBody(loginSchema),
    asyncHandler(controller.loginPos),
  );
  router.post(
    '/admin/login',
    authLimiter,
    validateBody(loginSchema),
    asyncHandler(controller.loginAdmin),
  );

  router.post('/refresh', verifyCookieCsrf, asyncHandler(controller.refresh));
  router.post('/logout', verifyCookieCsrf, asyncHandler(controller.logout));
  router.post('/logout-all', authenticate(), asyncHandler(controller.logoutAll));

  router.get('/me', authenticate(), asyncHandler(controller.me));
  router.post(
    '/change-password',
    authenticate(),
    validateBody(changePasswordSchema),
    asyncHandler(controller.changePassword),
  );
  router.post(
    '/forgot-password',
    authLimiter,
    validateBody(forgotPasswordSchema),
    asyncHandler(controller.forgotPassword),
  );
  router.post(
    '/reset-password',
    authLimiter,
    validateBody(resetPasswordSchema),
    asyncHandler(controller.resetPassword),
  );

  return router;
}
