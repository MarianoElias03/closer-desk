import { randomBytes, createHash } from 'node:crypto';
import { db, ownOffers, ORG_FIELDS } from './db.js';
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
const tcol = (t, c) => db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c);
// how many people the team can have (null: no limit), set by the owner or an admin
if (!tcol('teams', 'max_members')) db.exec('ALTER TABLE teams ADD COLUMN max_members INTEGER');
// an organisation: the offer each member gets a copy of (its details as JSON), and the owner's offer it came from
if (!tcol('teams', 'offer_template')) db.exec('ALTER TABLE teams ADD COLUMN offer_template TEXT');
if (!tcol('teams', 'source_offer_id')) db.exec('ALTER TABLE teams ADD COLUMN source_offer_id INTEGER');
// who can send invite links: 'open' (anyone in it), 'restricted' (the owner, admins and members given
// it) or 'closed' (the owner only). Teams made before this keep working as they did (owner and admins).
if (!tcol('teams', 'invite_mode')) db.exec("ALTER TABLE teams ADD COLUMN invite_mode TEXT NOT NULL DEFAULT 'restricted'");
if (!tcol('team_members', 'can_invite')) db.exec('ALTER TABLE team_members ADD COLUMN can_invite INTEGER NOT NULL DEFAULT 0');
// whether a member has picked which offers count for the team (people already in a team have)
if (!tcol('team_members', 'setup_done')) {
  db.exec('ALTER TABLE team_members ADD COLUMN setup_done INTEGER NOT NULL DEFAULT 0');
  db.exec('UPDATE team_members SET setup_done = 1');
}
// when each member last caught up on the team's timeline (the Teams bubble counts what's newer)
db.exec(`CREATE TABLE IF NOT EXISTS team_reads (
  team_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  seen_at TEXT NOT NULL,
  PRIMARY KEY (team_id, user_id)
)`);
db.exec("INSERT OR IGNORE INTO team_reads(team_id, user_id, seen_at) SELECT team_id, user_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM team_members");

const sha = (t) => createHash('sha256').update(t).digest('hex');
const INVITE_DAYS = 30;
export const ROLES = ['owner', 'admin', 'member'];

const memberRow = (teamId, userId) => db.prepare('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?').get(Number(teamId), Number(userId));
export const isMember = (teamId, userId) => !!memberRow(teamId, userId);
const canManage = (teamId, userId) => ['owner', 'admin'].includes(memberRow(teamId, userId)?.role);
function mustManage(teamId, userId) {
  if (!canManage(teamId, userId)) throw new Error('Only the team owner or an admin can do that');
}
export const INVITE_MODES = ['open', 'restricted', 'closed'];
/** Whether this member may make or turn off the team's invite link. */
export function canInvite(teamId, userId) {
  const m = memberRow(teamId, userId);
  if (!m) return false;
  const mode = db.prepare('SELECT invite_mode FROM teams WHERE id = ?').get(Number(teamId))?.invite_mode || 'restricted';
  if (m.role === 'owner') return true;
  if (mode === 'closed') return false;
  if (mode === 'open') return true;
  return m.role === 'admin' || !!m.can_invite;
}
function mustInvite(teamId, userId) {
  if (!canInvite(teamId, userId)) throw new Error("You can't send invites for this team. Ask its owner.");
}
/** The owner picks who can send invite links. */
export function setInviteMode(userId, teamId, mode) {
  if (memberRow(teamId, userId)?.role !== 'owner') throw new Error('Only the team owner can change who sends invites');
  if (!INVITE_MODES.includes(mode)) throw new Error('Pick open, restricted or closed');
  db.prepare('UPDATE teams SET invite_mode = ? WHERE id = ?').run(mode, Number(teamId));
}
/** In a restricted team, the owner or an admin lets a member send invites (or stops them). */
export function setMemberInvite(byId, teamId, userId, on) {
  mustManage(teamId, byId);
  const m = memberRow(teamId, userId);
  if (!m) throw new Error('Not in this team');
  db.prepare('UPDATE team_members SET can_invite = ? WHERE team_id = ? AND user_id = ?').run(on ? 1 : 0, Number(teamId), Number(userId));
}
const cleanName = (n) => {
  const v = String(n || '').trim().slice(0, 60);
  if (!v) throw new Error('Give the team a name');
  return v;
};

export function myTeams(userId) {
  return db
    .prepare(
      `SELECT t.id, t.name, m.role, t.max_members, (t.offer_template IS NOT NULL) AS org,
              (SELECT count(*) FROM team_members x WHERE x.team_id = t.id) AS members
       FROM teams t JOIN team_members m ON m.team_id = t.id WHERE m.user_id = ? ORDER BY t.name`
    )
    .all(Number(userId))
    .map((t) => ({ ...t, org: !!t.org }));
}

/** The team's settings and whether you can change them (the owner, and admins the owner made). */
export function teamSettings(teamId, userId) {
  const t = db.prepare('SELECT id, name, max_members, offer_template, source_offer_id, invite_mode FROM teams WHERE id = ?').get(Number(teamId));
  if (!t) return null;
  const me = memberRow(teamId, userId);
  let offer = null;
  try {
    offer = t.offer_template ? JSON.parse(t.offer_template) : null;
  } catch {}
  return {
    maxMembers: t.max_members ?? null,
    members: db.prepare('SELECT count(*) n FROM team_members WHERE team_id = ?').get(Number(teamId)).n,
    canManage: canManage(teamId, userId),
    inviteMode: t.invite_mode || 'restricted',
    canInvite: canInvite(teamId, userId),
    role: me?.role || null,
    setupDone: !!me?.setup_done,
    org: offer ? { offerName: offer.name } : null
  };
}
export function setMaxMembers(userId, teamId, max) {
  mustManage(teamId, userId);
  const n = max === '' || max == null ? null : Math.round(Number(max));
  if (n != null && (!Number.isFinite(n) || n < 1 || n > 10000)) throw new Error('Pick a number from 1, or leave it empty for no limit');
  const now = db.prepare('SELECT count(*) n FROM team_members WHERE team_id = ?').get(Number(teamId)).n;
  if (n != null && n < now) throw new Error(`There are ${now} people in it already. Remove some first, or pick ${now} or more.`);
  db.prepare('UPDATE teams SET max_members = ? WHERE id = ?').run(n, Number(teamId));
}

/**
 * An organisation: a team with one of your offers that everyone who joins gets their own copy of. Its
 * details (packages, keywords, pre-call box, scoring) are set by you and your admins, and their numbers
 * on it count for the organisation. Their leads and calls stay their own.
 */
export function createOrganisation(userId, name, offerId) {
  const o = db.prepare(`SELECT * FROM offers WHERE id = ? AND user_id = ? AND archived = 0`).get(Number(offerId), Number(userId));
  if (!o) throw new Error('Pick one of your offers');
  if (o.org_team_id) throw new Error('That offer already belongs to an organisation');
  return db.transaction(() => {
    const id = createTeam(userId, name);
    const tmpl = Object.fromEntries(ORG_FIELDS.map((k) => [k, o[k]]));
    db.prepare('UPDATE teams SET offer_template = ?, source_offer_id = ? WHERE id = ?').run(JSON.stringify({ ...tmpl, roles: o.roles }), o.id, id);
    db.prepare('UPDATE offers SET org_team_id = ? WHERE id = ?').run(id, o.id);
    db.prepare('INSERT OR IGNORE INTO team_offers(team_id, offer_id) VALUES(?, ?)').run(id, o.id);
    db.prepare('UPDATE team_members SET setup_done = 1 WHERE team_id = ? AND user_id = ?').run(id, Number(userId));
    return id;
  })();
}

/** A member of an organisation gets their own copy of its offer (once: joining again reuses it). */
function ensureOrgOffer(teamId, userId) {
  const t = db.prepare('SELECT offer_template, source_offer_id FROM teams WHERE id = ?').get(Number(teamId));
  if (!t?.offer_template) return null;
  let id = db.prepare('SELECT id FROM offers WHERE org_team_id = ? AND user_id = ?').get(Number(teamId), Number(userId))?.id;
  // joining again: the copy they had (with its leads and calls) comes back, set to the organisation's details again
  const old = !id && db.prepare('SELECT id FROM offers WHERE org_left = ? AND user_id = ? ORDER BY id LIMIT 1').get(Number(teamId), Number(userId))?.id;
  if (old) {
    const tmpl = JSON.parse(t.offer_template);
    const keys = ORG_FIELDS.filter((k) => k in tmpl && tmpl[k] != null);
    db.prepare(`UPDATE offers SET org_team_id = @team, org_left = NULL, archived = 0${keys.map((k) => `, ${k} = @${k}`).join('')} WHERE id = @id`).run({ ...Object.fromEntries(keys.map((k) => [k, tmpl[k]])), team: Number(teamId), id: old });
    id = old;
  }
  if (!id) {
    const tmpl = JSON.parse(t.offer_template);
    const now = new Date().toISOString();
    const row = { ...Object.fromEntries(ORG_FIELDS.map((k) => [k, tmpl[k] ?? null])), roles: tmpl.roles || 'sdr,closing', created_at: now, opened_at: now, user_id: Number(userId), org_team_id: Number(teamId) };
    row.name = row.name || 'Offer';
    for (const k of ['industry', 'keywords', 'notes']) row[k] = row[k] ?? '';
    if (row.services == null) row.services = '[]';
    if (row.score_on == null) row.score_on = 1;
    const keys = Object.keys(row);
    id = db.prepare(`INSERT INTO offers(${keys.join(', ')}) VALUES(${keys.map((k) => '@' + k).join(', ')})`).run(row).lastInsertRowid;
    // the organisation's scoring categories and (if they have none of their own) its closer flow
    const src = t.source_offer_id && db.prepare('SELECT user_id FROM offers WHERE id = ?').get(t.source_offer_id);
    if (src) {
      const sc = db.prepare('SELECT value FROM settings WHERE key = ?').get(`u:${src.user_id}:scoring.${t.source_offer_id}`)?.value;
      if (sc) db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES(?, ?)').run(`u:${userId}:scoring.${id}`, sc);
      const flow = db.prepare('SELECT value FROM settings WHERE key = ?').get(`u:${src.user_id}:closerFlow`)?.value;
      if (flow) db.prepare('INSERT OR IGNORE INTO settings(key, value) VALUES(?, ?)').run(`u:${userId}:closerFlow`, flow);
    }
  }
  db.prepare('INSERT OR IGNORE INTO team_offers(team_id, offer_id) VALUES(?, ?)').run(Number(teamId), id);
  return id;
}

export function createTeam(userId, name) {
  const now = new Date().toISOString();
  return db.transaction(() => {
    const id = db.prepare('INSERT INTO teams(name, created_by, created_at) VALUES(?, ?, ?)').run(cleanName(name), Number(userId), now).lastInsertRowid;
    db.prepare("INSERT INTO team_members(team_id, user_id, role, joined_at) VALUES(?, ?, 'owner', ?)").run(id, Number(userId), now);
    db.prepare('INSERT OR IGNORE INTO team_reads(team_id, user_id, seen_at) VALUES(?, ?, ?)').run(id, Number(userId), now);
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
    db.prepare('UPDATE offers SET org_team_id = NULL WHERE org_team_id = ?').run(Number(teamId));
    db.prepare('UPDATE offers SET org_left = NULL WHERE org_left = ?').run(Number(teamId));
    db.prepare('DELETE FROM team_reads WHERE team_id = ?').run(Number(teamId));
    db.prepare('DELETE FROM call_notes WHERE team_id = ?').run(Number(teamId)); // no foreign key on notes
    db.prepare('DELETE FROM teams WHERE id = ?').run(Number(teamId));
  })();
}

/** A new invite link for the team (the old one stops working). Returns the token. */
export function newTeamInvite(userId, teamId) {
  mustInvite(teamId, userId);
  const token = randomBytes(18).toString('base64url');
  db.prepare('UPDATE teams SET invite_hash = ?, invite_expires = ? WHERE id = ?').run(sha(token), new Date(Date.now() + INVITE_DAYS * 864e5).toISOString(), Number(teamId));
  return { token, days: INVITE_DAYS };
}
export function stopTeamInvite(userId, teamId) {
  mustInvite(teamId, userId);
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
  if (isMember(t.id, userId)) return t;
  const cap = db.prepare('SELECT max_members FROM teams WHERE id = ?').get(t.id)?.max_members;
  if (cap != null && db.prepare('SELECT count(*) n FROM team_members WHERE team_id = ?').get(t.id).n >= cap) throw new Error(`${t.name} is full. Ask its owner to make room.`);
  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare("INSERT OR IGNORE INTO team_members(team_id, user_id, role, joined_at) VALUES(?, ?, 'member', ?)").run(t.id, Number(userId), now);
    db.prepare('INSERT OR IGNORE INTO team_reads(team_id, user_id, seen_at) VALUES(?, ?, ?)').run(t.id, Number(userId), now);
    // an organisation: their own copy of its offer, counted for it straight away
    if (ensureOrgOffer(t.id, userId)) db.prepare('UPDATE team_members SET setup_done = 1 WHERE team_id = ? AND user_id = ?').run(t.id, Number(userId));
  })();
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
    // their copy of an organisation's offer stays theirs (with everything on it), just no longer the organisation's
    db.prepare('UPDATE offers SET org_left = org_team_id, org_team_id = NULL WHERE org_team_id = ? AND user_id = ?').run(Number(teamId), Number(userId));
    db.prepare('DELETE FROM team_reads WHERE team_id = ? AND user_id = ?').run(Number(teamId), Number(userId));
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
    .prepare(`SELECT o.id, o.name, o.archived, o.org_team_id, (SELECT 1 FROM team_offers x WHERE x.team_id = ? AND x.offer_id = o.id) AS counted FROM offers o WHERE ${ownOffers('o.id')} AND o.archived = 0 ORDER BY o.name`)
    .all(Number(teamId))
    .map((o) => ({ id: o.id, name: o.name, archived: false, counted: !!o.counted, org: o.org_team_id === Number(teamId) }));
}
export function setTeamOffers(userId, teamId, offerIds) {
  if (!isMember(teamId, userId)) throw new Error('Not in this team');
  const mine = new Set(myTeamOffers(teamId).map((o) => o.id));
  const want = (Array.isArray(offerIds) ? offerIds : []).map(Number).filter((id) => mine.has(id));
  // an organisation's own offer always counts for it
  for (const o of myTeamOffers(teamId)) if (o.org && !want.includes(o.id)) want.push(o.id);
  db.transaction(() => {
    db.prepare('UPDATE team_members SET setup_done = 1 WHERE team_id = ? AND user_id = ?').run(Number(teamId), Number(userId));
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
      `SELECT m.user_id AS id, m.role, m.can_invite, m.joined_at, u.name, u.username,
              (SELECT count(*) FROM team_offers x JOIN offers o ON o.id = x.offer_id WHERE x.team_id = m.team_id AND o.user_id = m.user_id AND o.archived = 0) AS offers
       FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ? AND u.disabled = 0`
    )
    .all(Number(teamId));
  const counted = (uid) => `offer_id IN (SELECT x.offer_id FROM team_offers x JOIN offers o ON o.id = x.offer_id WHERE x.team_id = ${Number(teamId)} AND o.user_id = ${Number(uid)} AND o.archived = 0)`;
  const rows = members.map((mb) => {
    const close = closeSummary(db.prepare(`SELECT * FROM close_days WHERE ${counted(mb.id)} AND date >= ? AND date <= ?`).all(from, to));
    const sdr = sdrSummary(db.prepare(`SELECT * FROM sdr_days WHERE ${counted(mb.id)} AND date >= ? AND date <= ?`).all(from, to));
    return {
      id: mb.id,
      name: mb.name || mb.username,
      username: mb.username,
      role: mb.role,
      canInvite: !!mb.can_invite,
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
