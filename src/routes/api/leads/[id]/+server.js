import { json, error } from '@sveltejs/kit';
import { updateColdLead, deleteColdLead, getColdLead, leadTimeline, reasonsUsed, getSettings, getOffer, db } from '$lib/server/db.js';
import { dayKey } from '$lib/time.js';

// the lead for the side panel, on whichever of your offers it's on (the guard has checked it's yours)
export function GET({ params }) {
  const offerId = db.prepare('SELECT offer_id FROM leads WHERE id = ?').get(Number(params.id))?.offer_id;
  const lead = offerId != null && getColdLead(offerId, params.id);
  if (!lead) error(404, 'Lead not found');
  const tz = getSettings().timezone;
  const offer = getOffer(offerId);
  return json({ lead: { ...lead, activity: leadTimeline(lead) }, offer: offer && { id: offer.id, name: offer.name, roles: offer.roles, scoreOn: offer.scoreOn }, reasons: reasonsUsed(offerId), tz, today: dayKey(Date.now(), tz) });
}
import { callbackCalendarFor } from '$lib/server/callbackCal.js';
export async function PATCH({ params, request, locals }) {
  let lead;
  try {
    lead = updateColdLead(locals.offer.id, params.id, await request.json());
  } catch (e) {
    error(400, e.message);
  }
  if (!lead) error(404, 'Lead not found');
  return json({ lead, calendar: await callbackCalendarFor(params.id) });
}
export async function DELETE({ params, locals }) {
  deleteColdLead(locals.offer.id, params.id);
  return json({ ok: true, calendar: await callbackCalendarFor(params.id) });
}
