/**
 * pages/notes.js — standalone notes: list, filter, create, edit, pin, delete.
 */
(function () {
  'use strict';

  var byId = UI.byId;
  var PREVIEW_LEN = 90;

  var notes = [];
  var cats = [];
  var editId = null;
  var modal = null;
  var currentParams = '';

  /* ------------------------------------------------------------- loading */

  function loadCats() {
    return API.categories.list()
      .then(function (data) {
        cats = data || [];
        UI.fillCategorySelects(cats, [['fCat', 'common.all'], ['f_cat', 'bm.selectCategory']]);
      })
      .catch(function () { cats = []; });
  }

  function load(params) {
    if (params !== undefined) currentParams = params;
    var host = byId('tbl');
    host.innerHTML = UI.spinnerHTML();

    return API.notes.list(currentParams)
      .then(function (data) {
        notes = data || [];
        render();
      })
      .catch(function (err) {
        host.innerHTML = UI.errorHTML(err.message, function () { load(); });
        UI.showToast(err.message, 'error', 5000);
      });
  }

  /* ------------------------------------------------------------- filters */

  function applyFilters() {
    var p = new URLSearchParams();
    var cat = byId('fCat').value;
    var q = byId('fQ').value.trim();
    if (cat) p.set('categoryId', cat);
    if (q) p.set('search', q);
    if (byId('fPin').checked) p.set('isPinned', 'true');
    return load(p.toString());
  }

  function clearFilters() {
    byId('fCat').value = '';
    byId('fQ').value = '';
    byId('fPin').checked = false;
    return load('');
  }

  /* ------------------------------------------------------------ rendering */

  function categoryName(n) {
    if (n.categoryName) return n.categoryName;
    var found = cats.filter(function (c) { return c.id === n.categoryId; })[0];
    return found ? found.name : '—';
  }

  function preview(content) {
    var text = content || '';
    return text.length > PREVIEW_LEN ? text.slice(0, PREVIEW_LEN) + t('nt.previewMore') : text;
  }

  function render() {
    byId('cnt').textContent = notes.length;
    var host = byId('tbl');

    if (!notes.length) {
      host.innerHTML = UI.emptyHTML('◈', t('nt.empty.title'), t('nt.empty.sub'));
      return;
    }

    var rows = notes.map(function (n) {
      return '<tr>' +
        '<td><strong>' + UI.esc(n.title) + '</strong>' +
          (n.isPinned ? ' <span class="pin-flag" aria-hidden="true">📌</span>' : '') + '</td>' +
        '<td class="cell-preview">' + UI.esc(preview(n.content)) + '</td>' +
        '<td><span class="badge-lv b-blue">' + UI.esc(categoryName(n)) + '</span></td>' +
        '<td><button type="button" class="tog' + (n.isPinned ? ' on' : '') + '" ' +
          'data-action="toggle-pin" data-id="' + n.id + '" data-i18n-title="nt.togglePin" ' +
          'title="' + UI.esc(t('nt.togglePin')) + '" aria-pressed="' + !!n.isPinned + '">' +
          (n.isPinned ? '📌' : '📍') + '</button></td>' +
        '<td class="date-cell">' + UI.fmtDate(n.createdAt) + '</td>' +
        '<td class="act-col">' +
          UI.actionButton(t('common.edit'), 'edit', { id: n.id }) +
          UI.actionButton(t('common.delete'), 'delete', { id: n.id }, 'btn btn-ghost-danger btn-sm') +
        '</td>' +
      '</tr>';
    });

    host.innerHTML = UI.tableHTML(
      [t('common.title'), t('common.content'), t('common.category'), t('nt.col.pin'), t('common.created'), t('common.actions')],
      rows,
      t('nt.pageTitle')
    );
  }

  /* ---------------------------------------------------------------- modal */

  function openCreate() {
    if (!cats.length) {
      UI.showToast(t('nt.err.categoryRequired'), 'warning');
      return;
    }
    editId = null;
    byId('mTitle').textContent = t('nt.newTitle');
    byId('f_title').value = '';
    byId('f_content').value = '';
    byId('f_cat').selectedIndex = 0;
    byId('btnSave').textContent = t('common.create');
    UI.hideBanner('m_banner');
    UI.clearAllErrors(byId('modal'));
    modal.show();
    setTimeout(function () { byId('f_title').focus(); }, 250);
  }

  function openEdit(id) {
    var n = notes.filter(function (x) { return x.id === id; })[0];
    if (!n) return;

    editId = id;
    byId('mTitle').textContent = t('nt.editTitle');
    byId('f_title').value = n.title;
    byId('f_content').value = n.content;
    byId('f_cat').value = String(n.categoryId);
    byId('btnSave').textContent = t('common.update');
    UI.hideBanner('m_banner');
    UI.clearAllErrors(byId('modal'));
    modal.show();
    setTimeout(function () { byId('f_title').focus(); }, 250);
  }

  function validateForm() {
    var ok = true;
    if (!byId('f_title').value.trim()) { UI.setFieldError('f_title', t('nt.err.titleRequired')); ok = false; }
    if (!byId('f_content').value.trim()) { UI.setFieldError('f_content', t('nt.err.contentRequired')); ok = false; }
    if (!parseInt(byId('f_cat').value, 10)) { UI.setFieldError('f_cat', t('nt.err.categoryRequired')); ok = false; }
    return ok;
  }

  function save() {
    return UI.inflight('nt:save', function () {
      UI.clearAllErrors(byId('modal'));
      UI.hideBanner('m_banner');
      if (!validateForm()) return;

      var title = byId('f_title').value.trim();
      var content = byId('f_content').value.trim();
      var catId = parseInt(byId('f_cat').value, 10);
      var updating = !!editId;

      return UI.withBusyButton(byId('btnSave'), t('common.loading'), function () {
        var request;
        if (updating) {
          var existing = notes.filter(function (x) { return x.id === editId; })[0] || {};
          request = API.notes.update(editId, {
            title: title, content: content, categoryId: catId, isPinned: !!existing.isPinned
          });
        } else {
          request = API.notes.create({ title: title, content: content, categoryId: catId });
        }

        return request
          .then(function () {
            UI.showToast(t(updating ? 'nt.toast.updated' : 'nt.toast.created'));
            modal.hide();
            return load();
          })
          .catch(function (err) {
            UI.showFieldErrors(err.fieldErrors, {
              Title: 'f_title', title: 'f_title',
              Content: 'f_content', content: 'f_content',
              CategoryId: 'f_cat', categoryId: 'f_cat'
            });
            UI.showBanner('m_banner', err.message);
          });
      });
    });
  }

  /* -------------------------------------------------------------- actions */

  function togglePin(id) {
    var row = notes.filter(function (x) { return x.id === id; })[0];
    if (!row || UI.isInflight('nt:pin:' + id)) return;
    UI.inflight('nt:pin:' + id, function () { return API.notes.togglePin(id, !row.isPinned); })
      .then(function () { row.isPinned = !row.isPinned; render(); })
      .catch(function (err) { UI.showToast(err.message, 'error'); });
  }

  function remove(id) {
    var row = notes.filter(function (x) { return x.id === id; })[0];
    if (!row) return Promise.resolve();

    return UI.confirm(t('nt.confirmDelete', { name: row.title }), {
      okText: t('common.delete'),
      title: t('common.confirmTitle')
    }).then(function (yes) {
      if (!yes) return;
      return UI.inflight('nt:del:' + id, function () {
        return API.notes.remove(id)
          .then(function () {
            UI.showToast(t('nt.toast.deleted'));
            return load();
          })
          .catch(function (err) { UI.showToast(err.message, 'error', 5000); });
      });
    });
  }

  /* ----------------------------------------------------------------- boot */

  UI.bootPage({
    active: 'notes.html',
    onRetry: function () { load(); },
    ready: function () {
      modal = UI.getModal('modal');

      UI.delegateActions({
        'create': openCreate,
        'edit': function (el) { openEdit(parseInt(el.getAttribute('data-id'), 10)); },
        'delete': function (el) { remove(parseInt(el.getAttribute('data-id'), 10)); },
        'toggle-pin': function (el) { togglePin(parseInt(el.getAttribute('data-id'), 10)); },
        'clear-filters': clearFilters
      });

      byId('filterForm').addEventListener('submit', function (e) { e.preventDefault(); applyFilters(); });
      byId('ntForm').addEventListener('submit', function (e) { e.preventDefault(); save(); });

      document.addEventListener('keydown', function (e) {
        var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
        if (typing || UI.isModalOpen('modal')) return;
        if (e.key === 'n' || e.key === 'N' || e.key === 'ن') { e.preventDefault(); openCreate(); }
        if (e.key === '/') { e.preventDefault(); byId('fQ').focus(); }
      });

      return loadCats().then(function () { return load(''); });
    }
  });
})();
