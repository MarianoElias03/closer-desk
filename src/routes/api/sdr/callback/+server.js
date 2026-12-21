import { json, error } from '@sveltejs/kit';
import { db, sdrDay, upsertSdr, createColdLead, logDial, getSettings } from '$lib/server/db.js';
import { dayKey } from '$lib/time.js';
import { callbackCalendarFor } from '$lib/server/callbackCal.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Who a callback tap from the dial session was, all optional: a name and/or number, and when to ring back.
 * It becomes a lead with that callback on it. The tap already counted, so its count moves onto the lead's
 * entry (net zero on the day), and deleting the lead or undoing that entry later takes it off again.
 */
export async function POST({ request, locals }) {
  if (!locals.offer.roles.includes('sdr')) error(400, 'This offer has no dialling');
  const b = await request.json();
  const contact = String(b.name || '').trim();
  const phone = String(b.phone || '').trim();
  if (!contact && !phone) error(400, 'Add a name or a number');
  const today = dayKey(Date.now(), getSettings().timezone);
  const date = DAY.test(b.date || '') ? b.date : today;
  const followUp = DAY.test(b.followUp || '') ? b.followUp : null;
  let lead;
  try {
    lead = db.transaction(() => {
      const day = sdrDay(locals.offer.id, date);
      if (day?.callback > 0) upsertSdr(locals.offer.id, date, { ...day, callback: day.callback - 1 });
      const l = createColdLead(locals.offer.id, { contact, phone });
      return logDial(locals.offer.id, l.id, { outcome: 'callback', date, followUp, followUpTime: followUp ? b.followUpTime : null, reason: 'Call back later', note: String(b.note || '') });
    })();
  } catch (e) {
    error(400, e.message);
  }
  const calendar = await callbackCalendarFor(lead.id);
  return json({ lead, calendar });
}
