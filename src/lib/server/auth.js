import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { db, adoptUnowned, ownerId } from './db.js';
import { cleanNames, usernameFree } from './identity.js';

/**
 * Accounts and sign-in. One or more users with a username and password (scrypt hash, never stored in
 * plain text). Signing in issues a session: a random token, stored only as its sha256, that works as the
 * `cd_session` cookie (website, and the Android app's web screens) or as `Authorization: Bearer <token>`
 * (the Android app's own calls). Each session is one device and can be signed out on its own.
 *
 * The very first account is created from the sign-in page, which only offers that while there are no
 * users at all.
 */

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pw_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,          -- sha256 of the token
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_seen TEXT NOT NULL
);
`);

// More than one closer: the first account is the admin (and owns everything from before accounts were
// separate). Others join with a single-use invite link the admin makes. An admin can disable an account
// and, for support, open the app as another user ("view as"), which is written to the admin log.
const col = (t, c) => db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c);
if (!col('users', 'is_admin')) db.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0');
if (!col('users', 'disabled')) db.exec('ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0');
if (!col('users', 'name')) db.exec("ALTER TABLE users ADD COLUMN name TEXT NOT NULL DEFAULT ''");
if (!col('sessions', 'view_as')) db.exec('ALTER TABLE sessions ADD COLUMN view_as INTEGER');
// email: how people sign up, sign in and get back in. email_verified_at is set once they enter the code we
// sent; pending_email is a new address waiting for its code (the old one keeps working until then).
if (!col('users', 'email')) db.exec('ALTER TABLE users ADD COLUMN email TEXT COLLATE NOCASE');
if (!col('users', 'email_verified_at')) db.exec('ALTER TABLE users ADD COLUMN email_verified_at TEXT');
if (!col('users', 'pending_email')) db.exec('ALTER TABLE users ADD COLUMN pending_email TEXT COLLATE NOCASE');
// a username you pick (public) and your first and last name (teammates only); see identity.js
if (!col('users', 'first_name')) db.exec("ALTER TABLE users ADD COLUMN first_name TEXT NOT NULL DEFAULT ''");
if (!col('users', 'last_name')) db.exec("ALTER TABLE users ADD COLUMN last_name TEXT NOT NULL DEFAULT ''");
// 1 once they've confirmed their username and names (everyone before this is asked once)
if (!col('users', 'profile_done')) db.exec('ALTER TABLE users ADD COLUMN profile_done INTEGER NOT NULL DEFAULT 0');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email) WHERE email IS NOT NULL');
db.exec(`
CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,          -- sha256 of the token
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_by INTEGER,
  used_at TEXT
);
CREATE TABLE IF NOT EXISTS email_codes (
  user_id INTEGER PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pw_resets (
  id TEXT PRIMARY KEY,          -- sha256 of the token in the link
  user_id INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  admin_id INTEGER,
  action TEXT NOT NULL,
  target INTEGER,
  detail TEXT NOT NULL DEFAULT ''
);`);
{
  const first = ownerId();
  if (first != null) {
    db.prepare('UPDATE users SET is_admin = 1 WHERE id = ? AND is_admin = 0').run(first);
    adoptUnowned(first);
  }
}

export function adminLog(adminId, action, target = null, detail = '') {
  db.prepare('INSERT INTO admin_log(at, admin_id, action, target, detail) VALUES(?, ?, ?, ?, ?)').run(new Date().toISOString(), adminId, action, target, String(detail).slice(0, 500));
}

export const COOKIE = 'cd_session';
const sha = (t) => createHash('sha256').update(t).digest('hex');

function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
function checkPassword(pw, stored) {
  const [kind, salt, key] = String(stored).split('$');
  if (kind !== 'scrypt' || !salt || !key) return false;
  const want = Buffer.from(key, 'base64');
  const got = scryptSync(pw, Buffer.from(salt, 'base64'), want.length, { N: 16384, r: 8, p: 1 });
  return timingSafeEqual(want, got);
}

export const hasUsers = () => !!db.prepare('SELECT 1 FROM users LIMIT 1').get();

function cleanName(u) {
  const n = String(u || '').trim();
  if (!/^[A-Za-z0-9._-]{2,40}$/.test(n)) throw new Error('Pick a username of 2 to 40 letters, numbers, dots, dashes or underscores');
  return n;
}
function cleanPassword(pw) {
  const p = String(pw || '');
  if (p.length < 8) throw new Error('Use a password of at least 8 characters');
  if (p.length > 200) throw new Error('That password is too long');
  return p;
}

/** First account only: refused once any account exists. */
export function createFirstUser(username, password) {
  return db.transaction(() => {
    if (hasUsers()) throw new Error('An account already exists. Sign in instead.');
    const id = db
      .prepare('INSERT INTO users(username, pw_hash, created_at, is_admin) VALUES(?, ?, ?, 1)')
      .run(cleanName(username), hashPassword(cleanPassword(password)), new Date().toISOString()).lastInsertRowid;
    adoptUnowned(id);
    return id;
  })();
}

const INVITE_DAYS = 7;
/** A single-use invite link token (only its hash is kept). */
export function createInvite(adminId, note = '') {
  const token = randomBytes(24).toString('base64url');
  const now = Date.now();
  db.prepare('INSERT INTO invites(id, note, created_by, created_at, expires_at) VALUES(?, ?, ?, ?, ?)').run(
    sha(token),
    String(note).trim().slice(0, 80),
    adminId,
    new Date(now).toISOString(),
    new Date(now + INVITE_DAYS * 864e5).toISOString()
  );
  adminLog(adminId, 'invite', null, note);
  return token;
}
const openInvite = (token) =>
  token && token.length >= 20
    ? db.prepare('SELECT * FROM invites WHERE id = ? AND used_by IS NULL AND expires_at > ?').get(sha(token), new Date().toISOString())
    : null;
export const inviteValid = (token) => !!openInvite(token);
export function listInvites() {
  return db
    .prepare('SELECT i.*, u.username AS used_name FROM invites i LEFT JOIN users u ON u.id = i.used_by ORDER BY i.created_at DESC LIMIT 50')
    .all()
    .map((i) => ({ id: i.id.slice(0, 16), note: i.note, createdAt: i.created_at, expiresAt: i.expires_at, usedBy: i.used_name || null, usedAt: i.used_at }));
}
export const revokeInvite = (shortId) =>
  /^[0-9a-f]{16}$/.test(shortId || '') ? db.prepare('DELETE FROM invites WHERE substr(id, 1, 16) = ? AND used_by IS NULL').run(shortId).changes : 0;

// 5 wrong passwords for a username locks it for 10 minutes (in memory; a restart clears it)
const fails = new Map();
const LOCK_AFTER = 5;
const LOCK_MS = 10 * 60 * 1000;

/** Sign in with a username or an email address. */
export function checkLogin(username, password) {
  const key = String(username || '').trim().toLowerCase();
  const f = fails.get(key);
  if (f && f.n >= LOCK_AFTER && Date.now() - f.at < LOCK_MS) throw new Error('Too many tries. Wait 10 minutes and try again.');
  const who = String(username || '').trim();
  const u = who.includes('@') ? db.prepare('SELECT * FROM users WHERE email = ?').get(who) : db.prepare('SELECT * FROM users WHERE username = ?').get(who);
  // always run scrypt so a wrong username takes as long as a wrong password
  const ok = checkPassword(String(password || ''), u?.pw_hash || 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + 'A'.repeat(86) + '==') && !!u && !u.disabled;
  if (!ok) {
    const n = f && Date.now() - f.at < LOCK_MS ? f.n + 1 : 1;
    fails.set(key, { n, at: Date.now() });
    throw new Error('Wrong email, username or password');
  }
  fails.delete(key);
  return u;
}

export function startSession(userId, device) {
  const token = randomBytes(32).toString('base64url');
  const now = new Date().toISOString();
  db.prepare('INSERT INTO sessions(id, user_id, device, created_at, last_seen) VALUES(?, ?, ?, ?, ?)').run(
    sha(token),
    userId,
    String(device || '').slice(0, 80),
    now,
    now
  );
  return token;
}

/** The signed-in user for a token, or null. Touches last_seen at most once a minute. */
export function sessionUser(token) {
  if (!token || token.length < 20) return null;
  const s = db
    .prepare(
      `SELECT s.id, s.last_seen, s.device, s.view_as, u.id AS user_id, u.username, u.name, u.is_admin, u.disabled,
              u.email, u.email_verified_at, u.pending_email, u.profile_done, v.username AS view_name
       FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN users v ON v.id = s.view_as WHERE s.id = ?`
    )
    .get(sha(token));
  if (!s || s.disabled) return null;
  if (Date.now() - Date.parse(s.last_seen) > 60_000) db.prepare('UPDATE sessions SET last_seen = ? WHERE id = ?').run(new Date().toISOString(), s.id);
  const admin = !!s.is_admin;
  return {
    id: s.user_id,
    username: s.username,
    name: s.name || '',
    email: s.email || '',
    pendingEmail: s.pending_email || '',
    // an account made by signing up can't use the app until its email is confirmed
    needsVerify: !!s.email && !s.email_verified_at,
    // hasn't picked a username and given their first and last name yet (the welcome page asks)
    needsProfile: !s.profile_done,
    isAdmin: admin,
    sessionId: s.id,
    device: s.device,
    // an admin looking at someone else's account: whose data the app shows
    viewAs: admin && s.view_as && s.view_name ? { id: s.view_as, username: s.view_name } : null
  };
}

export const endSession = (token) => token && db.prepare('DELETE FROM sessions WHERE id = ?').run(sha(token));

export function listSessions(userId) {
  return db
    .prepare('SELECT id, device, created_at, last_seen FROM sessions WHERE user_id = ? ORDER BY last_seen DESC')
    .all(userId)
    .map((s) => ({ id: s.id.slice(0, 16), device: s.device || 'Unknown device', createdAt: s.created_at, lastSeen: s.last_seen }));
}
/** Sign out one device by the short id from listSessions. */
export function revokeSession(userId, shortId) {
  if (!/^[0-9a-f]{16}$/.test(shortId || '')) return 0;
  return db.prepare("DELETE FROM sessions WHERE user_id = ? AND substr(id, 1, 16) = ?").run(userId, shortId).changes;
}

/** Admin reset: a new random password for the account, shown once; all its devices are signed out. */
export function resetPassword(adminId, userId) {
  const u = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(userId));
  if (!u) throw new Error('No such account');
  if (u.id === ownerId() && Number(adminId) !== ownerId()) throw new Error("Only the server owner can reset the owner's password");
  const pw = randomBytes(9).toString('base64url');
  db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(hashPassword(pw), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  adminLog(adminId, 'reset-password', u.id);
  return pw;
}

/** New password; every other device is signed out. */
export function changePassword(userId, current, next, keepSessionId) {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!u || !checkPassword(String(current || ''), u.pw_hash)) throw new Error('Your current password is wrong');
  db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(hashPassword(cleanPassword(next)), userId);
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(userId, keepSessionId);
}

/** The token from a request: Bearer header first (the app), then the cookie (browsers and web screens). */
export function tokenFrom(request, cookies) {
  const h = request.headers.get('authorization') || '';
  const m = h.match(/^Bearer\s+(\S+)$/i);
  return m ? m[1] : cookies.get(COOKIE) || null;
}

/** Cookie options: secure whenever the request came in over https (tailscale serve sets x-forwarded-proto). */
export function cookieOpts(url, request) {
  const https = url.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';
  return { path: '/', httpOnly: true, sameSite: 'lax', secure: https, maxAge: 60 * 60 * 24 * 365 };
}

// ---------- open sign-up, email codes and password resets ----------

/**
 * Who can make an account: 'open' (anyone, from the sign-in page), 'invite' (only with an invite link)
 * or 'closed'. A server-wide setting the admin changes in the admin console.
 */
export const SIGNUP_MODES = ['open', 'invite', 'closed'];
// copies the old bug left on an account (the start-up tidy moved the setting there): never read, so cleared
db.prepare("DELETE FROM settings WHERE key LIKE 'u:%:signup.mode'").run();
/** Who can make an account: what the admin picked, else SIGNUP_MODE in the env, else anyone. */
export function signupMode() {
  const v = db.prepare("SELECT value FROM settings WHERE key = 'signup.mode'").get()?.value;
  return SIGNUP_MODES.includes(v) ? v : process.env.SIGNUP_MODE && SIGNUP_MODES.includes(process.env.SIGNUP_MODE) ? process.env.SIGNUP_MODE : 'open';
}
export function setSignupMode(adminId, mode) {
  if (!SIGNUP_MODES.includes(mode)) throw new Error('Pick open, invite only or closed');
  db.prepare("INSERT INTO settings(key, value) VALUES('signup.mode', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(mode);
  adminLog(adminId, 'signup-mode', null, mode);
}

/** Simple in-memory limits: at most `max` hits per key in `ms`. Returns false when over. */
const hits = new Map();
export function allow(key, max, ms) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < ms);
  if (list.length >= max) {
    hits.set(key, list);
    return false;
  }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 20000) for (const [k, v] of hits) if (!v.some((t) => now - t < 864e5)) hits.delete(k);
  return true;
}

export function cleanEmail(e) {
  const v = String(e || '').trim().toLowerCase();
  if (v.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) throw new Error('Enter a real email address');
  return v;
}

/** A username from the email (sam.taylor@x.com -> sam.taylor, then sam.taylor2 ...). */
function usernameFor(email) {
  const base = (email.split('@')[0].replace(/[^A-Za-z0-9._-]/g, '').slice(0, 30) || 'closer').padEnd(2, '0');
  for (let i = 0; i < 1000; i++) {
    const n = i ? `${base}${i + 1}` : base;
    if (!db.prepare('SELECT 1 FROM users WHERE username = ?').get(n)) return n;
  }
  return `${base}${randomBytes(3).toString('hex')}`;
}

/**
 * A new account from the sign-up form (or an invite). It can't be used until the email is confirmed
 * with the code we send. An unconfirmed sign-up older than a day doesn't block the address.
 */
export function createAccount({ name, first, last, username, email, password, invite, viaTeam = false }) {
  return db.transaction(() => {
    let inv = null;
    if (invite) {
      inv = openInvite(invite);
      if (!inv) throw new Error('That invite link has expired or was already used. Ask for a new one.');
    } else if (!viaTeam && signupMode() !== 'open') throw new Error(signupMode() === 'invite' ? 'Sign-up is by invite only right now.' : 'Sign-up is closed right now.');
    const e = cleanEmail(email);
    const pw = cleanPassword(password);
    // the sign-up form sends a username and first and last names; anything older, one name
    const picked = username != null || first != null || last != null;
    const names = picked ? cleanNames(first, last) : null;
    const free = picked ? usernameFree(username) : null;
    if (free && !free.ok) throw new Error(free.why);
    const nm = names ? `${names.first} ${names.last}` : String(name || '').trim().slice(0, 60);
    if (!nm) throw new Error('Add your name');
    const taken = db.prepare('SELECT id, email_verified_at, created_at FROM users WHERE email = ? OR pending_email = ?').get(e, e);
    if (taken) {
      const stale = !taken.email_verified_at && Date.now() - Date.parse(taken.created_at) > 864e5 && !db.prepare('SELECT 1 FROM offers WHERE user_id = ? LIMIT 1').get(taken.id);
      if (!stale) throw new Error('There is already an account with that email. Sign in, or use "Forgot password".');
      db.prepare('DELETE FROM users WHERE id = ?').run(taken.id);
    }
    const id = db
      .prepare('INSERT INTO users(username, pw_hash, created_at, name, email, first_name, last_name, profile_done) VALUES(?, ?, ?, ?, ?, ?, ?, ?)')
      .run(free ? free.username : usernameFor(e), hashPassword(pw), new Date().toISOString(), nm, e, names?.first || '', names?.last || '', picked ? 1 : 0).lastInsertRowid;
    if (inv) db.prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE id = ?').run(id, new Date().toISOString(), inv.id);
    return id;
  })();
}

const CODE_MIN = 15;
const userRow = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(Number(id));

/**
 * Make a 6-digit code for the address being confirmed (the sign-up email, or a new one from Settings)
 * and return it with where it goes; the caller emails it. At most 5 codes an hour per account.
 */
export function newEmailCode(userId) {
  const u = userRow(userId);
  if (!u) throw new Error('No such account');
  const to = u.email && !u.email_verified_at ? u.email : u.pending_email;
  if (!to) throw new Error('There is no email address waiting to be confirmed');
  if (!allow(`code:${u.id}`, 5, 3600e3)) throw new Error('Too many codes sent. Wait an hour and try again.');
  const code = String(100000 + (randomBytes(4).readUInt32BE() % 900000));
  const now = Date.now();
  db.prepare(
    `INSERT INTO email_codes(user_id, email, code_hash, expires_at, tries, sent_at) VALUES(?, ?, ?, ?, 0, ?)
     ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0, sent_at = excluded.sent_at`
  ).run(u.id, to, sha(`${u.id}:${code}`), new Date(now + CODE_MIN * 60e3).toISOString(), new Date(now).toISOString());
  return { to, code, minutes: CODE_MIN };
}

/** Check a code. Right: the address is confirmed (a pending one replaces the old). 5 wrong tries uses it up. */
export function confirmEmailCode(userId, code) {
  const row = db.prepare('SELECT * FROM email_codes WHERE user_id = ?').get(Number(userId));
  if (!row || row.expires_at < new Date().toISOString()) throw new Error('That code has expired. Send a new one.');
  if (row.tries >= 5) throw new Error('Too many wrong codes. Send a new one.');
  const want = Buffer.from(row.code_hash);
  const got = Buffer.from(sha(`${Number(userId)}:${String(code || '').replace(/\D/g, '')}`));
  if (!timingSafeEqual(want, got)) {
    db.prepare('UPDATE email_codes SET tries = tries + 1 WHERE user_id = ?').run(Number(userId));
    throw new Error("That code isn't right. Check the latest email we sent.");
  }
  db.transaction(() => {
    const clash = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(row.email, Number(userId));
    if (clash) throw new Error('Another account already uses that email.');
    db.prepare('UPDATE users SET email = ?, email_verified_at = ?, pending_email = NULL WHERE id = ?').run(row.email, new Date().toISOString(), Number(userId));
    db.prepare('DELETE FROM email_codes WHERE user_id = ?').run(Number(userId));
  })();
  return row.email;
}

/** A new address from Settings: kept as pending until its code is entered. */
export function setPendingEmail(userId, email) {
  const e = cleanEmail(email);
  const other = db.prepare('SELECT id FROM users WHERE (email = ? OR pending_email = ?) AND id != ?').get(e, e, Number(userId));
  if (other) throw new Error('Another account already uses that email.');
  const u = userRow(userId);
  if (u.email && u.email.toLowerCase() === e && u.email_verified_at) throw new Error("That's already your email");
  if (u.email && !u.email_verified_at) db.prepare('UPDATE users SET email = ? WHERE id = ?').run(e, u.id);
  else db.prepare('UPDATE users SET pending_email = ? WHERE id = ?').run(e, u.id);
  return e;
}

const RESET_MIN = 30;
/**
 * "Forgot password": a one-use link for a confirmed email. Returns { to, token } or null when there's no
 * such account (the page says the same either way, so it can't be used to find out who has an account).
 */
export function newPasswordReset(email) {
  let e;
  try {
    e = cleanEmail(email);
  } catch {
    return null;
  }
  const u = db.prepare('SELECT id, email, disabled FROM users WHERE email = ? AND email_verified_at IS NOT NULL').get(e);
  if (!u || u.disabled) return null;
  if (!allow(`reset:${u.id}`, 3, 3600e3)) return null;
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  db.prepare('DELETE FROM pw_resets WHERE user_id = ? OR expires_at < ?').run(u.id, new Date(now).toISOString());
  db.prepare('INSERT INTO pw_resets(id, user_id, expires_at, created_at) VALUES(?, ?, ?, ?)').run(sha(token), u.id, new Date(now + RESET_MIN * 60e3).toISOString(), new Date(now).toISOString());
  return { to: u.email, token, minutes: RESET_MIN };
}
const openReset = (token) =>
  token && token.length >= 20 ? db.prepare('SELECT * FROM pw_resets WHERE id = ? AND used_at IS NULL AND expires_at > ?').get(sha(token), new Date().toISOString()) : null;
export const resetValid = (token) => !!openReset(token);

/** Set the new password from a reset link: every device is signed out; returns the user id. */
export function finishPasswordReset(token, password) {
  return db.transaction(() => {
    const r = openReset(token);
    if (!r) throw new Error('That reset link has expired or was already used. Ask for a new one.');
    db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(hashPassword(cleanPassword(password)), r.user_id);
    db.prepare('UPDATE pw_resets SET used_at = ? WHERE id = ?').run(new Date().toISOString(), r.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(r.user_id);
    fails.clear();
    return r.user_id;
  })();
}
