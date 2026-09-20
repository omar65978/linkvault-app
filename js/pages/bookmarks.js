/**
 * pages/bookmarks.js — list, filter, create, edit, favourite/archive, delete.
 */
(function () {
  'use strict';

  var byId = UI.byId;

  var bks = [];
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

    return API.bookmarks.list(currentParams)
      .then(function (data) {
        bks = data || [];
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
    if (byId('fFav').checked) p.set('isFavorite', 'true');
    if (byId('fArch').checked) p.set('isArchived', 'true');
    return load(p.toString());
  }

  function clearFilters() {
    byId('fCat').value = '';
    byId('fQ').value = '';
    byId('fFav').checked = false;
    byId('fArch').checked = false;
    return load('');
  }

  /* ------------------------------------------------------------ rendering */

  function categoryName(b) {
    if (b.categoryName) return b.categoryName;
    var found = cats.filter(function (c) { return c.id === b.categoryId; })[0];
    return found ? found.name : '—';
  }

  function render() {
    byId('cnt').textContent = bks.length;
    var host = byId('tbl');

    if (!bks.length) {
      host.innerHTML = UI.emptyHTML('⊕', t('bm.empty.title'), t('bm.empty.sub'));
      return;
    }

    var rows = bks.map(function (b) {
      return '<tr>' +
        '<td>' +
          '<div class="cell-title">' + UI.esc(b.title) + '</div>' +
          '<a href="' + UI.esc(b.url) + '" target="_blank" rel="noopener noreferrer" ' +
            'class="url-link" title="' + UI.esc(b.url) + '">' + UI.esc(b.url) + '</a>' +
        '</td>' +
        '<td><span class="badge-lv b-blue">' + UI.esc(categoryName(b)) + '</span></td>' +
        '<td><button type="button" class="tog' + (b.isFavorite ? ' on' : '') + '" ' +
          'data-action="toggle-fav" data-id="' + b.id + '" data-i18n-title="bm.toggleFav" ' +
          'title="' + UI.esc(t('bm.toggleFav')) + '" aria-pressed="' + (!!b.isFavorite) + '">' +
          (b.isFavorite ? '★' : '☆') + '</button></td>' +
        '<td><button type="button" class="tog' + (b.isArchived ? ' on' : '') + '" ' +
          'data-action="toggle-arch" data-id="' + b.id + '" data-i18n-title="bm.toggleArch" ' +
          'title="' + UI.esc(t('bm.toggleArch')) + '" aria-pressed="' + (!!b.isArchived) + '">' +
          (b.isArchived ? '📦' : '📂') + '</button></td>' +
        '<td class="date-cell">' + UI.fmtDate(b.createdAt) + '</td>' +
        '<td class="act-col">' +
          '<a href="bookmark.html?id=' + b.id + '" class="btn btn-secondary btn-sm">' + UI.esc(t('common.view')) + '</a>' +
          UI.actionButton(t('common.edit'), 'edit', { id: b.id }) +
          UI.actionButton(t('common.delete'), 'delete', { id: b.id }, 'btn btn-ghost-danger btn-sm') +
        '</td>' +
      '</tr>';
    });

    host.innerHTML = UI.tableHTML(
      [t('bm.col.titleUrl'), t('common.category'), t('bm.col.fav'), t('bm.col.arch'), t('common.created'), t('common.actions')],
      rows,
      t('bm.pageTitle')
    );
  }

  /* ---------------------------------------------------------------- modal */

  function openCreate() {
    if (!cats.length) {
      UI.showToast(t('bm.err.categoryRequired'), 'warning');
      return;
    }
    editId = null;
    byId('mTitle').textContent = t('bm.newTitle');
    byId('f_url').value = '';
    byId('f_title').value = '';
    byId('f_cat').selectedIndex = 0;
    byId('urlRow').style.display = '';
    byId('f_url').disabled = false;
    byId('urlLockNote').style.display = 'none';
    byId('btnSave').textContent = t('common.create');
    UI.hideBanner('m_banner');
    UI.clearAllErrors(byId('modal'));
    modal.show();
    setTimeout(function () { byId('f_url').focus(); }, 250);
  }

  function openEdit(id) {
    var b = bks.filter(function (x) { return x.id === id; })[0];
    if (!b) return;

    editId = id;
    byId('mTitle').textContent = t('bm.editTitle');
    byId('f_title').value = b.title;
    byId('f_url').value = b.url;
    byId('f_url').disabled = true;          // the URL is immutable after creation
    byId('urlRow').style.display = '';
    byId('urlLockNote').style.display = '';
    byId('f_cat').value = String(b.categoryId);
    byId('btnSave').textContent = t('common.update');
    UI.hideBanner('m_banner');
    UI.clearAllErrors(byId('modal'));
    modal.show();
    setTimeout(function () { byId('f_title').focus(); }, 250);
  }

  function validateForm() {
    var ok = true;
    if (!editId) {
      var url = byId('f_url').value.trim();
      if (!url) { UI.setFieldError('f_url', t('bm.err.urlRequired')); ok = false; }
      else if (!/^https?:\/\/.+/i.test(url)) { UI.setFieldError('f_url', t('bm.err.urlInvalid')); ok = false; }
    }
    if (!byId('f_title').value.trim()) { UI.setFieldError('f_title', t('bm.err.titleRequired')); ok = false; }
    if (!parseInt(byId('f_cat').value, 10)) { UI.setFieldError('f_cat', t('bm.err.categoryRequired')); ok = false; }
    return ok;
  }

  function save() {
    return UI.inflight('bm:save', function () {
      UI.clearAllErrors(byId('modal'));
      UI.hideBanner('m_banner');
      if (!validateForm()) return;

      var title = byId('f_title').value.trim();
      var catId = parseInt(byId('f_cat').value, 10);
      var updating = !!editId;

      return UI.withBusyButton(byId('btnSave'), t('common.loading'), function () {
        var request;
        if (updating) {
          var existing = find(editId) || {};
          request = API.bookmarks.update(editId, {
            url: existing.url,
            title: title,
            categoryId: catId,
            isFavorite: !!existing.isFavorite,
            isArchived: !!existing.isArchived
          });
        } else {
          request = API.bookmarks.create({
            url: byId('f_url').value.trim(),
            title: title,
            categoryId: catId
          });
        }

        return request
          .then(function () {
            UI.showToast(t(updating ? 'bm.toast.updated' : 'bm.toast.created'));
            modal.hide();
            return load();
          })
          .catch(function (err) {
            UI.showFieldErrors(err.fieldErrors, {
              Url: 'f_url', url: 'f_url',
              Title: 'f_title', title: 'f_title',
              CategoryId: 'f_cat', categoryId: 'f_cat'
            });
            UI.showBanner('m_banner', err.message);
          });
      });
    });
  }

  /* -------------------------------------------------------------- toggles */

  function find(id) { return bks.filter(function (x) { return x.id === id; })[0]; }

  function toggleFavorite(id) {
    var row = find(id);
    if (!row || UI.isInflight('bm:fav:' + id)) return;
    UI.inflight('bm:fav:' + id, function () { return API.bookmarks.toggleFavorite(id, !row.isFavorite); })
      .then(function () {
        row.isFavorite = !row.isFavorite;
        render();
        UI.showToast(t(row.isFavorite ? 'bm.toast.favOn' : 'bm.toast.favOff'), 'info', 2000);
      })
      .catch(function (err) { UI.showToast(err.message, 'error'); });
  }

  function toggleArchived(id) {
    var row = find(id);
    if (!row || UI.isInflight('bm:arch:' + id)) return;
    UI.inflight('bm:arch:' + id, function () { return API.bookmarks.toggleArchived(id, !row.isArchived); })
      .then(function () {
        row.isArchived = !row.isArchived;
        render();
        UI.showToast(t(row.isArchived ? 'bm.toast.archOn' : 'bm.toast.archOff'), 'info', 2000);
      })
      .catch(function (err) { UI.showToast(err.message, 'error'); });
  }

  function remove(id) {
    var row = find(id);
    if (!row) return Promise.resolve();

    return UI.confirm(t('bm.confirmDelete', { name: row.title }), {
      okText: t('common.delete'),
      title: t('common.confirmTitle')
    }).then(function (yes) {
      if (!yes) return;
      return UI.inflight('bm:del:' + id, function () {
        return API.bookmarks.remove(id)
          .then(function () {
            UI.showToast(t('bm.toast.deleted'));
            return load();
          })
          .catch(function (err) { UI.showToast(err.message, 'error', 5000); });
      });
    });
  }

  /* ----------------------------------------------------------------- boot */

  UI.bootPage({
    active: 'bookmarks.html',
    onRetry: function () { load(); },
    ready: function () {
      modal = UI.getModal('modal');

      UI.delegateActions({
        'create': openCreate,
        'edit': function (el) { openEdit(parseInt(el.getAttribute('data-id'), 10)); },
        'delete': function (el) { remove(parseInt(el.getAttribute('data-id'), 10)); },
        'toggle-fav': function (el) { toggleFavorite(parseInt(el.getAttribute('data-id'), 10)); },
        'toggle-arch': function (el) { toggleArchived(parseInt(el.getAttribute('data-id'), 10)); },
        'clear-filters': clearFilters
      });

      byId('filterForm').addEventListener('submit', function (e) { e.preventDefault(); applyFilters(); });
      byId('bmForm').addEventListener('submit', function (e) { e.preventDefault(); save(); });

      // Keyboard: “n” opens the create modal, “/” focuses search.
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
