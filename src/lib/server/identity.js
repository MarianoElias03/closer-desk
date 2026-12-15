import { db } from './db.js';

/**
 * Who someone is on Closer Desk:
 * - a username they pick. It's public: it's how people find you, now and on a future global feed. You
 *   can also sign in with it.
 * - a first and last name. Only people in a team with you see these, and can search for you by them.
 *
 * Every account sets these once (new sign-ups on the form; Google sign-ups and accounts from before
 * this, on the welcome page). users.name keeps "First Last" so the rest of the app shows it as before.
 */
// (its columns are added in auth.js, right after the users table)

const RESERVED = new Set(
  'admin administrator root system support help closerdesk closer-desk closer_desk chiaro chiaro-studios api mcp login signup sign-up register settings dashboard teams team reporting offers leads calls docs about terms privacy owner moderator mod staff official null undefined me you everyone'.split(
    ' '
  )
);

/** A username as typed, cleaned: 3 to 30 letters, numbers, dots and underscores; not starting or ending with a dot. */
export function cleanUsername(u) {
  const v = String(u ?? '').trim().replace(/^@/, '').toLowerCase();
  if (v.length < 3) throw new Error('Pick a username of at least 3 characters');
  if (v.length > 30) throw new Error('Usernames are 30 characters at most');
  if (!/^[a-z0-9._]+$/.test(v)) throw new Error('Use letters, numbers, dots and underscores only');
  if (/^\.|\.$|\.\./.test(v)) throw new Error("A username can't start or end with a dot, or have two in a row");
  if (/^\d+$/.test(v)) throw new Error('Add at least one letter');
  if (RESERVED.has(v)) throw new Error('That username is taken');
  return v;
}
/** Whether a username can be had (by this account, if it's already theirs). */
export function usernameFree(u, exceptId = null) {
  let v;
  try {
    v = cleanUsername(u);
  } catch (e) {
    return { ok: false, why: e.message };
  }
  const row = db.prepare('SELECT id FROM users WHERE username = ?').get(v);
  return row && row.id !== Number(exceptId) ? { ok: false, why: 'That username is taken' } : { ok: true, username: v };
}
const cleanName = (n, what) => {
  const v = String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!v) throw new Error(`Add your ${what}`);
  return v;
};
export const cleanNames = (first, last) => ({ first: cleanName(first, 'first name'), last: cleanName(last, 'last name') });

/** Set (or change) your username and names. */
export function setIdentity(userId, { first, last, username }) {
  const n = cleanNames(first, last);
  const free = usernameFree(username, userId);
  if (!free.ok) throw new Error(free.why);
  db.prepare('UPDATE users SET first_name = ?, last_name = ?, name = ?, username = ?, profile_done = 1 WHERE id = ?').run(n.first, n.last, `${n.first} ${n.last}`, free.username, Number(userId));
  return identityOf(userId);
}

/** Your username and names, for the welcome page and Edit profile. Older accounts get their name split as a start. */
export function identityOf(userId) {
  const u = db.prepare('SELECT username, name, first_name, last_name, profile_done FROM users WHERE id = ?').get(Number(userId));
  if (!u) return null;
  const parts = String(u.name || '').trim().split(/\s+/);
  return {
    username: u.username,
    first: u.first_name || (u.profile_done ? '' : parts[0] || ''),
    last: u.last_name || (u.profile_done ? '' : parts.slice(1).join(' ')),
    done: !!u.profile_done
  };
}
