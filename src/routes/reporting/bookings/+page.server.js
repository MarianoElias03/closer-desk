import { callsRange, getSettings, sdrRange, unlinkedRecordings, getCall } from '$lib/server/db.js';
import { answersInbox } from '$lib/server/forms.js';
import { redirect } from '@sveltejs/kit';
import { dayKey } from '$lib/time.js';
import { periodFrom } from '$lib/period.js';

// Bookings: of the closing calls in a month, which ones you set yourself (SDR) and which ones
// booked in with you directly without you qualifying them first; and the pre-call forms waiting.
export function load({ url, locals }) {
  if (!locals.offer.roles.includes('closing')) redirect(303, '/leads');
  const o = locals.offer.id;
  const tz = getSettings().timezone;
  const today = dayKey(Date.now(), tz);
  // ?call= (older form notifications): that call's page
  const linked = url.searchParams.get('call') ? getCall(url.searchParams.get('call')) : null;
  if (linked) redirect(303, `/calls/${encodeURIComponent(linked.id)}`);
  const period = periodFrom(url.searchParams, today);
  const { from: first, to: last } = period;
  const calls = callsRange(o, new Date(Date.parse(first) - 864e5).toISOString(), new Date(Date.parse(last) + 2 * 864e5).toISOString()).filter(
    (c) => dayKey(c.start, tz) >= first && dayKey(c.start, tz) <= last
  );
  // what you logged as booked on the Dialling tab this month (counted on the day you booked them)
  const sdrBooked = locals.offer.roles.includes('sdr') ? sdrRange(o, first, last).reduce((n, d) => n + (d.booked || 0), 0) : null;
  // calls a form with no match could belong to: the last month and the next two
  const pickCalls = callsRange(o, new Date(Date.now() - 30 * 864e5).toISOString(), new Date(Date.now() + 60 * 864e5).toISOString()).map((c) => ({ id: c.id, prospect: c.prospect, start: c.start }));
  return { today, period, calls, sdrBooked, recordings: unlinkedRecordings(), inbox: answersInbox(o), pickCalls };
}
