import { randomBytes, createHash } from 'node:crypto';
import { db, ownOffers } from './db.js';
import { closeSummary, sdrSummary } from '../stats.js';
import './callShare.js'; // makes the team_calls and call_notes tables

/**
 * Teams (organisations): closers who work together see a leaderboard of each other's numbers.
 *
 * - Anyone can make a team and becomes its owner. Others join with the team's invite link (reusable until
 *   it expires or is replaced), which also lets someone without an account sign up.
 * - Roles: owner (one), admin (manage members and the link), member.
 * - Nothing private is shared: each member picks which of their offers count for the team, and the team
 *   only sees totals (calls, closes, cash, dials) from those offers. Leads, calls and notes stay private,
 *   except a call its owner puts up for team review (see callShare.js).
 */

db.exec(`
CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  invite_hash TEXT,
  invite_expires TEXT
);
CREATE TABLE IF NOT EXISTS team_members (
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at TEXT NOT NULL,
  PRIMARY KEY (team_id, user_id)
);
CREATE TABLE IF NOT EXISTS team_offers (
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, offer_id)
);`);

const sha = (t) => createHash('sha256').update(t).digest('hex');
const INVITE_DAYS = 30;
export const ROLES = ['owner', 'admin', 'member'];

const memberRow = (teamId, userId) => db.prepare('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?').get(Number(teamId), Number(userId));
export const isMember = (teamId, userId) => !!memberRow(teamId, userId);
const canManage = (teamId, userId) => ['owner', 'admin'].includes(memberRow(teamId, userId)?.role);
function mustManage(teamId, userId) {
  if (!canManage(teamId, userId)) throw new Error('Only the team owner or an admin can do that');
}
const cleanName = (n) => {
  const v = String(n || '').trim().slice(0, 60);
  if (!v) throw new Error('Give the team a name');
  return v;
};

export function myTeams(userId) {
  return db
    .prepare(
      `SELECT t.id, t.name, m.role, (SELECT count(*) FROM team_members x WHERE x.team_id = t.id) AS members
       FROM teams t JOIN team_members m ON m.team_id = t.id WHERE m.user_id = ? ORDER BY t.name`
    )
    .all(Number(userId));
}

export function createTeam(userId, name) {
  const now = new Date().toISOString();
  return db.transaction(() => {
    const id = db.prepare('INSERT INTO teams(name, created_by, created_at) VALUES(?, ?, ?)').run(cleanName(name), Number(userId), now).lastInsertRowid;
    db.prepare("INSERT INTO team_members(team_id, user_id, role, joined_at) VALUES(?, ?, 'owner', ?)").run(id, Number(userId), now);
    return id;
  })();
}

export function renameTeam(userId, teamId, name) {
  mustManage(teamId, userId);
  db.prepare('UPDATE teams SET name = ? WHERE id = ?').run(cleanName(name), Number(teamId));
}

export function deleteTeam(userId, teamId) {
  if (memberRow(teamId, userId)?.role !== 'owner') throw new Error('Only the team owner can delete it');
  db.transaction(() => {
    db.prepare('DELETE FROM call_notes WHERE team_id = ?').run(Number(teamId)); // no foreign key on notes
    db.prepare('DELETE FROM teams WHERE id = ?').run(Number(teamId));
  })();
}

/** A new invite link for the team (the old one stops working). Returns the token. */
export function newTeamInvite(userId, teamId) {
  mustManage(teamId, userId);
  const token = randomBytes(18).toString('base64url');
  db.prepare('UPDATE teams SET invite_hash = ?, invite_expires = ? WHERE id = ?').run(sha(token), new Date(Date.now() + INVITE_DAYS * 864e5).toISOString(), Number(teamId));
  return { token, days: INVITE_DAYS };
}
export function stopTeamInvite(userId, teamId) {
  mustManage(teamId, userId);
  db.prepare('UPDATE teams SET invite_hash = NULL, invite_expires = NULL WHERE id = ?').run(Number(teamId));
}
/** The team an invite link is for, or null. */
export function teamForInvite(token) {
  if (!token || String(token).length < 16) return null;
  return db.prepare('SELECT id, name FROM teams WHERE invite_hash = ? AND invite_expires > ?').get(sha(String(token)), new Date().toISOString()) || null;
}
export function joinTeam(userId, token) {
  const t = teamForInvite(token);
  if (!t) throw new Error('That team link has expired or was replaced. Ask the team for a new one.');
  db.prepare("INSERT OR IGNORE INTO team_members(team_id, user_id, role, joined_at) VALUES(?, ?, 'member', ?)").run(t.id, Number(userId), new Date().toISOString());
  return t;
}

export function leaveTeam(userId, teamId) {
  const m = memberRow(teamId, userId);
  if (!m) return;
  if (m.role === 'owner') {
    const next = db.prepare("SELECT user_id FROM team_members WHERE team_id = ? AND user_id != ? ORDER BY (role = 'admin') DESC, joined_at LIMIT 1").get(Number(teamId), Number(userId));
    if (!next) return deleteTeam(userId, teamId); // last one out: the team goes
    db.prepare("UPDATE team_members SET role = 'owner' WHERE team_id = ? AND user_id = ?").run(Number(teamId), next.user_id);
  }
  removeMember(teamId, userId);
}
function removeMember(teamId, userId) {
  db.transaction(() => {
    db.prepare('DELETE FROM team_offers WHERE team_id = ? AND offer_id IN (SELECT id FROM offers WHERE user_id = ?)').run(Number(teamId), Number(userId));
    db.prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').run(Number(teamId), Number(userId));
    // the calls they put up for review come off the team, with the team's notes on them
    db.prepare('DELETE FROM call_notes WHERE team_id = ? AND call_id IN (SELECT call_id FROM team_calls WHERE team_id = ? AND user_id = ?)').run(Number(teamId), Number(teamId), Number(userId));
    db.prepare('DELETE FROM team_calls WHERE team_id = ? AND user_id = ?').run(Number(teamId), Number(userId));
  })();
}
export function kickMember(byId, teamId, userId) {
  mustManage(teamId, byId);
  const m = memberRow(teamId, userId);
  if (!m) return;
  if (m.role === 'owner') throw new Error("The owner can't be removed");
  if (m.role === 'admin' && memberRow(teamId, byId)?.role !== 'owner') throw new Error('Only the owner can remove an admin');
  removeMember(teamId, userId);
}
export function setRole(byId, teamId, userId, role) {
  if (memberRow(teamId, byId)?.role !== 'owner') throw new Error('Only the team owner can change roles');
  if (!['admin', 'member'].includes(role)) throw new Error('Pick admin or member');
  if (Number(userId) === Number(byId)) throw new Error("You're the owner");
  if (!memberRow(teamId, userId)) throw new Error('Not in this team');
  db.prepare('UPDATE team_members SET role = ? WHERE team_id = ? AND user_id = ?').run(role, Number(teamId), Number(userId));
}

/** Which of your own offers count for this team (runs as you, so only your offers can be picked). */
export function myTeamOffers(teamId) {
  return db
    .prepare(`SELECT o.id, o.name, o.archived, (SELECT 1 FROM team_offers x WHERE x.team_id = ? AND x.offer_id = o.id) AS counted FROM offers o WHERE ${ownOffers('o.id')} ORDER BY o.archived, o.name`)
    .all(Number(teamId))
    .map((o) => ({ id: o.id, name: o.name, archived: !!o.archived, counted: !!o.counted }));
}
export function setTeamOffers(userId, teamId, offerIds) {
  if (!isMember(teamId, userId)) throw new Error('Not in this team');
  const mine = new Set(myTeamOffers(teamId).map((o) => o.id));
  const want = (Array.isArray(offerIds) ? offerIds : []).map(Number).filter((id) => mine.has(id));
  db.transaction(() => {
    db.prepare(`DELETE FROM team_offers WHERE team_id = ? AND offer_id IN (SELECT id FROM offers WHERE user_id = ?)`).run(Number(teamId), Number(userId));
    const add = db.prepare('INSERT OR IGNORE INTO team_offers(team_id, offer_id) VALUES(?, ?)');
    for (const id of want) add.run(Number(teamId), id);
  })();
}

/** "month" (default), "last-month", "week" or "all": [from, to] as YYYY-MM-DD (to inclusive). */
export function periodRange(period, today) {
  const [y, m, d] = today.split('-').map(Number);
  const iso = (dt) => dt.toISOString().slice(0, 10);
  if (period === 'week') {
    const t = new Date(Date.UTC(y, m - 1, d));
    const dow = (t.getUTCDay() + 6) % 7; // Monday first
    return [iso(new Date(Date.UTC(y, m - 1, d - dow))), today];
  }
  if (period === 'last-month') return [iso(new Date(Date.UTC(y, m - 2, 1))), iso(new Date(Date.UTC(y, m - 1, 0)))];
  if (period === 'all') return ['0000-01-01', today];
  return [`${today.slice(0, 7)}-01`, today];
}

/**
 * The team and its leaderboard: each member's totals from the offers they count for the team.
 * Only for members (checked by the caller).
 */
export function teamBoard(teamId, from, to) {
  const team = db.prepare('SELECT id, name, created_at, invite_expires FROM teams WHERE id = ?').get(Number(teamId));
  if (!team) return null;
  const members = db
    .prepare(
      `SELECT m.user_id AS id, m.role, m.joined_at, u.name, u.username,
              (SELECT count(*) FROM team_offers x JOIN offers o ON o.id = x.offer_id WHERE x.team_id = m.team_id AND o.user_id = m.user_id) AS offers
       FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ? AND u.disabled = 0`
    )
    .all(Number(teamId));
  const counted = (uid) => `offer_id IN (SELECT x.offer_id FROM team_offers x JOIN offers o ON o.id = x.offer_id WHERE x.team_id = ${Number(teamId)} AND o.user_id = ${Number(uid)})`;
  const rows = members.map((mb) => {
    const close = closeSummary(db.prepare(`SELECT * FROM close_days WHERE ${counted(mb.id)} AND date >= ? AND date <= ?`).all(from, to));
    const sdr = sdrSummary(db.prepare(`SELECT * FROM sdr_days WHERE ${counted(mb.id)} AND date >= ? AND date <= ?`).all(from, to));
    return {
      id: mb.id,
      name: mb.name || mb.username,
      role: mb.role,
      offers: mb.offers,
      calls: close.calls,
      showed: close.showed,
      closed: close.closed,
      cash: close.cash,
      showRate: close.showRate,
      closeRate: close.closeRateOnShows,
      dials: sdr.total,
      booked: sdr.booked || 0
    };
  });
  return { team, members: rows };
}
