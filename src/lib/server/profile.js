import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db } from './db.js';

/**
 * Your profile: the name people see, a short bio, and a picture: a photo you upload, or else an icon
 * and colour you pick. Shown in the sidebar's bottom-left corner. Photos are kept in DATA_DIR/avatars
 * (the browser shrinks them to 256x256 before they're sent).
 */
const col = (c) => db.prepare('PRAGMA table_info(users)').all().some((x) => x.name === c);
if (!col('bio')) db.exec("ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''");
if (!col('avatar')) db.exec('ALTER TABLE users ADD COLUMN avatar TEXT');
if (!col('avatar_icon')) db.exec('ALTER TABLE users ADD COLUMN avatar_icon TEXT');
if (!col('avatar_color')) db.exec('ALTER TABLE users ADD COLUMN avatar_color TEXT');
if (!col('avatar_at')) db.exec('ALTER TABLE users ADD COLUMN avatar_at TEXT');

const DIR = path.join(process.env.DATA_DIR || path.resolve('data'), 'avatars');
export const ICONS = ['spark', 'phone', 'handshake', 'trophy', 'bolt', 'chart', 'users', 'calendar', 'record', 'layers', 'dollar', 'today'];
export const COLORS = ['#2563eb', '#c2410c', '#15803d', '#7c3aed', '#be185d', '#0f766e', '#b45309', '#334155'];
const MAX = 2 * 1024 * 1024;

/** What the app shows for someone: name, bio, and their photo (url) or icon and colour. */
export function profileOf(userId) {
  const u = db.prepare('SELECT id, username, name, bio, avatar, avatar_icon, avatar_color, avatar_at FROM users WHERE id = ?').get(Number(userId));
  if (!u) return null;
  return {
    username: u.username,
    name: u.name || '',
    bio: u.bio || '',
    photo: u.avatar ? `/api/avatars/${u.id}?v=${encodeURIComponent(u.avatar_at || '')}` : null,
    icon: ICONS.includes(u.avatar_icon) ? u.avatar_icon : null,
    color: COLORS.includes(u.avatar_color) ? u.avatar_color : COLORS[u.id % COLORS.length]
  };
}

export function saveProfile(userId, b = {}) {
  const sets = {};
  if ('name' in b) sets.name = String(b.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if ('bio' in b) sets.bio = String(b.bio ?? '').trim().slice(0, 300);
  if ('icon' in b) sets.avatar_icon = b.icon == null || b.icon === '' ? null : ICONS.includes(b.icon) ? b.icon : (() => { throw new Error('Pick one of the icons'); })();
  if ('color' in b) sets.avatar_color = COLORS.includes(b.color) ? b.color : (() => { throw new Error('Pick one of the colours'); })();
  const keys = Object.keys(sets);
  if (keys.length) db.prepare(`UPDATE users SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ ...sets, id: Number(userId) });
  return profileOf(userId);
}

/** A photo (JPEG, PNG or WebP, up to 2 MB). Replaces the one you had. */
export function savePhoto(userId, buf) {
  if (!buf?.length) throw new Error('Pick a photo');
  if (buf.length > MAX) throw new Error('That photo is over 2 MB');
  const b = buf.subarray(0, 12);
  const ext = b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b.toString('latin1', 1, 4) === 'PNG' ? 'png' : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : null;
  if (!ext) throw new Error('That isn\'t a JPEG, PNG or WebP photo');
  fs.mkdirSync(DIR, { recursive: true });
  const file = `${crypto.randomBytes(10).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(DIR, file), buf);
  const old = db.prepare('SELECT avatar FROM users WHERE id = ?').get(Number(userId))?.avatar;
  db.prepare('UPDATE users SET avatar = ?, avatar_at = ? WHERE id = ?').run(file, new Date().toISOString(), Number(userId));
  if (old) fs.rmSync(path.join(DIR, path.basename(old)), { force: true });
  return profileOf(userId);
}

export function removePhoto(userId) {
  const old = db.prepare('SELECT avatar FROM users WHERE id = ?').get(Number(userId))?.avatar;
  db.prepare('UPDATE users SET avatar = NULL, avatar_at = ? WHERE id = ?').run(new Date().toISOString(), Number(userId));
  if (old) fs.rmSync(path.join(DIR, path.basename(old)), { force: true });
  return profileOf(userId);
}

/** The photo file to send, or null. */
export function photoFile(userId) {
  const f = db.prepare('SELECT avatar FROM users WHERE id = ?').get(Number(userId))?.avatar;
  if (!f) return null;
  const p = path.join(DIR, path.basename(f));
  return fs.existsSync(p) ? { path: p, type: f.endsWith('.png') ? 'image/png' : f.endsWith('.webp') ? 'image/webp' : 'image/jpeg' } : null;
}
