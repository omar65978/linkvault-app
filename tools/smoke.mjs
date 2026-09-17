#!/usr/bin/env node
/**
 * tools/smoke.mjs — dependency-free runtime smoke test.
 *
 *   node tools/smoke.mjs        (or: npm run test)
 *
 * js/i18n.js, js/mock.js and js/api.js are written as UMD-ish IIFEs that take
 * `window` when it exists, so they can be loaded into a minimal fake browser
 * and exercised in plain Node — no jsdom, no network, no build step.
 *
 * Covered:
 *   • translation lookup, interpolation, language switching, Arabic plurals
 *   • date formatting per locale
 *   • API error normalisation (ProblemDetails → summary + fieldErrors)
 *   • the whole demo backend: CRUD for categories / bookmarks / notes,
 *     filtering, toggle endpoints, validation failures, 409 guards
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------------------------- minimal fake browser */

const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

const location = {
  href: 'http://localhost/categories.html',
  pathname: '/categories.html',
  search: '',
  replace(url) { this.href = url; },
  reload() { /* no-op in tests */ },
};

const sandbox = {
  localStorage,
  location,
  navigator: { language: 'en-GB' },
  document: null, // i18n/api/mock all guard on `document` being present
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
  atob: (s) => Buffer.from(s, 'base64').toString('binary'),
  fetch: () => Promise.reject(new Error('network disabled in smoke test')),
  URLSearchParams,
  console,
  Error,
  Promise,
  Date,
  JSON,
  Math,
  Object,
  Array,
  String,
  Number,
  RegExp,
  encodeURIComponent,
  decodeURIComponent,
  escape,
  unescape,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

const ctx = vm.createContext(sandbox);

function load(rel) {
  const code = readFileSync(join(ROOT, rel), 'utf8');
  vm.runInContext(code, ctx, { filename: rel });
}

load('js/i18n.js');
load('js/mock.js');
load('js/api.js');

/* --------------------------------------------------------- test harness */

let passed = 0;
const failures = [];

function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed++;
  else failures.push(`${label}\n      expected: ${JSON.stringify(expected)}\n      actual:   ${JSON.stringify(actual)}`);
}

function ok(label, condition) { check(label, !!condition, true); }

async function group(name, fn) {
  const before = failures.length;
  await fn();
  const n = failures.length - before;
  console.log(`${n === 0 ? '✓' : '✖'} ${name}${n ? `  (${n} failed)` : ''}`);
}

const { I18N, t, tCount, Mock, Auth, API, parseApiError, extractToken, apiBase } = sandbox;

/* ------------------------------------------------------------ run tests */

await group('i18n: dictionary + language switching', async () => {
  check('default language is English', I18N.lang, 'en');
  check('english string', t('nav.bookmarks'), 'Bookmarks');
  check('unknown key falls back to the key itself', t('nope.missing'), 'nope.missing');

  store.set('lv_lang', 'ar');
  // re-detect by reloading the module with the stored preference
  load('js/i18n.js');
  check('stored language wins', sandbox.I18N.lang, 'ar');
  check('arabic string', sandbox.t('nav.bookmarks'), 'الروابط');
  check('rtl direction', sandbox.I18N.rtl, true);
  check('dir attribute value', sandbox.I18N.dir, 'rtl');
  check('bootstrap rtl stylesheet', /bootstrap\.rtl\.min\.css$/.test(sandbox.I18N.bootstrapCss()), true);
});

await group('i18n: interpolation + Arabic plurals', () => {
  const I = sandbox.I18N;
  store.set('lv_lang', 'en'); load('js/i18n.js');
  check('interpolation (en)', sandbox.t('cat.confirmDelete', { name: 'Dev' }).includes('“Dev”'), true);
  store.set('lv_lang', 'ar'); load('js/i18n.js');
  check('interpolation (ar)', sandbox.t('cat.confirmDelete', { name: 'البرمجة' }).includes('«البرمجة»'), true);
  check('newlines survive in the confirm copy', sandbox.t('cat.confirmDelete', { name: 'x' }).includes('\n'), true);

  // NB: reloading the module reassigns window.I18N, so always read it through
  // `sandbox` at call time — a captured reference would stay stale.
  store.set('lv_lang', 'ar');
  load('js/i18n.js');
  const arCount = (k, n) => sandbox.I18N.tCount(k, n);
  check('ar 0 → zero form', arCount('cat.bookmarksCount', 0), 'لا روابط');
  check('ar 1 → singular', arCount('cat.bookmarksCount', 1), 'رابط واحد');
  check('ar 2 → dual', arCount('cat.bookmarksCount', 2), 'رابطان');
  check('ar 5 → few', arCount('cat.bookmarksCount', 5), '5 روابط');
  check('ar 15 → many', arCount('cat.bookmarksCount', 15), '15 رابطاً');
  check('ar 11 → many', arCount('cat.bookmarksCount', 11), '11 رابطاً');
  // CLDR: n % 100 === 0 falls in "other", not "many".
  check('ar 100 → other', arCount('cat.bookmarksCount', 100), '100 رابط');

  store.set('lv_lang', 'en');
  load('js/i18n.js');
  check('en 0 → plural form', sandbox.I18N.tCount('cat.bookmarksCount', 0), '0 bookmarks');
  check('en 1 → singular', sandbox.I18N.tCount('cat.bookmarksCount', 1), '1 bookmark');
  check('en 4 → plural', sandbox.I18N.tCount('cat.bookmarksCount', 4), '4 bookmarks');
  check('en notes 1 → singular', sandbox.I18N.tCount('cat.notesCount', 1), '1 note');
  check('en notes 3 → plural', sandbox.I18N.tCount('cat.notesCount', 3), '3 notes');
});

await group('i18n: locale-aware dates', () => {
  const iso = '2026-03-07T10:00:00Z';
  store.set('lv_lang', 'en');
  load('js/i18n.js');
  check('en date is not empty', sandbox.I18N.fmtDate(iso).length > 5, true);
  check('missing date renders an em dash', sandbox.I18N.fmtDate(null), '—');
  check('garbage date renders an em dash', sandbox.I18N.fmtDate('not-a-date'), '—');
  const enDate = sandbox.I18N.fmtDate(iso);
  store.set('lv_lang', 'ar');
  load('js/i18n.js');
  const arDate = sandbox.I18N.fmtDate(iso);
  ok('arabic date is formatted', arDate.length > 3);
  check('the two locales render the same day differently', arDate !== enDate, true);
});

await group('api: error normalisation', () => {
  store.set('lv_lang', 'en');
  load('js/i18n.js');
  load('js/api.js');

  const problem = parseApiError({
    title: 'One or more validation errors occurred.',
    errors: { Email: ['The Email field is required.'], Password: ['Too short.', 'Needs a symbol.'] },
  }, 400);

  check('field errors keep every message', problem.fieldErrors.Password.length, 2);
  check('summary joins all messages', problem.summary.includes('Too short.'), true);
  check('"$" maps to "_"', parseApiError({ errors: { $: ['bad'] } }, 400).fieldErrors._[0], 'bad');
  check('string body is used verbatim', parseApiError('boom', 500).summary, 'boom');
  check('empty body falls back to a status message', parseApiError(null, 503).summary, 'Request failed (503).');
  check('message field wins over title', parseApiError({ message: 'm', title: 't' }, 400).summary, 'm');

  check('token extracted from {token}', extractToken({ token: 'a.b.c' }), 'a.b.c');
  check('token extracted from {accessToken}', extractToken({ accessToken: 'a.b.c' }), 'a.b.c');
  check('bare string token', extractToken('a.b.c'), 'a.b.c');
  check('no token → null', extractToken({}), null);
  check('api base defaults to the deployed host', apiBase(), 'http://linkvaultapi.runasp.net/api');

  store.set('lv_api_base', 'http://localhost:5000/api/');
  load('js/api.js');
  check('api base override from localStorage (trailing slash trimmed)', sandbox.apiBase(), 'http://localhost:5000/api');
  store.delete('lv_api_base');
});

await group('auth: JWT payload decoding', () => {
  const tok = Mock.signIn();
  ok('mock sign-in produced a token', !!tok);
  const user = Auth.user;
  check('email claim decoded', user.email, 'demo@linkvault.app');
  check('name claim decoded', user.name, 'Demo User');
  check('fresh token is not expired', Auth.isExpired(), false);

  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const expired = `${b64({ alg: 'none' })}.${b64({ email: 'x@y.z', exp: 1 })}.sig`;
  Auth.token = expired;
  check('expired token is detected', Auth.isExpired(), true);
  Auth.token = 'not-a-jwt';
  check('malformed token yields null user', Auth.user, null);
});

await group('mock backend: session + categories', async () => {
  store.clear();
  load('js/i18n.js');
  load('js/mock.js');
  load('js/api.js');

  check('demo mode off by default', Mock.enabled(), false);
  Mock.enable();
  check('demo mode on after enable()', Mock.enabled(), true);
  Mock.reset();

  const cats = await API.categories.list();
  check('seeded with three categories', cats.length, 3);
  ok('counts are computed', typeof cats[0].bookmarkCount === 'number' && typeof cats[0].noteCount === 'number');

  const created = await API.categories.create({ name: 'Testing', description: 'qa' });
  check('created category echoes its name', created.name, 'Testing');
  ok('created category has an id', created.id > 0);

  const renamed = await API.categories.update(created.id, { name: 'QA', description: '' });
  check('update renames', renamed.name, 'QA');

  const dup = await API.categories.create({ name: 'QA' }).then(() => null, (e) => e);
  ok('duplicate name is rejected', dup instanceof Error);
  check('duplicate rejection carries a field error', Object.keys(dup.fieldErrors)[0], 'Name');

  const empty = await API.categories.create({ name: '  ' }).then(() => null, (e) => e);
  ok('blank name is rejected', empty instanceof Error);

  // "Development" holds seeded bookmarks → deletion must be refused.
  const busy = await API.categories.remove(1).then(() => null, (e) => e);
  ok('non-empty category cannot be deleted', busy instanceof Error);
  check('refusal uses 409', busy.status, 409);

  const gone = await API.categories.remove(created.id);
  check('delete returns 204-style null', gone, null);
});

await group('mock backend: bookmarks + filters', async () => {
  const all = await API.bookmarks.list('');
  ok('seeded bookmarks exist', all.length >= 4);
  ok('categoryName is joined', all.every((b) => b.categoryName));

  const favs = await API.bookmarks.list('isFavorite=true');
  ok('favourites filter narrows the list', favs.length < all.length && favs.every((b) => b.isFavorite));

  const arch = await API.bookmarks.list('isArchived=true');
  ok('archived filter works', arch.length >= 1 && arch.every((b) => b.isArchived));

  const search = await API.bookmarks.list('search=mdn');
  ok('search is case-insensitive', search.length >= 1);

  const byCat = await API.bookmarks.list('categoryId=1');
  ok('category filter works', byCat.length >= 1 && byCat.every((b) => b.categoryId === 1));

  const created = await API.bookmarks.create({ url: 'https://example.com', title: 'Example', categoryId: 1 });
  ok('create returns a row', created.id > 0);

  const badUrl = await API.bookmarks.create({ url: 'ftp://x', title: 'x', categoryId: 1 }).then(() => null, (e) => e);
  ok('invalid URL scheme is rejected', badUrl instanceof Error);
  check('rejection maps to the Url field', Object.keys(badUrl.fieldErrors)[0], 'Url');

  const missing = await API.bookmarks.create({ url: '', title: '', categoryId: 0 }).then(() => null, (e) => e);
  check('all three fields reported at once', Object.keys(missing.fieldErrors).sort().join(','), 'CategoryId,Title,Url');

  const before = (await API.bookmarks.get(created.id)).isFavorite;
  await API.bookmarks.toggleFavorite(created.id);
  check('favourite toggles', (await API.bookmarks.get(created.id)).isFavorite, !before);
  await API.bookmarks.toggleArchived(created.id);
  check('archive toggles', (await API.bookmarks.get(created.id)).isArchived, true);

  const edited = await API.bookmarks.update(created.id, { title: 'Renamed', categoryId: 2, isFavorite: false, isArchived: false });
  check('title updated', edited.title, 'Renamed');
  check('category moved', edited.categoryId, 2);
  check('url survives an edit (immutable)', edited.url, 'https://example.com');

  const notFound = await API.bookmarks.get(999999).then(() => null, (e) => e);
  ok('unknown id → 404 error', notFound instanceof Error && notFound.status === 404);

  check('delete returns null', await API.bookmarks.remove(created.id), null);
});

await group('mock backend: annotations + notes', async () => {
  const bkId = (await API.bookmarks.list(''))[0].id;
  const n0 = await API.bookmarks.notes(bkId);
  const added = await API.bookmarks.addNote(bkId, 'A fresh annotation');
  ok('annotation created', added.id > 0);
  check('annotation list grew', (await API.bookmarks.notes(bkId)).length, n0.length + 1);

  const blank = await API.bookmarks.addNote(bkId, '   ').then(() => null, (e) => e);
  ok('blank annotation rejected', blank instanceof Error);
  check('blank annotation maps to Content', Object.keys(blank.fieldErrors)[0], 'Content');

  check('annotation deleted', await API.bookmarks.removeNote(bkId, added.id), null);
  check('annotation list shrank back', (await API.bookmarks.notes(bkId)).length, n0.length);

  const notes = await API.notes.list('');
  ok('seeded notes exist', notes.length >= 2);
  const pinned = await API.notes.list('isPinned=true');
  ok('pinned filter works', pinned.length >= 1 && pinned.every((n) => n.isPinned));
  const found = await API.notes.list('search=rtl');
  ok('note search matches content', found.length >= 1);

  const created = await API.notes.create({ title: 'T', content: 'C', categoryId: 2 });
  ok('note created', created.id > 0);
  check('categoryName joined', created.categoryName, 'Design');
  await API.notes.togglePin(created.id);
  const list = await API.notes.list('isPinned=true');
  ok('pin toggle reflected in the filtered list', list.some((n) => n.id === created.id));
  const updated = await API.notes.update(created.id, { title: 'T2', content: 'C2', categoryId: 3, isPinned: true });
  check('note updated', updated.title, 'T2');
  check('note deleted', await API.notes.remove(created.id), null);
});

await group('mock backend: routing + lifecycle', async () => {
  const unknown = await sandbox.apiFetch('/Widgets').then(() => null, (e) => e);
  ok('unknown endpoint fails cleanly', unknown instanceof Error);

  Mock.disable();
  check('disable clears the flag', Mock.enabled(), false);
  check('disable clears the token', Auth.token, null);

  // With demo mode off, apiFetch must reach for the network (which is blocked here).
  const network = await sandbox.apiFetch('/Categories').then(() => null, (e) => e);
  ok('live mode goes through fetch', network instanceof Error);
  check('network failure is reported as a network error', network.message, 'Network error — check your connection.');
});

/* ---------------------------------------------------------------- report */

console.log(`\n${passed} assertion(s) passed, ${failures.length} failed`);
if (failures.length) {
  console.error('\nFailures:');
  failures.forEach((f, i) => console.error(`  ${i + 1}. ${f}`));
  process.exit(1);
}
console.log('✓ smoke test green');
