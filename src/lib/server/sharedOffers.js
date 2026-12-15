import { createHash, randomBytes } from 'node:crypto';
import { db, ORG_FIELDS } from './db.js';

/**
 * Sharing an offer: its owner makes a link; anyone who opens it can add the offer to their own account.
 * They get their own copy (their leads, calls and numbers stay theirs alone) that follows the owner's
 * details: name, packages, keywords, notes, pre-call box and scoring, which only the owner can change.
 *
 * The owner sees everyone's numbers on the offer together, and can let anyone else (by @username) see
 * them too. Removing someone unlinks their copy: they keep it and its data, it just stops following.
 */
db.exec(`CREATE TABLE IF NOT EXISTS offer_viewers (
  offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL,
  added_at TEXT NOT NULL,
  PRIMARY KEY (offer_id, user_id)
)`);

const sha = (t) => createHash('sha256').update(String(t)).digest('hex');
const now = () => new Date().toISOString();

/** Your own offer that can be shared (not a copy of someone else's, not an organisation's). */
function ownSource(userId, offerId) {
  const o = db.prepare('SELECT * FROM offers WHERE id = ? AND user_id = ?').get(Number(offerId), Number(userId));
  if (!o) throw new Error('Offer not found');
  if (o.shared_from) throw new Error("This is someone else's shared offer. Only they can share it.");
  if (o.org_team_id) throw new Error("This offer belongs to an organisation. Invite people to the organisation instead.");
  return o;
}

/** A new share link (the old one stops working). Returns the token. */
export function newShareLink(userId, offerId) {
  const o = ownSource(userId, offerId);
  const token = randomBytes(18).toString('base64url');
  db.prepare('UPDATE offers SET share_hash = ? WHERE id = ?').run(sha(token), o.id);
  return token;
}
export function stopShareLink(userId, offerId) {
  const o = ownSource(userId, offerId);
  db.prepare('UPDATE offers SET share_hash = NULL WHERE id = ?').run(o.id);
}

/** What a share link is for (shown before you add it), or null. */
export function offerForShare(token) {
  if (!token || String(token).length < 16) return null;
  const o = db
    .prepare("SELECT o.id, o.name, o.industry, o.services, o.roles, o.user_id, u.username FROM offers o JOIN users u ON u.id = o.user_id WHERE o.share_hash = ? AND o.archived = 0 AND u.disabled = 0")
    .get(sha(token));
  if (!o) return null;
  let packages = 0;
  try {
    packages = (JSON.parse(o.services || '[]') || []).length;
  } catch {}
  return { id: o.id, name: o.name, industry: o.industry, packages, owner: o.username, ownerId: o.user_id, users: db.prepare('SELECT count(*) n FROM offers WHERE shared_from = ?').get(o.id).n };
}

/** Add a shared offer to your account: your own copy (once; adding again brings the same one back). */
export function addSharedOffer(userId, token) {
  const src = offerForShare(token);
  if (!src) throw new Error('That offer link has expired or was turned off. Ask for a new one.');
  if (src.ownerId === Number(userId)) throw new Error("That's your own offer");
  const o = db.prepare('SELECT * FROM offers WHERE id = ?').get(src.id);
  const mine = db.prepare('SELECT id FROM offers WHERE shared_from = ? AND user_id = ?').get(o.id, Number(userId));
  if (mine) {
    db.prepare('UPDATE offers SET archived = 0, archived_at = NULL WHERE id = ?').run(mine.id);
    return mine.id;
  }
  const t = now();
  const row = { ...Object.fromEntries(ORG_FIELDS.map((k) => [k, o[k]])), roles: o.roles || 'sdr,closing', created_at: t, opened_at: t, user_id: Number(userId), shared_from: o.id };
  for (const k of ['industry', 'keywords', 'notes']) row[k] = row[k] ?? '';
  if (row.services == null) row.services = '[]';
  if (row.score_on == null) row.score_on = 1;
  const keys = Object.keys(row);
  const id = db.prepare(`INSERT INTO offers(${keys.join(', ')}) VALUES(${keys.map((k) => '@' + k).join(', ')})`).run(row).lastInsertRowid;
  // the owner's scoring, and (if they have none of their own) closer flow
  const sc = db.prepare('SELECT value FROM settings WHERE key = ?').get(`u:${o.user_id}:scoring.${o.id}`)?.value;
  if (sc) db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES(?, ?)').run(`u:${userId}:scoring.${id}`, sc);
  const flow = db.prepare('SELECT value FROM settings WHERE key = ?').get(`u:${o.user_id}:closerFlow`)?.value;
  if (flow) db.prepare('INSERT OR IGNORE INTO settings(key, value) VALUES(?, ?)').run(`u:${userId}:closerFlow`, flow);
  return id;
}

/** Whether you may see a shared offer's combined numbers: its owner, or someone they let. */
export const canSeeShared = (offerId, userId) =>
  !!db.prepare('SELECT 1 FROM offers WHERE id = ? AND user_id = ? AND shared_from IS NULL').get(Number(offerId), Number(userId)) ||
  !!db.prepare('SELECT 1 FROM offer_viewers WHERE offer_id = ? AND user_id = ?').get(Number(offerId), Number(userId));

/** The owner's view: the link, who uses the offer, and who else may see its numbers. */
export function sharingOf(offerId, viewerId) {
  const o = db.prepare('SELECT o.id, o.name, o.user_id, o.share_hash, u.username FROM offers o JOIN users u ON u.id = o.user_id WHERE o.id = ?').get(Number(offerId));
  if (!o) return null;
  const users = db
    .prepare(
      `SELECT c.id AS offer_id, c.archived, c.created_at, u.id, u.username, COALESCE(NULLIF(u.name, ''), u.username) AS name,
              EXISTS (SELECT 1 FROM offer_viewers v WHERE v.offer_id = ? AND v.user_id = u.id) AS can_see
         FROM offers c JOIN users u ON u.id = c.user_id WHERE c.shared_from = ? ORDER BY c.created_at`
    )
    .all(o.id, o.id)
    .map((r) => ({ id: r.id, username: r.username, name: r.name, since: r.created_at, archived: !!r.archived, canSee: !!r.can_see }));
  const viewers = db
    .prepare('SELECT u.id, u.username, COALESCE(NULLIF(u.name, \'\'), u.username) AS name FROM offer_viewers v JOIN users u ON u.id = v.user_id WHERE v.offer_id = ? ORDER BY v.added_at')
    .all(o.id);
  return { id: o.id, name: o.name, owner: o.username, isOwner: o.user_id === Number(viewerId), link: !!o.share_hash, users, viewers };
}

/** The owner lets someone see the combined numbers (by username), or stops them. */
export function setViewer(ownerId, offerId, username, on) {
  const o = ownSource(ownerId, offerId);
  const u = db.prepare('SELECT id FROM users WHERE username = ? AND disabled = 0').get(String(username || '').trim().replace(/^@/, '').toLowerCase());
  if (!u) throw new Error('No one has that username');
  if (u.id === Number(ownerId)) throw new Error('You can always see it');
  if (on) db.prepare('INSERT OR IGNORE INTO offer_viewers(offer_id, user_id, added_at) VALUES(?, ?, ?)').run(o.id, u.id, now());
  else db.prepare('DELETE FROM offer_viewers WHERE offer_id = ? AND user_id = ?').run(o.id, u.id);
}

/** The owner removes someone: their copy stops following the offer (they keep it and its data). */
export function removeUser(ownerId, offerId, userId) {
  const o = ownSource(ownerId, offerId);
  db.prepare('UPDATE offers SET shared_from = NULL WHERE shared_from = ? AND user_id = ?').run(o.id, Number(userId));
  db.prepare('DELETE FROM offer_viewers WHERE offer_id = ? AND user_id = ?').run(o.id, Number(userId));
}
