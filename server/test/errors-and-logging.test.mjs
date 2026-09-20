/**
 * Cross-cutting requirements:
 *
 *   "Return consistent JSON error responses … clear, user-friendly error
 *    messages — never expose internal technical details or stack traces."
 *   "If a resource is not found, return a not-found message with the ID."
 *   "If a duplicate is detected …, return an 'already exists' message."
 *   "If a business rule is violated …, return a clear explanation of why."
 *
 *   "Log every incoming request: method, path, query parameters."
 *   "Log every response: status code, elapsed time in milliseconds."
 *   "Log handled business errors as warnings."
 *   "Log unexpected server errors as errors with full details (server-side only)."
 */
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApi, withCapturedLogs, expectProblem } from './helpers.mjs';

let ctx;
before(async () => { ctx = await startTestApi(); });
after(async () => { await ctx.close(); });

const api = {
  get: (...a) => ctx.api.get(...a),
  post: (...a) => ctx.api.post(...a),
  put: (...a) => ctx.api.put(...a),
  patch: (...a) => ctx.api.patch(...a),
  delete: (...a) => ctx.api.delete(...a),
  raw: (...a) => ctx.api.raw(...a),
};

const linesMatching = (lines, re) => lines.filter((l) => re.test(l));

describe('Consistent JSON errors', () => {
  test('every failure uses the same ProblemDetails shape', async () => {
    const failures = [
      api.get('/api/Categories/9999'),          // 404
      api.post('/api/Categories', { name: '' }),// 422
      api.get('/api/Nope'),                     // 404 unknown endpoint
      api.raw('POST', '/api/Categories', '{'),  // 400 bad JSON
      api.get('/api/Bookmarks/abc'),            // 400 bad id
    ];
    for (const res of await Promise.all(failures)) {
      assert.ok(res.status >= 400);
      assert.match(res.headers.get('content-type') || '', /application\/problem\+json/);
      for (const key of ['type', 'title', 'status', 'message', 'code']) {
        assert.ok(key in res.body, `missing "${key}" in ${JSON.stringify(res.body)}`);
      }
      assert.equal(res.body.status, res.status);
    }
  });

  test('success responses stay plain JSON', async () => {
    const res = await api.get('/api/Categories');
    assert.match(res.headers.get('content-type') || '', /application\/json/);
  });

  test('an unknown API path is a JSON 404, not an HTML page', async () => {
    const res = await api.get('/api/DoesNotExist');
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'endpoint_not_found');
    assert.match(res.body.message, /No API endpoint matches GET \/api\/DoesNotExist/);
    assert.match(res.headers.get('content-type') || '', /application\/problem\+json/);
  });

  test('a known path with the wrong method is reported the same way', async () => {
    const res = await api.raw('PATCH', '/api/Categories');
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'endpoint_not_found');
  });

  test('not-found messages always name the requested id', async () => {
    const cases = [
      ['/api/Categories/1234', '1234', 'Category'],
      ['/api/Bookmarks/5678', '5678', 'Bookmark'],
      ['/api/Notes/9012', '9012', 'Note'],
      ['/api/Bookmarks/3456/notes', '3456', 'Bookmark'],
    ];
    for (const [path, id, resource] of cases) {
      const res = await api.get(path);
      assert.equal(res.status, 404, path);
      assert.match(res.body.message, new RegExp(id), `${path} should name the id`);
      assert.match(res.body.message, new RegExp(resource), `${path} should name the resource`);
      assert.match(res.body.message, /not found/i);
    }
  });

  test('duplicates always say "already exists"', async () => {
    const dupCategory = await api.post('/api/Categories', { name: 'Development' });
    assert.equal(dupCategory.status, 409);
    assert.match(dupCategory.body.message, /already exists/i);

    const dupBookmark = await api.post('/api/Bookmarks', { url: 'https://nodejs.org/api/sqlite.html', title: 'dup', categoryId: 1 });
    assert.equal(dupBookmark.status, 409);
    assert.match(dupBookmark.body.message, /already exists/i);
  });

  test('business-rule violations explain why', async () => {
    const res = await api.delete('/api/Categories/1');
    assert.equal(res.status, 409);
    assert.match(res.body.message, /cannot be deleted/i);
    assert.match(res.body.message, /contains/i);
    assert.match(res.body.message, /move or delete them first/i);
  });

  test('no error response ever leaks internals', async () => {
    const responses = await Promise.all([
      api.get('/api/Categories/9999'),
      api.post('/api/Categories', {}),
      api.raw('POST', '/api/Categories', '{"broken"'),
      api.get('/api/Bookmarks?categoryId=nope'),
      api.delete('/api/Categories/2'),
      api.get('/api/Whatever'),
    ]);
    for (const res of responses) {
      assert.deepEqual(expectProblem(res.body, { status: res.status }), [], `leak in ${res.text}`);
    }
  });

  test('a successful delete returns 204 with an empty body', async () => {
    const created = await api.post('/api/Categories', { name: 'Empty Body Check' });
    const res = await api.delete(`/api/Categories/${created.body.id}`);
    assert.equal(res.status, 204);
    assert.equal(res.text, '');
  });

  test('the API root documents the available resources', async () => {
    const res = await api.get('/api');
    assert.equal(res.status, 200);
    assert.ok(res.body.resources || res.body.endpoints || res.body.name, 'root should describe the API');
  });
});

describe('Logging', () => {
  test('every request is logged with method, path and query parameters', async () => {
    const lines = await withCapturedLogs(async () => {
      await api.get('/api/Bookmarks?categoryId=1&isFavorite=true&search=mdn');
    });
    const request = linesMatching(lines, /--> GET \/api\/Bookmarks/);
    assert.equal(request.length, 1, `expected one request line, got: ${lines.join(' | ')}`);
    assert.match(request[0], /query=/);
    assert.match(request[0], /"categoryId":"1"/);
    assert.match(request[0], /"isFavorite":"true"/);
    assert.match(request[0], /"search":"mdn"/);
  });

  test('a request without query parameters is still logged', async () => {
    const lines = await withCapturedLogs(async () => {
      await api.get('/api/Notes');
    });
    assert.equal(linesMatching(lines, /--> GET \/api\/Notes/).length, 1);
  });

  test('every response is logged with its status code and elapsed milliseconds', async () => {
    const lines = await withCapturedLogs(async () => {
      await api.get('/api/Categories');
    });
    const response = linesMatching(lines, /<-- GET \/api\/Categories 200/);
    assert.equal(response.length, 1, `expected one response line, got: ${lines.join(' | ')}`);
    assert.match(response[0], /ms=\d+(\.\d+)?/);
  });

  test('non-2xx responses are logged too', async () => {
    const lines = await withCapturedLogs(async () => {
      await api.get('/api/Categories/424242');
    });
    const response = linesMatching(lines, /<-- GET \/api\/Categories\/424242 404/);
    assert.equal(response.length, 1);
    assert.match(response[0], /ms=/);
  });

  test('handled business errors are logged as warnings', async () => {
    const lines = await withCapturedLogs(async () => {
      await api.delete('/api/Categories/1'); // 409 business rule
    });
    const warnings = linesMatching(lines, /^.*\bWARN\b.*business error 409 category_not_empty/);
    assert.equal(warnings.length, 1, `expected a WARN business error line, got: ${lines.join(' | ')}`);
    assert.match(warnings[0], /cannot be deleted/);
  });

  test('validation failures are logged as warnings, not errors', async () => {
    const lines = await withCapturedLogs(async () => {
      await api.post('/api/Categories', { name: '' });
    });
    assert.equal(linesMatching(lines, /WARN.*business error 422 validation_failed/).length, 1);
    assert.equal(linesMatching(lines, /ERROR/).length, 0, 'a 422 must not be logged as an error');
  });

  test('a business-error warning never carries a stack trace', async () => {
    const lines = await withCapturedLogs(async () => {
      await api.get('/api/Bookmarks/999999');
    });
    const warn = linesMatching(lines, /WARN.*bookmark_not_found/);
    assert.equal(warn.length, 1);
    assert.ok(!warn[0].includes('at '), 'no stack frames in a business warning');
    assert.ok(!lines.some((l) => /at .*\.js:\d+:\d+/.test(l)), 'no stack anywhere in the log');
  });

  test('unexpected errors are logged as errors with full details', async () => {
    const lines = await withCapturedLogs(async () => {
      const res = await api.get('/api/Diagnostics/unexpected-error');
      assert.equal(res.status, 500);
      assert.equal(res.body.code, 'internal_server_error');
      assert.match(res.body.message, /unexpected error/i);
    });

    assert.equal(linesMatching(lines, /ERROR.*unexpected/i).length >= 1, true,
      `expected an ERROR line, got: ${lines.join(' | ')}`);
    assert.ok(lines.some((l) => l.includes('Diagnostic endpoint invoked')), 'the real cause is logged server-side');
    assert.ok(lines.some((l) => /at .*\.js:\d+:\d+/.test(l)), 'the full stack is logged server-side');
    assert.equal(linesMatching(lines, /<-- GET \/api\/Diagnostics\/unexpected-error 500/).length, 1,
      'the response is still logged');
  });

  test('…but the client never sees those details', async () => {
    const res = await api.get('/api/Diagnostics/unexpected-error');
    assert.equal(res.status, 500);
    assert.ok(!res.text.includes('Diagnostic endpoint invoked'), 'the internal message must not reach the client');
    assert.ok(!/at .*\.js:\d+:\d+/.test(res.text), 'no stack frames in the response');
    assert.ok(!res.text.includes('stack'));
    assert.ok(!res.text.includes('SQLite'));
    assert.deepEqual(expectProblem(res.body, { status: 500, code: 'internal_server_error' }), []);
  });

  test('an error thrown inside a handler is caught, not crashed', async () => {
    const res = await api.get('/api/Diagnostics/unexpected-error');
    assert.equal(res.status, 500);
    // The server keeps working afterwards.
    assert.equal((await api.get('/api/Categories')).status, 200);
    assert.equal((await api.get('/api/Diagnostics/unexpected-error')).status, 500);
  });

  test('an oversized body is a clear 400', async () => {
    const res = await api.post('/api/Categories', { name: 'x'.repeat(2 * 1024 * 1024) });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'body_too_large');
  });
});

describe('Robustness', () => {
  test('an unsupported charset is refused politely', async () => {
    const res = await api.raw('POST', '/api/Categories', '{"name":"Charset"}', {
      headers: { 'Content-Type': 'application/json; charset=iso-8859-1' },
    });
    assert.equal(res.status, 415);
    assert.equal(res.body.code, 'unsupported_charset');
    assert.match(res.body.message, /UTF-8/);
  });

  test('a body encoded in a charset we cannot decode is a 400', async () => {
    const res = await api.raw('POST', '/api/Categories', '{"name":"Charset"}', {
      headers: { 'Content-Type': 'application/json; charset=utf-16' },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'invalid_json_body');
  });

  test('a body with no Content-Type is treated as empty and validated', async () => {
    const res = await fetch(ctx.baseUrl + '/api/Categories', { method: 'POST' });
    const body = await res.json();
    assert.equal(res.status, 422);
    assert.ok(body.errors.Name);
  });

  test('unknown query parameters are ignored instead of rejected', async () => {
    const res = await api.get('/api/Bookmarks?unknownParam=1&search=mdn');
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body));
  });

  test('a very deep unknown path still yields JSON', async () => {
    const res = await api.get('/api/a/b/c/d/e');
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'endpoint_not_found');
  });
});
