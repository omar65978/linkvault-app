#!/usr/bin/env node
/**
 * tools/e2e.mjs — true end-to-end test: the real UI driving the real API.
 *
 *   npm run test:e2e
 *
 * Where tools/dom.mjs exercises the pages against the in-browser demo backend,
 * this one boots the Express API on an ephemeral port with a scratch database
 * and points the *unmodified* front-end at it. Nothing is mocked: jsdom runs
 * the real HTML, the real js/api.js issues real HTTP calls, and the assertions
 * look at what actually landed in the DOM.
 *
 * That makes this the test that proves the two halves are integrated — a field
 * renamed on one side and not the other fails here, not in production.
 */
import { readFileSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';
import { tmpdir } from 'node:os';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = join(ROOT, 'server');

if (!existsSync(join(ROOT, 'node_modules/jsdom'))) {
  console.error('jsdom is not installed — run `npm install` first.');
  process.exit(1);
}
if (!existsSync(join(SERVER, 'node_modules/express'))) {
  console.error('the API dependencies are not installed — run `npm install` inside server/.');
  process.exit(1);
}

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

/* ---------------------------------------------------------------- harness */

let passed = 0;
const failures = [];

const check = (label, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
  else failures.push(`${label}\n      expected: ${JSON.stringify(expected)}\n      actual:   ${JSON.stringify(actual)}`);
};
const ok = (label, cond) => check(label, !!cond, true);
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const report = (name) => {
  const before = report._b ?? 0;
  const n = failures.length - before;
  report._b = failures.length;
  console.log(`${n === 0 ? '✓' : '✖'} ${name}${n ? `  (${n} failed)` : ''}`);
  return failures.length;
};

/* ------------------------------------------------------------------ server */

const dbDir = join(tmpdir(), `linkvault-e2e-${process.pid}`);
mkdirSync(dbDir, { recursive: true });
const dbFile = join(dbDir, 'e2e.sqlite');

process.env.DB_FILE = dbFile;
process.env.SERVE_FRONTEND = 'false';
process.env.LOG_LEVEL = 'warn';     // keep the test output readable
process.env.AUTH_REQUIRED = 'false';

const { createApp } = await import(pathToFileURL(join(SERVER, 'src/app.js')).href);
const instance = createApp({ dbFile, serveFrontend: false, seed: true });

const server = instance.app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const baseUrl = `http://127.0.0.1:${server.address().port}`;
const apiBase = `${baseUrl}/api`;

/** A real account, created through the real endpoint, used as the session. */
const auth = await fetch(`${apiBase}/Auth/register`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    firstName: 'E2E', lastName: 'Runner', email: 'e2e@linkvault.test', password: 'Str0ng!Pass',
  }),
}).then((r) => r.json());

/* ------------------------------------------------------------------- pages */

const MODULES = ['js/i18n.js', 'js/mock.js', 'js/api.js', 'js/ui.js'];

/**
 * Load a page with jsdom and let it talk to the live API.
 * jsdom has no fetch of its own, so we bridge it to Node's.
 */
async function openPage(page, { lang = 'en', token = auth.token, query = '' } = {}) {
  const file = page.split('?')[0];
  const qs = query || (page.includes('?') ? page.slice(page.indexOf('?')) : '');
  const url = `${baseUrl}/${file}${qs}`;

  const navigations = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => {
    const msg = String(e && e.message);
    if (/Not implemented: navigation/i.test(msg)) { navigations.push(msg); return; }
    failures.push(`jsdom error on ${page}: ${msg}`);
  });

  const dom = new JSDOM(read(file), { url, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const { window } = dom;

  // Real backend, real token — the demo backend stays switched off.
  window.localStorage.setItem('lv_lang', lang);
  window.localStorage.setItem('lv_theme', 'light');
  window.localStorage.removeItem('lv_mock');
  window.localStorage.removeItem('lv_mock_db');
  window.localStorage.setItem('lv_api_base', apiBase);
  if (token) window.localStorage.setItem('lv_token', token);

  window.bootstrap = {
    Modal: class {
      constructor(el) { this.el = el; }
      show() { this.el.classList.add('show'); this.el.style.display = 'block'; }
      hide() { this.el.classList.remove('show'); this.el.style.display = 'none'; }
    },
  };

  /** Bridge jsdom → Node fetch, resolving relative URLs against the page. */
  window.fetch = (input, init = {}) => {
    const target = new URL(String(input), url).toString();
    const headers = { ...(init.headers || {}) };
    if (init.body !== undefined && headers['Content-Type'] === undefined) {
      headers['Content-Type'] = 'application/json';
    }
    return fetch(target, { ...init, headers })
      .then(async (res) => ({
        ok: res.ok,
        status: res.status,
        url: res.url,
        headers: { get: (k) => res.headers.get(k) },
        text: async () => res.text(),
        json: async () => res.json(),
      }));
  };

  window.__navigations = navigations;

  for (const rel of MODULES) window.eval(read(rel));
  for (const rel of [ `js/pages/${file.replace('.html', '.js')}` ]) {
    if (existsSync(join(ROOT, rel))) window.eval(read(rel));
  }

  // Let the page boot and its first requests settle.
  await settle();
  return { dom, window, doc: window.document, navigations };
}

const settle = (ms = 260) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------- tests */

console.log('\nEnd-to-end: real pages → real API\n');

/* ---- 1. Sign in through the real endpoint and land on a data page ------- */
{
  const { window, doc } = await openPage('login.html', { token: null });

  check('login page resolved the live API', window.apiBase(), apiBase);
  ok('no demo backend is active', window.Mock && !window.Mock.enabled());

  doc.querySelector('#li_email').value = 'e2e@linkvault.test';
  doc.querySelector('#li_pass').value = 'Str0ng!Pass';
  doc.querySelector('#formLogin').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await settle(400);

  const stored = window.localStorage.getItem('lv_token');
  ok('a real JWT came back from POST /Auth/login', stored && stored.split('.').length === 3);
  check('the decoded identity matches', window.Auth.user.email, 'e2e@linkvault.test');
  report('login.html → POST /Auth/login against the live API');
}

/* ---- 2. Categories page lists server data with live counts -------------- */
{
  const { doc } = await openPage('categories.html');
  const rows = [...doc.querySelectorAll('#tbl tbody tr')];
  check('four seeded categories are rendered', rows.length, 4);

  const names = rows.map((r) => text(r.querySelector('td')));
  check('names come from the API, alphabetically', names, ['Design', 'Development', 'Personal', 'Reading']);

  check('the header count badge matches', text(doc.querySelector('#cnt')), '4');

  const development = rows.find((r) => text(r).includes('Development'));
  ok('bookmark + note counts are shown', /3/.test(text(development)) && /1/.test(text(development)));
  report('categories.html → GET /Categories (counts included)');
}

/* ---- 3. Creating a category through the DOM writes to the database ------ */
{
  const { window, doc } = await openPage('categories.html');

  doc.querySelector('[data-action="create"]').click();
  await settle(60);
  doc.querySelector('#f_name').value = 'End-to-end';
  doc.querySelector('#f_desc').value = 'created by the e2e run';
  doc.querySelector('#catForm').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await settle(400);

  const rows = [...doc.querySelectorAll('#tbl tbody tr')];
  check('the new category is in the table', rows.length, 5);
  ok('it carries the description we typed', text(rows.find((r) => text(r).includes('End-to-end'))).includes('created by the e2e run'));

  const persisted = await fetch(`${apiBase}/Categories`).then((r) => r.json());
  ok('it really is in the database', persisted.some((c) => c.name === 'End-to-end'));

  // The brief: a duplicate name is refused with "already exists".
  doc.querySelector('[data-action="create"]').click();
  await settle(60);
  doc.querySelector('#f_name').value = 'end-to-END';
  doc.querySelector('#catForm').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await settle(400);

  const banner = doc.querySelector('#m_banner');
  ok('the duplicate is reported in the form banner', /already exists/i.test(text(banner)));
  check('nothing was inserted', (await fetch(`${apiBase}/Categories`).then((r) => r.json())).length, 5);

  // …and deleting a non-empty category is refused with the reason.
  const development = (await fetch(`${apiBase}/Categories`).then((r) => r.json()))
    .find((c) => c.name === 'Development');
  const refusal = await fetch(`${apiBase}/Categories/${development.id}`, { method: 'DELETE' });
  check('the API refuses to delete a non-empty category', refusal.status, 409);
  const problem = await refusal.json();
  ok('and explains why', /cannot be deleted/i.test(problem.message) && /Move or delete them first/i.test(problem.message));

  // Clean up so later assertions see the seed state.
  const e2e = (await fetch(`${apiBase}/Categories`).then((r) => r.json())).find((c) => c.name === 'End-to-end');
  await fetch(`${apiBase}/Categories/${e2e.id}`, { method: 'DELETE' });
  report('categories.html → create / duplicate / guarded delete');
}

/* ---- 4. Bookmarks page: server rows, category names, filters, toggles --- */
{
  const { window, doc } = await openPage('bookmarks.html');
  const rows = [...doc.querySelectorAll('#tbl tbody tr')];
  check('five seeded bookmarks are rendered', rows.length, 5);
  ok('the seeded MDN bookmark is listed', text(doc.querySelector('#tbl')).includes('MDN Web Docs'));
  ok('each row shows its category name', text(doc.querySelector('#tbl')).includes('Development'));

  // The category dropdown is populated from /Categories.
  const options = [...doc.querySelectorAll('#fCat option')].map((o) => o.textContent);
  ok('the filter dropdown lists the real categories', options.includes('Development') && options.includes('Design'));

  // Search filter → hits the API's search parameter.
  doc.querySelector('#fQ').value = 'smashing';
  doc.querySelector('#filterForm').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await settle(400);
  check('search narrows to one row', [...doc.querySelectorAll('#tbl tbody tr')].length, 1);
  ok('and it is the right one', text(doc.querySelector('#tbl tbody')).includes('Smashing Magazine'));

  doc.querySelector('[data-action="clear-filters"]').click();
  await settle(400);
  check('clearing the filters restores every row', [...doc.querySelectorAll('#tbl tbody tr')].length, 5);

  // Favourites filter.
  doc.querySelector('#fFav').checked = true;
  doc.querySelector('#filterForm').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await settle(400);
  const favRows = [...doc.querySelectorAll('#tbl tbody tr')];
  ok('the favourites filter returns only favourites', favRows.length >= 1 && favRows.length < 5);

  doc.querySelector('[data-action="clear-filters"]').click();
  await settle(400);

  // A toggle action must round-trip through PATCH and stick.
  const before = (await fetch(`${apiBase}/Bookmarks/2`).then((r) => r.json())).isFavorite;
  const star = doc.querySelector('[data-action="toggle-fav"][data-id="2"]');
  star.click();
  await settle(450);
  const after = await fetch(`${apiBase}/Bookmarks/2`).then((r) => r.json());
  check('clicking the star changed the server state', after.isFavorite, !before);
  ok('and the row re-rendered from the response', text(doc.querySelector('#tbl tbody')).includes('Bootstrap'));
  report('bookmarks.html → list / filters / PATCH toggle');
}

/* ---- 5. Bookmark detail page: category name, note count, annotations ---- */
{
  const target = (await fetch(`${apiBase}/Bookmarks`).then((r) => r.json())).find((b) => b.title === 'MDN Web Docs');
  const { window, doc } = await openPage('bookmark.html', { query: `?id=${target.id}` });

  ok('the title came from the API', text(doc.querySelector('#bmTitle') || doc.body).includes('MDN Web Docs'));
  ok('the URL is rendered as a link', !!doc.querySelector(`a[href="${target.url}"]`));
  ok('the category name is shown', text(doc.body).includes('Development'));
  ok('the annotation count is shown', /1\s/.test(text(doc.body)) || text(doc.body).includes('Notes'));

  const notesBefore = await fetch(`${apiBase}/Bookmarks/${target.id}/notes`).then((r) => r.json());

  // Add an annotation through the form and confirm it reached the server.
  const input = doc.querySelector('#noteContent') || doc.querySelector('textarea');
  if (input) {
    input.value = 'Written by the end-to-end run.';
    const form = doc.querySelector('#noteForm') || input.closest('form');
    form.dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
    await settle(450);
  }
  const notesAfter = await fetch(`${apiBase}/Bookmarks/${target.id}/notes`).then((r) => r.json());
  check('the annotation was saved', notesAfter.length, notesBefore.length + 1);
  ok('with the content we typed', notesAfter.some((n) => n.content === 'Written by the end-to-end run.'));
  ok('and it is on screen', text(doc.body).includes('Written by the end-to-end run.'));

  await fetch(`${apiBase}/Bookmarks/${target.id}/notes/${notesAfter[0].id}`, { method: 'DELETE' });
  report('bookmark.html → detail + annotations through the API');
}

/* ---- 6. Notes page: list, pin toggle, search ---------------------------- */
{
  const { window, doc } = await openPage('notes.html');
  const rows = [...doc.querySelectorAll('#tbl tbody tr')];
  check('three seeded notes are rendered', rows.length, 3);
  ok('the RTL checklist is there', text(doc.querySelector('#tbl')).includes('RTL checklist'));
  ok('its category name is shown', text(doc.querySelector('#tbl')).includes('Design'));

  const pinned = (await fetch(`${apiBase}/Notes`).then((r) => r.json())).find((n) => n.title === 'API contract notes');

  doc.querySelector('[data-action="toggle-pin"][data-id="' + pinned.id + '"]').click();
  await settle(450);
  const afterPin = await fetch(`${apiBase}/Notes/${pinned.id}`).then((r) => r.json());
  check('the pin toggle reached the server', afterPin.isPinned, true);

  const search = doc.querySelector('#fQ') || doc.querySelector('input[type="search"]');
  if (search) {
    search.value = 'backlog';
    const form = doc.querySelector('#filterForm') || search.closest('form');
    form.dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
    await settle(400);
    check('search narrows the notes', [...doc.querySelectorAll('#tbl tbody tr')].length, 1);
    ok('to the right note', text(doc.querySelector('#tbl tbody')).includes('Ideas backlog'));
  }
  report('notes.html → list / PATCH pin / search');
}

/* ---- 7. Errors from the API surface in the UI, localised ---------------- */
{
  const { window, doc } = await openPage('categories.html');

  // Point the session at a token the server will reject, then force a request.
  doc.querySelector('[data-action="create"]').click();
  await settle(60);
  doc.querySelector('#f_name').value = 'Too long'.padEnd(400, 'x');
  doc.querySelector('#catForm').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await settle(400);

  const banner = doc.querySelector('#m_banner');
  ok('a server-side validation error is shown to the user', text(banner).length > 0);
  ok('the message is the API’s own, not a stack trace', /exceed|too long|characters/i.test(text(banner)));
  ok('no internals leaked into the UI', !/SELECT|sqlite|at Object\./i.test(text(banner)));
  report('server errors surface cleanly in the UI');
}

/* ---- 8. Arabic / RTL against the real API ------------------------------- */
{
  const { doc } = await openPage('categories.html', { lang: 'ar' });
  check('document direction is rtl', doc.documentElement.getAttribute('dir'), 'rtl');
  check('document language is ar', doc.documentElement.getAttribute('lang'), 'ar');
  check('the same server rows are rendered in Arabic mode', doc.querySelectorAll('#tbl tbody tr').length, 4);
  ok('the page title is Arabic', /التصنيفات/.test(doc.title));
  report('categories.html → Arabic + RTL with live data');
}

/* ------------------------------------------------------------------ teardown */

server.close();
instance.close();
rmSync(dbDir, { recursive: true, force: true });

console.log(`\n${failures.length === 0 ? '✓' : '✖'} ${passed} end-to-end assertion(s) passed, ${failures.length} failed\n`);
if (failures.length) {
  failures.forEach((f) => console.error('  ✖ ' + f));
  process.exit(1);
}
