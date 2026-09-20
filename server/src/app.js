/**
 * app.js — wires the whole API together and exports it as a factory so tests
 * can build isolated instances (in-memory database, no listening socket).
 *
 * Layering, outermost first:
 *   request log → CORS → JSON body → /api routes → 404 → error handler
 *   (and, when enabled, the static front-end for a single-origin deployment)
 */
import express from 'express';
import config from './config.js';
import logger from './logger.js';
import { openDatabase, closeDatabase } from './db/index.js';
import { createCategoryRepo } from './repositories/categories.repo.js';
import { createBookmarkRepo } from './repositories/bookmarks.repo.js';
import { createNoteRepo } from './repositories/notes.repo.js';
import { createUserRepo } from './repositories/users.repo.js';
import { createCategoriesService } from './services/categories.service.js';
import { createBookmarksService } from './services/bookmarks.service.js';
import { createNotesService } from './services/notes.service.js';
import { createAuthService } from './services/auth.service.js';
import { createCategoriesRouter } from './routes/categories.routes.js';
import { createBookmarksRouter } from './routes/bookmarks.routes.js';
import { createNotesRouter } from './routes/notes.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { requestLog } from './middleware/request-log.js';
import { apiNotFound, errorHandler, installProcessGuards } from './middleware/error-handler.js';
import { bearerFrom } from './services/auth.service.js';
import { ApiError } from './http-errors.js';
import { seedDatabase } from './db/seed.js';

/**
 * @param {object} [options]
 * @param {string} [options.dbFile]  ':memory:' for tests
 * @param {boolean} [options.serveFrontend]
 * @param {boolean} [options.seed]
 * @returns {{ app, db, close(), services }}
 */
export function createApp(options = {}) {
  const dbFile = options.dbFile ?? config.db.file;
  const serveFrontend = options.serveFrontend ?? config.serveFrontend;
  const shouldSeed = options.seed ?? (config.db.seedOnEmpty && dbFile !== ':memory:');

  const { db, created } = openDatabase({ file: dbFile });
  if (shouldSeed && created) seedDatabase(db);

  /* ------------------------------------------------------- composition */
  const repos = {
    categories: createCategoryRepo(db),
    bookmarks: createBookmarkRepo(db),
    notes: createNoteRepo(db),
    users: createUserRepo(db),
  };

  const services = {
    categories: createCategoriesService(repos.categories),
    bookmarks: createBookmarksService(repos.bookmarks, repos.categories),
    notes: createNotesService(repos.notes),
    auth: createAuthService(repos.users),
  };

  /* ------------------------------------------------------------- app */
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  // "Every incoming request should be logged…" — first, so nothing escapes it.
  app.use(requestLog);

  app.use(corsMiddleware);
  app.use(express.json({ limit: '1mb' }));

  /** Parsed identity, if a token was supplied. Never required by default. */
  app.use((req, _res, next) => {
    req.user = bearerFrom(req);
    next();
  });

  // When AUTH_REQUIRED is on, only the *data* resources are gated — the auth
  // endpoints must stay open or nobody could ever obtain a token.
  const guard = config.auth.required ? [requireAuth] : [];

  /* ---------------------------------------------------------- routes */
  const api = express.Router();

  api.get('/', (_req, res) => {
    res.json({
      name: 'LinkVault API',
      version: '1.0.0',
      status: 'ok',
      resources: ['Categories', 'Bookmarks', 'Notes', 'Auth'],
      docs: '/api (this document lists the available collections)',
    });
  });

  /**
   * Diagnostics — deliberately raises an unexpected failure so the deployment
   * can verify the error pipeline end to end: the client must receive the
   * generic 500 while the full details (message + stack) stay in the server log.
   */
  api.get('/Diagnostics/unexpected-error', () => {
    throw new Error('Diagnostic endpoint invoked: simulating an unexpected server failure.');
  });

  api.use('/Categories', ...guard, createCategoriesRouter(services.categories));
  api.use('/Bookmarks', ...guard, createBookmarksRouter(services.bookmarks));
  api.use('/Notes', ...guard, createNotesRouter(services.notes));
  api.use('/Auth', createAuthRouter(services.auth));

  app.use(config.apiPrefix, api);
  // Anything else under /api is a 404 in the same JSON shape.
  app.use(config.apiPrefix, apiNotFound);

  /* ------------------------------------------------- static front-end */
  if (serveFrontend) {
    app.use(express.static(config.frontendRoot, {
      index: ['index.html'],
      // The SPA-ish pages reload themselves on language/theme change; keep
      // HTML uncached so a redeploy is visible immediately.
      setHeaders(res, filePath) {
        if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-store');
      },
    }));
  }

  /* ------------------------------------------------------- failures */
  app.use(errorHandler);
  installProcessGuards();

  logger.debug(`api mounted at ${config.apiPrefix} (db: ${dbFile}, frontend: ${serveFrontend})`);

  return {
    app,
    db,
    services,
    repos,
    close() { closeDatabase(db); },
  };
}

/* ----------------------------------------------------------------- CORS */

/**
 * Permissive by default so any front-end origin can call the MVP; restrict with
 * CORS_ORIGIN="https://app.example.com,http://localhost:8080".
 */
function corsMiddleware(req, res, next) {
  const origins = config.cors.origins;
  const requested = req.headers.origin;

  if (origins.includes('*')) {
    res.setHeader('Access-Control-Allow-Origin', requested || '*');
    res.setHeader('Vary', 'Origin');
  } else if (requested && origins.includes(requested)) {
    res.setHeader('Access-Control-Allow-Origin', requested);
    res.setHeader('Vary', 'Origin');
  }

  res.setHeader('Access-Control-Allow-Methods', config.cors.methods.join(', '));
  res.setHeader('Access-Control-Allow-Headers', config.cors.headers.join(', '));
  res.setHeader('Access-Control-Max-Age', '600');

  if (req.method === 'OPTIONS') return res.status(204).end();
  return next();
}

/** Only mounted when AUTH_REQUIRED=true. */
function requireAuth(req, res, next) {
  if (req.user) return next();
  return next(new ApiError(401, 'Authentication is required to access this resource.', {
    code: 'authentication_required',
    title: 'Unauthorized',
  }));
}

export default createApp;
