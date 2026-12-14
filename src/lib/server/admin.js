import fs from 'node:fs';
import path from 'node:path';
import { db, asUser, ownerId } from './db.js';
import { adminLog, createInvite, listInvites, revokeInvite, resetPassword, signupMode, setSignupMode } from './auth.js';
import { mailOn } from './sysmail.js';
import { usage } from './limits.js';

/**
 * The admin console: every account at a glance, their numbers, what's broken (sync, mailboxes, forms,
 * transcripts and server errors), and the tools to fix things: invite, disable, reset a password,
 * sign someone out everywhere, and "view as" to see the app exactly as they do. Reads here run outside
 * any user on purpose, so they see every account; every change is written to the admin log.
 */

db.exec(`
CREATE TABLE IF NOT EXISTS error_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  user_id INTEGER,
  path TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  stack TEXT NOT NULL DEFAULT ''
);`);

/** A server error, kept for the admin console (the newest 500). */
export function logError(e, { userId = null, path: p = '' } = {}) {
  try {
    const msg = String(e?.message || e || 'Unknown error').slice(0, 500);
    db.prepare('INSERT INTO error_log(at, user_id, path, message, stack) VALUES(?, ?, ?, ?, ?)').run(new Date().toISOString(), userId, String(p).slice(0, 300), msg, String(e?.stack || '').slice(0, 4000));
    db.prepare('DELETE FROM error_log WHERE id <= (SELECT max(id) - 500 FROM error_log)').run();
  } catch {}
  console.error('[error]', p, e);
}

const month = () => new Date().toISOString().slice(0, 7);

/** Every account with its numbers for this month and its health. */
export function overview() {
  const m = month();
  const from = `${m}-01`;
  const users = db.prepare('SELECT id, username, name, email, email_verified_at, is_admin, disabled, created_at FROM users ORDER BY id').all();
  const one = (sql, ...a) => db.prepare(sql).get(...a) || {};
  const rows = users.map((u) => {
    const offers = `(SELECT id FROM offers WHERE user_id = ${u.id})`;
    const seen = one('SELECT max(last_seen) AS at, count(*) AS n FROM sessions WHERE user_id = ?', u.id);
    const sdr = one(`SELECT sum(no_answer + booked + not_interested + callback + wrong_no) AS dials, sum(booked) AS booked FROM sdr_days WHERE offer_id IN ${offers} AND date >= ?`, from);
    const close = one(`SELECT sum(closed) AS closed, sum(cash) AS cash, sum(no_show) AS no_show FROM close_days WHERE offer_id IN ${offers} AND date >= ?`, from);
    const calls = one(`SELECT count(*) AS n FROM calls WHERE offer_id IN ${offers} AND status != 'cancelled' AND start >= ?`, from);
    const lastSync = (() => {
      try {
        return JSON.parse(one("SELECT value FROM settings WHERE key = ?", `u:${u.id}:last_sync`).value || 'null');
      } catch {
        return null;
      }
    })();
    const mailErr = db.prepare("SELECT email, sync_error FROM mail_accounts WHERE user_id = ? AND sync_error != ''").all(u.id);
    const formErr = db.prepare('SELECT id, name, error FROM forms WHERE user_id = ? AND error IS NOT NULL').all(u.id);
    const trErr = one(`SELECT count(*) AS n FROM call_files WHERE tr_status = 'error' AND call_id IN (SELECT id FROM calls WHERE offer_id IN ${offers})`).n || 0;
    const problems = [
      ...(lastSync?.errors || []).map((e) => `Sync: ${e}`),
      ...mailErr.map((a) => `Mailbox ${a.email}: ${a.sync_error}`),
      ...formErr.map((f) => `Form ${f.name || f.id}: ${f.error}`),
      ...(trErr ? [`${trErr} recording${trErr === 1 ? '' : 's'} failed to transcribe`] : [])
    ];
    return {
      id: u.id,
      username: u.username,
      name: u.name,
      email: u.email || '',
      verified: !!u.email_verified_at,
      isAdmin: !!u.is_admin,
      disabled: !!u.disabled,
      createdAt: u.created_at,
      lastSeen: seen.at || null,
      devices: seen.n || 0,
      offers: one(`SELECT count(*) AS n FROM offers WHERE user_id = ?`, u.id).n || 0,
      leads: one(`SELECT count(*) AS n FROM leads WHERE offer_id IN ${offers}`).n || 0,
      month: { dials: sdr.dials || 0, booked: sdr.booked || 0, calls: calls.n || 0, closed: close.closed || 0, noShows: close.no_show || 0, cash: close.cash || 0 },
      connected: {
        google: db.prepare('SELECT count(*) AS n FROM mail_accounts WHERE user_id = ?').get(u.id).n,
        forms: db.prepare('SELECT count(*) AS n FROM forms WHERE user_id = ?').get(u.id).n,
        fathom: !!one("SELECT 1 AS x FROM settings WHERE key = ? AND value != ''", `u:${u.id}:fathom.apiKey`).x || (u.id === users[0]?.id && !!process.env.FATHOM_API_KEY)
      },
      lastSync: lastSync?.at || null,
      usage: usage(u.id),
      problems
    };
  });
  const totals = rows.reduce(
    (t, r) => {
      for (const k of Object.keys(t)) t[k] += r.month[k] || 0;
      return t;
    },
    { dials: 0, booked: 0, calls: 0, closed: 0, noShows: 0, cash: 0 }
  );
  return { month: m, users: rows, totals, system: system(), signupMode: signupMode() };
}

/** The server itself: database and recordings on disk, transcript queue, recent errors. */
function system() {
  const dataDir = process.env.DATA_DIR || path.resolve('data');
  const size = (p) => {
    try {
      const st = fs.statSync(p);
      if (!st.isDirectory()) return st.size;
      return fs.readdirSync(p).reduce((n, f) => n + size(path.join(p, f)), 0);
    } catch {
      return 0;
    }
  };
  const tr = Object.fromEntries(db.prepare("SELECT tr_status AS s, count(*) AS n FROM call_files WHERE tr_status != '' GROUP BY tr_status").all().map((r) => [r.s, r.n]));
  return {
    version: (() => {
      try {
        return fs.readFileSync(path.resolve('build/VERSION'), 'utf8').trim();
      } catch {
        return 'dev';
      }
    })(),
    startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    memoryMb: Math.round(process.memoryUsage().rss / 1048576),
    dbBytes: size(path.join(dataDir, 'closer.db')) + size(path.join(dataDir, 'closer.db-wal')),
    filesBytes: size(path.join(dataDir, 'call-files')),
    transcripts: { queued: tr.queued || 0, working: tr.working || 0, done: tr.done || 0, error: tr.error || 0 },
    transcription: !!process.env.WHISPER_URL,
    email: mailOn() ? process.env.MAIL_FROM || process.env.SMTP_USER : null,
    botCheck: !!process.env.TURNSTILE_SECRET,
    errors24h: db.prepare('SELECT count(*) AS n FROM error_log WHERE at >= ?').get(new Date(Date.now() - 864e5).toISOString()).n
  };
}

export const recentErrors = (limit = 100) =>
  db
    .prepare('SELECT e.*, u.username FROM error_log e LEFT JOIN users u ON u.id = e.user_id ORDER BY e.id DESC LIMIT ?')
    .all(limit)
    .map((e) => ({ id: e.id, at: e.at, user: e.username || null, path: e.path, message: e.message, stack: e.stack }));

export const adminHistory = (limit = 100) =>
  db
    .prepare('SELECT l.*, a.username AS admin, t.username AS target_name FROM admin_log l LEFT JOIN users a ON a.id = l.admin_id LEFT JOIN users t ON t.id = l.target ORDER BY l.id DESC LIMIT ?')
    .all(limit)
    .map((l) => ({ at: l.at, admin: l.admin, action: l.action, target: l.target_name, detail: l.detail }));

export const userExists = (id) => !!db.prepare('SELECT 1 FROM users WHERE id = ?').get(Number(id));

/** One account in detail: offers, connections, devices, recent errors. */
export function userDetail(id) {
  const u = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(id));
  if (!u) return null;
  const all = overview().users.find((x) => x.id === u.id);
  return {
    ...all,
    offerList: db
      .prepare(
        `SELECT o.id, o.name, o.roles, o.archived,
                (SELECT count(*) FROM leads l WHERE l.offer_id = o.id) AS leads,
                (SELECT count(*) FROM calls c WHERE c.offer_id = o.id) AS calls
         FROM offers o WHERE o.user_id = ? ORDER BY o.archived, o.id`
      )
      .all(u.id),
    mailboxes: db.prepare('SELECT email, scopes, synced_at, sync_error FROM mail_accounts WHERE user_id = ?').all(u.id).map((a) => ({ email: a.email, calendar: a.scopes.includes('calendar'), syncedAt: a.synced_at, error: a.sync_error })),
    forms: db.prepare('SELECT id, name, checked_at, error FROM forms WHERE user_id = ?').all(u.id),
    sessions: db.prepare('SELECT substr(id, 1, 16) AS id, device, created_at, last_seen FROM sessions WHERE user_id = ? ORDER BY last_seen DESC').all(u.id),
    errors: db.prepare('SELECT at, path, message FROM error_log WHERE user_id = ? ORDER BY id DESC LIMIT 20').all(u.id)
  };
}

// ---------- changes (each written to the admin log) ----------

// The first account owns the server: other admins can't disable, demote, reset or sign it out.
function guardOwner(adminId, id) {
  if (Number(id) === ownerId() && Number(adminId) !== ownerId()) throw new Error("Only the server owner can change the owner's account");
}

export function setDisabled(adminId, id, on) {
  if (Number(id) === Number(adminId)) throw new Error("You can't disable your own account");
  guardOwner(adminId, id);
  db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(on ? 1 : 0, Number(id));
  if (on) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(Number(id));
  adminLog(adminId, on ? 'disable' : 'enable', Number(id));
}

export function signOutEverywhere(adminId, id) {
  guardOwner(adminId, id);
  const n = db.prepare('DELETE FROM sessions WHERE user_id = ?').run(Number(id)).changes;
  adminLog(adminId, 'sign-out', Number(id), `${n} device${n === 1 ? '' : 's'}`);
  return n;
}

export function setAdmin(adminId, id, on) {
  if (Number(id) === Number(adminId) && !on) throw new Error("You can't remove your own admin access");
  guardOwner(adminId, id);
  db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(on ? 1 : 0, Number(id));
  adminLog(adminId, on ? 'make-admin' : 'remove-admin', Number(id));
}

/** "View as": this browser session shows the app as that user until you stop. */
export function viewAs(adminId, sessionId, id) {
  const target = id == null ? null : Number(id);
  if (target != null && !userExists(target)) throw new Error('No such account');
  db.prepare('UPDATE sessions SET view_as = ? WHERE id = ?').run(target === Number(adminId) ? null : target, sessionId);
  adminLog(adminId, target == null ? 'view-as-stop' : 'view-as', target);
}

export { createInvite, listInvites, revokeInvite, adminLog, resetPassword, setSignupMode };

/** Run a user's sync now (from their row in the console). */
export async function syncUser(adminId, id, syncAll) {
  adminLog(adminId, 'sync', Number(id));
  return asUser(Number(id), () => syncAll());
}
