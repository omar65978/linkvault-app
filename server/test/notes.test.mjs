/**
 * Notes — both kinds the brief describes.
 *
 * Bookmark notes (annotations)
 *   • content required, createdAt automatic, several per bookmark
 *   • reachable ONLY through the parent bookmark
 *   • list / add / delete; parent existence checked first
 *   • a note can only be deleted through its own bookmark
 *   • deleting a bookmark deletes its notes
 *
 * Standalone notes
 *   • title + content required, isPinned defaults to false with its own toggle
 *   • categoryId required and must exist
 *   • full CRUD, responses include categoryName
 *   • filters: categoryId, isPinned, search (title OR content)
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

async function newCategory(name) {
  const res = await api.post('/api/Categories', { name });
  assert.equal(res.status, 201);
  return res.body.id;
}

async function newBookmark(url, title, categoryId) {
  const res = await api.post('/api/Bookmarks', { url, title, categoryId });
  assert.equal(res.status, 201);
  return res.body.id;
}

describe('Bookmark notes (annotations)', () => {
  test('a bookmark can hold several notes', async () => {
    const res = await api.get('/api/Bookmarks/1/notes');
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body));
    const second = await api.post('/api/Bookmarks/1/notes', { content: 'Second annotation on MDN.' });
    assert.equal(second.status, 201);
    const after = await api.get('/api/Bookmarks/1/notes');
    assert.equal(after.body.length, res.body.length + 1);
  });

  test('each annotation has content, createdAt and its parent bookmark id', async () => {
    const res = await api.get('/api/Bookmarks/1/notes');
    for (const note of res.body) {
      assert.equal(typeof note.content, 'string');
      assert.ok(note.content.length > 0);
      assert.equal(note.bookmarkId, 1);
      assert.ok(!Number.isNaN(Date.parse(note.createdAt)));
    }
  });

  test('createdAt is set by the server, not by the client', async () => {
    const before = new Date().toISOString();
    const res = await api.post('/api/Bookmarks/2/notes', { content: 'Timestamped by the server.', createdAt: '1999-01-01T00:00:00.000Z' });
    assert.equal(res.status, 201);
    assert.ok(res.body.createdAt >= before, 'the client-supplied createdAt must be ignored');
    assert.ok(!res.body.createdAt.startsWith('1999'));
  });

  test('adding an annotation returns 201 with a Location header', async () => {
    const res = await api.post('/api/Bookmarks/2/notes', { content: 'Located annotation.' });
    assert.equal(res.status, 201);
    assert.match(res.headers.get('location') || '', /\/api\/Bookmarks\/2\/notes\/\d+$/);
  });

  test('content is required', async () => {
    for (const body of [{}, { content: '' }, { content: '   ' }, { title: 'no content field' }]) {
      const res = await api.post('/api/Bookmarks/1/notes', body);
      assert.equal(res.status, 422, `body ${JSON.stringify(body)} should be rejected`);
      assert.deepEqual(expectProblem(res.body, { status: 422, code: 'validation_failed', hasErrors: true }), []);
      assert.match(res.body.errors.Content[0], /required/i);
    }
  });

  test('over-long content is rejected with a clear message', async () => {
    const res = await api.post('/api/Bookmarks/1/notes', { content: 'x'.repeat(5000) });
    assert.equal(res.status, 422);
    assert.match(res.body.errors.Content[0], /exceed/i);
  });

  test('the parent bookmark must exist before anything else is checked', async () => {
    const res = await api.get('/api/Bookmarks/7777/notes');
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'bookmark_not_found');
    assert.match(res.body.message, /7777/);
  });

  test('adding a note to a missing bookmark reports the missing bookmark', async () => {
    const res = await api.post('/api/Bookmarks/7777/notes', { content: 'orphan' });
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'bookmark_not_found');
    assert.match(res.body.message, /7777/);
  });

  test('the parent check happens before content validation', async () => {
    const res = await api.post('/api/Bookmarks/7777/notes', {});
    assert.equal(res.status, 404, 'a missing bookmark wins over an empty body');
    assert.equal(res.body.code, 'bookmark_not_found');
  });

  test('annotations of one bookmark are not listed under another', async () => {
    const categoryId = await newCategory('Annotation isolation');
    const a = await newBookmark('https://iso-a.example/', 'A', categoryId);
    const b = await newBookmark('https://iso-b.example/', 'B', categoryId);
    await api.post(`/api/Bookmarks/${a}/notes`, { content: 'only on A' });

    const listA = await api.get(`/api/Bookmarks/${a}/notes`);
    const listB = await api.get(`/api/Bookmarks/${b}/notes`);
    assert.equal(listA.body.length, 1);
    assert.equal(listB.body.length, 0);
  });

  test('deleting an annotation returns 204 and removes it', async () => {
    const categoryId = await newCategory('Annotation delete');
    const bookmarkId = await newBookmark('https://delete-note.example/', 'Delete note', categoryId);
    const note = await api.post(`/api/Bookmarks/${bookmarkId}/notes`, { content: 'to delete' });

    const res = await api.delete(`/api/Bookmarks/${bookmarkId}/notes/${note.body.id}`);
    assert.equal(res.status, 204);
    assert.equal(res.text, '');
    assert.equal((await api.get(`/api/Bookmarks/${bookmarkId}/notes`)).body.length, 0);
  });

  test('a note can only be deleted through its own bookmark', async () => {
    const categoryId = await newCategory('Annotation ownership');
    const owner = await newBookmark('https://owner.example/', 'Owner', categoryId);
    const other = await newBookmark('https://other.example/', 'Other', categoryId);
    const note = await api.post(`/api/Bookmarks/${owner}/notes`, { content: 'belongs to owner' });

    const res = await api.delete(`/api/Bookmarks/${other}/notes/${note.body.id}`);
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'bookmark_note_not_found');
    assert.match(res.body.message, new RegExp(String(note.body.id)));
    assert.match(res.body.message, new RegExp(String(other)));

    // It is still there under its real parent.
    assert.equal((await api.get(`/api/Bookmarks/${owner}/notes`)).body.length, 1);
  });

  test('deleting a missing annotation is a 404', async () => {
    const res = await api.delete('/api/Bookmarks/1/notes/424242');
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'bookmark_note_not_found');
    assert.match(res.body.message, /424242/);
  });

  test('annotations are only reachable through their parent bookmark', async () => {
    for (const path of ['/api/BookmarkNotes', '/api/Notes/1/notes', '/api/BookmarkNotes/1']) {
      const res = await api.get(path);
      assert.equal(res.status, 404, `${path} must not expose annotations`);
    }
  });

  test('deleting a bookmark deletes its annotations', async () => {
    const categoryId = await newCategory('Annotation cascade');
    const bookmarkId = await newBookmark('https://cascade-notes.example/', 'Cascade', categoryId);
    const n1 = await api.post(`/api/Bookmarks/${bookmarkId}/notes`, { content: 'first' });
    await api.post(`/api/Bookmarks/${bookmarkId}/notes`, { content: 'second' });

    assert.equal((await api.delete(`/api/Bookmarks/${bookmarkId}`)).status, 204);

    const rows = ctx.db.prepare('SELECT COUNT(*) AS n FROM bookmark_notes WHERE bookmarkId = ?').get(bookmarkId);
    assert.equal(rows.n, 0);
    const byId = ctx.db.prepare('SELECT COUNT(*) AS n FROM bookmark_notes WHERE id = ?').get(n1.body.id);
    assert.equal(byId.n, 0);
  });

  test('the bookmark noteCount reflects additions and deletions', async () => {
    const categoryId = await newCategory('Annotation counts');
    const bookmarkId = await newBookmark('https://count-notes.example/', 'Count', categoryId);
    assert.equal((await api.get(`/api/Bookmarks/${bookmarkId}`)).body.noteCount, 0);

    const note = await api.post(`/api/Bookmarks/${bookmarkId}/notes`, { content: 'one' });
    assert.equal((await api.get(`/api/Bookmarks/${bookmarkId}`)).body.noteCount, 1);
    await api.post(`/api/Bookmarks/${bookmarkId}/notes`, { content: 'two' });
    assert.equal((await api.get(`/api/Bookmarks/${bookmarkId}`)).body.noteCount, 2);

    await api.delete(`/api/Bookmarks/${bookmarkId}/notes/${note.body.id}`);
    assert.equal((await api.get(`/api/Bookmarks/${bookmarkId}`)).body.noteCount, 1);
  });

  test('category note counts do not include annotations', async () => {
    // "noteCount" on a category counts standalone notes only.
    const categoryId = await newCategory('Count separation');
    const bookmarkId = await newBookmark('https://separation.example/', 'Separation', categoryId);
    await api.post(`/api/Bookmarks/${bookmarkId}/notes`, { content: 'annotation, not a note' });
    const cat = await api.get(`/api/Categories/${categoryId}`);
    assert.equal(cat.body.bookmarkCount, 1);
    assert.equal(cat.body.noteCount, 0);
  });
});

describe('Standalone notes — reading', () => {
  test('GET /Notes returns all notes', async () => {
    const res = await api.get('/api/Notes');
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body));
    assert.ok(res.body.length >= 3);
  });

  test('each note carries categoryName', async () => {
    const res = await api.get('/api/Notes');
    for (const note of res.body) {
      assert.ok('categoryName' in note, 'list rows must include categoryName');
      assert.equal(typeof note.isPinned, 'boolean');
      assert.ok(!Number.isNaN(Date.parse(note.createdAt)));
    }
  });

  test('GET /Notes/:id returns one note with categoryName', async () => {
    const res = await api.get('/api/Notes/1');
    assert.equal(res.status, 200);
    assert.equal(res.body.title, 'RTL checklist');
    assert.equal(res.body.categoryName, 'Design');
    assert.equal(res.body.isPinned, true);
  });

  test('a missing note is a 404 naming the requested id', async () => {
    const res = await api.get('/api/Notes/9999');
    assert.equal(res.status, 404);
    assert.deepEqual(expectProblem(res.body, { status: 404, code: 'note_not_found' }), []);
    assert.match(res.body.message, /9999/);
  });

  test('a malformed id is a clear 400', async () => {
    const res = await api.get('/api/Notes/abc');
    assert.equal(res.status, 400);
    assert.match(res.body.message, /not a valid note id/i);
  });
});

describe('Standalone notes — creating and updating', () => {
  test('POST /Notes creates a note with isPinned defaulting to false', async () => {
    const categoryId = await newCategory('Notes create');
    const res = await api.post('/api/Notes', { title: 'Fresh note', content: 'Body text.', categoryId });
    assert.equal(res.status, 201);
    assert.equal(res.body.title, 'Fresh note');
    assert.equal(res.body.content, 'Body text.');
    assert.equal(res.body.isPinned, false);
    assert.equal(res.body.categoryId, categoryId);
    assert.equal(res.body.categoryName, 'Notes create');
    assert.match(res.headers.get('location') || '', /\/api\/Notes\/\d+$/);
  });

  test('title is required', async () => {
    const categoryId = await newCategory('Notes validate A');
    const res = await api.post('/api/Notes', { content: 'no title', categoryId });
    assert.equal(res.status, 422);
    assert.match(res.body.errors.Title[0], /required/i);
  });

  test('content is required', async () => {
    const categoryId = await newCategory('Notes validate B');
    const res = await api.post('/api/Notes', { title: 'no content', categoryId });
    assert.equal(res.status, 422);
    assert.match(res.body.errors.Content[0], /required/i);
  });

  test('categoryId is required and must exist', async () => {
    const missing = await api.post('/api/Notes', { title: 't', content: 'c' });
    assert.equal(missing.status, 422);
    assert.match(missing.body.errors.CategoryId[0], /required/i);

    const ghost = await api.post('/api/Notes', { title: 't', content: 'c', categoryId: 8888 });
    assert.equal(ghost.status, 422);
    assert.equal(ghost.body.code, 'note_category_not_found');
    assert.match(ghost.body.message, /8888/);
    assert.match(ghost.body.message, /does not exist/i);
  });

  test('every problem is reported at once', async () => {
    const res = await api.post('/api/Notes', {});
    assert.equal(res.status, 422);
    assert.deepEqual(Object.keys(res.body.errors).sort(), ['CategoryId', 'Content', 'Title']);
  });

  test('PUT /Notes/:id updates title, content and category but not the pin', async () => {
    const categoryId = await newCategory('Notes update');
    const other = await newCategory('Notes update target');
    const created = await api.post('/api/Notes', { title: 'Old', content: 'Old body', categoryId });
    await api.patch(`/api/Notes/${created.body.id}/pin`, { isPinned: true });

    const res = await api.put(`/api/Notes/${created.body.id}`, { title: 'New', content: 'New body', categoryId: other });
    assert.equal(res.status, 200);
    assert.equal(res.body.title, 'New');
    assert.equal(res.body.content, 'New body');
    assert.equal(res.body.categoryName, 'Notes update target');
    assert.equal(res.body.isPinned, true, 'the pin is only changed by its own action');
  });

  test('updating a missing note is a 404', async () => {
    const res = await api.put('/api/Notes/6161', { title: 'Ghost', content: 'x', categoryId: 1 });
    assert.equal(res.status, 404);
    assert.match(res.body.message, /6161/);
  });
});

describe('Standalone notes — the pin is a dedicated toggle', () => {
  test('PATCH /Notes/:id/pin flips the pin', async () => {
    const categoryId = await newCategory('Notes pin');
    const created = await api.post('/api/Notes', { title: 'Pinnable', content: 'body', categoryId });
    assert.equal(created.body.isPinned, false);

    const on = await api.request('PATCH', `/api/Notes/${created.body.id}/pin`);
    assert.equal(on.status, 200);
    assert.equal(on.body.isPinned, true);

    const off = await api.request('PATCH', `/api/Notes/${created.body.id}/pin`);
    assert.equal(off.body.isPinned, false);
  });

  test('an explicit value sets the pin idempotently', async () => {
    const categoryId = await newCategory('Notes pin 2');
    const created = await api.post('/api/Notes', { title: 'Pinnable 2', content: 'body', categoryId });
    await api.patch(`/api/Notes/${created.body.id}/pin`, { isPinned: true });
    const again = await api.patch(`/api/Notes/${created.body.id}/pin`, { isPinned: true });
    assert.equal(again.body.isPinned, true);
    const off = await api.patch(`/api/Notes/${created.body.id}/pin`, { isPinned: false });
    assert.equal(off.body.isPinned, false);
  });

  test('an unusable pin value is rejected clearly', async () => {
    const res = await api.patch('/api/Notes/1/pin', { isPinned: 'maybe' });
    assert.equal(res.status, 422);
    assert.match(res.body.errors.isPinned[0], /true or false/i);
  });

  test('pinning a missing note is a 404', async () => {
    const res = await api.patch('/api/Notes/3434/pin', { isPinned: true });
    assert.equal(res.status, 404);
    assert.match(res.body.message, /3434/);
  });

  test('the toggle response is the full note', async () => {
    const res = await api.patch('/api/Notes/2/pin', { isPinned: true });
    assert.equal(res.body.id, 2);
    assert.ok('categoryName' in res.body);
    assert.ok('content' in res.body);
    await api.patch('/api/Notes/2/pin', { isPinned: false });
  });
});

describe('Standalone notes — filtering', () => {
  before(async () => {
    const categoryId = await newCategory('Notes filters');
    const a = await api.post('/api/Notes', { title: 'Filterable alpha', content: 'zebra crossing', categoryId });
    await api.patch(`/api/Notes/${a.body.id}/pin`, { isPinned: true });
    await api.post('/api/Notes', { title: 'Filterable beta', content: 'ordinary body', categoryId });
  });

  test('categoryId filter returns only that category', async () => {
    const all = await api.get('/api/Notes');
    const target = all.body.find((n) => n.title === 'Filterable alpha');
    const res = await api.get(`/api/Notes?categoryId=${target.categoryId}`);
    assert.ok(res.body.length >= 2);
    assert.ok(res.body.every((n) => n.categoryId === target.categoryId));
  });

  test('isPinned=true returns only pinned notes', async () => {
    const res = await api.get('/api/Notes?isPinned=true');
    assert.ok(res.body.length >= 1);
    assert.ok(res.body.every((n) => n.isPinned === true));
    assert.ok(res.body.some((n) => n.title === 'Filterable alpha'));
  });

  test('isPinned=false returns only unpinned notes', async () => {
    const res = await api.get('/api/Notes?isPinned=false');
    assert.ok(res.body.every((n) => n.isPinned === false));
    assert.ok(res.body.some((n) => n.title === 'Filterable beta'));
  });

  test('search matches the title', async () => {
    const res = await api.get('/api/Notes?search=Filterable alpha');
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].title, 'Filterable alpha');
  });

  test('search matches the content too', async () => {
    const res = await api.get('/api/Notes?search=zebra');
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].title, 'Filterable alpha');
  });

  test('search is case-insensitive', async () => {
    assert.equal((await api.get('/api/Notes?search=ZEBRA')).body.length, 1);
    assert.equal((await api.get('/api/Notes?search=filterable beta')).body.length, 1);
  });

  test('filters combine', async () => {
    const all = await api.get('/api/Notes');
    const target = all.body.find((n) => n.title === 'Filterable alpha');
    const res = await api.get(`/api/Notes?categoryId=${target.categoryId}&isPinned=true&search=zebra`);
    assert.equal(res.body.length, 1);
    assert.equal((await api.get(`/api/Notes?categoryId=${target.categoryId}&isPinned=false&search=zebra`)).body.length, 0);
  });

  test('pinned notes come first in the list', async () => {
    const res = await api.get('/api/Notes');
    const firstUnpinned = res.body.findIndex((n) => !n.isPinned);
    const lastPinned = res.body.map((n) => n.isPinned).lastIndexOf(true);
    assert.ok(lastPinned < firstUnpinned || firstUnpinned === -1);
  });
});

describe('Standalone notes — deleting', () => {
  test('DELETE /Notes/:id removes the note', async () => {
    const categoryId = await newCategory('Notes delete');
    const created = await api.post('/api/Notes', { title: 'Doomed', content: 'body', categoryId });
    const res = await api.delete(`/api/Notes/${created.body.id}`);
    assert.equal(res.status, 204);
    assert.equal(res.text, '');
    assert.equal((await api.get(`/api/Notes/${created.body.id}`)).status, 404);
  });

  test('the category count drops after deleting its note', async () => {
    const categoryId = await newCategory('Notes delete counts');
    const created = await api.post('/api/Notes', { title: 'Counted', content: 'body', categoryId });
    assert.equal((await api.get(`/api/Categories/${categoryId}`)).body.noteCount, 1);
    await api.delete(`/api/Notes/${created.body.id}`);
    assert.equal((await api.get(`/api/Categories/${categoryId}`)).body.noteCount, 0);
  });

  test('deleting a missing note is a 404', async () => {
    const res = await api.delete('/api/Notes/1212');
    assert.equal(res.status, 404);
    assert.match(res.body.message, /1212/);
  });
});
