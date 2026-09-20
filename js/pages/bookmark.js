/**
 * pages/bookmark.js — single bookmark detail + its annotation notes.
 *
 * Reads ?id= from the query string; redirects to the list when it is missing.
 */
(function () {
  'use strict';

  var byId = UI.byId;

  var BK_ID = parseInt(new URLSearchParams(location.search).get('id'), 10);
  var bk = null;
  var notes = [];
  var noteModal = null;

  /* ----------------------------------------------------------------- load */

  function loadBookmark() {
    byId('detailWrap').innerHTML = UI.spinnerHTML();

    return API.bookmarks.get(BK_ID)
      .then(function (data) {
        bk = data;
        renderDetail();
        byId('notesSection').style.display = '';
        return loadNotes();
      })
      .catch(function (err) {
        byId('detailWrap').innerHTML = UI.errorHTML(err.message, loadBookmark);
      });
  }

  function loadNotes() {
    byId('notesList').innerHTML = UI.spinnerHTML();

    return API.bookmarks.notes(BK_ID)
      .then(function (data) {
        notes = data || [];
        renderNotes();
      })
      .catch(function (err) {
        byId('notesList').innerHTML = UI.errorHTML(err.message, loadNotes);
      });
  }

  /* -------------------------------------------------------------- render */

  function badge(on, onKey, offKey, onClass, offClass) {
    return on
      ? '<span class="badge-lv ' + onClass + '">' + UI.esc(t(onKey)) + '</span>'
      : '<span class="badge-lv ' + offClass + '">' + UI.esc(t(offKey)) + '</span>';
  }

  function row(labelKey, valueHTML) {
    return '<div class="dl-row">' +
      '<span class="dl-lbl">' + UI.esc(t(labelKey)) + '</span>' +
      '<span class="dl-val">' + valueHTML + '</span>' +
      '</div>';
  }

  function renderDetail() {
    document.title = t('app.titleSuffix') + ' — ' + bk.title;

    byId('detailWrap').innerHTML =
      '<article class="detail-card">' +
        '<div class="detail-head">' +
          '<h1 class="detail-title">' + UI.esc(bk.title) + '</h1>' +
          '<div class="detail-tools">' +
            '<button type="button" class="tog' + (bk.isFavorite ? ' on' : '') + '" ' +
              'data-action="toggle-fav" data-i18n-title="bm.toggleFav" ' +
              'title="' + UI.esc(t('bm.toggleFav')) + '" aria-pressed="' + !!bk.isFavorite + '" ' +
              'style="font-size:1.35rem">' + (bk.isFavorite ? '★' : '☆') + '</button>' +
            '<button type="button" class="tog' + (bk.isArchived ? ' on' : '') + '" ' +
              'data-action="toggle-arch" data-i18n-title="bm.toggleArch" ' +
              'title="' + UI.esc(t('bm.toggleArch')) + '" aria-pressed="' + !!bk.isArchived + '" ' +
              'style="font-size:1.15rem">' + (bk.isArchived ? '📦' : '📂') + '</button>' +
            '<button type="button" class="tog" data-action="copy-url" ' +
              'data-i18n-title="bmd.copyUrl" title="' + UI.esc(t('bmd.copyUrl')) + '" ' +
              'style="font-size:1.05rem">⧉</button>' +
          '</div>' +
        '</div>' +

        row('bm.url',
          '<a href="' + UI.esc(bk.url) + '" target="_blank" rel="noopener noreferrer" ' +
          'class="detail-url" data-i18n-title="bmd.openLink">' + UI.esc(bk.url) + '</a>') +
        row('common.category', '<span class="badge-lv b-blue">' + UI.esc(bk.categoryName || '—') + '</span>') +
        row('bmd.label.favorite', badge(bk.isFavorite, 'bmd.favOn', 'bmd.favOff', 'b-yellow', 'b-muted')) +
        row('bmd.label.archived', badge(bk.isArchived, 'bmd.archOn', 'bmd.archOff', 'b-muted', 'b-green')) +
        '<div class="dl-row dl-row-last">' +
          '<span class="dl-lbl">' + UI.esc(t('common.created')) + '</span>' +
          '<span class="dl-val date-cell">' + UI.fmtDate(bk.createdAt) + '</span>' +
        '</div>' +
      '</article>';
  }

  function renderNotes() {
    byId('noteCnt').textContent = notes.length;

    if (!notes.length) {
      byId('notesList').innerHTML = UI.emptyHTML('◈', t('bmd.notesEmpty.title'), t('bmd.notesEmpty.sub'));
      return;
    }

    byId('notesList').innerHTML = notes.map(function (n) {
      return '<div class="note-card">' +
        '<div class="note-main">' +
          '<div class="note-body">' + UI.esc(n.content) + '</div>' +
          '<div class="note-meta">' + UI.fmtDate(n.createdAt) + '</div>' +
        '</div>' +
        '<button type="button" class="btn btn-ghost-danger btn-xs" data-action="delete-note" ' +
          'data-id="' + n.id + '" data-i18n-title="bmd.deleteNote" ' +
          'title="' + UI.esc(t('bmd.deleteNote')) + '" aria-label="' + UI.esc(t('bmd.deleteNote')) + '">✕</button>' +
      '</div>';
    }).join('');
  }

  /* --------------------------------------------------------------- notes */

  function openAddNote() {
    byId('n_content').value = '';
    UI.hideBanner('n_banner');
    UI.clearAllErrors(byId('noteModal'));
    noteModal.show();
    setTimeout(function () { byId('n_content').focus(); }, 250);
  }

  function saveNote() {
    return UI.inflight('note:add', function () {
      UI.clearAllErrors(byId('noteModal'));
      UI.hideBanner('n_banner');

      var content = byId('n_content').value.trim();
      if (!content) { UI.setFieldError('n_content', t('bmd.err.contentRequired')); return; }

      return UI.withBusyButton(byId('btnNote'), t('common.loading'), function () {
        return API.bookmarks.addNote(BK_ID, content)
          .then(function () {
            UI.showToast(t('bmd.toast.noteAdded'));
            noteModal.hide();
            return loadNotes();
          })
          .catch(function (err) {
            UI.showFieldErrors(err.fieldErrors, { Content: 'n_content', content: 'n_content' });
            UI.showBanner('n_banner', err.message);
          });
      });
    });
  }

  function deleteNote(noteId) {
    return UI.confirm(t('bmd.confirmDeleteNote'), {
      okText: t('common.delete'),
      title: t('common.confirmTitle')
    }).then(function (yes) {
      if (!yes) return;
      return UI.inflight('note:del:' + noteId, function () {
        return API.bookmarks.removeNote(BK_ID, noteId)
          .then(function () {
            UI.showToast(t('bmd.toast.noteDeleted'));
            return loadNotes();
          })
          .catch(function (err) { UI.showToast(err.message, 'error'); });
      });
    });
  }

  /* ------------------------------------------------------------- toggles */

  function toggleFavorite() {
    if (UI.isInflight('bm:fav:' + BK_ID)) return;
    UI.inflight('bm:fav:' + BK_ID, function () { return API.bookmarks.toggleFavorite(BK_ID, !bk.isFavorite); })
      .then(function () {
        bk.isFavorite = !bk.isFavorite;
        renderDetail();
        UI.showToast(t(bk.isFavorite ? 'bm.toast.favOn' : 'bm.toast.favOff'), 'info', 2200);
      })
      .catch(function (err) { UI.showToast(err.message, 'error'); });
  }

  function toggleArchived() {
    if (UI.isInflight('bm:arch:' + BK_ID)) return;
    UI.inflight('bm:arch:' + BK_ID, function () { return API.bookmarks.toggleArchived(BK_ID, !bk.isArchived); })
      .then(function () {
        bk.isArchived = !bk.isArchived;
        renderDetail();
        UI.showToast(t(bk.isArchived ? 'bm.toast.archOn' : 'bm.toast.archOff'), 'info', 2200);
      })
      .catch(function (err) { UI.showToast(err.message, 'error'); });
  }

  function copyUrl() {
    var url = bk && bk.url ? bk.url : '';
    if (!url) return;

    var done = function (ok) {
      UI.showToast(t(ok ? 'bmd.copied' : 'bmd.copyFailed'), ok ? 'success' : 'error', 2200);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { done(true); }, function () { done(false); });
      return;
    }
    // Fallback for non-secure contexts (http:// previews).
    var ta = document.createElement('textarea');
    ta.value = url;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    done(ok);
  }

  /* ---------------------------------------------------------------- boot */

  if (!BK_ID) {
    // No id → nothing to show; go back to the list without rendering a shell.
    window.location.replace('bookmarks.html');
    return;
  }

  UI.bootPage({
    active: 'bookmarks.html',
    onRetry: loadBookmark,
    ready: function () {
      noteModal = UI.getModal('noteModal');

      UI.delegateActions({
        'add-note': openAddNote,
        'delete-note': function (el) { deleteNote(parseInt(el.getAttribute('data-id'), 10)); },
        'toggle-fav': toggleFavorite,
        'toggle-arch': toggleArchived,
        'copy-url': copyUrl
      });

      byId('noteForm').addEventListener('submit', function (e) { e.preventDefault(); saveNote(); });

      return loadBookmark();
    }
  });
})();
