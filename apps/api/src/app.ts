import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { env } from './config/env';
import { logger } from './config/logger';
import { errorHandler } from './middlewares/error-handler';
import { notFoundHandler } from './middlewares/not-found';
import { createAdminRouter } from './modules/admin/admin.routes';
import { createAuthRouter } from './modules/auth/auth.routes';
import type { OtpProvider } from './modules/auth/otp.provider';
import { createStoreCatalogRouter } from './modules/catalog/catalog.routes';
import { createCustomerRouter } from './modules/customer/customer.routes';
import { createHealthRouter, type DatabaseHealthCheck } from './modules/health/health.routes';
import { createPosRouter } from './modules/pos/pos.routes';

export interface CreateAppOptions {
  checkDatabase?: DatabaseHealthCheck;
  otpProvider?: OtpProvider;
  authRateLimitMax?: number;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();

  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
      credentials: true,
    }),
  );
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  if (env.NODE_ENV !== 'test') {
    app.use(pinoHttp({ logger }));
  }

  app.use(
    '/api',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
    }),
  );

  app.use('/api/v1/health', createHealthRouter(options.checkDatabase));
  app.use(
    '/api/v1/auth',
    createAuthRouter({
      otpProvider: options.otpProvider,
      authRateLimitMax: options.authRateLimitMax,
    }),
  );
  app.use('/api/v1/store', createStoreCatalogRouter());
  app.use('/api/v1/customer', createCustomerRouter());
  app.use('/api/v1/pos', createPosRouter());
  app.use('/api/v1/admin', createAdminRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
