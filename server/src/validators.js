/**
 * validators.js — input validation shared by every route.
 *
 * A validator collects `{ Field: [ "message" ] }` pairs; when the map is
 * non-empty the route throws a 422 whose `errors` object the front-end can map
 * straight onto its inputs. Messages are user-friendly and never mention SQL,
 * column names or internals.
 */
import { validation, badRequest } from './http-errors.js';
import config from './config.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Collects field errors, then throws once at the end. */
export class FieldValidator {
  constructor() {
    this.errors = {};
  }

  add(field, message) {
    (this.errors[field] ||= []).push(message);
    return this;
  }

  get valid() {
    return Object.keys(this.errors).length === 0;
  }

  /** @throws {ApiError} 422 with every problem found, not just the first. */
  throwIfInvalid() {
    if (!this.valid) throw validation(this.errors);
  }
}

/* ------------------------------------------------------------ primitives */

/** Trim to a string; rejects missing/blank when `required`. */
export function stringField(v, field, { required = true, max, label = field, min } = {}) {
  const validator = new FieldValidator();
  const value = checkString(validator, v, field, { required, max, label, min });
  validator.throwIfInvalid();
  return value;
}

function checkString(validator, raw, field, { required, max, label, min }) {
  if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) {
    if (required) validator.add(field, `${label} is required.`);
    return '';
  }
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    validator.add(field, `${label} must be text.`);
    return '';
  }
  const value = String(raw).trim();
  if (min && value.length < min) validator.add(field, `${label} must be at least ${min} characters.`);
  if (max && value.length > max) validator.add(field, `${label} must not exceed ${max} characters.`);
  return value;
}

/** True only for real booleans or the strings 'true'/'false'. */
export function boolField(raw, field, fallback = false) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'boolean') return raw;
  const s = String(raw).toLowerCase();
  if (s === 'true' || s === '1') return true;
  if (s === 'false' || s === '0') return false;
  return fallback;
}

/**
 * Toggle actions ("favourite and archive are dedicated toggle actions").
 *
 * Three accepted shapes:
 *   • no body / no flag property  → flip the current value (a true "toggle")
 *   • true | false | 'true' | '1' → set that exact value (idempotent)
 *   • anything else               → 422 with a plain-English explanation
 *
 * @param {*} body request body
 * @param {{ flag: string, label: string }} opts field name and human label
 */
export function flagField(body, { flag, label, bodySent = true }) {
  // A literal `null` body was sent on purpose, and means nothing — ask again.
  if (bodySent && body === null) {
    throw validation({
      [flag]: [`Send either no body to toggle ${label}, or an object like { "${flag}": true }.`],
    });
  }
  if (body !== undefined && body !== null && (typeof body !== 'object' || Array.isArray(body))) {
    throw validation({
      [flag]: [`Send either an empty body to toggle ${label}, or an object like { "${flag}": true }.`],
    });
  }

  const source = body ?? {};
  const raw = source[flag] ?? source[flag.charAt(0).toUpperCase() + flag.slice(1)];

  // Nothing to go on → flip the current value. An empty body is treated the
  // same as no body, so `PATCH /Bookmarks/1/favorite` toggles either way.
  if (raw === undefined || raw === null || raw === '') return { desired: undefined };
  if (typeof raw === 'boolean') return { desired: raw };

  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase();
    if (['true', '1'].includes(s)) return { desired: true };
    if (['false', '0'].includes(s)) return { desired: false };
  }

  throw validation({
    [flag]: [`${label} must be true or false. Leave the body empty to simply toggle it.`],
  });
}

/** A positive integer id from a route parameter. */
export function idParam(raw, resource) {
  const id = Number.parseInt(raw, 10);
  if (!Number.isInteger(id) || id <= 0) {
    throw badRequest(
      `'${raw}' is not a valid ${resource} id. Ids are positive whole numbers.`,
      `${resource}_invalid_id`,
    );
  }
  return id;
}

/* --------------------------------------------------------------- domains */

/**
 * "A URL (long text, required, must be a valid URL …)".
 * Only http/https are accepted — `javascript:` and friends would be a stored
 * XSS vector once the front-end renders them as links.
 */
export function validateUrl(v, validator = new FieldValidator(), field = 'Url') {
  const raw = v === undefined || v === null ? '' : String(v).trim();
  if (!raw) {
    validator.add(field, 'URL is required.');
    return { validator, value: '' };
  }
  if (raw.length > config.limits.bookmark.url) {
    validator.add(field, `URL must not exceed ${config.limits.bookmark.url} characters.`);
    return { validator, value: raw };
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    parsed = null;
  }

  // A scheme that URL() refuses (e.g. "javascript:alert(1)") still deserves the
  // precise message, so test for the scheme before falling back to the generic
  // "not a valid URL" wording.
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(raw);
  if (!parsed) {
    if (scheme && !['http', 'https'].includes(scheme[1].toLowerCase())) {
      validator.add(field, 'URL must start with http:// or https://.');
    } else {
      validator.add(field, 'Enter a valid URL, for example https://example.com/page.');
    }
    return { validator, value: raw };
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    validator.add(field, 'URL must start with http:// or https://.');
    return { validator, value: raw };
  }
  if (!parsed.hostname) {
    validator.add(field, 'Enter a valid URL, for example https://example.com/page.');
    return { validator, value: raw };
  }
  return { validator, value: raw };
}

export function validateEmail(v, validator = new FieldValidator(), field = 'Email') {
  const raw = v === undefined || v === null ? '' : String(v).trim();
  if (!raw) {
    validator.add(field, 'Email is required.');
    return { validator, value: '' };
  }
  if (raw.length > config.limits.user.email || !EMAIL_RE.test(raw)) {
    validator.add(field, 'Enter a valid email address.');
    return { validator, value: raw };
  }
  return { validator, value: raw };
}

/**
 * Password policy enforced by the sign-up form: length plus upper, lower,
 * digit and symbol.
 */
export function validatePassword(v, validator = new FieldValidator(), field = 'Password') {
  const raw = typeof v === 'string' ? v : '';
  const missing = [];
  if (raw.length < 8) missing.push('at least 8 characters');
  if (!/[A-Z]/.test(raw)) missing.push('an uppercase letter');
  if (!/[a-z]/.test(raw)) missing.push('a lowercase letter');
  if (!/[0-9]/.test(raw)) missing.push('a digit');
  if (!/[^A-Za-z0-9]/.test(raw)) missing.push('a symbol');
  if (!raw) validator.add(field, 'Password is required.');
  else if (missing.length) validator.add(field, `Password must contain ${missing.join(', ')}.`);
  return { validator, value: raw };
}

/* ------------------------------------------------------------- filtering */

/**
 * Shared query-string parsing for the list endpoints. The brief allows
 * filtering by category, flags and a search term; unknown parameters are
 * ignored rather than rejected so clients can add UI state safely.
 */
export function parseListQuery(query, { searchFields }) {
  const filters = {};

  const categoryId = query.categoryId ?? query.CategoryId;
  if (categoryId !== undefined && categoryId !== '') {
    const n = Number.parseInt(categoryId, 10);
    if (Number.isInteger(n) && n > 0) filters.categoryId = n;
    else throw badRequest(`'${categoryId}' is not a valid category id.`, 'invalid_category_filter');
  }

  for (const [param, key] of [['isFavorite', 'isFavorite'], ['isArchived', 'isArchived'], ['isPinned', 'isPinned']]) {
    const raw = query[param] ?? query[key.charAt(0).toUpperCase() + key.slice(1)];
    if (raw !== undefined && raw !== '') filters[key] = boolField(raw, key, undefined);
  }

  const rawSearch = query.search ?? query.Search ?? query.q;
  if (rawSearch !== undefined && rawSearch !== null) {
    const term = String(rawSearch).trim().slice(0, config.limits.search);
    if (term) filters.search = { term, fields: searchFields };
  }

  return filters;
}

/**
 * Build the WHERE fragment + parameters for a parsed filter set.
 * SQLite's LIKE is case-insensitive for ASCII; ESCAPE keeps % and _ literal.
 */
export function filterClause(filters, { table = '', columns } = {}) {
  const where = [];
  const params = {};

  if (filters.categoryId !== undefined) {
    where.push(`${table}categoryId = @categoryId`);
    params.categoryId = filters.categoryId;
  }
  for (const flag of ['isFavorite', 'isArchived', 'isPinned']) {
    if (filters[flag] !== undefined) {
      where.push(`${table}${flag} = @${flag}`);
      params[flag] = filters[flag] ? 1 : 0;
    }
  }
  if (filters.search) {
    const escaped = filters.search.term.replace(/[\\%_]/g, (m) => `\\${m}`);
    const ors = columns.map((col) => `${table}${col} LIKE @search ESCAPE '\\'`);
    where.push(`(${ors.join(' OR ')})`);
    params.search = `%${escaped}%`;
  }

  return {
    sql: where.length ? ` WHERE ${where.join(' AND ')}` : '',
    params,
  };
}
