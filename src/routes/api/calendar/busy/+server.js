import { json, error } from '@sveltejs/kit';
import { callsRange } from '$lib/server/db.js';
import { weekBusy } from '$lib/server/calendars.js';
// ?start=&end= (ISO): the other events on your calendars for the Calendar tab (this offer's calls aside)
export async function GET({ url, locals }) {
  const start = url.searchParams.get('start');
  const end = url.searchParams.get('end');
  if (!start || !end || !(Date.parse(end) > Date.parse(start))) error(400, 'Give a start and end');
  // &all=1: the All offers calendar (every offer's calls shown, every calendar's other events by name)
  const offerId = url.searchParams.get('all') === '1' ? null : locals.offer.id;
  const shown = callsRange(offerId, start, end).map((c) => c.id);
  return json(await weekBusy(offerId, new Date(start).toISOString(), new Date(end).toISOString(), shown));
}
