import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { asyncHandler } from '../../utils/async-handler';

export type DatabaseHealthCheck = () => Promise<void>;

export async function defaultDatabaseHealthCheck(): Promise<void> {
  await prisma.$queryRaw`SELECT 1`;
}

export function createHealthRouter(
  checkDatabase: DatabaseHealthCheck = defaultDatabaseHealthCheck,
): Router {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      try {
        await checkDatabase();
        res.status(200).json({
          success: true,
          data: {
            service: 'grand-market-api',
            status: 'ok',
            database: 'connected',
            timestamp: new Date().toISOString(),
          },
        });
      } catch {
        res.status(503).json({
          success: false,
          error: {
            code: 'DATABASE_UNAVAILABLE',
            message: 'PostgreSQL database connection check failed',
          },
        });
      }
    }),
  );

  return router;
}
