/**
 * mock.js — in-browser demo backend for LinkVault.
 *
 * Enabled with `localStorage.lv_mock = '1'` (or the “Continue in demo mode”
 * button on the sign-in page). While enabled, `apiFetch()` short-circuits into
 * `Mock.handle()` and every read/write is served from `localStorage`, so the
 * whole interface — lists, filters, modals, toasts, both languages — can be
 * exercised with no server at all.
 *
 * It mirrors the real contract closely enough to be useful:
 *   • returns the same shapes (arrays / objects / 204)
 *   • rejects with `Error` + `.fieldErrors` exactly like api.js does
 *   • refuses to delete a category that still holds bookmarks or notes
 *
 * Data lives under `lv_mock_db`. Call `Mock.reset()` to reseed.
 */
(function (global) {
  'use strict';

  var FLAG = 'lv_mock';
  var DB_KEY = 'lv_mock_db';
  var TOKEN_KEY = 'lv_mock_token';
  var LATENCY = 180; // ms — keeps spinners honest without feeling slow

  /* --------------------------------------------------------------------- */
  /*  Storage helpers (all wrapped: file:// and private mode can throw)     */
  /* --------------------------------------------------------------------- */

  function lsGet(k) { try { return global.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { global.localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function lsDel(k) { try { global.localStorage.removeItem(k); } catch (e) { /* ignore */ } }

  function enabled() { return lsGet(FLAG) === '1'; }
  function enable() { lsSet(FLAG, '1'); }
  function disable() { lsDel(FLAG); lsDel(DB_KEY); lsDel(TOKEN_KEY); }

  /* --------------------------------------------------------------------- */
  /*  Seed data                                                             */
  /* --------------------------------------------------------------------- */

  function seed() {
    var now = Date.now();
    var day = 86400000;
    return {
      seq: 100,
      categories: [
        { id: 1, name: 'Development', description: 'Frameworks, tooling and references', createdAt: new Date(now - 40 * day).toISOString() },
        { id: 2, name: 'Design', description: 'Typography, colour systems, UI kits', createdAt: new Date(now - 25 * day).toISOString() },
        { id: 3, name: 'Reading', description: 'Long-form articles worth keeping', createdAt: new Date(now - 9 * day).toISOString() }
      ],
      bookmarks: [
        { id: 11, url: 'https://developer.mozilla.org/', title: 'MDN Web Docs', categoryId: 1, isFavorite: true, isArchived: false, createdAt: new Date(now - 30 * day).toISOString() },
        { id: 12, url: 'https://getbootstrap.com/docs/5.3/', title: 'Bootstrap 5.3 documentation', categoryId: 1, isFavorite: false, isArchived: false, createdAt: new Date(now - 21 * day).toISOString() },
        { id: 13, url: 'https://rtlcss.com/', title: 'RTLCSS — flip stylesheets for RTL', categoryId: 2, isFavorite: false, isArchived: false, createdAt: new Date(now - 12 * day).toISOString() },
        { id: 14, url: 'https://www.smashingmagazine.com/', title: 'Smashing Magazine', categoryId: 3, isFavorite: false, isArchived: true, createdAt: new Date(now - 6 * day).toISOString() }
      ],
      notes: [
        { id: 21, title: 'RTL checklist', content: 'Swap margins for logical properties, mirror icons that imply direction, and load an Arabic webfont with real weights.', categoryId: 2, isPinned: true, createdAt: new Date(now - 8 * day).toISOString() },
        { id: 22, title: 'API notes', content: 'PATCH /Bookmarks/{id}/favorite toggles without a body. DELETE on a non-empty category returns a validation problem.', categoryId: 1, isPinned: false, createdAt: new Date(now - 3 * day).toISOString() }
      ],
      bookmarkNotes: {
        11: [{ id: 31, content: 'Search is scoped per technology — use the filter in the header.', createdAt: new Date(now - 5 * day).toISOString() }]
      }
    };
  }

  function db() {
    var raw = lsGet(DB_KEY);
    if (!raw) { var s = seed(); lsSet(DB_KEY, JSON.stringify(s)); return s; }
    try { return JSON.parse(raw); } catch (e) { var f = seed(); lsSet(DB_KEY, JSON.stringify(f)); return f; }
  }

  function save(d) { lsSet(DB_KEY, JSON.stringify(d)); }
  function nextId(d) { d.seq = (d.seq || 100) + 1; return d.seq; }

  function reset() { var s = seed(); save(s); return s; }

  /* --------------------------------------------------------------------- */
  /*  Fake JWT (so Auth.user can render the navbar chip)                    */
  /* --------------------------------------------------------------------- */

  function b64url(obj) {
    return global.btoa(unescape(encodeURIComponent(JSON.stringify(obj))))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fakeToken(email, name) {
    var header = b64url({ alg: 'HS256', typ: 'JWT' });
    var payload = b64url({
      'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress': email,
      'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name': name,
      sub: '1',
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7
    });
    return header + '.' + payload + '.' + b64url({ demo: true });
  }

  /** Install the demo session into the real token slot. */
  function signIn() {
    var email = global.t ? global.t('demo.userEmail') : 'demo@linkvault.app';
    var name = global.t ? global.t('demo.userName') : 'Demo User';
    var tok = fakeToken(email, name);
    lsSet(TOKEN_KEY, tok);
    if (global.Auth) global.Auth.token = tok;
    return tok;
  }

  function signOut() {
    lsDel(TOKEN_KEY);
    if (global.Auth) global.Auth.clear();
  }

  /* --------------------------------------------------------------------- */
  /*  Error factory — same shape as api.js                                  */
  /* --------------------------------------------------------------------- */

  function fail(message, fieldErrors, status) {
    var e = new Error(message);
    e.fieldErrors = fieldErrors || {};
    e.status = status || 400;
    return e;
  }

  function delay(value, ms) {
    return new Promise(function (resolve, reject) {
      global.setTimeout(function () {
        if (value instanceof Error) reject(value);
        else resolve(value);
      }, ms == null ? LATENCY : ms);
    });
  }

  /* --------------------------------------------------------------------- */
  /*  Enrichment (the real API returns *Name alongside *Id)                 */
  /* --------------------------------------------------------------------- */

  function withCounts(d, c) {
    return Object.assign({}, c, {
      bookmarkCount: d.bookmarks.filter(function (b) { return b.categoryId === c.id; }).length,
      noteCount: d.notes.filter(function (n) { return n.categoryId === c.id; }).length
    });
  }

  function catName(d, id) {
    var c = d.categories.filter(function (x) { return x.id === id; })[0];
    return c ? c.name : null;
  }

  function withCategory(d, row) {
    return Object.assign({}, row, { categoryName: catName(d, row.categoryId) });
  }

  /* --------------------------------------------------------------------- */
  /*  Router                                                                */
  /* --------------------------------------------------------------------- */

  function handle(path, opts) {
    opts = opts || {};
    var method = (opts.method || 'GET').toUpperCase();
    var body = {};
    if (opts.body) { try { body = JSON.parse(opts.body); } catch (e) { body = {}; } }

    var url = path.split('?');
    var route = url[0];
    var params = new URLSearchParams(url[1] || '');
    var parts = route.split('/').filter(Boolean); // e.g. ['Bookmarks','12','notes']

    try {
      return delay(routeRequest(method, parts, params, body));
    } catch (err) {
      return delay(err);
    }
  }

  function routeRequest(method, parts, params, body) {
    var d = db();
    var root = parts[0];
    var id = parts[1] ? parseInt(parts[1], 10) : null;
    var sub = parts[2];
    var subId = parts[3] ? parseInt(parts[3], 10) : null;

    /* ------------------------- Auth ------------------------- */
    if (root === 'Auth') {
      if (method !== 'POST') return fail('Method not allowed.', {}, 405);

      if (!body.email) return fail('Email is required.', { Email: [global.t('auth.err.emailRequired')] });
      if (!body.password) return fail('Password is required.', { Password: [global.t('auth.err.passwordRequired')] });

      signIn();
      return { token: lsGet(TOKEN_KEY) };
    }

    /* ---------------------- Categories ---------------------- */
    if (root === 'Categories') {
      if (method === 'GET' && !id) return d.categories.map(function (c) { return withCounts(d, c); });

      if (method === 'POST') {
        if (!body.name || !String(body.name).trim()) {
          return fail('Name is required.', { Name: [global.t('cat.err.nameRequired')] });
        }
        var name = String(body.name).trim();
        var dup = d.categories.some(function (c) { return c.name.toLowerCase() === name.toLowerCase(); });
        if (dup) {
          return fail('A category with this name already exists.', {
            Name: [global.I18N.lang === 'ar' ? 'يوجد تصنيف بهذا الاسم بالفعل.' : 'A category with this name already exists.']
          }, 409);
        }
        var cat = { id: nextId(d), name: name, description: body.description || '', createdAt: new Date().toISOString() };
        d.categories.push(cat); save(d);
        return withCounts(d, cat);
      }

      var target = d.categories.filter(function (c) { return c.id === id; })[0];
      if (!target) return fail('Category not found.', {}, 404);

      if (method === 'PUT') {
        if (!body.name || !String(body.name).trim()) {
          return fail('Name is required.', { Name: [global.t('cat.err.nameRequired')] });
        }
        target.name = String(body.name).trim();
        target.description = body.description || '';
        save(d);
        return withCounts(d, target);
      }

      if (method === 'DELETE') {
        var bmCount = d.bookmarks.filter(function (b) { return b.categoryId === id; }).length;
        var ntCount = d.notes.filter(function (n) { return n.categoryId === id; }).length;
        if (bmCount || ntCount) {
          var msg = global.I18N.lang === 'ar'
            ? 'لا يمكن حذف تصنيف يحتوي على ' + bmCount + ' رابط و' + ntCount + ' ملاحظة. انقلها أولاً.'
            : 'Cannot delete a category that still holds ' + bmCount + ' bookmark(s) and ' + ntCount + ' note(s). Move them first.';
          return fail(msg, {}, 409);
        }
        d.categories = d.categories.filter(function (c) { return c.id !== id; });
        save(d);
        return null;
      }
    }

    /* ---------------------- Bookmarks ----------------------- */
    if (root === 'Bookmarks') {
      if (method === 'GET' && !id) return filterBookmarks(d, params);
      if (method === 'GET' && id && !sub) {
        var one = d.bookmarks.filter(function (b) { return b.id === id; })[0];
        if (!one) return fail('Bookmark not found.', {}, 404);
        return withCategory(d, one);
      }

      // Only the collection endpoint creates bookmarks — POSTs to a
      // sub-resource (/Bookmarks/{id}/notes) must fall through to below.
      if (method === 'POST' && !id && !sub) {
        var errs = {};
        if (!body.url) errs.Url = [global.t('bm.err.urlRequired')];
        else if (!/^https?:\/\/.+/i.test(body.url)) errs.Url = [global.t('bm.err.urlInvalid')];
        if (!body.title || !String(body.title).trim()) errs.Title = [global.t('bm.err.titleRequired')];
        if (!body.categoryId) errs.CategoryId = [global.t('bm.err.categoryRequired')];
        if (Object.keys(errs).length) return fail(global.t('api.validationFailed'), errs, 422);

        var bm = {
          id: nextId(d),
          url: String(body.url).trim(),
          title: String(body.title).trim(),
          categoryId: Number(body.categoryId),
          isFavorite: !!body.isFavorite,
          isArchived: !!body.isArchived,
          createdAt: new Date().toISOString()
        };
        d.bookmarks.unshift(bm); save(d);
        return withCategory(d, bm);
      }

      var bk = d.bookmarks.filter(function (b) { return b.id === id; })[0];
      if (!bk) return fail('Bookmark not found.', {}, 404);

      /* /Bookmarks/{id}/notes */
      if (sub === 'notes') {
        var list = d.bookmarkNotes[id] || (d.bookmarkNotes[id] = []);
        if (method === 'GET') return list.slice();
        if (method === 'POST') {
          if (!body.content || !String(body.content).trim()) {
            return fail('Content is required.', { Content: [global.t('bmd.err.contentRequired')] }, 422);
          }
          var note = { id: nextId(d), content: String(body.content).trim(), createdAt: new Date().toISOString() };
          list.unshift(note); save(d);
          return note;
        }
        if (method === 'DELETE' && subId) {
          d.bookmarkNotes[id] = list.filter(function (n) { return n.id !== subId; });
          save(d);
          return null;
        }
      }

      if (method === 'PUT') {
        if (!body.title || !String(body.title).trim()) {
          return fail('Title is required.', { Title: [global.t('bm.err.titleRequired')] }, 422);
        }
        if (!body.categoryId) {
          return fail('Category is required.', { CategoryId: [global.t('bm.err.categoryRequired')] }, 422);
        }
        bk.title = String(body.title).trim();      // URL is immutable, as in the real API
        bk.categoryId = Number(body.categoryId);
        if (typeof body.isFavorite === 'boolean') bk.isFavorite = body.isFavorite;
        if (typeof body.isArchived === 'boolean') bk.isArchived = body.isArchived;
        save(d);
        return withCategory(d, bk);
      }

      if (method === 'PATCH' && sub === 'favorite') { bk.isFavorite = !bk.isFavorite; save(d); return withCategory(d, bk); }
      if (method === 'PATCH' && sub === 'archive') { bk.isArchived = !bk.isArchived; save(d); return withCategory(d, bk); }

      if (method === 'DELETE') {
        d.bookmarks = d.bookmarks.filter(function (b) { return b.id !== id; });
        delete d.bookmarkNotes[id];
        save(d);
        return null;
      }
    }

    /* ------------------------- Notes ------------------------ */
    if (root === 'Notes') {
      if (method === 'GET' && !id) return filterNotes(d, params);

      if (method === 'POST' && !id) {
        var nErrs = {};
        if (!body.title || !String(body.title).trim()) nErrs.Title = [global.t('nt.err.titleRequired')];
        if (!body.content || !String(body.content).trim()) nErrs.Content = [global.t('nt.err.contentRequired')];
        if (!body.categoryId) nErrs.CategoryId = [global.t('nt.err.categoryRequired')];
        if (Object.keys(nErrs).length) return fail(global.t('api.validationFailed'), nErrs, 422);

        var nt = {
          id: nextId(d),
          title: String(body.title).trim(),
          content: String(body.content).trim(),
          categoryId: Number(body.categoryId),
          isPinned: !!body.isPinned,
          createdAt: new Date().toISOString()
        };
        d.notes.unshift(nt); save(d);
        return withCategory(d, nt);
      }

      var note2 = d.notes.filter(function (n) { return n.id === id; })[0];
      if (!note2) return fail('Note not found.', {}, 404);

      if (method === 'PUT') {
        var pErrs = {};
        if (!body.title || !String(body.title).trim()) pErrs.Title = [global.t('nt.err.titleRequired')];
        if (!body.content || !String(body.content).trim()) pErrs.Content = [global.t('nt.err.contentRequired')];
        if (!body.categoryId) pErrs.CategoryId = [global.t('nt.err.categoryRequired')];
        if (Object.keys(pErrs).length) return fail(global.t('api.validationFailed'), pErrs, 422);

        note2.title = String(body.title).trim();
        note2.content = String(body.content).trim();
        note2.categoryId = Number(body.categoryId);
        if (typeof body.isPinned === 'boolean') note2.isPinned = body.isPinned;
        save(d);
        return withCategory(d, note2);
      }

      if (method === 'PATCH' && sub === 'pin') { note2.isPinned = !note2.isPinned; save(d); return withCategory(d, note2); }

      if (method === 'DELETE') {
        d.notes = d.notes.filter(function (n) { return n.id !== id; });
        save(d);
        return null;
      }
    }

    return fail('Unknown endpoint: ' + root, {}, 404);
  }

  /* --------------------------------------------------------------------- */
  /*  Query filtering (mirrors ?categoryId=&search=&isFavorite=…)           */
  /* --------------------------------------------------------------------- */

  function filterBookmarks(d, p) {
    var out = d.bookmarks.slice();
    var cat = p.get('categoryId');
    var q = (p.get('search') || '').trim().toLowerCase();
    if (cat) out = out.filter(function (b) { return String(b.categoryId) === String(cat); });
    if (p.get('isFavorite') === 'true') out = out.filter(function (b) { return b.isFavorite; });
    if (p.get('isArchived') === 'true') out = out.filter(function (b) { return b.isArchived; });
    if (q) out = out.filter(function (b) {
      return (b.title || '').toLowerCase().indexOf(q) >= 0 || (b.url || '').toLowerCase().indexOf(q) >= 0;
    });
    return out.map(function (b) { return withCategory(d, b); });
  }

  function filterNotes(d, p) {
    var out = d.notes.slice();
    var cat = p.get('categoryId');
    var q = (p.get('search') || '').trim().toLowerCase();
    if (cat) out = out.filter(function (n) { return String(n.categoryId) === String(cat); });
    if (p.get('isPinned') === 'true') out = out.filter(function (n) { return n.isPinned; });
    if (q) out = out.filter(function (n) {
      return (n.title || '').toLowerCase().indexOf(q) >= 0 || (n.content || '').toLowerCase().indexOf(q) >= 0;
    });
    return out.map(function (n) { return withCategory(d, n); });
  }

  /* --------------------------------------------------------------------- */

  global.Mock = {
    enabled: enabled,
    enable: enable,
    disable: disable,
    reset: reset,
    signIn: signIn,
    signOut: signOut,
    handle: handle,
    data: db
  };
})(typeof window !== 'undefined' ? window : this);
