/**
 * http-errors.js — the one consistent JSON error format the brief demands.
 *
 * Every failure the API can produce is an `ApiError` carrying:
 *   • a user-friendly `message` (safe to show, never a stack trace)
 *   • the HTTP `status`
 *   • optional `fieldErrors`  → { Field: [ "…" ] } so forms can highlight inputs
 *   • optional `code`         → a stable machine-readable hint
 *
 * The wire format is RFC 7807 ProblemDetails, which is also what ASP.NET Core
 * emits, so the existing front-end parses it unchanged:
 *
 *   {
 *     "type":     "https://linkvault.app/errors/not-found",
 *     "title":    "Not Found",
 *     "status":   404,
 *     "message":  "Bookmark with id 42 was not found.",
 *     "code":     "bookmark_not_found",
 *     "errors":   { "Url": ["A bookmark with this URL already exists."] }
 *   }
 *
 * `errors` is omitted when there are no field-level problems.
 */

export const ERROR_TITLES = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
};

export class ApiError extends Error {
  /**
   * @param {number} status
   * @param {string} message   user-facing, already localised/plain
   * @param {object} [options] { code, fieldErrors, title, type }
   */
  constructor(status, message, options = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = options.code || defaultCodeFor(status, options.title);
    this.title = options.title || ERROR_TITLES[status] || 'Error';
    this.type = options.type || `https://linkvault.app/errors/${this.code}`;
    this.fieldErrors = options.fieldErrors || undefined;
    /** Anything the client must never see (real cause, SQL text, stack…). */
    this.internalDetail = options.internalDetail;
    /** True for failures the brief calls "handled business errors" → logged as warnings. */
    this.handled = status < 500;
    Error.captureStackTrace?.(this, ApiError);
  }

  toJSON() {
    const body = {
      type: this.type,
      title: this.title,
      status: this.status,
      message: this.message,
      code: this.code,
    };
    if (this.fieldErrors && Object.keys(this.fieldErrors).length) body.errors = this.fieldErrors;
    return body;
  }
}

function defaultCodeFor(status, title) {
  const slug = String(title || ERROR_TITLES[status] || 'error')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return slug || 'error';
}

/* ---------------------------------------------------------------- helpers */

/**
 * "If a resource is not found, return a not-found message with the ID that
 * was requested."
 */
export function notFound(resource, id) {
  return new ApiError(404, `${resource} with id ${id} was not found.`, {
    code: `${snake(resource)}_not_found`,
    title: 'Not Found',
  });
}

/** "If a duplicate is detected …, return an 'already exists' message." */
export function conflict(message, code, fieldErrors) {
  return new ApiError(409, message, { code, title: 'Conflict', fieldErrors });
}

/** Validation failures, keyed by field so the UI can place them precisely. */
export function validation(fieldErrors, message = 'One or more validation errors occurred.') {
  return new ApiError(422, message, {
    code: 'validation_failed',
    title: 'Unprocessable Entity',
    fieldErrors,
  });
}

/** "…return a clear explanation of why." */
export function businessRule(message, code, status = 409) {
  return new ApiError(status, message, { code, title: ERROR_TITLES[status] });
}

export function badRequest(message, code = 'bad_request', fieldErrors) {
  return new ApiError(400, message, { code, title: 'Bad Request', fieldErrors });
}

function snake(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

/* ------------------------------------------------- ProblemDetails writer */

/**
 * Send an ApiError (or wrap an unexpected one) as ProblemDetails.
 * Unexpected errors are logged with full detail server-side and answered with
 * a generic message — no internals, no stack traces on the wire.
 */
export function sendError(res, err, { logger } = {}) {
  const apiError = err instanceof ApiError
    ? err
    : toInternalError(err);

  if (apiError.status >= 500) {
    logger?.error(`unhandled failure: ${apiError.message}`, {
      code: apiError.code,
      cause: apiError.internalDetail || err,
      stack: err?.stack,
    });
  } else {
    logger?.warn(`business error ${apiError.status} ${apiError.code}: ${apiError.message}`, {
      fields: apiError.fieldErrors ? Object.keys(apiError.fieldErrors) : undefined,
    });
  }

  if (res.headersSent) return;
  res.status(apiError.status)
    .type('application/problem+json')
    .send(JSON.stringify(apiError.toJSON()));
}

/**
 * Turn anything thrown into a 500 that is safe to send. The original error is
 * preserved on `internalDetail` for the server-side log only.
 */
export function toInternalError(err) {
  const wrapped = new ApiError(500, 'An unexpected error occurred while processing the request.', {
    code: 'internal_server_error',
    title: 'Internal Server Error',
  });
  wrapped.internalDetail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  wrapped.cause = err;
  return wrapped;
}

export default ApiError;
