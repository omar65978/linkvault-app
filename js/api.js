/* ═══════════════════════════════════════════
   LinkVault — shared utilities
   ═══════════════════════════════════════════ */

const BASE = 'http://linkvaultapi.runasp.net/api';

/* ── Auth ── */
const Auth = {
  get token()   { return localStorage.getItem('lv_token'); },
  set token(v)  { localStorage.setItem('lv_token', v); },
  clear()       { localStorage.removeItem('lv_token'); },
  isLoggedIn()  { return !!this.token; },
  get user() {
    const t = this.token;
    if (!t) return null;
    try {
      const p = JSON.parse(atob(t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
      // ASP.NET Identity uses full URI claim keys
      const email = p['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress']
                 || p['email'] || p['Email'] || '';
      const name  = p['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name']
                 || p['name'] || p['Name'] || '';
      return { email, name };
    } catch { return null; }
  }
};

/* ── Parse ASP.NET error responses ──
   Handles:
   - { message: "..." }
   - { title: "...", errors: { Field: ["msg"] } }  (validation problem details)
   - plain string
   - array of error strings
   Returns { summary, fieldErrors }
*/
function parseApiError(data, status) {
  if (!data) return { summary: `Request failed (${status})`, fieldErrors: {} };

  // Plain string
  if (typeof data === 'string') return { summary: data, fieldErrors: {} };

  const fieldErrors = {};

  // ASP.NET ModelState / ProblemDetails with "errors" dict
  if (data.errors && typeof data.errors === 'object') {
    const msgs = [];
    for (const [field, errs] of Object.entries(data.errors)) {
      const arr = Array.isArray(errs) ? errs : [String(errs)];
      // Map common ASP.NET field names → user-friendly
      const key = field === '$' ? '_' : field;
      fieldErrors[key] = arr;
      msgs.push(...arr);
    }
    const summary = msgs.length ? msgs.join(' • ') : (data.title || 'Validation failed.');
    return { summary, fieldErrors };
  }

  // Single message fields
  const summary = data.message || data.title || data.error
    || (Array.isArray(data) ? data.join(', ') : null)
    || `Error ${status}`;

  return { summary, fieldErrors };
}

/* ── Fetch wrapper ── */
async function apiFetch(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (Auth.token) headers['Authorization'] = 'Bearer ' + Auth.token;

  let res;
  try {
    res = await fetch(BASE + path, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
  } catch {
    throw Object.assign(new Error('Network error — check your connection.'), { fieldErrors: {} });
  }

  // Auth expired
  if (res.status === 401) {
    Auth.clear();
    window.location.href = 'login.html';
    throw new Error('Session expired.');
  }

  // No content
  if (res.status === 204) return null;

  let data = null;
  try { data = await res.json(); } catch { /* no body */ }

  if (!res.ok) {
    const { summary, fieldErrors } = parseApiError(data, res.status);
    throw Object.assign(new Error(summary), { fieldErrors });
  }

  return data;
}

/* ── Auth guards ── */
function requireAuth() {
  if (!Auth.isLoggedIn()) { window.location.href = 'login.html'; return false; }
  return true;
}
function redirectIfAuth() {
  if (Auth.isLoggedIn()) window.location.href = 'categories.html';
}

/* ── Toast ── */
(function initToasts() {
  const wrap = document.createElement('div');
  wrap.className = 'toast-wrap';
  document.body.appendChild(wrap);
  window._toastWrap = wrap;
})();

function showToast(msg, type = 'success', dur = 3500) {
  const icons = { success: '✓', error: '✕', warning: '⚠' };
  const el = document.createElement('div');
  el.className = `toast-lv ${type}`;
  el.textContent = (icons[type] || '') + '  ' + msg;
  _toastWrap.appendChild(el);
  setTimeout(() => {
    el.style.animation = 'toastOut .28s ease forwards';
    setTimeout(() => el.remove(), 280);
  }, dur);
}

/* ── Field validation helpers ──
   Usage:
     setFieldError('emailField', 'Bad email')
     clearFieldError('emailField')
     clearAllErrors(formEl)
     showFieldErrors(fieldErrors, fieldMap)
*/
function setFieldError(inputId, msg) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  inp.classList.add('is-invalid');
  let err = inp.parentElement.querySelector('.field-error');
  if (!err) { err = document.createElement('div'); err.className = 'field-error'; inp.after(err); }
  err.textContent = msg;
  err.style.display = '';
}

function clearFieldError(inputId) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  inp.classList.remove('is-invalid');
  const err = inp.parentElement?.querySelector('.field-error');
  if (err) err.style.display = 'none';
}

function clearAllErrors(scope = document) {
  scope.querySelectorAll('.is-invalid').forEach(el => el.classList.remove('is-invalid'));
  scope.querySelectorAll('.field-error').forEach(el => { el.style.display = 'none'; el.textContent = ''; });
}

// fieldMap: { 'ApiFieldName': 'inputId', ... }
function showFieldErrors(fieldErrors, fieldMap) {
  for (const [apiField, msgs] of Object.entries(fieldErrors)) {
    const inputId = fieldMap[apiField] || fieldMap[apiField.toLowerCase()];
    if (inputId) setFieldError(inputId, Array.isArray(msgs) ? msgs[0] : msgs);
  }
}

/* ── Navbar ── */
function renderNavbar(active) {
  const u = Auth.user;
  const links = [
    ['categories.html', '⊞', 'Categories'],
    ['bookmarks.html',  '⊕', 'Bookmarks'],
    ['notes.html',      '◈', 'Notes']
  ].map(([href, icon, label]) =>
    `<li class="nav-item">
       <a href="${href}" class="nav-link${active===href?' active':''}">
         <span style="opacity:.65;margin-right:4px">${icon}</span>${label}
       </a>
     </li>`
  ).join('');

  return `
  <nav class="navbar navbar-expand-lg">
    <div class="container-fluid">
      <a class="navbar-brand" href="categories.html">Link<span>Vault</span></a>
      <button class="navbar-toggler" type="button" data-bs-toggle="collapse" data-bs-target="#nm"
        style="border-color:var(--border);filter:invert(1)">
        <span class="navbar-toggler-icon"></span>
      </button>
      <div class="collapse navbar-collapse" id="nm">
        <ul class="navbar-nav me-auto ms-3">${links}</ul>
        <div class="d-flex align-items-center gap-2">
          <button class="btn-theme" onclick="toggleTheme()">🌙</button>
          <span class="user-chip">${esc(u?.email || '')}</span>
          <button class="btn btn-logout" onclick="doLogout()">Sign out</button>
        </div>
      </div>
    </div>
  </nav>`;
}

function doLogout() { Auth.clear(); window.location.href = 'login.html'; }

function toggleTheme() {
  const on = document.body.classList.toggle('light');
  localStorage.setItem('lv_theme', on ? 'light' : 'dark');
  document.querySelectorAll('.btn-theme').forEach(b => b.textContent = on ? '☀️' : '🌙');
}
function applyTheme() {
  if (localStorage.getItem('lv_theme') === 'light') {
    document.body.classList.add('light');
    setTimeout(() => document.querySelectorAll('.btn-theme').forEach(b => b.textContent = '☀️'), 0);
  }
}

/* ── Utilities ── */
function esc(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' });
}
function spinnerHTML() {
  return `<div class="spinner-wrap"><div class="spinner-lv"></div>
          <p style="color:var(--text-muted);font-size:.8rem">Loading…</p></div>`;
}
function emptyHTML(icon, title, sub = '') {
  return `<div class="empty-state">
    <div class="empty-icon">${icon}</div>
    <h6>${title}</h6>${sub ? `<p>${sub}</p>` : ''}
  </div>`;
}
