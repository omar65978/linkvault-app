/**
 * ui.js — shared presentation layer for LinkVault.
 *
 * Everything that used to be duplicated (or inlined) across the six pages now
 * lives here: navbar, theme, toasts, confirm dialog, modal/form plumbing,
 * table & empty-state rendering, and a tiny query helper.
 *
 * Requires: js/i18n.js (loaded before this file).
 */
(function (global) {
  'use strict';

  var doc = global.document;

  /* ===================================================================== */
  /*  Small helpers                                                         */
  /* ===================================================================== */

  /** Escape a value for use in HTML text or attributes. */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /** `$('#id')` / `$$('#id .row')` — the only selectors the pages need. */
  function $(sel, root) { return (root || doc).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); }
  function byId(id) { return doc.getElementById(id); }

  /** Format a date through the active locale. */
  function fmtDate(iso) { return global.I18N.fmtDate(iso); }

  /* ===================================================================== */
  /*  Theme                                                                 */
  /* ===================================================================== */

  var THEME_KEY = 'lv_theme';

  function isLight() {
    try { return global.localStorage.getItem(THEME_KEY) === 'light'; } catch (e) { return false; }
  }

  function paintThemeButtons() {
    var light = doc.body.classList.contains('light');
    /* The language switch shares .btn-theme for its pill styling, but its label
       is "عربي" / "EN" from the dictionary. Selecting every .btn-theme painted
       a moon over it, so the nav showed two identical moon buttons and the
       language switch lost its label. Skip it here. */
    $$('.btn-theme:not(.btn-lang)').forEach(function (b) {
      b.textContent = light ? '☀️' : '🌙';
      b.setAttribute('aria-pressed', light ? 'true' : 'false');
    });
  }

  function applyTheme() {
    if (isLight()) doc.body.classList.add('light');
    paintThemeButtons();
  }

  function toggleTheme() {
    var light = doc.body.classList.toggle('light');
    try { global.localStorage.setItem(THEME_KEY, light ? 'light' : 'dark'); } catch (e) { /* ignore */ }
    paintThemeButtons();
  }

  /* ===================================================================== */
  /*  Language                                                              */
  /* ===================================================================== */

  function setLang(lang) { global.I18N.setLang(lang); }
  function toggleLang() { global.I18N.toggleLang(); }

  /* ===================================================================== */
  /*  Toasts                                                                */
  /* ===================================================================== */

  function toastWrap() {
    var w = byId('lvToasts');
    if (!w) {
      w = doc.createElement('div');
      w.id = 'lvToasts';
      w.className = 'toast-wrap';
      w.setAttribute('role', 'status');
      w.setAttribute('aria-live', 'polite');
      doc.body.appendChild(w);
    }
    return w;
  }

  var TOAST_ICONS = { success: '✓', error: '✕', warning: '⚠', info: 'ℹ' };

  function showToast(msg, type, dur) {
    type = type || 'success';
    dur = dur || 3500;
    var el = doc.createElement('div');
    el.className = 'toast-lv ' + type;
    el.textContent = (TOAST_ICONS[type] || '') + '  ' + msg;
    toastWrap().appendChild(el);
    global.setTimeout(function () {
      // CSS owns the animation (including its RTL mirror) — just flag the exit.
      el.classList.add('is-out');
      global.setTimeout(function () { el.remove(); }, 300);
    }, dur);
  }

  /* ===================================================================== */
  /*  Navbar                                                                */
  /* ===================================================================== */

  var NAV_LINKS = [
    { href: 'categories.html', key: 'nav.categories', icon: '⊞' },
    { href: 'bookmarks.html', key: 'nav.bookmarks', icon: '⊕' },
    { href: 'notes.html', key: 'nav.notes', icon: '◈' }
  ];

  /**
   * @param {string} active  filename of the current page
   * @param {object} opts    { user: {email,name}, demo: bool }
   */
  function renderNavbar(active, opts) {
    opts = opts || {};
    var user = opts.user || (global.Auth ? global.Auth.user : null);
    var other = global.I18N.lang === 'ar' ? 'en' : 'ar';

    var links = NAV_LINKS.map(function (l) {
      var isActive = active === l.href;
      return '<li class="nav-item">' +
        '<a href="' + l.href + '" class="nav-link' + (isActive ? ' active' : '') + '"' +
        (isActive ? ' aria-current="page"' : '') + '>' +
        '<span class="nav-ico" aria-hidden="true">' + l.icon + '</span>' + esc(global.t(l.key)) +
        '</a></li>';
    }).join('');

    var demoBadge = opts.demo
      ? '<span class="badge-lv b-yellow demo-badge" data-i18n="demo.badge">Demo mode</span>'
      : '';

    return '' +
      '<nav class="navbar navbar-expand-lg">' +
        '<div class="container-fluid">' +
          '<a class="navbar-brand" href="categories.html">Link<span>Vault</span></a>' +
          '<button class="navbar-toggler" type="button" data-bs-toggle="collapse" data-bs-target="#nm" ' +
            'aria-controls="nm" aria-expanded="false" data-i18n-aria="nav.menu">' +
            '<span class="navbar-toggler-icon"></span>' +
          '</button>' +
          '<div class="collapse navbar-collapse" id="nm">' +
            '<ul class="navbar-nav nav-main">' + links + '</ul>' +
            '<div class="nav-side">' +
              demoBadge +
              '<button type="button" class="btn-theme btn-lang" data-action="toggle-lang" ' +
                'data-i18n-title="nav.switchLang" title="' + esc(global.t('nav.switchLang')) + '">' +
                esc(global.t('nav.langShort')) +
              '</button>' +
              '<button type="button" class="btn-theme" data-action="toggle-theme" ' +
                'data-i18n-title="nav.toggleTheme" title="' + esc(global.t('nav.toggleTheme')) + '">🌙</button>' +
              '<span class="user-chip" title="' + esc((user && user.name) || '') + '">' +
                esc((user && user.email) || '') + '</span>' +
              (opts.demo
                ? '<button type="button" class="btn btn-logout" data-action="exit-demo">' +
                    esc(global.t('demo.exit')) + '</button>'
                : '<button type="button" class="btn btn-logout" data-action="logout">' +
                    esc(global.t('nav.signOut')) + '</button>') +
            '</div>' +
          '</div>' +
        '</div>' +
      '</nav>';
  }

  /** Paint the navbar, wire delegated actions, restore the theme, translate. */
  function mountNavbar(active, opts) {
    var host = byId('nb');
    if (!host) return null;
    opts = opts || {};
    if (opts.demo === undefined) opts.demo = global.Mock && global.Mock.enabled();
    if (!opts.user) opts.user = global.Auth ? global.Auth.user : null;

    host.innerHTML = renderNavbar(active, opts);
    applyTheme();
    global.I18N.apply(host);
    return host;
  }

  function doLogout() {
    if (global.Auth) global.Auth.clear();
    global.location.href = 'login.html';
  }

  function exitDemo() {
    if (global.Mock) global.Mock.disable();
    if (global.Auth) global.Auth.clear();
    global.location.href = 'login.html';
  }

  /* ===================================================================== */
  /*  Shared action delegation (replaces inline onclick everywhere)         */
  /* ===================================================================== */

  /**
   * @param {object} handlers map of action name -> fn(element, event)
   * @param {Element} root    defaults to document
   */
  function delegateActions(handlers, root) {
    (root || doc).addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('[data-action]') : null;
      if (!el) return;
      var fn = handlers[el.getAttribute('data-action')];
      if (typeof fn !== 'function') return;
      e.preventDefault();
      fn(el, e);
    });
  }

  /* ===================================================================== */
  /*  Confirm dialog (replaces window.confirm → themeable + translatable)   */
  /* ===================================================================== */

  var confirmState = { modal: null, resolve: null };

  function ensureConfirmDialog() {
    if (confirmState.modal) return confirmState.modal;

    var el = doc.createElement('div');
    el.className = 'modal fade';
    el.id = 'lvConfirm';
    el.tabIndex = -1;
    el.innerHTML =
      '<div class="modal-dialog modal-dialog-centered modal-sm">' +
        '<div class="modal-content">' +
          '<div class="modal-body">' +
            '<div class="confirm-icon" aria-hidden="true">⚠</div>' +
            '<h5 class="modal-title" data-i18n="common.confirmTitle">Please confirm</h5>' +
            '<p class="confirm-msg" id="lvConfirmMsg"></p>' +
          '</div>' +
          '<div class="modal-footer">' +
            '<button type="button" class="btn btn-secondary" data-bs-dismiss="modal" ' +
              'data-i18n="common.confirmCancel">Cancel</button>' +
            '<button type="button" class="btn btn-danger" id="lvConfirmOk" ' +
              'data-i18n="common.confirmOk">Delete</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    doc.body.appendChild(el);
    global.I18N.apply(el);

    var ok = byId('lvConfirmOk');
    ok.addEventListener('click', function () { finish(true); });
    el.addEventListener('hidden.bs.modal', function () { finish(false); });

    confirmState.modal = el;
    return el;
  }

  function finish(value) {
    if (confirmState.resolve) {
      var r = confirmState.resolve;
      confirmState.resolve = null;
      r(value);
    }
  }

  /**
   * @param {string} message
   * @param {object} [opts] { okText, cancelText, title, danger }
   * @returns {Promise<boolean>}
   */
  function confirmDialog(message, opts) {
    opts = opts || {};

    // Bootstrap JS not loaded (e.g. unit-test context) → native fallback.
    if (!global.bootstrap || !global.bootstrap.Modal) return Promise.resolve(global.confirm(message));

    var el = ensureConfirmDialog();
    byId('lvConfirmMsg').textContent = message;
    if (opts.okText) byId('lvConfirmOk').textContent = opts.okText;
    if (opts.title) { var ti = $('.modal-title', el); if (ti) ti.textContent = opts.title; }

    var m = new global.bootstrap.Modal(el);
    confirmState.modalInstance = m;
    return new Promise(function (resolve) {
      confirmState.resolve = resolve;
      m.show();
    });
  }

  /* ===================================================================== */
  /*  Modal plumbing                                                        */
  /* ===================================================================== */

  /**
   * Create (once) and return a bootstrap.Modal for `#id`.
   * Falls back to a no-op shim when Bootstrap is unavailable.
   */
  function getModal(id) {
    var el = typeof id === 'string' ? byId(id) : id;
    if (!el) return null;
    if (!el._lvModal) {
      el._lvModal = (global.bootstrap && global.bootstrap.Modal)
        ? new global.bootstrap.Modal(el)
        : {
            show: function () { el.classList.add('show'); el.style.display = 'block'; },
            hide: function () { el.classList.remove('show'); el.style.display = 'none'; }
          };
    }
    return el._lvModal;
  }

  function isModalOpen(id) {
    var el = byId(id);
    return !!(el && el.classList.contains('show'));
  }

  /* --------------------------------------------------------------------- */
  /*  In-flight guard                                                       */
  /* --------------------------------------------------------------------- */

  var inflightKeys = Object.create(null);

  /**
   * Collapse bursts of the same asynchronous action into one run.
   *
   * A submit handler must be guarded *before* it builds its request — a
   * disabled button only takes effect after the current task ends, so three
   * rapid Enter presses would otherwise fire three POSTs.
   *
   * @param {string|number} key  identifies the action, e.g. 'save' or 'del:12'
   * @param {Function} fn        returns a Promise
   * @returns {Promise<*>} the in-flight promise when the key is already busy
   */
  function inflight(key, fn) {
    key = String(key);
    if (inflightKeys[key]) return inflightKeys[key];

    var p;
    try {
      p = Promise.resolve(fn());
    } catch (err) {
      delete inflightKeys[key];
      return Promise.reject(err);
    }

    inflightKeys[key] = p;
    var clear = function () { delete inflightKeys[key]; };
    p.then(clear, clear);
    return p;
  }

  /** True while `key` is busy — useful for ignoring clicks in handlers. */
  function isInflight(key) { return !!inflightKeys[String(key)]; }

  /**
   * Run `fn` with the submit button disabled and showing `busyLabel`.
   *
   * Also acts as a re-entrancy guard: while a request is in flight the same
   * button cannot start a second one, so a double-click (or an Enter keypress
   * landing on top of a click) can never POST the same record twice.
   * The button is always restored, even when `fn` throws.
   */
  function withBusyButton(btn, busyLabel, fn) {
    if (!btn) return Promise.resolve(fn());
    if (btn.dataset.lvBusy === '1') return Promise.resolve(); // already in flight

    var original = btn.textContent;
    btn.dataset.lvBusy = '1';
    btn.disabled = true;
    if (busyLabel) btn.textContent = busyLabel;

    return Promise.resolve()
      .then(fn)
      .finally(function () {
        btn.disabled = false;
        btn.textContent = original;
        delete btn.dataset.lvBusy;
      });
  }

  /* ===================================================================== */
  /*  Banners & field errors                                                */
  /* ===================================================================== */

  function showBanner(id, msg) {
    var el = byId(id);
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('is-hidden');
    el.style.display = '';
  }

  function hideBanner(id) {
    var el = byId(id);
    if (!el) return;
    el.style.display = 'none';
    el.textContent = '';
  }

  function setFieldError(inputId, msg) {
    var inp = byId(inputId);
    if (!inp) return;
    inp.classList.add('is-invalid');
    inp.setAttribute('aria-invalid', 'true');
    var err = inp.parentElement && inp.parentElement.querySelector('.field-error');
    if (!err) {
      err = doc.createElement('div');
      err.className = 'field-error';
      inp.insertAdjacentElement('afterend', err);
    }
    err.textContent = msg;
    err.style.display = '';
  }

  function clearFieldError(inputId) {
    var inp = byId(inputId);
    if (!inp) return;
    inp.classList.remove('is-invalid');
    inp.removeAttribute('aria-invalid');
    var err = inp.parentElement && inp.parentElement.querySelector('.field-error');
    if (err) { err.style.display = 'none'; err.textContent = ''; }
  }

  function clearAllErrors(scope) {
    scope = scope || doc;
    $$('.is-invalid', scope).forEach(function (el) {
      el.classList.remove('is-invalid');
      el.removeAttribute('aria-invalid');
    });
    $$('.field-error', scope).forEach(function (el) { el.style.display = 'none'; el.textContent = ''; });
  }

  /**
   * Map API field errors (PascalCase or camelCase) onto input ids.
   * @param {object} fieldErrors {'Email': ['...']}
   * @param {object} fieldMap    {'Email':'li_email', 'email':'li_email'}
   */
  function showFieldErrors(fieldErrors, fieldMap) {
    if (!fieldErrors) return 0;
    var shown = 0;
    Object.keys(fieldErrors).forEach(function (apiField) {
      var msgs = fieldErrors[apiField];
      var inputId = fieldMap[apiField] || fieldMap[apiField.toLowerCase()];
      if (inputId) {
        setFieldError(inputId, Array.isArray(msgs) ? msgs[0] : msgs);
        shown++;
      }
    });
    return shown;
  }

  /** Clear a field's error as soon as the user types in it. Installed once. */
  var liveValidationBound = false;
  function bindLiveValidation() {
    if (liveValidationBound) return;
    liveValidationBound = true;
    doc.addEventListener('input', function (e) {
      var el = e.target;
      if (el && el.classList && el.classList.contains('form-control')) clearFieldError(el.id);
    }, true);
  }

  /* ===================================================================== */
  /*  Rendering fragments                                                   */
  /* ===================================================================== */

  function spinnerHTML() {
    return '<div class="spinner-wrap"><div class="spinner-lv" role="progressbar" ' +
      'aria-label="' + esc(global.t('common.loading')) + '"></div>' +
      '<p class="spinner-text" data-i18n="common.loading">' + esc(global.t('common.loading')) + '</p></div>';
  }

  function emptyHTML(icon, title, sub) {
    return '<div class="empty-state">' +
      '<div class="empty-icon" aria-hidden="true">' + icon + '</div>' +
      '<h6>' + esc(title) + '</h6>' +
      (sub ? '<p>' + esc(sub) + '</p>' : '') +
      '</div>';
  }

  function errorHTML(message, onRetry) {
    var id = onRetry ? ' data-action="retry"' : '';
    return '<div class="empty-state">' +
      '<div class="empty-icon" aria-hidden="true">⚠</div>' +
      '<h6 class="text-danger-lv">' + esc(message) + '</h6>' +
      (onRetry ? '<button type="button" class="btn btn-secondary btn-sm"' + id + '>' +
        esc(global.t('common.retry')) + '</button>' : '') +
      '</div>';
  }

  /**
   * @param {string[]} headers
   * @param {string[]} rows  already-escaped <tr>…</tr> markup
   * @param {string}   caption accessible caption for screen readers
   */
  function tableHTML(headers, rows, caption) {
    return '<table class="lv-table">' +
      (caption ? '<caption class="visually-hidden">' + esc(caption) + '</caption>' : '') +
      '<thead><tr>' + headers.map(function (h) { return '<th scope="col">' + esc(h) + '</th>'; }).join('') + '</tr></thead>' +
      '<tbody>' + rows.join('') + '</tbody>' +
      '</table>';
  }

  /**
   * Build a table cell that opens a modal via data-attributes instead of
   * interpolating user content into an inline handler (XSS-safe).
   */
  function actionButton(label, action, data, extraClass) {
    var attrs = Object.keys(data || {}).map(function (k) {
      return ' data-' + k + '="' + esc(data[k]) + '"';
    }).join('');
    return '<button type="button" class="' + (extraClass || 'btn btn-secondary btn-sm') + '" ' +
      'data-action="' + action + '"' + attrs + '>' + esc(label) + '</button>';
  }

  /* ===================================================================== */
  /*  Shared form plumbing                                                  */
  /* ===================================================================== */

  /**
   * Rebuild `<select>` option lists from data (DOM-built, never concatenated).
   *
   * @param {Array}    categories  [{id, name}, …]
   * @param {Array[]}  targets     [['fCat','common.all'], ['f_cat','bm.selectCategory']]
   *                               each entry: [selectId, placeholderKey|null]
   */
  function fillCategorySelects(categories, targets) {
    (targets || []).forEach(function (pair) {
      var sel = byId(pair[0]);
      if (!sel) return;
      var current = sel.value;
      sel.innerHTML = '';

      if (pair[1]) {
        var ph = doc.createElement('option');
        ph.value = '';
        ph.textContent = global.t(pair[1]);
        sel.appendChild(ph);
      }

      (categories || []).forEach(function (c) {
        var o = doc.createElement('option');
        o.value = c.id;
        o.textContent = c.name;
        sel.appendChild(o);
      });

      sel.value = current;
    });
  }

  /* ===================================================================== */
  /*  Page bootstrap                                                        */
  /* ===================================================================== */

  /**
   * Single entry point used by every protected page:
   *   UI.bootPage({ active:'notes.html', ready: async () => {…} })
   *
   * It guards auth, mounts the navbar, applies theme + language, wires the
   * shared actions, and finally runs `ready`.
   */
  /**
   * Guard against a page bootstrapping twice (a module evaluated twice, or a
   * DOMContentLoaded that fires more than once in an embedded/test context).
   * Without it every listener would be registered twice and each form submit
   * would run its handler twice.
   */
  function bootOnce(marker) {
    var key = 'lvBooted' + marker;
    if (doc[key]) return false;
    try { Object.defineProperty(doc, key, { value: true, configurable: false }); }
    catch (e) { doc[key] = true; }
    return true;
  }

  function bootPage(cfg) {
    cfg = cfg || {};
    if (!bootOnce('Page')) return Promise.resolve(false);
    bindLiveValidation();

    if (global.requireAuth && !global.requireAuth()) return Promise.resolve(false);

    mountNavbar(cfg.active, cfg.navbar);
    global.I18N.apply(doc.body);

    delegateActions({
      'toggle-theme': toggleTheme,
      'toggle-lang': toggleLang,
      'logout': doLogout,
      'exit-demo': exitDemo,
      'retry': cfg.onRetry || function () { global.location.reload(); }
    });

    var run = function () { return cfg.ready ? cfg.ready() : undefined; };
    if (doc.readyState === 'loading') {
      return new Promise(function (resolve) {
        doc.addEventListener('DOMContentLoaded', function () { resolve(run()); });
      });
    }
    return Promise.resolve(run());
  }

  /** Boot for public pages (login): translate + theme, no auth guard. */
  function bootPublicPage(cfg) {
    cfg = cfg || {};
    if (!bootOnce('PublicPage')) return Promise.resolve(false);
    bindLiveValidation();
    applyTheme();
    global.I18N.apply(doc.body);
    delegateActions({
      'toggle-theme': toggleTheme,
      'toggle-lang': toggleLang
    });
    var run = function () { return cfg.ready ? cfg.ready() : undefined; };
    if (doc.readyState === 'loading') {
      return new Promise(function (resolve) {
        doc.addEventListener('DOMContentLoaded', function () { resolve(run()); });
      });
    }
    return Promise.resolve(run());
  }

  /* ===================================================================== */
  /*  Export — namespaced, plus a few globals kept for backwards compat     */
  /* ===================================================================== */

  var UI = {
    esc: esc, $: $, $$: $$, byId: byId, fmtDate: fmtDate,
    applyTheme: applyTheme, toggleTheme: toggleTheme, setLang: setLang, toggleLang: toggleLang,
    showToast: showToast,
    renderNavbar: renderNavbar, mountNavbar: mountNavbar, doLogout: doLogout, exitDemo: exitDemo,
    delegateActions: delegateActions, confirm: confirmDialog,
    getModal: getModal, isModalOpen: isModalOpen, withBusyButton: withBusyButton,
    inflight: inflight, isInflight: isInflight,
    showBanner: showBanner, hideBanner: hideBanner,
    setFieldError: setFieldError, clearFieldError: clearFieldError, clearAllErrors: clearAllErrors,
    showFieldErrors: showFieldErrors, bindLiveValidation: bindLiveValidation,
    spinnerHTML: spinnerHTML, emptyHTML: emptyHTML, errorHTML: errorHTML,
    tableHTML: tableHTML, actionButton: actionButton, fillCategorySelects: fillCategorySelects,
    bootPage: bootPage, bootPublicPage: bootPublicPage
  };

  global.UI = UI;

  // Legacy globals — existing inline snippets keep working during migration.
  global.esc = esc;
  global.fmtDate = fmtDate;
  global.showToast = showToast;
  global.renderNavbar = renderNavbar;
  global.applyTheme = applyTheme;
  global.toggleTheme = toggleTheme;
  global.doLogout = doLogout;
  global.spinnerHTML = spinnerHTML;
  global.emptyHTML = emptyHTML;
  global.setFieldError = setFieldError;
  global.clearFieldError = clearFieldError;
  global.clearAllErrors = clearAllErrors;
  global.showFieldErrors = showFieldErrors;
})(typeof window !== 'undefined' ? window : this);
