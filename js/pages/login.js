/**
 * pages/login.js — sign in / register / demo-mode entry point.
 *
 * Markup lives in login.html (tagged with data-i18n*), behaviour lives here.
 * No inline handlers: everything is bound once through delegation.
 */
(function () {
  'use strict';

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var $ = UI.$, byId = UI.byId;

  /* ---------------------------------------------------------------- state */

  var activeTab = 'login';

  /* ------------------------------------------------------------ password */

  var PW_RULES = [
    { id: 'req_len', test: function (v) { return v.length >= 8; }, ruleKey: 'auth.rule.len' },
    { id: 'req_up', test: function (v) { return /[A-Z]/.test(v); }, ruleKey: 'auth.rule.upper' },
    { id: 'req_lo', test: function (v) { return /[a-z]/.test(v); }, ruleKey: 'auth.rule.lower' },
    { id: 'req_dig', test: function (v) { return /[0-9]/.test(v); }, ruleKey: 'auth.rule.digit' },
    { id: 'req_sym', test: function (v) { return /[^A-Za-z0-9]/.test(v); }, ruleKey: 'auth.rule.symbol' }
  ];

  var STRENGTH_COLORS = ['var(--danger)', 'var(--danger)', 'var(--warning)', 'var(--warning)', 'var(--success)', 'var(--success)'];

  function updateStrength(value) {
    var passed = 0;

    PW_RULES.forEach(function (rule) {
      var ok = rule.test(value);
      if (ok) passed++;
      var li = byId(rule.id);
      if (li) li.classList.toggle('ok', ok);
    });

    var bar = byId('pwBar');
    var hint = byId('pwHint');
    var color = STRENGTH_COLORS[passed] || 'var(--success)';

    bar.style.width = (passed * 20) + '%';
    bar.style.background = color;
    hint.textContent = value ? t('auth.strength.' + passed) : '';
    hint.style.color = color;

    byId('pwRequirements').style.display = value ? '' : 'none';
  }

  /** Localised list of the rules a password failed. */
  function failedRules(value) {
    return PW_RULES.filter(function (r) { return !r.test(value); })
      .map(function (r) { return t(r.ruleKey); });
  }

  function togglePassword(inputId, btn) {
    var inp = byId(inputId);
    if (!inp) return;
    var reveal = inp.type === 'password';
    inp.type = reveal ? 'text' : 'password';
    btn.textContent = reveal ? '🙈' : '👁';
    btn.setAttribute('aria-label', t(reveal ? 'auth.hidePassword' : 'auth.showPassword'));
  }

  /* --------------------------------------------------------------- tabs */

  function showTab(which) {
    activeTab = which;
    var isLogin = which === 'login';

    byId('formLogin').style.display = isLogin ? '' : 'none';
    byId('formRegister').style.display = isLogin ? 'none' : '';
    byId('tabLogin').classList.toggle('on', isLogin);
    byId('tabRegister').classList.toggle('on', !isLogin);
    byId('tabLogin').setAttribute('aria-selected', String(isLogin));
    byId('tabRegister').setAttribute('aria-selected', String(!isLogin));

    if (!isLogin) byId('pwRequirements').style.display = 'none';
    UI.hideBanner('li_banner');
    UI.hideBanner('rg_banner');
    UI.clearAllErrors();
  }

  /* --------------------------------------------------------- validation */

  function validateLogin() {
    UI.clearAllErrors(byId('formLogin'));
    UI.hideBanner('li_banner');
    var ok = true;

    var email = byId('li_email').value.trim();
    var pass = byId('li_pass').value;

    if (!email) { UI.setFieldError('li_email', t('auth.err.emailRequired')); ok = false; }
    else if (!EMAIL_RE.test(email)) { UI.setFieldError('li_email', t('auth.err.emailInvalid')); ok = false; }

    if (!pass) { UI.setFieldError('li_pass', t('auth.err.passwordRequired')); ok = false; }

    return ok;
  }

  function validateRegister() {
    UI.clearAllErrors(byId('formRegister'));
    UI.hideBanner('rg_banner');
    var ok = true;

    var fname = byId('rg_fname').value.trim();
    var lname = byId('rg_lname').value.trim();
    var email = byId('rg_email').value.trim();
    var pass = byId('rg_pass').value;
    var confirm = byId('rg_confirm').value;

    if (!fname) { UI.setFieldError('rg_fname', t('auth.err.firstNameRequired')); ok = false; }
    if (!lname) { UI.setFieldError('rg_lname', t('auth.err.lastNameRequired')); ok = false; }

    if (!email) { UI.setFieldError('rg_email', t('auth.err.emailRequired')); ok = false; }
    else if (!EMAIL_RE.test(email)) { UI.setFieldError('rg_email', t('auth.err.emailInvalid')); ok = false; }

    if (!pass) {
      UI.setFieldError('rg_pass', t('auth.err.passwordRequired')); ok = false;
    } else {
      var missing = failedRules(pass);
      if (missing.length) {
        UI.setFieldError('rg_pass', t('auth.err.passwordRules', { rules: missing.join(I18N.lang === 'ar' ? '، ' : ', ') }));
        byId('pwRequirements').style.display = '';
        ok = false;
      }
    }

    if (!confirm) { UI.setFieldError('rg_confirm', t('auth.err.confirmRequired')); ok = false; }
    else if (pass && confirm !== pass) { UI.setFieldError('rg_confirm', t('auth.err.passwordMismatch')); ok = false; }

    return ok;
  }

  /* ---------------------------------------------------------- submission */

  /** Where to land after a successful authentication. */
  function afterAuth() {
    var params = new URLSearchParams(location.search);
    var back = params.get('returnUrl');
    if (back && /^[^/\\][^\s]*\.html/.test(back) && !/^(https?:)?\/\//i.test(back)) {
      window.location.replace(back);
      return;
    }
    window.location.replace('categories.html');
  }

  function handleAuthResponse(data, missingTokenMessage) {
    var token = extractToken(data);
    if (!token) throw apiError(missingTokenMessage);
    Auth.token = token;
    afterAuth();
  }

  function doLogin() {
    return UI.inflight('auth:login', function () {
      if (!validateLogin()) return;

      var btn = byId('btnLogin');
      UI.hideBanner('li_banner');

      return UI.withBusyButton(btn, t('auth.signingIn'), function () {
        return API.login(byId('li_email').value.trim(), byId('li_pass').value)
          .then(function (data) { handleAuthResponse(data, t('auth.err.noToken')); })
          .catch(function (err) {
            UI.showFieldErrors(err.fieldErrors, {
              Email: 'li_email', email: 'li_email',
              Password: 'li_pass', password: 'li_pass'
            });
            UI.showBanner('li_banner', err.message || t('auth.err.loginFallback'));
          });
      });
    });
  }

  var REGISTER_FIELD_MAP = {
    FirstName: 'rg_fname', firstname: 'rg_fname',
    LastName: 'rg_lname', lastname: 'rg_lname',
    Email: 'rg_email', email: 'rg_email',
    Password: 'rg_pass', password: 'rg_pass',
    UserName: 'rg_email', username: 'rg_email'
  };

  function doRegister() {
    return UI.inflight('auth:register', function () {
      if (!validateRegister()) return;

      var btn = byId('btnRegister');
      UI.hideBanner('rg_banner');

      var payload = {
        firstName: byId('rg_fname').value.trim(),
        lastName: byId('rg_lname').value.trim(),
        email: byId('rg_email').value.trim(),
        password: byId('rg_pass').value
      };

      return UI.withBusyButton(btn, t('auth.creatingAccount'), function () {
        return API.register(payload)
          .then(function (data) { handleAuthResponse(data, t('auth.err.registerNoToken')); })
          .catch(function (err) {
            var mapped = UI.showFieldErrors(err.fieldErrors, REGISTER_FIELD_MAP);
            if (mapped) byId('pwRequirements').style.display = '';

            var msg = err.message || '';
            if (/email.*taken|already.*exist|duplicate|used/i.test(msg)) {
              UI.setFieldError('rg_email', t('auth.err.emailTaken'));
            }
            UI.showBanner('rg_banner', msg || t('auth.err.registerFallback'));
          });
      });
    });
  }

  function startDemo() {
    return UI.inflight('auth:demo', function () {
      return UI.withBusyButton(byId('btnDemo'), t('common.loading'), function () {
        Mock.enable();
        Mock.reset();
        Mock.signIn();
        afterAuth();
      });
    });
  }

  /* --------------------------------------------------------------- boot */

  UI.bootPublicPage({
    ready: function () {
      redirectIfAuth();

      UI.delegateActions({ 'start-demo': startDemo });

      // Tabs
      $$('.tab-b').forEach(function (btn) {
        btn.addEventListener('click', function () { showTab(btn.getAttribute('data-tab')); });
      });

      // Password reveal buttons
      $$('[data-toggle-password]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          togglePassword(btn.getAttribute('data-toggle-password'), btn);
        });
      });

      // Forms submit through their buttons (Enter works for free).
      byId('formLogin').addEventListener('submit', function (e) { e.preventDefault(); doLogin(); });
      byId('formRegister').addEventListener('submit', function (e) { e.preventDefault(); doRegister(); });

      byId('rg_pass').addEventListener('input', function (e) { updateStrength(e.target.value); });

      // Deep link: login.html?tab=register
      if (new URLSearchParams(location.search).get('tab') === 'register') showTab('register');
    }
  });

  function $$(sel) { return UI.$$(sel); }
})();
