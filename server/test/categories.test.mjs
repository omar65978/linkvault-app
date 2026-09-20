/**
 * Categories — every rule from the requirements brief.
 *
 *   • name: short text, required, unique case-insensitively
 *   • description: medium text, optional
 *   • createdAt tracked automatically
 *   • list all / get one / update / delete
 *   • list shows bookmarkCount + noteCount
 *   • delete refused while the category holds bookmarks or notes
 */
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApi, expectProblem } from './helpers.mjs';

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

describe('Categories — reading', () => {
  test('GET /Categories returns every category', async () => {
    const res = await api.get('/api/Categories');
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body));
    assert.equal(res.body.length, 4);
  });

  test('each category reports how many bookmarks and notes it contains', async () => {
    const res = await api.get('/api/Categories');
    const development = res.body.find((c) => c.name === 'Development');
    assert.equal(development.bookmarkCount, 3);
    assert.equal(development.noteCount, 1);

    const personal = res.body.find((c) => c.name === 'Personal');
    assert.equal(personal.bookmarkCount, 0);
    assert.equal(personal.noteCount, 1);
  });

  test('counts are numbers, not strings, and never null', async () => {
    const res = await api.get('/api/Categories');
    for (const c of res.body) {
      assert.equal(typeof c.bookmarkCount, 'number');
      assert.equal(typeof c.noteCount, 'number');
    }
  });

  test('createdAt is tracked automatically and returned as an ISO date', async () => {
    const res = await api.get('/api/Categories/1');
    assert.ok(!Number.isNaN(Date.parse(res.body.createdAt)), 'createdAt must be a parseable date');
  });

  test('GET /Categories/:id returns a single category with its counts', async () => {
    const res = await api.get('/api/Categories/2');
    assert.equal(res.status, 200);
    assert.equal(res.body.name, 'Design');
    assert.equal(res.body.bookmarkCount, 1);
    assert.equal(res.body.noteCount, 1);
  });

  test('a missing category is a 404 that names the requested id', async () => {
    const res = await api.get('/api/Categories/4242');
    assert.equal(res.status, 404);
    assert.deepEqual(expectProblem(res.body, { status: 404, code: 'category_not_found' }), []);
    assert.match(res.body.message, /4242/);
    assert.match(res.body.message, /not found/i);
  });

  test('a malformed id is a clear 400, not a crash', async () => {
    const res = await api.get('/api/Categories/not-a-number');
    assert.equal(res.status, 400);
    assert.match(res.body.message, /not a valid category id/i);
  });
});

describe('Categories — creating', () => {
  test('POST /Categories creates and returns the new row with counts', async () => {
    const res = await api.post('/api/Categories', { name: 'Research', description: 'papers' });
    assert.equal(res.status, 201);
    assert.ok(res.body.id > 0);
    assert.equal(res.body.name, 'Research');
    assert.equal(res.body.description, 'papers');
    assert.equal(res.body.bookmarkCount, 0);
    assert.equal(res.body.noteCount, 0);
    assert.ok(res.body.createdAt);
  });

  test('description is optional', async () => {
    const res = await api.post('/api/Categories', { name: 'No description' });
    assert.equal(res.status, 201);
    assert.equal(res.body.description, '');
  });

  test('name is required', async () => {
    const res = await api.post('/api/Categories', { description: 'no name' });
    assert.equal(res.status, 422);
    assert.deepEqual(expectProblem(res.body, { status: 422, code: 'validation_failed', hasErrors: true }), []);
    assert.ok(res.body.errors.Name);
    assert.match(res.body.errors.Name[0], /required/i);
  });

  test('a blank or whitespace-only name is rejected', async () => {
    for (const name of ['', '   ', '\t\n']) {
      const res = await api.post('/api/Categories', { name });
      assert.equal(res.status, 422, `name ${JSON.stringify(name)} should be rejected`);
    }
  });

  test('names are unique case-insensitively', async () => {
    await api.post('/api/Categories', { name: 'Unique Case Test' });
    for (const variant of ['unique case test', 'UNIQUE CASE TEST', 'UnIqUe CaSe TeSt']) {
      const res = await api.post('/api/Categories', { name: variant });
      assert.equal(res.status, 409, `"${variant}" must clash`);
      assert.equal(res.body.code, 'category_name_duplicate');
      assert.match(res.body.message, /already exists/i);
    }
  });

  test('surrounding whitespace does not create a near-duplicate', async () => {
    await api.post('/api/Categories', { name: 'Padded' });
    const res = await api.post('/api/Categories', { name: '  Padded  ' });
    assert.equal(res.status, 409);
  });

  test('a name that is too long is rejected with a clear message', async () => {
    const res = await api.post('/api/Categories', { name: 'x'.repeat(400) });
    assert.equal(res.status, 422);
    assert.match(res.body.errors.Name[0], /exceed/i);
  });

  test('a non-JSON body is a 400 in the same error format', async () => {
    const res = await api.raw('POST', '/api/Categories', '{"name": broken');
    assert.equal(res.status, 400);
    assert.deepEqual(expectProblem(res.body, { status: 400, code: 'invalid_json_body' }), []);
  });
});

describe('Categories — updating', () => {
  test('PUT /Categories/:id updates name and description', async () => {
    const created = await api.post('/api/Categories', { name: 'Before', description: 'old' });
    const res = await api.put(`/api/Categories/${created.body.id}`, { name: 'After', description: 'new' });
    assert.equal(res.status, 200);
    assert.equal(res.body.name, 'After');
    assert.equal(res.body.description, 'new');
    assert.equal(res.body.id, created.body.id);
  });

  test('renaming onto another category’s name is a 409', async () => {
    const a = await api.post('/api/Categories', { name: 'Twin A' });
    await api.post('/api/Categories', { name: 'Twin B' });
    const res = await api.put(`/api/Categories/${a.body.id}`, { name: 'TWIN B' });
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'category_name_duplicate');
  });

  test('keeping its own name (only changing case) is allowed', async () => {
    const a = await api.post('/api/Categories', { name: 'Self Case' });
    const res = await api.put(`/api/Categories/${a.body.id}`, { name: 'SELF CASE', description: 'same row' });
    assert.equal(res.status, 200);
    assert.equal(res.body.name, 'SELF CASE');
  });

  test('updating a missing category is a 404 naming the id', async () => {
    const res = await api.put('/api/Categories/9999', { name: 'Ghost' });
    assert.equal(res.status, 404);
    assert.match(res.body.message, /9999/);
  });

  test('update rejects an empty name', async () => {
    const a = await api.post('/api/Categories', { name: 'Keep Me' });
    const res = await api.put(`/api/Categories/${a.body.id}`, { name: '' });
    assert.equal(res.status, 422);
    assert.ok(res.body.errors.Name);
  });
});

describe('Categories — deleting', () => {
  test('an empty category can be deleted and returns 204 with no body', async () => {
    const created = await api.post('/api/Categories', { name: 'Temporary' });
    const res = await api.delete(`/api/Categories/${created.body.id}`);
    assert.equal(res.status, 204);
    assert.equal(res.text, '');
    const after = await api.get(`/api/Categories/${created.body.id}`);
    assert.equal(after.status, 404);
  });

  test('a category holding bookmarks cannot be deleted, and the message says why', async () => {
    const res = await api.delete('/api/Categories/1'); // Development: 3 bookmarks, 1 note
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'category_not_empty');
    assert.match(res.body.message, /cannot be deleted/i);
    assert.match(res.body.message, /bookmark/i);
    assert.match(res.body.message, /move or delete them first/i);
  });

  test('the explanation counts what is blocking the delete', async () => {
    const res = await api.delete('/api/Categories/1');
    assert.match(res.body.message, /3 bookmarks/);
    assert.match(res.body.message, /1 note\b/);
  });

  test('a category holding only notes cannot be deleted either', async () => {
    const empty = await api.post('/api/Categories', { name: 'Only Notes' });
    await api.post('/api/Notes', { title: 'blocker', content: 'body', categoryId: empty.body.id });
    const res = await api.delete(`/api/Categories/${empty.body.id}`);
    assert.equal(res.status, 409);
    assert.match(res.body.message, /1 note/);
    assert.ok(!/bookmark/.test(res.body.message.replace(/bookmarks? and/, '')), 'should mention notes');
  });

  test('the category survives a refused delete', async () => {
    const still = await api.get('/api/Categories/1');
    assert.equal(still.status, 200);
  });

  test('once emptied, the category can be deleted', async () => {
    const created = await api.post('/api/Categories', { name: 'Will Empty' });
    const note = await api.post('/api/Notes', { title: 'temp', content: 'temp', categoryId: created.body.id });
    assert.equal((await api.delete(`/api/Categories/${created.body.id}`)).status, 409);
    await api.delete(`/api/Notes/${note.body.id}`);
    assert.equal((await api.delete(`/api/Categories/${created.body.id}`)).status, 204);
  });

  test('deleting a missing category is a 404', async () => {
    const res = await api.delete('/api/Categories/7777');
    assert.equal(res.status, 404);
    assert.match(res.body.message, /7777/);
  });
});
