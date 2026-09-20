/**
 * db/seed.js — sample data for a brand-new database, so the project is
 * "ready to run" with something to look at.
 *
 * Runs only when the database is empty and DB_SEED is not false. Idempotent:
 * it checks before inserting, so running it twice cannot duplicate rows.
 * Can also be invoked directly: `npm run seed --prefix server`.
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import logger from '../logger.js';

const DAY = 86_400_000;

function iso(daysAgo) {
  return new Date(Date.now() - daysAgo * DAY).toISOString();
}

/**
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {{ categories:number, bookmarks:number, notes:number, users:number }}
 */
export function seedDatabase(db) {
  const counts = { categories: 0, bookmarks: 0, notes: 0, users: 0 };

  const existing = db.prepare('SELECT COUNT(*) AS n FROM categories').get().n;
  if (existing > 0) return counts; // already seeded — never duplicate

  db.exec('PRAGMA foreign_keys = ON;');

  const insertCategory = db.prepare(`
    INSERT INTO categories (name, nameKey, description, createdAt)
    VALUES (?, ?, ?, ?)
  `);
  const insertBookmark = db.prepare(`
    INSERT INTO bookmarks (url, urlKey, title, isFavorite, isArchived, categoryId, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertBookmarkNote = db.prepare(`
    INSERT INTO bookmark_notes (content, bookmarkId, createdAt) VALUES (?, ?, ?)
  `);
  const insertNote = db.prepare(`
    INSERT INTO notes (title, content, isPinned, categoryId, createdAt)
    VALUES (?, ?, ?, ?, ?)
  `);

  const categories = [
    ['Development', 'Frameworks, tooling and language references', 40],
    ['Design', 'Typography, colour systems and UI kits', 25],
    ['Reading', 'Long-form articles worth keeping', 9],
    ['Personal', 'Everything that is not work', 4],
  ];

  for (const [name, description, age] of categories) {
    insertCategory.run(name, name.toLowerCase(), description, iso(age));
    counts.categories++;
  }

  const bookmarks = [
    ['https://developer.mozilla.org/', 'MDN Web Docs', 1, 0, 1, 30],
    ['https://getbootstrap.com/docs/5.3/', 'Bootstrap 5.3 documentation', 0, 0, 1, 21],
    ['https://nodejs.org/api/sqlite.html', 'node:sqlite — built-in SQLite in Node', 1, 0, 1, 15],
    ['https://rtlcss.com/', 'RTLCSS — flip stylesheets for RTL', 0, 0, 2, 12],
    ['https://www.smashingmagazine.com/', 'Smashing Magazine', 0, 1, 3, 6],
  ];

  for (const [url, title, fav, arch, categoryId, age] of bookmarks) {
    insertBookmark.run(url, url.toLowerCase(), title, fav, arch, categoryId, iso(age));
    counts.bookmarks++;
  }

  insertBookmarkNote.run('Search is scoped per technology — use the filter in the header.', 1, iso(5));
  insertBookmarkNote.run('The RTL build ships as bootstrap.rtl.min.css; swap the stylesheet, not the classes.', 2, iso(3));
  insertBookmarkNote.run('Experimental in Node 22 — enable with require("node:sqlite").', 3, iso(2));
  counts.notes += 3;

  const notes = [
    ['RTL checklist',
      'Swap margins for logical properties, mirror icons that imply direction, load an Arabic webfont with real weights, and isolate LTR runs (URLs, dates) with unicode-bidi.',
      1, 2, 8],
    ['API contract notes',
      'PATCH /Bookmarks/{id}/favorite toggles with no body. DELETE on a non-empty category returns 409 with an explanation. A bookmark URL is immutable after creation.',
      0, 1, 3],
    ['Ideas backlog',
      'Tag support, import/export as JSON, full-text search across notes and bookmarks, and a weekly digest email.',
      0, 4, 1],
  ];

  for (const [title, content, pinned, categoryId, age] of notes) {
    insertNote.run(title, content, pinned, categoryId, iso(age));
    counts.notes++;
  }

  logger.info('seeded the database with sample data', counts);
  return counts;
}

/* Allow `npm run seed` to populate an existing database file directly. */
const invokedDirectly = process.argv[1]
  && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));

if (invokedDirectly) {
  const { openDatabase, closeDatabase } = await import('./index.js');
  const { db, file } = openDatabase();
  const counts = seedDatabase(db);
  const total = counts.categories + counts.bookmarks + counts.notes;
  logger.info(total ? `seeded ${file}` : `database at ${file} already has data — nothing to do`, counts);
  closeDatabase(db);
}

export default seedDatabase;
