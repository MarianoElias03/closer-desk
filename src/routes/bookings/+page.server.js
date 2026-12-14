import { callsRange, getSettings, sdrRange, unlinkedRecordings, getCall } from '$lib/server/db.js';
import { answersInbox } from '$lib/server/forms.js';
import { redirect } from '@sveltejs/kit';
import { dayKey, monthBounds } from '$lib/time.js';

// Bookings: of the closing calls in a month, which ones you set yourself (SDR) and which ones
// booked in with you directly without you qualifying them first; and the pre-call forms waiting.
export function load({ url, locals }) {
  if (!locals.offer.roles.includes('closing')) redirect(303, '/leads');
  const o = locals.offer.id;
  const tz = getSettings().timezone;
  const today = dayKey(Date.now(), tz);
  // ?call= (from a form notification): open that call, in its month
  const linked = url.searchParams.get('call') ? getCall(url.searchParams.get('call')) : null;
  const month = /^\d{4}-\d{2}$/.test(url.searchParams.get('m') || '') ? url.searchParams.get('m') : linked ? dayKey(linked.start, tz).slice(0, 7) : today.slice(0, 7);
  const { first, last } = monthBounds(month);
  const calls = callsRange(o, new Date(Date.parse(first) - 864e5).toISOString(), new Date(Date.parse(last) + 2 * 864e5).toISOString()).filter(
    (c) => dayKey(c.start, tz).slice(0, 7) === month
  );
  // what you logged as booked on the Dialling tab this month (counted on the day you booked them)
  const sdrBooked = locals.offer.roles.includes('sdr') ? sdrRange(o, first, last).reduce((n, d) => n + (d.booked || 0), 0) : null;
  // calls a form with no match could belong to: the last month and the next two
  const pickCalls = callsRange(o, new Date(Date.now() - 30 * 864e5).toISOString(), new Date(Date.now() + 60 * 864e5).toISOString()).map((c) => ({ id: c.id, prospect: c.prospect, start: c.start }));
  return { month, calls, sdrBooked, recordings: unlinkedRecordings(), inbox: answersInbox(o), pickCalls, openCall: linked && linked.offerId === o ? linked.id : null };
}
