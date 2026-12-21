import { db, getOffer, currentUser } from './db.js';
import { removeFilesFor } from './callFiles.js';
import { forgetCall } from './callShare.js';
import { closeSummary, sdrSummary } from '../stats.js';

/**
 * Deleting an offer for good: its leads, calls, recordings, notes, numbers and settings all go.
 *
 * Before it goes, its anonymous totals are kept for the site's own platform-wide stats (what's been
 * collected across every offer ever, how many packages offers have, average package price): cash,
 * closes, calls, dials and bookings, how many leads, its packages' prices, industry and dates. Nothing
 * that says whose it was or who the leads were: no account, offer name, lead, contact detail, note or
 * recording. The privacy page says so.
 */
db.exec(`CREATE TABLE IF NOT EXISTS offer_stats_archive (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT,
  deleted_at TEXT NOT NULL,
  industry TEXT NOT NULL DEFAULT '',
  roles TEXT NOT NULL DEFAULT '',
  packages INTEGER NOT NULL DEFAULT 0,
  package_prices TEXT NOT NULL DEFAULT '[]',
  cash REAL NOT NULL DEFAULT 0,
  closed INTEGER NOT NULL DEFAULT 0,
  calls INTEGER NOT NULL DEFAULT 0,
  showed INTEGER NOT NULL DEFAULT 0,
  dials INTEGER NOT NULL DEFAULT 0,
  booked INTEGER NOT NULL DEFAULT 0,
  leads INTEGER NOT NULL DEFAULT 0,
  first_day TEXT,
  last_day TEXT,
  was_public INTEGER NOT NULL DEFAULT 0,
  was_org INTEGER NOT NULL DEFAULT 0
)`);

const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const run = (sql, ...a) => {
  // a table that a feature never made (old installs) is simply skipped
  const t = sql.match(/(?:FROM|UPDATE) (\w+)/)?.[1];
  if (t && !has(t)) return;
  db.prepare(sql).run(...a);
};

/** The anonymous totals kept when an offer is deleted. */
function snapshot(o) {
  const close = closeSummary(db.prepare('SELECT * FROM close_days WHERE offer_id = ?').all(o.id));
  const sdr = sdrSummary(db.prepare('SELECT * FROM sdr_days WHERE offer_id = ?').all(o.id));
  const span = db.prepare('SELECT min(d) a, max(d) b FROM (SELECT date d FROM close_days WHERE offer_id = ? UNION ALL SELECT date FROM sdr_days WHERE offer_id = ?)').get(o.id, o.id);
  const prices = (o.services || []).map((s) => s.price).filter((p) => p != null);
  return {
    created_at: o.createdAt || null,
    deleted_at: new Date().toISOString(),
    industry: String(o.industry || '').slice(0, 80),
    roles: (o.roles || []).join(','),
    packages: (o.services || []).length,
    package_prices: JSON.stringify(prices),
    cash: close.cash || 0,
    closed: close.closed || 0,
    calls: close.calls || 0,
    showed: close.showed || 0,
    dials: sdr.total || 0,
    booked: sdr.booked || 0,
    leads: db.prepare('SELECT count(*) n FROM leads WHERE offer_id = ?').get(o.id).n,
    first_day: span?.a || null,
    last_day: span?.b || null,
    was_public: o.isPublic ? 1 : 0,
    was_org: o.orgTeamId ? 1 : 0
  };
}

/** Delete one of your offers for good. It must be archived first. Returns what was removed. */
export function deleteOffer(offerId) {
  const o = getOffer(offerId); // only your own
  if (!o) throw new Error('Offer not found');
  if (!o.archived) throw new Error('Archive the offer first, then delete it');
  return wipeOffer(o);
}

/** The delete itself (an account being deleted removes every offer this way, archived or not). */
export function wipeOffer(o) {
  const user = currentUser();
  const id = o.id;
  const calls = db.prepare('SELECT id FROM calls WHERE offer_id = ?').all(id).map((r) => r.id);
  const leads = db.prepare('SELECT id FROM leads WHERE offer_id = ?').all(id).map((r) => r.id);
  const dials = leads.length ? db.prepare(`SELECT id FROM lead_dials WHERE lead_id IN (${leads.map(() => '?').join(',')})`).all(...leads).map((r) => r.id) : [];
  const snap = snapshot(o);

  // recordings on disk first (calls and dials), then the rows
  for (const c of calls) removeFilesFor(c);
  for (const d of dials) removeFilesFor(`dial:${d}`);
  db.transaction(() => {
    const keys = Object.keys(snap);
    db.prepare(`INSERT INTO offer_stats_archive(${keys.join(', ')}) VALUES(${keys.map((k) => '@' + k).join(', ')})`).run(snap);
    for (const c of calls) {
      forgetCall(c);
      for (const t of ['call_reviews', 'auto_lead_calls', 'review_mail', 'call_files']) run(`DELETE FROM ${t} WHERE call_id = ?`, c);
      run('DELETE FROM form_answers WHERE call_id = ?', c);
      run('UPDATE leads SET call_id = NULL WHERE call_id = ?', c);
    }
    for (const l of leads) for (const t of ['lead_cal', 'lead_precall', 'lead_precall_values', 'auto_lead_calls', 'lead_tasks']) run(`DELETE FROM ${t} WHERE lead_id = ?`, l);
    run('DELETE FROM form_answers WHERE offer_id = ?', id);
    run('DELETE FROM work_sessions WHERE offer_id = ?', id);
    run('DELETE FROM calls WHERE offer_id = ?', id);
    // an organisation made from this offer keeps going: new members get its details from the saved template
    run('UPDATE teams SET source_offer_id = NULL WHERE source_offer_id = ?', id);
    // a shared offer: everyone's copy stays theirs, it just stops following this one
    run('UPDATE offers SET shared_from = NULL WHERE shared_from = ?', id);
    // its settings (scoring, calendar, pace...) are the user's keys ending in .<id> or _<id>
    if (user != null)
      for (const r of db.prepare('SELECT key FROM settings WHERE key LIKE ?').all(`u:${user}:%`))
        if (r.key.endsWith(`.${id}`) || r.key.endsWith(`_${id}`)) db.prepare('DELETE FROM settings WHERE key = ?').run(r.key);
    // the offer itself; its days, leads (and their history), automations and team links go with it
    db.prepare('DELETE FROM offers WHERE id = ?').run(id);
  })();
  return { calls: calls.length, leads: leads.length };
}

/** What the platform keeps from deleted offers (for the site owner's reporting). */
export const archivedOfferStats = () => db.prepare('SELECT * FROM offer_stats_archive ORDER BY deleted_at').all();
