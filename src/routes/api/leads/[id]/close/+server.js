import { json, error } from '@sveltejs/kit';
import { db, getCall, updateCall, createManualCall, closeDayFromCalls, getSettings, removeDial } from '$lib/server/db.js';
import { callbackCalendarFor } from '$lib/server/callbackCal.js';
import { dayKey } from '$lib/time.js';
import { paidTotal } from '$lib/server/stripe.js';

// Closed, logged from a lead: POST { subOutcome, service, cash, note, at? }. It goes on the lead's call (made
// now, if they don't have a live one) so it counts on Closing like any other close. The guard has
// checked the lead is yours.
export async function POST({ params, request }) {
  const b = await request.json().catch(() => ({}));
  const l = db.prepare('SELECT * FROM leads WHERE id = ?').get(Number(params.id));
  if (!l) error(404, 'Lead not found');
  if (!String(b.subOutcome || '').trim()) error(400, 'Pick why first');
  // changing an existing history entry to Closed: that entry becomes the close
  const replaces = b.replaces != null ? db.prepare('SELECT * FROM lead_dials WHERE id = ? AND lead_id = ?').get(Number(b.replaces), l.id) : null;
  if (b.replaces != null && !replaces) error(404, 'That entry is gone');
  const live = l.call_id && db.prepare("SELECT id FROM calls WHERE id = ? AND status != 'cancelled'").get(l.call_id);
  let call = live ? getCall(live.id) : null;
  try {
    if (!call) {
      const now = new Date().toISOString();
      // the day and time it happened (from the history form), else now; never in the future
      const at = b.at && !Number.isNaN(Date.parse(b.at)) && Date.parse(b.at) <= Date.now() + 60e3 ? new Date(b.at).toISOString() : now;
      call = createManualCall(l.offer_id, { prospect: l.contact || l.business || l.phone || 'Lead', email: l.email || null, phone: l.phone || null, start: at, end: at, kind: 'Closed on the phone' });
      db.prepare('UPDATE leads SET call_id = ?, updated_at = ? WHERE id = ?').run(call.id, now, l.id);
      // it's this lead's call: never a new lead of its own
      db.prepare('INSERT OR IGNORE INTO auto_lead_calls(call_id, lead_id, at) VALUES(?, ?, ?)').run(call.id, l.id, now);
    }
    const before = getCall(call.id);
    const after = updateCall(call.id, { outcome: 'closed', subOutcome: b.subOutcome, service: b.service ?? '', cash: paidTotal(l.id) > 0 ? paidTotal(l.id) : b.cash, ...(b.note ? { notes: [before.notes, b.note].filter(Boolean).join('\n') } : {}) });
    const tz = getSettings().timezone;
    closeDayFromCalls(after.offerId, dayKey(after.start, tz));
    if (replaces) {
      // its recordings and review go on the call, then the entry itself goes (off Dialling if it counted there)
      db.prepare('UPDATE call_files SET call_id = ? WHERE call_id = ?').run(after.id, `dial:${replaces.id}`);
      if (!db.prepare('SELECT 1 FROM call_reviews WHERE call_id = ?').get(after.id)) db.prepare('UPDATE call_reviews SET call_id = ? WHERE call_id = ?').run(after.id, `dial:${replaces.id}`);
      removeDial(l.offer_id, l.id, replaces.id);
      await callbackCalendarFor(l.id).catch(() => null);
    }
    // the close shows on the lead's timeline as this call (outcome, package, cash and the note)
    return json({ call: after });
  } catch (e) {
    error(400, e.message);
  }
}
