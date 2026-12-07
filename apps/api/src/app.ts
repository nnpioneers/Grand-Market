import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import path from 'node:path';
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
import { createStorageProvider, type StorageProvider } from './modules/media/storage.provider';
import { createPosRouter } from './modules/pos/pos.routes';
import { createStoreRouter } from './modules/store/store.routes';

export interface CreateAppOptions {
  checkDatabase?: DatabaseHealthCheck;
  otpProvider?: OtpProvider;
  authRateLimitMax?: number;
  storageProvider?: StorageProvider;
  uploadDir?: string;
  maxUploadBytes?: number;
}

const ALLOWED_PUBLIC_IMAGE_EXTS = new Set(['.webp', '.jpg', '.jpeg', '.png']);

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  const resolvedUploadDir = path.resolve(process.cwd(), options.uploadDir ?? env.UPLOAD_DIR);
  const storageProvider =
    options.storageProvider ?? createStorageProvider(env.STORAGE_DRIVER, resolvedUploadDir);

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

  // Public non-executable product image serving with path traversal & script-execution defenses
  app.use('/uploads', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).json({
        success: false,
        error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' },
      });
      return;
    }

    const decodedPath = (() => {
      try {
        return decodeURIComponent(req.path);
      } catch {
        return '';
      }
    })();

    const ext = path.extname(decodedPath).toLowerCase();
    if (
      !decodedPath ||
      decodedPath.includes('..') ||
      decodedPath.includes('\\') ||
      decodedPath.includes('\0') ||
      !ALLOWED_PUBLIC_IMAGE_EXTS.has(ext)
    ) {
      res.status(404).json({
        success: false,
        error: { code: 'FILE_NOT_FOUND', message: 'Media file not found' },
      });
      return;
    }

    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Disposition', 'inline');
    next();
  });

  app.use(
    '/uploads',
    express.static(resolvedUploadDir, {
      dotfiles: 'deny',
      index: false,
      fallthrough: true,
      maxAge: '7d',
    }),
  );

  app.use('/uploads', (_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'FILE_NOT_FOUND', message: 'Media file not found' },
    });
  });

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
  app.use('/api/v1/store', createStoreRouter());
  app.use('/api/v1/store', createStoreCatalogRouter());
  app.use('/api/v1/customer', createCustomerRouter());
  app.use('/api/v1/pos', createPosRouter());
  app.use(
    '/api/v1/admin',
    createAdminRouter({
      storageProvider,
      maxUploadBytes: options.maxUploadBytes,
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
