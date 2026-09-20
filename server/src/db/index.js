/**
 * db/index.js — SQLite schema and connection handling (node:sqlite, built in).
 *
 * The schema encodes the brief's rules at the database level too, so they hold
 * even if a caller bypasses the service layer:
 *
 *   • category names unique case-insensitively      → UNIQUE(nameKey)
 *   • bookmark URLs unique across the whole system   → UNIQUE(urlKey)
 *   • a category holding content cannot be deleted   → ON DELETE RESTRICT
 *   • deleting a bookmark deletes its annotations    → ON DELETE CASCADE
 *
 * `nameKey` / `urlKey` hold the lower-cased value, which is how SQLite gives us
 * a reliable case-insensitive UNIQUE without depending on COLLATE NOCASE
 * quirks for non-ASCII text.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import config from '../config.js';
import logger from '../logger.js';

export const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  nameKey     TEXT    NOT NULL,
  description TEXT    NOT NULL DEFAULT '',
  createdAt   TEXT    NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_categories_nameKey ON categories(nameKey);

CREATE TABLE IF NOT EXISTS bookmarks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  url         TEXT    NOT NULL,
  urlKey      TEXT    NOT NULL,
  title       TEXT    NOT NULL,
  isFavorite  INTEGER NOT NULL DEFAULT 0,
  isArchived  INTEGER NOT NULL DEFAULT 0,
  categoryId  INTEGER NOT NULL,
  createdAt   TEXT    NOT NULL,
  FOREIGN KEY (categoryId) REFERENCES categories(id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_bookmarks_urlKey ON bookmarks(urlKey);
CREATE INDEX IF NOT EXISTS ix_bookmarks_categoryId ON bookmarks(categoryId);
CREATE INDEX IF NOT EXISTS ix_bookmarks_flags ON bookmarks(isFavorite, isArchived);

CREATE TABLE IF NOT EXISTS bookmark_notes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  content    TEXT    NOT NULL,
  bookmarkId INTEGER NOT NULL,
  createdAt  TEXT    NOT NULL,
  FOREIGN KEY (bookmarkId) REFERENCES bookmarks(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_bookmark_notes_bookmarkId ON bookmark_notes(bookmarkId);

CREATE TABLE IF NOT EXISTS notes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT    NOT NULL,
  content    TEXT    NOT NULL,
  isPinned   INTEGER NOT NULL DEFAULT 0,
  categoryId INTEGER NOT NULL,
  createdAt  TEXT    NOT NULL,
  FOREIGN KEY (categoryId) REFERENCES categories(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS ix_notes_categoryId ON notes(categoryId);
CREATE INDEX IF NOT EXISTS ix_notes_isPinned ON notes(isPinned);

-- Present only because the shipped front-end signs in; the requirements brief
-- itself defines no authenticated resources.
CREATE TABLE IF NOT EXISTS users (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  firstName    TEXT NOT NULL,
  lastName     TEXT NOT NULL,
  email        TEXT NOT NULL,
  emailKey     TEXT NOT NULL,
  passwordHash TEXT NOT NULL,
  passwordSalt TEXT NOT NULL,
  createdAt    TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_emailKey ON users(emailKey);
`;

/**
 * @param {object} [options] { file, seed } — defaults come from config.
 * @returns {{ db: DatabaseSync, file: string, created: boolean }}
 */
export function openDatabase(options = {}) {
  const file = options.file ?? config.db.file;
  const isMemory = file === ':memory:';

  if (!isMemory) {
    mkdirSync(dirname(file), { recursive: true });
  }

  const db = new DatabaseSync(file);
  // node:sqlite defaults to safe-integers off; keep numbers as JS numbers but
  // make sure foreign keys are enforced (SQLite ships them disabled).
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);

  const created = isMemory
    ? true
    : db.prepare('SELECT COUNT(*) AS n FROM categories').get().n === 0
      && db.prepare('SELECT COUNT(*) AS n FROM bookmarks').get().n === 0;

  if (!isMemory) logger.debug(`database ready at ${file}`);
  return { db, file, created };
}

export function closeDatabase(db) {
  try { db.close(); } catch { /* already closed */ }
}

/** SQLite stores booleans as 0/1 — the API must return real booleans. */
export const toBool = (n) => !!n;
export const fromBool = (b) => (b ? 1 : 0);

export default openDatabase;
