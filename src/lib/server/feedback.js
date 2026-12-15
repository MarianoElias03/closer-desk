import { db } from './db.js';
import { systemMail, emailBody } from './sysmail.js';

/**
 * Feedback on your calls from other people: notes a teammate leaves while reviewing it, and notes and
 * reviews from a share link. Your own notes (and imported ones) never count. Each piece is new until you
 * acknowledge it; the Reporting bubble counts calls with new feedback. When someone reviews a call you
 * get an email (at most one per call an hour, only to a confirmed address, without what they wrote,
 * since calls can hold health details), unless you've switched it off in Settings.
 */
const col = (t, c) => db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c);
const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const stamp = () => new Date().toISOString();
/** callShare.js calls this once its tables exist. What's already there counts as seen (no flood of old feedback). */
export function ensureFeedbackCols() {
  for (const t of ['call_notes', 'guest_reviews'])
    if (has(t) && !col(t, 'seen_at')) {
      db.exec(`ALTER TABLE ${t} ADD COLUMN seen_at TEXT`);
      db.prepare(`UPDATE ${t} SET seen_at = ?`).run(stamp());
    }
  db.exec('CREATE TABLE IF NOT EXISTS review_mail (call_id TEXT PRIMARY KEY, sent_at TEXT NOT NULL)');
}

// a call's owner (the user whose offer it's on)
const ownerSql = 'SELECT o.user_id FROM calls c JOIN offers o ON o.id = c.offer_id WHERE c.id = ?';
// feedback on your calls: a teammate's note, a guest's note on a share link, a guest's review
const NOTES = `SELECT n.call_id, n.created_at AS at, n.seen_at, COALESCE(n.guest_name, NULLIF(u.name, ''), u.username, 'Someone') AS who
  FROM call_notes n JOIN calls c ON c.id = n.call_id JOIN offers o ON o.id = c.offer_id LEFT JOIN users u ON u.id = n.user_id
  WHERE o.user_id = @me AND (n.team_id IS NOT NULL OR n.guest_name IS NOT NULL) AND (n.guest_name IS NOT NULL OR n.user_id != @me)
    AND (n.seen_at IS NULL OR n.created_at > @since)`;
const REVIEWS = `SELECT g.call_id, g.created_at AS at, g.seen_at, g.name AS who
  FROM guest_reviews g JOIN calls c ON c.id = g.call_id JOIN offers o ON o.id = c.offer_id
  WHERE o.user_id = @me AND (g.seen_at IS NULL OR g.created_at > @since)`;

/**
 * Your calls with feedback: everything you haven't acknowledged, plus the last 30 days' acknowledged
 * feedback (so it's still quick to get back to). Per call: who, how many notes and reviews, how many are
 * new, when the latest came. New first, then newest.
 */
export function feedbackList(userId, { onlyNew = false } = {}) {
  if (!has('call_notes') || !has('guest_reviews') || !col('call_notes', 'seen_at')) return [];
  const q = { me: Number(userId), since: onlyNew ? '9999' : new Date(Date.now() - 30 * 864e5).toISOString() };
  const rows = [...db.prepare(NOTES).all(q).map((r) => ({ ...r, kind: 'note' })), ...db.prepare(REVIEWS).all(q).map((r) => ({ ...r, kind: 'review' }))];
  const by = new Map();
  for (const r of rows) {
    const c = by.get(r.call_id) || { callId: r.call_id, notes: 0, reviews: 0, fresh: 0, who: new Set(), at: '' };
    c[r.kind === 'note' ? 'notes' : 'reviews']++;
    if (!r.seen_at) c.fresh++;
    c.who.add(r.who);
    if (r.at > c.at) c.at = r.at;
    by.set(r.call_id, c);
  }
  const info = db.prepare('SELECT id, prospect, start, kind, outcome FROM calls WHERE id = ?');
  return [...by.values()]
    .map((c) => ({ ...c, who: [...c.who], call: info.get(c.callId) }))
    .filter((c) => c.call)
    .sort((a, b) => (!!b.fresh - !!a.fresh) || (a.at < b.at ? 1 : -1));
}
/** How many of your calls have feedback you haven't acknowledged (the Reporting bubble). */
export const newFeedbackCount = (userId) => feedbackList(userId, { onlyNew: true }).length;
/** One call's new feedback count, for the call page's banner. */
export const newFeedbackOn = (userId, callId) => feedbackList(userId, { onlyNew: true }).find((c) => c.callId === String(callId)) || null;

/** Acknowledge: one call's new feedback, or all of it. */
export function acknowledge(userId, callId = null) {
  const at = stamp();
  const own = `call_id IN (SELECT c.id FROM calls c JOIN offers o ON o.id = c.offer_id WHERE o.user_id = @me)${callId ? ' AND call_id = @call' : ''}`;
  db.prepare(`UPDATE call_notes SET seen_at = @at WHERE seen_at IS NULL AND ${own}`).run({ me: Number(userId), at, call: String(callId || '') });
  db.prepare(`UPDATE guest_reviews SET seen_at = @at WHERE seen_at IS NULL AND ${own}`).run({ me: Number(userId), at, call: String(callId || '') });
}

/** Someone (not the owner) left feedback on a call: email its owner, at most once per call per hour. */
export async function notifyReview(callId, who, what = 'left notes on') {
  try {
    const owner = db.prepare(ownerSql).get(String(callId))?.user_id;
    if (owner == null) return; // with no mail set up, systemMail only logs it
    const u = db.prepare('SELECT email, email_verified_at, name, username FROM users WHERE id = ? AND disabled = 0').get(owner);
    if (!u?.email || !u.email_verified_at) return;
    if (db.prepare('SELECT value FROM settings WHERE key = ?').get(`u:${owner}:notify.reviewEmail`)?.value === '0') return;
    const last = db.prepare('SELECT sent_at FROM review_mail WHERE call_id = ?').get(String(callId))?.sent_at;
    if (last && Date.now() - Date.parse(last) < 60 * 60e3) return;
    db.prepare('INSERT INTO review_mail(call_id, sent_at) VALUES(?, ?) ON CONFLICT(call_id) DO UPDATE SET sent_at = excluded.sent_at').run(String(callId), stamp());
    const c = db.prepare('SELECT start FROM calls WHERE id = ?').get(String(callId));
    const day = c?.start ? new Date(c.start).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' }) : 'a recent day';
    const base = (process.env.APP_URL || process.env.ORIGIN || '').replace(/\/$/, '');
    const { text, html } = emailBody({
      heading: `${who} ${what} your call`,
      lines: [`${who} ${what} your call from ${day}. Open it in Closer Desk to see what they said.`],
      button: base ? { label: 'Open the call', url: `${base}/calls/${encodeURIComponent(callId)}` } : undefined,
      footer: "You're getting this because someone reviewed a call you shared or put up for team review. Turn these emails off in Closer Desk under Settings."
    });
    await systemMail({ to: u.email, subject: `${who} ${what} your call`, text, html });
  } catch (e) {
    console.error('[feedback mail]', e.message);
  }
}
