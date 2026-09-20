/**
 * Bookmarks — every rule from the requirements brief.
 *
 *   • url: valid URL, required, unique system-wide, IMMUTABLE after creation
 *   • title: required
 *   • isFavorite / isArchived: boolean, default false, changed by dedicated
 *     toggle actions (not part of update)
 *   • categoryId: required, must refer to an existing category
 *   • createdAt tracked automatically
 *   • list / get one / update / delete; detail shows categoryName + noteCount
 *   • filters: categoryId, isFavorite, isArchived, search (title OR URL)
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
  request: (...a) => ctx.api.request(...a),
};

/** Create a private category so mutation tests never disturb the seeded rows. */
async function newCategory(name) {
  const res = await api.post('/api/Categories', { name });
  assert.equal(res.status, 201);
  return res.body.id;
}

describe('Bookmarks — reading', () => {
  test('GET /Bookmarks returns all bookmarks', async () => {
    const res = await api.get('/api/Bookmarks');
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body));
    assert.equal(res.body.length, 5);
  });

  test('list rows expose the category name', async () => {
    const res = await api.get('/api/Bookmarks');
    const mdn = res.body.find((b) => b.id === 1);
    assert.equal(mdn.categoryName, 'Development');
    assert.equal(mdn.categoryId, 1);
  });

  test('booleans are returned as real booleans, defaulting to false', async () => {
    const res = await api.get('/api/Bookmarks');
    for (const b of res.body) {
      assert.equal(typeof b.isFavorite, 'boolean');
      assert.equal(typeof b.isArchived, 'boolean');
    }
    // Seed data: MDN Web Docs is a favourite, Bootstrap is neither.
    assert.equal(res.body.find((b) => b.id === 1).isFavorite, true);
    assert.equal(res.body.find((b) => b.id === 2).isFavorite, false);
    assert.equal(res.body.find((b) => b.id === 2).isArchived, false);
  });

  test('GET /Bookmarks/:id returns one bookmark with categoryName and noteCount', async () => {
    const res = await api.get('/api/Bookmarks/1');
    assert.equal(res.status, 200);
    assert.equal(res.body.title, 'MDN Web Docs');
    assert.equal(res.body.url, 'https://developer.mozilla.org/');
    assert.equal(res.body.categoryName, 'Development');
    assert.equal(res.body.noteCount, 1);
  });

  test('createdAt is tracked automatically', async () => {
    const res = await api.get('/api/Bookmarks/1');
    assert.ok(!Number.isNaN(Date.parse(res.body.createdAt)));
  });

  test('a missing bookmark is a 404 naming the requested id', async () => {
    const res = await api.get('/api/Bookmarks/8888');
    assert.equal(res.status, 404);
    assert.deepEqual(expectProblem(res.body, { status: 404, code: 'bookmark_not_found' }), []);
    assert.match(res.body.message, /8888/);
  });

  test('a malformed id is a clear 400', async () => {
    const res = await api.get('/api/Bookmarks/abc');
    assert.equal(res.status, 400);
    assert.match(res.body.message, /not a valid bookmark id/i);
  });
});

describe('Bookmarks — creating', () => {
  test('POST /Bookmarks creates and returns the row with categoryName', async () => {
    const categoryId = await newCategory('Created Bookmarks');
    const res = await api.post('/api/Bookmarks', {
      url: 'https://example.com/new-bookmark',
      title: 'New bookmark',
      categoryId,
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.title, 'New bookmark');
    assert.equal(res.body.categoryId, categoryId);
    assert.equal(res.body.categoryName, 'Created Bookmarks');
    assert.equal(res.body.isFavorite, false);
    assert.equal(res.body.isArchived, false);
    assert.equal(res.body.noteCount, 0);
  });

  test('url is required', async () => {
    const categoryId = await newCategory('Validation cat A');
    const res = await api.post('/api/Bookmarks', { title: 'no url', categoryId });
    assert.equal(res.status, 422);
    assert.deepEqual(expectProblem(res.body, { status: 422, code: 'validation_failed', hasErrors: true }), []);
    assert.match(res.body.errors.Url[0], /required/i);
  });

  test('title is required', async () => {
    const categoryId = await newCategory('Validation cat B');
    const res = await api.post('/api/Bookmarks', { url: 'https://a.example/', categoryId });
    assert.equal(res.status, 422);
    assert.match(res.body.errors.Title[0], /required/i);
  });

  test('categoryId is required', async () => {
    const res = await api.post('/api/Bookmarks', { url: 'https://b.example/', title: 'no cat' });
    assert.equal(res.status, 422);
    assert.match(res.body.errors.CategoryId[0], /required/i);
  });

  test('categoryId must refer to an existing category', async () => {
    const res = await api.post('/api/Bookmarks', { url: 'https://c.example/', title: 'ghost cat', categoryId: 9999 });
    assert.equal(res.status, 422);
    assert.equal(res.body.code, 'bookmark_category_not_found');
    assert.match(res.body.message, /does not exist/i);
    assert.match(res.body.message, /9999/);
  });

  test('all three problems are reported together, not one at a time', async () => {
    const res = await api.post('/api/Bookmarks', {});
    assert.equal(res.status, 422);
    assert.deepEqual(Object.keys(res.body.errors).sort(), ['CategoryId', 'Title', 'Url']);
  });

  test('only http:// and https:// URLs are accepted', async () => {
    const categoryId = await newCategory('URL cat');
    const bad = ['not a url', 'ftp://files.example.com/x', 'file:///etc/passwd', 'javascript:alert(1)', 'https://', '//example.com'];
    for (const url of bad) {
      const res = await api.post('/api/Bookmarks', { url, title: 'x', categoryId });
      assert.equal(res.status, 422, `${url} should be rejected`);
      assert.ok(res.body.errors.Url, `${url} should complain about Url`);
    }
  });

  test('a non-http scheme gets the precise explanation', async () => {
    const categoryId = await newCategory('URL cat 2');
    const res = await api.post('/api/Bookmarks', { url: 'javascript:alert(1)', title: 'x', categoryId });
    assert.match(res.body.errors.Url[0], /must start with http:\/\/ or https:\/\//);
  });

  test('a structurally invalid URL gets the invalid-URL explanation', async () => {
    const categoryId = await newCategory('URL cat 3');
    for (const url of ['not a url', 'https://', 'http://']) {
      const res = await api.post('/api/Bookmarks', { url, title: 'x', categoryId });
      assert.equal(res.status, 422, `${url} should be rejected`);
      assert.match(res.body.errors.Url[0], /valid URL/i, `${url} should explain the URL is invalid`);
    }
  });

  test('urls are unique system-wide', async () => {
    const res = await api.post('/api/Bookmarks', {
      url: 'https://developer.mozilla.org/',
      title: 'duplicate',
      categoryId: 1,
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'bookmark_url_duplicate');
    assert.match(res.body.message, /already exists/i);
  });

  test('url uniqueness is case-insensitive', async () => {
    const res = await api.post('/api/Bookmarks', {
      url: 'HTTPS://Developer.Mozilla.ORG/',
      title: 'duplicate with different case',
      categoryId: 1,
    });
    assert.equal(res.status, 409);
  });

  test('url uniqueness holds across categories', async () => {
    const other = await newCategory('Other cat');
    const res = await api.post('/api/Bookmarks', {
      url: 'https://developer.mozilla.org/',
      title: 'same url, other category',
      categoryId: other,
    });
    assert.equal(res.status, 409);
  });
});

describe('Bookmarks — the URL is immutable after creation', () => {
  test('changing the url on update is refused with a clear explanation', async () => {
    const categoryId = await newCategory('Immutable cat');
    const created = await api.post('/api/Bookmarks', { url: 'https://immutable.example/', title: 'Immutable', categoryId });
    const res = await api.put(`/api/Bookmarks/${created.body.id}`, { url: 'https://changed.example/', title: 'Immutable', categoryId });
    assert.equal(res.status, 409);
    assert.deepEqual(expectProblem(res.body, { status: 409, code: 'bookmark_url_immutable' }), []);
    assert.match(res.body.message, /cannot be changed after creation/i);
    assert.match(res.body.message, /create a new one/i);
  });

  test('the url is untouched after the refused change', async () => {
    const seeded = await api.get('/api/Bookmarks/1');
    assert.equal(seeded.body.url, 'https://developer.mozilla.org/');

    const found = await api.get('/api/Bookmarks?search=immutable.example');
    assert.equal(found.body.length, 1);
    assert.equal(found.body[0].url, 'https://immutable.example/');
  });

  test('a different letter case of the same url is not treated as a change', async () => {
    const categoryId = await newCategory('Immutable cat 2');
    const created = await api.post('/api/Bookmarks', { url: 'https://case.example/', title: 'Case', categoryId });
    const res = await api.put(`/api/Bookmarks/${created.body.id}`, { url: 'HTTPS://CASE.EXAMPLE/', title: 'Case renamed', categoryId });
    assert.equal(res.status, 200);
    assert.equal(res.body.title, 'Case renamed');
    assert.equal(res.body.url, 'https://case.example/', 'the stored URL keeps its original spelling');
  });

  test('title and category can still be updated', async () => {
    const categoryId = await newCategory('Immutable cat 3');
    const other = await newCategory('Immutable cat 4');
    const created = await api.post('/api/Bookmarks', { url: 'https://updatable.example/', title: 'Old title', categoryId });
    const res = await api.put(`/api/Bookmarks/${created.body.id}`, { title: 'New title', categoryId: other });
    assert.equal(res.status, 200);
    assert.equal(res.body.title, 'New title');
    assert.equal(res.body.categoryId, other);
    assert.equal(res.body.categoryName, 'Immutable cat 4');
    assert.equal(res.body.url, 'https://updatable.example/');
  });

  test('an update that omits the url entirely is accepted', async () => {
    const categoryId = await newCategory('Immutable cat 6');
    const created = await api.post('/api/Bookmarks', { url: 'https://omit-url.example/', title: 'Omit', categoryId });
    const res = await api.put(`/api/Bookmarks/${created.body.id}`, { title: 'Omit renamed', categoryId });
    assert.equal(res.status, 200);
    assert.equal(res.body.url, 'https://omit-url.example/');
  });

  test('update requires a title and a category', async () => {
    const categoryId = await newCategory('Immutable cat 7');
    const created = await api.post('/api/Bookmarks', { url: 'https://update-validation.example/', title: 'V', categoryId });
    const res = await api.put(`/api/Bookmarks/${created.body.id}`, {});
    assert.equal(res.status, 422);
    assert.deepEqual(Object.keys(res.body.errors).sort(), ['CategoryId', 'Title']);
  });

  test('updating a missing bookmark is a 404 naming the id', async () => {
    const res = await api.put('/api/Bookmarks/6060', { title: 'Ghost', categoryId: 1 });
    assert.equal(res.status, 404);
    assert.match(res.body.message, /6060/);
  });

  test('update still validates the new category', async () => {
    const categoryId = await newCategory('Immutable cat 5');
    const created = await api.post('/api/Bookmarks', { url: 'https://validate-cat.example/', title: 'V', categoryId });
    const res = await api.put(`/api/Bookmarks/${created.body.id}`, { title: 'V2', categoryId: 8888 });
    assert.equal(res.status, 422);
    assert.equal(res.body.code, 'bookmark_category_not_found');
  });
});

describe('Bookmarks — dedicated toggle actions', () => {
  test('isFavorite is flipped by PATCH /Bookmarks/:id/favorite', async () => {
    const categoryId = await newCategory('Toggle cat');
    const created = await api.post('/api/Bookmarks', { url: 'https://toggle.example/', title: 'Toggle', categoryId });
    assert.equal(created.body.isFavorite, false);

    const on = await api.patch(`/api/Bookmarks/${created.body.id}/favorite`, { isFavorite: true });
    assert.equal(on.status, 200);
    assert.equal(on.body.isFavorite, true);
    assert.equal(on.body.isArchived, false);

    const off = await api.patch(`/api/Bookmarks/${created.body.id}/favorite`, { isFavorite: false });
    assert.equal(off.status, 200);
    assert.equal(off.body.isFavorite, false);
  });

  test('isArchived is flipped by PATCH /Bookmarks/:id/archive', async () => {
    const categoryId = await newCategory('Toggle cat 2');
    const created = await api.post('/api/Bookmarks', { url: 'https://toggle2.example/', title: 'Toggle2', categoryId });
    const on = await api.patch(`/api/Bookmarks/${created.body.id}/archive`, { isArchived: true });
    assert.equal(on.status, 200);
    assert.equal(on.body.isArchived, true);
    const off = await api.patch(`/api/Bookmarks/${created.body.id}/archive`, { isArchived: false });
    assert.equal(off.body.isArchived, false);
  });

  test('the toggle response is the full bookmark', async () => {
    const res = await api.patch('/api/Bookmarks/2/favorite', { isFavorite: true });
    assert.equal(res.body.id, 2);
    assert.equal(res.body.title, 'Bootstrap 5.3 documentation');
    assert.ok('categoryName' in res.body);
    assert.ok('noteCount' in res.body);
    await api.patch('/api/Bookmarks/2/favorite', { isFavorite: false }); // restore
  });

  test('a toggle rejects a value that is neither true nor false', async () => {
    for (const body of [{ isFavorite: 'yes' }, { isFavorite: 7 }, { isFavorite: [] }, { isFavorite: {} }]) {
      const res = await api.patch('/api/Bookmarks/2/favorite', body);
      assert.equal(res.status, 422, `body ${JSON.stringify(body)} should be rejected`);
      assert.deepEqual(expectProblem(res.body, { status: 422, code: 'validation_failed', hasErrors: true }), []);
      assert.match(res.body.errors.isFavorite[0], /true or false|empty body/i);
    }
  });

  test('a body that is not a JSON object is a clear 400', async () => {
    for (const raw of ['null', '"text"', '42']) {
      const res = await api.raw('PATCH', '/api/Bookmarks/2/favorite', raw);
      assert.equal(res.status, 400, `body ${raw} should be rejected`);
      assert.deepEqual(expectProblem(res.body, { status: 400, code: 'invalid_json_body' }), []);
    }
  });

  test('the flag is untouched after a rejected toggle', async () => {
    const res = await api.get('/api/Bookmarks/2');
    assert.equal(res.body.isFavorite, false);
  });

  test('an empty body simply flips the flag', async () => {
    const categoryId = await newCategory('Toggle cat 5');
    const created = await api.post('/api/Bookmarks', { url: 'https://toggle5.example/', title: 'Toggle5', categoryId });
    const flipped = await api.patch(`/api/Bookmarks/${created.body.id}/favorite`, {});
    assert.equal(flipped.status, 200);
    assert.equal(flipped.body.isFavorite, true);
  });

  test('string "true"/"false" are accepted for convenience', async () => {
    const categoryId = await newCategory('Toggle cat 6');
    const created = await api.post('/api/Bookmarks', { url: 'https://toggle6.example/', title: 'Toggle6', categoryId });
    assert.equal((await api.patch(`/api/Bookmarks/${created.body.id}/archive`, { isArchived: 'true' })).body.isArchived, true);
    assert.equal((await api.patch(`/api/Bookmarks/${created.body.id}/archive`, { isArchived: 'false' })).body.isArchived, false);
  });

  test('the archive toggle needs an explicit true/false when a body is sent', async () => {
    const res = await api.patch('/api/Bookmarks/1/archive', { isArchived: 3 });
    assert.equal(res.status, 422);
    assert.match(res.body.errors.isArchived[0], /true or false|empty body/i);
  });

  test('sending no body at all flips the flag', async () => {
    const categoryId = await newCategory('Toggle cat 3');
    const created = await api.post('/api/Bookmarks', { url: 'https://toggle3.example/', title: 'Toggle3', categoryId });

    const first = await api.request('PATCH', `/api/Bookmarks/${created.body.id}/favorite`);
    assert.equal(first.status, 200);
    assert.equal(first.body.isFavorite, true);

    const second = await api.request('PATCH', `/api/Bookmarks/${created.body.id}/favorite`);
    assert.equal(second.body.isFavorite, false);

    const archived = await api.request('PATCH', `/api/Bookmarks/${created.body.id}/archive`);
    assert.equal(archived.body.isArchived, true);
  });

  test('setting the same value twice is idempotent', async () => {
    const categoryId = await newCategory('Toggle cat 4');
    const created = await api.post('/api/Bookmarks', { url: 'https://toggle4.example/', title: 'Toggle4', categoryId });
    await api.patch(`/api/Bookmarks/${created.body.id}/favorite`, { isFavorite: true });
    const again = await api.patch(`/api/Bookmarks/${created.body.id}/favorite`, { isFavorite: true });
    assert.equal(again.body.isFavorite, true);
  });

  test('toggling a missing bookmark is a 404 naming the id', async () => {
    const res = await api.patch('/api/Bookmarks/5150/favorite', { isFavorite: true });
    assert.equal(res.status, 404);
    assert.match(res.body.message, /5150/);
  });
});

describe('Bookmarks — filtering', () => {
  before(async () => {
    // Seed an extra favourite + an archived item in their own category.
    const categoryId = await newCategory('Filters');
    await api.post('/api/Bookmarks', { url: 'https://fav-filter.example/', title: 'Favourite filter target', categoryId });
    const archived = await api.post('/api/Bookmarks', { url: 'https://arch-filter.example/', title: 'Archived filter target', categoryId });
    await api.patch(`/api/Bookmarks/${archived.body.id}/archive`, { isArchived: true });
  });

  test('categoryId filter returns only that category', async () => {
    const res = await api.get('/api/Bookmarks?categoryId=1');
    assert.equal(res.status, 200);
    assert.equal(res.body.length, 3);
    assert.ok(res.body.every((b) => b.categoryId === 1));
  });

  test('isFavorite=true returns only favourites', async () => {
    const res = await api.get('/api/Bookmarks?isFavorite=true');
    assert.equal(res.status, 200);
    assert.ok(res.body.length >= 1);
    assert.ok(res.body.every((b) => b.isFavorite === true));
  });

  test('isFavorite=false returns only non-favourites', async () => {
    const res = await api.get('/api/Bookmarks?isFavorite=false');
    assert.ok(res.body.every((b) => b.isFavorite === false));
  });

  test('isArchived=true returns only archived items', async () => {
    const res = await api.get('/api/Bookmarks?isArchived=true');
    assert.ok(res.body.length >= 1);
    assert.ok(res.body.every((b) => b.isArchived === true));
  });

  test('search matches the title', async () => {
    const res = await api.get('/api/Bookmarks?search=Smashing');
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].title, 'Smashing Magazine');
  });

  test('search matches the url as well', async () => {
    const res = await api.get('/api/Bookmarks?search=developer.mozilla.org');
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].title, 'MDN Web Docs');
  });

  test('search is case-insensitive', async () => {
    const lower = await api.get('/api/Bookmarks?search=smashing');
    const upper = await api.get('/api/Bookmarks?search=SMASHING');
    assert.equal(lower.body.length, 1);
    assert.equal(upper.body.length, 1);
    assert.equal(lower.body[0].id, upper.body[0].id);
  });

  test('filters combine with AND semantics', async () => {
    const both = await api.get('/api/Bookmarks?categoryId=3&isArchived=true&search=smashing');
    assert.equal(both.body.length, 1);
    assert.equal(both.body[0].title, 'Smashing Magazine');

    const nothing = await api.get('/api/Bookmarks?categoryId=1&isArchived=true&search=smashing');
    assert.equal(nothing.body.length, 0);
  });

  test('a non-matching filter returns an empty list, not an error', async () => {
    const res = await api.get('/api/Bookmarks?search=zzzz-nothing');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, []);
  });

  test('an unusable filter value is reported, not silently ignored', async () => {
    const res = await api.get('/api/Bookmarks?categoryId=not-a-number');
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'invalid_category_filter');
    assert.match(res.body.message, /not-a-number/);
  });

  test('search terms with SQL wildcards are treated literally', async () => {
    const res = await api.get('/api/Bookmarks?search=%25'); // "%"
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, []);
  });
});

describe('Bookmarks — deleting', () => {
  test('DELETE /Bookmarks/:id removes the bookmark', async () => {
    const categoryId = await newCategory('Delete cat');
    const created = await api.post('/api/Bookmarks', { url: 'https://delete-me.example/', title: 'Delete me', categoryId });
    const res = await api.delete(`/api/Bookmarks/${created.body.id}`);
    assert.equal(res.status, 204);
    assert.equal(res.text, '');
    assert.equal((await api.get(`/api/Bookmarks/${created.body.id}`)).status, 404);
  });

  test('its annotations are deleted with it', async () => {
    const categoryId = await newCategory('Cascade cat');
    const created = await api.post('/api/Bookmarks', { url: 'https://cascade.example/', title: 'Cascade', categoryId });
    const note = await api.post(`/api/Bookmarks/${created.body.id}/notes`, { content: 'goes away' });
    assert.equal(note.status, 201);

    await api.delete(`/api/Bookmarks/${created.body.id}`);

    // The note no longer exists anywhere: re-create the parent id space check
    const orphan = ctx.db.prepare('SELECT COUNT(*) AS n FROM bookmark_notes WHERE id = ?').get(note.body.id);
    assert.equal(orphan.n, 0);
    const remaining = ctx.db.prepare('SELECT COUNT(*) AS n FROM bookmark_notes WHERE bookmarkId = ?').get(created.body.id);
    assert.equal(remaining.n, 0);
  });

  test('deleting a missing bookmark is a 404', async () => {
    const res = await api.delete('/api/Bookmarks/3131');
    assert.equal(res.status, 404);
    assert.match(res.body.message, /3131/);
  });

  test('the parent category is untouched when its bookmark is deleted', async () => {
    const categoryId = await newCategory('Category survives');
    const created = await api.post('/api/Bookmarks', { url: 'https://survive.example/', title: 'Survive', categoryId });
    await api.delete(`/api/Bookmarks/${created.body.id}`);
    assert.equal((await api.get(`/api/Categories/${categoryId}`)).status, 200);
  });
});
