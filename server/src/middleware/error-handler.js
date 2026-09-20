/**
 * middleware/error-handler.js — the last stop for every failure.
 *
 *   "The API should return clear, user-friendly error messages — never expose
 *    internal technical details or stack traces"
 *   "Handled business errors should be logged as warnings"
 *   "Unexpected server errors should be logged as errors with full details
 *    (server-side only)"
 *
 * sendError() already implements exactly that split; this module adds the
 * Express-specific cases (malformed JSON, wrong content type, unknown route)
 * and converts them into the same consistent ProblemDetails shape.
 */
import { ApiError, badRequest, notFound, sendError } from '../http-errors.js';
import logger from '../logger.js';

/** 404 for anything the API does not expose, in the same JSON shape. */
export function apiNotFound(req, res) {
  sendError(res, new ApiError(404, `No API endpoint matches ${req.method} ${req.originalUrl}.`, {
    code: 'endpoint_not_found',
    title: 'Not Found',
  }), { logger });
}

/** Express error middleware — note the required four parameters. */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  // express.json() failed: bad syntax, empty body where one was required, …
  if (err?.type === 'entity.parse.failed') {
    return sendError(res, badRequest(
      'The request body is not valid JSON.',
      'invalid_json_body',
    ), { logger });
  }
  if (err?.type === 'entity.too.large') {
    return sendError(res, badRequest('The request body is too large.', 'body_too_large'), { logger });
  }
  // body-parser names this one 'charset.unsupported' (status 415).
  if (err?.type === 'charset.unsupported' || err?.type === 'unsupported.charset' || err?.status === 415) {
    return sendError(res, new ApiError(415, 'The request body uses an unsupported charset. Send UTF-8 JSON.', {
      code: 'unsupported_charset',
    }), { logger });
  }
  // A thrown string/number from deep inside Express.
  if (!(err instanceof Error)) {
    return sendError(res, new ApiError(500, 'An unexpected error occurred while processing the request.', {
      code: 'internal_server_error',
    }), { logger });
  }

  return sendError(res, err, { logger });
}

/**
 * Catch anything that escapes the request pipeline entirely so one bad
 * callback cannot kill the process silently.
 */
export function installProcessGuards() {
  process.on('unhandledRejection', (reason) => {
    logger.error('unhandled promise rejection', { cause: reason });
  });
  process.on('uncaughtException', (err) => {
    logger.error('uncaught exception — shutting down', { cause: err });
    // Give the log sink a moment, then exit non-zero so a supervisor restarts.
    setTimeout(() => process.exit(1), 50).unref?.();
  });
}

export default errorHandler;
