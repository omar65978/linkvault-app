/**
 * config.js — every tunable in one place, all overridable by environment.
 *
 * Nothing here is a secret by default so the project runs with zero setup;
 * in production set JWT_SECRET and tighten CORS_ORIGIN.
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

/** server/ */
export const SERVER_ROOT = resolve(here, '..');
/** repository root (holds the front-end) */
export const REPO_ROOT = resolve(SERVER_ROOT, '..');

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function int(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function list(value, fallback) {
  if (!value) return fallback;
  return String(value).split(',').map((s) => s.trim()).filter(Boolean);
}

export const config = {
  env: process.env.NODE_ENV || 'development',
  host: process.env.HOST || '0.0.0.0',
  port: int(process.env.PORT, 8080),

  /** Mounted at /api — the path the front-end already calls. */
  apiPrefix: process.env.API_PREFIX || '/api',

  /**
   * The API also serves the front-end so the whole product runs from one
   * origin (one port, no CORS, no mixed-content problems behind a proxy).
   * Set SERVE_FRONTEND=false to run it as a pure JSON API.
   */
  serveFrontend: bool(process.env.SERVE_FRONTEND, true),
  frontendRoot: process.env.FRONTEND_ROOT || REPO_ROOT,

  db: {
    /** ':memory:' gives a throwaway database — used by the test suite. */
    file: process.env.DB_FILE || resolve(SERVER_ROOT, 'data', 'linkvault.sqlite'),
    seedOnEmpty: bool(process.env.DB_SEED, true),
  },

  log: {
    level: process.env.LOG_LEVEL || 'info',
    /** Request/response lines go to the console; set LOG_FILE to persist them. */
    file: process.env.LOG_FILE || '',
    /** Colourise console output when attached to a terminal. */
    color: bool(process.env.LOG_COLOR, process.stdout.isTTY === true),
  },

  cors: {
    /** '*' by default so any front-end origin can call the MVP. */
    origins: list(process.env.CORS_ORIGIN, ['*']),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    headers: ['Content-Type', 'Authorization'],
  },

  auth: {
    /**
     * The requirements brief describes an open MVP API and never mentions
     * authentication, so the documented resources are reachable without a
     * token. These endpoints exist because the shipped front-end signs in and
     * sends `Authorization: Bearer …`; the token is issued and accepted, but
     * not required. Flip AUTH_REQUIRED=true to enforce it.
     */
    required: bool(process.env.AUTH_REQUIRED, false),
    secret: process.env.JWT_SECRET || 'linkvault-development-secret-change-me',
    issuer: process.env.JWT_ISSUER || 'linkvault-api',
    audience: process.env.JWT_AUDIENCE || 'linkvault-app',
    tokenTtlSeconds: int(process.env.JWT_TTL_SECONDS, 60 * 60 * 24 * 7),
  },

  /**
   * Field length limits implied by the brief's "short / medium / long text"
   * wording. Collected here so the limits are consistent and reviewable.
   */
  limits: {
    category: { name: 100, description: 500 },
    bookmark: { url: 2048, title: 200 },
    bookmarkNote: { content: 500 },
    note: { title: 200, content: 4000 },
    user: { firstName: 100, lastName: 100, email: 320, password: 128 },
    search: 200,
  },
};

export default config;
