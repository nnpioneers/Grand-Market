import { createApp } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { prisma } from './config/prisma';

async function bootstrap() {
  try {
    await prisma.$connect();
    logger.info('Connected to PostgreSQL successfully');
  } catch (err) {
    logger.error({ err }, 'Failed to connect to PostgreSQL on startup');
    process.exit(1);
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Grand Market API listening');
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down Grand Market API');
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void bootstrap();
