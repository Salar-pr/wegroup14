/**
 * HTTP server entry point: boots the app, verifies the database and shuts down
 * gracefully. Run with `npm run dev` (watch mode) or `npm start`.
 */
import config from './config/environment.js';
import logger from './utils/logger.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { createApp } from './app.js';

async function bootstrap() {
  await connectDatabase();
  logger.info('Database connected');

  const app = await createApp();
  const server = app.listen(config.port, () => {
    logger.info('API listening', {
      port: config.port,
      environment: config.env,
      apiPrefix: config.apiPrefix,
    });
  });

  const shutdown = async (signal) => {
    logger.info('Shutting down', { signal });
    server.close(async () => {
      await disconnectDatabase();
      logger.info('Shutdown complete');
      process.exit(0);
    });
    // Do not hang forever on keep-alive connections.
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled promise rejection', { reason: String(reason) });
  });
  process.on('uncaughtException', (error) => {
    logger.error('Uncaught exception', { message: error.message, stack: error.stack?.split('\n')[0] });
    process.exitCode = 1;
  });
}

bootstrap().catch((error) => {
  logger.error('Failed to start server', { message: error.message });
  process.exitCode = 1;
});
