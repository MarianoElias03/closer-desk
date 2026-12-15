import { closeRange, monthMeta, getSettings, unlinkedRecordings, callsRange } from '$lib/server/db.js';
import { redirect } from '@sveltejs/kit';
import { dayKey, monthBounds, shiftMonth } from '$lib/time.js';

export function load({ url, locals }) {
  // Closing is only for offers where you take the calls
  // old links (?open=<id>) go to the call's page
  if (url.searchParams.get('open')) redirect(303, `/calls/${encodeURIComponent(url.searchParams.get('open'))}`);
  if (!locals.offer.roles.includes('closing')) redirect(303, '/leads');
  const o = locals.offer.id;
  const tz = getSettings().timezone;
  const today = dayKey(Date.now(), tz);
  const month = /^\d{4}-\d{2}$/.test(url.searchParams.get('m') || '') ? url.searchParams.get('m') : today.slice(0, 7);
  const { first, last } = monthBounds(month);
  const prev = monthBounds(shiftMonth(month, -1));

  // why calls this month ended the way they did: [{ outcome, n, subs: [{ sub, n }] }]
  const monthCalls = callsRange(o, new Date(Date.parse(first) - 864e5).toISOString(), new Date(Date.parse(last) + 2 * 864e5).toISOString()).filter(
    (c) => c.outcome !== 'pending' && dayKey(c.start, tz).slice(0, 7) === month
  );
  const why = {};
  for (const c of monthCalls) {
    const w = (why[c.outcome] ??= { outcome: c.outcome, n: 0, subs: {} });
    w.n++;
    w.subs[c.subOutcome] = (w.subs[c.subOutcome] || 0) + 1;
  }
  const reasonReport = Object.values(why).map((w) => ({
    outcome: w.outcome,
    n: w.n,
    subs: Object.entries(w.subs)
      .map(([sub, n]) => ({ sub, n }))
      .sort((a, b) => !a.sub - !b.sub || b.n - a.n)
  }));

  return {
    month,
    reasonReport,
    days: closeRange(o, first, last),
    prevDays: closeRange(o, prev.first, prev.last),
    meta: monthMeta(o, month),
    prevMeta: monthMeta(o, shiftMonth(month, -1)),
    // the call list (was the Calls tab)
    calls: callsRange(o, new Date(Date.now() - 120 * 864e5).toISOString(), new Date(Date.now() + 60 * 864e5).toISOString()),
    recordings: unlinkedRecordings()
  };
}
