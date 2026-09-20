/**
 * repositories/bookmarks.repo.js — data access for bookmarks and their
 * annotation notes.
 *
 * Annotation notes are only ever reachable through a bookmark id, which the
 * brief requires ("always accessed through their parent bookmark"). The queries
 * here make the cross-bookmark case structurally impossible: every note lookup
 * is keyed on (bookmarkId, noteId), never on noteId alone.
 */
import { filterClause } from '../validators.js';

const DETAIL_COLUMNS = `
  b.id, b.url, b.title,
  b.isFavorite, b.isArchived,
  b.categoryId, b.createdAt,
  c.name AS categoryName
`;

export function createBookmarkRepo(db) {
  const q = {
    insert: db.prepare(`
      INSERT INTO bookmarks (url, urlKey, title, isFavorite, isArchived, categoryId, createdAt)
      VALUES (@url, @urlKey, @title, @isFavorite, @isArchived, @categoryId, @createdAt)
    `),
    byId: db.prepare(`
      SELECT ${DETAIL_COLUMNS},
             (SELECT COUNT(*) FROM bookmark_notes bn WHERE bn.bookmarkId = b.id) AS noteCount
      FROM bookmarks b
      LEFT JOIN categories c ON c.id = b.categoryId
      WHERE b.id = ?
    `),
    byUrlKey: db.prepare('SELECT id, title FROM bookmarks WHERE urlKey = ?'),
    byUrlKeyExcluding: db.prepare('SELECT id, title FROM bookmarks WHERE urlKey = ? AND id <> ?'),
    update: db.prepare(`
      UPDATE bookmarks
         SET title = @title, categoryId = @categoryId
       WHERE id = @id
    `),
    updateFlag: db.prepare('UPDATE bookmarks SET isFavorite = ?, isArchived = ? WHERE id = ?'),
    remove: db.prepare('DELETE FROM bookmarks WHERE id = ?'),
    categoryExists: db.prepare('SELECT 1 FROM categories WHERE id = ?'),

    /* ---- annotation notes ---- */
    bookmarkExists: db.prepare('SELECT 1 FROM bookmarks WHERE id = ?'),
    notesByBookmark: db.prepare(`
      SELECT id, content, bookmarkId, createdAt
      FROM bookmark_notes
      WHERE bookmarkId = ?
      ORDER BY createdAt DESC, id DESC
    `),
    noteByIdAndBookmark: db.prepare(`
      SELECT id, content, bookmarkId, createdAt
      FROM bookmark_notes
      WHERE id = ? AND bookmarkId = ?
    `),
    insertNote: db.prepare(`
      INSERT INTO bookmark_notes (content, bookmarkId, createdAt)
      VALUES (@content, @bookmarkId, @createdAt)
    `),
    removeNote: db.prepare('DELETE FROM bookmark_notes WHERE id = ? AND bookmarkId = ?'),
    countNotes: db.prepare('SELECT COUNT(*) AS n FROM bookmark_notes WHERE bookmarkId = ?'),
  };

  /** Boolean flags come back as 0/1 from SQLite; the API returns real booleans. */
  function shape(row) {
    if (!row) return null;
    return {
      id: row.id,
      url: row.url,
      title: row.title,
      isFavorite: !!row.isFavorite,
      isArchived: !!row.isArchived,
      categoryId: row.categoryId,
      categoryName: row.categoryName ?? null,
      createdAt: row.createdAt,
      ...(row.noteCount === undefined ? {} : { noteCount: row.noteCount }),
    };
  }

  return {
    /* ------------------------------------------------------- bookmarks */

    list(filters = {}) {
      const { sql, params } = filterClause(filters, {
        table: 'b.',
        columns: ['title', 'url'],
      });
      const rows = db.prepare(`
        SELECT ${DETAIL_COLUMNS}
        FROM bookmarks b
        LEFT JOIN categories c ON c.id = b.categoryId
        ${sql}
        ORDER BY b.createdAt DESC, b.id DESC
      `).all(params);
      return rows.map(shape);
    },

    findById(id) {
      return shape(q.byId.get(id));
    },

    findByUrlKey(urlKey, excludeId = null) {
      return (excludeId === null ? q.byUrlKey.get(urlKey) : q.byUrlKeyExcluding.get(urlKey, excludeId)) || null;
    },

    categoryExists(categoryId) {
      return !!q.categoryExists.get(categoryId);
    },

    insert({ url, title, isFavorite, isArchived, categoryId, createdAt }) {
      const info = q.insert.run({
        url,
        urlKey: url.toLowerCase(),
        title,
        isFavorite: isFavorite ? 1 : 0,
        isArchived: isArchived ? 1 : 0,
        categoryId,
        createdAt,
      });
      return { id: Number(info.lastInsertRowid) };
    },

    /**
     * Update title + category only. The URL is deliberately absent: the brief
     * says it cannot be changed after creation.
     */
    update({ id, title, categoryId }) {
      q.update.run({ id, title, categoryId });
    },

    /**
     * Set one flag — to `value` when given, otherwise flip it — and return the
     * new value read back from the row.
     */
    setFlag(id, flag, value) {
      const row = q.byId.get(id);
      if (!row) return null;
      const current = flag === 'isFavorite' ? !!row.isFavorite : !!row.isArchived;
      const next = value === undefined ? !current : !!value;
      q.updateFlag.run(
        flag === 'isFavorite' ? (next ? 1 : 0) : row.isFavorite,
        flag === 'isArchived' ? (next ? 1 : 0) : row.isArchived,
        id,
      );
      return next;
    },

    delete(id) {
      return q.remove.run(id).changes > 0;
    },

    /* ------------------------------------------------- annotation notes */

    bookmarkExists(bookmarkId) {
      return !!q.bookmarkExists.get(bookmarkId);
    },

    listNotes(bookmarkId) {
      return q.notesByBookmark.all(bookmarkId);
    },

    /** Ownership is part of the key — a note id from another bookmark is null. */
    findNote(bookmarkId, noteId) {
      return q.noteByIdAndBookmark.get(noteId, bookmarkId) || null;
    },

    addNote({ bookmarkId, content, createdAt }) {
      const info = q.insertNote.run({ content, bookmarkId, createdAt });
      const id = Number(info.lastInsertRowid);
      return q.noteByIdAndBookmark.get(id, bookmarkId);
    },

    deleteNote(bookmarkId, noteId) {
      return q.removeNote.run(noteId, bookmarkId).changes > 0;
    },

    countNotes(bookmarkId) {
      return q.countNotes.get(bookmarkId)?.n ?? 0;
    },
  };
}

export default createBookmarkRepo;
