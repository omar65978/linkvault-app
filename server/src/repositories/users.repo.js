/**
 * repositories/users.repo.js — the sign-in table the shipped front-end needs.
 *
 * The requirements brief defines no authenticated resources, so this exists
 * purely to let the UI's Register / Sign In flow work against a real backend.
 * Passwords are stored salted with scrypt — never in plain text.
 */
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const KEY_LENGTH = 64;

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(String(password), salt, KEY_LENGTH).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password, storedHash, salt) {
  try {
    const candidate = scryptSync(String(password), salt, KEY_LENGTH);
    const stored = Buffer.from(storedHash, 'hex');
    return candidate.length === stored.length && timingSafeEqual(candidate, stored);
  } catch {
    return false;
  }
}

export function createUserRepo(db) {
  const q = {
    insert: db.prepare(`
      INSERT INTO users (firstName, lastName, email, emailKey, passwordHash, passwordSalt, createdAt)
      VALUES (@firstName, @lastName, @email, @emailKey, @passwordHash, @passwordSalt, @createdAt)
    `),
    byEmailKey: db.prepare(`
      SELECT id, firstName, lastName, email, passwordHash, passwordSalt, createdAt
      FROM users WHERE emailKey = ?
    `),
    byId: db.prepare('SELECT id, firstName, lastName, email, createdAt FROM users WHERE id = ?'),
    count: db.prepare('SELECT COUNT(*) AS n FROM users'),
  };

  return {
    findByEmail(email) {
      return q.byEmailKey.get(String(email).trim().toLowerCase()) || null;
    },
    findById(id) {
      return q.byId.get(id) || null;
    },
    create({ firstName, lastName, email, password, createdAt }) {
      const { hash, salt } = hashPassword(password);
      const info = q.insert.run({
        firstName,
        lastName,
        email,
        emailKey: email.toLowerCase(),
        passwordHash: hash,
        passwordSalt: salt,
        createdAt,
      });
      return { id: Number(info.lastInsertRowid) };
    },
    count() {
      return q.count.get().n;
    },
    verifyPassword,
  };
}

export default createUserRepo;
