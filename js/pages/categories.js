/**
 * pages/categories.js — list / create / edit / delete categories.
 *
 * All row actions travel through data-attributes + UI.delegateActions, so no
 * user-controlled string is ever interpolated into an inline handler.
 */
(function () {
  'use strict';

  var byId = UI.byId;

  var cats = [];
  var editId = null;
  var modal = null;

  /* ------------------------------------------------------------- loading */

  function load() {
    var host = byId('tbl');
    host.innerHTML = UI.spinnerHTML();

    return API.categories.list()
      .then(function (data) {
        cats = data || [];
        render();
      })
      .catch(function (err) {
        host.innerHTML = UI.errorHTML(err.message, load);
        UI.showToast(err.message, 'error', 5000);
      });
  }

  /* ------------------------------------------------------------ rendering */

  function render() {
    byId('cnt').textContent = cats.length;
    var host = byId('tbl');

    if (!cats.length) {
      host.innerHTML = UI.emptyHTML('⊞', t('cat.empty.title'), t('cat.empty.sub'));
      return;
    }

    var rows = cats.map(function (c) {
      return '<tr>' +
        '<td><strong>' + UI.esc(c.name) + '</strong></td>' +
        '<td class="dim">' + UI.esc(c.description || '—') + '</td>' +
        '<td>' +
          '<span class="badge-lv b-blue cat-badge">' + UI.esc(I18N.tCount('cat.bookmarksCount', c.bookmarkCount || 0)) + '</span>' +
          '<span class="badge-lv b-muted cat-badge">' + UI.esc(I18N.tCount('cat.notesCount', c.noteCount || 0)) + '</span>' +
        '</td>' +
        '<td class="date-cell">' + UI.fmtDate(c.createdAt) + '</td>' +
        '<td class="act-col">' +
          UI.actionButton(t('common.edit'), 'edit', { id: c.id }) +
          UI.actionButton(t('common.delete'), 'delete', { id: c.id }, 'btn btn-ghost-danger btn-sm') +
        '</td>' +
      '</tr>';
    });

    host.innerHTML = UI.tableHTML(
      [t('common.name'), t('common.description'), t('cat.col.contents'), t('common.created'), t('common.actions')],
      rows,
      t('cat.pageTitle')
    );
  }

  /* ---------------------------------------------------------------- modal */

  function openCreate() {
    editId = null;
    byId('mTitle').textContent = t('cat.newTitle');
    byId('f_name').value = '';
    byId('f_desc').value = '';
    byId('btnSave').textContent = t('common.create');
    UI.hideBanner('m_banner');
    UI.clearAllErrors(byId('modal'));
    modal.show();
    setTimeout(function () { byId('f_name').focus(); }, 250);
  }

  function openEdit(id) {
    var c = cats.filter(function (x) { return x.id === id; })[0];
    if (!c) return;

    editId = id;
    byId('mTitle').textContent = t('cat.editTitle');
    byId('f_name').value = c.name;
    byId('f_desc').value = c.description || '';
    byId('btnSave').textContent = t('common.update');
    UI.hideBanner('m_banner');
    UI.clearAllErrors(byId('modal'));
    modal.show();
    setTimeout(function () { byId('f_name').focus(); }, 250);
  }

  function save() {
    // Guarded before anything is read or sent: rapid Enter/click bursts then
    // collapse into a single request instead of one POST per event.
    return UI.inflight('cat:save', function () {
      UI.clearAllErrors(byId('modal'));
      UI.hideBanner('m_banner');

      var name = byId('f_name').value.trim();
      var description = byId('f_desc').value.trim();

      if (!name) { UI.setFieldError('f_name', t('cat.err.nameRequired')); return; }

      // Snapshot the mode: `editId` may already have changed by the time the
      // response lands (the toast must not report the wrong verb).
      var updating = !!editId;
      var payload = { name: name, description: description };

      return UI.withBusyButton(byId('btnSave'), t('common.loading'), function () {
        var request = updating
          ? API.categories.update(editId, payload)
          : API.categories.create(payload);

        return request
          .then(function () {
            UI.showToast(t(updating ? 'cat.toast.updated' : 'cat.toast.created'));
            modal.hide();
            return load();
          })
          .catch(function (err) {
            UI.showFieldErrors(err.fieldErrors, { Name: 'f_name', name: 'f_name' });
            UI.showBanner('m_banner', err.message);
          });
      });
    });
  }

  function remove(id) {
    var c = cats.filter(function (x) { return x.id === id; })[0];
    if (!c) return Promise.resolve();

    return UI.confirm(t('cat.confirmDelete', { name: c.name }), {
      okText: t('common.delete'),
      title: t('common.confirmTitle')
    }).then(function (yes) {
      if (!yes) return;
      return UI.inflight('cat:del:' + id, function () {
        return API.categories.remove(id)
          .then(function () {
            UI.showToast(t('cat.toast.deleted'));
            return load();
          })
          .catch(function (err) { UI.showToast(err.message, 'error', 5000); });
      });
    });
  }

  /* ----------------------------------------------------------------- boot */

  UI.bootPage({
    active: 'categories.html',
    onRetry: load,
    ready: function () {
      modal = UI.getModal('modal');

      UI.delegateActions({
        'create': openCreate,
        'edit': function (el) { openEdit(parseInt(el.getAttribute('data-id'), 10)); },
        'delete': function (el) { remove(parseInt(el.getAttribute('data-id'), 10)); }
      });

      byId('catForm').addEventListener('submit', function (e) { e.preventDefault(); save(); });

      // No extra Enter handler: the fields live inside a real <form>, so Enter
      // already submits it — and a global handler would also fire while the
      // Cancel button has focus, saving instead of closing.

      return load();
    }
  });
})();
