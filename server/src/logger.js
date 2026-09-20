/**
 * logger.js — structured logging for the four things the brief asks for:
 *
 *   • every incoming request  → method, path, query parameters        (info)
 *   • every response          → status code, elapsed milliseconds      (info)
 *   • handled business errors → warning                                (warn)
 *   • unexpected failures     → error with full details, server-side   (error)
 *
 * "Server-side only" is enforced by construction: the error handler sends the
 * client a generic message and the stack never leaves this module.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import config from './config.js';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };
const threshold = LEVELS[config.log.level] ?? LEVELS.info;

const COLORS = {
  debug: '\x1b[90m', info: '\x1b[36m', warn: '\x1b[33m', error: '\x1b[31m', reset: '\x1b[0m', dim: '\x1b[2m',
};

let fileReady = false;
function ensureLogFile() {
  if (!config.log.file || fileReady) return;
  try {
    mkdirSync(dirname(config.log.file), { recursive: true });
    fileReady = true;
  } catch {
    // A read-only or invalid log path must not take the API down.
    fileReady = false;
    config.log.file = '';
  }
}

function stamp() {
  return new Date().toISOString();
}

/** Serialise a value for the file sink: one line, always valid JSON-ish. */
function serialise(value) {
  if (value === undefined) return undefined;
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack, code: value.code };
  }
  if (typeof value === 'object') {
    try { return JSON.stringify(value); } catch { return String(value); }
  }
  return value;
}

function write(level, message, meta) {
  if ((LEVELS[level] ?? 0) < threshold) return;

  const time = stamp();
  const line = { time, level, message, ...flatten(meta) };

  if (config.log.file) {
    ensureLogFile();
    if (config.log.file) {
      try {
        appendFileSync(config.log.file, safeStringify(line) + '\n', 'utf8');
      } catch { /* never let logging break a request */ }
    }
  }

  const tag = config.log.color
    ? `${COLORS[level]}${level.toUpperCase().padEnd(5)}${COLORS.reset}`
    : level.toUpperCase().padEnd(5);

  const detail = formatMeta(meta);
  const stream = level === 'error' || level === 'warn' ? process.stderr : process.stdout;
  stream.write(`${COLORS.dim}${time}${COLORS.reset} ${tag} ${message}${detail}\n`);
}

function flatten(meta) {
  if (!meta || typeof meta !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(meta)) {
    out[k] = v instanceof Error ? serialise(v) : v;
  }
  return out;
}

function safeStringify(obj) {
  const seen = new WeakSet();
  return JSON.stringify(obj, (key, value) => {
    if (typeof value === 'object' && value !== null) {
      if (seen.has(value)) return '[Circular]';
      seen.add(value);
    }
    return value;
  });
}

/** Human-readable trailing detail for the console sink. */
function formatMeta(meta) {
  if (!meta || typeof meta !== 'object') return '';
  const parts = [];
  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined) continue;
    if (value instanceof Error) {
      parts.push(`${key}=${value.name}: ${value.message}`);
      // Full details (stack) for server-side error logs only.
      if (value.stack) parts.push(`\n${value.stack}`);
    } else if (typeof value === 'object') {
      parts.push(`${key}=${safeStringify(value)}`);
    } else {
      parts.push(`${key}=${value}`);
    }
  }
  return parts.length ? ' ' + parts.join(' ') : '';
}

export const logger = {
  debug: (message, meta) => write('debug', message, meta),
  info: (message, meta) => write('info', message, meta),
  warn: (message, meta) => write('warn', message, meta),
  error: (message, meta) => write('error', message, meta),

  /** Request lifecycle helpers — kept separate so the format is uniform. */
  request(req) {
    const query = req.query && Object.keys(req.query).length ? req.query : undefined;
    write('info', `--> ${req.method} ${req.path}`, {
      query: query ? JSON.stringify(query) : undefined,
      ip: req.ip,
    });
  },
  response(req, res, ms) {
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    write(level, `<-- ${req.method} ${req.originalUrl} ${res.statusCode}`, { ms });
  },

  /** Test hook: capture lines instead of printing them. */
  _capture: null,
};

/**
 * Redirect every log line into an in-memory array (used by the test suite to
 * assert the logging requirements). Returns a restore function.
 */
export function captureLogs() {
  const lines = [];
  const original = process.stdout.write.bind(process.stdout);
  const originalErr = process.stderr.write.bind(process.stderr);
  const collect = (chunk) => {
    lines.push(String(chunk).replace(/\x1b\[[0-9;]*m/g, '').trimEnd());
    return true;
  };
  process.stdout.write = collect;
  process.stderr.write = collect;
  return {
    lines,
    restore() {
      process.stdout.write = original;
      process.stderr.write = originalErr;
    },
  };
}

export default logger;
