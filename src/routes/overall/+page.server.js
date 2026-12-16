import { sdrRange, closeRange, listOffers, monthMeta, getSettings, coldLeads, callsRange } from '$lib/server/db.js';
import { inQueue, isDue } from '$lib/leads.js';
import { offerAccount, offerCalendar } from '$lib/server/calendars.js';
import { sdrSummary, closeSummary } from '$lib/stats.js';
import { dayKey, weekStart, addDays, dayStartIso } from '$lib/time.js';
import { periodFrom } from '$lib/period.js';

const SDR = ['no_answer', 'booked', 'not_interested', 'callback', 'wrong_no'];
const CLOSE = ['no_show', 'closed', 'not_interested', 'callbacks', 'unqualified', 'cash'];

// Sum several offers' rows into one row per date, so a day worked on two offers counts once.
function merge(rows, fields) {
  const by = {};
  for (const r of rows) {
    const d = (by[r.date] ??= Object.fromEntries([['date', r.date], ...fields.map((f) => [f, 0])]));
    for (const f of fields) d[f] += r[f];
  }
  return Object.values(by);
}

export function load({ url }) {
  const tz = getSettings().timezone;
  const today = dayKey(Date.now(), tz);
  const m = url.searchParams.get('m');
  const all = m === 'all';
  // a day, week, month or year (?p=&d=), or all time (?m=all)
  const span = periodFrom(url.searchParams, today);
  const month = span.month;
  const { first, last } = all ? { first: '0000-01-01', last: '9999-12-31' } : { first: span.from, last: span.to };

  const sdr = sdrRange(null, first, last);
  const close = closeRange(null, first, last);
  const offers = listOffers();

  const summarise = (ids, single) => {
    const s = sdr.filter((r) => ids.includes(r.offer_id));
    const c = close.filter((r) => ids.includes(r.offer_id));
    // a manual "days worked" only applies to one offer in one month
    const meta = single && !all && month ? monthMeta(ids[0], month) : { sdr: null, close: null };
    return { sdr: sdrSummary(merge(s, SDR), meta.sdr), close: closeSummary(merge(c, CLOSE), meta.close) };
  };
  const hasData = (x) => x.sdr.total > 0 || x.close.calls > 0 || x.close.cash > 0;

  const byOffer = offers
    .map((o) => ({ key: String(o.id), id: o.id, name: o.name, industry: o.industry, archived: o.archived, ...summarise([o.id], true) }))
    .filter((r) => !r.archived || hasData(r));

  const groups = {};
  for (const o of offers) (groups[o.industry || ''] ??= []).push(o);
  const byIndustry = Object.entries(groups)
    .map(([industry, os]) => ({
      key: industry || '-',
      name: industry || 'No industry set',
      count: os.length,
      offers: os.map((o) => o.name),
      ...summarise(os.map((o) => o.id), false)
    }))
    .filter(hasData)
    .sort((a, b) => b.close.cash - a.close.cash || b.sdr.total - a.sdr.total);

  // a quick brief of each offer: today, what's next, and where it works from
  const nowIso = new Date().toISOString();
  const weekEnd = dayStartIso(addDays(today, 7), tz);
  const briefs = offers
    .filter((o) => !o.archived)
    .map((o) => {
      const leads = coldLeads(o.id);
      const upcoming = callsRange(o.id, nowIso, dayStartIso(addDays(today, 60), tz));
      const todays = sdrRange(o.id, today, today);
      return {
        id: o.id,
        name: o.name,
        industry: o.industry,
        roles: o.roles,
        account: offerAccount(o.id),
        calendar: offerCalendar(o.id),
        leads: leads.length,
        toDial: leads.filter((l) => inQueue(l, today)).length,
        callbacksDue: leads.filter((l) => isDue(l, today)).length,
        dialsToday: todays.reduce((n, r) => n + SDR.reduce((t, k) => t + (r[k] || 0), 0), 0),
        callsThisWeek: upcoming.filter((c) => c.start < weekEnd).length,
        next: upcoming[0] ? { prospect: upcoming[0].prospect, start: upcoming[0].start } : null,
        month: byOffer.find((b) => b.id === o.id) || null
      };
    });

  // bookings across every offer, one week at a time (?w=YYYY-MM-DD)
  const w = url.searchParams.get('w');
  const week = weekStart(/^\d{4}-\d{2}-\d{2}$/.test(w || '') ? w : today);
  const weekCalls = callsRange(null, dayStartIso(week, tz), dayStartIso(addDays(week, 7), tz)).map((c) => ({
    id: c.id,
    prospect: c.prospect,
    start: c.start,
    end: c.end,
    outcome: c.outcome,
    offerId: c.offerId
  }));

  return {
    briefs,
    week,
    weekCalls,
    today,
    period: all ? 'all' : month,
    month,
    span: { ...span, cmp: null },
    total: summarise(offers.map((o) => o.id), false),
    byOffer,
    byIndustry
  };
}
