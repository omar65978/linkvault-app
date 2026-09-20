/**
 * repositories/notes.repo.js — data access for standalone notes.
 *
 * "When viewing a note, show the category name" is satisfied by a LEFT JOIN so
 * the API never has to make a second query per row.
 */
import { filterClause } from '../validators.js';

const COLUMNS = `
  n.id, n.title, n.content, n.isPinned, n.categoryId, n.createdAt,
  c.name AS categoryName
`;

export function createNoteRepo(db) {
  const q = {
    insert: db.prepare(`
      INSERT INTO notes (title, content, isPinned, categoryId, createdAt)
      VALUES (@title, @content, @isPinned, @categoryId, @createdAt)
    `),
    byId: db.prepare(`
      SELECT ${COLUMNS}
      FROM notes n LEFT JOIN categories c ON c.id = n.categoryId
      WHERE n.id = ?
    `),
    update: db.prepare(`
      UPDATE notes
         SET title = @title, content = @content, categoryId = @categoryId
       WHERE id = @id
    `),
    setPinned: db.prepare('UPDATE notes SET isPinned = ? WHERE id = ?'),
    remove: db.prepare('DELETE FROM notes WHERE id = ?'),
    categoryExists: db.prepare('SELECT 1 FROM categories WHERE id = ?'),
  };

  const shape = (row) => row && ({
    id: row.id,
    title: row.title,
    content: row.content,
    isPinned: !!row.isPinned,
    categoryId: row.categoryId,
    categoryName: row.categoryName ?? null,
    createdAt: row.createdAt,
  });

  return {
    list(filters = {}) {
      const { sql, params } = filterClause(filters, {
        table: 'n.',
        columns: ['title', 'content'],
      });
      const rows = db.prepare(`
        SELECT ${COLUMNS}
        FROM notes n LEFT JOIN categories c ON c.id = n.categoryId
        ${sql}
        ORDER BY n.isPinned DESC, n.createdAt DESC, n.id DESC
      `).all(params);
      return rows.map(shape);
    },

    findById(id) {
      return shape(q.byId.get(id));
    },

    categoryExists(categoryId) {
      return !!q.categoryExists.get(categoryId);
    },

    insert({ title, content, isPinned, categoryId, createdAt }) {
      const info = q.insert.run({
        title,
        content,
        isPinned: isPinned ? 1 : 0,
        categoryId,
        createdAt,
      });
      return { id: Number(info.lastInsertRowid) };
    },

    update({ id, title, content, categoryId }) {
      q.update.run({ id, title, content, categoryId });
    },

    /** Set `isPinned` — to `value` when given, otherwise flip it. */
    togglePinned(id, value) {
      const row = q.byId.get(id);
      if (!row) return null;
      const next = value === undefined ? !row.isPinned : !!value;
      q.setPinned.run(next ? 1 : 0, id);
      return next;
    },

    delete(id) {
      return q.remove.run(id).changes > 0;
    },
  };
}

export default createNoteRepo;
