/**
 * api.js — transport & session layer for LinkVault.
 *
 * Responsibilities (and nothing else):
 *   • resolve the API base URL (config file → localStorage → default)
 *   • attach/inspect the JWT, redirect on 401 with a return URL
 *   • normalise every failure into `Error` + `.fieldErrors`
 *   • optionally short-circuit to the in-browser demo backend (js/mock.js)
 *
 * Presentation lives in js/ui.js, strings live in js/i18n.js.
 */
(function (global) {
  'use strict';

  /* --------------------------------------------------------------------- */
  /*  Configuration                                                         */
  /* --------------------------------------------------------------------- */

  /** Used only when the page is opened straight from disk (file://). */
  var REMOTE_BASE = 'http://linkvaultapi.runasp.net/api';

  /**
   * Precedence:
   *   1. localStorage['lv_api_base']  — handy for pointing at another backend
   *   2. window.LINKVAULT_CONFIG.apiBase (see js/config.js, optional)
   *   3. same-origin '/api' — the bundled server serves the API and the pages
   *      from one origin, so this is the default for a real deployment
   *   4. REMOTE_BASE — fallback when the page is opened from disk
   */
  function resolveBase() {
    try {
      var stored = global.localStorage.getItem('lv_api_base');
      if (stored) return stripTrailingSlash(stored);
    } catch (e) { /* storage blocked */ }
    var cfg = global.LINKVAULT_CONFIG || {};
    if (cfg.apiBase) return stripTrailingSlash(cfg.apiBase);
    var proto = global.location && global.location.protocol;
    if (proto === 'http:' || proto === 'https:') return '/api';
    return REMOTE_BASE;
  }

  function stripTrailingSlash(s) { return String(s).replace(/\/+$/, ''); }

  function tr(key, vars) {
    return global.I18N && global.t ? global.t(key, vars) : String(key);
  }

  /* --------------------------------------------------------------------- */
  /*  Session                                                               */
  /* --------------------------------------------------------------------- */

  var TOKEN_KEY = 'lv_token';

  var Auth = {
    get token() {
      try { return global.localStorage.getItem(TOKEN_KEY); } catch (e) { return null; }
    },
    set token(v) {
      try { global.localStorage.setItem(TOKEN_KEY, v); } catch (e) { /* ignore */ }
    },
    clear: function () {
      try { global.localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
    },
    isLoggedIn: function () { return !!this.token; },

    /** Decode the JWT payload without verifying it (display purposes only). */
    get user() {
      var tk = this.token;
      if (!tk) return null;
      try {
        var part = tk.split('.')[1];
        if (!part) return null;
        var json = part.replace(/-/g, '+').replace(/_/g, '/');
        while (json.length % 4) json += '=';
        var payload = JSON.parse(decodeURIComponent(escape(global.atob(json))));
        var email = payload['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress']
          || payload.email || payload.Email || '';
        var name = payload['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name']
          || payload.name || payload.Name || '';
        var exp = payload.exp ? Number(payload.exp) * 1000 : null;
        return { email: email, name: name, expiresAt: exp };
      } catch (e) { return null; }
    },

    /** True when we can prove the token is still unexpired. */
    isExpired: function () {
      var u = this.user;
      return !!(u && u.expiresAt && u.expiresAt < Date.now());
    }
  };

  /* --------------------------------------------------------------------- */
  /*  Redirect helpers                                                      */
  /* --------------------------------------------------------------------- */

  /** Preserve where the user was so login can send them back. */
  function loginUrl() {
    var here = global.location.pathname.split('/').pop() || '';
    var qs = global.location.search || '';
    if (!here || here === 'login.html' || here === 'index.html') return 'login.html';
    return 'login.html?returnUrl=' + encodeURIComponent(here + qs);
  }

  function requireAuth() {
    if (!Auth.isLoggedIn() || Auth.isExpired()) {
      if (Auth.isExpired()) Auth.clear();
      global.location.replace(loginUrl());
      return false;
    }
    return true;
  }

  function redirectIfAuth() {
    if (Auth.isLoggedIn() && !Auth.isExpired()) {
      var params = new URLSearchParams(global.location.search);
      var back = params.get('returnUrl');
      // Only allow same-origin relative targets — no open redirects.
      if (back && /^[^/\\][^\s]*\.html/.test(back) && !/^(https?:)?\/\//i.test(back)) {
        global.location.replace(back);
        return;
      }
      global.location.replace('categories.html');
    }
  }

  /* --------------------------------------------------------------------- */
  /*  Error normalisation                                                   */
  /* --------------------------------------------------------------------- */

  /**
   * ASP.NET returns ProblemDetails (`errors`, `title`) or a plain message.
   * Everything is flattened into { summary, fieldErrors }.
   */
  function parseApiError(data, status) {
    if (!data) return { summary: tr('api.requestFailed', { status: status }), fieldErrors: {} };
    if (typeof data === 'string') return { summary: data, fieldErrors: {} };

    var fieldErrors = {};

    if (data.errors && typeof data.errors === 'object') {
      var msgs = [];
      Object.keys(data.errors).forEach(function (field) {
        var errs = data.errors[field];
        var arr = Array.isArray(errs) ? errs : [String(errs)];
        var key = field === '$' ? '_' : field;
        fieldErrors[key] = arr;
        msgs = msgs.concat(arr);
      });
      return {
        summary: msgs.length ? msgs.join(' • ') : (data.title || tr('api.validationFailed')),
        fieldErrors: fieldErrors
      };
    }

    var summary = data.message || data.title || data.error
      || (Array.isArray(data) ? data.join(', ') : null)
      || tr('api.error', { status: status });

    return { summary: summary, fieldErrors: fieldErrors };
  }

  /** Attach `.fieldErrors` + `.status` to an Error so callers can branch. */
  function apiError(message, extra) {
    var e = new Error(message);
    e.fieldErrors = (extra && extra.fieldErrors) || {};
    e.status = (extra && extra.status) || 0;
    return e;
  }

  /* --------------------------------------------------------------------- */
  /*  Fetch                                                                 */
  /* --------------------------------------------------------------------- */

  function mockActive() {
    return !!(global.Mock && global.Mock.enabled());
  }

  /**
   * @param {string} path  e.g. '/Bookmarks/12'
   * @param {object} opts  standard fetch options (body must be a JSON string)
   */
  function apiFetch(path, opts) {
    opts = opts || {};

    if (mockActive()) return global.Mock.handle(path, opts);

    var headers = { 'Content-Type': 'application/json' };
    if (Auth.token) headers.Authorization = 'Bearer ' + Auth.token;
    Object.keys(opts.headers || {}).forEach(function (k) { headers[k] = opts.headers[k]; });

    var init = {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body
    };

    return global.fetch(resolveBase() + path, init)
      .catch(function () {
        throw apiError(tr('api.networkError'));
      })
      .then(function (res) {
        if (res.status === 401) {
          Auth.clear();
          global.location.replace(loginUrl());
          throw apiError(tr('api.sessionExpired'), { status: 401 });
        }
        if (res.status === 204) return null;

        return res.text().then(function (raw) {
          var data = null;
          if (raw) {
            try { data = JSON.parse(raw); } catch (e) { data = raw; }
          }
          if (!res.ok) {
            var parsed = parseApiError(data, res.status);
            throw apiError(parsed.summary, { fieldErrors: parsed.fieldErrors, status: res.status });
          }
          return data;
        });
      });
  }

  /* --------------------------------------------------------------------- */
  /*  Resource shortcuts — one place to change if the API surface moves      */
  /* --------------------------------------------------------------------- */

  function j(body) { return JSON.stringify(body); }

  /**
   * A toggle action: when the caller knows the state it wants, send it so the
   * request is idempotent (a double-click cannot bounce the flag back). With no
   * value the API simply flips the current state.
   */
  function toggle(path, field, value) {
    var body = value === undefined || value === null ? undefined : j(withKey(field, !!value));
    return apiFetch(path, { method: 'PATCH', body: body });
  }

  function withKey(field, value) {
    var o = {};
    o[field] = value;
    return o;
  }

  var API = {
    login: function (email, password) { return apiFetch('/Auth/login', { method: 'POST', body: j({ email: email, password: password }) }); },
    register: function (payload) { return apiFetch('/Auth/register', { method: 'POST', body: j(payload) }); },

    categories: {
      list: function () { return apiFetch('/Categories'); },
      create: function (payload) { return apiFetch('/Categories', { method: 'POST', body: j(payload) }); },
      update: function (id, payload) { return apiFetch('/Categories/' + id, { method: 'PUT', body: j(payload) }); },
      remove: function (id) { return apiFetch('/Categories/' + id, { method: 'DELETE' }); }
    },

    bookmarks: {
      list: function (params) { return apiFetch('/Bookmarks' + query(params)); },
      get: function (id) { return apiFetch('/Bookmarks/' + id); },
      create: function (payload) { return apiFetch('/Bookmarks', { method: 'POST', body: j(payload) }); },
      update: function (id, payload) { return apiFetch('/Bookmarks/' + id, { method: 'PUT', body: j(payload) }); },
      remove: function (id) { return apiFetch('/Bookmarks/' + id, { method: 'DELETE' }); },
      toggleFavorite: function (id, value) { return toggle('/Bookmarks/' + id + '/favorite', 'isFavorite', value); },
      toggleArchived: function (id, value) { return toggle('/Bookmarks/' + id + '/archive', 'isArchived', value); },
      notes: function (id) { return apiFetch('/Bookmarks/' + id + '/notes'); },
      addNote: function (id, content) { return apiFetch('/Bookmarks/' + id + '/notes', { method: 'POST', body: j({ content: content }) }); },
      removeNote: function (id, noteId) { return apiFetch('/Bookmarks/' + id + '/notes/' + noteId, { method: 'DELETE' }); }
    },

    notes: {
      list: function (params) { return apiFetch('/Notes' + query(params)); },
      create: function (payload) { return apiFetch('/Notes', { method: 'POST', body: j(payload) }); },
      update: function (id, payload) { return apiFetch('/Notes/' + id, { method: 'PUT', body: j(payload) }); },
      remove: function (id) { return apiFetch('/Notes/' + id, { method: 'DELETE' }); },
      togglePin: function (id, value) { return toggle('/Notes/' + id + '/pin', 'isPinned', value); }
    }
  };

  function query(params) {
    if (!params) return '';
    var sp = params instanceof URLSearchParams ? params : new URLSearchParams(params);
    var s = sp.toString();
    return s ? '?' + s : '';
  }

  /** Pull a JWT out of whichever shape the auth endpoint returns. */
  function extractToken(data) {
    if (!data) return null;
    if (typeof data === 'string') return data;
    return data.token || data.accessToken || data.jwt || null;
  }

  /* --------------------------------------------------------------------- */
  /*  Export                                                                */
  /* --------------------------------------------------------------------- */

  global.Auth = Auth;
  global.API = API;
  global.apiFetch = apiFetch;
  global.apiError = apiError;
  global.parseApiError = parseApiError;
  global.extractToken = extractToken;
  global.requireAuth = requireAuth;
  global.redirectIfAuth = redirectIfAuth;
  global.apiBase = resolveBase;

  global.LV = global.LV || {};
  global.LV.apiBase = resolveBase;
  global.LV.setApiBase = function (url) {
    try {
      if (url) global.localStorage.setItem('lv_api_base', stripTrailingSlash(url));
      else global.localStorage.removeItem('lv_api_base');
    } catch (e) { /* ignore */ }
  };
})(typeof window !== 'undefined' ? window : this);
