import { closeRange, monthMeta, getSettings, unlinkedRecordings, callsRange } from '$lib/server/db.js';
import { redirect } from '@sveltejs/kit';
import { dayKey } from '$lib/time.js';
import { periodFrom } from '$lib/period.js';

export function load({ url, locals }) {
  // Closing is only for offers where you take the calls
  // old links (?open=<id>) go to the call's page
  if (url.searchParams.get('open')) redirect(303, `/calls/${encodeURIComponent(url.searchParams.get('open'))}`);
  if (!locals.offer.roles.includes('closing')) redirect(303, '/leads');
  const o = locals.offer.id;
  const tz = getSettings().timezone;
  const today = dayKey(Date.now(), tz);
  const period = periodFrom(url.searchParams, today);
  const { from: first, to: last } = period;

  // why calls in this period ended the way they did: [{ outcome, n, subs: [{ sub, n }] }]
  const monthCalls = callsRange(o, new Date(Date.parse(first) - 864e5).toISOString(), new Date(Date.parse(last) + 2 * 864e5).toISOString()).filter(
    (c) => c.outcome !== 'pending' && dayKey(c.start, tz) >= first && dayKey(c.start, tz) <= last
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
    today,
    period,
    reasonReport,
    days: closeRange(o, first, last),
    prevDays: period.cmp ? closeRange(o, period.cmp.from, period.cmp.to) : [],
    // a typed-in "days worked" belongs to a whole month
    meta: period.month ? monthMeta(o, period.month) : { close: null },
    prevMeta: period.cmp && period.kind === 'month' && period.vs === 'prev' ? monthMeta(o, period.cmp.from.slice(0, 7)) : { close: null },
    // the call list (was the Calls tab)
    calls: callsRange(o, new Date(Date.now() - 120 * 864e5).toISOString(), new Date(Date.now() + 60 * 864e5).toISOString()),
    recordings: unlinkedRecordings()
  };
}
