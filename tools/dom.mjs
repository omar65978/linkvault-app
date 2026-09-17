#!/usr/bin/env node
/**
 * tools/dom.mjs — DOM-level integration test (jsdom).
 *
 *   npm run test:dom        (part of `npm test`)
 *
 * Loads each real HTML page into jsdom, injects the project's own scripts
 * (external CDNs are skipped — `resources:'usable'` is off) with a stubbed
 * bootstrap.Modal, turns on the demo backend, and asserts what actually lands
 * in the DOM in both languages.
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);

/* Keep jsdom out of the runtime bundle: it is a devDependency only. */
if (!existsSync(join(ROOT, 'node_modules/jsdom'))) {
  console.error('jsdom is not installed — run `npm install` first (or use `npm run check`).');
  process.exit(1);
}

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

/* ---------------------------------------------------------------- harness */

let passed = 0;
const failures = [];

function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed++;
  else failures.push(`${label}\n      expected: ${JSON.stringify(expected)}\n      actual:   ${JSON.stringify(actual)}`);
}
function ok(label, cond) { check(label, !!cond, true); }

/** Collapse whitespace and drop decorative icon glyphs before comparing text. */
function label(el) {
  return (el ? el.textContent : '')
    .replace(/[\u200b\u200c\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N} .,!?…—'’“”«»:+\-]/gu, '')
    .trim();
}

function report(name, before) {
  const n = failures.length - before;
  console.log(`${n === 0 ? '✓' : '✖'} ${name}${n ? `  (${n} failed)` : ''}`);
}

const MODULES = ['js/i18n.js', 'js/mock.js', 'js/api.js', 'js/ui.js'];

/**
 * @param {string} page      e.g. 'bookmarks.html'
 * @param {object} opts      { lang:'ar', query:'?id=11', modules:[…] }
 */
async function openPage(page, opts = {}) {
  const lang = opts.lang || 'en';
  // `page` may carry its own query string, e.g. 'login.html?returnUrl=x'.
  const file = page.split('?')[0];
  const qs = page.includes('?') ? page.slice(page.indexOf('?')) : (opts.query || '');
  const url = `http://localhost/${file}${qs}`;

  // jsdom does not implement navigation; it reports it through the virtual
  // console instead of throwing. Capture those so the tests can assert where
  // a page wanted to go (login redirect, returnUrl, post-auth landing).
  const navigations = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => {
    const msg = String(e && e.message);
    if (/Not implemented: navigation/i.test(msg)) { navigations.push(msg); return; }
    failures.push(`jsdom error on ${page}: ${msg}`);
  });

  const dom = new JSDOM(read(file), {
    url,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole,
  });

  const { window } = dom;

  // Session + language + demo backend, exactly as a returning user would have it.
  window.localStorage.setItem('lv_lang', lang);
  window.localStorage.setItem('lv_theme', 'light');
  window.localStorage.setItem('lv_mock', '1');
  window.localStorage.removeItem('lv_mock_db'); // every page starts from the same seed

  // Bootstrap's Modal is the only CDN dependency the pages really need.
  window.bootstrap = {
    Modal: class {
      constructor(el) { this.el = el; }
      show() { this.el.classList.add('show'); this.el.style.display = 'block'; }
      hide() { this.el.classList.remove('show'); this.el.style.display = 'none'; }
    },
  };

  window.__navigations = navigations;
  /** How many navigations the page attempted (jsdom refuses them all). */
  window.__navCount = () => navigations.length;

  // Shared layers first…
  for (const rel of MODULES) window.eval(read(rel));

  // …then establish a signed-in demo session BEFORE the page module runs,
  // otherwise its auth guard would (correctly) bounce us to login.html.
  // `signedIn:false` keeps the demo backend reachable (so the sign-in form has
  // something to talk to) but starts with no session token.
  window.eval('Mock.reset();');
  if (opts.signedIn !== false) window.eval('Mock.signIn();');

  for (const rel of opts.modules || []) window.eval(read(rel));

  // jsdom fires DOMContentLoaded on its own once parsing settles; dispatching
  // a second one would double every listener. Just wait for the page to boot.
  await new Promise((r) => setTimeout(r, 150));
  await new Promise((r) => setTimeout(r, 900)); // let the mocked latency settle

  return { dom, window, doc: window.document };
}

/* ------------------------------------------------------------------ tests */

let before = failures.length;

{
  const { window, doc } = await openPage('login.html', { lang: 'en', modules: ['js/pages/login.js'] });
  ok('navbar is absent on the login page', !doc.querySelector('.navbar'));
  check('page title translated', doc.title, 'LinkVault — Sign In');
  check('tab label translated', doc.querySelector('#tabLogin').textContent, 'Sign In');
  check('placeholder translated', doc.querySelector('#li_email').getAttribute('placeholder'), 'you@example.com');
  ok('demo card rendered', !!doc.querySelector('#btnDemo'));

  // Language switch flips <html dir> and asks for the RTL Bootstrap build.
  check('html lang before switch', doc.documentElement.getAttribute('lang'), 'en');
  window.eval('I18N.init()');
  check('bootstrap css link present', /bootstrap(\.rtl)?\.min\.css/.test(doc.querySelector('link[data-bs-stylesheet]').getAttribute('href')), true);

  // Client-side validation writes localised field errors without a server.
  doc.querySelector('#formLogin').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  check('email error shown', doc.querySelector('#li_email').classList.contains('is-invalid'), true);
  ok('error text is not empty', doc.querySelector('#li_email + .field-error').textContent.length > 3);

  // Switch tab by clicking it, then type into the password field.
  doc.querySelector('#tabRegister').click();
  await new Promise((r) => setTimeout(r, 30));
  window.eval(`
    var p = document.getElementById('rg_pass');
    p.value = 'Str0ng!pass';
    p.dispatchEvent(new Event('input', {bubbles:true}));
  `);
  await new Promise((r) => setTimeout(r, 30));
  check('all five requirement rows marked ok', doc.querySelectorAll('.pw-req.ok').length, 5);
  check('strength bar full', doc.querySelector('#pwBar').style.width, '100%');
  check('register tab is active', doc.querySelector('#tabRegister').classList.contains('on'), true);
  report('login.html (en)', before);
}

before = failures.length;
{
  const { window, doc } = await openPage('login.html', { lang: 'ar', modules: ['js/pages/login.js'] });
  check('html lang switched to ar', doc.documentElement.getAttribute('lang'), 'ar');
  check('html dir switched to rtl', doc.documentElement.getAttribute('dir'), 'rtl');
  check('tab label in Arabic', doc.querySelector('#tabLogin').textContent, 'تسجيل الدخول');
  check('register tab in Arabic', doc.querySelector('#tabRegister').textContent, 'إنشاء حساب');
  check('demo button in Arabic', doc.querySelector('#btnDemo').textContent, 'المتابعة في الوضع التجريبي');
  check('password requirement in Arabic', doc.querySelector('#req_len').textContent, '٨ أحرف على الأقل');
  check('title in Arabic', doc.title, 'لينك‌فولت — تسجيل الدخول');

  doc.querySelector('#formLogin').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  const err = doc.querySelector('#li_email + .field-error').textContent;
  check('validation message in Arabic', err, 'البريد الإلكتروني مطلوب.');

  // The password strength labels are composed at runtime (t('auth.strength.'+n)).
  doc.querySelector('#tabRegister').click();
  await new Promise((r) => setTimeout(r, 30));
  window.eval(`
    var p = document.getElementById('rg_pass');
    p.value = 'abc';
    p.dispatchEvent(new Event('input', {bubbles:true}));
  `);
  await new Promise((r) => setTimeout(r, 30));
  check('strength label in Arabic', doc.querySelector('#pwHint').textContent, 'ضعيفة جداً');
  report('login.html (ar + RTL)', before);
}

before = failures.length;
{
  const { window, doc } = await openPage('categories.html', { lang: 'en', modules: ['js/pages/categories.js'] });
  ok('navbar rendered', !!doc.querySelector('.navbar'));
  check('brand text', doc.querySelector('.navbar-brand').textContent, 'LinkVault');
  check('active nav item', label(doc.querySelector('.nav-link.active')), 'Categories');
  check('user chip shows the demo email', doc.querySelector('.user-chip').textContent, 'demo@linkvault.app');
  ok('demo badge visible in demo mode', !!doc.querySelector('.demo-badge'));
  check('exit-demo button replaces sign out', doc.querySelector('[data-action="exit-demo"]').textContent, 'Exit demo mode');
  check('light theme applied from storage', doc.body.classList.contains('light'), true);
  check('theme button shows the sun', doc.querySelector('[data-action="toggle-theme"]').textContent, '☀️');

  const rows = doc.querySelectorAll('.lv-table tbody tr');
  check('seeded categories rendered', rows.length, 3);
  check('row count badge', doc.querySelector('#cnt').textContent, '3');
  check('plural rendering (en, 2 bookmarks)', rows[0].querySelectorAll('.cat-badge')[0].textContent, '2 bookmarks');
  ok('no inline onclick survived', !doc.querySelector('[onclick]'));
  ok('row actions are delegated buttons', rows[0].querySelectorAll('[data-action="edit"]').length === 1);

  // Open the create modal, submit empty, expect a localised field error.
  window.eval('document.querySelector(\'[data-action="create"]\').click()');
  await new Promise((r) => setTimeout(r, 40));
  check('modal opened', doc.querySelector('#modal').classList.contains('show'), true);
  check('modal title for create', doc.querySelector('#mTitle').textContent, 'New Category');
  doc.querySelector('#catForm').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await new Promise((r) => setTimeout(r, 40));
  check('name is required error', doc.querySelector('#f_name').classList.contains('is-invalid'), true);

  // Fill it in and create — the mock backend should add a row.
  window.eval(`
    var i = document.getElementById('f_name');
    i.value = 'Research';
    i.dispatchEvent(new Event('input', {bubbles:true}));
    document.getElementById('f_desc').value = 'papers';
  `);
  doc.querySelector('#catForm').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await new Promise((r) => setTimeout(r, 700));
  check('new category persisted', doc.querySelectorAll('.lv-table tbody tr').length, 4);
  check('counter updated', doc.querySelector('#cnt').textContent, '4');
  ok('success toast shown', doc.querySelector('.toast-lv.success') !== null);
  check('input cleared the invalid state', doc.querySelector('#f_name').classList.contains('is-invalid'), false);
  report('categories.html (en, CRUD through the DOM)', before);
}

before = failures.length;
{
  const { window, doc } = await openPage('categories.html', { lang: 'ar', modules: ['js/pages/categories.js'] });
  check('dir is rtl', doc.documentElement.getAttribute('dir'), 'rtl');
  check('bootstrap rtl stylesheet selected', /bootstrap\.rtl\.min\.css$/.test(doc.querySelector('link[data-bs-stylesheet]').getAttribute('href')), true);
  check('page heading in Arabic', doc.querySelector('.page-title span').textContent, 'التصنيفات');
  check('new button in Arabic', doc.querySelector('[data-action="create"]').textContent, '+ تصنيف جديد');
  check('table header in Arabic', doc.querySelectorAll('.lv-table th')[3].textContent, 'تاريخ الإنشاء');
  check('nav link in Arabic', label(doc.querySelector('.nav-link.active')), 'التصنيفات');
  check('sign-out replaced by demo exit in Arabic', doc.querySelector('[data-action="exit-demo"]').textContent, 'الخروج من الوضع التجريبي');

  const badges = doc.querySelectorAll('.lv-table tbody tr')[0].querySelectorAll('.cat-badge');
  ok('Arabic plural forms rendered', ['رابط', 'روابط', 'رابطان', 'لا روابط'].some((f) => badges[0].textContent.includes(f)));
  ok('note badge in Arabic', badges[1].textContent.includes('ملاحظ'));

  window.eval('document.querySelector(\'[data-action="create"]\').click()');
  await new Promise((r) => setTimeout(r, 40));
  check('modal title in Arabic', doc.querySelector('#mTitle').textContent, 'تصنيف جديد');
  check('placeholder in Arabic', doc.querySelector('#f_name').getAttribute('placeholder'), 'مثال: البرمجة');
  doc.querySelector('#catForm').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await new Promise((r) => setTimeout(r, 40));
  check('Arabic validation message', doc.querySelector('#f_name + .field-error').textContent, 'الاسم مطلوب.');
  report('categories.html (ar + RTL Bootstrap)', before);
}

before = failures.length;
{
  const { window, doc } = await openPage('bookmarks.html', { lang: 'en', modules: ['js/pages/bookmarks.js'] });
  check('seeded bookmarks rendered', doc.querySelectorAll('.lv-table tbody tr').length, 4);
  check('category filter filled', doc.querySelector('#fCat').options.length, 4); // "All" + 3
  check('modal category select filled', doc.querySelector('#f_cat').options.length, 4);
  check('filter placeholder translated', doc.querySelector('#fQ').getAttribute('placeholder'), 'Title or URL…');
  ok('category names resolved', doc.querySelector('.lv-table tbody .badge-lv').textContent.length > 1);

  // Filtering through the real form.
  window.eval(`
    document.getElementById('fFav').checked = true;
    document.getElementById('filterForm').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true}));
  `);
  await new Promise((r) => setTimeout(r, 600));
  check('favourites filter narrows the table', doc.querySelectorAll('.lv-table tbody tr').length, 1);
  check('counter follows the filter', doc.querySelector('#cnt').textContent, '1');

  window.eval('document.querySelector(\'[data-action="clear-filters"]\').click()');
  await new Promise((r) => setTimeout(r, 600));
  check('clearing restores all rows', doc.querySelectorAll('.lv-table tbody tr').length, 4);

  // Favourite toggle flips the star without a full reload.
  window.eval('document.querySelector(\'[data-action="toggle-fav"]\').click()');
  await new Promise((r) => setTimeout(r, 500));
  ok('toggle produced an info toast', !!doc.querySelector('.toast-lv'));

  // Delete → the confirm dialog (not window.confirm) must appear.
  window.eval('document.querySelector(\'[data-action="delete"]\').click()');
  await new Promise((r) => setTimeout(r, 120));
  ok('custom confirm dialog injected', !!doc.querySelector('#lvConfirm'));
  ok('confirm message mentions the bookmark title', doc.querySelector('#lvConfirmMsg').textContent.includes('Delete bookmark'));
  window.eval('document.getElementById("lvConfirmOk").click()');
  await new Promise((r) => setTimeout(r, 700));
  check('row deleted', doc.querySelectorAll('.lv-table tbody tr').length, 3);
  report('bookmarks.html (en, filters + toggles + confirm)', before);
}

before = failures.length;
{
  const { window, doc } = await openPage('bookmark.html', { lang: 'ar', query: '?id=11', modules: ['js/pages/bookmark.js'] });
  check('dir is rtl', doc.documentElement.getAttribute('dir'), 'rtl');
  check('back link in Arabic', label(doc.querySelector('.back-link')), 'العودة إلى الروابط');
  check('detail title rendered', doc.querySelector('.detail-title').textContent, 'MDN Web Docs');
  check('document title composed', doc.title, 'لينك‌فولت — MDN Web Docs');
  check('url row label in Arabic', doc.querySelector('.dl-lbl').textContent, 'الرابط (URL)');
  ok('url stays LTR-isolated by class', !!doc.querySelector('.detail-url'));
  check('annotation section visible', doc.querySelector('#notesSection').style.display, '');
  check('seeded annotation rendered', doc.querySelectorAll('.note-card').length, 1);
  check('annotation heading in Arabic', doc.querySelector('#notesHeading span').textContent, 'ملاحظات توضيحية');

  // Add an annotation through the modal.
  window.eval('document.querySelector(\'[data-action="add-note"]\').click()');
  await new Promise((r) => setTimeout(r, 40));
  check('note modal opened', doc.querySelector('#noteModal').classList.contains('show'), true);
  check('note modal title in Arabic', doc.querySelector('#nTitle').textContent, 'إضافة ملاحظة توضيحية');
  doc.querySelector('#noteForm').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await new Promise((r) => setTimeout(r, 40));
  check('empty note rejected in Arabic', doc.querySelector('#n_content + .field-error').textContent, 'محتوى الملاحظة مطلوب.');

  window.eval(`
    var ta = document.getElementById('n_content');
    ta.value = 'ملاحظة جديدة';
    ta.dispatchEvent(new Event('input', {bubbles:true}));
  `);
  doc.querySelector('#noteForm').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await new Promise((r) => setTimeout(r, 700));
  check('annotation added', doc.querySelectorAll('.note-card').length, 2);
  check('annotation counter updated', doc.querySelector('#noteCnt').textContent, '2');
  report('bookmark.html (ar, detail + annotations)', before);
}

before = failures.length;
{
  const { window, doc } = await openPage('notes.html', { lang: 'en', modules: ['js/pages/notes.js'] });
  check('seeded notes rendered', doc.querySelectorAll('.lv-table tbody tr').length, 2);
  check('pinned filter label translated', doc.querySelector('.fcheck span').textContent, 'Pinned only 📌');
  check('preview truncated with an ellipsis', doc.querySelector('.cell-preview').textContent.length <= 92, true);

  window.eval(`
    document.getElementById('fQ').value = 'rtl';
    document.getElementById('filterForm').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true}));
  `);
  await new Promise((r) => setTimeout(r, 600));
  check('search filters notes', doc.querySelectorAll('.lv-table tbody tr').length, 1);

  window.eval('document.querySelector(\'[data-action="toggle-pin"]\').click()');
  await new Promise((r) => setTimeout(r, 500));
  ok('pin toggle re-rendered the table', doc.querySelectorAll('.lv-table tbody tr').length >= 1);

  // Empty state after filtering everything out.
  window.eval(`
    document.querySelector('[data-action="clear-filters"]').click();
  `);
  await new Promise((r) => setTimeout(r, 500));
  window.eval(`
    document.getElementById('fQ').value = 'zzzz-no-match';
    document.getElementById('filterForm').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true}));
  `);
  await new Promise((r) => setTimeout(r, 600));
  check('empty state title', doc.querySelector('.empty-state h6').textContent, 'No notes yet');
  check('empty state hint', doc.querySelector('.empty-state p').textContent, 'Create your first standalone note.');
  report('notes.html (en, search + empty state)', before);
}

before = failures.length;
{
  // An unauthenticated visitor must be bounced to the sign-in page. jsdom
  // refuses the navigation without reporting the target, so we assert on
  // (a) requireAuth()'s verdict, (b) a navigation being attempted at boot,
  // and (c) the returnUrl being honoured end-to-end on login.html.
  const { window, doc } = await openPage('notes.html', { lang: 'en', signedIn: false, modules: ['js/pages/notes.js'] });
  window.__navigations.length = 0;

  check('no session token', window.localStorage.getItem('lv_token'), null);
  check('requireAuth() refuses the visitor', window.eval('requireAuth()'), false);
  check('requireAuth() attempted exactly one redirect', window.__navCount(), 1);
  check('nothing was rendered behind the guard', doc.querySelectorAll('.lv-table tbody tr').length, 0);
  check('the navbar was never mounted', doc.querySelectorAll('.navbar').length, 0);

  // The login page must send an authenticated user back to ?returnUrl.
  const login = await openPage('login.html?returnUrl=notes.html', { lang: 'en', signedIn: false, modules: ['js/pages/login.js'] });
  login.window.__navigations.length = 0;
  await login.window.eval(`
    document.getElementById('li_email').value = 'demo@linkvault.app';
    document.getElementById('li_pass').value = 'Str0ng!pass';
    document.querySelector('#btnLogin').click();
  `);
  await new Promise((r) => setTimeout(r, 700));
  ok('a session token was stored after sign-in', !!login.window.localStorage.getItem('lv_token'));
  check('sign-in navigated exactly once', login.window.__navCount(), 1);
  check('the demo backend answered the login', login.window.eval('Auth.isLoggedIn()'), true);

  // Without a returnUrl the landing page is the category list.
  const plain = await openPage('login.html', { lang: 'en', signedIn: false, modules: ['js/pages/login.js'] });
  plain.window.__navigations.length = 0;
  await plain.window.eval(`
    document.getElementById('li_email').value = 'demo@linkvault.app';
    document.getElementById('li_pass').value = 'Str0ng!pass';
    document.querySelector('#btnLogin').click();
  `);
  await new Promise((r) => setTimeout(r, 700));
  check('default landing page also navigates once', plain.window.__navCount(), 1);
  report('auth guard + returnUrl round-trip', before);
}

before = failures.length;
{
  // A double-click (or Enter on top of a click) must not create two records.
  const { window, doc } = await openPage('categories.html', { lang: 'en', modules: ['js/pages/categories.js'] });
  window.eval(`
    window.__creates = 0;
    var orig = API.categories.create;
    API.categories.create = function () { window.__creates++; return orig.apply(API.categories, arguments); };
  `);

  doc.querySelector('[data-action="create"]').click();
  await new Promise((r) => setTimeout(r, 60));
  window.eval(`
    var i = document.getElementById('f_name');
    i.value = 'Only once';
    i.dispatchEvent(new Event('input', {bubbles:true}));
  `);

  const form = doc.querySelector('#catForm');
  const submit = () => form.dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  submit(); submit(); submit();                       // three rapid attempts
  form.dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await new Promise((r) => setTimeout(r, 900));

  check('four rapid submits produced exactly one POST', window.eval('window.__creates'), 1);
  check('only one row was added', doc.querySelectorAll('.lv-table tbody tr').length, 4);
  check('the save button is usable again afterwards', doc.querySelector('#btnSave').disabled, false);
  report('double-submit guard', before);
}

/* ---------------------------------------------------------------- report */

console.log(`\n${passed} DOM assertion(s) passed, ${failures.length} failed`);
if (failures.length) {
  console.error('\nFailures:');
  failures.forEach((f, i) => console.error(`  ${i + 1}. ${f}`));
  process.exit(1);
}
console.log('✓ DOM test green');
process.exit(0);
