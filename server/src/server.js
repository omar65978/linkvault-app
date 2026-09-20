/**
 * server.js — process entry point.
 *
 * One command runs the whole product: the REST API under /api and the
 * front-end from the repository root, on a single origin and port. That is what
 * makes the preview work behind a proxy with no CORS and no mixed-content
 * problem.
 *
 *   PORT=8080 node src/server.js
 *   SERVE_FRONTEND=false node src/server.js     # pure JSON API
 */
import config from './config.js';
import logger from './logger.js';
import { createApp } from './app.js';

const { app, db, close } = createApp();

const server = app.listen(config.port, config.host, () => {
  const shown = config.host === '0.0.0.0' ? 'localhost' : config.host;
  logger.info('LinkVault API started', {
    env: config.env,
    listening: `http://${shown}:${config.port}${config.apiPrefix}`,
    database: config.db.file,
    frontend: config.serveFrontend ? `http://${shown}:${config.port}/` : 'disabled',
    authRequired: config.auth.required,
  });

  if (config.auth.secret === 'linkvault-development-secret-change-me' && config.env === 'production') {
    logger.warn('JWT_SECRET is still the development default — set a strong secret before going live');
  }
});

/* ------------------------------------------------------- clean shutdown */

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received — closing the server`);

  server.close(() => {
    close();
    logger.info('shutdown complete');
    process.exit(0);
  });

  // Do not hang forever on a stuck connection.
  setTimeout(() => {
    logger.error('forced shutdown after 10s');
    close();
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    logger.error(`port ${config.port} is already in use — stop the other process or set PORT`, { cause: err });
    process.exit(1);
  }
  logger.error('server error', { cause: err });
  process.exit(1);
});

export { server, db };
