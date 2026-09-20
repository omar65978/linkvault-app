/**
 * repositories/categories.repo.js — data access for categories.
 *
 * Pure SQL: no HTTP concepts, no validation. Every read that the brief asks to
 * be enriched ("show how many bookmarks and notes each one contains") is done
 * with correlated subqueries so a list is always one round-trip.
 */

const COUNT_COLUMNS = `
  (SELECT COUNT(*) FROM bookmarks b WHERE b.categoryId = c.id) AS bookmarkCount,
  (SELECT COUNT(*) FROM notes n WHERE n.categoryId = c.id)     AS noteCount
`;

export function createCategoryRepo(db) {
  const q = {
    insert: db.prepare(`
      INSERT INTO categories (name, nameKey, description, createdAt)
      VALUES (@name, @nameKey, @description, @createdAt)
    `),
    byId: db.prepare(`
      SELECT c.id, c.name, c.description, c.createdAt, ${COUNT_COLUMNS}
      FROM categories c WHERE c.id = ?
    `),
    byNameKey: db.prepare('SELECT id, name FROM categories WHERE nameKey = ?'),
    all: db.prepare(`
      SELECT c.id, c.name, c.description, c.createdAt, ${COUNT_COLUMNS}
      FROM categories c
      ORDER BY c.name COLLATE NOCASE ASC, c.id ASC
    `),
    update: db.prepare(`
      UPDATE categories
         SET name = @name, nameKey = @nameKey, description = @description
       WHERE id = @id
    `),
    remove: db.prepare('DELETE FROM categories WHERE id = ?'),
    counts: db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM bookmarks WHERE categoryId = ?) AS bookmarks,
        (SELECT COUNT(*) FROM notes     WHERE categoryId = ?) AS notes
    `),
    /** Name taken by a *different* row? (used when updating) */
    byNameKeyExcluding: db.prepare('SELECT id, name FROM categories WHERE nameKey = ? AND id <> ?'),
  };

  return {
    list() {
      return q.all.all();
    },

    findById(id) {
      return q.byId.get(id) || null;
    },

    findByNameKey(nameKey, excludeId = null) {
      return (excludeId === null ? q.byNameKey.get(nameKey) : q.byNameKeyExcluding.get(nameKey, excludeId)) || null;
    },

    /**
     * @returns {{ id:number }} the inserted row's identity
     */
    insert({ name, description, createdAt }) {
      const info = q.insert.run({
        name,
        nameKey: name.toLowerCase(),
        description: description || '',
        createdAt,
      });
      return { id: Number(info.lastInsertRowid) };
    },

    update({ id, name, description }) {
      q.update.run({ id, name, nameKey: name.toLowerCase(), description: description || '' });
    },

    /** @returns {boolean} true when a row was actually deleted */
    delete(id) {
      return q.remove.run(id).changes > 0;
    },

    /** Counts used to explain *why* a delete was refused. */
    contentCounts(id) {
      const row = q.counts.get(id, id);
      return { bookmarks: row?.bookmarks ?? 0, notes: row?.notes ?? 0 };
    },
  };
}

export default createCategoryRepo;
