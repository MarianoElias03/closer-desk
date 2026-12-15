import { randomBytes } from 'node:crypto';
import { db, asUser, getCall, getSettings } from './db.js';
import { listFiles, getFile } from './callFiles.js';
import { pushAll } from './push.js';
import { clean as cleanReview, getFlow } from './reviews.js';
import { PHASES } from '../closerFlow.js';
import { ensureFeedbackCols, notifyReview } from './feedback.js';

/**
 * Sharing a call outside your own account, and notes on its recordings.
 *
 * - Share link: a read-only page (/s/<token>) anyone with the link can open without an account. It shows
 *   the recordings, transcripts, the call review and your notes. Never the prospect's email, phone, form
 *   answers, cash or your call notes. One link per call; making a new one stops the old one.
 * - Team review: the call's owner nominates it to a team they're in. Members see the same read-only view
 *   and add notes at moments in the recording. Removing it (or leaving the team) takes the team's notes too.
 * - Notes: a note is on one recording at a time in seconds (or on the call as a whole). team_id is null for
 *   the owner's own notes, which show wherever the call is shown.
 */
db.exec(`
CREATE TABLE IF NOT EXISTS call_shares (
  token TEXT PRIMARY KEY,
  call_id TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  show_name INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  last_view TEXT
);
CREATE INDEX IF NOT EXISTS call_shares_call ON call_shares(call_id);
CREATE TABLE IF NOT EXISTS team_calls (
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  call_id TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  ask TEXT NOT NULL DEFAULT '',
  show_name INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (team_id, call_id)
);
CREATE TABLE IF NOT EXISTS call_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  call_id TEXT NOT NULL,
  file_id INTEGER,
  team_id INTEGER,
  user_id INTEGER NOT NULL,
  at_sec REAL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS call_notes_call ON call_notes(call_id);`);
// a link is for one recording (file_id); guests on a link can leave notes under a screen name
const colsOf = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
if (!colsOf('call_shares').includes('file_id')) {
  db.exec('ALTER TABLE call_shares ADD COLUMN file_id INTEGER');
  // links made before this were for the whole call: they now show its first recording
  db.exec(`UPDATE call_shares SET file_id = (SELECT min(f.id) FROM call_files f WHERE f.call_id = call_shares.call_id) WHERE file_id IS NULL`);
}
if (!colsOf('call_notes').includes('guest_name')) db.exec('ALTER TABLE call_notes ADD COLUMN guest_name TEXT');
// reviews guests write on a share link: each phase of the closer flow scored out of 10 with a note
db.exec(`CREATE TABLE IF NOT EXISTS guest_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  call_id TEXT NOT NULL,
  file_id INTEGER,
  name TEXT NOT NULL,
  scores TEXT NOT NULL,
  notes TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS guest_reviews_call ON guest_reviews(call_id);`);
ensureFeedbackCols();

const now = () => new Date().toISOString();
const isMember = (teamId, userId) => !!db.prepare('SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?').get(Number(teamId), Number(userId));
const base = (origin) => (process.env.APP_URL || process.env.ORIGIN || origin || '').replace(/\/$/, '');
const firstName = (p) => String(p || '').trim().split(/\s+/)[0] || 'Prospect';

/** Outsiders see "Recording 2.m4a", not the file's own name (it often has the prospect's full name). */
const safeName = (f, i, n) => `Recording${n > 1 ? ` ${i + 1}` : ''}${(String(f.name).match(/\.[a-z0-9]{1,5}$/i) || [''])[0]}`;
/** The file to send, named as the viewer is allowed to see it. */
function viewerFile(callId, fileId) {
  const f = getFile(callId, fileId);
  if (!f) return f;
  const all = listFiles(callId).filter((x) => x.kind !== 'file');
  const i = all.findIndex((x) => x.id === f.id);
  return { ...f, name: safeName(f, Math.max(0, i), all.length) };
}

/** What someone outside the account may see of a call. Runs as the call's owner. */
function viewerCall(callId, ownerUser, { showName, fileUrl, onlyFile = null }) {
  return asUser(ownerUser, () => {
    const c = getCall(callId);
    if (!c) return null;
    const files = listFiles(callId)
      .filter((f) => f.kind !== 'file' && (onlyFile == null || f.id === onlyFile))
      .map((f, i, all) => ({
        id: f.id,
        name: safeName(f, i, all.length),
        kind: f.kind,
        mime: f.mime,
        size: f.size,
        url: fileUrl(f.id),
        transcript: f.transcript.status === 'done' ? { status: 'done', text: f.transcript.text, segments: f.transcript.segments } : { status: '', text: '', segments: [] }
      }));
    const owner = db.prepare('SELECT name, username FROM users WHERE id = ?').get(Number(ownerUser));
    return {
      id: c.id,
      prospect: showName ? firstName(c.prospect) : 'Prospect',
      kind: c.kind,
      start: c.start,
      end: c.end,
      outcome: c.outcome,
      subOutcome: c.subOutcome,
      review: c.review,
      tz: getSettings().timezone,
      closer: owner?.name || owner?.username || '',
      files
    };
  });
}

const ownerOf = (callId) =>
  db.prepare('SELECT o.user_id FROM calls c JOIN offers o ON o.id = c.offer_id WHERE c.id = ?').get(String(callId))?.user_id ?? null;

// ---------- notes ----------
const noteShape = (r) => ({ id: r.id, fileId: r.file_id, teamId: r.team_id, team: r.team_name || null, userId: r.guest_name ? null : r.user_id, guest: !!r.guest_name, author: r.guest_name || r.author || 'Someone', at: r.at_sec, text: r.text, createdAt: r.created_at });
const NOTE_SELECT = `SELECT n.*, coalesce(nullif(u.name, ''), u.username) AS author, t.name AS team_name
  FROM call_notes n LEFT JOIN users u ON u.id = n.user_id LEFT JOIN teams t ON t.id = n.team_id`;

/** The notes on a call. team: undefined = all of them (the owner's view), null = only the owner's own, a team id = the owner's and that team's. */
export function notesFor(callId, team) {
  const where = team === undefined ? '' : team === null ? ' AND n.team_id IS NULL' : ' AND (n.team_id IS NULL OR n.team_id = @team)';
  return db
    .prepare(`${NOTE_SELECT} WHERE n.call_id = @callId${where} ORDER BY n.file_id, coalesce(n.at_sec, 1e12), n.id`)
    .all({ callId: String(callId), team: Number(team) || 0 })
    .map(noteShape);
}

function addNote({ callId, fileId, teamId, userId, at, text, guestName = null }) {
  text = String(text || '').trim().slice(0, 2000);
  if (!text) throw new Error('Write the note first');
  if (fileId != null && !db.prepare('SELECT 1 FROM call_files WHERE id = ? AND call_id = ?').get(Number(fileId), String(callId))) throw new Error('That recording is not on this call');
  const sec = at == null || at === '' || !Number.isFinite(Number(at)) ? null : Math.max(0, Math.round(Number(at) * 10) / 10);
  const id = db
    .prepare('INSERT INTO call_notes(call_id, file_id, team_id, user_id, at_sec, text, created_at, guest_name) VALUES(?, ?, ?, ?, ?, ?, ?, ?)')
    .run(String(callId), fileId == null ? null : Number(fileId), teamId ?? null, Number(userId), sec, text, now(), guestName).lastInsertRowid;
  return noteShape(db.prepare(`${NOTE_SELECT} WHERE n.id = ?`).get(id));
}

/** The owner's own note on their call (the guard has checked the call is theirs). */
export const addOwnNote = (callId, userId, b) => addNote({ callId, userId, fileId: b.fileId ?? null, teamId: null, at: b.at, text: b.text });

/** The owner can remove any note on their call. */
export function removeOwnerNote(callId, noteId) {
  return db.prepare('DELETE FROM call_notes WHERE id = ? AND call_id = ?').run(Number(noteId), String(callId)).changes;
}

// ---------- share links ----------
// One link per recording. fileId must be a recording on the call (the API checks).
export function shareFor(callId, origin, fileId) {
  const r = db.prepare('SELECT * FROM call_shares WHERE call_id = ? AND file_id IS ? ORDER BY created_at DESC LIMIT 1').get(String(callId), fileId == null ? null : Number(fileId));
  return r ? { url: `${base(origin)}/s/${r.token}`, showName: !!r.show_name, createdAt: r.created_at, views: r.views, lastView: r.last_view } : null;
}
/** A new link for the recording (its old one stops working). */
export function makeShare(callId, userId, { showName = false, fileId = null } = {}, origin) {
  const token = randomBytes(18).toString('base64url');
  const f = fileId == null ? null : Number(fileId);
  db.transaction(() => {
    db.prepare('DELETE FROM call_shares WHERE call_id = ? AND file_id IS ?').run(String(callId), f);
    db.prepare('INSERT INTO call_shares(token, call_id, user_id, show_name, created_at, file_id) VALUES(?, ?, ?, ?, ?, ?)').run(token, String(callId), Number(userId), showName ? 1 : 0, now(), f);
  })();
  return shareFor(callId, origin, f);
}
export const setShareName = (callId, showName, fileId) =>
  db.prepare('UPDATE call_shares SET show_name = ? WHERE call_id = ? AND file_id IS ?').run(showName ? 1 : 0, String(callId), fileId == null ? null : Number(fileId)).changes;
export const stopShare = (callId, fileId) => db.prepare('DELETE FROM call_shares WHERE call_id = ? AND file_id IS ?').run(String(callId), fileId == null ? null : Number(fileId)).changes;
/** The recording is on this call (and is something you can play). */
export const fileOnCall = (callId, fileId) => fileId != null && !!db.prepare('SELECT 1 FROM call_files WHERE id = ? AND call_id = ?').get(Number(fileId), String(callId));

const shareRow = (token) => (/^[\w-]{20,40}$/.test(String(token || '')) ? db.prepare('SELECT * FROM call_shares WHERE token = ?').get(String(token)) : null);
/** The shared call, or null when the link is wrong, stopped, or its owner can no longer use the app. */
function liveShare(token) {
  const s = shareRow(token);
  if (!s) return null;
  // the link belongs to whoever owns the call now (and they must still be allowed in)
  if (ownerOf(s.call_id) !== s.user_id || db.prepare('SELECT disabled FROM users WHERE id = ?').get(s.user_id)?.disabled !== 0) return null;
  return s;
}
export function sharedCall(token) {
  const s = liveShare(token);
  if (!s) return null;
  const call = viewerCall(s.call_id, s.user_id, { showName: !!s.show_name, fileUrl: (id) => `/api/s/${s.token}/files/${id}`, onlyFile: s.file_id });
  if (!call) return null;
  db.prepare('UPDATE call_shares SET views = views + 1, last_view = ? WHERE token = ?').run(now(), s.token);
  // only this recording's notes (and any on the call as a whole)
  return {
    call,
    notes: notesFor(s.call_id, null).filter((n) => n.fileId == null || s.file_id == null || n.fileId === s.file_id),
    guestReviews: guestReviewsFor(s.call_id, s.file_id),
    // a dialling call isn't scored against the closer flow, so guests aren't asked to
    closing: db.prepare('SELECT call_type FROM calls WHERE id = ?').get(s.call_id)?.call_type !== 'sdr',
    // what a guest scores against: each phase's goal and steps from the closer's flow
    flow: asUser(s.user_id, () => (getFlow()?.phases || []).map((p) => ({ key: p.key, goal: p.goal, steps: p.steps })))
  };
}

// ---------- guest reviews ----------
const reviewShape = (r) => {
  const j = (v, d) => {
    try {
      return JSON.parse(v);
    } catch {
      return d;
    }
  };
  return { id: r.id, fileId: r.file_id, reviewer: r.name, scores: j(r.scores, {}), notes: j(r.notes, {}), summary: r.summary, wins: [], fixes: [], reviewedAt: r.created_at, guest: true };
};
/** Guest reviews on a call (only those on one recording, when given), newest first. */
export const guestReviewsFor = (callId, fileId = null) =>
  db
    .prepare('SELECT * FROM guest_reviews WHERE call_id = ? AND (? IS NULL OR file_id IS ? OR file_id IS NULL) ORDER BY id DESC')
    .all(String(callId), fileId, fileId)
    .map(reviewShape);

/** A guest's review: a name, at least one phase scored, and a note on every phase they score. */
export function addGuestReview(token, b) {
  const s = liveShare(token);
  if (!s) throw new Error('This link has stopped working');
  if (db.prepare('SELECT call_type FROM calls WHERE id = ?').get(s.call_id)?.call_type === 'sdr') throw new Error("This is a dialling call, so it isn't scored against the closer flow");
  const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!name) throw new Error('Pick a screen name first');
  const c = cleanReview({ scores: b.scores, notes: b.notes, summary: b.summary });
  const scored = PHASES.filter((p) => c.scores[p.key] != null);
  if (!scored.length) throw new Error('Score at least one part of the call');
  const missing = scored.find((p) => !c.notes[p.key]);
  if (missing) throw new Error(`Add a note on ${missing.label}`);
  if (c.scores.toolbox != null && !c.notes.toolbox) throw new Error('Add a note on the toolbox');
  const id = db
    .prepare('INSERT INTO guest_reviews(call_id, file_id, name, scores, notes, summary, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)')
    .run(s.call_id, s.file_id ?? null, name, JSON.stringify(c.scores), JSON.stringify(c.notes), c.summary, now()).lastInsertRowid;
  const r = reviewShape(db.prepare('SELECT * FROM guest_reviews WHERE id = ?').get(id));
  notifyReview(s.call_id, name, 'reviewed');
  asUser(s.user_id, () => pushAll({ title: `${name} reviewed your call`, body: c.summary ? c.summary.slice(0, 140) : `Scored ${scored.length} part${scored.length === 1 ? '' : 's'} of the call`, url: `/calls/${encodeURIComponent(s.call_id)}`, tag: `review-${s.call_id}` })).catch(() => {});
  return r;
}
/** The call's owner removes a guest review (the guard has checked the call is theirs). */
export const removeGuestReview = (callId, id) => db.prepare('DELETE FROM guest_reviews WHERE id = ? AND call_id = ?').run(Number(id), String(callId)).changes;
/** A guest's note on a shared recording, under the screen name they picked. The owner gets a notification. */
export function addGuestNote(token, b) {
  const s = liveShare(token);
  if (!s) throw new Error('This link has stopped working');
  const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!name) throw new Error('Pick a screen name first');
  const fileId = s.file_id ?? (b.fileId == null ? null : Number(b.fileId));
  if (s.file_id != null && b.fileId != null && Number(b.fileId) !== s.file_id) throw new Error('That recording is not on this link');
  const n = addNote({ callId: s.call_id, userId: 0, fileId, teamId: null, at: b.at, text: b.text, guestName: name });
  const at = n.at == null ? '' : ` at ${Math.floor(n.at / 60)}:${String(Math.floor(n.at % 60)).padStart(2, '0')}`;
  notifyReview(s.call_id, name);
  asUser(s.user_id, () => pushAll({ title: `${name} left a note${at}`, body: `On your shared call: ${n.text.slice(0, 140)}`, url: `/calls/${encodeURIComponent(s.call_id)}`, tag: `note-${s.call_id}` })).catch(() => {});
  return n;
}
/** A recording of a shared call (only that call's). */
export function sharedFile(token, fileId) {
  const s = liveShare(token);
  if (!s || (s.file_id != null && Number(fileId) !== s.file_id)) return null;
  return asUser(s.user_id, () => viewerFile(s.call_id, fileId));
}

// ---------- team review ----------
const teamCallRow = (teamId, callId) => db.prepare('SELECT * FROM team_calls WHERE team_id = ? AND call_id = ?').get(Number(teamId), String(callId));
/** The call is up for review in the team, its owner is still a member, and the viewer is a member. */
export function canSeeTeamCall(teamId, callId, viewer) {
  const r = teamCallRow(teamId, callId);
  return !!r && isMember(teamId, viewer) && isMember(teamId, r.user_id) && ownerOf(callId) === r.user_id;
}

/** The teams the owner is in, and whether this call is up for review in each. */
export function callTeams(callId, userId) {
  return db
    .prepare(
      `SELECT t.id, t.name, tc.created_at AS nominated_at, tc.ask, tc.show_name,
              (SELECT count(*) FROM call_notes n WHERE n.call_id = @callId AND n.team_id = t.id) AS notes
         FROM teams t JOIN team_members m ON m.team_id = t.id AND m.user_id = @userId
         LEFT JOIN team_calls tc ON tc.team_id = t.id AND tc.call_id = @callId
        ORDER BY t.name`
    )
    .all({ callId: String(callId), userId: Number(userId) })
    .map((r) => ({ id: r.id, name: r.name, nominated: !!r.nominated_at, nominatedAt: r.nominated_at, ask: r.ask || '', showName: !!r.show_name, notes: r.notes }));
}

export function nominate(callId, userId, teamId, { ask = '', showName = false } = {}) {
  if (!isMember(teamId, userId)) throw new Error("You're not in that team");
  db.prepare(
    `INSERT INTO team_calls(team_id, call_id, user_id, ask, show_name, created_at) VALUES(?, ?, ?, ?, ?, ?)
     ON CONFLICT(team_id, call_id) DO UPDATE SET ask = excluded.ask, show_name = excluded.show_name`
  ).run(Number(teamId), String(callId), Number(userId), String(ask || '').trim().slice(0, 500), showName ? 1 : 0, now());
}
/** Take a call off a team's review list; the team's notes on it go too. */
export function unnominate(callId, teamId) {
  db.transaction(() => {
    db.prepare('DELETE FROM team_calls WHERE team_id = ? AND call_id = ?').run(Number(teamId), String(callId));
    db.prepare('DELETE FROM call_notes WHERE team_id = ? AND call_id = ?').run(Number(teamId), String(callId));
  })();
}
/** The team's review list, newest first. Only calls whose owner is still in the team. */
export function teamCalls(teamId) {
  return db
    .prepare(
      `SELECT tc.*, c.prospect, c.start, c.outcome, c.kind, coalesce(nullif(u.name, ''), u.username) AS closer,
              (SELECT count(*) FROM call_notes n WHERE n.call_id = tc.call_id AND n.team_id = tc.team_id) AS notes,
              (SELECT max(n.created_at) FROM call_notes n WHERE n.call_id = tc.call_id AND n.team_id = tc.team_id) AS last_note
         FROM team_calls tc
         JOIN calls c ON c.id = tc.call_id
         JOIN offers o ON o.id = c.offer_id AND o.user_id = tc.user_id
         JOIN team_members m ON m.team_id = tc.team_id AND m.user_id = tc.user_id
         JOIN users u ON u.id = tc.user_id
        WHERE tc.team_id = ? ORDER BY tc.created_at DESC`
    )
    .all(Number(teamId))
    .map((r) => ({
      callId: r.call_id,
      ownerId: r.user_id,
      closer: r.closer,
      prospect: r.show_name ? firstName(r.prospect) : 'Prospect',
      start: r.start,
      outcome: r.outcome,
      kind: r.kind,
      ask: r.ask,
      nominatedAt: r.created_at,
      notes: r.notes,
      lastNote: r.last_note
    }));
}

export function teamCall(teamId, callId) {
  const r = teamCallRow(teamId, callId);
  if (!r) return null;
  const call = viewerCall(callId, r.user_id, {
    showName: !!r.show_name,
    fileUrl: (id) => `/api/teams/${Number(teamId)}/calls/${encodeURIComponent(callId)}/files/${id}`
  });
  if (!call) return null;
  return { call, ownerId: r.user_id, ask: r.ask, nominatedAt: r.created_at, notes: notesFor(callId, Number(teamId)) };
}
export function teamFile(teamId, callId, fileId) {
  const r = teamCallRow(teamId, callId);
  return r ? asUser(r.user_id, () => viewerFile(callId, fileId)) : null;
}

/** A member's note on a call up for review in the team. The call's owner gets a notification. */
export function addTeamNote(teamId, callId, userId, b) {
  const r = teamCallRow(teamId, callId);
  if (!r) throw new Error('That call is no longer up for review');
  const n = addNote({ callId, userId, fileId: b.fileId ?? null, teamId: Number(teamId), at: b.at, text: b.text });
  if (Number(userId) !== r.user_id) {
    const team = db.prepare('SELECT name FROM teams WHERE id = ?').get(Number(teamId))?.name || 'your team';
    const at = n.at == null ? '' : ` at ${Math.floor(n.at / 60)}:${String(Math.floor(n.at % 60)).padStart(2, '0')}`;
    notifyReview(callId, n.author || 'A teammate');
    asUser(r.user_id, () => pushAll({ title: `${n.author} left feedback${at}`, body: `${team}: ${n.text.slice(0, 140)}`, url: `/calls/${encodeURIComponent(callId)}`, tag: `note-${callId}` })).catch(() => {});
  }
  return n;
}
/** Members remove their own notes; the call's owner and team owners/admins can remove any of the team's. */
export function removeTeamNote(teamId, callId, userId, noteId) {
  const n = db.prepare('SELECT * FROM call_notes WHERE id = ? AND call_id = ? AND team_id = ?').get(Number(noteId), String(callId), Number(teamId));
  if (!n) return 0;
  const role = db.prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?').get(Number(teamId), Number(userId))?.role;
  const r = teamCallRow(teamId, callId);
  if (n.user_id !== Number(userId) && r?.user_id !== Number(userId) && !['owner', 'admin'].includes(role)) throw new Error("You can only remove your own notes");
  return db.prepare('DELETE FROM call_notes WHERE id = ?').run(n.id).changes;
}

/** A call (or one recording) is deleted: its links, review spots and notes go with it. */
export function forgetCall(callId) {
  db.transaction(() => {
    db.prepare('DELETE FROM call_shares WHERE call_id = ?').run(String(callId));
    db.prepare('DELETE FROM team_calls WHERE call_id = ?').run(String(callId));
    db.prepare('DELETE FROM call_notes WHERE call_id = ?').run(String(callId));
    db.prepare('DELETE FROM guest_reviews WHERE call_id = ?').run(String(callId));
  })();
}
