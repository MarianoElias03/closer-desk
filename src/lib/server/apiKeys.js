import { randomBytes, createHash } from 'node:crypto';
import { db } from './db.js';

/**
 * Personal access keys: each account makes its own, to connect its own AI (Claude Desktop, Claude Code,
 * Cursor, n8n...) or a script to Closer Desk's MCP endpoint. A key only ever sees its own account's
 * data, is read only unless made "read and write", and can be deleted any time. Only a hash of the
 * key is kept: the key itself is shown once, when it's made.
 */
db.exec(`CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL DEFAULT 'read',
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS api_keys_user ON api_keys(user_id);`);

const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
export const SCOPES = ['read', 'write'];
const shape = (r) => ({ id: r.id, name: r.name, prefix: r.prefix, scope: r.scope, createdAt: r.created_at, lastUsedAt: r.last_used_at });

export const listKeys = (userId) => db.prepare('SELECT * FROM api_keys WHERE user_id = ? ORDER BY id DESC').all(Number(userId)).map(shape);

/** Make a key. Returns it with the key itself, which is never shown again. */
export function createKey(userId, { name, scope = 'read' } = {}) {
  const nm = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!nm) throw new Error('Give the key a name, like "Claude Desktop"');
  if (!SCOPES.includes(scope)) throw new Error('Pick read only or read and write');
  if (db.prepare('SELECT COUNT(*) n FROM api_keys WHERE user_id = ?').get(Number(userId)).n >= 20) throw new Error('You have 20 keys already. Delete one first.');
  const key = `cd_${randomBytes(24).toString('base64url')}`;
  const id = db
    .prepare('INSERT INTO api_keys(user_id, name, prefix, hash, scope, created_at) VALUES(?, ?, ?, ?, ?, ?)')
    .run(Number(userId), nm, key.slice(0, 7), sha(key), scope, new Date().toISOString()).lastInsertRowid;
  return { ...shape(db.prepare('SELECT * FROM api_keys WHERE id = ?').get(id)), key };
}

export const deleteKey = (userId, id) => db.prepare('DELETE FROM api_keys WHERE id = ? AND user_id = ?').run(Number(id), Number(userId)).changes;

/** The key a request carries, if it's a live one on an account that can still sign in. */
export function keyFor(token) {
  const t = String(token || '');
  if (!/^cd_[\w-]{20,60}$/.test(t)) return null;
  const k = db.prepare('SELECT k.*, u.disabled FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.hash = ?').get(sha(t));
  if (!k || k.disabled) return null;
  // "last used" to the minute is plenty (and saves a write on every call)
  if (!k.last_used_at || Date.now() - Date.parse(k.last_used_at) > 60000) db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(new Date().toISOString(), k.id);
  return k;
}
