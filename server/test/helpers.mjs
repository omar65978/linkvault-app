/**
 * test/helpers.mjs — spin up an isolated API instance per test file.
 *
 * Every suite gets its own in-memory SQLite database and its own ephemeral
 * port, so tests cannot see each other's rows and can run in parallel.
 */
import { createApp } from '../src/app.js';
import { captureLogs } from '../src/logger.js';

/**
 * @param {object} [options] { seed: boolean }
 * @returns {Promise<{ baseUrl, api, request, close, services, db }>}
 */
export async function startTestApi(options = {}) {
  const instance = createApp({
    dbFile: ':memory:',
    serveFrontend: false,
    seed: false,
    ...options,
  });

  if (options.seed !== false) {
    const { seedDatabase } = await import('../src/db/seed.js');
    seedDatabase(instance.db);
  }

  const server = instance.app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  /**
   * Minimal fetch wrapper that always gives back { status, body, headers, text }.
   * `body` is parsed JSON when possible, otherwise null.
   */
  async function request(method, path, body, opts = {}) {
    // Only `undefined` means "send no body at all" — `null` is sent as the
    // literal JSON null, which the toggle endpoints must reject.
    const hasBody = body !== undefined;
    const res = await fetch(baseUrl + path, {
      method,
      headers: {
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.headers || {}),
      },
      body: hasBody ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    });
    const text = await res.text();
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
    return { status: res.status, body: parsed, text, headers: res.headers };
  }

  const api = {
    request,
    get: (p, opts) => request('GET', p, undefined, opts),
    post: (p, b, opts) => request('POST', p, b, opts),
    put: (p, b, opts) => request('PUT', p, b, opts),
    patch: (p, b, opts) => request('PATCH', p, b, opts),
    delete: (p, opts) => request('DELETE', p, undefined, opts),
    raw: request,
  };

  return {
    baseUrl,
    api,
    request,
    services: instance.services,
    repos: instance.repos,
    db: instance.db,
    app: instance.app,
    server,
    close() {
      return new Promise((resolve) => {
        server.close(() => { instance.close(); resolve(); });
      });
    },
  };
}

/** Capture log output for the duration of `fn`. */
export async function withCapturedLogs(fn) {
  const capture = captureLogs();
  try {
    await fn(capture.lines);
    return capture.lines;
  } finally {
    capture.restore();
  }
}

/** Assert helper sugar: the consistent error shape every failure must have. */
export function expectProblem(body, { status, code, hasErrors }) {
  const problems = [];
  if (body === null || typeof body !== 'object') problems.push('body is not a JSON object');
  else {
    if (status !== undefined && body.status !== status) problems.push(`status: expected ${status}, got ${body.status}`);
    if (code !== undefined && body.code !== code) problems.push(`code: expected ${code}, got ${body.code}`);
    for (const key of ['type', 'title', 'status', 'message']) {
      if (typeof body[key] !== 'string' && typeof body[key] !== 'number') problems.push(`missing/invalid "${key}"`);
    }
    if (hasErrors && (!body.errors || typeof body.errors !== 'object')) problems.push('missing "errors" object');
    if (hasErrors === false && body.errors !== undefined) problems.push('unexpected "errors" object');
    // Never leak internals.
    const serialised = JSON.stringify(body);
    for (const leak of ['SQLite', 'sqlite', 'SELECT ', 'INSERT ', 'at Object.', 'node_modules', 'DatabaseSync']) {
      if (serialised.includes(leak)) problems.push(`response leaks an internal detail: "${leak}"`);
    }
  }
  return problems;
}
